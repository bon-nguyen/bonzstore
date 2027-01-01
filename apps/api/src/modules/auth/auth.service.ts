import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import { PERMISSIONS, ROLES } from '../../common/constants/rbac.constants';
import { PrismaService } from '../../database/prisma.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { LoginSecurityService } from './login-security.service';

export interface AuthRequestContext {
  ip: string;
  userAgent?: string;
}

// Precomputed valid bcrypt hash (cost 10) for constant-time comparison when account does not exist
const DUMMY_PASSWORD_HASH =
  '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly loginSecurity: LoginSecurityService,
  ) {}

  getCaptchaChallenge(rawIp?: string) {
    const ip = this.loginSecurity.normalizeIp(rawIp);
    return this.loginSecurity.generateCaptcha(ip);
  }

  getLoginSecurityStatus(rawIp?: string) {
    const ip = this.loginSecurity.normalizeIp(rawIp);
    return this.loginSecurity.getIpStatus(ip);
  }

  async login(
    dto: LoginDto,
    requireAdminAccess = false,
    ctx?: AuthRequestContext,
  ) {
    const ip = this.loginSecurity.normalizeIp(ctx?.ip);
    const email = dto.email.toLowerCase().trim();

    // 1. Rate limiting per IP (chống DDoS / spam request liên tục)
    this.loginSecurity.enforceRateLimit(ip, 'login');

    // 2. Honeypot bot trap (chống bot điền form tự động)
    if (dto.website && dto.website.trim().length > 0) {
      const security = this.loginSecurity.recordFailure(ip, email, 'HONEYPOT_TRAP');
      await this.loginSecurity.applyProgressiveDelay(security.failedAttempts);
      throw new ForbiddenException({
        message: 'Yêu cầu đăng nhập bị từ chối do phát hiện hành vi tự động bất thường.',
        code: 'BOT_DETECTED',
        security,
      });
    }

    // 3. Kiểm tra khóa tạm thời do Brute-Force
    this.loginSecurity.assertNotLocked(ip, email);

    // 4. Xác thực CAPTCHA bắt buộc nếu đã đăng nhập sai từ ngưỡng quy định (>= 3 lần)
    this.loginSecurity.verifyCaptchaOrThrow(
      ip,
      email,
      dto.captchaId,
      dto.captchaAnswer,
    );

    const user = await this.prisma.client.user.findUnique({
      where: { email },
      include: {
        role: {
          include: {
            permissions: {
              include: {
                permission: true,
              },
            },
          },
        },
      },
    });

    // 5. So sánh bcrypt thời gian hằng số (chống Timing Attack & User Enumeration)
    const hashToCompare = user?.passwordHash ?? DUMMY_PASSWORD_HASH;
    const isPasswordValid = await bcrypt.compare(dto.password, hashToCompare);

    if (!user || !isPasswordValid) {
      const security = this.loginSecurity.recordFailure(
        ip,
        email,
        !user ? 'UNKNOWN_EMAIL' : 'WRONG_PASSWORD',
      );
      await this.loginSecurity.applyProgressiveDelay(security.failedAttempts);
      throw new UnauthorizedException({
        message: 'Email hoặc mật khẩu không chính xác',
        code: 'INVALID_CREDENTIALS',
        security,
      });
    }

    if (user.status !== 'ACTIVE') {
      const security = this.loginSecurity.recordFailure(
        ip,
        email,
        `ACCOUNT_${user.status}`,
      );
      throw new ForbiddenException({
        message: `Tài khoản của bạn đã bị khóa hoặc ngừng hoạt động (${user.status})`,
        code: 'ACCOUNT_DISABLED',
        security,
      });
    }

    const permissions = user.role.permissions.map((rp) => rp.permission.code);

    if (requireAdminAccess) {
      const canAccessAdmin =
        user.role.isAdminPanel ||
        user.role.code === ROLES.SUPER_ADMIN ||
        permissions.includes(PERMISSIONS.DASHBOARD_VIEW);

      if (!canAccessAdmin) {
        const security = this.loginSecurity.recordFailure(
          ip,
          email,
          'ADMIN_PORTAL_DENIED',
        );
        throw new ForbiddenException({
          message:
            'Tài khoản này không có quyền truy cập vào trang Quản trị (Admin Dashboard)',
          code: 'ADMIN_ACCESS_DENIED',
          security,
        });
      }
    }

    // 6. Đăng nhập thành công -> xóa bộ đếm sai
    this.loginSecurity.recordSuccess(ip, email);

    await this.prisma.client.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    const tokens = await this.issueTokens(user.id, user.email, user.role.code);

    this.logger.log(
      `User logged in: ${this.loginSecurity.maskEmail(user.email)} (${user.role.code}) ip=${ip}`,
    );

    return {
      ...tokens,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        phone: user.phone,
        avatarUrl: user.avatarUrl,
        status: user.status,
        role: {
          id: user.role.id,
          code: user.role.code,
          name: user.role.name,
          isAdminPanel: user.role.isAdminPanel,
        },
        permissions,
      },
    };
  }

  async register(dto: RegisterDto, rawIp?: string) {
    const ip = this.loginSecurity.normalizeIp(rawIp);
    this.loginSecurity.enforceRateLimit(ip, 'register');

    const email = dto.email.toLowerCase().trim();
    const existing = await this.prisma.client.user.findUnique({
      where: { email },
    });
    if (existing) {
      throw new BadRequestException('Email này đã được đăng ký');
    }

    const customerRole = await this.prisma.client.role.findUnique({
      where: { code: ROLES.CUSTOMER },
    });
    if (!customerRole) {
      throw new BadRequestException(
        'Chưa khởi tạo vai trò CUSTOMER (hãy chạy seed)',
      );
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);
    const created = await this.prisma.client.user.create({
      data: {
        email,
        passwordHash,
        fullName: dto.fullName,
        phone: dto.phone,
        roleId: customerRole.id,
        status: 'ACTIVE',
      },
      include: {
        role: {
          include: {
            permissions: { include: { permission: true } },
          },
        },
      },
    });

    const tokens = await this.issueTokens(
      created.id,
      created.email,
      created.role.code,
    );
    return {
      ...tokens,
      user: {
        id: created.id,
        email: created.email,
        fullName: created.fullName,
        phone: created.phone,
        status: created.status,
        role: {
          id: created.role.id,
          code: created.role.code,
          name: created.role.name,
          isAdminPanel: created.role.isAdminPanel,
        },
        permissions: created.role.permissions.map((rp) => rp.permission.code),
      },
    };
  }

  private getSessionIdleDays(): number {
    const raw = Number(
      this.configService.get<string>('SESSION_IDLE_DAYS', '7'),
    );
    return Number.isFinite(raw) && raw >= 1 && raw <= 30 ? Math.floor(raw) : 7;
  }

  async refreshTokens(refreshToken: string, rawIp?: string) {
    const ip = this.loginSecurity.normalizeIp(rawIp);
    this.loginSecurity.enforceRateLimit(ip, 'refresh');

    const tokenRecord = await this.prisma.client.refreshToken.findUnique({
      where: { token: refreshToken },
      include: {
        user: {
          include: {
            role: {
              include: {
                permissions: { include: { permission: true } },
              },
            },
          },
        },
      },
    });

    // Phát hiện tái sử dụng Refresh Token đã thu hồi (Token Theft Detection)
    if (tokenRecord?.revoked) {
      this.logger.warn(
        `[SECURITY] Refresh token reuse detected for userId=${tokenRecord.userId} ip=${ip}. Revoking all active tokens.`,
      );
      await this.prisma.client.refreshToken.updateMany({
        where: { userId: tokenRecord.userId, revoked: false },
        data: { revoked: true },
      });
      throw new UnauthorizedException(
        'Phiên đăng nhập bất thường đã bị thu hồi để bảo vệ tài khoản. Vui lòng đăng nhập lại.',
      );
    }

    if (!tokenRecord || tokenRecord.expiresAt < new Date()) {
      throw new UnauthorizedException(
        'Phiên đăng nhập đã hết hạn sau 7 ngày không hoạt động. Vui lòng nhập lại mật khẩu để đăng nhập.',
      );
    }

    if (tokenRecord.user.status !== 'ACTIVE') {
      await this.prisma.client.refreshToken.update({
        where: { id: tokenRecord.id },
        data: { revoked: true },
      });
      throw new ForbiddenException(
        `Tài khoản của bạn đã bị khóa hoặc ngừng hoạt động (${tokenRecord.user.status})`,
      );
    }

    await this.prisma.client.refreshToken.update({
      where: { id: tokenRecord.id },
      data: { revoked: true },
    });

    await this.prisma.client.user.update({
      where: { id: tokenRecord.user.id },
      data: { lastLoginAt: new Date() },
    });

    const tokens = await this.issueTokens(
      tokenRecord.user.id,
      tokenRecord.user.email,
      tokenRecord.user.role.code,
    );

    return {
      ...tokens,
      user: {
        id: tokenRecord.user.id,
        email: tokenRecord.user.email,
        fullName: tokenRecord.user.fullName,
        phone: tokenRecord.user.phone,
        avatarUrl: tokenRecord.user.avatarUrl,
        status: tokenRecord.user.status,
        role: {
          id: tokenRecord.user.role.id,
          code: tokenRecord.user.role.code,
          name: tokenRecord.user.role.name,
          isAdminPanel: tokenRecord.user.role.isAdminPanel,
        },
        permissions: tokenRecord.user.role.permissions.map(
          (rp) => rp.permission.code,
        ),
      },
    };
  }

  async logout(refreshToken?: string) {
    if (refreshToken) {
      await this.prisma.client.refreshToken.updateMany({
        where: { token: refreshToken },
        data: { revoked: true },
      });
    }
    return { message: 'Đăng xuất thành công' };
  }

  async getProfile(userId: string) {
    const user = await this.prisma.client.user.findUnique({
      where: { id: userId },
      include: {
        role: {
          include: {
            permissions: {
              include: { permission: true },
            },
          },
        },
      },
    });

    if (!user) {
      throw new UnauthorizedException('Không tìm thấy thông tin người dùng');
    }

    // Cập nhật mốc hoạt động gần nhất (throttle 1 giờ) để theo dõi phiên đăng nhập liên tục
    const now = new Date();
    const oneHourMs = 60 * 60 * 1000;
    if (
      !user.lastLoginAt ||
      now.getTime() - user.lastLoginAt.getTime() > oneHourMs
    ) {
      await this.prisma.client.user.update({
        where: { id: user.id },
        data: { lastLoginAt: now },
      });
    }

    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      phone: user.phone,
      avatarUrl: user.avatarUrl,
      status: user.status,
      lastLoginAt: user.lastLoginAt,
      sessionIdleDays: this.getSessionIdleDays(),
      role: {
        id: user.role.id,
        code: user.role.code,
        name: user.role.name,
        isAdminPanel: user.role.isAdminPanel,
      },
      permissions: user.role.permissions.map((rp) => rp.permission.code),
    };
  }

  private async issueTokens(userId: string, email: string, roleCode: string) {
    const payload = { sub: userId, email, roleCode };
    const accessToken = await this.jwtService.signAsync(payload);

    const sessionIdleDays = this.getSessionIdleDays();
    const refreshToken = randomUUID() + '-' + randomUUID();
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + sessionIdleDays);

    await this.prisma.client.refreshToken.create({
      data: {
        token: refreshToken,
        userId,
        expiresAt,
      },
    });

    return {
      accessToken,
      refreshToken,
      expiresIn: this.configService.get<string>('JWT_EXPIRES_IN', '1d'),
      sessionExpiresAt: expiresAt.toISOString(),
      sessionIdleDays,
    };
  }
}
