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
  SearchOrderInVideoDto,
} from './dto/order-videos.dto';
import { buildMediaExecEnv, resolveMediaBinary } from './media-bin.util';

const execFileAsync = promisify(execFile);

export type PackingPackageType = 'BOX' | 'BAG' | 'MAILER' | 'UNKNOWN';
export type TwoStepStatus = 'CONFIRMED' | 'FALLBACK_NEXT_BILL';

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
  /** Mốc bắt đầu (Bước 1: Nhận bill) */
  timestampSec: number;
  /** Bước 1: Thời điểm nhận diện bill / đọc mã vận đơn */
  billReceivedSec: number;
  /** Bước 2: Thời điểm xác nhận bill được dán lên vật thể (Box / bao bì / túi gói) = thao tác cuối */
  billPastedSec: number | null;
  /** Đã xác nhận đủ 2 bước (Nhận bill -> Dán lên box/bao bì) hay dùng mốc đơn kế tiếp */
  twoStepConfirmed: boolean;
  step2Status: TwoStepStatus;
  packageType: PackingPackageType;
  suggestedStartSec?: number;
  suggestedEndSec?: number;
  confidence: number;
  note: string;
  step2Note?: string;
  matchedTarget?: boolean;
  /** Ảnh chụp khung hình Bước 1 (Nhận bill) */
  framePreviewDataUrl?: string;
  /** Ảnh chụp khung hình Bước 2 (Dán bill lên box/bao bì — thao tác cuối) */
  pastedFramePreviewDataUrl?: string;
}

interface RawVisionEvent {
  timestampSec: number;
  eventType: 'BILL_RECEIVED' | 'BILL_PASTED';
  orderCode: string;
  platform: OrderVideoPlatform;
  packageType: PackingPackageType;
  confidence: number;
  matchedTarget: boolean;
  note: string;
}

export type VideoAnalysisMode = 'FULL_SCAN' | 'ORDER_SEARCH';
export type VideoPlatformFilter = 'ALL' | OrderVideoPlatform;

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
  mode: VideoAnalysisMode;
  targetQuery: string | null;
  platformFilter: VideoPlatformFilter;
  stage: VideoAnalysisStage;
  progressPercent: number;
  startSec: number;
  endSec: number;
  intervalSec: number;
  framesTotal: number;
  framesProcessed: number;
  detectedCount: number;
  detectedItems: DetectedWaybillItem[];
  matchedCount: number;
  matchedItems: DetectedWaybillItem[];
  /** Số đơn đã xác nhận đủ 2 bước (Bước 1 Nhận bill + Bước 2 Dán lên Box/Bao bì) */
  confirmedTwoStepCount: number;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
}

@Injectable()
export class VideoAnalyzerService {
  private readonly logger = new Logger(VideoAnalyzerService.name);
  private readonly jobs = new Map<string, VideoAnalysisJobStatus>();
  private readonly cancelledJobIds = new Set<string>();
  private readonly workRoot = path.join(os.tmpdir(), 'bonzstore-video-analyze');

  constructor(private readonly configService: ConfigService) {}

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

  cancelJob(videoId: string): { cancelled: boolean } {
    const existing = this.jobs.get(videoId);
    if (
      !existing ||
      !['DOWNLOADING', 'EXTRACTING_FRAMES', 'ANALYZING_FRAMES', 'SAVING'].includes(
        existing.stage,
      )
    ) {
      return { cancelled: false };
    }
    this.cancelledJobIds.add(existing.jobId);
    existing.stage = 'FAILED';
    existing.error = 'Đã hủy tác vụ quét theo yêu cầu người dùng.';
    existing.finishedAt = new Date().toISOString();
    return { cancelled: true };
  }

  async startOrderSearchJob(
    video: {
      id: string;
      youtubeVideoId: string;
      durationSeconds: number;
      visibility: string;
    },
    dto: SearchOrderInVideoDto,
    onCompleted: (detections: DetectedWaybillItem[]) => Promise<void>,
  ): Promise<VideoAnalysisJobStatus> {
    const cleanedQuery = dto.query.trim();
    if (cleanedQuery.length < 3) {
      throw new BadRequestException(
        'Vui lòng nhập ít nhất 3 ký tự mã đơn hàng / mã vận đơn hoặc từ khóa cần tìm.',
      );
    }

    return this.launchJob(
      video,
      {
        mode: 'ORDER_SEARCH',
        targetQuery: cleanedQuery,
        platformFilter: dto.platformFilter ?? 'ALL',
        startSec: dto.startSec ?? 0,
        endSec: dto.endSec,
        fullVideo: dto.fullVideo ?? true,
        intervalSec: dto.intervalSec ?? 5,
        stopOnFirstMatch: dto.stopOnFirstMatch ?? true,
      },
      onCompleted,
    );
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
    return this.launchJob(
      video,
      {
        mode: 'FULL_SCAN',
        targetQuery: null,
        platformFilter: dto.platformFilter ?? 'ALL',
        startSec: dto.startSec ?? 0,
        endSec: dto.endSec,
        fullVideo: dto.fullVideo ?? false,
        intervalSec: dto.intervalSec ?? 5,
        stopOnFirstMatch: false,
      },
      onCompleted,
    );
  }

  private async launchJob(
    video: {
      id: string;
      youtubeVideoId: string;
      durationSeconds: number;
      visibility: string;
    },
    opts: {
      mode: VideoAnalysisMode;
      targetQuery: string | null;
      platformFilter: VideoPlatformFilter;
      startSec: number;
      endSec?: number;
      fullVideo: boolean;
      intervalSec: number;
      stopOnFirstMatch: boolean;
    },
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

    const duration = video.durationSeconds > 0 ? video.durationSeconds : 3600;
    const startSec = Math.max(0, Math.min(opts.startSec ?? 0, duration));
    const endSec = opts.fullVideo
      ? duration
      : Math.min(
          duration,
          Math.max(
            startSec + 10,
            opts.endSec && opts.endSec > startSec ? opts.endSec : startSec + 300,
          ),
        );
    const intervalSec = Math.max(2, Math.min(60, opts.intervalSec ?? 5));

    const job: VideoAnalysisJobStatus = {
      jobId: randomUUID(),
      videoId: video.id,
      mode: opts.mode,
      targetQuery: opts.targetQuery,
      platformFilter: opts.platformFilter,
      stage: 'DOWNLOADING',
      progressPercent: 5,
      startSec,
      endSec,
      intervalSec,
      framesTotal: 0,
      framesProcessed: 0,
      detectedCount: 0,
      detectedItems: [],
      matchedCount: 0,
      matchedItems: [],
      confirmedTwoStepCount: 0,
      error: null,
      startedAt: new Date().toISOString(),
      finishedAt: null,
    };

    this.jobs.set(video.id, job);

    // Chạy bất đồng bộ không khóa HTTP request
    void this.executePipeline(
      video,
      job,
      caps,
      opts.stopOnFirstMatch,
      onCompleted,
    );

    return job;
  }

  private async executePipeline(
    video: {
      id: string;
      youtubeVideoId: string;
      visibility: string;
      durationSeconds?: number;
    },
    job: VideoAnalysisJobStatus,
    caps: VideoAnalyzerCapabilities,
    stopOnFirstMatch: boolean,
    onCompleted: (detections: DetectedWaybillItem[]) => Promise<void>,
  ): Promise<void> {
    const jobDir = path.join(this.workRoot, job.jobId);
    const framesDir = path.join(jobDir, 'frames');
    fs.mkdirSync(framesDir, { recursive: true });

    try {
      // 1. Download requested segment via yt-dlp (up to 1080p for sharper shipping label text)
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
          'bestvideo[height<=1080][ext=mp4]/best[height<=1080][ext=mp4]/best[ext=mp4]/best',
          '-o',
          videoFile,
          url,
        ],
        { timeout: 300_000, env: buildMediaExecEnv() },
      );

      if (this.cancelledJobIds.has(job.jobId)) return;

      if (!fs.existsSync(videoFile)) {
        throw new Error(
          'Không tải được đoạn video từ YouTube. Nếu video ở chế độ Riêng tư (Private), hãy nạp file cookies.txt xuất từ cửa sổ Ẩn danh (Incognito).',
        );
      }

      // 2. Extract crisp JPEG frames every intervalSec seconds via ffmpeg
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
          '2',
          path.join(framesDir, 'frame_%05d.jpg'),
        ],
        { timeout: 180_000, env: buildMediaExecEnv() },
      );

      if (this.cancelledJobIds.has(job.jobId)) return;

      const frameFiles = fs
        .readdirSync(framesDir)
        .filter((f) => f.endsWith('.jpg'))
        .sort();

      const framePathByTs = new Map<number, string>();
      frameFiles.forEach((file, idx) => {
        framePathByTs.set(
          job.startSec + idx * job.intervalSec,
          path.join(framesDir, file),
        );
      });

      job.framesTotal = frameFiles.length;
      job.stage = 'ANALYZING_FRAMES';
      job.progressPercent = 45;

      const rawEvents: RawVisionEvent[] = [];

      // 3A. Optional zbarimg barcode scan (Bước 1 nhanh bằng mã vạch cục bộ)
      if (caps.zbarInstalled && frameFiles.length > 0) {
        for (let i = 0; i < frameFiles.length; i++) {
          if (this.cancelledJobIds.has(job.jobId)) return;
          const fullFramePath = path.join(framesDir, frameFiles[i]);
          const ts = job.startSec + i * job.intervalSec;
          const zbarFound = await this.scanFrameWithZbar(
            fullFramePath,
            ts,
            job.targetQuery,
          );
          rawEvents.push(...zbarFound);
        }
      }

      // 3B. Gemini Vision 2-Step batch scan:
      //     Bước 1: Nhận bill (BILL_RECEIVED)
      //     Bước 2: Khi bill được dán lên vật thể (Box, bao bì) -> xác nhận thao tác cuối (BILL_PASTED)
      if (caps.geminiConfigured && frameFiles.length > 0) {
        const batchSize = 6;
        let activeBillContext: { orderCode: string; receivedSec: number } | null =
          null;
        let targetMatchFoundAtBatch = -1;

        for (let i = 0; i < frameFiles.length; i += batchSize) {
          if (this.cancelledJobIds.has(job.jobId)) return;

          const slice = frameFiles.slice(i, i + batchSize).map((file, offset) => ({
            filePath: path.join(framesDir, file),
            timestampSec: job.startSec + (i + offset) * job.intervalSec,
          }));

          const batchEvents = await this.analyzeBatchTwoStepWithGemini(
            slice,
            caps.geminiModel,
            job.targetQuery,
            job.platformFilter,
            activeBillContext,
          );
          rawEvents.push(...batchEvents);

          // Cập nhật ngữ cảnh đơn đang mở (đã nhận bill ở Bước 1, chờ Bước 2 dán lên box/bao bì)
          for (const ev of batchEvents) {
            if (ev.eventType === 'BILL_RECEIVED' && ev.orderCode) {
              activeBillContext = {
                orderCode: ev.orderCode,
                receivedSec: ev.timestampSec,
              };
            } else if (ev.eventType === 'BILL_PASTED') {
              activeBillContext = null;
            }
          }

          job.framesProcessed = Math.min(frameFiles.length, i + slice.length);
          job.progressPercent =
            45 + Math.round((job.framesProcessed / frameFiles.length) * 45);

          // Trong chế độ Tìm đơn mục tiêu + dừng sớm:
          // Chờ đến khi xác nhận đủ Bước 2 (Dán bill lên Box/Bao bì) HOẶC xuất hiện bill đơn mới HOẶC tối đa 3 batch (~90s) sau khi thấy Bước 1
          if (job.mode === 'ORDER_SEARCH' && stopOnFirstMatch) {
            const batchIdx = Math.floor(i / batchSize);
            const targetStep1 = rawEvents.find(
              (e) => e.matchedTarget && e.eventType === 'BILL_RECEIVED',
            );
            if (targetStep1) {
              if (targetMatchFoundAtBatch === -1) {
                targetMatchFoundAtBatch = batchIdx;
              }
              const targetStep2Confirmed = rawEvents.some(
                (e) =>
                  e.eventType === 'BILL_PASTED' &&
                  e.timestampSec >= targetStep1.timestampSec &&
                  (e.matchedTarget ||
                    !e.orderCode ||
                    e.orderCode === targetStep1.orderCode),
              );
              const nextDifferentBillAppeared = rawEvents.some(
                (e) =>
                  e.eventType === 'BILL_RECEIVED' &&
                  e.timestampSec > targetStep1.timestampSec + 5 &&
                  e.orderCode !== targetStep1.orderCode,
              );
              if (
                targetStep2Confirmed ||
                nextDifferentBillAppeared ||
                batchIdx - targetMatchFoundAtBatch >= 3
              ) {
                break;
              }
            }
          }
        }
      } else {
        job.framesProcessed = frameFiles.length;
      }

      if (this.cancelledJobIds.has(job.jobId)) return;

      // 4. State Machine ghép cặp 2 bước: Bước 1 (Nhận bill) -> Bước 2 (Dán bill lên box/bao bì = thao tác cuối)
      const maxDur =
        video.durationSeconds && video.durationSeconds > 0
          ? video.durationSeconds
          : job.endSec;
      const paired = this.pairTwoStepDetections(rawEvents, maxDur);

      // Tạo ảnh chụp khung hình thu gọn (360px) cho cả Bước 1 (Nhận bill) & Bước 2 (Dán lên Box/Bao bì)
      const itemsForSnapshot =
        job.mode === 'ORDER_SEARCH'
          ? paired.filter((d) => d.matchedTarget).slice(0, 6)
          : paired.slice(0, 6);

      for (const item of itemsForSnapshot) {
        const step1Frame = this.findNearestFramePath(
          framePathByTs,
          item.billReceivedSec,
        );
        if (step1Frame) {
          item.framePreviewDataUrl = await this.createFramePreviewDataUrl(
            step1Frame,
            jobDir,
          );
        }
        if (item.billPastedSec !== null) {
          const step2Frame = this.findNearestFramePath(
            framePathByTs,
            item.billPastedSec,
          );
          if (step2Frame) {
            item.pastedFramePreviewDataUrl =
              await this.createFramePreviewDataUrl(step2Frame, jobDir);
          }
        }
      }

      const matchedItems =
        job.mode === 'ORDER_SEARCH'
          ? paired.filter(
              (d) =>
                d.matchedTarget &&
                (job.platformFilter === 'ALL' ||
                  d.platform === job.platformFilter),
            )
          : job.platformFilter === 'ALL'
            ? paired
            : paired.filter((d) => d.platform === job.platformFilter);

      job.stage = 'SAVING';
      job.progressPercent = 95;
      job.detectedItems = paired;
      job.detectedCount = paired.length;
      job.matchedItems = matchedItems;
      job.matchedCount = matchedItems.length;
      job.confirmedTwoStepCount = paired.filter((d) => d.twoStepConfirmed).length;

      await onCompleted(paired);

      job.stage = 'COMPLETED';
      job.progressPercent = 100;
      job.finishedAt = new Date().toISOString();
    } catch (err) {
      if (this.cancelledJobIds.has(job.jobId)) return;
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Video analysis job failed (${video.id}): ${msg}`);
      job.stage = 'FAILED';
      job.error = this.formatPipelineError(msg);
      job.finishedAt = new Date().toISOString();
    } finally {
      this.cancelledJobIds.delete(job.jobId);
      fs.rmSync(jobDir, { recursive: true, force: true });
    }
  }

  formatPipelineError(msg: string): string {
    if (
      msg.includes('cookies are no longer valid') ||
      msg.includes('rotated in the browser')
    ) {
      return 'File cookies.txt đã bị YouTube tự xoay vòng (hết hạn) do xuất từ tab Chrome đang mở. Cách khắc phục chuẩn: mở cửa sổ Ẩn danh (Incognito) → đăng nhập YouTube → xuất cookies.txt → ĐÓNG NGAY cửa sổ Ẩn danh → nạp file vừa xuất vào nút "Đổi cookies.txt".';
    }
    if (
      msg.includes('Could not copy Chrome cookie database') ||
      msg.includes('Failed to decrypt with DPAPI')
    ) {
      return 'Chrome/Edge trên Windows khóa giải mã cookie trực tiếp. Hãy mở cửa sổ Ẩn danh → đăng nhập YouTube → xuất file cookies.txt bằng tiện ích "Get cookies.txt LOCALLY" → đóng cửa sổ Ẩn danh rồi bấm nút "Nạp file cookies.txt" ngay trong popup.';
    }
    if (msg.includes('Sign in') || msg.includes('Private video')) {
      return 'Video đang ở chế độ Riêng tư (Private). Hãy nạp file cookies.txt (xuất từ cửa sổ Ẩn danh của YouTube) bằng nút "Nạp file cookies.txt" trong popup để tải và quét video.';
    }
    return msg.slice(0, 320);
  }

  /**
   * AI Vision 2-Step Recognition:
   * - Bước 1 (BILL_RECEIVED): Nhận diện phiếu vận đơn / bill và đọc mã vận đơn.
   * - Bước 2 (BILL_PASTED): Nhận diện khi bill được dán lên một vật thể (Box / hộp carton / túi gói / bao bì) -> xác nhận thao tác cuối.
   */
  private async analyzeBatchTwoStepWithGemini(
    frames: Array<{ filePath: string; timestampSec: number }>,
    model: string,
    targetQuery: string | null,
    platformFilter: VideoPlatformFilter,
    activeBillContext: { orderCode: string; receivedSec: number } | null,
  ): Promise<RawVisionEvent[]> {
    const apiKey = this.configService.get<string>('GEMINI_API_KEY', '').trim();
    if (!apiKey) return [];

    const platformHint =
      platformFilter === 'SHOPEE'
        ? 'PLATFORM FOCUS: SHOPEE ONLY — prioritize Shopee / SPX Express shipping labels (codes starting with SPXVN..., SPE..., VN..., orange/SPX layout). Set platform="SHOPEE" for Shopee bills and skip non-Shopee bills unless needed for next-order boundary.'
        : platformFilter === 'TIKTOK_SHOP'
          ? 'PLATFORM FOCUS: TIKTOK SHOP ONLY — prioritize TikTok Shop shipping labels (codes starting with TT..., 84..., 579..., J&T/LEX/Ninja/BEST TikTok Shop layout). Set platform="TIKTOK_SHOP" for TikTok Shop bills and skip non-TikTok bills unless needed for next-order boundary.'
          : platformFilter === 'LOCAL'
            ? 'PLATFORM FOCUS: LOCAL / INTERNAL ORDERS ONLY — prioritize internal BonzStore handwritten/direct bills or local courier labels (set platform="LOCAL").'
            : 'PLATFORM FOCUS: ALL platforms (Shopee, TikTok Shop, and Local/Internal bills).';

    const instructionLines = [
      'You are an e-commerce packing station vision inspector for Vietnamese TikTok Shop, Shopee, and Local orders.',
      'Inspect the chronological image frames below (each frame has an explicit timestampSec).',
      platformHint,
      'YOU MUST FOLLOW A STRICT 2-STEP PACKING DETECTION WORKFLOW:',
      '  STEP 1 — eventType: "BILL_RECEIVED":',
      '    Detect when a shipping label / waybill (bill) appears on the table or in the worker\'s hand and extract the clearly readable waybill / order code (examples: SPXVN..., SPE..., TT..., VN..., 84..., 579..., J&T/GHN/GHTK/Best/ViettelPost tracking IDs).',
      '  STEP 2 — eventType: "BILL_PASTED" (FINAL ACTION CONFIRMATION):',
      '    Detect when the shipping label / bill is visibly PASTED / STUCK / AFFIXED onto a physical package (carton box, cardboard box, poly mailer, bubble wrap bag, or parcel packaging — packageType: "BOX" | "BAG" | "MAILER").',
      '    This confirms the final packing step for the current order! Even if the label text is too small/tilted to re-read during Step 2, still emit eventType "BILL_PASTED" with the active orderCode (or "" if unknown).',
    ];

    if (activeBillContext) {
      instructionLines.push(
        `CURRENT ACTIVE ORDER FROM STEP 1 (awaiting Step 2 pasting onto box/bag): orderCode="${activeBillContext.orderCode}" (bill received at ${activeBillContext.receivedSec}s).`,
        'Watch carefully in these frames for when this bill is pasted/affixed onto a box, poly bag, or package — emit eventType="BILL_PASTED" with that orderCode as soon as you see it attached to the package!',
      );
    }

    if (targetQuery) {
      instructionLines.push(
        `PRIMARY TARGET TO SEARCH FOR: "${targetQuery}"`,
        `1. Mark "matchedTarget": true if a Step 1 bill or visual item matches "${targetQuery}" (exact, last 4-6 digits, or partial match), OR if Step 2 confirms pasting that target order's bill onto a box/package.`,
        '2. ALSO extract any OTHER clearly readable Step 1 waybill codes and Step 2 pasting actions in these frames (matchedTarget: false) so clip boundaries are exact.',
      );
    }

    instructionLines.push(
      'CRITICAL RULES:',
      '- NEVER guess, fabricate, or hallucinate an order code in Step 1 if the label text is blurry or unreadable.',
      '- Only emit "BILL_PASTED" when the shipping label is genuinely placed/stuck onto a box, bag, or wrapped parcel (NOT when it is still loose on the empty table or just held flat in hand).',
      '- Return ONLY a JSON array: [{"timestampSec": number, "eventType": "BILL_RECEIVED" | "BILL_PASTED", "orderCode": string, "platform": "TIKTOK_SHOP" | "SHOPEE" | "LOCAL", "packageType": "BOX" | "BAG" | "MAILER" | "UNKNOWN", "confidence": number, "matchedTarget": boolean, "note": string}].',
      '- Write "note" concisely in Vietnamese (e.g. "Bước 1: Nhận bill SPXVN..." or "Bước 2: Đã dán bill lên thùng carton — thao tác cuối").',
      '- Return [] if neither Step 1 nor Step 2 is clearly observed.',
    );

    const parts: Array<Record<string, unknown>> = [
      { text: instructionLines.join('\n') },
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

    const compactTarget = targetQuery
      ? targetQuery.toUpperCase().replace(/[^A-Z0-9]/g, '')
      : '';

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
        this.logger.warn(
          `Gemini Vision API ${res.status}: ${errText.slice(0, 200)}`,
        );
        throw new Error(
          `Gemini Vision API (${res.status}): ${errText.slice(0, 180)}`,
        );
      }

      const json = (await res.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };
      const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
      const parsed = JSON.parse(rawText);
      if (!Array.isArray(parsed)) return [];

      const valid: RawVisionEvent[] = [];
      for (const item of parsed) {
        const ts = Number(item?.timestampSec);
        if (!Number.isFinite(ts) || ts < 0) continue;

        const eventTypeRaw = String(item?.eventType || 'BILL_RECEIVED')
          .trim()
          .toUpperCase();
        const eventType: 'BILL_RECEIVED' | 'BILL_PASTED' =
          eventTypeRaw === 'BILL_PASTED' ? 'BILL_PASTED' : 'BILL_RECEIVED';

        let code = String(item?.orderCode || '')
          .trim()
          .replace(/[^A-Z0-9-]/gi, '')
          .toUpperCase();

        const isMatchedByAi = Boolean(item?.matchedTarget);
        if (
          eventType === 'BILL_RECEIVED' &&
          code.length < 4 &&
          isMatchedByAi &&
          compactTarget.length >= 3
        ) {
          code = compactTarget;
        }
        // Bước 1 bắt buộc có mã vận đơn rõ ràng; Bước 2 cho phép orderCode rỗng (sẽ gắn vào đơn đang mở ở Bước 1)
        if (eventType === 'BILL_RECEIVED' && code.length < 4) continue;

        const compactCode = code.replace(/[^A-Z0-9]/g, '');
        const matchedTarget = Boolean(
          targetQuery &&
            (isMatchedByAi ||
              (compactTarget.length >= 3 &&
                compactCode.length >= 3 &&
                (compactCode.includes(compactTarget) ||
                  compactTarget.includes(compactCode)))),
        );

        const platRaw = String(item?.platform || '').toUpperCase();
        const platform: OrderVideoPlatform =
          platRaw === 'SHOPEE' || code.startsWith('SPX') || code.startsWith('SPE')
            ? 'SHOPEE'
            : platRaw === 'LOCAL'
              ? 'LOCAL'
              : platRaw === 'TIKTOK_SHOP' || code.startsWith('TT')
                ? 'TIKTOK_SHOP'
                : platformFilter !== 'ALL'
                  ? platformFilter
                  : 'TIKTOK_SHOP';

        const pkgRaw = String(item?.packageType || '').toUpperCase();
        const packageType: PackingPackageType =
          pkgRaw === 'BOX' || pkgRaw === 'BAG' || pkgRaw === 'MAILER'
            ? pkgRaw
            : eventType === 'BILL_PASTED'
              ? 'BOX'
              : 'UNKNOWN';

        valid.push({
          timestampSec: Math.floor(ts),
          eventType,
          orderCode: code,
          platform,
          packageType,
          confidence: Number(item?.confidence) || 0.9,
          matchedTarget,
          note: String(
            item?.note ||
              (eventType === 'BILL_PASTED'
                ? 'Bước 2: Đã dán bill lên hộp/bao bì — xác nhận thao tác cuối'
                : 'Bước 1: Nhận bill vận đơn trên khung hình'),
          ).slice(0, 200),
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

  /**
   * State Machine nhận diện 2 bước:
   * - Bước 1 (BILL_RECEIVED): Mở đơn tại billReceivedSec (startSec).
   * - Bước 2 (BILL_PASTED): Khi bill được dán lên Box/Bao bì -> chốt thao tác cuối (endSec = billPastedSec + 3s, twoStepConfirmed = true).
   * - Nếu không thấy Bước 2 trước khi xuất hiện bill tiếp theo -> fallback cắt tại mốc bill kế tiếp (hoặc +90s nếu là đơn cuối).
   */
  private pairTwoStepDetections(
    events: RawVisionEvent[],
    maxDur: number,
  ): DetectedWaybillItem[] {
    const sorted = [...events].sort((a, b) => {
      if (a.timestampSec !== b.timestampSec) {
        return a.timestampSec - b.timestampSec;
      }
      // Trong cùng 1 giây, xử lý BILL_RECEIVED trước BILL_PASTED
      if (a.eventType === b.eventType) return 0;
      return a.eventType === 'BILL_RECEIVED' ? -1 : 1;
    });

    const completed: DetectedWaybillItem[] = [];
    let active: DetectedWaybillItem | null = null;
    const lastCompletedByCode = new Map<string, number>();

    const finalizeActiveAsFallback = (nextStartSec?: number) => {
      if (!active) return;
      const start = active.billReceivedSec;
      const end =
        typeof nextStartSec === 'number' && nextStartSec > start
          ? nextStartSec
          : Math.min(maxDur, start + 90);
      active.suggestedStartSec = start;
      active.suggestedEndSec = Math.max(start + 5, end);
      active.twoStepConfirmed = false;
      active.step2Status = 'FALLBACK_NEXT_BILL';
      completed.push(active);
      lastCompletedByCode.set(active.orderCode, active.billReceivedSec);
      active = null;
    };

    for (const ev of sorted) {
      if (ev.eventType === 'BILL_RECEIVED') {
        // Bỏ qua nếu trùng mã đang mở trong vòng 180s (vẫn đang đóng cùng 1 đơn)
        if (
          active &&
          active.orderCode === ev.orderCode &&
          ev.timestampSec - active.billReceivedSec < 180
        ) {
          if (ev.matchedTarget) active.matchedTarget = true;
          continue;
        }

        // Bỏ qua nếu vừa hoàn tất đúng mã này trong vòng 120s (cùng 1 lần đóng gói)
        const prevDoneTs = lastCompletedByCode.get(ev.orderCode);
        if (prevDoneTs !== undefined && ev.timestampSec - prevDoneTs < 120) {
          continue;
        }

        // Nếu có đơn trước đang mở mà chưa thấy Bước 2 -> chốt đơn trước tại mốc đơn mới này
        if (active) {
          finalizeActiveAsFallback(ev.timestampSec);
        }

        active = {
          orderCode: ev.orderCode,
          platform: ev.platform,
          timestampSec: ev.timestampSec,
          billReceivedSec: ev.timestampSec,
          billPastedSec: null,
          twoStepConfirmed: false,
          step2Status: 'FALLBACK_NEXT_BILL',
          packageType: 'UNKNOWN',
          confidence: ev.confidence,
          note: ev.note,
          matchedTarget: ev.matchedTarget,
        };
      } else if (ev.eventType === 'BILL_PASTED') {
        // Gắn Bước 2 (Dán bill lên box/bao bì) vào đơn đang mở hợp lệ
        if (!active) continue;
        const matchesActiveCode =
          !ev.orderCode || ev.orderCode === active.orderCode;
        const delta = ev.timestampSec - active.billReceivedSec;
        if (!matchesActiveCode || delta < 0 || delta > 600) continue;

        active.billPastedSec = ev.timestampSec;
        active.twoStepConfirmed = true;
        active.step2Status = 'CONFIRMED';
        active.packageType =
          ev.packageType !== 'UNKNOWN' ? ev.packageType : 'BOX';
        active.step2Note = ev.note;
        if (ev.matchedTarget) active.matchedTarget = true;
        // Cộng đệm +3s sau khi dán bill để clip thấy rõ thao tác vuốt dán cuối cùng
        active.suggestedStartSec = active.billReceivedSec;
        active.suggestedEndSec = Math.min(
          maxDur,
          Math.max(active.billReceivedSec + 5, ev.timestampSec + 3),
        );
        active.note = `${active.note} · ${ev.note}`.slice(0, 220);

        completed.push(active);
        lastCompletedByCode.set(active.orderCode, active.billReceivedSec);
        active = null;
      }
    }

    if (active) {
      finalizeActiveAsFallback();
    }

    return completed;
  }

  private async scanFrameWithZbar(
    framePath: string,
    timestampSec: number,
    targetQuery: string | null,
  ): Promise<RawVisionEvent[]> {
    try {
      const { stdout } = await execFileAsync(
        resolveMediaBinary('zbarimg'),
        ['--quiet', '--raw', framePath],
        { timeout: 5000, env: buildMediaExecEnv() },
      );
      const compactTarget = targetQuery
        ? targetQuery.toUpperCase().replace(/[^A-Z0-9]/g, '')
        : '';
      const lines = stdout
        .split(/\r?\n/)
        .map((l) => l.trim().toUpperCase())
        .filter((l) => /^[A-Z0-9-]{6,30}$/.test(l));

      return lines.map((code) => {
        const compactCode = code.replace(/[^A-Z0-9]/g, '');
        const matchedTarget = Boolean(
          compactTarget.length >= 3 &&
            (compactCode.includes(compactTarget) ||
              compactTarget.includes(compactCode)),
        );
        return {
          timestampSec,
          eventType: 'BILL_RECEIVED' as const,
          orderCode: code,
          platform:
            code.startsWith('SPX') || code.startsWith('SPE')
              ? 'SHOPEE'
              : 'TIKTOK_SHOP',
          packageType: 'UNKNOWN' as const,
          confidence: 0.99,
          matchedTarget,
          note: 'Bước 1: Đọc mã vạch bill từ khung hình (zbar)',
        };
      });
    } catch {
      return [];
    }
  }

  private findNearestFramePath(
    framePathByTs: Map<number, string>,
    targetTs: number,
  ): string | null {
    let bestPath: string | null = null;
    let bestDiff = Number.POSITIVE_INFINITY;
    for (const [ts, filePath] of framePathByTs.entries()) {
      const diff = Math.abs(ts - targetTs);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestPath = filePath;
      }
    }
    return bestPath;
  }

  private async createFramePreviewDataUrl(
    framePath: string,
    jobDir: string,
  ): Promise<string | undefined> {
    try {
      const thumbPath = path.join(
        jobDir,
        `thumb_${randomUUID().slice(0, 8)}.jpg`,
      );
      await execFileAsync(
        resolveMediaBinary('ffmpeg'),
        [
          '-y',
          '-i',
          framePath,
          '-vf',
          'scale=360:-1',
          '-q:v',
          '6',
          thumbPath,
        ],
        { timeout: 10_000, env: buildMediaExecEnv() },
      );
      if (!fs.existsSync(thumbPath)) return undefined;
      const b64 = fs.readFileSync(thumbPath).toString('base64');
      return `data:image/jpeg;base64,${b64}`;
    } catch {
      return undefined;
    }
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
