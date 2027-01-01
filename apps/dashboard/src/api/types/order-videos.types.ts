export type OrderVideoPlatform = 'TIKTOK_SHOP' | 'SHOPEE' | 'LOCAL';
export type OrderVideoClassification = 'PACKING' | 'RETURN';
export type OrderVideoSource = 'BARCODE_SCANNER' | 'OCR_AUTO' | 'MANUAL';
export type VideoVisibility = 'PUBLIC' | 'UNLISTED' | 'PRIVATE';

export interface YouTubeConnectionStatus {
  connected: boolean;
  mode: 'OAUTH' | 'DISCONNECTED';
  activeEnv: 'development' | 'production';
  redirectUri: string;
  channelId: string | null;
  channelTitle: string | null;
  channelThumbnail: string | null;
  lastSyncedAt: string | null;
  oauthConfigured: boolean;
  apiKeyConfigured: boolean;
  totalVideos: number;
}

export interface OrderLiveVideoItem {
  id: string;
  youtubeVideoId: string;
  title: string;
  description?: string;
  thumbnailUrl: string;
  publishedAt: string;
  durationSeconds: number;
  visibility: VideoVisibility;
  liveStatus: 'LIVE' | 'COMPLETED' | 'UPCOMING';
  ocrStatus: 'IDLE' | 'COMPLETED';
  lastOcrAt: string | null;
  createdAt: string;
  detectedCount: number;
  packingCount: number;
  returnCount: number;
}

export interface OrderVideoOccurrenceItem {
  id: string;
  orderCode: string;
  platform: OrderVideoPlatform;
  videoId: string;
  timestampSec: number;
  startSec: number;
  endSec: number;
  billReceivedSec?: number;
  billPastedSec?: number | null;
  twoStepConfirmed?: boolean;
  packageType?: 'BOX' | 'BAG' | 'MAILER' | 'UNKNOWN';
  classification: OrderVideoClassification;
  manualOverride: boolean;
  source: OrderVideoSource;
  confidence: number;
  note: string;
  recordedAt: string;
  createdBy: string;
  sequenceLabel: string;
  youtubeVideoId: string;
  videoTitle: string;
  videoThumbnailUrl: string;
  videoDurationSeconds: number;
}

export interface GroupedOrderVideoItem {
  orderCode: string;
  platform: OrderVideoPlatform;
  occurrenceCount: number;
  detectedStatus: 'PACKING_ONLY' | 'PACKING_AND_RETURN';
  firstEventAt: string;
  latestEventAt: string;
  occurrences: OrderVideoOccurrenceItem[];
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

export interface OrderVideoClipItem {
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

export interface OrderVideosAnalyticsResponse {
  summary: {
    totalVideos: number;
    totalUniqueOrders: number;
    packingOnlyOrders: number;
    packingAndReturnOrders: number;
    returnRatePercent: number;
    totalOccurrences: number;
    totalClips: number;
  };
  dailyFrequency: Array<{
    date: string;
    videos: number;
    packing: number;
    returns: number;
  }>;
  platformBreakdown: Array<{
    platform: OrderVideoPlatform;
    orders: number;
    packing: number;
    returns: number;
  }>;
  sourceBreakdown: Array<{
    source: OrderVideoSource;
    count: number;
  }>;
  topVideos: Array<{
    id: string;
    youtubeVideoId: string;
    title: string;
    publishedAt: string;
    totalDetected: number;
    packingCount: number;
    returnCount: number;
  }>;
}

export interface OrderVideoOrdersQuery {
  page?: number;
  limit?: number;
  search?: string;
  platform?: 'ALL' | OrderVideoPlatform;
  classification?: 'ALL' | 'PACKING_ONLY' | 'PACKING_AND_RETURN';
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

export interface AddManualVideoPayload {
  youtubeUrlOrId: string;
  title: string;
  durationSeconds?: number;
  visibility?: VideoVisibility;
}

export interface BarcodeScanPayload {
  orderCode: string;
  platform: OrderVideoPlatform;
  videoId: string;
  timestampSec: number;
  startSec?: number;
  endSec?: number;
  note?: string;
}

export interface VideoAnalyzerCapabilities {
  ytDlpInstalled: boolean;
  ffmpegInstalled: boolean;
  zbarInstalled: boolean;
  geminiConfigured: boolean;
  cookiesConfigured: boolean;
  cookiesSource?: 'FILE' | 'BROWSER' | 'NONE';
  geminiModel: string;
}

export interface DetectedVideoWaybillItem {
  orderCode: string;
  platform: OrderVideoPlatform;
  timestampSec: number;
  billReceivedSec?: number;
  billPastedSec?: number | null;
  twoStepConfirmed?: boolean;
  step2Status?: 'CONFIRMED' | 'FALLBACK_NEXT_BILL';
  packageType?: 'BOX' | 'BAG' | 'MAILER' | 'UNKNOWN';
  suggestedStartSec?: number;
  suggestedEndSec?: number;
  confidence: number;
  note: string;
  step2Note?: string;
  matchedTarget?: boolean;
  framePreviewDataUrl?: string;
  pastedFramePreviewDataUrl?: string;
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
  platformFilter?: VideoPlatformFilter;
  stage: VideoAnalysisStage;
  progressPercent: number;
  startSec: number;
  endSec: number;
  intervalSec: number;
  framesTotal: number;
  framesProcessed: number;
  detectedCount: number;
  detectedItems?: DetectedVideoWaybillItem[];
  matchedCount?: number;
  matchedItems?: DetectedVideoWaybillItem[];
  confirmedTwoStepCount?: number;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface CreateClipPayload {
  title: string;
  orderCode: string;
  segments: Array<{
    videoId: string;
    startSec: number;
    endSec: number;
    label?: string;
    classification?: OrderVideoClassification;
  }>;
}

