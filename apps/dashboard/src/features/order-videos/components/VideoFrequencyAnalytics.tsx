import { BarChart3, Film, PackageCheck, RotateCcw } from 'lucide-react';
import type { OrderVideosAnalyticsResponse } from '../../../api/types/order-videos.types';
import { useI18n } from '../../i18n/I18nContext';
import { PageSectionContainer } from '../../shared/PageSectionContainer';

interface VideoFrequencyAnalyticsProps {
  analytics?: OrderVideosAnalyticsResponse;
  isLoading: boolean;
}

export function VideoFrequencyAnalytics({
  analytics,
  isLoading,
}: VideoFrequencyAnalyticsProps) {
  const { t } = useI18n();

  if (isLoading) {
    return (
      <div className="section-container p-8 text-center text-sm text-muted-foreground">
        {t('app.loading')}
      </div>
    );
  }

  if (!analytics) {
    return (
      <div className="section-container p-8 text-center text-sm text-muted-foreground">
        {t('app.empty')}
      </div>
    );
  }

  const maxDailyTotal = Math.max(
    1,
    ...analytics.dailyFrequency.map((d) => d.packing + d.returns + d.videos),
  );

  const sourceLabels: Record<string, string> = {
    BARCODE_SCANNER: t('orderVideos.sourceBarcode'),
    OCR_AUTO: t('orderVideos.sourceOcr'),
    MANUAL: t('orderVideos.sourceManual'),
  };

  return (
    <div className="space-y-5">
      {/* Daily Frequency Bar Chart */}
      <PageSectionContainer
        title={t('orderVideos.analyticsDailyTitle')}
        subBadge={`${analytics.dailyFrequency.length}D`}
        description={t('orderVideos.analyticsDailyDesc')}
        icon={BarChart3}
        headerRight={
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              <span className="h-2.5 w-2.5 rounded-sm bg-teal-600 dark:bg-primary" />
              {t('orderVideos.typePacking')}
            </span>
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" />
              {t('orderVideos.typeReturn')}
            </span>
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" />
              {t('orderVideos.analyticsVideoCount')}
            </span>
          </div>
        }
      >
        <div className="grid grid-cols-7 gap-2 sm:grid-cols-[repeat(14,minmax(0,1fr))]">
          {analytics.dailyFrequency.map((day) => {
            const packingH = Math.round((day.packing / maxDailyTotal) * 120);
            const returnH = Math.round((day.returns / maxDailyTotal) * 120);
            const videoH = Math.round((day.videos / maxDailyTotal) * 120);
            return (
              <div
                key={day.date}
                className="flex flex-col items-center gap-1.5"
                title={`${day.date}: ${day.videos} live, ${day.packing} packing, ${day.returns} return`}
              >
                <div className="flex h-36 w-full items-end justify-center gap-1 rounded-lg border border-border/60 bg-muted/25 px-1 py-2">
                  <div
                    className="w-2 rounded-t bg-teal-600 transition-all dark:bg-primary"
                    style={{ height: `${Math.max(day.packing > 0 ? 8 : 2, packingH)}px` }}
                  />
                  <div
                    className="w-2 rounded-t bg-rose-500 transition-all"
                    style={{ height: `${Math.max(day.returns > 0 ? 8 : 2, returnH)}px` }}
                  />
                  <div
                    className="w-2 rounded-t bg-amber-500 transition-all"
                    style={{ height: `${Math.max(day.videos > 0 ? 8 : 2, videoH)}px` }}
                  />
                </div>
                <span className="font-mono text-[10px] text-muted-foreground">
                  {day.date.slice(5)}
                </span>
              </div>
            );
          })}
        </div>
      </PageSectionContainer>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Platform Breakdown */}
        <PageSectionContainer
          title={t('orderVideos.analyticsPlatformTitle')}
          icon={PackageCheck}
        >
          <div className="space-y-3">
            {analytics.platformBreakdown.map((item) => {
              const total = Math.max(1, analytics.summary.totalUniqueOrders);
              const pct = Math.round((item.orders / total) * 100);
              return (
                <div
                  key={item.platform}
                  className="rounded-lg border border-border bg-muted/20 p-3"
                >
                  <div className="mb-1.5 flex items-center justify-between text-xs">
                    <span className="font-semibold text-foreground">
                      {item.platform === 'TIKTOK_SHOP'
                        ? 'TikTok Shop'
                        : item.platform === 'SHOPEE'
                          ? 'Shopee'
                          : t('orderVideos.platformLocal')}
                    </span>
                    <span className="font-mono text-muted-foreground">
                      {item.orders} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-teal-600 dark:bg-primary"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="mt-2 flex items-center gap-4 text-[11px] text-muted-foreground">
                    <span>
                      {t('orderVideos.typePacking')}:{' '}
                      <strong className="text-foreground">{item.packing}</strong>
                    </span>
                    <span>
                      {t('orderVideos.typeReturn')}:{' '}
                      <strong className="text-rose-500">{item.returns}</strong>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </PageSectionContainer>

        {/* Detection Source & Top Videos */}
        <PageSectionContainer
          title={t('orderVideos.analyticsSourceAndTopTitle')}
          icon={Film}
        >
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2">
              {analytics.sourceBreakdown.map((src) => (
                <div
                  key={src.source}
                  className="rounded-lg border border-border bg-muted/25 p-3 text-center"
                >
                  <p className="text-[11px] text-muted-foreground">
                    {sourceLabels[src.source] || src.source}
                  </p>
                  <p className="mt-1 font-display text-lg font-bold text-foreground">
                    {src.count}
                  </p>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-foreground">
                {t('orderVideos.analyticsTopVideos')}
              </p>
              {analytics.topVideos.length === 0 ? (
                <p className="text-xs text-muted-foreground">{t('app.empty')}</p>
              ) : (
                analytics.topVideos.map((v) => (
                  <div
                    key={v.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-xs"
                  >
                    <span className="truncate font-medium text-foreground">
                      {v.title}
                    </span>
                    <div className="flex shrink-0 items-center gap-2 font-mono">
                      <span className="text-teal-600 dark:text-primary">
                        {v.packingCount}G
                      </span>
                      <span className="inline-flex items-center gap-0.5 text-rose-500">
                        <RotateCcw className="h-3 w-3" />
                        {v.returnCount}T
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </PageSectionContainer>
      </div>
    </div>
  );
}
