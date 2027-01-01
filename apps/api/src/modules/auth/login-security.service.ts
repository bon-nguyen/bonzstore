import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  OnModuleDestroy,
} from '@nestjs/common';
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'crypto';

export interface LoginSecuritySnapshot {
  requiresCaptcha: boolean;
  failedAttempts: number;
  maxAttempts: number;
  remainingAttempts: number;
  captchaThreshold: number;
  lockoutRemainingSeconds: number;
}

export interface CaptchaChallenge {
  captchaId: string;
  imageDataUrl: string;
  expiresInSeconds: number;
}

interface FailureRecord {
  count: number;
  firstFailedAt: number;
  lastFailedAt: number;
  lockedUntil: number;
}

interface RateLimitRecord {
  timestamps: number[];
}

interface CaptchaRecord {
  answerHash: Buffer;
  ip: string;
  expiresAt: number;
}

const CAPTCHA_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CAPTCHA_LENGTH = 5;

@Injectable()
export class LoginSecurityService implements OnModuleDestroy {
  private readonly logger = new Logger(LoginSecurityService.name);

  readonly captchaThreshold = 3;
  readonly maxIpFailedAttempts = 5;
  readonly maxEmailFailedAttempts = 8;
  private readonly failureWindowMs = 15 * 60 * 1000;
  private readonly lockoutDurationMs = 15 * 60 * 1000;
  private readonly rateLimitWindowMs = 60 * 1000;
  private readonly loginRateLimitMax = 15;
  private readonly captchaRateLimitMax = 25;
  private readonly captchaTtlMs = 3 * 60 * 1000;
  private readonly maxStoreEntries = 10_000;

  private readonly ipFailures = new Map<string, FailureRecord>();
  private readonly emailFailures = new Map<string, FailureRecord>();
  private readonly rateLimits = new Map<string, RateLimitRecord>();
  private readonly captchas = new Map<string, CaptchaRecord>();

  private readonly cleanupTimer: NodeJS.Timeout;

  constructor() {
    this.cleanupTimer = setInterval(() => this.pruneExpired(), 5 * 60 * 1000);
    this.cleanupTimer.unref?.();
  }

  onModuleDestroy() {
    clearInterval(this.cleanupTimer);
  }

  normalizeIp(rawIp?: string | null): string {
    if (!rawIp) return 'unknown';
    const first = rawIp.split(',')[0]?.trim() || 'unknown';
    return first.replace(/^::ffff:/, '').slice(0, 64);
  }

  maskEmail(email: string): string {
    const trimmed = email.trim().toLowerCase();
    const [local, domain] = trimmed.split('@');
    if (!local || !domain) return '***';
    const visible = local.length <= 2 ? local[0] || '*' : local.slice(0, 2);
    return `${visible}***@${domain}`;
  }

  enforceRateLimit(ip: string, bucket: 'login' | 'captcha' | 'register' | 'refresh'): void {
    const now = Date.now();
    const maxRequests =
      bucket === 'captcha' ? this.captchaRateLimitMax : this.loginRateLimitMax;
    const key = `${bucket}:${ip}`;

    this.evictIfOversized(this.rateLimits);
    const existing = this.rateLimits.get(key) ?? { timestamps: [] };
    const recent = existing.timestamps.filter(
      (ts) => now - ts < this.rateLimitWindowMs,
    );

    if (recent.length >= maxRequests) {
      const oldest = recent[0] ?? now;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest + this.rateLimitWindowMs - now) / 1000),
      );

      this.logger.warn(
        `[SECURITY] Rate limit exceeded: bucket=${bucket} ip=${ip} count=${recent.length}`,
      );

      throw new HttpException(
        {
          message: `Bạn gửi quá nhiều yêu cầu trong thời gian ngắn. Vui lòng thử lại sau ${retryAfterSeconds} giây.`,
          code: 'RATE_LIMIT_EXCEEDED',
          security: {
            ...this.getIpStatus(ip),
            retryAfterSeconds,
          },
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    recent.push(now);
    this.rateLimits.set(key, { timestamps: recent });
  }

  getIpStatus(ip: string): LoginSecuritySnapshot {
    const now = Date.now();
    const ipRec = this.getActiveFailureRecord(this.ipFailures, ip, now);
    const failedAttempts = ipRec?.count ?? 0;
    const lockoutRemainingSeconds = ipRec?.lockedUntil
      ? Math.max(0, Math.ceil((ipRec.lockedUntil - now) / 1000))
      : 0;

    return {
      requiresCaptcha: failedAttempts >= this.captchaThreshold,
      failedAttempts,
      maxAttempts: this.maxIpFailedAttempts,
      remainingAttempts: Math.max(0, this.maxIpFailedAttempts - failedAttempts),
      captchaThreshold: this.captchaThreshold,
      lockoutRemainingSeconds,
    };
  }

  getCombinedStatus(ip: string, email: string): LoginSecuritySnapshot {
    const now = Date.now();
    const normalizedEmail = email.toLowerCase().trim();
    const ipRec = this.getActiveFailureRecord(this.ipFailures, ip, now);
    const emailRec = normalizedEmail
      ? this.getActiveFailureRecord(this.emailFailures, normalizedEmail, now)
      : null;

    const ipCount = ipRec?.count ?? 0;
    const emailCount = emailRec?.count ?? 0;
    const failedAttempts = Math.max(ipCount, emailCount);

    const ipLockout = ipRec?.lockedUntil
      ? Math.max(0, Math.ceil((ipRec.lockedUntil - now) / 1000))
      : 0;
    const emailLockout = emailRec?.lockedUntil
      ? Math.max(0, Math.ceil((emailRec.lockedUntil - now) / 1000))
      : 0;

    const lockoutRemainingSeconds = Math.max(ipLockout, emailLockout);
    const remainingByIp = Math.max(0, this.maxIpFailedAttempts - ipCount);
    const remainingByEmail = Math.max(
      0,
      this.maxEmailFailedAttempts - emailCount,
    );

    return {
      requiresCaptcha: failedAttempts >= this.captchaThreshold,
      failedAttempts,
      maxAttempts: this.maxIpFailedAttempts,
      remainingAttempts: Math.min(remainingByIp, remainingByEmail),
      captchaThreshold: this.captchaThreshold,
      lockoutRemainingSeconds,
    };
  }

  assertNotLocked(ip: string, email: string): LoginSecuritySnapshot {
    const snapshot = this.getCombinedStatus(ip, email);
    if (snapshot.lockoutRemainingSeconds > 0) {
      const minutes = Math.ceil(snapshot.lockoutRemainingSeconds / 60);
      this.logger.warn(
        `[SECURITY] Blocked locked login attempt: ip=${ip} email=${this.maskEmail(email)} remainingSec=${snapshot.lockoutRemainingSeconds}`,
      );
      throw new HttpException(
        {
          message: `Phát hiện đăng nhập sai nhiều lần. Phiên đăng nhập tạm khóa trong ${minutes} phút để chống tấn công dò mật khẩu.`,
          code: 'LOGIN_LOCKED',
          security: {
            ...snapshot,
            retryAfterSeconds: snapshot.lockoutRemainingSeconds,
          },
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return snapshot;
  }

  generateCaptcha(ip: string): CaptchaChallenge {
    this.enforceRateLimit(ip, 'captcha');
    this.evictIfOversized(this.captchas);

    const code = this.generateRandomCode(CAPTCHA_LENGTH);
    const captchaId = randomUUID();
    const answerHash = this.hashCaptchaAnswer(captchaId, code);
    const expiresAt = Date.now() + this.captchaTtlMs;

    this.captchas.set(captchaId, {
      answerHash,
      ip,
      expiresAt,
    });

    const svg = this.renderCaptchaSvg(code);
    const imageDataUrl = `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;

    return {
      captchaId,
      imageDataUrl,
      expiresInSeconds: Math.floor(this.captchaTtlMs / 1000),
    };
  }

  verifyCaptchaOrThrow(
    ip: string,
    email: string,
    captchaId?: string,
    captchaAnswer?: string,
  ): void {
    const snapshot = this.getCombinedStatus(ip, email);
    if (!snapshot.requiresCaptcha) {
      return;
    }

    if (!captchaId || !captchaAnswer || !captchaAnswer.trim()) {
      throw new HttpException(
        {
          message:
            'Vui lòng nhập mã xác thực CAPTCHA để tiếp tục đăng nhập.',
          code: 'CAPTCHA_REQUIRED',
          security: snapshot,
        },
        HttpStatus.BAD_REQUEST,
      );
    }

    const record = this.captchas.get(captchaId);
    // Single-use: immediately consume challenge to prevent replay attacks
    this.captchas.delete(captchaId);

    if (!record || record.expiresAt < Date.now() || record.ip !== ip) {
      this.logger.warn(
        `[SECURITY] Expired or mismatched CAPTCHA: ip=${ip} email=${this.maskEmail(email)}`,
      );
      throw new HttpException(
        {
          message: 'Mã CAPTCHA đã hết hạn hoặc không hợp lệ. Vui lòng tải mã mới.',
          code: 'CAPTCHA_INVALID',
          security: snapshot,
        },
        HttpStatus.BAD_REQUEST,
      );
    }

    const submittedHash = this.hashCaptchaAnswer(captchaId, captchaAnswer);
    const isValid =
      submittedHash.length === record.answerHash.length &&
      timingSafeEqual(submittedHash, record.answerHash);

    if (!isValid) {
      const updated = this.recordFailure(ip, email, 'CAPTCHA_MISMATCH');
      throw new HttpException(
        {
          message: 'Mã xác thực CAPTCHA không chính xác. Vui lòng nhập lại.',
          code: 'CAPTCHA_INVALID',
          security: updated,
        },
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  recordFailure(
    ip: string,
    email: string,
    reason: string,
  ): LoginSecuritySnapshot {
    const now = Date.now();
    const normalizedEmail = email.toLowerCase().trim();

    this.incrementFailureMap(
      this.ipFailures,
      ip,
      this.maxIpFailedAttempts,
      now,
    );
    if (normalizedEmail) {
      this.incrementFailureMap(
        this.emailFailures,
        normalizedEmail,
        this.maxEmailFailedAttempts,
        now,
      );
    }

    const snapshot = this.getCombinedStatus(ip, normalizedEmail);
    this.logger.warn(
      `[SECURITY] Login failed (${reason}): ip=${ip} email=${this.maskEmail(normalizedEmail)} attempts=${snapshot.failedAttempts}/${snapshot.maxAttempts} captcha=${snapshot.requiresCaptcha} lockedSec=${snapshot.lockoutRemainingSeconds}`,
    );

    return snapshot;
  }

  recordSuccess(ip: string, email: string): void {
    const normalizedEmail = email.toLowerCase().trim();
    this.ipFailures.delete(ip);
    if (normalizedEmail) {
      this.emailFailures.delete(normalizedEmail);
    }
  }

  async applyProgressiveDelay(failedAttempts: number): Promise<void> {
    if (failedAttempts < 1) return;
    const baseDelay = Math.min(failedAttempts * 250, 1200);
    const jitter = randomInt(25, 110);
    await new Promise((resolve) => setTimeout(resolve, baseDelay + jitter));
  }

  private incrementFailureMap(
    map: Map<string, FailureRecord>,
    key: string,
    lockThreshold: number,
    now: number,
  ): void {
    this.evictIfOversized(map);
    const existing = this.getActiveFailureRecord(map, key, now);
    const nextCount = (existing?.count ?? 0) + 1;
    const lockedUntil =
      nextCount >= lockThreshold ? now + this.lockoutDurationMs : 0;

    map.set(key, {
      count: nextCount,
      firstFailedAt: existing?.firstFailedAt ?? now,
      lastFailedAt: now,
      lockedUntil,
    });
  }

  private getActiveFailureRecord(
    map: Map<string, FailureRecord>,
    key: string,
    now: number,
  ): FailureRecord | null {
    const rec = map.get(key);
    if (!rec) return null;

    if (rec.lockedUntil > 0 && rec.lockedUntil <= now) {
      map.delete(key);
      return null;
    }

    if (rec.lockedUntil === 0 && now - rec.firstFailedAt > this.failureWindowMs) {
      map.delete(key);
      return null;
    }

    return rec;
  }

  private hashCaptchaAnswer(captchaId: string, rawAnswer: string): Buffer {
    const normalized = rawAnswer.replace(/\s+/g, '').toUpperCase();
    return createHash('sha256')
      .update(`${captchaId}:${normalized}`)
      .digest();
  }

  private generateRandomCode(length: number): string {
    const bytes = randomBytes(length);
    let out = '';
    for (let i = 0; i < length; i++) {
      out += CAPTCHA_ALPHABET[bytes[i] % CAPTCHA_ALPHABET.length];
    }
    return out;
  }

  private renderCaptchaSvg(code: string): string {
    const width = 188;
    const height = 56;
    const palette = ['#0f766e', '#115e59', '#0f172a', '#1d4ed8', '#7c2d12', '#334155'];

    const lines: string[] = [];
    for (let i = 0; i < 5; i++) {
      const x1 = randomInt(0, 35);
      const y1 = randomInt(6, height - 6);
      const cx = randomInt(50, width - 50);
      const cy = randomInt(4, height - 4);
      const x2 = randomInt(width - 35, width);
      const y2 = randomInt(6, height - 6);
      const stroke = palette[randomInt(0, palette.length)];
      lines.push(
        `<path d="M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}" stroke="${stroke}" stroke-opacity="0.28" stroke-width="${(randomInt(10, 18) / 10).toFixed(1)}" fill="none"/>`,
      );
    }

    const dots: string[] = [];
    for (let i = 0; i < 28; i++) {
      const cx = randomInt(6, width - 6);
      const cy = randomInt(6, height - 6);
      const r = (randomInt(8, 18) / 10).toFixed(1);
      const fill = palette[randomInt(0, palette.length)];
      dots.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" fill-opacity="0.28"/>`);
    }

    const chars = code.split('').map((ch, idx) => {
      const x = 22 + idx * 32 + randomInt(-3, 4);
      const y = 37 + randomInt(-4, 5);
      const rotate = randomInt(-20, 21);
      const fontSize = randomInt(24, 29);
      const fill = palette[randomInt(0, palette.length)];
      return `<text x="${x}" y="${y}" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="${fontSize}" font-weight="800" fill="${fill}" transform="rotate(${rotate} ${x} ${y})">${ch}</text>`;
    });

    return [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
      `<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f0fdfa"/><stop offset="100%" stop-color="#e2e8f0"/></linearGradient></defs>`,
      `<rect width="${width}" height="${height}" rx="8" fill="url(#bg)"/>`,
      `<path d="M0 18 H${width} M0 38 H${width} M47 0 V${height} M94 0 V${height} M141 0 V${height}" stroke="#94a3b8" stroke-opacity="0.18" stroke-width="1"/>`,
      ...lines,
      ...dots,
      ...chars,
      `</svg>`,
    ].join('');
  }

  private evictIfOversized<T>(map: Map<string, T>): void {
    if (map.size < this.maxStoreEntries) return;
    const firstKey = map.keys().next().value;
    if (firstKey !== undefined) {
      map.delete(firstKey);
    }
  }

  private pruneExpired(): void {
    const now = Date.now();
    for (const [k, v] of this.captchas.entries()) {
      if (v.expiresAt <= now) this.captchas.delete(k);
    }
    for (const [k] of this.ipFailures.entries()) {
      this.getActiveFailureRecord(this.ipFailures, k, now);
    }
    for (const [k] of this.emailFailures.entries()) {
      this.getActiveFailureRecord(this.emailFailures, k, now);
    }
    for (const [k, v] of this.rateLimits.entries()) {
      const recent = v.timestamps.filter(
        (ts) => now - ts < this.rateLimitWindowMs,
      );
      if (recent.length === 0) {
        this.rateLimits.delete(k);
      } else {
        this.rateLimits.set(k, { timestamps: recent });
      }
    }
  }
}

