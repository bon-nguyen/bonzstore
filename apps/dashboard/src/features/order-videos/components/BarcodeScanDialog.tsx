import { ScanBarcode } from 'lucide-react';
import { FormEvent, useEffect, useState } from 'react';
import type {
  OrderLiveVideoItem,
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
import { useI18n } from '../../i18n/I18nContext';
import { useRecordBarcodeScan } from '../hooks/useOrderVideos';
import {
  formatSecondsClock,
  parseFlexibleTimeToSeconds,
} from '../utils/timeFormat';

interface BarcodeScanDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  videos: OrderLiveVideoItem[];
  defaultVideoId?: string;
  defaultOrderCode?: string;
}

export function BarcodeScanDialog({
  open,
  onOpenChange,
  videos,
  defaultVideoId,
  defaultOrderCode,
}: BarcodeScanDialogProps) {
  const { t } = useI18n();
  const recordScan = useRecordBarcodeScan();

  const [orderCode, setOrderCode] = useState('');
  const [platform, setPlatform] = useState<OrderVideoPlatform>('TIKTOK_SHOP');
  const [videoId, setVideoId] = useState(defaultVideoId || videos[0]?.id || '');
  const [timeClockInput, setTimeClockInput] = useState('01:00');
  const [note, setNote] = useState('');

  useEffect(() => {
    if (open && defaultOrderCode) {
      setOrderCode(defaultOrderCode.trim().toUpperCase());
    }
  }, [open, defaultOrderCode]);

  useEffect(() => {
    if (defaultVideoId) {
      setVideoId(defaultVideoId);
    } else if (!videoId && videos.length > 0) {
      setVideoId(videos[0].id);
    }
  }, [defaultVideoId, videos, videoId]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!orderCode.trim() || !videoId) return;
    const parsedSec = parseFlexibleTimeToSeconds(timeClockInput);
    await recordScan.mutateAsync({
      orderCode: orderCode.trim().toUpperCase(),
      platform,
      videoId,
      timestampSec: parsedSec,
      note: note.trim(),
    });
    setOrderCode('');
    setNote('');
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ScanBarcode className="h-5 w-5 text-teal-600 dark:text-primary" />
            <span>{t('orderVideos.barcodeModalTitle')}</span>
          </DialogTitle>
          <DialogDescription>
            {t('orderVideos.barcodeModalDesc')}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <FormField
            label={t('orderVideos.fieldOrderCode')}
            htmlFor="barcode-order-code"
            description={t('orderVideos.fieldOrderCodeHint')}
            required
          >
            <Input
              id="barcode-order-code"
              autoFocus
              value={orderCode}
              onChange={(e) => setOrderCode(e.target.value.toUpperCase())}
              placeholder="TT579482019384 / SPXVN0492..."
              className="font-mono uppercase"
              required
            />
          </FormField>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField
              label={t('orderVideos.fieldPlatform')}
              htmlFor="barcode-platform"
              required
            >
              <Select
                id="barcode-platform"
                value={platform}
                onChange={(e) =>
                  setPlatform(e.target.value as OrderVideoPlatform)
                }
                options={[
                  { value: 'TIKTOK_SHOP', label: 'TikTok Shop' },
                  { value: 'SHOPEE', label: 'Shopee' },
                  { value: 'LOCAL', label: t('orderVideos.platformLocal') },
                ]}
              />
            </FormField>

            <FormField
              label={t('orderVideos.fieldTimeClock')}
              htmlFor="barcode-timestamp"
              description={`= ${formatSecondsClock(parseFlexibleTimeToSeconds(timeClockInput))} (${parseFlexibleTimeToSeconds(timeClockInput)}s)`}
              required
            >
              <Input
                id="barcode-timestamp"
                type="text"
                value={timeClockInput}
                onChange={(e) => setTimeClockInput(e.target.value)}
                placeholder="01:00 / 1:38:31 / 60"
                className="font-mono"
                required
              />
            </FormField>
          </div>

          <FormField
            label={t('orderVideos.fieldSelectVideo')}
            htmlFor="barcode-video"
            required
          >
            <Select
              id="barcode-video"
              value={videoId}
              onChange={(e) => setVideoId(e.target.value)}
              options={
                videos.length > 0
                  ? videos.map((v) => ({
                      value: v.id,
                      label: v.title,
                    }))
                  : [{ value: '', label: t('orderVideos.noVideoAvailable') }]
              }
            />
          </FormField>

          <FormField label={t('orderVideos.fieldNote')} htmlFor="barcode-note">
            <Input
              id="barcode-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t('orderVideos.fieldNotePlaceholder')}
            />
          </FormField>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              {t('app.cancel')}
            </Button>
            <Button
              type="submit"
              disabled={videos.length === 0 || !videoId}
              isLoading={recordScan.isPending}
            >
              {t('orderVideos.btnSaveTimestamp')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

