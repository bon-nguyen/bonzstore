import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { orderVideosApi } from '../../../api/endpoints/order-videos.api';
import type {
  AddManualVideoPayload,
  BarcodeScanPayload,
  CreateClipPayload,
  OrderVideoOrdersQuery,
} from '../../../api/types/order-videos.types';
import { getErrorMessage } from '../../../lib/utils';
import { useI18n } from '../../i18n/I18nContext';

const KEYS = {
  all: ['order-videos'] as const,
  notifications: ['notifications'] as const,
  youtubeStatus: ['order-videos', 'youtube-status'] as const,
  capabilities: ['order-videos', 'capabilities'] as const,
  videos: (params?: unknown) => ['order-videos', 'videos', params] as const,
  videoOccurrences: (videoId?: string) =>
    ['order-videos', 'video-occurrences', videoId] as const,
  analyzeStatus: (videoId?: string) =>
    ['order-videos', 'analyze-status', videoId] as const,
  orders: (params?: unknown) => ['order-videos', 'orders', params] as const,
  clips: ['order-videos', 'clips'] as const,
  analytics: (days: number) => ['order-videos', 'analytics', days] as const,
};

export function useYouTubeStatus() {
  return useQuery({
    queryKey: KEYS.youtubeStatus,
    queryFn: () => orderVideosApi.getYouTubeStatus(),
  });
}

export function useOrderLiveVideos(params?: {
  page?: number;
  limit?: number;
  search?: string;
}) {
  return useQuery({
    queryKey: KEYS.videos(params),
    queryFn: () => orderVideosApi.listVideos(params),
  });
}

export function useVideoOccurrences(videoId?: string) {
  return useQuery({
    queryKey: KEYS.videoOccurrences(videoId),
    queryFn: () => orderVideosApi.getVideoOccurrences(videoId as string),
    enabled: Boolean(videoId),
  });
}

export function useVideoAnalyzerCapabilities(enabled = true) {
  return useQuery({
    queryKey: KEYS.capabilities,
    queryFn: () => orderVideosApi.getSystemCapabilities(),
    enabled,
    staleTime: 30_000,
  });
}

export function useVideoAnalysisStatus(videoId?: string) {
  return useQuery({
    queryKey: KEYS.analyzeStatus(videoId),
    queryFn: () => orderVideosApi.getVideoAnalysisStatus(videoId as string),
    enabled: Boolean(videoId),
    refetchInterval: (query) => {
      const stage = query.state.data?.stage;
      if (
        stage === 'DOWNLOADING' ||
        stage === 'EXTRACTING_FRAMES' ||
        stage === 'ANALYZING_FRAMES' ||
        stage === 'SAVING'
      ) {
        return 2000;
      }
      return false;
    },
  });
}

export function useStartVideoAnalysis() {
  const qc = useQueryClient();
  const { t } = useI18n();
  return useMutation({
    mutationFn: ({
      videoId,
      payload,
    }: {
      videoId: string;
      payload: {
        startSec?: number;
        endSec?: number;
        fullVideo?: boolean;
        intervalSec?: number;
        platformFilter?: 'ALL' | 'TIKTOK_SHOP' | 'SHOPEE' | 'LOCAL';
      };
    }) => orderVideosApi.startVideoAnalysis(videoId, payload),
    onSuccess: (job) => {
      void qc.invalidateQueries({ queryKey: KEYS.analyzeStatus(job.videoId) });
      toast.success(t('orderVideos.toastAnalyzeStarted'));
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });
}

export function useSearchOrderInVideo() {
  const qc = useQueryClient();
  const { t } = useI18n();
  return useMutation({
    mutationFn: ({
      videoId,
      payload,
    }: {
      videoId: string;
      payload: {
        query: string;
        startSec?: number;
        endSec?: number;
        fullVideo?: boolean;
        intervalSec?: number;
        stopOnFirstMatch?: boolean;
        platformFilter?: 'ALL' | 'TIKTOK_SHOP' | 'SHOPEE' | 'LOCAL';
      };
    }) => orderVideosApi.searchOrderInVideo(videoId, payload),
    onSuccess: (job) => {
      void qc.invalidateQueries({ queryKey: KEYS.analyzeStatus(job.videoId) });
      toast.success(
        t('orderVideos.toastOrderSearchStarted', {
          query: job.targetQuery || '',
        }),
      );
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });
}

export function useCancelVideoAnalysis() {
  const qc = useQueryClient();
  const { t } = useI18n();
  return useMutation({
    mutationFn: (videoId: string) => orderVideosApi.cancelVideoAnalysis(videoId),
    onSuccess: (res, videoId) => {
      void qc.invalidateQueries({ queryKey: KEYS.analyzeStatus(videoId) });
      if (res.cancelled) {
        toast.info(t('orderVideos.toastAnalyzeCancelled'));
      }
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });
}

export function useUploadYouTubeCookies() {
  const qc = useQueryClient();
  const { t } = useI18n();
  return useMutation({
    mutationFn: (content: string) => orderVideosApi.uploadYouTubeCookies(content),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: KEYS.capabilities });
      void qc.invalidateQueries({ queryKey: KEYS.notifications });
      toast.success(
        t('orderVideos.toastCookiesUploaded', { count: res.cookieLinesCount }),
      );
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });
}

export function useOrderVideoAudits(params?: OrderVideoOrdersQuery) {
  return useQuery({
    queryKey: KEYS.orders(params),
    queryFn: () => orderVideosApi.listOrders(params),
  });
}

export function useOrderVideoClips() {
  return useQuery({
    queryKey: KEYS.clips,
    queryFn: () => orderVideosApi.listClips(),
  });
}

export function useOrderVideoAnalytics(days = 14) {
  return useQuery({
    queryKey: KEYS.analytics(days),
    queryFn: () => orderVideosApi.getAnalytics(days),
  });
}

export function useDisconnectYouTube() {
  const qc = useQueryClient();
  const { t } = useI18n();
  return useMutation({
    mutationFn: () => orderVideosApi.disconnectYouTube(),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: KEYS.all });
      toast.success(t('orderVideos.toastDisconnected'));
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });
}

export function useSyncYouTubeVideos() {
  const qc = useQueryClient();
  const { t } = useI18n();
  return useMutation({
    mutationFn: (fullSync?: boolean) =>
      orderVideosApi.syncYouTube(fullSync ?? true),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: KEYS.all });
      void qc.invalidateQueries({ queryKey: KEYS.notifications });
      toast.success(
        t('orderVideos.toastSynced', {
          count: res.syncedCount,
          total: res.totalVideos,
        }),
      );
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });
}

export function useAddManualVideo() {
  const qc = useQueryClient();
  const { t } = useI18n();
  return useMutation({
    mutationFn: (payload: AddManualVideoPayload) =>
      orderVideosApi.addManualVideo(payload),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: KEYS.all });
      void qc.invalidateQueries({ queryKey: KEYS.notifications });
      toast.success(t('orderVideos.toastVideoAdded'));
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });
}

export function useRunOcrScan() {
  const qc = useQueryClient();
  const { t } = useI18n();
  return useMutation({
    mutationFn: (videoId: string) => orderVideosApi.runOcrScan(videoId),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: KEYS.all });
      void qc.invalidateQueries({ queryKey: KEYS.notifications });
      if (res.detectedCount > 0) {
        toast.success(
          t('orderVideos.toastOcrDone', { count: res.detectedCount }),
        );
      } else {
        toast.info(t('orderVideos.toastOcrEmpty'));
      }
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });
}

export function useRecordBarcodeScan() {
  const qc = useQueryClient();
  const { t } = useI18n();
  return useMutation({
    mutationFn: (payload: BarcodeScanPayload) =>
      orderVideosApi.recordBarcodeScan(payload),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: KEYS.all });
      void qc.invalidateQueries({ queryKey: KEYS.notifications });
      toast.success(t('orderVideos.toastOccurrenceSaved'));
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });
}

export function useMatchOrderByTime() {
  const qc = useQueryClient();
  const { t } = useI18n();
  return useMutation({
    mutationFn: (payload: {
      orderCode: string;
      packedAt: string;
      platform?: 'TIKTOK_SHOP' | 'SHOPEE' | 'LOCAL';
      note?: string;
    }) => orderVideosApi.matchOrderByTime(payload),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: KEYS.all });
      void qc.invalidateQueries({ queryKey: KEYS.notifications });
      toast.success(
        t('orderVideos.toastMatchTimeSuccess', { video: res.video.title }),
      );
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });
}

export function useBulkMatchOrdersByTime() {
  const qc = useQueryClient();
  const { t } = useI18n();
  return useMutation({
    mutationFn: (payload: {
      items: Array<{
        orderCode: string;
        packedAt: string;
        platform?: 'TIKTOK_SHOP' | 'SHOPEE' | 'LOCAL';
        note?: string;
      }>;
    }) => orderVideosApi.bulkMatchOrdersByTime(payload),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: KEYS.all });
      void qc.invalidateQueries({ queryKey: KEYS.notifications });
      toast.success(
        t('orderVideos.toastBulkMatchSuccess', {
          matched: res.matchedCount,
          total: res.totalSubmitted,
        }),
      );
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });
}

export function useDeleteOccurrence() {
  const qc = useQueryClient();
  const { t } = useI18n();
  return useMutation({
    mutationFn: (id: string) => orderVideosApi.deleteOccurrence(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: KEYS.all });
      void qc.invalidateQueries({ queryKey: KEYS.notifications });
      toast.success(t('orderVideos.toastOccurrenceDeleted'));
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });
}

export function useCreateOrderVideoClip() {
  const qc = useQueryClient();
  const { t } = useI18n();
  return useMutation({
    mutationFn: (payload: CreateClipPayload) =>
      orderVideosApi.createClip(payload),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: KEYS.all });
      void qc.invalidateQueries({ queryKey: KEYS.notifications });
      toast.success(t('orderVideos.toastClipSaved'));
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });
}

export function useQuickExportClipMp4() {
  const qc = useQueryClient();
  const { t } = useI18n();
  return useMutation({
    mutationFn: (payload: CreateClipPayload) =>
      orderVideosApi.quickExportClip(payload),
    onMutate: () => ({
      toastId: toast.loading(t('orderVideos.toastExportingClip')),
    }),
    onSuccess: (_data, _vars, ctx) => {
      if (ctx?.toastId) toast.dismiss(ctx.toastId);
      void qc.invalidateQueries({ queryKey: KEYS.all });
      void qc.invalidateQueries({ queryKey: KEYS.notifications });
      toast.success(t('orderVideos.toastExportSuccess'));
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.toastId) toast.dismiss(ctx.toastId);
      void qc.invalidateQueries({ queryKey: KEYS.clips });
      toast.error(getErrorMessage(err));
    },
  });
}

export function useExportClipMp4() {
  const qc = useQueryClient();
  const { t } = useI18n();
  return useMutation({
    mutationFn: (clipId: string) => orderVideosApi.exportClipMp4(clipId),
    onMutate: () => ({
      toastId: toast.loading(t('orderVideos.toastExportingClip')),
    }),
    onSuccess: (_data, _vars, ctx) => {
      if (ctx?.toastId) toast.dismiss(ctx.toastId);
      void qc.invalidateQueries({ queryKey: KEYS.clips });
      void qc.invalidateQueries({ queryKey: KEYS.notifications });
      toast.success(t('orderVideos.toastExportSuccess'));
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.toastId) toast.dismiss(ctx.toastId);
      void qc.invalidateQueries({ queryKey: KEYS.clips });
      toast.error(getErrorMessage(err));
    },
  });
}

export function useDeleteOrderVideoClip() {
  const qc = useQueryClient();
  const { t } = useI18n();
  return useMutation({
    mutationFn: (clipId: string) => orderVideosApi.deleteClip(clipId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: KEYS.all });
      void qc.invalidateQueries({ queryKey: KEYS.notifications });
      toast.success(t('orderVideos.toastClipDeleted'));
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });
}

