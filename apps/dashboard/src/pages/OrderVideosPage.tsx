import {
  BarChart3,
  Clock,
  Download,
  Film,
  PackageCheck,
  Play,
  RotateCcw,
  ScanBarcode,
  ScanSearch,
  Scissors,
  Search,
  Trash2,
  Video,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { AUTH_TOKEN_KEY } from '../api/client';
import type {
  GroupedOrderVideoItem,
  OrderLiveVideoItem,
  OrderVideoClipItem,
  OrderVideoPlatform,
} from '../api/types/order-videos.types';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Pagination } from '../components/ui/pagination';
import { Select } from '../components/ui/select';
import { env } from '../config/env';
import { useI18n } from '../features/i18n/I18nContext';
import { BarcodeScanDialog } from '../features/order-videos/components/BarcodeScanDialog';
import { MatchByTimeImportModal } from '../features/order-videos/components/MatchByTimeImportModal';
import {
  OrderVideoPlayerModal,
  type PlayerSession,
} from '../features/order-videos/components/OrderVideoPlayerModal';
import { VideoDetailPopupModal } from '../features/order-videos/components/VideoDetailPopupModal';
import { VideoFrequencyAnalytics } from '../features/order-videos/components/VideoFrequencyAnalytics';
import { YouTubeConnectionCard } from '../features/order-videos/components/YouTubeConnectionCard';
import {
  useDeleteOccurrence,
  useDeleteOrderVideoClip,
  useExportClipMp4,
  useOrderLiveVideos,
  useOrderVideoAnalytics,
  useOrderVideoAudits,
  useOrderVideoClips,
  useQuickExportClipMp4,
  useRunOcrScan,
  useYouTubeStatus,
} from '../features/order-videos/hooks/useOrderVideos';
import { formatSecondsClock } from '../features/order-videos/utils/timeFormat';
import { PageHeader } from '../features/shared/PageHeader';
import { PageSectionContainer } from '../features/shared/PageSectionContainer';
import { StatCard } from '../features/shared/StatCard';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { cn, formatDateTime } from '../lib/utils';

type ActiveTab = 'orders' | 'videos' | 'clips' | 'analytics';

function formatSec(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function OrderVideosPage() {
  const { t } = useI18n();
  const [searchParams, setSearchParams] = useSearchParams();

  const [activeTab, setActiveTab] = useState<ActiveTab>('orders');
  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput, 400);
  const [videoSearchInput, setVideoSearchInput] = useState('');
  const debouncedVideoSearch = useDebouncedValue(videoSearchInput, 400);
  const [platformFilter, setPlatformFilter] = useState<
    'ALL' | OrderVideoPlatform
  >('ALL');
  const [classFilter, setClassFilter] = useState<
    'ALL' | 'PACKING_ONLY' | 'PACKING_AND_RETURN'
  >('ALL');

  const [ordersPage, setOrdersPage] = useState(1);
  const [ordersLimit, setOrdersLimit] = useState(10);
  const [videosPage, setVideosPage] = useState(1);
  const [videosLimit, setVideosLimit] = useState(20);

  const [barcodeOpen, setBarcodeOpen] = useState(false);
  const [barcodeVideoId, setBarcodeVideoId] = useState<string | undefined>(
    undefined,
  );
  const [barcodeOrderCode, setBarcodeOrderCode] = useState<string | undefined>(
    undefined,
  );
  const [matchTimeOpen, setMatchTimeOpen] = useState(false);
  const [matchTimeOrderCode, setMatchTimeOrderCode] = useState<
    string | undefined
  >(undefined);
  const [playerSession, setPlayerSession] = useState<PlayerSession | null>(
    null,
  );
  const [selectedVideoPopup, setSelectedVideoPopup] =
    useState<OrderLiveVideoItem | null>(null);

  const ytStatusQuery = useYouTubeStatus();
  const ordersQuery = useOrderVideoAudits({
    page: ordersPage,
    limit: ordersLimit,
    search: debouncedSearch || undefined,
    platform: platformFilter,
    classification: classFilter,
  });
  const videosQuery = useOrderLiveVideos({
    page: videosPage,
    limit: videosLimit,
    search: debouncedVideoSearch || undefined,
  });
  const allVideosQuery = useOrderLiveVideos({ page: 1, limit: 100 });
  const clipsQuery = useOrderVideoClips();
  const analyticsQuery = useOrderVideoAnalytics(14);

  const runOcrScan = useRunOcrScan();
  const deleteOccurrence = useDeleteOccurrence();
  const quickExportClip = useQuickExportClipMp4();
  const exportClipMp4 = useExportClipMp4();
  const deleteClip = useDeleteOrderVideoClip();

  // Notify OAuth callback query param
  useEffect(() => {
    const ytParam = searchParams.get('youtube');
    if (ytParam === 'connected') {
      toast.success(t('orderVideos.toastOAuthConnected'));
      searchParams.delete('youtube');
      searchParams.delete('reason');
      setSearchParams(searchParams, { replace: true });
    } else if (ytParam === 'error') {
      toast.error(t('orderVideos.toastOAuthFailed'));
      searchParams.delete('youtube');
      searchParams.delete('reason');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams, t]);

  useEffect(() => {
    setOrdersPage(1);
  }, [debouncedSearch, platformFilter, classFilter]);

  useEffect(() => {
    setVideosPage(1);
  }, [debouncedVideoSearch]);

  const handleQuickCutDownloadOrder = async (order: GroupedOrderVideoItem) => {
    const exported = await quickExportClip.mutateAsync({
      title:
        order.occurrences.length > 1
          ? `${t('orderVideos.defaultStitchTitle')} — ${order.orderCode}`
          : `${t('orderVideos.defaultSingleTitle')} — ${order.orderCode}`,
      orderCode: order.orderCode,
      segments: order.occurrences.map((occ) => ({
        videoId: occ.videoId,
        startSec: occ.startSec,
        endSec: occ.endSec,
        label:
          occ.classification === 'RETURN'
            ? `${occ.sequenceLabel} — ${t('orderVideos.typeReturn')}`
            : `${occ.sequenceLabel} — ${t('orderVideos.typePacking')}`,
        classification: occ.classification,
      })),
    });
    if (exported.exportStatus === 'EXPORTED') {
      await handleDownloadExportedClip(exported);
    }
  };

  const openOrderPlayer = (order: GroupedOrderVideoItem) => {
    setPlayerSession({
      orderCode: order.orderCode,
      defaultTitle:
        order.occurrences.length > 1
          ? `${t('orderVideos.defaultStitchTitle')} — ${order.orderCode}`
          : `${t('orderVideos.defaultSingleTitle')} — ${order.orderCode}`,
      segments: order.occurrences.map((occ) => ({
        videoId: occ.videoId,
        youtubeVideoId: occ.youtubeVideoId,
        videoTitle: occ.videoTitle,
        startSec: occ.startSec,
        endSec: occ.endSec,
        label:
          occ.classification === 'RETURN'
            ? `${occ.sequenceLabel} — ${t('orderVideos.typeReturn')}`
            : `${occ.sequenceLabel} — ${t('orderVideos.typePacking')}`,
        classification: occ.classification,
      })),
    });
  };

  const openSavedClipPlayer = (clip: OrderVideoClipItem) => {
    setPlayerSession({
      orderCode: clip.orderCode,
      defaultTitle: clip.title,
      segments: clip.segments,
      readOnly: true,
    });
  };

  const handleDownloadExportedClip = async (clip: OrderVideoClipItem) => {
    const token = localStorage.getItem(AUTH_TOKEN_KEY);
    const res = await fetch(
      `${env.API_URL}/order-videos/clips/${clip.id}/download`,
      {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      },
    );
    if (!res.ok) {
      toast.error(t('orderVideos.toastDownloadError'));
      return;
    }
    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const fileName = clip.exportFileName || `${clip.orderCode}.mp4`;
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    window.URL.revokeObjectURL(url);
    toast.success(
      t('orderVideos.toastDownloadStarted', { file: fileName }),
    );
  };

  const summary = analyticsQuery.data?.summary;

  const tabs: Array<{
    key: ActiveTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }> = [
    {
      key: 'orders',
      label: t('orderVideos.tabOrders'),
      icon: Search,
      count: summary?.totalUniqueOrders,
    },
    {
      key: 'videos',
      label: t('orderVideos.tabVideos'),
      icon: Video,
      count: summary?.totalVideos,
    },
    {
      key: 'clips',
      label: t('orderVideos.tabClips'),
      icon: Scissors,
      count: summary?.totalClips,
    },
    {
      key: 'analytics',
      label: t('orderVideos.tabAnalytics'),
      icon: BarChart3,
    },
  ];

  return (
    <div className="page-container">
      <PageHeader
        subtitle={t('orderVideos.subtitle')}
        title={t('orderVideos.title')}
        badge={t('orderVideos.adminManagerOnlyBadge')}
        description={t('orderVideos.description')}
      />

      {/* YouTube OAuth / Sandbox Connection Bar */}
      <YouTubeConnectionCard
        status={ytStatusQuery.data}
        onOpenBarcodeScan={() => {
          setBarcodeVideoId(undefined);
          setBarcodeOrderCode(undefined);
          setBarcodeOpen(true);
        }}
        onOpenMatchByTime={() => {
          setMatchTimeOrderCode(undefined);
          setMatchTimeOpen(true);
        }}
      />

      {/* 4 KPI StatCards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={t('orderVideos.statTotalVideos')}
          value={summary?.totalVideos ?? 0}
          icon={Video}
        />
        <StatCard
          label={t('orderVideos.statTotalOrders')}
          value={summary?.totalUniqueOrders ?? 0}
          icon={ScanBarcode}
          highlight
        />
        <StatCard
          label={t('orderVideos.statPackingOnly')}
          value={summary?.packingOnlyOrders ?? 0}
          icon={PackageCheck}
        />
        <StatCard
          label={t('orderVideos.statPackingAndReturn')}
          value={
            <span>
              {summary?.packingAndReturnOrders ?? 0}{' '}
              <span className="text-xs font-medium text-rose-500">
                ({summary?.returnRatePercent ?? 0}%)
              </span>
            </span>
          }
          icon={RotateCcw}
        />
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-2 shadow-sm">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={cn(
                'inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all',
                active
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
              {typeof tab.count === 'number' ? (
                <span
                  className={cn(
                    'rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold',
                    active
                      ? 'bg-black/15 text-primary-foreground'
                      : 'bg-muted text-foreground',
                  )}
                >
                  {tab.count}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* TAB 1: ORDERS AUDIT (Search by Order Code -> 1x PACKING vs 2x A/B PACKING+RETURN) */}
      {activeTab === 'orders' ? (
        <PageSectionContainer
          title={t('orderVideos.ordersSectionTitle')}
          subBadge={t('orderVideos.autoRuleBadge')}
          description={t('orderVideos.ordersSectionDesc')}
          icon={Search}
          noBodyPadding
          toolbar={
            <>
              <div className="flex-1">
                <Input
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder={t('orderVideos.searchOrdersPlaceholder')}
                  leftIcon={<Search className="h-4 w-4" />}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  value={platformFilter}
                  onChange={(e) =>
                    setPlatformFilter(
                      e.target.value as 'ALL' | OrderVideoPlatform,
                    )
                  }
                  options={[
                    { value: 'ALL', label: t('orderVideos.filterAllPlatforms') },
                    { value: 'TIKTOK_SHOP', label: 'TikTok Shop' },
                    { value: 'SHOPEE', label: 'Shopee' },
                    { value: 'LOCAL', label: t('orderVideos.platformLocal') },
                  ]}
                  className="w-40"
                />
                <Select
                  value={classFilter}
                  onChange={(e) =>
                    setClassFilter(
                      e.target.value as
                        | 'ALL'
                        | 'PACKING_ONLY'
                        | 'PACKING_AND_RETURN',
                    )
                  }
                  options={[
                    { value: 'ALL', label: t('orderVideos.filterAllTypes') },
                    {
                      value: 'PACKING_ONLY',
                      label: t('orderVideos.filterPackingOnly'),
                    },
                    {
                      value: 'PACKING_AND_RETURN',
                      label: t('orderVideos.filterPackingAndReturn'),
                    },
                  ]}
                  className="w-52"
                />
              </div>
            </>
          }
          footer={
            ordersQuery.data?.meta ? (
              <Pagination
                embedded
                page={ordersQuery.data.meta.page}
                totalPages={ordersQuery.data.meta.totalPages}
                total={ordersQuery.data.meta.total}
                limit={ordersQuery.data.meta.limit}
                onPageChange={setOrdersPage}
                onLimitChange={(next) => {
                  setOrdersLimit(next);
                  setOrdersPage(1);
                }}
              />
            ) : null
          }
        >
          {ordersQuery.isLoading ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              {t('app.loading')}
            </div>
          ) : !ordersQuery.data?.data?.length ? (
            <div className="space-y-4 p-8 text-center">
              <p className="text-sm text-muted-foreground">
                {debouncedSearch
                  ? t('orderVideos.emptySearchOrder', {
                      code: debouncedSearch,
                    })
                  : t('orderVideos.emptyOrders')}
              </p>

              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  leftIcon={<Clock className="h-3.5 w-3.5" />}
                  onClick={() => {
                    setMatchTimeOrderCode(debouncedSearch || undefined);
                    setMatchTimeOpen(true);
                  }}
                >
                  {t('orderVideos.btnMatchByTime')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled
                  title={t('orderVideos.manualMarkingDisabledHint')}
                  leftIcon={<ScanBarcode className="h-3.5 w-3.5" />}
                  onClick={() => {
                    setBarcodeVideoId(undefined);
                    setBarcodeOrderCode(debouncedSearch || undefined);
                    setBarcodeOpen(true);
                  }}
                >
                  {t('orderVideos.btnBarcodeScan')}
                </Button>
              </div>

              {ordersQuery.data?.matchedVideos &&
              ordersQuery.data.matchedVideos.length > 0 ? (
                <div className="mx-auto max-w-2xl space-y-2 border-t border-border pt-4 text-left">
                  <p className="text-xs font-semibold text-foreground">
                    {t('orderVideos.matchedVideosByTitle', {
                      count: ordersQuery.data.matchedVideos.length,
                    })}
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {ordersQuery.data.matchedVideos.map((vid) => (
                      <button
                        key={vid.id}
                        type="button"
                        onClick={() => setSelectedVideoPopup(vid)}
                        className="flex items-center gap-2.5 rounded-lg border border-border bg-card p-2 text-left transition hover:border-primary/60 hover:bg-muted/40"
                      >
                        <img
                          src={vid.thumbnailUrl}
                          alt={vid.title}
                          className="h-10 w-16 shrink-0 rounded object-cover"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-foreground">
                            {vid.title}
                          </p>
                          <p className="font-mono text-[10px] text-muted-foreground">
                            {formatSecondsClock(vid.durationSeconds)} ·{' '}
                            {formatDateTime(vid.publishedAt)}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="divide-y divide-border">
              {ordersQuery.data.data.map((order) => {
                const isReturnCase =
                  order.detectedStatus === 'PACKING_AND_RETURN';
                return (
                  <div
                    key={order.orderCode}
                    className="space-y-3 p-5 transition-colors hover:bg-muted/20"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-foreground">
                          {order.orderCode}
                        </span>
                        <span className="rounded-md border border-border bg-muted px-2 py-0.5 text-[11px] font-semibold text-foreground">
                          {order.platform === 'TIKTOK_SHOP'
                            ? 'TikTok Shop'
                            : order.platform === 'SHOPEE'
                              ? 'Shopee'
                              : t('orderVideos.platformLocal')}
                        </span>
                        <span
                          className={
                            isReturnCase
                              ? 'status-badge status-inactive'
                              : 'status-badge status-active'
                          }
                        >
                          {isReturnCase
                            ? t('orderVideos.badgeDetectedPackingAndReturn', {
                                count: order.occurrenceCount,
                              })
                            : t('orderVideos.badgeDetectedPackingOnly')}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          leftIcon={
                            isReturnCase ? (
                              <Scissors className="h-3.5 w-3.5" />
                            ) : (
                              <Play className="h-3.5 w-3.5" />
                            )
                          }
                          onClick={() => openOrderPlayer(order)}
                        >
                          {isReturnCase
                            ? t('orderVideos.btnWatchAndStitch')
                            : t('orderVideos.btnWatchAndClip')}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          isLoading={quickExportClip.isPending}
                          leftIcon={<Download className="h-3.5 w-3.5" />}
                          onClick={() => void handleQuickCutDownloadOrder(order)}
                        >
                          {t('orderVideos.btnCutAndDownload')}
                        </Button>
                      </div>
                    </div>

                    {/* Timeline of Occurrences (A -> B) */}
                    <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                      {order.occurrences.map((occ) => {
                        const isReturn = occ.classification === 'RETURN';
                        return (
                          <div
                            key={occ.id}
                            className="flex items-start justify-between gap-3 rounded-lg border border-border bg-card p-3"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-foreground font-mono text-[10px] font-bold text-background">
                                  {occ.sequenceLabel}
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
                                <span className="font-mono text-[11px] font-semibold text-foreground">
                                  {formatSec(occ.startSec)} →{' '}
                                  {formatSec(occ.endSec)}
                                </span>
                                <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                                  {occ.source === 'BARCODE_SCANNER'
                                    ? t('orderVideos.sourceBarcode')
                                    : occ.source === 'OCR_AUTO'
                                      ? t('orderVideos.sourceOcr')
                                      : t('orderVideos.sourceManual')}
                                </span>
                              </div>
                              <p className="truncate text-xs font-medium text-foreground">
                                {occ.videoTitle}
                              </p>
                              <p className="text-[11px] text-muted-foreground">
                                {formatDateTime(occ.recordedAt)}
                                {occ.note ? ` · ${occ.note}` : ''}
                              </p>
                            </div>

                            <button
                              type="button"
                              title={t('orderVideos.btnDeleteOccurrence')}
                              onClick={() => deleteOccurrence.mutate(occ.id)}
                              className="table-action-btn shrink-0 text-rose-500 hover:bg-rose-500/10 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </PageSectionContainer>
      ) : null}

      {/* TAB 2: YOUTUBE LIVE VIDEOS */}
      {activeTab === 'videos' ? (
        <PageSectionContainer
          title={t('orderVideos.videosSectionTitle')}
          subBadge="YouTube Live"
          description={t('orderVideos.videosSectionDesc')}
          icon={Video}
          noBodyPadding
          toolbar={
            <div className="flex-1">
              <Input
                value={videoSearchInput}
                onChange={(e) => setVideoSearchInput(e.target.value)}
                placeholder={t('orderVideos.searchVideosPlaceholder')}
                leftIcon={<Search className="h-4 w-4" />}
              />
            </div>
          }
          footer={
            videosQuery.data?.meta ? (
              <Pagination
                embedded
                page={videosQuery.data.meta.page}
                totalPages={videosQuery.data.meta.totalPages}
                total={videosQuery.data.meta.total}
                limit={videosQuery.data.meta.limit}
                onPageChange={setVideosPage}
                onLimitChange={(next) => {
                  setVideosLimit(next);
                  setVideosPage(1);
                }}
              />
            ) : null
          }
        >
          {videosQuery.isLoading ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              {t('app.loading')}
            </div>
          ) : !videosQuery.data?.data?.length ? (
            <div className="p-10 text-center text-sm text-muted-foreground">
              {t('orderVideos.emptyVideos')}
            </div>
          ) : (
            <div className="ant-tw-table-wrapper">
              <table className="w-full text-left">
                <thead className="ant-tw-thead">
                  <tr>
                    <th className="table-header-cell">
                      {t('orderVideos.colVideo')}
                    </th>
                    <th className="table-header-cell">
                      {t('orderVideos.colVisibility')}
                    </th>
                    <th className="table-header-cell">
                      {t('orderVideos.colDetectedOrders')}
                    </th>
                    <th className="table-header-cell">
                      {t('orderVideos.colPublishedAt')}
                    </th>
                    <th className="table-header-cell text-right">
                      {t('app.actions')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {videosQuery.data.data.map((vid) => (
                    <tr
                      key={vid.id}
                      onClick={() => setSelectedVideoPopup(vid)}
                      className="table-row-interactive cursor-pointer"
                    >
                      <td className="ant-tw-td">
                        <div className="flex items-center gap-3">
                          <div className="relative h-12 w-20 shrink-0 overflow-hidden rounded-md border border-border bg-black">
                            <img
                              src={vid.thumbnailUrl}
                              alt={vid.title}
                              className="h-full w-full object-cover"
                            />
                            {vid.durationSeconds > 0 ? (
                              <span className="absolute bottom-0.5 right-0.5 rounded bg-black/80 px-1 py-0.5 font-mono text-[10px] font-semibold text-white">
                                {formatSecondsClock(vid.durationSeconds)}
                              </span>
                            ) : null}
                          </div>
                          <div className="min-w-0">
                            <p className="max-w-md truncate text-xs font-semibold text-foreground hover:text-teal-700 dark:hover:text-primary">
                              {vid.title}
                            </p>
                            <p className="font-mono text-[11px] text-muted-foreground">
                              ID: {vid.youtubeVideoId}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="ant-tw-td">
                        <span className="status-badge status-maintenance">
                          {vid.visibility}
                        </span>
                      </td>
                      <td className="ant-tw-td">
                        <div className="flex items-center gap-2 font-mono text-xs">
                          <span className="font-bold text-teal-600 dark:text-primary">
                            {vid.packingCount} {t('orderVideos.shortPacking')}
                          </span>
                          <span className="font-bold text-rose-500">
                            {vid.returnCount} {t('orderVideos.shortReturn')}
                          </span>
                        </div>
                      </td>
                      <td className="ant-tw-td text-xs text-muted-foreground">
                        {formatDateTime(vid.publishedAt)}
                      </td>
                      <td
                        className="ant-tw-td"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex justify-end gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            leftIcon={<Play className="h-3.5 w-3.5" />}
                            onClick={() => setSelectedVideoPopup(vid)}
                          >
                            {t('orderVideos.btnOpenPopup')}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            isLoading={runOcrScan.isPending}
                            leftIcon={<ScanSearch className="h-3.5 w-3.5" />}
                            onClick={() => runOcrScan.mutate(vid.id)}
                          >
                            {t('orderVideos.btnScanOcr')}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled
                            title={t('orderVideos.manualMarkingDisabledHint')}
                            leftIcon={<ScanBarcode className="h-3.5 w-3.5" />}
                            onClick={() => {
                              setBarcodeVideoId(vid.id);
                              setBarcodeOpen(true);
                            }}
                          >
                            {t('orderVideos.btnMarkOrder')}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </PageSectionContainer>
      ) : null}

      {/* TAB 3: SAVED CLIPS (SINGLE & STITCHED) */}
      {activeTab === 'clips' ? (
        <PageSectionContainer
          title={t('orderVideos.clipsSectionTitle')}
          subBadge="Clip & Stitch"
          description={t('orderVideos.clipsSectionDesc')}
          icon={Scissors}
        >
          {clipsQuery.isLoading ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              {t('app.loading')}
            </div>
          ) : !clipsQuery.data?.length ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              {t('orderVideos.emptyClips')}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {clipsQuery.data.map((clip) => (
                <div
                  key={clip.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-muted/20 p-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs font-bold text-foreground">
                            {clip.orderCode}
                          </span>
                          <span
                            className={
                              clip.clipType === 'STITCHED'
                                ? 'status-badge status-maintenance'
                                : 'status-badge status-active'
                            }
                          >
                            {clip.clipType === 'STITCHED'
                              ? t('orderVideos.clipTypeStitched')
                              : t('orderVideos.clipTypeSingle')}
                          </span>
                        </div>
                        <h3 className="text-sm font-bold text-foreground">
                          {clip.title}
                        </h3>
                      </div>
                      <span className="font-mono text-xs text-muted-foreground">
                        {clip.totalDurationSec}s
                      </span>
                    </div>

                    <div className="space-y-1">
                      {clip.segments.map((seg, idx) => (
                        <div
                          key={`${clip.id}-${idx}`}
                          className="flex items-center justify-between rounded-md bg-card px-2.5 py-1.5 text-[11px]"
                        >
                          <span className="truncate font-medium text-foreground">
                            {seg.label}
                          </span>
                          <span className="shrink-0 font-mono text-muted-foreground">
                            {formatSec(seg.startSec)} → {formatSec(seg.endSec)}
                          </span>
                        </div>
                      ))}
                    </div>

                    {clip.exportError ? (
                      <p className="text-[11px] text-amber-600 dark:text-amber-300">
                        {clip.exportError}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        leftIcon={<Play className="h-3.5 w-3.5" />}
                        onClick={() => openSavedClipPlayer(clip)}
                      >
                        {t('orderVideos.btnPlayClip')}
                      </Button>

                      {clip.exportStatus === 'EXPORTED' ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          leftIcon={<Download className="h-3.5 w-3.5" />}
                          onClick={() => void handleDownloadExportedClip(clip)}
                        >
                          {t('orderVideos.btnDownloadMp4')}
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          isLoading={exportClipMp4.isPending}
                          leftIcon={<Film className="h-3.5 w-3.5" />}
                          onClick={() => exportClipMp4.mutate(clip.id)}
                        >
                          {t('orderVideos.btnExportMp4')}
                        </Button>
                      )}
                    </div>

                    <button
                      type="button"
                      title={t('orderVideos.btnDeleteClip')}
                      onClick={() => deleteClip.mutate(clip.id)}
                      className="table-action-btn text-rose-500 hover:bg-rose-500/10 hover:text-rose-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </PageSectionContainer>
      ) : null}

      {/* TAB 4: FREQUENCY ANALYTICS */}
      {activeTab === 'analytics' ? (
        <VideoFrequencyAnalytics
          analytics={analyticsQuery.data}
          isLoading={analyticsQuery.isLoading}
        />
      ) : null}

      {/* Modals */}
      <BarcodeScanDialog
        open={barcodeOpen}
        onOpenChange={setBarcodeOpen}
        videos={allVideosQuery.data?.data || []}
        defaultVideoId={barcodeVideoId}
        defaultOrderCode={barcodeOrderCode}
      />

      <MatchByTimeImportModal
        open={matchTimeOpen}
        onOpenChange={setMatchTimeOpen}
        defaultOrderCode={matchTimeOrderCode}
      />

      <OrderVideoPlayerModal
        session={playerSession}
        onClose={() => setPlayerSession(null)}
        onDownloadExportedClip={handleDownloadExportedClip}
      />

      <VideoDetailPopupModal
        video={selectedVideoPopup}
        onClose={() => setSelectedVideoPopup(null)}
        onDownloadExportedClip={handleDownloadExportedClip}
      />
    </div>
  );
}

