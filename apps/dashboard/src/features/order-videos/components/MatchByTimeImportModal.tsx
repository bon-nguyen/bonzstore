import { Clock, FileSpreadsheet, Upload } from 'lucide-react';
import { ChangeEvent, FormEvent, useEffect, useState } from 'react';
import { toast } from 'sonner';
import type { OrderVideoPlatform } from '../../../api/types/order-videos.types';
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
import { cn } from '../../../lib/utils';
import { useI18n } from '../../i18n/I18nContext';
import {
  useBulkMatchOrdersByTime,
  useMatchOrderByTime,
} from '../hooks/useOrderVideos';

interface MatchByTimeImportModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultOrderCode?: string;
}

/**
 * Chuẩn hóa chuỗi ngày giờ linh hoạt (DD/MM/YYYY HH:mm:ss, YYYY-MM-DD HH:mm:ss, ISO) sang ISO string
 */
function parseFlexibleDateTime(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;

  // DD/MM/YYYY HH:mm(:ss)? hoặc DD-MM-YYYY HH:mm(:ss)?
  const vnMatch = s.match(
    /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/,
  );
  if (vnMatch) {
    const [, dd, mm, yyyy, hh, min, sec] = vnMatch;
    const d = new Date(
      Number(yyyy),
      Number(mm) - 1,
      Number(dd),
      Number(hh),
      Number(min),
      Number(sec || 0),
    );
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }

  const parsed = new Date(s);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export function MatchByTimeImportModal({
  open,
  onOpenChange,
  defaultOrderCode,
}: MatchByTimeImportModalProps) {
  const { t } = useI18n();
  const matchSingle = useMatchOrderByTime();
  const bulkMatch = useBulkMatchOrdersByTime();

  const [mode, setMode] = useState<'single' | 'bulk'>('single');
  const [orderCode, setOrderCode] = useState('');
  const [packedAtLocal, setPackedAtLocal] = useState('');
  const [platform, setPlatform] = useState<OrderVideoPlatform>('TIKTOK_SHOP');
  const [note, setNote] = useState('');
  const [bulkText, setBulkText] = useState('');

  useEffect(() => {
    if (open) {
      if (defaultOrderCode) {
        setOrderCode(defaultOrderCode.trim().toUpperCase());
        setMode('single');
      }
      if (!packedAtLocal) {
        const now = new Date();
        const pad = (n: number) => String(n).padStart(2, '0');
        setPackedAtLocal(
          `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`,
        );
      }
    }
  }, [open, defaultOrderCode, packedAtLocal]);

  const handleSingleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!orderCode.trim() || !packedAtLocal) return;
    const iso = new Date(packedAtLocal).toISOString();
    await matchSingle.mutateAsync({
      orderCode: orderCode.trim().toUpperCase(),
      packedAt: iso,
      platform,
      note: note.trim(),
    });
    setOrderCode('');
    setNote('');
    onOpenChange(false);
  };

  const handleCsvFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const content = await file.text();
    setBulkText(content);
  };

  const handleBulkSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const lines = bulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const items: Array<{
      orderCode: string;
      packedAt: string;
      platform?: OrderVideoPlatform;
      note?: string;
    }> = [];

    for (const line of lines) {
      // Hỗ trợ dấu phẩy, chấm phẩy hoặc tab
      const cols = line.split(/[,;\t]/).map((c) => c.trim().replace(/^"|"$/g, ''));
      if (cols.length < 2) continue;
      // Bỏ qua dòng tiêu đề CSV
      if (/order|mã/i.test(cols[0]) && /time|date|ngày|giờ/i.test(cols[1])) {
        continue;
      }
      const iso = parseFlexibleDateTime(cols[1]);
      if (!iso) continue;
      const platRaw = (cols[2] || '').toUpperCase();
      const plat: OrderVideoPlatform | undefined =
        platRaw.includes('SHOPEE') || cols[0].toUpperCase().startsWith('SPX')
          ? 'SHOPEE'
          : platRaw.includes('TIKTOK') || cols[0].toUpperCase().startsWith('TT')
            ? 'TIKTOK_SHOP'
            : undefined;
      items.push({
        orderCode: cols[0].toUpperCase(),
        packedAt: iso,
        platform: plat,
        note: cols[3] || undefined,
      });
    }

    if (items.length === 0) {
      toast.error(t('orderVideos.bulkParseError'));
      return;
    }

    await bulkMatch.mutateAsync({ items });
    setBulkText('');
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Clock className="h-5 w-5 text-teal-600 dark:text-primary" />
            <span>{t('orderVideos.matchTimeModalTitle')}</span>
          </DialogTitle>
          <DialogDescription>
            {t('orderVideos.matchTimeModalDesc')}
          </DialogDescription>
        </DialogHeader>

        <div className="flex gap-2 rounded-lg border border-border bg-muted/40 p-1">
          <button
            type="button"
            onClick={() => setMode('single')}
            className={cn(
              'flex-1 rounded-md px-3 py-1.5 text-xs font-semibold transition',
              mode === 'single'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {t('orderVideos.matchTabSingle')}
          </button>
          <button
            type="button"
            onClick={() => setMode('bulk')}
            className={cn(
              'flex-1 rounded-md px-3 py-1.5 text-xs font-semibold transition',
              mode === 'bulk'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {t('orderVideos.matchTabBulk')}
          </button>
        </div>

        {mode === 'single' ? (
          <form onSubmit={handleSingleSubmit} className="space-y-4">
            <FormField
              label={t('orderVideos.fieldOrderCode')}
              htmlFor="match-single-code"
              required
            >
              <Input
                id="match-single-code"
                value={orderCode}
                onChange={(e) => setOrderCode(e.target.value.toUpperCase())}
                placeholder="SPXVN... / TT5794..."
                className="font-mono uppercase"
                required
              />
            </FormField>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField
                label={t('orderVideos.fieldPackedAt')}
                htmlFor="match-single-time"
                required
              >
                <Input
                  id="match-single-time"
                  type="datetime-local"
                  step="1"
                  value={packedAtLocal}
                  onChange={(e) => setPackedAtLocal(e.target.value)}
                  required
                />
              </FormField>

              <FormField
                label={t('orderVideos.fieldPlatform')}
                htmlFor="match-single-platform"
              >
                <Select
                  id="match-single-platform"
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
            </div>

            <FormField label={t('orderVideos.fieldNote')} htmlFor="match-note">
              <Input
                id="match-note"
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
              <Button type="submit" isLoading={matchSingle.isPending}>
                {t('orderVideos.btnMatchSingle')}
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <form onSubmit={handleBulkSubmit} className="space-y-4">
            <div className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-border bg-muted/25 p-3">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <FileSpreadsheet className="h-4 w-4 shrink-0 text-teal-600 dark:text-primary" />
                <span>{t('orderVideos.bulkFormatHint')}</span>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs font-semibold text-foreground hover:bg-muted">
                <Upload className="h-3.5 w-3.5" />
                <span>CSV</span>
                <input
                  type="file"
                  accept=".csv,.txt"
                  onChange={(e) => void handleCsvFileChange(e)}
                  className="hidden"
                />
              </label>
            </div>

            <FormField
              label={t('orderVideos.bulkInputLabel')}
              htmlFor="bulk-match-textarea"
              required
            >
              <textarea
                id="bulk-match-textarea"
                rows={6}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={
                  'TT579482019384, 21/12/2026 09:05:10, TIKTOK_SHOP\nSPXVN0492817263, 21/12/2026 09:06:10, SHOPEE'
                }
                className="input-field w-full font-mono text-xs"
                required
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
              <Button type="submit" isLoading={bulkMatch.isPending}>
                {t('orderVideos.btnMatchBulk')}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

