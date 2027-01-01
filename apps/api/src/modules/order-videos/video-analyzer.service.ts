import {
  BadRequestException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { execFile } from 'child_process';
import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { promisify } from 'util';
import {
  AnalyzeVideoDto,
  OrderVideoPlatform,
} from './dto/order-videos.dto';
import { buildMediaExecEnv, resolveMediaBinary } from './media-bin.util';

const execFileAsync = promisify(execFile);

export interface VideoAnalyzerCapabilities {
  ytDlpInstalled: boolean;
  ffmpegInstalled: boolean;
  zbarInstalled: boolean;
  geminiConfigured: boolean;
  cookiesConfigured: boolean;
  cookiesSource: 'FILE' | 'BROWSER' | 'NONE';
  geminiModel: string;
}

export interface DetectedWaybillItem {
  orderCode: string;
  platform: OrderVideoPlatform;
  timestampSec: number;
  confidence: number;
  note: string;
}

export type VideoAnalysisStage =
  | 'IDLE'
  | 'DOWNLOADING'
  | 'EXTRACTING_FRAMES'
  | 'ANALYZING_FRAMES'
  | 'SAVING'
  | 'COMPLETED'
  | 'FAILED';

export interface VideoAnalysisJobStatus {
  jobId: string;
  videoId: string;
  stage: VideoAnalysisStage;
  progressPercent: number;
  startSec: number;
  endSec: number;
  intervalSec: number;
  framesTotal: number;
  framesProcessed: number;
  detectedCount: number;
  detectedItems: DetectedWaybillItem[];
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
}

@Injectable()
export class VideoAnalyzerService {
  private readonly logger = new Logger(VideoAnalyzerService.name);
  private readonly jobs = new Map<string, VideoAnalysisJobStatus>();
  private readonly workRoot = path.join(os.tmpdir(), 'bonzstore-video-analyze');

  constructor(private readonly configService: ConfigService) { }

  async getCapabilities(): Promise<VideoAnalyzerCapabilities> {
    const [ytDlpInstalled, ffmpegInstalled, zbarInstalled] = await Promise.all([
      this.checkBinary('yt-dlp', ['--version']),
      this.checkBinary('ffmpeg', ['-version']),
      this.checkBinary('zbarimg', ['--version']),
    ]);

    const geminiKey = this.configService.get<string>('GEMINI_API_KEY', '').trim();
    const geminiModel =
      this.configService
        .get<string>('GEMINI_VISION_MODEL', 'gemini-3.5-flash-lite')
        .trim() || 'gemini-3.5-flash-lite';
    const cookiesBrowser = this.configService
      .get<string>('YOUTUBE_COOKIES_BROWSER', '')
      .trim();
    const cookiesFile = this.resolveCookiesFilePath();
    const cookiesSource: 'FILE' | 'BROWSER' | 'NONE' = cookiesFile
      ? 'FILE'
      : cookiesBrowser
        ? 'BROWSER'
        : 'NONE';
    return {
      ytDlpInstalled,
      ffmpegInstalled,
      zbarInstalled,
      geminiConfigured: Boolean(geminiKey),
      cookiesConfigured: cookiesSource !== 'NONE',
      cookiesSource,
      geminiModel,
    };
  }

  getJobStatus(videoId: string): VideoAnalysisJobStatus | null {
    return this.jobs.get(videoId) || null;
  }

  async startAnalysisJob(
    video: {
      id: string;
      youtubeVideoId: string;
      durationSeconds: number;
      visibility: string;
    },
    dto: AnalyzeVideoDto,
    onCompleted: (detections: DetectedWaybillItem[]) => Promise<void>,
  ): Promise<VideoAnalysisJobStatus> {
    const existing = this.jobs.get(video.id);
    if (
      existing &&
      ['DOWNLOADING', 'EXTRACTING_FRAMES', 'ANALYZING_FRAMES', 'SAVING'].includes(
        existing.stage,
      )
    ) {
      return existing;
    }

    const caps = await this.getCapabilities();
    if (!caps.ytDlpInstalled || !caps.ffmpegInstalled) {
      throw new BadRequestException(
        'Máy chủ chưa cài yt-dlp hoặc ffmpeg để quét khung hình video. Hãy chạy: winget install yt-dlp.yt-dlp Gyan.FFmpeg rồi khởi động lại API.',
      );
    }

    if (!caps.geminiConfigured && !caps.zbarInstalled) {
      throw new BadRequestException(
        'Chưa cấu hình GEMINI_API_KEY trong apps/api/.env (hoặc zbarimg) để AI Vision đọc mã vận đơn từ khung hình video.',
      );
    }

    const duration =
      video.durationSeconds > 0 ? video.durationSeconds : 3600;
    const startSec = Math.max(0, Math.min(dto.startSec ?? 0, duration));
    const endSec = dto.fullVideo
      ? duration
      : Math.min(
        duration,
        Math.max(startSec + 10, dto.endSec && dto.endSec > startSec ? dto.endSec : startSec + 300),
      );
    const intervalSec = Math.max(2, Math.min(60, dto.intervalSec ?? 5));

    const job: VideoAnalysisJobStatus = {
      jobId: randomUUID(),
      videoId: video.id,
      stage: 'DOWNLOADING',
      progressPercent: 5,
      startSec,
      endSec,
      intervalSec,
      framesTotal: 0,
      framesProcessed: 0,
      detectedCount: 0,
      detectedItems: [],
      error: null,
      startedAt: new Date().toISOString(),
      finishedAt: null,
    };

    this.jobs.set(video.id, job);

    // Chạy bất đồng bộ không khóa HTTP request
    void this.executePipeline(video, job, caps, onCompleted);

    return job;
  }

  private async executePipeline(
    video: {
      id: string;
      youtubeVideoId: string;
      visibility: string;
    },
    job: VideoAnalysisJobStatus,
    caps: VideoAnalyzerCapabilities,
    onCompleted: (detections: DetectedWaybillItem[]) => Promise<void>,
  ): Promise<void> {
    const jobDir = path.join(this.workRoot, job.jobId);
    const framesDir = path.join(jobDir, 'frames');
    fs.mkdirSync(framesDir, { recursive: true });

    try {
      // 1. Download requested segment via yt-dlp
      const cookieArgs = this.buildCookieArgs();
      const videoFile = path.join(jobDir, 'segment.mp4');
      const section = `*${job.startSec}-${job.endSec}`;
      const url = `https://www.youtube.com/watch?v=${video.youtubeVideoId}`;

      await execFileAsync(
        resolveMediaBinary('yt-dlp'),
        [
          ...cookieArgs,
          '--download-sections',
          section,
          '--force-keyframes-at-cuts',
          '-f',
          'bestvideo[height<=720][ext=mp4]/best[height<=720][ext=mp4]/best[ext=mp4]/best',
          '-o',
          videoFile,
          url,
        ],
        { timeout: 300_000, env: buildMediaExecEnv() },
      );

      if (!fs.existsSync(videoFile)) {
        throw new Error(
          'Không tải được đoạn video từ YouTube. Nếu video ở chế độ Riêng tư (Private), hãy cấu hình YOUTUBE_COOKIES_BROWSER="chrome" hoặc YOUTUBE_COOKIES_FILE trong apps/api/.env.',
        );
      }

      // 2. Extract frames every intervalSec seconds via ffmpeg
      job.stage = 'EXTRACTING_FRAMES';
      job.progressPercent = 30;

      await execFileAsync(
        resolveMediaBinary('ffmpeg'),
        [
          '-y',
          '-i',
          videoFile,
          '-vf',
          `fps=1/${job.intervalSec}`,
          '-q:v',
          '3',
          path.join(framesDir, 'frame_%05d.jpg'),
        ],
        { timeout: 180_000, env: buildMediaExecEnv() },
      );

      const frameFiles = fs
        .readdirSync(framesDir)
        .filter((f) => f.endsWith('.jpg'))
        .sort();

      job.framesTotal = frameFiles.length;
      job.stage = 'ANALYZING_FRAMES';
      job.progressPercent = 45;

      const rawDetections: DetectedWaybillItem[] = [];

      // 3A. Optional zbarimg barcode scan (fast local)
      if (caps.zbarInstalled && frameFiles.length > 0) {
        for (let i = 0; i < frameFiles.length; i++) {
          const fullFramePath = path.join(framesDir, frameFiles[i]);
          const ts = job.startSec + i * job.intervalSec;
          const zbarFound = await this.scanFrameWithZbar(fullFramePath, ts);
          rawDetections.push(...zbarFound);
        }
      }

      // 3B. Gemini Vision batch scan (reads shipping labels in top-down packing videos)
      if (caps.geminiConfigured && frameFiles.length > 0) {
        const batchSize = 6;
        for (let i = 0; i < frameFiles.length; i += batchSize) {
          const slice = frameFiles.slice(i, i + batchSize).map((file, offset) => ({
            filePath: path.join(framesDir, file),
            timestampSec: job.startSec + (i + offset) * job.intervalSec,
          }));

          const batchDetections = await this.analyzeBatchWithGemini(
            slice,
            caps.geminiModel,
          );
          rawDetections.push(...batchDetections);

          job.framesProcessed = Math.min(
            frameFiles.length,
            i + slice.length,
          );
          job.progressPercent =
            45 + Math.round((job.framesProcessed / frameFiles.length) * 45);
        }
      } else {
        job.framesProcessed = frameFiles.length;
      }

      // 4. Deduplicate consecutive frames of the same orderCode (keep earliest timestamp of each packing/return appearance)
      const deduped = this.deduplicateDetections(rawDetections);

      job.stage = 'SAVING';
      job.progressPercent = 95;
      job.detectedItems = deduped;
      job.detectedCount = deduped.length;

      await onCompleted(deduped);

      job.stage = 'COMPLETED';
      job.progressPercent = 100;
      job.finishedAt = new Date().toISOString();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Video analysis job failed (${video.id}): ${msg}`);
      job.stage = 'FAILED';
      job.error =
        msg.includes('Could not copy Chrome cookie database') ||
          msg.includes('Failed to decrypt with DPAPI')
          ? 'Chrome/Edge trên Windows khóa giải mã cookie trực tiếp. Hãy dùng tiện ích "Get cookies.txt LOCALLY" xuất file youtube-cookies.txt (khi đang mở youtube.com), lưu vào apps/api/youtube-cookies.txt và cấu hình YOUTUBE_COOKIES_FILE="youtube-cookies.txt" trong apps/api/.env.'
          : msg.includes('Sign in') || msg.includes('Private video')
            ? 'Video đang ở chế độ Riêng tư (Private). Hãy cấu hình YOUTUBE_COOKIES_FILE="youtube-cookies.txt" trong apps/api/.env để yt-dlp truy cập được video riêng tư.'
            : msg.slice(0, 320);
      job.finishedAt = new Date().toISOString();
    } finally {
      fs.rmSync(jobDir, { recursive: true, force: true });
    }
  }

  private async analyzeBatchWithGemini(
    frames: Array<{ filePath: string; timestampSec: number }>,
    model: string,
  ): Promise<DetectedWaybillItem[]> {
    const apiKey = this.configService.get<string>('GEMINI_API_KEY', '').trim();
    if (!apiKey) return [];

    const parts: Array<Record<string, unknown>> = [
      {
        text: [
          'You are an e-commerce packing station vision inspector for Vietnamese TikTok Shop and Shopee orders.',
          'Inspect each image frame below (each frame has an explicit timestampSec).',
          'Extract ONLY clearly readable shipping waybill / order codes printed on shipping labels (examples: SPXVN..., SPE..., TT..., VN..., 84..., 579..., J&T/GHN/GHTK/Best/ViettelPost tracking IDs).',
          'CRITICAL RULES:',
          '- NEVER guess, fabricate, or hallucinate an order code if the label text is blurry or unreadable.',
          '- If a frame has no clearly readable waybill/order code, omit it.',
          '- Return ONLY a JSON array: [{"timestampSec": number, "orderCode": string, "platform": "TIKTOK_SHOP" | "SHOPEE" | "LOCAL", "confidence": number, "note": string}].',
          '- Return [] if nothing is clearly readable.',
        ].join('\n'),
      },
    ];

    for (const f of frames) {
      const b64 = fs.readFileSync(f.filePath).toString('base64');
      parts.push({ text: `Frame timestampSec=${f.timestampSec}` });
      parts.push({
        inlineData: {
          mimeType: 'image/jpeg',
          data: b64,
        },
      });
    }

    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts }],
            generationConfig: {
              temperature: 0.1,
              responseMimeType: 'application/json',
            },
          }),
        },
      );

      if (!res.ok) {
        const errText = await res.text();
        this.logger.warn(`Gemini Vision API ${res.status}: ${errText.slice(0, 200)}`);
        throw new Error(`Gemini Vision API (${res.status}): ${errText.slice(0, 180)}`);
      }

      const json = (await res.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };
      const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
      const parsed = JSON.parse(rawText);
      if (!Array.isArray(parsed)) return [];

      const valid: DetectedWaybillItem[] = [];
      for (const item of parsed) {
        const code = String(item?.orderCode || '')
          .trim()
          .replace(/[^A-Z0-9-]/gi, '')
          .toUpperCase();
        if (code.length < 6) continue;
        const ts = Number(item?.timestampSec);
        if (!Number.isFinite(ts) || ts < 0) continue;

        const platRaw = String(item?.platform || '').toUpperCase();
        const platform: OrderVideoPlatform =
          platRaw === 'SHOPEE' || code.startsWith('SPX') || code.startsWith('SPE')
            ? 'SHOPEE'
            : platRaw === 'LOCAL'
              ? 'LOCAL'
              : 'TIKTOK_SHOP';

        valid.push({
          orderCode: code,
          platform,
          timestampSec: Math.floor(ts),
          confidence: Number(item?.confidence) || 0.9,
          note: String(item?.note || 'AI Vision phát hiện mã vận đơn trên khung hình').slice(
            0,
            200,
          ),
        });
      }
      return valid;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Gemini Vision error: ${msg}`);
      if (msg.startsWith('Gemini Vision API')) {
        throw err;
      }
      return [];
    }
  }

  private async scanFrameWithZbar(
    framePath: string,
    timestampSec: number,
  ): Promise<DetectedWaybillItem[]> {
    try {
      const { stdout } = await execFileAsync(
        'zbarimg',
        ['--quiet', '--raw', framePath],
        { timeout: 5000 },
      );
      const lines = stdout
        .split(/\r?\n/)
        .map((l) => l.trim().toUpperCase())
        .filter((l) => /^[A-Z0-9-]{8,30}$/.test(l));

      return lines.map((code) => ({
        orderCode: code,
        platform:
          code.startsWith('SPX') || code.startsWith('SPE')
            ? 'SHOPEE'
            : 'TIKTOK_SHOP',
        timestampSec,
        confidence: 0.99,
        note: 'Barcode/QR tự động đọc từ khung hình video (zbar)',
      }));
    } catch {
      return [];
    }
  }

  private deduplicateDetections(
    items: DetectedWaybillItem[],
  ): DetectedWaybillItem[] {
    const sorted = [...items].sort((a, b) => a.timestampSec - b.timestampSec);
    const result: DetectedWaybillItem[] = [];
    const lastSeenByCode = new Map<string, number>();

    for (const item of sorted) {
      const prevTs = lastSeenByCode.get(item.orderCode);
      // Nếu cùng 1 mã xuất hiện liên tiếp trong vòng 180 giây -> cùng 1 lần đóng gói, giữ mốc xuất hiện đầu tiên
      if (prevTs !== undefined && item.timestampSec - prevTs < 180) {
        continue;
      }
      lastSeenByCode.set(item.orderCode, item.timestampSec);
      result.push(item);
    }
    return result;
  }

    getDefaultCookiesFilePath(): string {
      return path.resolve(__dirname, '..', '..', '..', 'youtube-cookies.txt');
    }

    saveCookiesFile(rawContent: string): {
      cookiesConfigured: boolean;
      cookiesSource: 'FILE';
      cookieLinesCount: number;
    } {
      const normalized = rawContent.replace(/^\uFEFF/, '').trim();
      const dataLines = normalized
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l.length > 0 && !l.startsWith('#'));

      const ytLines = dataLines.filter((l) => {
        const cols = l.split('\t');
        return (
          cols.length >= 6 &&
          (cols[0].toLowerCase().includes('youtube.com') ||
            cols[0].toLowerCase().includes('google.com'))
        );
      });

      if (ytLines.length === 0) {
        throw new BadRequestException(
          'Tệp cookies.txt không đúng định dạng Netscape hoặc chưa chứa cookie của youtube.com. Hãy mở youtube.com rồi xuất bằng tiện ích "Get cookies.txt LOCALLY".',
        );
      }

      const header = normalized.startsWith('# Netscape HTTP Cookie File')
        ? ''
        : '# Netscape HTTP Cookie File\n';
      const targetPath = this.getDefaultCookiesFilePath();
      fs.writeFileSync(targetPath, `${header}${normalized}\n`, 'utf8');

      return {
        cookiesConfigured: true,
        cookiesSource: 'FILE',
        cookieLinesCount: ytLines.length,
      };
    }

    resolveCookiesFilePath(): string | null {
      const raw = this.configService
        .get<string>('YOUTUBE_COOKIES_FILE', '')
        .trim();
      const candidates: string[] = [];
      if (raw) {
        candidates.push(
          raw,
          path.resolve(process.cwd(), raw),
          path.resolve(__dirname, '..', '..', '..', raw),
        );
      }
      candidates.push(
        this.getDefaultCookiesFilePath(),
        path.resolve(process.cwd(), 'youtube-cookies.txt'),
      );
      for (const candidate of candidates) {
        if (candidate && fs.existsSync(candidate)) {
          return candidate;
        }
      }
      return null;
    }

  private buildCookieArgs(): string[] {
    const cookiesFile = this.resolveCookiesFilePath();
    if (cookiesFile) {
      return ['--cookies', cookiesFile];
    }
    const cookiesBrowser = this.configService
      .get<string>('YOUTUBE_COOKIES_BROWSER', '')
      .trim();
    if (cookiesBrowser) {
      return ['--cookies-from-browser', cookiesBrowser];
    }
    return [];
  }

  private async checkBinary(bin: string, args: string[]): Promise<boolean> {
    try {
      await execFileAsync(resolveMediaBinary(bin), args, {
        timeout: 5000,
        env: buildMediaExecEnv(),
      });
      return true;
    } catch {
      return false;
    }
  }
}

