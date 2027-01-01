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
  Trash2,
  Upload,
  XCircle,
  Youtube,
} from 'lucide-react';
import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import type {
  OrderLiveVideoItem,
  OrderVideoClipItem,
  OrderVideoPlatform,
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
import { Select } from '../../../components/ui/select';
import { formatDateTime } from '../../../lib/utils';
import { useI18n } from '../../i18n/I18nContext';
import {
  useDeleteOccurrence,
  useQuickExportClipMp4,
  useRecordBarcodeScan,
  useStartVideoAnalysis,
  useUploadYouTubeCookies,
  useVideoAnalysisStatus,
  useVideoAnalyzerCapabilities,
  useVideoOccurrences,
} from '../hooks/useOrderVideos';
import {
  formatSecondsClock,
  parseFlexibleTimeToSeconds,
} from '../utils/timeFormat';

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
  const uploadCookies = useUploadYouTubeCookies();
  const cookiesFileInputRef = useRef<HTMLInputElement | null>(null);
  const recordScan = useRecordBarcodeScan();
  const deleteOccurrence = useDeleteOccurrence();
  const quickExport = useQuickExportClipMp4();

  const [playRange, setPlayRange] = useState<{
    startSec: number;
    endSec?: number;
  }>({ startSec: 0 });

  // AI Video Scan controls
  const [scanStartInput, setScanStartInput] = useState('00:00');
  const [scanEndInput, setScanEndInput] = useState('05:00');
  const [scanFullVideo, setScanFullVideo] = useState(false);
  const [scanIntervalSec, setScanIntervalSec] = useState('5');

  // Custom Cut & Download controls
  const [cutStartInput, setCutStartInput] = useState('01:00');
  const [cutEndInput, setCutEndInput] = useState('02:00');
  const [cutOrderCode, setCutOrderCode] = useState('');

  // Quick Manual Mark controls
  const [orderCode, setOrderCode] = useState('');
  const [platform, setPlatform] = useState<OrderVideoPlatform>('TIKTOK_SHOP');
  const [timeInput, setTimeInput] = useState('01:00');
  const [note, setNote] = useState('');

  const lastCompletedJobRef = useRef<string>('');

  useEffect(() => {
    if (video) {
      setPlayRange({ startSec: 0 });
      setOrderCode('');
      setNote('');
      setCutOrderCode('');
      setScanStartInput('00:00');
      setScanEndInput(
        formatSecondsClock(Math.min(video.durationSeconds || 300, 300)),
      );
      setScanFullVideo(false);
    }
  }, [video]);

  // Tự động làm mới danh sách mốc thời gian khi job quét AI hoàn tất
  const job = analyzeStatusQuery.data;
  useEffect(() => {
    if (
      job?.stage === 'COMPLETED' &&
      job.jobId &&
      lastCompletedJobRef.current !== job.jobId
    ) {
      lastCompletedJobRef.current = job.jobId;
      void queryClient.invalidateQueries({ queryKey: ['order-videos'] });
      toast.success(
        t('orderVideos.toastAnalyzeDone', { count: job.detectedCount }),
      );
    }
  }, [job, queryClient, t]);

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

  const handleStartAnalyze = async (e: FormEvent) => {
    e.preventDefault();
    const startSec = parseFlexibleTimeToSeconds(scanStartInput);
    const endSec = parseFlexibleTimeToSeconds(scanEndInput);
    await startAnalysis.mutateAsync({
      videoId: video.id,
      payload: {
        startSec,
        endSec: scanFullVideo ? undefined : endSec,
        fullVideo: scanFullVideo,
        intervalSec: Number(scanIntervalSec) || 5,
      },
    });
  };

  const handleCustomCutDownload = async (e: FormEvent) => {
    e.preventDefault();
    const startSec = parseFlexibleTimeToSeconds(cutStartInput);
    const endSec = parseFlexibleTimeToSeconds(cutEndInput);
    if (endSec <= startSec) {
      toast.error(t('orderVideos.cutInvalidRange'));
      return;
    }
    const labelCode = cutOrderCode.trim().toUpperCase() || video.youtubeVideoId;
    const exported = await quickExport.mutateAsync({
      title: `${labelCode} (${formatSecondsClock(startSec)} - ${formatSecondsClock(endSec)})`,
      orderCode: labelCode,
      segments: [
        {
          videoId: video.id,
          startSec,
          endSec,
          label: `${labelCode} (${formatSecondsClock(startSec)} → ${formatSecondsClock(endSec)})`,
          classification: 'PACKING',
        },
      ],
    });
    if (exported.exportStatus === 'EXPORTED') {
      await onDownloadExportedClip(exported);
    }
  };

  const handleQuickMark = async (e: FormEvent) => {
    e.preventDefault();
    if (!orderCode.trim()) return;
    const sec = parseFlexibleTimeToSeconds(timeInput);
    await recordScan.mutateAsync({
      orderCode: orderCode.trim().toUpperCase(),
      platform,
      videoId: video.id,
      timestampSec: sec,
      note: note.trim(),
    });
    setOrderCode('');
    setNote('');
    setPlayRange({ startSec: sec });
  };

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

  const stageLabel =
    job?.stage === 'DOWNLOADING'
      ? t('orderVideos.analyzeStageDownloading')
      : job?.stage === 'EXTRACTING_FRAMES'
        ? t('orderVideos.analyzeStageExtracting')
        : job?.stage === 'ANALYZING_FRAMES'
          ? t('orderVideos.analyzeStageScanning', {
              done: job.framesProcessed,
              total: job.framesTotal,
            })
          : job?.stage === 'SAVING'
            ? t('orderVideos.analyzeStageSaving')
            : job?.stage === 'COMPLETED'
              ? t('orderVideos.analyzeStageCompleted', {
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
                <FormField
                  label={t('orderVideos.analyzeFrom')}
                  htmlFor="scan-from"
                >
                  <Input
                    id="scan-from"
                    value={scanStartInput}
                    disabled={scanFullVideo || isAnalyzing}
                    onChange={(e) => setScanStartInput(e.target.value)}
                    placeholder="00:00"
                    className="h-9 font-mono text-xs"
                  />
                </FormField>
              </div>
              <div className="sm:col-span-3">
                <FormField
                  label={t('orderVideos.analyzeTo')}
                  htmlFor="scan-to"
                >
                  <Input
                    id="scan-to"
                    value={scanEndInput}
                    disabled={scanFullVideo || isAnalyzing}
                    onChange={(e) => setScanEndInput(e.target.value)}
                    placeholder="05:00"
                    className="h-9 font-mono text-xs"
                  />
                </FormField>
              </div>
              <div className="sm:col-span-3">
                <FormField
                  label={t('orderVideos.analyzeInterval')}
                  htmlFor="scan-interval"
                >
                  <Select
                    id="scan-interval"
                    value={scanIntervalSec}
                    disabled={isAnalyzing}
                    onChange={(e) => setScanIntervalSec(e.target.value)}
                    options={[
                      { value: '3', label: '3s / frame' },
                      { value: '5', label: '5s / frame' },
                      { value: '10', label: '10s / frame' },
                      { value: '15', label: '15s / frame' },
                    ]}
                    className="h-9 text-xs"
                  />
                </FormField>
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

            <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] text-muted-foreground">
              <input
                type="checkbox"
                checked={scanFullVideo}
                disabled={isAnalyzing}
                onChange={(e) => setScanFullVideo(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-border accent-primary"
              />
              <span>
                {t('orderVideos.analyzeFullVideoLabel', {
                  duration: formatSecondsClock(video.durationSeconds),
                })}
              </span>
            </label>

            {/* Live Progress Bar */}
            {job && job.stage !== 'IDLE' ? (
              <div className="space-y-1.5 rounded-lg border border-border bg-card p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-foreground">
                    {job.stage === 'FAILED'
                      ? t('orderVideos.analyzeStageFailed')
                      : stageLabel}
                  </span>
                  <span className="font-mono text-muted-foreground">
                    {job.progressPercent}%
                  </span>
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
                    {job.error}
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
            <div className="space-y-0.5">
              <p className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                <Scissors className="h-4 w-4 text-teal-700 dark:text-primary" />
                <span>{t('orderVideos.customCutTitle')}</span>
              </p>
              <p className="text-[11px] text-muted-foreground">
                {t('orderVideos.customCutDesc')}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-12">
              <div className="sm:col-span-3">
                <FormField
                  label={t('orderVideos.analyzeFrom')}
                  htmlFor="cut-from"
                >
                  <Input
                    id="cut-from"
                    value={cutStartInput}
                    onChange={(e) => setCutStartInput(e.target.value)}
                    placeholder="01:00"
                    className="h-9 font-mono text-xs"
                    required
                  />
                </FormField>
              </div>
              <div className="sm:col-span-3">
                <FormField label={t('orderVideos.analyzeTo')} htmlFor="cut-to">
                  <Input
                    id="cut-to"
                    value={cutEndInput}
                    onChange={(e) => setCutEndInput(e.target.value)}
                    placeholder="02:00"
                    className="h-9 font-mono text-xs"
                    required
                  />
                </FormField>
              </div>
              <div className="sm:col-span-3">
                <FormField
                  label={t('orderVideos.fieldOrderCode')}
                  htmlFor="cut-code"
                >
                  <Input
                    id="cut-code"
                    value={cutOrderCode}
                    onChange={(e) =>
                      setCutOrderCode(e.target.value.toUpperCase())
                    }
                    placeholder="SPXVN... / TT..."
                    className="h-9 font-mono text-xs uppercase"
                  />
                </FormField>
              </div>
              <div className="flex items-end gap-1.5 sm:col-span-3">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setPlayRange({
                      startSec: parseFlexibleTimeToSeconds(cutStartInput),
                      endSec: parseFlexibleTimeToSeconds(cutEndInput),
                    })
                  }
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

          {/* 4. Quick Inline Manual Mark Form */}
          <form
            onSubmit={handleQuickMark}
            className="space-y-3 rounded-xl border border-border bg-muted/20 p-3.5"
          >
            <div className="space-y-0.5">
              <p className="text-xs font-bold text-foreground">
                {t('orderVideos.popupQuickMarkTitle')}
              </p>
              <p className="text-[11px] text-muted-foreground">
                {t('orderVideos.popupQuickMarkHint')}
              </p>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
              <div className="sm:col-span-4">
                <FormField
                  label={t('orderVideos.fieldOrderCode')}
                  htmlFor="popup-order-code"
                  required
                >
                  <Input
                    id="popup-order-code"
                    value={orderCode}
                    onChange={(e) => setOrderCode(e.target.value.toUpperCase())}
                    placeholder="TT5794... / SPXVN..."
                    className="h-9 font-mono text-xs uppercase"
                    required
                  />
                </FormField>
              </div>
              <div className="sm:col-span-3">
                <FormField
                  label={t('orderVideos.fieldTimeClock')}
                  htmlFor="popup-time-clock"
                  required
                >
                  <Input
                    id="popup-time-clock"
                    value={timeInput}
                    onChange={(e) => setTimeInput(e.target.value)}
                    placeholder="01:00"
                    className="h-9 font-mono text-xs"
                    required
                  />
                </FormField>
              </div>
              <div className="sm:col-span-3">
                <FormField
                  label={t('orderVideos.fieldPlatform')}
                  htmlFor="popup-platform"
                >
                  <Select
                    id="popup-platform"
                    value={platform}
                    onChange={(e) =>
                      setPlatform(e.target.value as OrderVideoPlatform)
                    }
                    options={[
                      { value: 'TIKTOK_SHOP', label: 'TikTok Shop' },
                      { value: 'SHOPEE', label: 'Shopee' },
                      { value: 'LOCAL', label: t('orderVideos.platformLocal') },
                    ]}
                    className="h-9 text-xs"
                  />
                </FormField>
              </div>
              <div className="flex items-end sm:col-span-2">
                <Button
                  type="submit"
                  size="sm"
                  isLoading={recordScan.isPending}
                  leftIcon={<Plus className="h-3.5 w-3.5" />}
                  className="h-9 w-full"
                >
                  {t('common.add')}
                </Button>
              </div>
            </div>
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
                            setPlayRange({
                              startSec: occ.startSec,
                              endSec: occ.endSec,
                            })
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
