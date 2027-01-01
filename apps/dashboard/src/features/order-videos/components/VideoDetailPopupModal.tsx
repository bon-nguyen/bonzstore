import { useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Play,
  Plus,
  ScanSearch,
  Scissors,
  Search,
  Square,
  Trash2,
  Upload,
  XCircle,
  Youtube,
} from 'lucide-react';
import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type {
  OrderLiveVideoItem,
  OrderVideoClipItem,
  OrderVideoPlatform,
  VideoPlatformFilter,
} from '../../../api/types/order-videos.types';
import { Button } from '../../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../components/ui/dialog';
import { FormField } from '../../../components/ui/form-field';
import { Input } from '../../../components/ui/input';
import { RHFTimeDurationInput } from '../../../components/ui/rhf-fields';
import { Select } from '../../../components/ui/select';
import { formatDateTime } from '../../../lib/utils';
import { translateBackendMessage, useI18n } from '../../i18n/I18nContext';
import {
  useCancelVideoAnalysis,
  useDeleteOccurrence,
  useQuickExportClipMp4,
  useRecordBarcodeScan,
  useSearchOrderInVideo,
  useStartVideoAnalysis,
  useUploadYouTubeCookies,
  useVideoAnalysisStatus,
  useVideoAnalyzerCapabilities,
  useVideoOccurrences,
} from '../hooks/useOrderVideos';
import { formatSecondsClock } from '../utils/timeFormat';

interface ScanFormValues {
  startSec: number;
  endSec: number;
  fullVideo: boolean;
  intervalSec: string;
}

interface CutFormValues {
  startSec: number;
  endSec: number;
  orderCode: string;
}

interface QuickMarkFormValues {
  orderCode: string;
  timestampSec: number;
  platform: OrderVideoPlatform;
  note: string;
}

interface VideoDetailPopupModalProps {
  video: OrderLiveVideoItem | null;
  onClose: () => void;
  onDownloadExportedClip: (clip: OrderVideoClipItem) => Promise<void>;
}

export function VideoDetailPopupModal({
  video,
  onClose,
  onDownloadExportedClip,
}: VideoDetailPopupModalProps) {
  const { t } = useI18n();
  const queryClient = useQueryClient();

  const occurrencesQuery = useVideoOccurrences(video?.id);
  const capsQuery = useVideoAnalyzerCapabilities(Boolean(video));
  const analyzeStatusQuery = useVideoAnalysisStatus(video?.id);
  const startAnalysis = useStartVideoAnalysis();
  const searchOrderInVideo = useSearchOrderInVideo();
  const cancelAnalysis = useCancelVideoAnalysis();
  const uploadCookies = useUploadYouTubeCookies();
  const cookiesFileInputRef = useRef<HTMLInputElement | null>(null);
  const recordScan = useRecordBarcodeScan();
  const deleteOccurrence = useDeleteOccurrence();
  const quickExport = useQuickExportClipMp4();

  const [playRange, setPlayRange] = useState<{
    startSec: number;
    endSec?: number;
  }>({ startSec: 0 });

  // Order Search Inside This Video controls
  const [orderSearchQuery, setOrderSearchQuery] = useState('');
  const [searchPlatformFilter, setSearchPlatformFilter] =
    useState<VideoPlatformFilter>('ALL');
  const [searchFullVideo, setSearchFullVideo] = useState(true);
  const [searchStopOnFirst, setSearchStopOnFirst] = useState(true);

  // React Hook Form: AI Video Scan Range
  const scanForm = useForm<ScanFormValues>({
    defaultValues: {
      startSec: 0,
      endSec: 300,
      fullVideo: false,
      intervalSec: '5',
    },
  });
  const scanFullVideo = scanForm.watch('fullVideo');

  // React Hook Form: Custom Clip Cutter
  const cutForm = useForm<CutFormValues>({
    defaultValues: {
      startSec: 60,
      endSec: 120,
      orderCode: '',
    },
  });
  const cutStartSecWatch = cutForm.watch('startSec');
  const cutEndSecWatch = cutForm.watch('endSec');

  // React Hook Form: Quick Manual Mark
  const markForm = useForm<QuickMarkFormValues>({
    defaultValues: {
      orderCode: '',
      timestampSec: 60,
      platform: 'TIKTOK_SHOP',
      note: '',
    },
  });

  const lastCompletedJobRef = useRef<string>('');
  const lastFailedJobRef = useRef<string>('');

  const seekPlayerWithNotice = (
    startSec: number,
    endSec?: number,
    codeLabel?: string,
  ) => {
    setPlayRange({ startSec, endSec });
    toast.info(
      endSec && endSec > startSec
        ? t('orderVideos.toastSeekRange', {
            from: formatSecondsClock(startSec),
            to: formatSecondsClock(endSec),
            code: codeLabel ? ` (${codeLabel})` : '',
          })
        : t('orderVideos.toastSeekPoint', {
            at: formatSecondsClock(startSec),
          }),
    );
  };

  useEffect(() => {
    if (video) {
      const maxDur = video.durationSeconds > 0 ? video.durationSeconds : 3600;
      setPlayRange({ startSec: 0 });
      setOrderSearchQuery('');
      setSearchPlatformFilter('ALL');
      setSearchFullVideo(true);
      setSearchStopOnFirst(true);
      scanForm.reset({
        startSec: 0,
        endSec: Math.min(maxDur, 300),
        fullVideo: false,
        intervalSec: '5',
      });
      cutForm.reset({
        startSec: Math.min(maxDur, 60),
        endSec: Math.min(maxDur, 120),
        orderCode: '',
      });
      markForm.reset({
        orderCode: '',
        timestampSec: Math.min(maxDur, 60),
        platform: 'TIKTOK_SHOP',
        note: '',
      });
    }
  }, [video, scanForm, cutForm, markForm]);

  // Tự động làm mới danh sách mốc thời gian, thông báo & nhảy thẳng tới mốc khớp khi job quét/tìm đơn hoàn tất hoặc thất bại
  const job = analyzeStatusQuery.data;
  useEffect(() => {
    if (
      job?.stage === 'COMPLETED' &&
      job.jobId &&
      lastCompletedJobRef.current !== job.jobId
    ) {
      lastCompletedJobRef.current = job.jobId;
      void queryClient.invalidateQueries({ queryKey: ['order-videos'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });

      if (job.mode === 'ORDER_SEARCH') {
        const firstMatch = job.matchedItems?.[0];
        if (firstMatch) {
          const start = firstMatch.suggestedStartSec ?? firstMatch.timestampSec;
          const end = firstMatch.suggestedEndSec ?? start + 90;
          setPlayRange({ startSec: start, endSec: end });
          cutForm.setValue('startSec', start);
          cutForm.setValue('endSec', end);
          cutForm.setValue('orderCode', firstMatch.orderCode);
          toast.success(
            t('orderVideos.toastOrderSearchFound', {
              count: job.matchedCount || job.matchedItems?.length || 1,
              query: job.targetQuery || '',
            }),
          );
        } else {
          toast.info(
            t('orderVideos.toastOrderSearchNotFound', {
              query: job.targetQuery || '',
            }),
          );
        }
      } else {
        const confirmed = job.confirmedTwoStepCount ?? 0;
        toast.success(
          confirmed > 0
            ? t('orderVideos.toastAnalyzeDoneTwoStep', {
                count: job.detectedCount,
                confirmed,
              })
            : t('orderVideos.toastAnalyzeDone', { count: job.detectedCount }),
        );
      }
    } else if (
      job?.stage === 'FAILED' &&
      job.jobId &&
      job.error &&
      lastFailedJobRef.current !== job.jobId
    ) {
      lastFailedJobRef.current = job.jobId;
      if (!job.error.includes('Đã hủy tác vụ quét')) {
        toast.error(translateBackendMessage(job.error));
      }
    }
  }, [job, queryClient, t, cutForm]);

  if (!video) return null;

  const isAnalyzing = Boolean(
    job &&
    (job.stage === 'DOWNLOADING' ||
      job.stage === 'EXTRACTING_FRAMES' ||
      job.stage === 'ANALYZING_FRAMES' ||
      job.stage === 'SAVING'),
  );

  const liveUrl = `https://youtube.com/live/${video.youtubeVideoId}`;
  const embedParams = new URLSearchParams({
    start: String(Math.max(0, Math.floor(playRange.startSec))),
    rel: '0',
  });
  if (playRange.endSec && playRange.endSec > playRange.startSec) {
    embedParams.set('end', String(Math.floor(playRange.endSec)));
    embedParams.set('autoplay', '1');
  }
  const embedUrl = `https://www.youtube.com/embed/${encodeURIComponent(video.youtubeVideoId)}?${embedParams.toString()}`;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(liveUrl);
      toast.success(t('orderVideos.toastLinkCopied'));
    } catch {
      toast.error(t('orderVideos.toastCopyFailed'));
    }
  };

  const handleUploadCookiesFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const content = await file.text();
      await uploadCookies.mutateAsync(content);
    } catch {
      // handled by mutation onError toast
    }
  };

  const handleStartOrderSearch = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = orderSearchQuery.trim();
    if (!trimmed) return;
    const scanValues = scanForm.getValues();
    await searchOrderInVideo.mutateAsync({
      videoId: video.id,
      payload: {
        query: trimmed,
        startSec: searchFullVideo ? 0 : scanValues.startSec,
        endSec: searchFullVideo ? undefined : scanValues.endSec,
        fullVideo: searchFullVideo,
        intervalSec: Number(scanValues.intervalSec) || 5,
        stopOnFirstMatch: searchStopOnFirst,
        platformFilter: searchPlatformFilter,
      },
    });
  };

  const handleStartAnalyze = scanForm.handleSubmit(async (values) => {
    if (!values.fullVideo && values.endSec <= values.startSec) {
      scanForm.setError('endSec', { message: t('orderVideos.cutInvalidRange') });
      return;
    }
    scanForm.clearErrors('endSec');
    await startAnalysis.mutateAsync({
      videoId: video.id,
      payload: {
        startSec: values.startSec,
        endSec: values.fullVideo ? undefined : values.endSec,
        fullVideo: values.fullVideo,
        intervalSec: Number(values.intervalSec) || 5,
        platformFilter: searchPlatformFilter,
      },
    });
  });

  const handleCustomCutDownload = cutForm.handleSubmit(async (values) => {
    if (values.endSec <= values.startSec) {
      cutForm.setError('endSec', { message: t('orderVideos.cutInvalidRange') });
      return;
    }
    cutForm.clearErrors('endSec');
    const labelCode = values.orderCode.trim().toUpperCase() || video.youtubeVideoId;
    const exported = await quickExport.mutateAsync({
      title: `${labelCode} (${formatSecondsClock(values.startSec)} - ${formatSecondsClock(values.endSec)})`,
      orderCode: labelCode,
      segments: [
        {
          videoId: video.id,
          startSec: values.startSec,
          endSec: values.endSec,
          label: `${labelCode} (${formatSecondsClock(values.startSec)} → ${formatSecondsClock(values.endSec)})`,
          classification: 'PACKING',
        },
      ],
    });
    if (exported.exportStatus === 'EXPORTED') {
      await onDownloadExportedClip(exported);
    }
  });

  const handleQuickMark = markForm.handleSubmit(async (values) => {
    const code = values.orderCode.trim().toUpperCase();
    if (!code) return;
    await recordScan.mutateAsync({
      orderCode: code,
      platform: values.platform,
      videoId: video.id,
      timestampSec: values.timestampSec,
      note: values.note.trim(),
    });
    markForm.setValue('orderCode', '');
    markForm.setValue('note', '');
    setPlayRange({ startSec: values.timestampSec });
  });

  const handleQuickCutDownload = async (occ: {
    orderCode: string;
    startSec: number;
    endSec: number;
    classification: 'PACKING' | 'RETURN';
  }) => {
    const exported = await quickExport.mutateAsync({
      title: `${occ.orderCode} (${formatSecondsClock(occ.startSec)} - ${formatSecondsClock(occ.endSec)})`,
      orderCode: occ.orderCode,
      segments: [
        {
          videoId: video.id,
          startSec: occ.startSec,
          endSec: occ.endSec,
          label: `${occ.orderCode} (${formatSecondsClock(occ.startSec)} → ${formatSecondsClock(occ.endSec)})`,
          classification: occ.classification,
        },
      ],
    });
    if (exported.exportStatus === 'EXPORTED') {
      await onDownloadExportedClip(exported);
    }
  };

  const occs = occurrencesQuery.data?.occurrences || [];
  const caps = capsQuery.data;

  // Lọc nhanh tức thì trong danh sách mốc đã có của video này (0ms), kết hợp sàn thương mại
  const trimmedSearch = orderSearchQuery.trim().toLowerCase();
  const compactSearch = trimmedSearch.replace(/[\s_-]+/g, '');
  const instantMatches =
    trimmedSearch.length >= 2 || searchPlatformFilter !== 'ALL'
      ? occs.filter((occ) => {
          if (
            searchPlatformFilter !== 'ALL' &&
            occ.platform !== searchPlatformFilter
          ) {
            return false;
          }
          if (trimmedSearch.length < 2) return true;
          const compactCode = occ.orderCode.toLowerCase().replace(/[\s_-]+/g, '');
          return (
            occ.orderCode.toLowerCase().includes(trimmedSearch) ||
            (compactSearch.length >= 2 && compactCode.includes(compactSearch)) ||
            occ.note.toLowerCase().includes(trimmedSearch)
          );
        })
      : [];

  const platformFilterOptions: Array<{
    value: VideoPlatformFilter;
    label: string;
  }> = [
    { value: 'ALL', label: t('orderVideos.platformFilterAll') },
    { value: 'SHOPEE', label: 'Shopee' },
    { value: 'TIKTOK_SHOP', label: 'TikTok Shop' },
    { value: 'LOCAL', label: t('orderVideos.platformLocal') },
  ];

  const stageLabel =
    job?.stage === 'DOWNLOADING'
      ? t('orderVideos.analyzeStageDownloading')
      : job?.stage === 'EXTRACTING_FRAMES'
        ? t('orderVideos.analyzeStageExtracting')
        : job?.stage === 'ANALYZING_FRAMES'
          ? job.mode === 'ORDER_SEARCH' && job.targetQuery
            ? t('orderVideos.searchStageScanningTarget', {
                query: job.targetQuery,
                done: job.framesProcessed,
                total: job.framesTotal,
              })
            : t('orderVideos.analyzeStageScanning', {
                done: job.framesProcessed,
                total: job.framesTotal,
              })
          : job?.stage === 'SAVING'
            ? t('orderVideos.analyzeStageSaving')
            : job?.stage === 'COMPLETED'
              ? job.mode === 'ORDER_SEARCH'
                ? t('orderVideos.searchAiResultsTitle', {
                    query: job.targetQuery || '',
                    count: job.matchedCount ?? job.matchedItems?.length ?? 0,
                  })
                : t('orderVideos.analyzeStageCompleted', {
                    count: job.detectedCount,
                  })
              : '';

  return (
    <Dialog open={Boolean(video)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            <Youtube className="h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" />
            <span className="truncate">{video.title}</span>
          </DialogTitle>
          <DialogDescription>
            {formatDateTime(video.publishedAt)} ·{' '}
            {formatSecondsClock(video.durationSeconds)} · {video.visibility}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* 1. Embedded Player + Direct YouTube Link Bar */}
          <div className="overflow-hidden rounded-xl border border-border bg-black">
            <div className="aspect-video w-full">
              <iframe
                key={`${video.youtubeVideoId}-${playRange.startSec}-${playRange.endSec || 0}`}
                src={embedUrl}
                title={video.title}
                className="h-full w-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 bg-zinc-950 px-4 py-2.5 text-xs text-zinc-200">
              <div className="flex min-w-0 items-center gap-2">
                <span className="shrink-0 text-zinc-400">
                  {t('orderVideos.popupVideoLinkLabel')}:
                </span>
                <a
                  href={liveUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="truncate font-mono text-sky-400 hover:underline"
                >
                  {liveUrl}
                </a>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  leftIcon={<Copy className="h-3.5 w-3.5" />}
                  onClick={() => void handleCopyLink()}
                  className="h-7 px-2.5 text-[11px]"
                >
                  {t('orderVideos.btnCopyLink')}
                </Button>
                <a
                  href={liveUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 text-[11px] font-semibold text-zinc-100 hover:bg-zinc-800"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>{t('orderVideos.btnOpenYouTube')}</span>
                </a>
              </div>
            </div>
          </div>

          {/* 1B. Search Order Directly Inside This Video (Tìm kiếm đơn hàng từ video này) */}
          <form
            onSubmit={handleStartOrderSearch}
            className="space-y-3 rounded-xl border border-sky-600/30 bg-sky-500/5 p-4 dark:border-sky-400/30 dark:bg-sky-400/5"
          >
            <div className="space-y-0.5">
              <p className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                <Search className="h-4 w-4 text-sky-700 dark:text-sky-400" />
                <span>{t('orderVideos.searchInVideoTitle')}</span>
              </p>
              <p className="text-[11px] text-muted-foreground">
                {t('orderVideos.searchInVideoDesc')}
              </p>
            </div>

            {/* Chọn nhanh Sàn thương mại (All / Shopee / TikTok Shop / Nội bộ) để tìm nhanh hơn */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-muted-foreground">
                {t('orderVideos.fieldPlatform')}:
              </span>
              {platformFilterOptions.map((opt) => {
                const active = searchPlatformFilter === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={isAnalyzing}
                    onClick={() => setSearchPlatformFilter(opt.value)}
                    className={
                      active
                        ? 'rounded-full border border-sky-600 bg-sky-600 px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm transition-colors dark:border-primary dark:bg-primary dark:text-zinc-950'
                        : 'rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors hover:border-sky-500/50 hover:bg-muted disabled:opacity-50'
                    }
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="video-order-search"
                  value={orderSearchQuery}
                  onChange={(e) => setOrderSearchQuery(e.target.value)}
                  placeholder={t('orderVideos.searchInVideoPlaceholder')}
                  className="h-9 pl-9 font-mono text-xs"
                  disabled={isAnalyzing}
                />
              </div>
              <Button
                type="submit"
                size="sm"
                disabled={orderSearchQuery.trim().length < 3 || isAnalyzing}
                isLoading={
                  searchOrderInVideo.isPending ||
                  (isAnalyzing && job?.mode === 'ORDER_SEARCH')
                }
                leftIcon={<ScanSearch className="h-3.5 w-3.5" />}
                className="h-9 shrink-0"
              >
                {t('orderVideos.btnSearchInVideoAi')}
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11px] text-muted-foreground">
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={searchFullVideo}
                  disabled={isAnalyzing}
                  onChange={(e) => setSearchFullVideo(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-border accent-primary"
                />
                <span>
                  {t('orderVideos.searchFullVideoLabel', {
                    duration: formatSecondsClock(video.durationSeconds),
                  })}
                </span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={searchStopOnFirst}
                  disabled={isAnalyzing}
                  onChange={(e) => setSearchStopOnFirst(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-border accent-primary"
                />
                <span>{t('orderVideos.searchStopOnFirst')}</span>
              </label>
            </div>

            {/* Instant Indexed Matches (0ms) */}
            {instantMatches.length > 0 ? (
              <div className="space-y-1.5 rounded-lg border border-sky-600/25 bg-card p-2.5">
                <p className="text-[11px] font-semibold text-sky-700 dark:text-sky-400">
                  {t('orderVideos.searchInstantMatchesTitle', {
                    count: instantMatches.length,
                  })}
                </p>
                <div className="space-y-1.5">
                  {instantMatches.map((occ) => (
                    <div
                      key={occ.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/80 bg-muted/20 px-2.5 py-2"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs font-bold text-foreground">
                            {occ.orderCode}
                          </span>
                          <span className="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-700 dark:text-sky-400">
                            {formatSecondsClock(occ.startSec)} →{' '}
                            {formatSecondsClock(occ.endSec)}
                          </span>
                        </div>
                        {occ.note ? (
                          <p className="truncate text-[11px] text-muted-foreground">
                            {occ.note}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          leftIcon={<Play className="h-3 w-3" />}
                          onClick={() => {
                            seekPlayerWithNotice(
                              occ.startSec,
                              occ.endSec,
                              occ.orderCode,
                            );
                            cutForm.setValue('startSec', occ.startSec);
                            cutForm.setValue('endSec', occ.endSec);
                            cutForm.setValue('orderCode', occ.orderCode);
                          }}
                          className="h-7 px-2 text-[11px]"
                        >
                          {t('orderVideos.btnPlaySegment')}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          isLoading={quickExport.isPending}
                          leftIcon={<Download className="h-3 w-3" />}
                          onClick={() => void handleQuickCutDownload(occ)}
                          className="h-7 px-2 text-[11px]"
                        >
                          {t('orderVideos.btnCutAndDownload')}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {/* AI Order Search Result Cards (with Visual Frame Snapshot + 1-click Play & Cut MP4) */}
            {job &&
            job.mode === 'ORDER_SEARCH' &&
            job.stage === 'COMPLETED' ? (
              job.matchedItems && job.matchedItems.length > 0 ? (
                <div className="space-y-2 rounded-lg border border-teal-600/35 bg-card p-3 dark:border-primary/35">
                  <p className="text-xs font-bold text-teal-700 dark:text-primary">
                    {t('orderVideos.searchAiResultsTitle', {
                      query: job.targetQuery || '',
                      count: job.matchedItems.length,
                    })}
                  </p>
                  <div className="space-y-2">
                    {job.matchedItems.map((item, idx) => {
                      const start =
                        item.suggestedStartSec ??
                        item.billReceivedSec ??
                        item.timestampSec;
                      const end = item.suggestedEndSec ?? start + 90;
                      const step1Ts = item.billReceivedSec ?? item.timestampSec;
                      const step2Ts = item.billPastedSec ?? null;
                      return (
                        <div
                          key={`${item.orderCode}-${item.timestampSec}-${idx}`}
                          className="flex flex-col gap-3 rounded-lg border border-border bg-muted/20 p-2.5 sm:flex-row sm:items-start"
                        >
                          {item.framePreviewDataUrl ||
                          item.pastedFramePreviewDataUrl ? (
                            <div className="flex shrink-0 items-center gap-1.5">
                              {item.framePreviewDataUrl ? (
                                <div className="space-y-0.5 text-center">
                                  <img
                                    src={item.framePreviewDataUrl}
                                    alt={`${item.orderCode} step 1`}
                                    className="h-20 w-28 rounded-md border border-border object-cover"
                                  />
                                  <span className="block text-[9px] font-semibold text-muted-foreground">
                                    {t('orderVideos.twoStepSnap1')} (
                                    {formatSecondsClock(step1Ts)})
                                  </span>
                                </div>
                              ) : null}
                              {item.pastedFramePreviewDataUrl ? (
                                <div className="space-y-0.5 text-center">
                                  <img
                                    src={item.pastedFramePreviewDataUrl}
                                    alt={`${item.orderCode} step 2`}
                                    className="h-20 w-28 rounded-md border border-emerald-500/60 object-cover"
                                  />
                                  <span className="block text-[9px] font-semibold text-emerald-700 dark:text-emerald-400">
                                    {t('orderVideos.twoStepSnap2')} (
                                    {formatSecondsClock(step2Ts ?? end)})
                                  </span>
                                </div>
                              ) : null}
                            </div>
                          ) : null}
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-xs font-bold text-foreground">
                                {item.orderCode}
                              </span>
                              <span className="rounded bg-teal-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-teal-700 dark:text-primary">
                                {formatSecondsClock(start)} →{' '}
                                {formatSecondsClock(end)}
                              </span>
                              {item.twoStepConfirmed && step2Ts !== null ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                                  <CheckCircle2 className="h-3 w-3" />
                                  <span>
                                    {t('orderVideos.twoStepConfirmedBadge', {
                                      time: formatSecondsClock(step2Ts),
                                    })}
                                  </span>
                                </span>
                              ) : (
                                <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                  {t('orderVideos.twoStepFallbackBadge')}
                                </span>
                              )}
                              <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                                {Math.round((item.confidence || 0.9) * 100)}%
                              </span>
                            </div>
                            <p className="text-[11px] text-muted-foreground">
                              {item.note}
                            </p>
                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                leftIcon={<Play className="h-3 w-3" />}
                                onClick={() => {
                                  seekPlayerWithNotice(
                                    start,
                                    end,
                                    item.orderCode,
                                  );
                                  cutForm.setValue('startSec', start);
                                  cutForm.setValue('endSec', end);
                                  cutForm.setValue('orderCode', item.orderCode);
                                }}
                                className="h-7 px-2.5 text-[11px]"
                              >
                                {t('orderVideos.btnPlaySegment')}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                isLoading={quickExport.isPending}
                                leftIcon={<Download className="h-3 w-3" />}
                                onClick={() =>
                                  void handleQuickCutDownload({
                                    orderCode: item.orderCode,
                                    startSec: start,
                                    endSec: end,
                                    classification: 'PACKING',
                                  })
                                }
                                className="h-7 px-2.5 text-[11px]"
                              >
                                {t('orderVideos.btnCutAndDownload')}
                              </Button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200">
                  {t('orderVideos.searchAiNoMatch', {
                    query: job.targetQuery || '',
                    frames: job.framesProcessed,
                  })}
                </div>
              )
            ) : null}
          </form>

          {/* 2. AI Video Frame Analyzer (Quét phân tích phát hiện mã vận đơn & tự note mốc thời gian) */}
          <form
            onSubmit={handleStartAnalyze}
            className="space-y-3 rounded-xl border border-teal-600/30 bg-teal-500/5 p-4 dark:border-primary/30 dark:bg-primary/5"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-0.5">
                <p className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                  <ScanSearch className="h-4 w-4 text-teal-700 dark:text-primary" />
                  <span>{t('orderVideos.analyzeTitle')}</span>
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {t('orderVideos.analyzeDesc')}
                </p>
                <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[10px] font-semibold">
                  <span className="rounded-md border border-sky-600/30 bg-sky-500/10 px-2 py-0.5 text-sky-700 dark:text-sky-400">
                    {t('orderVideos.twoStepRuleStep1')}
                  </span>
                  <span className="text-muted-foreground">→</span>
                  <span className="rounded-md border border-emerald-600/30 bg-emerald-500/10 px-2 py-0.5 text-emerald-700 dark:text-emerald-400">
                    {t('orderVideos.twoStepRuleStep2')}
                  </span>
                </div>
              </div>
              {caps ? (
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
                  {[
                    { label: 'yt-dlp', ok: caps.ytDlpInstalled },
                    { label: 'ffmpeg', ok: caps.ffmpegInstalled },
                    {
                      label: 'AI Vision',
                      ok: caps.geminiConfigured || caps.zbarInstalled,
                    },
                    ...(video.visibility === 'PRIVATE'
                        ? [
                          {
                            label:
                              caps.cookiesSource === 'FILE'
                                ? 'Cookies (File)'
                                : 'Cookies',
                            ok: caps.cookiesSource === 'FILE',
                          },
                        ]
                        : []),
                  ].map((pill) => (
                    <span
                      key={pill.label}
                      className={
                        pill.ok
                          ? 'inline-flex items-center gap-1 rounded-full border border-teal-600/30 bg-teal-500/15 px-2 py-0.5 text-teal-700 dark:text-primary'
                          : 'inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-amber-700 dark:text-amber-300'
                      }
                    >
                      {pill.ok ? (
                        <CheckCircle2 className="h-3 w-3" />
                      ) : (
                        <XCircle className="h-3 w-3" />
                      )}
                      <span>{pill.label}</span>
                    </span>
                  ))}
                  {video.visibility === 'PRIVATE' ? (
                    <>
                      <input
                        ref={cookiesFileInputRef}
                        type="file"
                        accept=".txt,text/plain"
                        className="hidden"
                        onChange={(e) => void handleUploadCookiesFile(e)}
                      />
                      <button
                        type="button"
                        disabled={uploadCookies.isPending}
                        onClick={() => cookiesFileInputRef.current?.click()}
                        className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2 py-0.5 text-[10px] font-semibold text-foreground transition-colors hover:bg-muted disabled:opacity-50"
                      >
                        <Upload className="h-3 w-3" />
                        <span>
                          {caps.cookiesSource === 'FILE'
                            ? t('orderVideos.btnReplaceCookiesFile')
                            : t('orderVideos.btnUploadCookiesFile')}
                        </span>
                      </button>
                    </>
                  ) : null}
                </div>
              ) : null}
            </div>

            {video.visibility === 'PRIVATE' && caps && caps.cookiesSource !== 'FILE' ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200">
                <p className="min-w-0 flex-1">
                  {t('orderVideos.privateCookiesUploadHint')}{' '}
                  <a
                    href="https://chromewebstore.google.com/detail/get-cookiestxt-locally/cclelndahbckbenkjhflpdbgdldlbecc"
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold underline"
                  >
                    Get cookies.txt LOCALLY
                  </a>
                  <span className="mt-0.5 block opacity-90">
                    {t('orderVideos.privateCookiesIncognitoTip')}
                  </span>
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  isLoading={uploadCookies.isPending}
                  leftIcon={<Upload className="h-3.5 w-3.5" />}
                  onClick={() => cookiesFileInputRef.current?.click()}
                  className="h-7 shrink-0 px-2.5 text-[11px]"
                >
                  {t('orderVideos.btnUploadCookiesFile')}
                </Button>
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-12">
              <div className="sm:col-span-3">
                <RHFTimeDurationInput
                  control={scanForm.control}
                  name="startSec"
                  id="scan-from"
                  label={t('orderVideos.analyzeFrom')}
                  maxSeconds={video.durationSeconds || undefined}
                  disabled={scanFullVideo || isAnalyzing}
                />
              </div>
              <div className="sm:col-span-3">
                <RHFTimeDurationInput
                  control={scanForm.control}
                  name="endSec"
                  id="scan-to"
                  label={t('orderVideos.analyzeTo')}
                  maxSeconds={video.durationSeconds || undefined}
                  disabled={scanFullVideo || isAnalyzing}
                />
              </div>
              <div className="sm:col-span-3">
                <Controller
                  control={scanForm.control}
                  name="intervalSec"
                  render={({ field }) => (
                    <FormField
                      label={t('orderVideos.analyzeInterval')}
                      htmlFor="scan-interval"
                    >
                      <Select
                        id="scan-interval"
                        value={field.value}
                        disabled={isAnalyzing}
                        onChange={(e) => field.onChange(e.target.value)}
                        options={[
                          { value: '3', label: '3s / frame' },
                          { value: '5', label: '5s / frame' },
                          { value: '10', label: '10s / frame' },
                          { value: '15', label: '15s / frame' },
                        ]}
                        className="h-9 text-xs"
                      />
                    </FormField>
                  )}
                />
              </div>
              <div className="flex items-end sm:col-span-3">
                <Button
                  type="submit"
                  size="sm"
                  isLoading={startAnalysis.isPending || isAnalyzing}
                  leftIcon={<ScanSearch className="h-3.5 w-3.5" />}
                  className="h-9 w-full"
                >
                  {t('orderVideos.btnStartAnalyze')}
                </Button>
              </div>
            </div>

            <Controller
              control={scanForm.control}
              name="fullVideo"
              render={({ field }) => (
                <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={field.value}
                    disabled={isAnalyzing}
                    onChange={(e) => field.onChange(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-border accent-primary"
                  />
                  <span>
                    {t('orderVideos.analyzeFullVideoLabel', {
                      duration: formatSecondsClock(video.durationSeconds),
                    })}
                  </span>
                </label>
              )}
            />

            {/* Live Progress Bar */}
            {job && job.stage !== 'IDLE' ? (
              <div className="space-y-1.5 rounded-lg border border-border bg-card p-3">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-foreground">
                    {job.stage === 'FAILED'
                      ? t('orderVideos.analyzeStageFailed')
                      : stageLabel}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-muted-foreground">
                      {job.progressPercent}%
                    </span>
                    {isAnalyzing ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        isLoading={cancelAnalysis.isPending}
                        leftIcon={<Square className="h-3 w-3" />}
                        onClick={() => cancelAnalysis.mutate(video.id)}
                        className="h-6 px-2 text-[10px]"
                      >
                        {t('orderVideos.btnCancelAnalyze')}
                      </Button>
                    ) : null}
                  </div>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className={
                      job.stage === 'FAILED'
                        ? 'h-full bg-rose-500 transition-all'
                        : 'h-full bg-teal-600 transition-all dark:bg-primary'
                    }
                    style={{ width: `${Math.max(4, job.progressPercent)}%` }}
                  />
                </div>
                {job.error ? (
                  <p className="text-[11px] text-rose-600 dark:text-rose-400">
                    {translateBackendMessage(job.error)}
                  </p>
                ) : null}
              </div>
            ) : null}
          </form>

          {/* 3. Custom Clip Cutter & Download (Cắt & Tải đoạn bất kỳ về máy) */}
          <form
            onSubmit={handleCustomCutDownload}
            className="space-y-3 rounded-xl border border-border bg-muted/25 p-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <p className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                  <Scissors className="h-4 w-4 text-teal-700 dark:text-primary" />
                  <span>{t('orderVideos.customCutTitle')}</span>
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {t('orderVideos.customCutDesc')}
                </p>
              </div>
              {cutEndSecWatch > cutStartSecWatch ? (
                <span className="rounded-full bg-teal-500/15 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-teal-700 dark:text-primary">
                  {t('orderVideos.clipDurationBadge', {
                    duration: formatSecondsClock(
                      cutEndSecWatch - cutStartSecWatch,
                    ),
                  })}
                </span>
              ) : null}
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-12">
              <div className="sm:col-span-3">
                <RHFTimeDurationInput
                  control={cutForm.control}
                  name="startSec"
                  id="cut-from"
                  label={t('orderVideos.analyzeFrom')}
                  maxSeconds={video.durationSeconds || undefined}
                  required
                />
              </div>
              <div className="sm:col-span-3">
                <RHFTimeDurationInput
                  control={cutForm.control}
                  name="endSec"
                  id="cut-to"
                  label={t('orderVideos.analyzeTo')}
                  maxSeconds={video.durationSeconds || undefined}
                  required
                />
              </div>
              <div className="sm:col-span-3">
                <Controller
                  control={cutForm.control}
                  name="orderCode"
                  render={({ field }) => (
                    <FormField
                      label={t('orderVideos.fieldOrderCode')}
                      htmlFor="cut-code"
                    >
                      <Input
                        id="cut-code"
                        value={field.value}
                        onChange={(e) =>
                          field.onChange(e.target.value.toUpperCase())
                        }
                        placeholder="SPXVN... / TT..."
                        className="h-9 font-mono text-xs uppercase"
                      />
                    </FormField>
                  )}
                />
              </div>
              <div className="flex items-end gap-1.5 sm:col-span-3">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const vals = cutForm.getValues();
                    seekPlayerWithNotice(
                      vals.startSec,
                      vals.endSec,
                      vals.orderCode || undefined,
                    );
                  }}
                  className="h-9 px-2.5"
                  title={t('orderVideos.btnPlaySegment')}
                >
                  <Play className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  isLoading={quickExport.isPending}
                  leftIcon={<Download className="h-3.5 w-3.5" />}
                  className="h-9 flex-1"
                >
                  {t('orderVideos.btnCutAndDownload')}
                </Button>
              </div>
            </div>
          </form>

          {/* 4. Quick Inline Manual Mark Form (Temporarily Disabled per UX workflow) */}
          <form
            onSubmit={handleQuickMark}
            className="space-y-3 rounded-xl border border-dashed border-border bg-muted/20 p-3.5 opacity-60"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <p className="text-xs font-bold text-foreground">
                  {t('orderVideos.popupQuickMarkTitle')}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {t('orderVideos.manualMarkingDisabledHint')}
                </p>
              </div>
              <span className="rounded-full border border-border bg-muted px-2.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                {t('orderVideos.disabledBadge')}
              </span>
            </div>
            <fieldset disabled className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
              <div className="sm:col-span-4">
                <Controller
                  control={markForm.control}
                  name="orderCode"
                  render={({ field }) => (
                    <FormField
                      label={t('orderVideos.fieldOrderCode')}
                      htmlFor="popup-order-code"
                      required
                    >
                      <Input
                        id="popup-order-code"
                        value={field.value}
                        disabled
                        onChange={(e) =>
                          field.onChange(e.target.value.toUpperCase())
                        }
                        placeholder="TT5794... / SPXVN..."
                        className="h-9 font-mono text-xs uppercase"
                        required
                      />
                    </FormField>
                  )}
                />
              </div>
              <div className="sm:col-span-3">
                <RHFTimeDurationInput
                  control={markForm.control}
                  name="timestampSec"
                  id="popup-time-clock"
                  label={t('orderVideos.fieldTimeClock')}
                  maxSeconds={video.durationSeconds || undefined}
                  disabled
                  required
                />
              </div>
              <div className="sm:col-span-3">
                <Controller
                  control={markForm.control}
                  name="platform"
                  render={({ field }) => (
                    <FormField
                      label={t('orderVideos.fieldPlatform')}
                      htmlFor="popup-platform"
                    >
                      <Select
                        id="popup-platform"
                        value={field.value}
                        disabled
                        onChange={(e) =>
                          field.onChange(e.target.value as OrderVideoPlatform)
                        }
                        options={[
                          { value: 'TIKTOK_SHOP', label: 'TikTok Shop' },
                          { value: 'SHOPEE', label: 'Shopee' },
                          { value: 'LOCAL', label: t('orderVideos.platformLocal') },
                        ]}
                        className="h-9 text-xs"
                      />
                    </FormField>
                  )}
                />
              </div>
              <div className="flex items-end sm:col-span-2">
                <Button
                  type="submit"
                  size="sm"
                  disabled
                  leftIcon={<Plus className="h-3.5 w-3.5" />}
                  className="h-9 w-full"
                >
                  {t('common.add')}
                </Button>
              </div>
            </fieldset>
          </form>

          {/* 5. Timeline of Detected / Marked Orders inside this Video */}
          <div className="space-y-2">
            <p className="text-xs font-bold text-foreground">
              {t('orderVideos.popupTimelineTitle', { count: occs.length })}
            </p>
            {occurrencesQuery.isLoading ? (
              <p className="py-4 text-center text-xs text-muted-foreground">
                {t('app.loading')}
              </p>
            ) : occs.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border py-6 text-center text-xs text-muted-foreground">
                {t('orderVideos.popupTimelineEmpty')}
              </p>
            ) : (
              <div className="divide-y divide-border rounded-xl border border-border bg-card">
                {occs.map((occ) => {
                  const isReturn = occ.classification === 'RETURN';
                  return (
                    <div
                      key={occ.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-foreground">
                          {occ.orderCode}
                        </span>
                        <span
                          className={
                            isReturn
                              ? 'status-badge status-inactive'
                              : 'status-badge status-active'
                          }
                        >
                          {isReturn
                            ? t('orderVideos.typeReturn')
                            : t('orderVideos.typePacking')}
                        </span>
                        <span className="rounded bg-muted px-2 py-0.5 font-mono text-[11px] font-semibold text-foreground">
                          {formatSecondsClock(occ.startSec)} →{' '}
                          {formatSecondsClock(occ.endSec)}
                        </span>
                        {occ.twoStepConfirmed &&
                        typeof occ.billPastedSec === 'number' ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="h-3 w-3" />
                            <span>
                              {t('orderVideos.twoStepConfirmedBadge', {
                                time: formatSecondsClock(occ.billPastedSec),
                              })}
                            </span>
                          </span>
                        ) : null}
                        <span className="text-[11px] text-muted-foreground">
                          ({Math.max(1, occ.endSec - occ.startSec)}s)
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          leftIcon={<Play className="h-3 w-3" />}
                          onClick={() =>
                            seekPlayerWithNotice(
                              occ.startSec,
                              occ.endSec,
                              occ.orderCode,
                            )
                          }
                          className="h-7 px-2.5 text-[11px]"
                        >
                          {t('orderVideos.btnPlaySegment')}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          isLoading={quickExport.isPending}
                          leftIcon={<Download className="h-3 w-3" />}
                          onClick={() => void handleQuickCutDownload(occ)}
                          className="h-7 px-2.5 text-[11px]"
                        >
                          {t('orderVideos.btnCutAndDownload')}
                        </Button>
                        <button
                          type="button"
                          title={t('orderVideos.btnDeleteOccurrence')}
                          onClick={() => deleteOccurrence.mutate(occ.id)}
                          className="table-action-btn h-7 w-7 text-rose-500 hover:bg-rose-500/10"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t('app.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
