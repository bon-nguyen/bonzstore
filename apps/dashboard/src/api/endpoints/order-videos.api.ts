import { apiClient } from '../client';
import type { PaginatedResponse } from '../types/auth.types';
import type {
  AddManualVideoPayload,
  BarcodeScanPayload,
  CreateClipPayload,
  GroupedOrderVideoItem,
  OrderLiveVideoItem,
  OrderVideoClipItem,
  OrderVideoOrdersQuery,
  OrderVideosAnalyticsResponse,
  VideoAnalysisJobStatus,
  VideoAnalyzerCapabilities,
  YouTubeConnectionStatus,
} from '../types/order-videos.types';

export const orderVideosApi = {
  getYouTubeStatus: (): Promise<YouTubeConnectionStatus> =>
    apiClient.get('/order-videos/youtube/status'),

  getYouTubeAuthUrl: (): Promise<{
    oauthConfigured: boolean;
    activeEnv: 'development' | 'production';
    authUrl: string | null;
    message?: string;
  }> => apiClient.get('/order-videos/youtube/auth-url'),

  disconnectYouTube: (): Promise<{ message: string }> =>
    apiClient.post('/order-videos/youtube/disconnect'),

  syncYouTube: (fullSync = true): Promise<{
    syncedCount: number;
    updatedCount: number;
    pagesFetched: number;
    totalVideos: number;
    lastSyncedAt: string;
  }> =>
    apiClient.post(
      '/order-videos/youtube/sync',
      { fullSync },
      { timeout: 180000 },
    ),

  listVideos: (params?: {
    page?: number;
    limit?: number;
    search?: string;
  }): Promise<PaginatedResponse<OrderLiveVideoItem>> =>
    apiClient.get('/order-videos/videos', { params }),

  getVideoOccurrences: (videoId: string): Promise<{
    video: OrderLiveVideoItem;
    occurrences: Array<{
      id: string;
      orderCode: string;
      platform: 'TIKTOK_SHOP' | 'SHOPEE' | 'LOCAL';
      videoId: string;
      timestampSec: number;
      startSec: number;
      endSec: number;
      billReceivedSec?: number;
      billPastedSec?: number | null;
      twoStepConfirmed?: boolean;
      packageType?: 'BOX' | 'BAG' | 'MAILER' | 'UNKNOWN';
      classification: 'PACKING' | 'RETURN';
      source: 'BARCODE_SCANNER' | 'OCR_AUTO' | 'MANUAL';
      note: string;
      recordedAt: string;
      youtubeVideoId: string;
      videoTitle: string;
    }>;
  }> => apiClient.get(`/order-videos/videos/${videoId}/occurrences`),

  addManualVideo: (
    payload: AddManualVideoPayload,
  ): Promise<OrderLiveVideoItem> =>
    apiClient.post('/order-videos/videos', payload),

  getSystemCapabilities: (): Promise<VideoAnalyzerCapabilities> =>
    apiClient.get('/order-videos/system-capabilities'),

  uploadYouTubeCookies: (
    content: string,
  ): Promise<{
    cookiesConfigured: boolean;
    cookiesSource: 'FILE';
    cookieLinesCount: number;
  }> => apiClient.post('/order-videos/youtube/cookies', { content }),

  startVideoAnalysis: (
    videoId: string,
    payload: {
      startSec?: number;
      endSec?: number;
      fullVideo?: boolean;
      intervalSec?: number;
      platformFilter?: 'ALL' | 'TIKTOK_SHOP' | 'SHOPEE' | 'LOCAL';
    },
  ): Promise<VideoAnalysisJobStatus> =>
    apiClient.post(`/order-videos/videos/${videoId}/analyze`, payload),

  searchOrderInVideo: (
    videoId: string,
    payload: {
      query: string;
      startSec?: number;
      endSec?: number;
      fullVideo?: boolean;
      intervalSec?: number;
      stopOnFirstMatch?: boolean;
      platformFilter?: 'ALL' | 'TIKTOK_SHOP' | 'SHOPEE' | 'LOCAL';
    },
  ): Promise<VideoAnalysisJobStatus> =>
    apiClient.post(`/order-videos/videos/${videoId}/search-order`, payload),

  cancelVideoAnalysis: (videoId: string): Promise<{ cancelled: boolean }> =>
    apiClient.post(`/order-videos/videos/${videoId}/analyze-cancel`),

  getVideoAnalysisStatus: (videoId: string): Promise<VideoAnalysisJobStatus> =>
    apiClient.get(`/order-videos/videos/${videoId}/analyze-status`),

  runOcrScan: (
    videoId: string,
  ): Promise<{ videoId: string; detectedCount: number }> =>
    apiClient.post(`/order-videos/videos/${videoId}/scan-ocr`),

  listOrders: (
    params?: OrderVideoOrdersQuery,
  ): Promise<
    PaginatedResponse<GroupedOrderVideoItem> & {
      matchedVideos?: OrderLiveVideoItem[];
    }
  > => apiClient.get('/order-videos/orders', { params }),

  recordBarcodeScan: (payload: BarcodeScanPayload) =>
    apiClient.post('/order-videos/occurrences/barcode-scan', payload),

  matchOrderByTime: (payload: {
    orderCode: string;
    packedAt: string;
    platform?: 'TIKTOK_SHOP' | 'SHOPEE' | 'LOCAL';
    note?: string;
  }): Promise<{
    totalOccurrencesForOrder: number;
    video: { id: string; youtubeVideoId: string; title: string };
  }> => apiClient.post('/order-videos/occurrences/match-by-time', payload),

  bulkMatchOrdersByTime: (payload: {
    items: Array<{
      orderCode: string;
      packedAt: string;
      platform?: 'TIKTOK_SHOP' | 'SHOPEE' | 'LOCAL';
      note?: string;
    }>;
  }): Promise<{
    totalSubmitted: number;
    matchedCount: number;
    unmatchedCount: number;
    unmatched: Array<{ orderCode: string; packedAt: string; reason: string }>;
  }> =>
    apiClient.post('/order-videos/occurrences/import-batch', payload, {
      timeout: 60000,
    }),

  deleteOccurrence: (id: string): Promise<{ message: string }> =>
    apiClient.delete(`/order-videos/occurrences/${id}`),

  listClips: (): Promise<OrderVideoClipItem[]> =>
    apiClient.get('/order-videos/clips'),

  createClip: (payload: CreateClipPayload): Promise<OrderVideoClipItem> =>
    apiClient.post('/order-videos/clips', payload),

  quickExportClip: (payload: CreateClipPayload): Promise<OrderVideoClipItem> =>
    apiClient.post('/order-videos/clips/quick-export', payload, {
      timeout: 180000,
    }),

  exportClipMp4: (clipId: string): Promise<OrderVideoClipItem> =>
    apiClient.post(
      `/order-videos/clips/${clipId}/export-mp4`,
      {},
      { timeout: 180000 },
    ),

  deleteClip: (clipId: string): Promise<{ message: string }> =>
    apiClient.delete(`/order-videos/clips/${clipId}`),

  getAnalytics: (days = 14): Promise<OrderVideosAnalyticsResponse> =>
    apiClient.get('/order-videos/analytics', { params: { days } }),
};

