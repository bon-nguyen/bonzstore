import { ScanBarcode } from 'lucide-react';
import { useEffect } from 'react';
import { Controller, useForm } from 'react-hook-form';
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
import { RHFTimeDurationInput } from '../../../components/ui/rhf-fields';
import { Select } from '../../../components/ui/select';
import { useI18n } from '../../i18n/I18nContext';
import { useRecordBarcodeScan } from '../hooks/useOrderVideos';

interface BarcodeScanFormValues {
  orderCode: string;
  platform: OrderVideoPlatform;
  videoId: string;
  timestampSec: number;
  note: string;
}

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

  const form = useForm<BarcodeScanFormValues>({
    defaultValues: {
      orderCode: '',
      platform: 'TIKTOK_SHOP',
      videoId: defaultVideoId || videos[0]?.id || '',
      timestampSec: 60,
      note: '',
    },
  });

  const selectedVideoId = form.watch('videoId');
  const selectedVideo = videos.find((v) => v.id === selectedVideoId);

  useEffect(() => {
    if (open && defaultOrderCode) {
      form.setValue('orderCode', defaultOrderCode.trim().toUpperCase());
    }
  }, [open, defaultOrderCode, form]);

  useEffect(() => {
    if (defaultVideoId) {
      form.setValue('videoId', defaultVideoId);
    } else if (!selectedVideoId && videos.length > 0) {
      form.setValue('videoId', videos[0].id);
    }
  }, [defaultVideoId, videos, selectedVideoId, form]);

  const handleSubmit = form.handleSubmit(async (values) => {
    if (!values.orderCode.trim() || !values.videoId) return;
    await recordScan.mutateAsync({
      orderCode: values.orderCode.trim().toUpperCase(),
      platform: values.platform,
      videoId: values.videoId,
      timestampSec: values.timestampSec,
      note: values.note.trim(),
    });
    form.setValue('orderCode', '');
    form.setValue('note', '');
    onOpenChange(false);
  });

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
          <Controller
            control={form.control}
            name="orderCode"
            render={({ field }) => (
              <FormField
                label={t('orderVideos.fieldOrderCode')}
                htmlFor="barcode-order-code"
                description={t('orderVideos.fieldOrderCodeHint')}
                required
              >
                <Input
                  id="barcode-order-code"
                  autoFocus
                  value={field.value}
                  onChange={(e) =>
                    field.onChange(e.target.value.toUpperCase())
                  }
                  placeholder="TT579482019384 / SPXVN0492..."
                  className="font-mono uppercase"
                  required
                />
              </FormField>
            )}
          />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Controller
              control={form.control}
              name="platform"
              render={({ field }) => (
                <FormField
                  label={t('orderVideos.fieldPlatform')}
                  htmlFor="barcode-platform"
                  required
                >
                  <Select
                    id="barcode-platform"
                    value={field.value}
                    onChange={(e) =>
                      field.onChange(e.target.value as OrderVideoPlatform)
                    }
                    options={[
                      { value: 'TIKTOK_SHOP', label: 'TikTok Shop' },
                      { value: 'SHOPEE', label: 'Shopee' },
                      { value: 'LOCAL', label: t('orderVideos.platformLocal') },
                    ]}
                  />
                </FormField>
              )}
            />

            <RHFTimeDurationInput
              control={form.control}
              name="timestampSec"
              id="barcode-timestamp"
              label={t('orderVideos.fieldTimeClock')}
              maxSeconds={selectedVideo?.durationSeconds || undefined}
              required
            />
          </div>

          <Controller
            control={form.control}
            name="videoId"
            render={({ field }) => (
              <FormField
                label={t('orderVideos.fieldSelectVideo')}
                htmlFor="barcode-video"
                required
              >
                <Select
                  id="barcode-video"
                  value={field.value}
                  onChange={(e) => field.onChange(e.target.value)}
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
            )}
          />

          <Controller
            control={form.control}
            name="note"
            render={({ field }) => (
              <FormField
                label={t('orderVideos.fieldNote')}
                htmlFor="barcode-note"
              >
                <Input
                  id="barcode-note"
                  value={field.value}
                  onChange={(e) => field.onChange(e.target.value)}
                  placeholder={t('orderVideos.fieldNotePlaceholder')}
                />
              </FormField>
            )}
          />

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
              isLoading={recordScan.isPending}
              disabled={videos.length === 0}
            >
              {t('orderVideos.btnSaveTimestamp')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
