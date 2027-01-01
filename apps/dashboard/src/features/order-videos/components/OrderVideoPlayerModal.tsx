import { Download, Film, Play, Scissors, SkipForward } from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  OrderVideoClipItem,
  OrderVideoClipSegment,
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
import { cn } from '../../../lib/utils';
import { useI18n } from '../../i18n/I18nContext';
import {
  useCreateOrderVideoClip,
  useQuickExportClipMp4,
} from '../hooks/useOrderVideos';

export interface PlayerSession {
  orderCode: string;
  defaultTitle: string;
  segments: OrderVideoClipSegment[];
  readOnly?: boolean;
}

interface OrderVideoPlayerModalProps {
  session: PlayerSession | null;
  onClose: () => void;
  onDownloadExportedClip?: (clip: OrderVideoClipItem) => Promise<void>;
}

function formatSec(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function OrderVideoPlayerModal({
  session,
  onClose,
  onDownloadExportedClip,
}: OrderVideoPlayerModalProps) {
  const { t } = useI18n();
  const createClip = useCreateOrderVideoClip();
  const quickExport = useQuickExportClipMp4();

  const [activeIndex, setActiveIndex] = useState(0);
  const [clipTitle, setClipTitle] = useState('');
  const [editableSegments, setEditableSegments] = useState<
    OrderVideoClipSegment[]
  >([]);

  useEffect(() => {
    if (session) {
      setActiveIndex(0);
      setClipTitle(session.defaultTitle);
      setEditableSegments(session.segments.map((s) => ({ ...s })));
    }
  }, [session]);

  const current = editableSegments[activeIndex] || null;

  const updateSegmentRange = (
    idx: number,
    field: 'startSec' | 'endSec',
    rawVal: string,
  ) => {
    const num = Math.max(0, Number(rawVal) || 0);
    setEditableSegments((prev) =>
      prev.map((seg, i) => {
        if (i !== idx) return seg;
        if (field === 'startSec') {
          return { ...seg, startSec: num, endSec: Math.max(num + 5, seg.endSec) };
        }
        return { ...seg, endSec: Math.max(seg.startSec + 1, num) };
      }),
    );
  };

  const handleSaveClip = async () => {
    if (!session || editableSegments.length === 0) return;
    await createClip.mutateAsync({
      title: clipTitle.trim() || session.defaultTitle,
      orderCode: session.orderCode,
      segments: editableSegments.map((s) => ({
        videoId: s.videoId,
        startSec: s.startSec,
        endSec: s.endSec,
        label: s.label,
        classification: s.classification,
      })),
    });
    onClose();
  };

  const handleCutAndDownloadNow = async () => {
    if (!session || editableSegments.length === 0) return;
    const exported = await quickExport.mutateAsync({
      title: clipTitle.trim() || session.defaultTitle,
      orderCode: session.orderCode,
      segments: editableSegments.map((s) => ({
        videoId: s.videoId,
        startSec: s.startSec,
        endSec: s.endSec,
        label: s.label,
        classification: s.classification,
      })),
    });
    if (exported.exportStatus === 'EXPORTED' && onDownloadExportedClip) {
      await onDownloadExportedClip(exported);
    }
  };

  const embedUrl = current
    ? `https://www.youtube.com/embed/${encodeURIComponent(current.youtubeVideoId)}?start=${Math.floor(current.startSec)}&end=${Math.floor(current.endSec)}&autoplay=1&rel=0`
    : '';

  return (
    <Dialog open={Boolean(session)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            <Scissors className="h-5 w-5 text-teal-600 dark:text-primary" />
            <span>
              {t('orderVideos.playerTitle', {
                orderCode: session?.orderCode || '',
              })}
            </span>
            {editableSegments.length > 1 ? (
              <span className="status-badge status-maintenance">
                {t('orderVideos.stitchBadge', {
                  count: editableSegments.length,
                })}
              </span>
            ) : null}
          </DialogTitle>
          <DialogDescription>{t('orderVideos.playerDesc')}</DialogDescription>
        </DialogHeader>

        {current ? (
          <div className="space-y-4">
            {/* YouTube Embed Player */}
            <div className="overflow-hidden rounded-xl border border-border bg-black">
              <div className="aspect-video w-full">
                <iframe
                  key={`${current.youtubeVideoId}-${current.startSec}-${current.endSec}-${activeIndex}`}
                  src={embedUrl}
                  title={current.label}
                  className="h-full w-full"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 bg-zinc-950 px-4 py-2.5 text-xs text-zinc-200">
                <div className="flex items-center gap-2 truncate">
                  <Film className="h-4 w-4 shrink-0 text-primary" />
                  <span className="font-semibold">{current.label}</span>
                  <span className="font-mono text-zinc-400">
                    ({formatSec(current.startSec)} → {formatSec(current.endSec)})
                  </span>
                </div>
                {editableSegments.length > 1 ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    leftIcon={<SkipForward className="h-3.5 w-3.5" />}
                    onClick={() =>
                      setActiveIndex(
                        (prev) => (prev + 1) % editableSegments.length,
                      )
                    }
                  >
                    {t('orderVideos.btnNextSegment')}
                  </Button>
                ) : null}
              </div>
            </div>

            {/* Segments Timeline & Trim Controls */}
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-foreground">
                {t('orderVideos.segmentsListTitle')}
              </p>
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                {editableSegments.map((seg, idx) => {
                  const isActive = idx === activeIndex;
                  const isReturn = seg.classification === 'RETURN';
                  return (
                    <div
                      key={`${seg.videoId}-${idx}`}
                      className={cn(
                        'rounded-xl border p-3 transition-colors',
                        isActive
                          ? 'border-primary bg-primary/10'
                          : 'border-border bg-muted/30',
                      )}
                    >
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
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
                          <span className="text-xs font-semibold text-foreground">
                            {seg.label}
                          </span>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant={isActive ? 'default' : 'outline'}
                          leftIcon={<Play className="h-3 w-3" />}
                          onClick={() => setActiveIndex(idx)}
                          className="h-7 px-2.5 text-[11px]"
                        >
                          {t('orderVideos.btnPlaySegment')}
                        </Button>
                      </div>

                      <p className="mb-2 truncate text-[11px] text-muted-foreground">
                        {seg.videoTitle}
                      </p>

                      {!session?.readOnly ? (
                        <div className="grid grid-cols-2 gap-2">
                          <FormField
                            label={t('orderVideos.fieldStartSec')}
                            htmlFor={`seg-start-${idx}`}
                          >
                            <Input
                              id={`seg-start-${idx}`}
                              type="number"
                              min={0}
                              value={seg.startSec}
                              onChange={(e) =>
                                updateSegmentRange(idx, 'startSec', e.target.value)
                              }
                              className="h-8 font-mono text-xs"
                            />
                          </FormField>
                          <FormField
                            label={t('orderVideos.fieldEndSec')}
                            htmlFor={`seg-end-${idx}`}
                          >
                            <Input
                              id={`seg-end-${idx}`}
                              type="number"
                              min={1}
                              value={seg.endSec}
                              onChange={(e) =>
                                updateSegmentRange(idx, 'endSec', e.target.value)
                              }
                              className="h-8 font-mono text-xs"
                            />
                          </FormField>
                        </div>
                      ) : (
                        <p className="font-mono text-xs text-muted-foreground">
                          {formatSec(seg.startSec)} → {formatSec(seg.endSec)}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {!session?.readOnly ? (
              <FormField
                label={t('orderVideos.fieldClipTitle')}
                htmlFor="save-clip-title"
              >
                <Input
                  id="save-clip-title"
                  value={clipTitle}
                  onChange={(e) => setClipTitle(e.target.value)}
                  placeholder={t('orderVideos.fieldClipTitlePlaceholder')}
                />
              </FormField>
            ) : null}
          </div>
        ) : null}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t('app.close')}
          </Button>
          {!session?.readOnly ? (
            <>
              <Button
                type="button"
                variant="outline"
                isLoading={createClip.isPending}
                leftIcon={<Scissors className="h-4 w-4" />}
                onClick={() => void handleSaveClip()}
              >
                {editableSegments.length > 1
                  ? t('orderVideos.btnSaveStitchedClip')
                  : t('orderVideos.btnSaveSingleClip')}
              </Button>
              <Button
                type="button"
                isLoading={quickExport.isPending}
                leftIcon={<Download className="h-4 w-4" />}
                onClick={() => void handleCutAndDownloadNow()}
              >
                {t('orderVideos.btnCutAndDownload')}
              </Button>
            </>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

