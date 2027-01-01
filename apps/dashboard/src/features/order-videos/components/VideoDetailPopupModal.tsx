import {
  Copy,
  Download,
  ExternalLink,
  Play,
  Plus,
  Trash2,
  Youtube,
} from 'lucide-react';
import { FormEvent, useEffect, useState } from 'react';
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
  const occurrencesQuery = useVideoOccurrences(video?.id);
  const recordScan = useRecordBarcodeScan();
  const deleteOccurrence = useDeleteOccurrence();
  const quickExport = useQuickExportClipMp4();

  const [playRange, setPlayRange] = useState<{
    startSec: number;
    endSec?: number;
  }>({ startSec: 0 });
  const [orderCode, setOrderCode] = useState('');
  const [platform, setPlatform] = useState<OrderVideoPlatform>('TIKTOK_SHOP');
  const [timeInput, setTimeInput] = useState('01:00');
  const [note, setNote] = useState('');

  useEffect(() => {
    if (video) {
      setPlayRange({ startSec: 0 });
      setOrderCode('');
      setNote('');
    }
  }, [video]);

  if (!video) return null;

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
          {/* Embedded Player + Direct YouTube Link Bar */}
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

          {video.visibility === 'PRIVATE' ? (
            <p className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300">
              {t('orderVideos.privateEmbedHint')}
            </p>
          ) : null}

          {/* Quick Inline Mark Order Form (Auto-cuts previous order end = next order start) */}
          <form
            onSubmit={handleQuickMark}
            className="space-y-3 rounded-xl border border-border bg-muted/30 p-3.5"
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

          {/* Timeline of Marked Orders inside this Video */}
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

