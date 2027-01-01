import {
  Clock,
  KeyRound,
  Link2,
  Link2Off,
  Plus,
  RefreshCw,
  ScanBarcode,
  Youtube,
} from 'lucide-react';
import { FormEvent, useState } from 'react';
import { toast } from 'sonner';
import { orderVideosApi } from '../../../api/endpoints/order-videos.api';
import type {
  VideoVisibility,
  YouTubeConnectionStatus,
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
import { formatDateTime, getErrorMessage } from '../../../lib/utils';
import { useI18n } from '../../i18n/I18nContext';
import {
  useAddManualVideo,
  useDisconnectYouTube,
  useSyncYouTubeVideos,
} from '../hooks/useOrderVideos';

interface YouTubeConnectionCardProps {
  status?: YouTubeConnectionStatus;
  onOpenBarcodeScan: () => void;
  onOpenMatchByTime: () => void;
}

export function YouTubeConnectionCard({
  status,
  onOpenBarcodeScan,
  onOpenMatchByTime,
}: YouTubeConnectionCardProps) {
  const { t } = useI18n();
  const disconnectYouTube = useDisconnectYouTube();
  const syncYouTube = useSyncYouTubeVideos();
  const addManualVideo = useAddManualVideo();

  const [oauthLoading, setOauthLoading] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [youtubeUrlOrId, setYoutubeUrlOrId] = useState('');
  const [title, setTitle] = useState('');
  const [durationSeconds, setDurationSeconds] = useState('3600');
  const [visibility, setVisibility] = useState<VideoVisibility>('UNLISTED');

  const handleOAuthConnect = async () => {
    setOauthLoading(true);
    try {
      const res = await orderVideosApi.getYouTubeAuthUrl();
      if (res.oauthConfigured && res.authUrl) {
        window.location.href = res.authUrl;
        return;
      }
      toast.info(res.message || t('orderVideos.oauthNotConfiguredHint'));
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setOauthLoading(false);
    }
  };

  const handleAddManualSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!youtubeUrlOrId.trim() || !title.trim()) return;
    await addManualVideo.mutateAsync({
      youtubeUrlOrId: youtubeUrlOrId.trim(),
      title: title.trim(),
      durationSeconds: Number(durationSeconds) || 3600,
      visibility,
    });
    setYoutubeUrlOrId('');
    setTitle('');
    setAddOpen(false);
  };

  const isConnected = Boolean(status?.connected);
  const activeEnvLabel =
    status?.activeEnv === 'production' ? 'PRODUCTION' : 'DEV';

  return (
    <>
      <div className="section-container p-4 sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/15 text-rose-600 dark:text-rose-400">
              <Youtube className="h-6 w-6" />
            </div>
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-sm font-bold text-foreground">
                  {t('orderVideos.ytTitle')}
                </h2>
                <span
                  className={
                    isConnected
                      ? 'status-badge status-active'
                      : 'status-badge status-inactive'
                  }
                >
                  {isConnected
                    ? t('orderVideos.ytStatusOAuth')
                    : t('orderVideos.ytStatusDisconnected')}
                </span>
                <span className="inline-flex items-center gap-1 rounded-md border border-border bg-muted px-2 py-0.5 font-mono text-[10px] font-bold text-foreground">
                  <KeyRound className="h-3 w-3" />
                  <span>ENV: {activeEnvLabel}</span>
                </span>
              </div>

              {isConnected ? (
                <p className="text-xs text-muted-foreground">
                  {t('orderVideos.ytChannelInfo', {
                    channel: status?.channelTitle || 'YouTube Live',
                    syncedAt: formatDateTime(status?.lastSyncedAt),
                  })}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {t('orderVideos.ytDisconnectedDesc')}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] text-muted-foreground">
                <span
                  className={
                    status?.oauthConfigured
                      ? 'font-medium text-teal-700 dark:text-primary'
                      : 'text-muted-foreground'
                  }
                >
                  {t('orderVideos.envOAuthStatus', {
                    status: status?.oauthConfigured
                      ? t('orderVideos.envConfigured')
                      : t('orderVideos.envMissing'),
                  })}
                </span>
                {status?.redirectUri ? (
                  <>
                    <span>·</span>
                    <span className="font-mono text-[10px]">
                      Callback: {status.redirectUri}
                    </span>
                  </>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isConnected ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  isLoading={oauthLoading}
                  leftIcon={<Link2 className="h-4 w-4" />}
                  onClick={() => void handleOAuthConnect()}
                >
                  {t('orderVideos.btnConnectOAuth')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  leftIcon={<Plus className="h-3.5 w-3.5" />}
                  onClick={() => setAddOpen(true)}
                >
                  {t('orderVideos.btnAddVideo')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled
                  title={t('orderVideos.manualMarkingDisabledHint')}
                  leftIcon={<ScanBarcode className="h-4 w-4" />}
                  onClick={onOpenBarcodeScan}
                >
                  {t('orderVideos.btnBarcodeScan')}
                </Button>
              </>
            ) : (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled
                  title={t('orderVideos.manualMarkingDisabledHint')}
                  leftIcon={<ScanBarcode className="h-4 w-4" />}
                  onClick={onOpenBarcodeScan}
                >
                  {t('orderVideos.btnBarcodeScan')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  leftIcon={<Clock className="h-3.5 w-3.5" />}
                  onClick={onOpenMatchByTime}
                >
                  {t('orderVideos.btnMatchByTime')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  isLoading={syncYouTube.isPending}
                  leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                  onClick={() => syncYouTube.mutate(true)}
                >
                  {t('orderVideos.btnSyncLive')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  leftIcon={<Plus className="h-3.5 w-3.5" />}
                  onClick={() => setAddOpen(true)}
                >
                  {t('orderVideos.btnAddVideo')}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  isLoading={disconnectYouTube.isPending}
                  leftIcon={<Link2Off className="h-3.5 w-3.5" />}
                  onClick={() => disconnectYouTube.mutate()}
                  className="text-rose-600 hover:text-rose-600 dark:text-rose-400"
                >
                  {t('orderVideos.btnDisconnect')}
                </Button>
              </>
            )}
          </div>
        </div>
      </div>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('orderVideos.addVideoModalTitle')}</DialogTitle>
            <DialogDescription>
              {t('orderVideos.addVideoModalDesc')}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAddManualSubmit} className="space-y-4">
            <FormField
              label={t('orderVideos.fieldYtUrl')}
              htmlFor="yt-url-input"
              required
            >
              <Input
                id="yt-url-input"
                value={youtubeUrlOrId}
                onChange={(e) => setYoutubeUrlOrId(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=..."
                required
              />
            </FormField>
            <FormField
              label={t('orderVideos.fieldVideoTitle')}
              htmlFor="yt-title-input"
              required
            >
              <Input
                id="yt-title-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t('orderVideos.fieldVideoTitlePlaceholder')}
                required
              />
            </FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField
                label={t('orderVideos.fieldDurationSec')}
                htmlFor="yt-duration-input"
              >
                <Input
                  id="yt-duration-input"
                  type="number"
                  min={10}
                  max={86400}
                  value={durationSeconds}
                  onChange={(e) => setDurationSeconds(e.target.value)}
                />
              </FormField>
              <FormField
                label={t('orderVideos.fieldVisibility')}
                htmlFor="yt-visibility-select"
              >
                <Select
                  id="yt-visibility-select"
                  value={visibility}
                  onChange={(e) =>
                    setVisibility(e.target.value as VideoVisibility)
                  }
                  options={[
                    { value: 'UNLISTED', label: t('orderVideos.visUnlisted') },
                    { value: 'PUBLIC', label: t('orderVideos.visPublic') },
                    { value: 'PRIVATE', label: t('orderVideos.visPrivate') },
                  ]}
                />
              </FormField>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAddOpen(false)}
              >
                {t('app.cancel')}
              </Button>
              <Button type="submit" isLoading={addManualVideo.isPending}>
                {t('app.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
