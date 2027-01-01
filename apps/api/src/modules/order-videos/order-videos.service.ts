import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { execFile } from 'child_process';
import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { promisify } from 'util';
import { ADMIN_MANAGER_ROLES } from '../../common/constants/rbac.constants';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../database/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { buildMediaExecEnv, resolveMediaBinary } from './media-bin.util';
import {
  AddManualVideoDto,
  AnalyticsQueryDto,
  AnalyzeVideoDto,
  BarcodeScanDto,
  BulkMatchOrdersByTimeDto,
  CreateClipDto,
  CreateOccurrenceDto,
  MatchOrderByTimeDto,
  OrderVideoClassification,
  OrderVideoOrdersQueryDto,
  OrderVideoPlatform,
  OrderVideoSource,
  SearchOrderInVideoDto,
  UpdateOccurrenceDto,
  UploadYouTubeCookiesDto,
  VideosListQueryDto,
  VideoVisibility,
} from './dto/order-videos.dto';
import {
  DetectedWaybillItem,
  PackingPackageType,
  VideoAnalyzerService,
} from './video-analyzer.service';

const execFileAsync = promisify(execFile);

export type YouTubeEnvMode = 'development' | 'production';

interface ResolvedYouTubeEnvConfig {
  activeEnv: YouTubeEnvMode;
  clientId: string;
  clientSecret: string;
  apiKey: string;
  redirectUri: string;
  oauthConfigured: boolean;
  apiKeyConfigured: boolean;
}

export interface YouTubeConnectionStore {
  connected: boolean;
  mode: 'OAUTH' | 'DISCONNECTED';
  envMode?: YouTubeEnvMode | null;
  channelId: string | null;
  channelTitle: string | null;
  channelThumbnail: string | null;
  lastSyncedAt: string | null;
  accessToken?: string | null;
  refreshToken?: string | null;
  tokenExpiresAt?: number | null;
}

export interface OrderLiveVideoRecord {
  id: string;
  youtubeVideoId: string;
  title: string;
  description?: string;
  thumbnailUrl: string;
  publishedAt: string;
  actualStartTime?: string | null;
  actualEndTime?: string | null;
  durationSeconds: number;
  visibility: VideoVisibility;
  liveStatus: 'LIVE' | 'COMPLETED' | 'UPCOMING';
  ocrStatus: 'IDLE' | 'COMPLETED';
  lastOcrAt: string | null;
  createdAt: string;
}

export interface OrderVideoOccurrenceRecord {
  id: string;
  orderCode: string;
  platform: OrderVideoPlatform;
  videoId: string;
  timestampSec: number;
  startSec: number;
  endSec: number;
  /** Bước 1: Thời điểm nhận bill */
  billReceivedSec?: number;
  /** Bước 2: Thời điểm dán bill lên hộp/bao bì (thao tác cuối) */
  billPastedSec?: number | null;
  /** true = đã xác nhận đủ 2 bước (Nhận bill -> Dán lên box/bao bì) */
  twoStepConfirmed?: boolean;
  packageType?: PackingPackageType;
  manualRange?: boolean;
  classification: OrderVideoClassification;
  manualOverride: boolean;
  source: OrderVideoSource;
  confidence: number;
  note: string;
  recordedAt: string;
  createdBy: string;
}

export interface OrderVideoClipSegment {
  videoId: string;
  youtubeVideoId: string;
  videoTitle: string;
  startSec: number;
  endSec: number;
  label: string;
  classification: OrderVideoClassification;
}

export interface OrderVideoClipRecord {
  id: string;
  title: string;
  orderCode: string;
  clipType: 'SINGLE' | 'STITCHED';
  segments: OrderVideoClipSegment[];
  totalDurationSec: number;
  exportStatus: 'VIRTUAL_READY' | 'EXPORTING' | 'EXPORTED' | 'EXPORT_FAILED';
  exportFileName: string | null;
  exportError: string | null;
  createdAt: string;
  createdBy: string;
}

interface OrderVideosStorePayload {
  youtube: YouTubeConnectionStore;
  videos: OrderLiveVideoRecord[];
  occurrences: OrderVideoOccurrenceRecord[];
  clips: OrderVideoClipRecord[];
  updatedAt: string;
}

const KV_ORDER_VIDEOS_KEY = 'bonzstore_order_videos_v1';
const YOUTUBE_SCOPES = 'https://www.googleapis.com/auth/youtube.readonly';
const LEGACY_SANDBOX_YOUTUBE_IDS = new Set([
  'jfKfPfyJRdk',
  '5qap5aO4i9A',
  'DWcJFNfaw9c',
  '4xDzrJKXOOY',
  '21X5lGlDOfg',
  'n61ULEU7CO0',
]);
const LEGACY_SANDBOX_ORDER_CODES = new Set([
  'TT579482019384',
  'SPXVN0492817263',
  'TT579499102211',
  'SPXVN0493001122',
  'TT579511889900',
]);

@Injectable()
export class OrderVideosService implements OnModuleInit {
  private readonly logger = new Logger(OrderVideosService.name);
  private initializedFromDb = false;

  private youtube: YouTubeConnectionStore = {
    connected: false,
    mode: 'DISCONNECTED',
    envMode: null,
    channelId: null,
    channelTitle: null,
    channelThumbnail: null,
    lastSyncedAt: null,
  };
  private videos: OrderLiveVideoRecord[] = [];
  private occurrences: OrderVideoOccurrenceRecord[] = [];
  private clips: OrderVideoClipRecord[] = [];

  // CSRF state store for OAuth 2.0 callbacks
  private readonly oauthStates = new Map<
    string,
    { userId: string; envMode: YouTubeEnvMode; expiresAt: number }
  >();

  private readonly exportDir = path.join(os.tmpdir(), 'bonzstore-video-clips');

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly videoAnalyzer: VideoAnalyzerService,
    private readonly notificationsService: NotificationsService,
  ) { }

  async onModuleInit() {
    await this.ensureInitialized();
  }

  private assertAdminOrManager(currentUser?: AuthenticatedUser): void {
    if (!currentUser) return;
    const roleCode = currentUser.role?.code || '';
    if (!ADMIN_MANAGER_ROLES.includes(roleCode as any)) {
      throw new ForbiddenException(
        'Chỉ Quản lý cửa hàng (STORE_MANAGER) và Super Admin mới được phép truy cập phân hệ Video Đóng Gói / Trả Hàng',
      );
    }
  }

  /**
   * Đọc 1 bộ key YouTube chuẩn từ .env của môi trường đang chạy (Dev: .env / .env.development, Prod: .env / .env.production)
   */
  private getYouTubeEnvConfig(): ResolvedYouTubeEnvConfig {
    const nodeEnv = this.configService
      .get<string>('NODE_ENV', 'development')
      .trim()
      .toLowerCase();

    const activeEnv: YouTubeEnvMode =
      nodeEnv === 'production' ? 'production' : 'development';

    const clientId = this.configService
      .get<string>('YOUTUBE_CLIENT_ID', '')
      .trim();
    const clientSecret = this.configService
      .get<string>('YOUTUBE_CLIENT_SECRET', '')
      .trim();
    const apiKey = this.configService
      .get<string>('YOUTUBE_API_KEY', '')
      .trim();
    const redirectUri =
      this.configService.get<string>('YOUTUBE_REDIRECT_URI', '').trim() ||
      `http://localhost:${this.configService.get<number>('PORT', 4000)}/api/order-videos/youtube/callback`;

    return {
      activeEnv,
      clientId,
      clientSecret,
      apiKey,
      redirectUri,
      oauthConfigured: Boolean(clientId && clientSecret),
      apiKeyConfigured: Boolean(apiKey),
    };
  }

  getDashboardRedirectUrl(
    status: 'connected' | 'error',
    reason?: string,
  ): string {
    const base = this.configService.get<string>(
      'DASHBOARD_URL',
      'http://localhost:5173',
    );
    const params = new URLSearchParams({ youtube: status });
    if (reason) params.set('reason', reason);
    return `${base.replace(/\/$/, '')}/order-videos?${params.toString()}`;
  }

  private async ensureInitialized(): Promise<void> {
    if (this.initializedFromDb) return;
    try {
      await this.prisma.client.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "app_kv_store" (
          "key" TEXT PRIMARY KEY,
          "value" JSONB NOT NULL,
          "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      const rows = await this.prisma.client.$queryRawUnsafe<
        Array<{ value: OrderVideosStorePayload & { youtube?: { mode?: string } } }>
      >(
        `SELECT "value" FROM "app_kv_store" WHERE "key" = $1 LIMIT 1`,
        KV_ORDER_VIDEOS_KEY,
      );

      if (rows && rows.length > 0 && rows[0].value) {
        const stored = rows[0].value;
        const storedMode = String(stored.youtube?.mode || '');
        // Dọn sạch dữ liệu sandbox/fake cũ nếu trước đây từng bật chế độ sandbox
        if (storedMode === 'SANDBOX') {
          this.youtube = {
            connected: false,
            mode: 'DISCONNECTED',
            envMode: null,
            channelId: null,
            channelTitle: null,
            channelThumbnail: null,
            lastSyncedAt: null,
          };
          this.videos = [];
          this.occurrences = [];
          this.clips = [];
          this.initializedFromDb = true;
          await this.persistToDb();
          return;
        }

        if (stored.youtube) {
          this.youtube = {
            ...stored.youtube,
            mode:
              stored.youtube.mode === 'OAUTH' ? 'OAUTH' : 'DISCONNECTED',
          };
        }
        if (Array.isArray(stored.videos)) this.videos = stored.videos;
        if (Array.isArray(stored.occurrences)) {
          this.occurrences = stored.occurrences;
        }
        if (Array.isArray(stored.clips)) this.clips = stored.clips;

        // Dọn sạch các bản ghi fake Sandbox cũ nếu còn sót lại sau khi nối OAuth
        const removedSandboxVideoIds = new Set(
          this.videos
            .filter((vid) => LEGACY_SANDBOX_YOUTUBE_IDS.has(vid.youtubeVideoId))
            .map((vid) => vid.id),
        );
        const beforeCounts =
          this.videos.length + this.occurrences.length + this.clips.length;
        if (removedSandboxVideoIds.size > 0) {
          this.videos = this.videos.filter(
            (vid) => !removedSandboxVideoIds.has(vid.id),
          );
        }
        this.occurrences = this.occurrences.filter(
          (occ) =>
            !removedSandboxVideoIds.has(occ.videoId) &&
            !LEGACY_SANDBOX_ORDER_CODES.has(occ.orderCode),
        );
        this.clips = this.clips.filter(
          (clip) =>
            !LEGACY_SANDBOX_ORDER_CODES.has(clip.orderCode) &&
            !clip.segments.some((s) =>
              LEGACY_SANDBOX_YOUTUBE_IDS.has(s.youtubeVideoId),
            ),
        );
        const afterCounts =
          this.videos.length + this.occurrences.length + this.clips.length;
        if (afterCounts !== beforeCounts) {
          await this.persistToDb();
        }
      }
      this.initializedFromDb = true;
    } catch (err) {
      this.logger.warn(
        `Unable to initialize order_videos from DB: ${err instanceof Error ? err.message : String(err)}`,
      );
      this.initializedFromDb = true;
    }
  }

  private async persistToDb(): Promise<void> {
    try {
      const payload: OrderVideosStorePayload = {
        youtube: this.youtube,
        videos: this.videos,
        occurrences: this.occurrences,
        clips: this.clips,
        updatedAt: new Date().toISOString(),
      };
      await this.prisma.client.$executeRawUnsafe(
        `
        INSERT INTO "app_kv_store" ("key", "value", "updated_at")
        VALUES ($1, $2::jsonb, NOW())
        ON CONFLICT ("key")
        DO UPDATE SET "value" = EXCLUDED."value", "updated_at" = NOW();
        `,
        KV_ORDER_VIDEOS_KEY,
        JSON.stringify(payload),
      );
    } catch (err) {
      this.logger.warn(
        `Unable to persist order_videos to DB: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  // ==================== YOUTUBE OAUTH 2.0 & SYNC (REAL DATA ONLY) ====================

  async getYouTubeStatus(currentUser?: AuthenticatedUser) {
    this.assertAdminOrManager(currentUser);
    await this.ensureInitialized();
    const envCfg = this.getYouTubeEnvConfig();

    return {
      connected: this.youtube.connected,
      mode: this.youtube.mode,
      activeEnv: envCfg.activeEnv,
      redirectUri: envCfg.redirectUri,
      channelId: this.youtube.channelId,
      channelTitle: this.youtube.channelTitle,
      channelThumbnail: this.youtube.channelThumbnail,
      lastSyncedAt: this.youtube.lastSyncedAt,
      oauthConfigured: envCfg.oauthConfigured,
      apiKeyConfigured: envCfg.apiKeyConfigured,
      totalVideos: this.videos.length,
    };
  }

  async createYouTubeAuthUrl(currentUser: AuthenticatedUser) {
    this.assertAdminOrManager(currentUser);
    await this.ensureInitialized();
    const envCfg = this.getYouTubeEnvConfig();

    if (!envCfg.oauthConfigured) {
      return {
        oauthConfigured: false,
        activeEnv: envCfg.activeEnv,
        authUrl: null,
        message:
          'Chưa cấu hình YOUTUBE_CLIENT_ID và YOUTUBE_CLIENT_SECRET trong file .env của máy chủ.',
      };
    }

    const state = randomUUID();
    this.oauthStates.set(state, {
      userId: currentUser.id,
      envMode: envCfg.activeEnv,
      expiresAt: Date.now() + 10 * 60 * 1000,
    });

    const params = new URLSearchParams({
      client_id: envCfg.clientId,
      redirect_uri: envCfg.redirectUri,
      response_type: 'code',
      scope: YOUTUBE_SCOPES,
      access_type: 'offline',
      prompt: 'consent',
      state,
    });

    return {
      oauthConfigured: true,
      activeEnv: envCfg.activeEnv,
      authUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
    };
  }

  async handleOAuthCallback(code?: string, state?: string): Promise<string> {
    await this.ensureInitialized();
    const envCfg = this.getYouTubeEnvConfig();

    if (!code || !state) {
      return this.getDashboardRedirectUrl('error', 'missing_code');
    }

    const storedState = this.oauthStates.get(state);
    this.oauthStates.delete(state);
    if (!storedState || storedState.expiresAt < Date.now()) {
      return this.getDashboardRedirectUrl('error', 'invalid_state');
    }

    try {
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: envCfg.clientId,
          client_secret: envCfg.clientSecret,
          redirect_uri: envCfg.redirectUri,
          grant_type: 'authorization_code',
        }),
      });

      if (!tokenRes.ok) {
        return this.getDashboardRedirectUrl('error', 'token_exchange_failed');
      }

      const tokenJson = (await tokenRes.json()) as {
        access_token: string;
        refresh_token?: string;
        expires_in?: number;
      };

      const channelRes = await fetch(
        'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true',
        {
          headers: { Authorization: `Bearer ${tokenJson.access_token}` },
        },
      );

      let channelId: string | null = null;
      let channelTitle = 'YouTube Channel';
      let channelThumbnail: string | null = null;

      if (channelRes.ok) {
        const channelJson = (await channelRes.json()) as {
          items?: Array<{
            id: string;
            snippet?: {
              title?: string;
              thumbnails?: { default?: { url?: string } };
            };
          }>;
        };
        const ch = channelJson.items?.[0];
        if (ch) {
          channelId = ch.id;
          channelTitle = ch.snippet?.title || channelTitle;
          channelThumbnail = ch.snippet?.thumbnails?.default?.url || null;
        }
      }

      this.youtube = {
        connected: true,
        mode: 'OAUTH',
        envMode: envCfg.activeEnv,
        channelId,
        channelTitle,
        channelThumbnail,
        lastSyncedAt: new Date().toISOString(),
        accessToken: tokenJson.access_token,
        refreshToken:
          tokenJson.refresh_token || this.youtube.refreshToken || null,
        tokenExpiresAt: Date.now() + (tokenJson.expires_in ?? 3600) * 1000,
      };

      await this.persistToDb();
      await this.syncYouTubeVideos();
      return this.getDashboardRedirectUrl('connected');
    } catch (err) {
      this.logger.error(
        `YouTube OAuth callback failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      return this.getDashboardRedirectUrl('error', 'oauth_exception');
    }
  }

  async disconnectYouTube(currentUser: AuthenticatedUser) {
    this.assertAdminOrManager(currentUser);
    await this.ensureInitialized();

    this.youtube = {
      connected: false,
      mode: 'DISCONNECTED',
      envMode: null,
      channelId: null,
      channelTitle: null,
      channelThumbnail: null,
      lastSyncedAt: null,
      accessToken: null,
      refreshToken: null,
      tokenExpiresAt: null,
    };

    await this.persistToDb();
    return { message: 'Đã ngắt kết nối kênh YouTube thành công' };
  }

  async syncYouTubeVideos(
    currentUser?: AuthenticatedUser,
    fullSync = true,
  ) {
    this.assertAdminOrManager(currentUser);
    await this.ensureInitialized();

    if (!this.youtube.connected || this.youtube.mode !== 'OAUTH') {
      throw new BadRequestException(
        'Vui lòng kết nối kênh YouTube bằng OAuth 2.0 (cấu hình key trong .env) trước khi đồng bộ video',
      );
    }

    const accessToken = await this.getValidOAuthAccessToken();
    const collectedVideoIds = new Set<string>();
    const broadcastMetaMap = new Map<
      string,
      {
        title?: string;
        description?: string;
        publishedAt?: string;
        thumbnailUrl?: string;
        visibility?: VideoVisibility;
        liveStatus?: OrderLiveVideoRecord['liveStatus'];
      }
    >();

    let pagesFetched = 0;
    const maxPages = fullSync ? 30 : 2; // 30 trang * 50 = tối đa 1.500 video

    // 1. Quét toàn bộ Uploads Playlist của kênh (lấy ĐẦY ĐỦ các sự kiện phát trực tiếp Riêng tư / Thiết bị di động như ~837 video trong YouTube Studio)
    const chRes = await fetch(
      'https://www.googleapis.com/youtube/v3/channels?part=contentDetails&mine=true',
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (chRes.ok) {
      const chJson = (await chRes.json()) as {
        items?: Array<{
          contentDetails?: { relatedPlaylists?: { uploads?: string } };
        }>;
      };
      const uploadsPlaylistId =
        chJson.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;

      if (uploadsPlaylistId) {
        let nextPageToken: string | undefined = undefined;
        for (let page = 0; page < maxPages; page++) {
          const url = new URL(
            'https://www.googleapis.com/youtube/v3/playlistItems',
          );
          url.searchParams.set('part', 'contentDetails');
          url.searchParams.set('playlistId', uploadsPlaylistId);
          url.searchParams.set('maxResults', '50');
          if (nextPageToken) url.searchParams.set('pageToken', nextPageToken);

          const plRes = await fetch(url.toString(), {
            headers: { Authorization: `Bearer ${accessToken}` },
          });
          if (!plRes.ok) break;

          pagesFetched++;
          const plJson = (await plRes.json()) as {
            nextPageToken?: string;
            items?: Array<{ contentDetails?: { videoId?: string } }>;
          };

          for (const item of plJson.items || []) {
            const vid = item.contentDetails?.videoId;
            if (vid) collectedVideoIds.add(vid);
          }

          if (!plJson.nextPageToken) break;
          nextPageToken = plJson.nextPageToken;
        }
      }
    }

    // 2. Đồng bộ phân trang toàn bộ liveBroadcasts (theo chuẩn YouTube Data API v3: broadcastStatus=all&maxResults=50&pageToken=...)
    let livePageToken: string | undefined = undefined;
    for (let page = 0; page < maxPages; page++) {
      const liveUrl = new URL(
        'https://www.googleapis.com/youtube/v3/liveBroadcasts',
      );
      liveUrl.searchParams.set('part', 'snippet,contentDetails,status');
      liveUrl.searchParams.set('broadcastStatus', 'all');
      liveUrl.searchParams.set('maxResults', '50');
      if (livePageToken) liveUrl.searchParams.set('pageToken', livePageToken);

      const bRes = await fetch(liveUrl.toString(), {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!bRes.ok) break;

      const bJson = (await bRes.json()) as {
        nextPageToken?: string;
        items?: Array<{
          id: string;
          snippet?: {
            title?: string;
            description?: string;
            publishedAt?: string;
            thumbnails?: { high?: { url?: string }; default?: { url?: string } };
          };
          status?: {
            lifeCycleStatus?: string;
            privacyStatus?: string;
          };
        }>;
      };
      for (const item of bJson.items || []) {
        collectedVideoIds.add(item.id);
        const lifeCycle = item.status?.lifeCycleStatus || 'complete';
        broadcastMetaMap.set(item.id, {
          title: item.snippet?.title,
          description: item.snippet?.description,
          publishedAt: item.snippet?.publishedAt,
          thumbnailUrl:
            item.snippet?.thumbnails?.high?.url ||
            item.snippet?.thumbnails?.default?.url,
          visibility: (
            item.status?.privacyStatus || 'PRIVATE'
          ).toUpperCase() as VideoVisibility,
          liveStatus:
            lifeCycle === 'live'
              ? 'LIVE'
              : lifeCycle === 'upcoming' || lifeCycle === 'ready'
                ? 'UPCOMING'
                : 'COMPLETED',
        });
      }

      if (!bJson.nextPageToken) break;
      livePageToken = bJson.nextPageToken;
    }

    // 3. Batch song song (5 batch x 50 = 250 video/lượt) để đồng bộ 837+ livestream chỉ mất ~3-5 giây
    const allIds = Array.from(collectedVideoIds);
    const batches: string[][] = [];
    for (let i = 0; i < allIds.length; i += 50) {
      batches.push(allIds.slice(i, i + 50));
    }

    let syncedCount = 0;
    let updatedCount = 0;

    for (let w = 0; w < batches.length; w += 5) {
      const wave = batches.slice(w, w + 5);
      const waveResults = await Promise.all(
        wave.map(async (batch) => {
          const detailsRes = await fetch(
            `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,status,liveStreamingDetails&id=${encodeURIComponent(batch.join(','))}`,
            { headers: { Authorization: `Bearer ${accessToken}` } },
          );
          if (!detailsRes.ok) return [];
          const detailsJson = (await detailsRes.json()) as {
            items?: Array<{
              id: string;
              snippet?: {
                title?: string;
                description?: string;
                publishedAt?: string;
                liveBroadcastContent?: string;
                thumbnails?: {
                  high?: { url?: string };
                  medium?: { url?: string };
                  default?: { url?: string };
                };
              };
              contentDetails?: { duration?: string };
              status?: { privacyStatus?: string };
              liveStreamingDetails?: {
                actualStartTime?: string;
                actualEndTime?: string;
                scheduledStartTime?: string;
              };
            }>;
          };
          return detailsJson.items || [];
        }),
      );

      for (const items of waveResults) {
        for (const item of items) {
          const fromBroadcast = broadcastMetaMap.get(item.id);
          // Chỉ lấy các video là sự kiện phát trực tiếp (có liveStreamingDetails hoặc nằm trong liveBroadcasts)
          if (!item.liveStreamingDetails && !fromBroadcast) continue;

          const durationSeconds = this.parseIso8601Duration(
            item.contentDetails?.duration,
          );
          const visibility = (
            item.status?.privacyStatus ||
            fromBroadcast?.visibility ||
            'PRIVATE'
          ).toUpperCase() as VideoVisibility;

          const liveContent = item.snippet?.liveBroadcastContent;
          const liveStatus: OrderLiveVideoRecord['liveStatus'] =
            liveContent === 'live'
              ? 'LIVE'
              : liveContent === 'upcoming'
                ? 'UPCOMING'
                : fromBroadcast?.liveStatus || 'COMPLETED';

          const actualStartTime =
            item.liveStreamingDetails?.actualStartTime ||
            item.liveStreamingDetails?.scheduledStartTime ||
            item.snippet?.publishedAt ||
            fromBroadcast?.publishedAt ||
            null;
          const actualEndTime =
            item.liveStreamingDetails?.actualEndTime ||
            (actualStartTime && durationSeconds > 0
              ? new Date(
                new Date(actualStartTime).getTime() + durationSeconds * 1000,
              ).toISOString()
              : null);

          const publishedAt =
            actualStartTime ||
            item.snippet?.publishedAt ||
            fromBroadcast?.publishedAt ||
            new Date().toISOString();

          const thumbnailUrl =
            item.snippet?.thumbnails?.high?.url ||
            item.snippet?.thumbnails?.medium?.url ||
            item.snippet?.thumbnails?.default?.url ||
            fromBroadcast?.thumbnailUrl ||
            `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`;

          const title =
            item.snippet?.title ||
            fromBroadcast?.title ||
            `YouTube Live ${item.id}`;
          const description =
            item.snippet?.description ?? fromBroadcast?.description ?? '';

          const existing = this.videos.find(
            (v) => v.youtubeVideoId === item.id,
          );
          if (existing) {
            existing.title = title;
            existing.description = description;
            existing.thumbnailUrl = thumbnailUrl;
            existing.publishedAt = publishedAt;
            existing.actualStartTime = actualStartTime;
            existing.actualEndTime = actualEndTime;
            existing.visibility = visibility;
            existing.liveStatus = liveStatus;
            if (durationSeconds > 0) existing.durationSeconds = durationSeconds;
            updatedCount++;
          } else {
            this.videos.push({
              id: randomUUID(),
              youtubeVideoId: item.id,
              title,
              description,
              thumbnailUrl,
              publishedAt,
              actualStartTime,
              actualEndTime,
              durationSeconds,
              visibility,
              liveStatus,
              ocrStatus: 'IDLE',
              lastOcrAt: null,
              createdAt: new Date().toISOString(),
            });
            syncedCount++;
          }
        }
      }
    }

    // Sắp xếp mới nhất lên đầu
    this.videos.sort(
      (a, b) =>
        new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime(),
    );

    this.youtube.lastSyncedAt = new Date().toISOString();
    await this.persistToDb();

    this.notificationsService.recordCrudEvent({
      module: 'ORDER_VIDEOS',
      action: 'UPDATE',
      titleVi: 'Đồng bộ livestream YouTube thành công',
      titleEn: 'Synced YouTube Livestreams',
      messageVi: `Đã đồng bộ ${this.videos.length} video livestream từ kênh ${this.youtube.channelTitle || 'YouTube'} (+${syncedCount} mới, ${updatedCount} cập nhật).`,
      messageEn: `Synced ${this.videos.length} livestreams from ${this.youtube.channelTitle || 'YouTube'} (+${syncedCount} new, ${updatedCount} updated).`,
      targetName: this.youtube.channelTitle || 'YouTube Live',
      targetLink: '/order-videos',
      currentUser,
    });

    return {
      syncedCount,
      updatedCount,
      pagesFetched,
      totalVideos: this.videos.length,
      lastSyncedAt: this.youtube.lastSyncedAt,
    };
  }

  private async getValidOAuthAccessToken(): Promise<string> {
    if (
      this.youtube.accessToken &&
      this.youtube.tokenExpiresAt &&
      this.youtube.tokenExpiresAt > Date.now() + 60_000
    ) {
      return this.youtube.accessToken;
    }

    if (!this.youtube.refreshToken) {
      throw new BadRequestException(
        'Phiên kết nối YouTube đã hết hạn. Vui lòng kết nối lại bằng OAuth 2.0.',
      );
    }

    const envCfg = this.getYouTubeEnvConfig();
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: envCfg.clientId,
        client_secret: envCfg.clientSecret,
        refresh_token: this.youtube.refreshToken,
        grant_type: 'refresh_token',
      }),
    });

    if (!res.ok) {
      throw new BadRequestException(
        'Không thể làm mới token YouTube. Vui lòng kết nối lại kênh.',
      );
    }

    const json = (await res.json()) as {
      access_token: string;
      expires_in?: number;
    };
    this.youtube.accessToken = json.access_token;
    this.youtube.tokenExpiresAt = Date.now() + (json.expires_in ?? 3600) * 1000;
    await this.persistToDb();
    return json.access_token;
  }

  private async fetchYouTubeVideoMetadata(youtubeVideoId: string): Promise<{
    title?: string;
    description?: string;
    publishedAt?: string;
    durationSeconds?: number;
    visibility?: VideoVisibility;
    thumbnailUrl?: string;
  } | null> {
    const envCfg = this.getYouTubeEnvConfig();
    let url = `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,status&id=${encodeURIComponent(youtubeVideoId)}`;
    const headers: Record<string, string> = {};

    if (this.youtube.connected && this.youtube.mode === 'OAUTH') {
      try {
        const token = await this.getValidOAuthAccessToken();
        headers.Authorization = `Bearer ${token}`;
      } catch {
        // Fallback to API Key if configured
      }
    }

    if (!headers.Authorization) {
      if (!envCfg.apiKey) return null;
      url += `&key=${encodeURIComponent(envCfg.apiKey)}`;
    }

    try {
      const res = await fetch(url, { headers });
      if (!res.ok) return null;
      const json = (await res.json()) as {
        items?: Array<{
          snippet?: {
            title?: string;
            description?: string;
            publishedAt?: string;
            thumbnails?: { high?: { url?: string }; default?: { url?: string } };
          };
          contentDetails?: { duration?: string };
          status?: { privacyStatus?: string };
        }>;
      };
      const item = json.items?.[0];
      if (!item) return null;
      return {
        title: item.snippet?.title,
        description: item.snippet?.description,
        publishedAt: item.snippet?.publishedAt,
        durationSeconds: this.parseIso8601Duration(
          item.contentDetails?.duration,
        ),
        visibility: (
          item.status?.privacyStatus || 'UNLISTED'
        ).toUpperCase() as VideoVisibility,
        thumbnailUrl:
          item.snippet?.thumbnails?.high?.url ||
          item.snippet?.thumbnails?.default?.url,
      };
    } catch {
      return null;
    }
  }

  // ==================== VIDEOS & REAL OCR / DESCRIPTION EXTRACTION ====================

  async listVideos(
    query: VideosListQueryDto,
    currentUser: AuthenticatedUser,
  ) {
    this.assertAdminOrManager(currentUser);
    await this.ensureInitialized();

    const page = query.page || 1;
    const limit = query.limit || 10;
    const search = (query.search || '').trim().toLowerCase();

    let list = [...this.videos].sort(
      (a, b) =>
        new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime(),
    );

    if (search) {
      list = list.filter(
        (v) =>
          v.title.toLowerCase().includes(search) ||
          v.youtubeVideoId.toLowerCase().includes(search),
      );
    }

    const total = list.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const offset = (page - 1) * limit;

    const data = list.slice(offset, offset + limit).map((v) => {
      const videoOccs = this.occurrences.filter((o) => o.videoId === v.id);
      const packingCount = videoOccs.filter(
        (o) => o.classification === 'PACKING',
      ).length;
      const returnCount = videoOccs.filter(
        (o) => o.classification === 'RETURN',
      ).length;
      return {
        ...v,
        detectedCount: videoOccs.length,
        packingCount,
        returnCount,
      };
    });

    return {
      data,
      meta: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1,
      },
    };
  }

  async addManualVideo(
    dto: AddManualVideoDto,
    currentUser: AuthenticatedUser,
  ) {
    this.assertAdminOrManager(currentUser);
    await this.ensureInitialized();

    const youtubeVideoId = this.extractYouTubeVideoId(dto.youtubeUrlOrId);
    if (!youtubeVideoId) {
      throw new BadRequestException(
        'Link hoặc mã YouTube Video ID không hợp lệ',
      );
    }

    const duplicate = this.videos.find(
      (v) => v.youtubeVideoId === youtubeVideoId,
    );
    if (duplicate) {
      throw new BadRequestException(
        'Video YouTube này đã tồn tại trong danh sách theo dõi',
      );
    }

    const ytMeta = await this.fetchYouTubeVideoMetadata(youtubeVideoId);

    const nowIso = new Date().toISOString();
    const record: OrderLiveVideoRecord = {
      id: randomUUID(),
      youtubeVideoId,
      title: dto.title.trim() || ytMeta?.title || `YouTube Video ${youtubeVideoId}`,
      thumbnailUrl:
        ytMeta?.thumbnailUrl ||
        `https://i.ytimg.com/vi/${youtubeVideoId}/hqdefault.jpg`,
      publishedAt: dto.publishedAt || ytMeta?.publishedAt || nowIso,
      durationSeconds:
        ytMeta?.durationSeconds && ytMeta.durationSeconds > 0
          ? ytMeta.durationSeconds
          : dto.durationSeconds || 3600,
      visibility: ytMeta?.visibility || dto.visibility || 'UNLISTED',
      liveStatus: 'COMPLETED',
      ocrStatus: 'IDLE',
      lastOcrAt: null,
      createdAt: nowIso,
    };

    this.videos.unshift(record);
    await this.persistToDb();

    this.notificationsService.recordCrudEvent({
      module: 'ORDER_VIDEOS',
      action: 'CREATE',
      titleVi: 'Thêm video YouTube theo dõi mới',
      titleEn: 'Added YouTube Video',
      messageVi: `Đã thêm video "${record.title}" (${record.youtubeVideoId}) vào danh sách theo dõi đóng gói/trả hàng.`,
      messageEn: `Added video "${record.title}" (${record.youtubeVideoId}) to packing/return tracking.`,
      targetName: record.title,
      targetLink: '/order-videos',
      currentUser,
    });

    return record;
  }

  /**
   * Quét nhận diện thật (KHÔNG tạo dữ liệu giả):
   * - Đọc mô tả / timestamp chapters thật từ YouTube Data API v3 để trích xuất các dòng có mốc thời gian + mã đơn TikTok/Shopee.
   * - Nếu không tìm thấy mã đơn thật nào, trả về detectedCount = 0 trung thực.
   */
  async runOcrScanOnVideo(videoId: string, currentUser: AuthenticatedUser) {
    this.assertAdminOrManager(currentUser);
    await this.ensureInitialized();

    const video = this.videos.find((v) => v.id === videoId);
    if (!video) {
      throw new NotFoundException('Không tìm thấy video YouTube cần quét OCR');
    }

    const ytMeta = await this.fetchYouTubeVideoMetadata(video.youtubeVideoId);
    const detectedNew: OrderVideoOccurrenceRecord[] = [];

    if (ytMeta?.description) {
      const parsedEntries = this.parseOrderTimestampsFromText(
        ytMeta.description,
      );
      for (const entry of parsedEntries) {
        const duplicate = this.occurrences.some(
          (o) =>
            o.videoId === video.id &&
            o.orderCode === entry.orderCode &&
            Math.abs(o.timestampSec - entry.timestampSec) < 5,
        );
        if (duplicate) continue;

        const maxDur = video.durationSeconds > 0 ? video.durationSeconds : 86400;
        const occ: OrderVideoOccurrenceRecord = {
          id: randomUUID(),
          orderCode: entry.orderCode,
          platform: entry.platform,
          videoId: video.id,
          timestampSec: entry.timestampSec,
          startSec: entry.timestampSec,
          endSec: Math.min(maxDur, entry.timestampSec + 90),
          manualRange: false,
          classification: 'PACKING',
          manualOverride: false,
          source: 'OCR_AUTO',
          confidence: 0.95,
          note: entry.note,
          recordedAt: new Date(
            new Date(video.publishedAt).getTime() + entry.timestampSec * 1000,
          ).toISOString(),
          createdBy: currentUser.email,
        };
        this.occurrences.push(occ);
        this.reclassifyOrder(occ.orderCode);
        detectedNew.push(occ);
      }
      this.recomputeVideoBoundaries(video.id);
    }

    video.ocrStatus = 'COMPLETED';
    video.lastOcrAt = new Date().toISOString();
    await this.persistToDb();

    return {
      videoId: video.id,
      detectedCount: detectedNew.length,
      occurrences: detectedNew,
      hasYouTubeMetadataAccess: Boolean(ytMeta),
    };
  }

  async getSystemCapabilities(currentUser: AuthenticatedUser) {
    this.assertAdminOrManager(currentUser);
    return this.videoAnalyzer.getCapabilities();
  }

  async uploadYouTubeCookies(
    dto: UploadYouTubeCookiesDto,
    currentUser: AuthenticatedUser,
  ) {
    this.assertAdminOrManager(currentUser);
    const res = this.videoAnalyzer.saveCookiesFile(dto.content);
    this.notificationsService.recordCrudEvent({
      module: 'ORDER_VIDEOS',
      action: 'UPDATE',
      titleVi: 'Cập nhật file YouTube cookies.txt',
      titleEn: 'Updated YouTube cookies.txt',
      messageVi: `Đã nạp tệp youtube-cookies.txt (${res.cookieLinesCount} mục) phục vụ quét AI & cắt video Riêng tư.`,
      messageEn: `Uploaded youtube-cookies.txt (${res.cookieLinesCount} entries) for Private video AI scanning & clipping.`,
      targetName: 'youtube-cookies.txt',
      targetLink: '/order-videos',
      currentUser,
    });
    return res;
  }

  async startVideoAnalysis(
    videoId: string,
    dto: AnalyzeVideoDto,
    currentUser: AuthenticatedUser,
  ) {
    this.assertAdminOrManager(currentUser);
    await this.ensureInitialized();

    const video = this.videos.find((v) => v.id === videoId);
    if (!video) {
      throw new NotFoundException('Không tìm thấy video livestream cần phân tích');
    }

    return this.videoAnalyzer.startAnalysisJob(video, dto, (detections) =>
      this.saveDetectedWaybills(video, detections, currentUser),
    );
  }

  async startOrderSearchInVideo(
    videoId: string,
    dto: SearchOrderInVideoDto,
    currentUser: AuthenticatedUser,
  ) {
    this.assertAdminOrManager(currentUser);
    await this.ensureInitialized();

    const video = this.videos.find((v) => v.id === videoId);
    if (!video) {
      throw new NotFoundException('Không tìm thấy video livestream cần tìm đơn');
    }

    return this.videoAnalyzer.startOrderSearchJob(video, dto, (detections) =>
      this.saveDetectedWaybills(video, detections, currentUser),
    );
  }

  cancelVideoAnalysis(videoId: string, currentUser: AuthenticatedUser) {
    this.assertAdminOrManager(currentUser);
    return this.videoAnalyzer.cancelJob(videoId);
  }

  private async saveDetectedWaybills(
    video: OrderLiveVideoRecord,
    detections: DetectedWaybillItem[],
    currentUser: AuthenticatedUser,
  ) {
    const touchedCodes = new Set<string>();
    const maxDur = video.durationSeconds > 0 ? video.durationSeconds : 86400;

    for (const det of detections) {
      const startSec = det.suggestedStartSec ?? det.billReceivedSec ?? det.timestampSec;
      const confirmedEndSec =
        det.twoStepConfirmed && det.suggestedEndSec && det.suggestedEndSec > startSec
          ? Math.min(maxDur, det.suggestedEndSec)
          : Math.min(maxDur, startSec + 90);

      const existing = this.occurrences.find(
        (o) =>
          o.videoId === video.id &&
          o.orderCode === det.orderCode &&
          Math.abs(o.timestampSec - det.timestampSec) < 30,
      );
      if (existing) {
        // Nếu lần quét mới xác nhận được Bước 2 (Dán bill lên box/bao bì) thì nâng cấp bản ghi hiện có
        if (det.twoStepConfirmed && !existing.twoStepConfirmed) {
          existing.billReceivedSec = det.billReceivedSec;
          existing.billPastedSec = det.billPastedSec;
          existing.twoStepConfirmed = true;
          existing.packageType = det.packageType;
          existing.endSec = confirmedEndSec;
          existing.note = det.note;
          touchedCodes.add(det.orderCode);
        }
        continue;
      }

      this.occurrences.push({
        id: randomUUID(),
        orderCode: det.orderCode,
        platform: det.platform,
        videoId: video.id,
        timestampSec: startSec,
        startSec,
        endSec: confirmedEndSec,
        billReceivedSec: det.billReceivedSec,
        billPastedSec: det.billPastedSec,
        twoStepConfirmed: det.twoStepConfirmed,
        packageType: det.packageType,
        manualRange: false,
        classification: 'PACKING',
        manualOverride: false,
        source: 'OCR_AUTO',
        confidence: det.confidence,
        note: det.note,
        recordedAt: new Date(
          new Date(video.actualStartTime || video.publishedAt).getTime() +
            startSec * 1000,
        ).toISOString(),
        createdBy: currentUser.email,
      });
      touchedCodes.add(det.orderCode);
    }

    if (touchedCodes.size > 0) {
      this.recomputeVideoBoundaries(video.id);
      for (const code of touchedCodes) {
        this.reclassifyOrder(code);
      }
    }

    video.ocrStatus = 'COMPLETED';
    video.lastOcrAt = new Date().toISOString();
    await this.persistToDb();

    const confirmedCount = detections.filter((d) => d.twoStepConfirmed).length;
    this.notificationsService.recordCrudEvent({
      module: 'ORDER_VIDEOS',
      action: 'CREATE',
      titleVi: 'Hoàn tất quét AI 2 bước trên video',
      titleEn: '2-Step AI Video Scan Completed',
      messageVi: `Quét xong video "${video.title}": phát hiện ${detections.length} mã vận đơn (${confirmedCount} đơn xác nhận đủ Bước 2 dán lên Box/Bao bì).`,
      messageEn: `Scanned video "${video.title}": detected ${detections.length} waybill(s) (${confirmedCount} confirmed Step 2 pasted on Box/Bag).`,
      targetName: video.title,
      targetLink: '/order-videos',
      currentUser,
    });
  }

  async getVideoAnalysisStatus(
    videoId: string,
    currentUser: AuthenticatedUser,
  ) {
    this.assertAdminOrManager(currentUser);
    return (
      this.videoAnalyzer.getJobStatus(videoId) || {
        jobId: '',
        videoId,
        stage: 'IDLE',
        progressPercent: 0,
        startSec: 0,
        endSec: 0,
        intervalSec: 5,
        framesTotal: 0,
        framesProcessed: 0,
        detectedCount: 0,
        detectedItems: [],
        error: null,
        startedAt: '',
        finishedAt: null,
      }
    );
  }

  async listVideoOccurrences(videoId: string, currentUser: AuthenticatedUser) {
    this.assertAdminOrManager(currentUser);
    await this.ensureInitialized();

    const video = this.videos.find((v) => v.id === videoId);
    if (!video) {
      throw new NotFoundException('Không tìm thấy video livestream');
    }

    const list = this.occurrences
      .filter((o) => o.videoId === videoId)
      .sort((a, b) => a.timestampSec - b.timestampSec)
      .map((occ) => ({
        ...occ,
        youtubeVideoId: video.youtubeVideoId,
        videoTitle: video.title,
        videoThumbnailUrl: video.thumbnailUrl,
        videoDurationSeconds: video.durationSeconds,
      }));

    return {
      video,
      occurrences: list,
    };
  }

  // ==================== ORDERS AUDIT & OCCURRENCES ====================

  async listOrders(
    query: OrderVideoOrdersQueryDto,
    currentUser: AuthenticatedUser,
  ) {
    this.assertAdminOrManager(currentUser);
    await this.ensureInitialized();

    const page = query.page || 1;
    const limit = query.limit || 10;
    const search = (query.search || '').trim().toLowerCase();
    const platformFilter = query.platform || 'ALL';
    const classFilter = query.classification || 'ALL';

    const videoMap = new Map(this.videos.map((v) => [v.id, v]));
    const grouped = new Map<string, OrderVideoOccurrenceRecord[]>();

    for (const occ of this.occurrences) {
      const key = occ.orderCode.toUpperCase();
      const arr = grouped.get(key) || [];
      arr.push(occ);
      grouped.set(key, arr);
    }

    let orders = Array.from(grouped.entries()).map(([orderCode, occs]) => {
      const sorted = [...occs].sort(
        (a, b) =>
          new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime(),
      );
      const hasReturn =
        sorted.length >= 2 ||
        sorted.some((o) => o.classification === 'RETURN');
      const detectedStatus: 'PACKING_ONLY' | 'PACKING_AND_RETURN' = hasReturn
        ? 'PACKING_AND_RETURN'
        : 'PACKING_ONLY';

      const enrichedOccurrences = sorted.map((occ, idx) => {
        const vid = videoMap.get(occ.videoId);
        return {
          ...occ,
          sequenceLabel: idx === 0 ? 'A' : idx === 1 ? 'B' : `#${idx + 1}`,
          youtubeVideoId: vid?.youtubeVideoId || '',
          videoTitle: vid?.title || 'Unknown Video',
          videoThumbnailUrl: vid?.thumbnailUrl || '',
          videoDurationSeconds: vid?.durationSeconds || 3600,
        };
      });

      const latestEventAt =
        sorted[sorted.length - 1]?.recordedAt || new Date().toISOString();
      const firstEventAt = sorted[0]?.recordedAt || latestEventAt;

      return {
        orderCode,
        platform: sorted[0]?.platform || 'TIKTOK_SHOP',
        occurrenceCount: sorted.length,
        detectedStatus,
        firstEventAt,
        latestEventAt,
        occurrences: enrichedOccurrences,
      };
    });

    if (search) {
      const compactSearch = search.replace(/[\s_-]+/g, '');
      orders = orders.filter((ord) => {
        const compactCode = ord.orderCode.toLowerCase().replace(/[\s_-]+/g, '');
        return (
          ord.orderCode.toLowerCase().includes(search) ||
          compactCode.includes(compactSearch) ||
          ord.occurrences.some(
            (o) =>
              o.videoTitle.toLowerCase().includes(search) ||
              o.note.toLowerCase().includes(search),
          )
        );
      });
    }

    // Tìm thêm video khớp tiêu đề/mô tả nếu người dùng tìm kiếm mà chưa đánh dấu mã đơn
    const matchedVideos = search
      ? this.videos
        .filter(
          (v) =>
            v.title.toLowerCase().includes(search) ||
            (v.description || '').toLowerCase().includes(search) ||
            v.youtubeVideoId.toLowerCase().includes(search),
        )
        .slice(0, 6)
      : [];

    if (platformFilter !== 'ALL') {
      orders = orders.filter((ord) => ord.platform === platformFilter);
    }

    if (classFilter !== 'ALL') {
      orders = orders.filter((ord) => ord.detectedStatus === classFilter);
    }

    const sortDir = query.sortOrder === 'asc' ? 1 : -1;
    orders.sort((a, b) => {
      if (query.sortBy === 'occurrenceCount') {
        return (a.occurrenceCount - b.occurrenceCount) * sortDir;
      }
      if (query.sortBy === 'orderCode') {
        return a.orderCode.localeCompare(b.orderCode) * sortDir;
      }
      return (
        (new Date(a.latestEventAt).getTime() -
          new Date(b.latestEventAt).getTime()) *
        sortDir
      );
    });

    const total = orders.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const offset = (page - 1) * limit;

    return {
      data: orders.slice(offset, offset + limit),
      matchedVideos,
      meta: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1,
      },
    };
  }

  /**
   * Tự động khớp Mã vận đơn + Thời điểm đóng gói vào đúng video trong toàn bộ ~837 livestream YouTube
   * dựa trên actualStartTime..actualEndTime của từng sự kiện phát trực tiếp.
   */
  async matchOrderByTime(
    dto: MatchOrderByTimeDto,
    currentUser: AuthenticatedUser,
  ) {
    this.assertAdminOrManager(currentUser);
    await this.ensureInitialized();

    const packedMs = new Date(dto.packedAt).getTime();
    if (Number.isNaN(packedMs)) {
      throw new BadRequestException(
        'Định dạng thời điểm đóng gói không hợp lệ (hãy chọn ngày & giờ hợp lệ)',
      );
    }

    const matched = this.findVideoCoveringTimestamp(packedMs);
    if (!matched) {
      throw new NotFoundException(
        'Không tìm thấy sự kiện phát trực tiếp nào đang quay vào đúng thời điểm này. Hãy kiểm tra lại ngày giờ hoặc bấm Đồng bộ Livestream trước.',
      );
    }

    const timestampSec = Math.max(
      0,
      Math.floor((packedMs - matched.startMs) / 1000),
    );
    const platform =
      dto.platform || this.detectPlatformFromOrderCode(dto.orderCode);

    const res = await this.createOccurrence(
      {
        orderCode: dto.orderCode,
        platform,
        videoId: matched.video.id,
        timestampSec,
        source: 'BARCODE_SCANNER',
        note: dto.note || 'Tự động khớp theo thời điểm đóng gói vào YouTube Live',
      },
      currentUser,
    );

    return {
      ...res,
      video: {
        id: matched.video.id,
        youtubeVideoId: matched.video.youtubeVideoId,
        title: matched.video.title,
      },
    };
  }

  async bulkMatchOrdersByTime(
    dto: BulkMatchOrdersByTimeDto,
    currentUser: AuthenticatedUser,
  ) {
    this.assertAdminOrManager(currentUser);
    await this.ensureInitialized();

    let matchedCount = 0;
    const unmatched: Array<{ orderCode: string; packedAt: string; reason: string }> =
      [];
    const touchedVideoIds = new Set<string>();
    const touchedOrderCodes = new Set<string>();

    for (const item of dto.items) {
      const normalizedCode = item.orderCode.trim().toUpperCase();
      if (!normalizedCode) continue;

      const packedMs = new Date(item.packedAt).getTime();
      if (Number.isNaN(packedMs)) {
        unmatched.push({
          orderCode: normalizedCode,
          packedAt: item.packedAt,
          reason: 'Sai định dạng thời gian',
        });
        continue;
      }

      const found = this.findVideoCoveringTimestamp(packedMs);
      if (!found) {
        unmatched.push({
          orderCode: normalizedCode,
          packedAt: item.packedAt,
          reason: 'Không có livestream nào quay vào thời điểm này',
        });
        continue;
      }

      const ts = Math.max(0, Math.floor((packedMs - found.startMs) / 1000));
      const duplicate = this.occurrences.some(
        (o) =>
          o.videoId === found.video.id &&
          o.orderCode === normalizedCode &&
          Math.abs(o.timestampSec - ts) < 5,
      );
      if (duplicate) {
        matchedCount++;
        continue;
      }

      const maxDur =
        found.video.durationSeconds > 0 ? found.video.durationSeconds : 86400;
      const platform =
        item.platform || this.detectPlatformFromOrderCode(normalizedCode);

      this.occurrences.push({
        id: randomUUID(),
        orderCode: normalizedCode,
        platform,
        videoId: found.video.id,
        timestampSec: ts,
        startSec: ts,
        endSec: Math.min(maxDur, ts + 90),
        manualRange: false,
        classification: 'PACKING',
        manualOverride: false,
        source: 'BARCODE_SCANNER',
        confidence: 1,
        note: (item.note || 'Import đối chiếu tự động theo giờ đóng gói').trim(),
        recordedAt: new Date(packedMs).toISOString(),
        createdBy: currentUser.email,
      });

      touchedVideoIds.add(found.video.id);
      touchedOrderCodes.add(normalizedCode);
      matchedCount++;
    }

    for (const vidId of touchedVideoIds) {
      this.recomputeVideoBoundaries(vidId);
    }
    for (const code of touchedOrderCodes) {
      this.reclassifyOrder(code);
    }

    await this.persistToDb();

    return {
      totalSubmitted: dto.items.length,
      matchedCount,
      unmatchedCount: unmatched.length,
      unmatched: unmatched.slice(0, 20),
    };
  }

  private findVideoCoveringTimestamp(
    targetMs: number,
  ): { video: OrderLiveVideoRecord; startMs: number; endMs: number } | null {
    for (const v of this.videos) {
      const startIso = v.actualStartTime || v.publishedAt;
      const startMs = new Date(startIso).getTime();
      if (Number.isNaN(startMs)) continue;

      const endMs = v.actualEndTime
        ? new Date(v.actualEndTime).getTime()
        : startMs + Math.max(60, v.durationSeconds || 3600) * 1000;

      // Cho phép sai lệch đồng hồ ±30 giây
      if (targetMs >= startMs - 30_000 && targetMs <= endMs + 30_000) {
        return { video: v, startMs, endMs };
      }
    }
    return null;
  }

  private detectPlatformFromOrderCode(orderCode: string): OrderVideoPlatform {
    const upper = orderCode.trim().toUpperCase();
    if (upper.startsWith('TT') || /^\d{15,20}$/.test(upper)) {
      return 'TIKTOK_SHOP';
    }
    if (upper.startsWith('SPX') || upper.startsWith('SPE')) {
      return 'SHOPEE';
    }
    return 'TIKTOK_SHOP';
  }

  async recordBarcodeScan(
    dto: BarcodeScanDto,
    currentUser: AuthenticatedUser,
  ) {
    return this.createOccurrence(
      {
        ...dto,
        source: 'BARCODE_SCANNER',
      },
      currentUser,
    );
  }

  async createOccurrence(
    dto: CreateOccurrenceDto,
    currentUser: AuthenticatedUser,
  ) {
    this.assertAdminOrManager(currentUser);
    await this.ensureInitialized();

    const video = this.videos.find((v) => v.id === dto.videoId);
    if (!video) {
      throw new NotFoundException('Không tìm thấy video livestream được chọn');
    }

    const normalizedCode = dto.orderCode.trim().toUpperCase();
    const ts = Math.max(0, Math.floor(dto.timestampSec));
    const maxDur = video.durationSeconds > 0 ? video.durationSeconds : 86400;
    const hasExplicitRange =
      dto.startSec !== undefined || dto.endSec !== undefined;
    const startSec =
      dto.startSec !== undefined ? Math.max(0, Math.floor(dto.startSec)) : ts;
    const endSec =
      dto.endSec !== undefined
        ? Math.max(startSec + 5, Math.floor(dto.endSec))
        : Math.min(maxDur, ts + 90);

    const record: OrderVideoOccurrenceRecord = {
      id: randomUUID(),
      orderCode: normalizedCode,
      platform: dto.platform,
      videoId: video.id,
      timestampSec: ts,
      startSec,
      endSec,
      manualRange: hasExplicitRange,
      classification: dto.classificationOverride || 'PACKING',
      manualOverride: Boolean(dto.classificationOverride),
      source: dto.source || 'MANUAL',
      confidence: dto.source === 'OCR_AUTO' ? 0.95 : 1,
      note: (dto.note || '').trim(),
      recordedAt: new Date(
        new Date(video.publishedAt).getTime() + ts * 1000,
      ).toISOString(),
      createdBy: currentUser.email,
    };

    this.occurrences.push(record);
    // Tự động cắt mốc kết thúc của đơn trước = mốc bắt đầu của đơn kế tiếp (VD: 1:00 -> 2:00)
    this.recomputeVideoBoundaries(video.id);
    this.reclassifyOrder(normalizedCode);
    await this.persistToDb();

    const updated = this.occurrences.find((o) => o.id === record.id) || record;
    const totalForOrder = this.occurrences.filter(
      (o) => o.orderCode === normalizedCode,
    ).length;

    this.notificationsService.recordCrudEvent({
      module: 'ORDER_VIDEOS',
      action: 'CREATE',
      titleVi: 'Đánh dấu mốc đơn hàng trong video',
      titleEn: 'Marked Order Timestamp in Video',
      messageVi: `Đã gắn mã đơn ${normalizedCode} (${updated.classification === 'RETURN' ? 'Trả hàng' : 'Đóng gói'}) vào video "${video.title}" lúc ${this.formatClockLabel(updated.startSec)} → ${this.formatClockLabel(updated.endSec)}.`,
      messageEn: `Marked order ${normalizedCode} (${updated.classification}) in video "${video.title}" at ${this.formatClockLabel(updated.startSec)} → ${this.formatClockLabel(updated.endSec)}.`,
      targetName: `${normalizedCode} — ${video.title}`,
      targetLink: '/order-videos',
      currentUser,
    });

    return {
      occurrence: updated,
      totalOccurrencesForOrder: totalForOrder,
      detectedStatus:
        totalForOrder >= 2 ? 'PACKING_AND_RETURN' : 'PACKING_ONLY',
    };
  }

  async updateOccurrence(
    id: string,
    dto: UpdateOccurrenceDto,
    currentUser: AuthenticatedUser,
  ) {
    this.assertAdminOrManager(currentUser);
    await this.ensureInitialized();

    const occ = this.occurrences.find((o) => o.id === id);
    if (!occ) {
      throw new NotFoundException('Không tìm thấy mốc thời gian đơn hàng');
    }

    const video = this.videos.find((v) => v.id === occ.videoId);

    if (dto.platform) occ.platform = dto.platform;
    if (dto.timestampSec !== undefined) {
      occ.timestampSec = Math.max(0, Math.floor(dto.timestampSec));
      if (video) {
        occ.recordedAt = new Date(
          new Date(video.publishedAt).getTime() + occ.timestampSec * 1000,
        ).toISOString();
      }
    }
    if (dto.startSec !== undefined) {
      occ.startSec = Math.max(0, Math.floor(dto.startSec));
      occ.manualRange = true;
    }
    if (dto.endSec !== undefined) {
      occ.endSec = Math.max(occ.startSec + 1, Math.floor(dto.endSec));
      occ.manualRange = true;
    }
    if (dto.note !== undefined) {
      occ.note = dto.note.trim();
    }
    if (dto.classification) {
      occ.classification = dto.classification;
      occ.manualOverride = dto.manualOverride ?? true;
    } else if (dto.manualOverride === false) {
      occ.manualOverride = false;
    }

    this.recomputeVideoBoundaries(occ.videoId);
    this.reclassifyOrder(occ.orderCode);
    await this.persistToDb();

    this.notificationsService.recordCrudEvent({
      module: 'ORDER_VIDEOS',
      action: 'UPDATE',
      titleVi: 'Cập nhật mốc thời gian đơn hàng',
      titleEn: 'Updated Order Video Timestamp',
      messageVi: `Đã cập nhật mốc đơn ${occ.orderCode} (${this.formatClockLabel(occ.startSec)} → ${this.formatClockLabel(occ.endSec)}).`,
      messageEn: `Updated order ${occ.orderCode} clip window (${this.formatClockLabel(occ.startSec)} → ${this.formatClockLabel(occ.endSec)}).`,
      targetName: occ.orderCode,
      targetLink: '/order-videos',
      currentUser,
    });

    return occ;
  }

  async deleteOccurrence(id: string, currentUser: AuthenticatedUser) {
    this.assertAdminOrManager(currentUser);
    await this.ensureInitialized();

    const idx = this.occurrences.findIndex((o) => o.id === id);
    if (idx === -1) {
      throw new NotFoundException('Không tìm thấy mốc thời gian đơn hàng');
    }

    const [removed] = this.occurrences.splice(idx, 1);
    this.recomputeVideoBoundaries(removed.videoId);
    this.reclassifyOrder(removed.orderCode);
    await this.persistToDb();

    this.notificationsService.recordCrudEvent({
      module: 'ORDER_VIDEOS',
      action: 'DELETE',
      titleVi: 'Xóa mốc đơn hàng khỏi video',
      titleEn: 'Deleted Order Video Timestamp',
      messageVi: `Đã xóa mốc thời gian của đơn ${removed.orderCode} (${this.formatClockLabel(removed.startSec)} → ${this.formatClockLabel(removed.endSec)}).`,
      messageEn: `Deleted timestamp of order ${removed.orderCode} (${this.formatClockLabel(removed.startSec)} → ${this.formatClockLabel(removed.endSec)}).`,
      targetName: removed.orderCode,
      targetLink: '/order-videos',
      currentUser,
    });

    return { message: 'Đã xóa mốc thời gian đơn hàng' };
  }

  // ==================== CLIPPING, STITCHING & FFMPEG MP4 EXPORT ====================

  async listClips(currentUser: AuthenticatedUser) {
    this.assertAdminOrManager(currentUser);
    await this.ensureInitialized();

    return [...this.clips].sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }

  async createClip(dto: CreateClipDto, currentUser: AuthenticatedUser) {
    this.assertAdminOrManager(currentUser);
    await this.ensureInitialized();

    const videoMap = new Map(this.videos.map((v) => [v.id, v]));
    const segments: OrderVideoClipSegment[] = dto.segments.map((seg, idx) => {
      const video = videoMap.get(seg.videoId);
      if (!video) {
        throw new BadRequestException(
          `Không tìm thấy video nguồn cho đoạn #${idx + 1}`,
        );
      }
      const startSec = Math.max(0, Math.floor(seg.startSec));
      const endSec = Math.max(startSec + 1, Math.floor(seg.endSec));
      const classification =
        seg.classification || (idx === 0 ? 'PACKING' : 'RETURN');
      return {
        videoId: video.id,
        youtubeVideoId: video.youtubeVideoId,
        videoTitle: video.title,
        startSec,
        endSec,
        label:
          seg.label?.trim() ||
          (classification === 'PACKING'
            ? `Đoạn ${idx + 1} — Video Đóng Gói`
            : `Đoạn ${idx + 1} — Video Trả Hàng`),
        classification,
      };
    });

    const totalDurationSec = segments.reduce(
      (sum, s) => sum + Math.max(1, s.endSec - s.startSec),
      0,
    );

    const clip: OrderVideoClipRecord = {
      id: randomUUID(),
      title: dto.title.trim(),
      orderCode: dto.orderCode.trim().toUpperCase(),
      clipType: segments.length > 1 ? 'STITCHED' : 'SINGLE',
      segments,
      totalDurationSec,
      exportStatus: 'VIRTUAL_READY',
      exportFileName: null,
      exportError: null,
      createdAt: new Date().toISOString(),
      createdBy: currentUser.email,
    };

    this.clips.unshift(clip);
    await this.persistToDb();

    this.notificationsService.recordCrudEvent({
      module: 'ORDER_VIDEOS',
      action: 'CREATE',
      titleVi: 'Tạo clip bằng chứng đơn hàng',
      titleEn: 'Created Evidence Video Clip',
      messageVi: `Đã lưu clip "${clip.title}" cho đơn ${clip.orderCode} (${clip.segments.length} đoạn, ${clip.totalDurationSec}s).`,
      messageEn: `Saved clip "${clip.title}" for order ${clip.orderCode} (${clip.segments.length} segment(s), ${clip.totalDurationSec}s).`,
      targetName: clip.title,
      targetLink: '/order-videos',
      currentUser,
    });

    return clip;
  }

  async quickCutAndExportClip(
    dto: CreateClipDto,
    currentUser: AuthenticatedUser,
  ) {
    const clip = await this.createClip(dto, currentUser);
    return this.exportClipToMp4(clip.id, currentUser);
  }

  async exportClipToMp4(clipId: string, currentUser: AuthenticatedUser) {
    this.assertAdminOrManager(currentUser);
    await this.ensureInitialized();

    const clip = this.clips.find((c) => c.id === clipId);
    if (!clip) {
      throw new NotFoundException('Không tìm thấy clip bằng chứng');
    }

    const hasYtDlp = await this.checkBinaryAvailable('yt-dlp', ['--version']);
    const hasFfmpeg = await this.checkBinaryAvailable('ffmpeg', ['-version']);

    if (!hasYtDlp || !hasFfmpeg) {
      clip.exportStatus = 'EXPORT_FAILED';
      clip.exportError =
        'Máy chủ chưa cài yt-dlp hoặc ffmpeg để cắt tải file MP4 (chạy: winget install yt-dlp.yt-dlp Gyan.FFmpeg). Bạn vẫn có thể xem trực tiếp ngay trên YouTube Player.';
      await this.persistToDb();
      throw new BadRequestException(clip.exportError);
    }

    const cookiesBrowser = this.configService
      .get<string>('YOUTUBE_COOKIES_BROWSER', '')
      .trim();
    const resolvedCookiesFile = this.videoAnalyzer.resolveCookiesFilePath();
    const cookieArgs: string[] = [];
    if (resolvedCookiesFile) {
      cookieArgs.push('--cookies', resolvedCookiesFile);
    } else if (cookiesBrowser) {
      cookieArgs.push('--cookies-from-browser', cookiesBrowser);
    }

    fs.mkdirSync(this.exportDir, { recursive: true });
    clip.exportStatus = 'EXPORTING';
    clip.exportError = null;
    await this.persistToDb();

    const workDir = path.join(this.exportDir, clip.id);
    fs.mkdirSync(workDir, { recursive: true });

    try {
      const partFiles: string[] = [];
      for (let i = 0; i < clip.segments.length; i++) {
        const seg = clip.segments[i];
        const partFile = path.join(workDir, `part_${i}.mp4`);
        const section = `*${seg.startSec}-${seg.endSec}`;
        const url = `https://www.youtube.com/watch?v=${seg.youtubeVideoId}`;

        await execFileAsync(
          resolveMediaBinary('yt-dlp'),
          [
            ...cookieArgs,
            '--download-sections',
            section,
            '--force-keyframes-at-cuts',
            '-f',
            'bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best',
            '--merge-output-format',
            'mp4',
            '-o',
            partFile,
            url,
          ],
          { timeout: 180_000, env: buildMediaExecEnv() },
        );
        partFiles.push(partFile);
      }

      const finalFileName = `${clip.orderCode.replace(/[^A-Z0-9_-]/gi, '')}_${clip.id.slice(0, 8)}.mp4`;
      const finalPath = path.join(this.exportDir, finalFileName);

      if (partFiles.length === 1) {
        fs.copyFileSync(partFiles[0], finalPath);
      } else {
        const concatListPath = path.join(workDir, 'concat.txt');
        const concatContent = partFiles
          .map((f) => `file '${f.replace(/'/g, "'\\''")}'`)
          .join('\n');
        fs.writeFileSync(concatListPath, concatContent, 'utf8');

        await execFileAsync(
          resolveMediaBinary('ffmpeg'),
          [
            '-y',
            '-f',
            'concat',
            '-safe',
            '0',
            '-i',
            concatListPath,
            '-c',
            'copy',
            finalPath,
          ],
          { timeout: 120_000, env: buildMediaExecEnv() },
        );
      }

      clip.exportStatus = 'EXPORTED';
      clip.exportFileName = finalFileName;
      clip.exportError = null;
      await this.persistToDb();

      this.notificationsService.recordCrudEvent({
        module: 'ORDER_VIDEOS',
        action: 'UPDATE',
        titleVi: 'Xuất file MP4 bằng chứng thành công',
        titleEn: 'Exported Evidence MP4 Clip',
        messageVi: `Đã cắt và xuất thành công file ${finalFileName} cho đơn ${clip.orderCode} (${clip.totalDurationSec}s).`,
        messageEn: `Successfully cut and exported ${finalFileName} for order ${clip.orderCode} (${clip.totalDurationSec}s).`,
        targetName: finalFileName,
        targetLink: '/order-videos',
        currentUser,
      });

      return clip;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      clip.exportStatus = 'EXPORT_FAILED';
      clip.exportError =
        errMsg.includes('cookies are no longer valid') ||
        errMsg.includes('rotated in the browser') ||
        errMsg.includes('Could not copy Chrome cookie database') ||
        errMsg.includes('Failed to decrypt with DPAPI') ||
        errMsg.includes('Sign in') ||
        errMsg.includes('Private video')
          ? this.videoAnalyzer.formatPipelineError(errMsg)
          : 'Xuất MP4 thất bại do hạn chế tải video YouTube hoặc lỗi ffmpeg. Bạn vẫn có thể phát ghép trực tiếp trên trình duyệt.';
      this.logger.warn(`Clip export failed (${clip.id}): ${errMsg}`);
      await this.persistToDb();
      throw new BadRequestException(clip.exportError);
    } finally {
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  }

  async getClipDownloadPath(clipId: string, currentUser: AuthenticatedUser) {
    this.assertAdminOrManager(currentUser);
    await this.ensureInitialized();

    const clip = this.clips.find((c) => c.id === clipId);
    if (!clip || !clip.exportFileName) {
      throw new NotFoundException('Clip này chưa có file MP4 đã xuất');
    }

    const safeName = path.basename(clip.exportFileName);
    const fullPath = path.join(this.exportDir, safeName);
    if (!fs.existsSync(fullPath)) {
      throw new NotFoundException('File MP4 không còn tồn tại trên máy chủ');
    }
    return { fullPath, fileName: safeName };
  }

  async deleteClip(clipId: string, currentUser: AuthenticatedUser) {
    this.assertAdminOrManager(currentUser);
    await this.ensureInitialized();

    const idx = this.clips.findIndex((c) => c.id === clipId);
    if (idx === -1) {
      throw new NotFoundException('Không tìm thấy clip bằng chứng');
    }

    const [removed] = this.clips.splice(idx, 1);
    if (removed.exportFileName) {
      const fullPath = path.join(
        this.exportDir,
        path.basename(removed.exportFileName),
      );
      if (fs.existsSync(fullPath)) {
        fs.rmSync(fullPath, { force: true });
      }
    }

    await this.persistToDb();

    this.notificationsService.recordCrudEvent({
      module: 'ORDER_VIDEOS',
      action: 'DELETE',
      titleVi: 'Xóa clip bằng chứng video',
      titleEn: 'Deleted Evidence Video Clip',
      messageVi: `Đã xóa clip bằng chứng "${removed.title}" (đơn ${removed.orderCode}).`,
      messageEn: `Deleted evidence clip "${removed.title}" (order ${removed.orderCode}).`,
      targetName: removed.title,
      targetLink: '/order-videos',
      currentUser,
    });

    return { message: 'Đã xóa clip bằng chứng thành công' };
  }

  // ==================== FREQUENCY ANALYTICS ====================

  async getAnalytics(
    query: AnalyticsQueryDto,
    currentUser: AuthenticatedUser,
  ) {
    this.assertAdminOrManager(currentUser);
    await this.ensureInitialized();

    const days = query.days || 14;
    const now = new Date();

    const groupedByOrder = new Map<string, OrderVideoOccurrenceRecord[]>();
    for (const occ of this.occurrences) {
      const list = groupedByOrder.get(occ.orderCode) || [];
      list.push(occ);
      groupedByOrder.set(occ.orderCode, list);
    }

    let packingOnlyOrders = 0;
    let packingAndReturnOrders = 0;

    const platformStats: Record<
      OrderVideoPlatform,
      { orders: number; packing: number; returns: number }
    > = {
      TIKTOK_SHOP: { orders: 0, packing: 0, returns: 0 },
      SHOPEE: { orders: 0, packing: 0, returns: 0 },
      LOCAL: { orders: 0, packing: 0, returns: 0 },
    };

    for (const occs of groupedByOrder.values()) {
      const platform = occs[0]?.platform || 'TIKTOK_SHOP';
      platformStats[platform].orders += 1;
      const hasReturn =
        occs.length >= 2 || occs.some((o) => o.classification === 'RETURN');
      if (hasReturn) {
        packingAndReturnOrders += 1;
      } else {
        packingOnlyOrders += 1;
      }
    }

    const sourceStats: Record<OrderVideoSource, number> = {
      BARCODE_SCANNER: 0,
      OCR_AUTO: 0,
      MANUAL: 0,
    };

    for (const occ of this.occurrences) {
      sourceStats[occ.source] = (sourceStats[occ.source] || 0) + 1;
      if (occ.classification === 'RETURN') {
        platformStats[occ.platform].returns += 1;
      } else {
        platformStats[occ.platform].packing += 1;
      }
    }

    const dailyMap = new Map<
      string,
      { date: string; videos: number; packing: number; returns: number }
    >();
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
      const key = d.toISOString().slice(0, 10);
      dailyMap.set(key, { date: key, videos: 0, packing: 0, returns: 0 });
    }

    for (const v of this.videos) {
      const key = v.publishedAt.slice(0, 10);
      const bucket = dailyMap.get(key);
      if (bucket) bucket.videos += 1;
    }

    for (const occ of this.occurrences) {
      const key = occ.recordedAt.slice(0, 10);
      const bucket = dailyMap.get(key);
      if (bucket) {
        if (occ.classification === 'RETURN') bucket.returns += 1;
        else bucket.packing += 1;
      }
    }

    const topVideos = this.videos
      .map((v) => {
        const occs = this.occurrences.filter((o) => o.videoId === v.id);
        return {
          id: v.id,
          youtubeVideoId: v.youtubeVideoId,
          title: v.title,
          publishedAt: v.publishedAt,
          totalDetected: occs.length,
          packingCount: occs.filter((o) => o.classification === 'PACKING').length,
          returnCount: occs.filter((o) => o.classification === 'RETURN').length,
        };
      })
      .sort((a, b) => b.totalDetected - a.totalDetected)
      .slice(0, 5);

    const totalUniqueOrders = groupedByOrder.size;
    const returnRatePercent =
      totalUniqueOrders > 0
        ? Number(((packingAndReturnOrders / totalUniqueOrders) * 100).toFixed(1))
        : 0;

    return {
      summary: {
        totalVideos: this.videos.length,
        totalUniqueOrders,
        packingOnlyOrders,
        packingAndReturnOrders,
        returnRatePercent,
        totalOccurrences: this.occurrences.length,
        totalClips: this.clips.length,
      },
      dailyFrequency: Array.from(dailyMap.values()),
      platformBreakdown: Object.entries(platformStats).map(
        ([platform, stat]) => ({
          platform,
          ...stat,
        }),
      ),
      sourceBreakdown: Object.entries(sourceStats).map(([source, count]) => ({
        source,
        count,
      })),
      topVideos,
    };
  }

  // ==================== HELPERS ====================

  /**
   * Tự động tính khoảng cắt theo mốc mã vận đơn kế tiếp trong cùng 1 video:
   * - Ví dụ: Đơn XXXX bắt đầu ở 1:00 (60s), đơn mới YYYY xuất hiện ở 2:00 (120s) -> XXXX tự động có khoảng clip 1:00 -> 2:00.
   * - Đơn cuối cùng trong video (chưa có đơn kế tiếp) lấy mặc định +90s (không vượt quá thời lượng video).
   */
  private recomputeVideoBoundaries(videoId: string): void {
    const video = this.videos.find((v) => v.id === videoId);
    const maxDur =
      video && video.durationSeconds > 0 ? video.durationSeconds : 86400;

    const list = this.occurrences
      .filter((o) => o.videoId === videoId)
      .sort((a, b) => a.timestampSec - b.timestampSec);

    for (let i = 0; i < list.length; i++) {
      const curr = list[i];
      if (curr.manualRange) continue;

      curr.startSec = curr.billReceivedSec ?? curr.timestampSec;
      const nextDiff = list
        .slice(i + 1)
        .find((n) => n.timestampSec > curr.startSec);

      // Nếu đã xác nhận Bước 2 (Dán bill lên box/bao bì = thao tác cuối), ưu tiên giữ đúng mốc cuối + 3s (nhưng không lấn sang đơn kế tiếp)
      if (curr.twoStepConfirmed && typeof curr.billPastedSec === 'number') {
        const pastedEnd = Math.min(
          maxDur,
          Math.max(curr.startSec + 5, curr.billPastedSec + 3),
        );
        curr.endSec = nextDiff ? Math.min(pastedEnd, nextDiff.timestampSec) : pastedEnd;
        continue;
      }

      if (nextDiff) {
        curr.endSec = nextDiff.timestampSec;
      } else {
        curr.endSec = Math.min(maxDur, curr.startSec + 90);
        if (curr.endSec <= curr.startSec) {
          curr.endSec = curr.startSec + 60;
        }
      }
    }
  }

  /**
   * Luật BA cốt lõi:
   * - Xuất hiện 1 lần (A) -> PACKING (Video Đóng Gói)
   * - Xuất hiện >= 2 lần theo thứ tự thời gian (A -> B -> ...) -> Lần 1 (A) là PACKING, từ lần 2 (B...) là RETURN
   */
  private reclassifyOrder(orderCode: string): void {
    const list = this.occurrences
      .filter((o) => o.orderCode === orderCode)
      .sort(
        (a, b) =>
          new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime(),
      );

    list.forEach((occ, index) => {
      if (occ.manualOverride) return;
      occ.classification = index === 0 ? 'PACKING' : 'RETURN';
    });
  }

  private parseOrderTimestampsFromText(text: string): Array<{
    orderCode: string;
    platform: OrderVideoPlatform;
    timestampSec: number;
    note: string;
  }> {
    const results: Array<{
      orderCode: string;
      platform: OrderVideoPlatform;
      timestampSec: number;
      note: string;
    }> = [];

    const lines = text.split(/\r?\n/);
    const timeRegex = /\b(?:(\d{1,2}):)?(\d{1,2}):(\d{2})\b/;
    const codeRegex =
      /\b(TT\d{8,20}|SPXVN[A-Z0-9]{6,20}|SPE[A-Z0-9]{6,20}|VN\d{10,18})\b/i;

    for (const line of lines) {
      const timeMatch = timeRegex.exec(line);
      const codeMatch = codeRegex.exec(line);
      if (!timeMatch || !codeMatch) continue;

      const hours = timeMatch[1] ? Number(timeMatch[1]) : 0;
      const mins = Number(timeMatch[2]);
      const secs = Number(timeMatch[3]);
      const timestampSec = hours * 3600 + mins * 60 + secs;
      const orderCode = codeMatch[1].toUpperCase();
      const platform: OrderVideoPlatform = orderCode.startsWith('TT')
        ? 'TIKTOK_SHOP'
        : orderCode.startsWith('SPX') || orderCode.startsWith('SPE')
          ? 'SHOPEE'
          : 'LOCAL';

      results.push({
        orderCode,
        platform,
        timestampSec,
        note: line.trim().slice(0, 200),
      });
    }

    return results;
  }

  private parseIso8601Duration(iso?: string): number {
    if (!iso) return 0;
    const match = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
    if (!match) return 0;
    const h = Number(match[1] || 0);
    const m = Number(match[2] || 0);
    const s = Number(match[3] || 0);
    return h * 3600 + m * 60 + s;
  }

  private extractYouTubeVideoId(raw: string): string | null {
    const trimmed = raw.trim();
    if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
      return trimmed;
    }
    try {
      const url = new URL(trimmed);
      if (url.hostname.includes('youtu.be')) {
        const id = url.pathname.replace(/^\//, '').split('/')[0];
        return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
      }
      const vParam = url.searchParams.get('v');
      if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) {
        return vParam;
      }
      const liveMatch = url.pathname.match(
        /\/(?:live|embed|shorts)\/([a-zA-Z0-9_-]{11})/,
      );
      if (liveMatch) {
        return liveMatch[1];
      }
    } catch {
      return null;
    }
    return null;
  }

  private formatClockLabel(totalSeconds: number): string {
    const safe = Math.max(0, Math.floor(totalSeconds || 0));
    const h = Math.floor(safe / 3600);
    const m = Math.floor((safe % 3600) / 60);
    const s = safe % 60;
    if (h > 0) {
      return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  private async checkBinaryAvailable(
    bin: string,
    args: string[],
  ): Promise<boolean> {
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
