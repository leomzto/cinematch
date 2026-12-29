'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Film,
  HardDrive,
  Pause,
  Play,
  RefreshCw,
  Smartphone,
  Sparkles,
  Trash2,
  Tv,
  X,
} from 'lucide-react';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import {
  getSavedPlaybackProgress,
  savePlaybackProgress,
  syncPlaybackProgressToServer,
} from '@/lib/cinestream-api';
import {
  cancelOfflineDownload,
  clearNativePreDownloadCache,
  deleteOfflineDownload,
  getNativeCacheStats,
  isOfflineDownloadSupported,
  listOfflineDownloads,
  pauseOfflineDownload,
  playOfflineDownload,
  startOfflineDownload,
  subscribeOfflineDownloadProgress,
  type CacheStats,
  type OfflineDownloadItem,
} from '@/lib/native-downloads';
import {
  cancelQuickDownloadQueue,
  DEFAULT_SMART_DOWNLOAD_SETTINGS,
  getQuickDownloadQueueState,
  loadSmartDownloadSettings,
  saveSmartDownloadSettings,
  subscribeQuickDownloadQueue,
  type QuickDownloadQueueState,
  type SmartDownloadSettings,
} from '@/lib/quick-download';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

function getItemSubtitle(item: OfflineDownloadItem): string | null {
  if (item.subtitle?.trim()) return item.subtitle.trim();
  if (typeof item.season === 'number' && typeof item.episode === 'number') {
    return `T${item.season}:E${item.episode}`;
  }
  return null;
}

function getStatusLabel(status: OfflineDownloadItem['status']): string {
  switch (status) {
    case 'downloading':
      return 'Baixando';
    case 'queued':
      return 'Na fila';
    case 'paused':
      return 'Pausado';
    case 'completed':
      return 'Disponível offline';
    case 'failed':
      return 'Falhou';
    case 'cancelled':
      return 'Cancelado';
    default:
      return status;
  }
}

export default function OfflineDownloadsPage() {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [items, setItems] = useState<OfflineDownloadItem[]>([]);
  const [cacheStats, setCacheStats] = useState<CacheStats>({
    usedBytes: 0,
    maxBytes: 0,
    entryCount: 0,
    supported: false,
  });
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [clearingCache, setClearingCache] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    kind: 'cancel' | 'delete';
    item: OfflineDownloadItem;
  } | null>(null);
  const [smartSettings, setSmartSettings] = useState<SmartDownloadSettings>(
    DEFAULT_SMART_DOWNLOAD_SETTINGS,
  );
  const [queueState, setQueueState] = useState<QuickDownloadQueueState>(() =>
    getQuickDownloadQueueState(),
  );

  const refreshData = useCallback(async () => {
    setError(null);
    try {
      const [isSupported, stats] = await Promise.all([
        isOfflineDownloadSupported(),
        getNativeCacheStats(),
      ]);
      setSupported(isSupported);
      setCacheStats(stats);

      if (isSupported) {
        const downloads = await listOfflineDownloads();
        setItems(downloads.filter((item) => item.status !== 'cancelled'));
      } else {
        setItems([]);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Não foi possível carregar os downloads offline.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshData();
  }, [refreshData]);

  useEffect(() => {
    setSmartSettings(loadSmartDownloadSettings());
    setQueueState(getQuickDownloadQueueState());
    return subscribeQuickDownloadQueue((nextState) => {
      setQueueState(nextState);
    });
  }, []);

  const handleToggleSmartSetting = useCallback(
    (key: 'enabled' | 'autoDeleteWatched' | 'wifiOnly') => {
      setSmartSettings((prev) => {
        const updated = saveSmartDownloadSettings({ [key]: !prev[key] });
        return updated;
      });
    },
    [],
  );

  const handleCancelQueue = useCallback(async () => {
    const next = await cancelQuickDownloadQueue();
    setQueueState(next);
    setFeedback('Fila de downloads da temporada cancelada.');
  }, []);

  useEffect(() => {
    if (!supported) return undefined;
    return subscribeOfflineDownloadProgress((updated) => {
      setItems((prev) => {
        if (updated.status === 'cancelled') {
          return prev.filter((item) => item.id !== updated.id);
        }
        const exists = prev.some((item) => item.id === updated.id);
        if (!exists) {
          return [updated, ...prev];
        }
        return prev.map((item) => (item.id === updated.id ? { ...item, ...updated } : item));
      });
    });
  }, [supported]);

  const activeItems = useMemo(
    () =>
      items.filter(
        (item) =>
          item.status === 'downloading' ||
          item.status === 'queued' ||
          item.status === 'paused' ||
          item.status === 'failed',
      ),
    [items],
  );

  const completedItems = useMemo(
    () => items.filter((item) => item.status === 'completed'),
    [items],
  );

  const offlineUsedBytes = useMemo(
    () =>
      items.reduce((acc, item) => {
        if (item.status === 'completed') {
          return acc + (item.totalBytes > 0 ? item.totalBytes : item.bytesDownloaded);
        }
        return acc + item.bytesDownloaded;
      }, 0),
    [items],
  );

  const handleClearCache = useCallback(async () => {
    setClearingCache(true);
    setFeedback(null);
    setError(null);
    try {
      await clearNativePreDownloadCache();
      const nextStats = await getNativeCacheStats();
      setCacheStats(nextStats);
      setFeedback('Cache de pré-download temporário limpo com sucesso.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível limpar o cache.');
    } finally {
      setClearingCache(false);
    }
  }, []);

  const handlePlay = useCallback(async (item: OfflineDownloadItem) => {
    setBusyId(item.id);
    setFeedback(null);
    setError(null);
    try {
      const numericContentId = Number(item.contentId);
      const saved =
        Number.isFinite(numericContentId) && numericContentId > 0
          ? getSavedPlaybackProgress(numericContentId, item.season, item.episode)
          : null;
      const startPositionMs =
        saved && !saved.completed && saved.positionSeconds > 3
          ? Math.round(saved.positionSeconds * 1000)
          : undefined;
      const res =
        startPositionMs !== undefined
          ? await playOfflineDownload(item.id, startPositionMs)
          : await playOfflineDownload(item.id);
      if (
        (res.returnedProgress || res.completed) &&
        Number.isFinite(numericContentId) &&
        numericContentId > 0
      ) {
        const posSec = Math.max(0, Math.round(res.positionMs / 1000));
        const durSec = Math.max(0, Math.round(res.durationMs / 1000));
        const entry = {
          userId: null,
          contentId: numericContentId,
          type: item.mediaType === 'tv' || item.mediaType === 'series' ? ('SERIES' as const) : ('MOVIE' as const),
          title: item.title,
          posterPath: saved?.posterPath ?? null,
          backdropPath: saved?.backdropPath ?? null,
          seasonNumber: item.season,
          episodeNumber: item.episode,
          positionSeconds: res.completed && durSec > 0 ? durSec : posSec,
          durationSeconds: durSec,
          completed: res.completed,
          updatedAt: new Date().toISOString(),
        };
        savePlaybackProgress(entry);
        void syncPlaybackProgressToServer(entry);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível iniciar a reprodução offline.');
    } finally {
      setBusyId(null);
    }
  }, []);

  const handlePause = useCallback(
    async (item: OfflineDownloadItem) => {
      setBusyId(item.id);
      setError(null);
      try {
        await pauseOfflineDownload(item.id);
        await refreshData();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Não foi possível pausar o download.');
      } finally {
        setBusyId(null);
      }
    },
    [refreshData],
  );

  const handleCancel = useCallback(
    async (item: OfflineDownloadItem) => {
      setBusyId(item.id);
      setError(null);
      try {
        await cancelOfflineDownload(item.id);
        setItems((prev) => prev.filter((x) => x.id !== item.id));
        setFeedback(`Download de "${item.title}" cancelado.`);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Não foi possível cancelar o download.');
      } finally {
        setBusyId(null);
      }
    },
    [],
  );

  const handleRetry = useCallback(
    async (item: OfflineDownloadItem) => {
      setBusyId(item.id);
      setFeedback(null);
      setError(null);
      try {
        const restarted = await startOfflineDownload({
          id: item.id,
          url: item.url,
          title: item.title,
          subtitle: item.subtitle,
          posterUrl: item.posterUrl,
          contentId: item.contentId,
          mediaType: item.mediaType,
          season: item.season,
          episode: item.episode,
        });
        setItems((prev) => prev.map((x) => (x.id === item.id ? restarted : x)));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Não foi possível retomar o download.');
      } finally {
        setBusyId(null);
      }
    },
    [],
  );

  const handleDelete = useCallback(async (item: OfflineDownloadItem) => {
    setBusyId(item.id);
    setFeedback(null);
    setError(null);
    try {
      await deleteOfflineDownload(item.id);
      setItems((prev) => prev.filter((x) => x.id !== item.id));
      setFeedback(`"${item.title}" removido dos downloads offline.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível excluir o download.');
    } finally {
      setBusyId(null);
    }
  }, []);

  return (
    <div className="space-y-6">
      {error ? <AlertBanner variant="error" message={error} /> : null}
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--primary)]">
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Claquet TV+</span>
          </div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-[var(--text)] sm:text-3xl">
            Downloads
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            Assista seus filmes e episódios salvos sem internet e gerencie o cache temporário de
            pré-download.
          </p>
        </div>

        <Link
          href="/stream"
          className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-[var(--border)] bg-[var(--bg-elevated)] px-4 text-xs font-semibold text-[var(--text)] transition-colors hover:border-[var(--primary)]/50 hover:text-[var(--primary)]"
        >
          <Tv className="h-4 w-4" aria-hidden="true" />
          Ir para Claquet TV+
        </Link>
      </div>

      {feedback ? <AlertBanner variant="success" message={feedback} /> : null}

      {/* Storage Summary Card */}
      <Card className="rounded-[16px] p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="grid flex-1 gap-4 sm:grid-cols-2">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[var(--primary-tint)] text-[var(--primary)]">
                <HardDrive className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs font-medium text-[var(--text-muted)]">Downloads Offline</p>
                <p className="text-lg font-bold text-[var(--text)]">
                  {formatBytes(offlineUsedBytes)}
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {completedItems.length}{' '}
                  {completedItems.length === 1 ? 'título concluído' : 'títulos concluídos'}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[var(--bg-muted)] text-[var(--text-muted)]">
                <Download className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs font-medium text-[var(--text-muted)]">
                  Pré-Download Temporário
                </p>
                <p className="text-lg font-bold text-[var(--text)]">
                  {formatBytes(cacheStats.usedBytes)}
                  {cacheStats.maxBytes > 0 ? (
                    <span className="text-xs font-normal text-[var(--text-muted)]">
                      {' '}
                      / {formatBytes(cacheStats.maxBytes)}
                    </span>
                  ) : null}
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {cacheStats.supported
                    ? `${cacheStats.entryCount} ${cacheStats.entryCount === 1 ? 'item em buffer' : 'itens em buffer'}`
                    : 'Cache nativo inativo neste dispositivo'}
                </p>
              </div>
            </div>
          </div>

          <Button
            variant="secondary"
            disabled={clearingCache || !cacheStats.supported}
            onClick={() => void handleClearCache()}
            className="shrink-0 gap-2 text-xs"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            {clearingCache ? 'Limpando...' : 'Limpar cache temporário'}
          </Button>
        </div>
      </Card>

      {/* Smart Downloads Card */}
      <Card className="rounded-[16px] p-5" data-testid="smart-downloads-card">
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-[var(--primary-tint)] text-[var(--primary)]">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-[var(--text)]">Smart Downloads</h2>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Gerenciamento automático de episódios offline
                </p>
              </div>
            </div>
            <Badge variant={smartSettings.enabled ? 'success' : 'default'}>
              {smartSettings.enabled ? 'Ativo' : 'Desativado'}
            </Badge>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-3">
            <label className="flex cursor-pointer items-center justify-between gap-2 rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)]/40 px-3 py-2 text-xs font-medium text-[var(--text)]">
              <span>Baixar próximo episódio automaticamente</span>
              <input
                type="checkbox"
                checked={smartSettings.enabled}
                onChange={() => handleToggleSmartSetting('enabled')}
                className="h-4 w-4 accent-[var(--primary)]"
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between gap-2 rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)]/40 px-3 py-2 text-xs font-medium text-[var(--text)]">
              <span>Apagar episódio assistido</span>
              <input
                type="checkbox"
                checked={smartSettings.autoDeleteWatched}
                onChange={() => handleToggleSmartSetting('autoDeleteWatched')}
                className="h-4 w-4 accent-[var(--primary)]"
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between gap-2 rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)]/40 px-3 py-2 text-xs font-medium text-[var(--text)]">
              <span>Somente Wi-Fi</span>
              <input
                type="checkbox"
                checked={smartSettings.wifiOnly}
                onChange={() => handleToggleSmartSetting('wifiOnly')}
                className="h-4 w-4 accent-[var(--primary)]"
              />
            </label>
          </div>
        </div>
      </Card>

      {/* Pending Season Download Queue */}
      {(queueState.active || queueState.pending.length > 0) && (
        <Card className="rounded-[16px] p-5" data-testid="quick-download-queue-card">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-[var(--text)]">
                Fila de Temporada ({queueState.pending.length + (queueState.active ? 1 : 0)}{' '}
                episódios)
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                {queueState.active
                  ? `Em andamento: ${queueState.active.title} · T${queueState.active.seasonNumber}:E${queueState.active.episodeNumber}`
                  : 'Aguardando próximo episódio da fila'}
              </p>
            </div>
            <Button
              variant="secondary"
              onClick={() => void handleCancelQueue()}
              className="gap-1.5 text-xs text-red-400 hover:text-red-300"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Cancelar fila
            </Button>
          </div>
          {queueState.pending.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {queueState.pending.slice(0, 8).map((entry) => (
                <Badge key={entry.key} variant="default">
                  T{entry.seasonNumber}:E{entry.episodeNumber}
                </Badge>
              ))}
              {queueState.pending.length > 8 && (
                <Badge variant="default">+{queueState.pending.length - 8}</Badge>
              )}
            </div>
          )}
        </Card>
      )}

      {/* Loading state */}
      {loading ? (
        <Card className="rounded-[16px] p-8 text-center text-sm text-[var(--text-muted)]">
          Carregando downloads...
        </Card>
      ) : supported === false ? (
        /* Unsupported Environment Notice */
        <Card className="rounded-[16px] p-8 text-center">
          <div className="mx-auto flex max-w-md flex-col items-center space-y-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--primary-tint)] text-[var(--primary)]">
              <Smartphone className="h-6 w-6" aria-hidden="true" />
            </div>
            <h2 className="text-lg font-bold text-[var(--text)]">
              Downloads Offline exclusivos no Android Mobile
            </h2>
            <p className="text-sm leading-relaxed text-[var(--text-muted)]">
              Downloads Offline estão disponíveis no{' '}
              <strong className="font-semibold text-[var(--text)]">
                Claquet Android Mobile (.apk)
              </strong>
              . No navegador, Desktop ou Smart TV, utilize o streaming direto pelo Claquet TV+.
            </p>
            <div className="pt-2">
              <Link
                href="/stream"
                className="inline-flex h-10 items-center gap-2 rounded-[10px] bg-[var(--primary)] px-5 text-xs font-bold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)]"
              >
                <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                Explorar Claquet TV+
              </Link>
            </div>
          </div>
        </Card>
      ) : activeItems.length === 0 && completedItems.length === 0 ? (
        /* Empty State */
        <Card className="rounded-[16px] p-10 text-center">
          <div className="mx-auto flex max-w-md flex-col items-center space-y-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--bg-muted)] text-[var(--text-muted)]">
              <Download className="h-6 w-6" aria-hidden="true" />
            </div>
            <h2 className="text-base font-bold text-[var(--text)]">
              Nenhum download offline ainda
            </h2>
            <p className="text-sm text-[var(--text-muted)]">
              Abra qualquer filme ou episódio no Claquet TV+ e toque em{' '}
              <strong className="font-semibold text-[var(--text)]">Baixar</strong> para assistir
              sem conexão.
            </p>
            <div className="pt-2">
              <Link
                href="/stream"
                className="inline-flex h-10 items-center gap-2 rounded-[10px] bg-[var(--primary)] px-5 text-xs font-bold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)]"
              >
                <Tv className="h-4 w-4" aria-hidden="true" />
                Explorar catálogo Claquet TV+
              </Link>
            </div>
          </div>
        </Card>
      ) : (
        <div className="space-y-6">
          {/* Active / Queued / Paused / Failed Downloads */}
          {activeItems.length > 0 ? (
            <section className="space-y-3" aria-label="Downloads em andamento">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Em andamento ({activeItems.length})
                </h2>
              </div>

              <div className="space-y-3">
                {activeItems.map((item) => {
                  const sub = getItemSubtitle(item);
                  const pct = Math.max(0, Math.min(100, Math.round(item.progress)));
                  const isBusy = busyId === item.id;
                  const canPause = item.status === 'downloading' || item.status === 'queued';
                  const canRetry = item.status === 'paused' || item.status === 'failed';

                  return (
                    <Card key={item.id} className="rounded-[14px] p-4">
                      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                        <div className="flex min-w-0 flex-1 items-center gap-3.5">
                          {item.posterUrl ? (
                            <img
                              src={item.posterUrl}
                              alt={`Pôster de ${item.title}`}
                              className="h-16 w-12 shrink-0 rounded-[8px] border border-[var(--border)] object-cover"
                            />
                          ) : (
                            <div className="flex h-16 w-12 shrink-0 items-center justify-center rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)]">
                              <Film className="h-5 w-5" aria-hidden="true" />
                            </div>
                          )}

                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="truncate text-sm font-bold text-[var(--text)]">
                                {item.title}
                              </p>
                              <Badge variant={item.status === 'failed' ? 'danger' : 'primary'}>
                                {getStatusLabel(item.status)}
                              </Badge>
                            </div>
                            {sub ? (
                              <p className="truncate text-xs text-[var(--text-muted)]">{sub}</p>
                            ) : null}

                            <div className="space-y-1">
                              <div
                                role="progressbar"
                                aria-valuenow={pct}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-label={`Progresso de ${item.title}`}
                                className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-muted)]"
                              >
                                <div
                                  className="h-full rounded-full bg-[var(--primary)] transition-all duration-300"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                                <span>
                                  {formatBytes(item.bytesDownloaded)}
                                  {item.totalBytes > 0
                                    ? ` / ${formatBytes(item.totalBytes)}`
                                    : ''}
                                </span>
                                <span className="font-semibold text-[var(--text)]">{pct}%</span>
                              </div>
                            </div>

                            {item.error ? (
                              <p className="text-xs text-red-400">{item.error}</p>
                            ) : null}
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          {canPause ? (
                            <Button
                              variant="secondary"
                              disabled={isBusy}
                              onClick={() => void handlePause(item)}
                              className="gap-1.5 px-3 py-1.5 text-xs"
                            >
                              <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                              Pausar
                            </Button>
                          ) : null}

                          {canRetry ? (
                            <Button
                              variant="primary"
                              disabled={isBusy}
                              onClick={() => void handleRetry(item)}
                              className="gap-1.5 px-3 py-1.5 text-xs"
                            >
                              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                              {item.status === 'paused' ? 'Retomar' : 'Tentar novamente'}
                            </Button>
                          ) : null}

                          <Button
                            variant="secondary"
                            disabled={isBusy}
                            onClick={() => setConfirmAction({ kind: 'cancel', item })}
                            className="gap-1.5 px-3 py-1.5 text-xs"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                            Cancelar
                          </Button>
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            </section>
          ) : null}

          {/* Completed Downloads */}
          {completedItems.length > 0 ? (
            <section className="space-y-3" aria-label="Downloads concluídos">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Concluídos ({completedItems.length})
                </h2>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                {completedItems.map((item) => {
                  const sub = getItemSubtitle(item);
                  const isBusy = busyId === item.id;
                  const fileSize = item.totalBytes > 0 ? item.totalBytes : item.bytesDownloaded;

                  return (
                    <Card key={item.id} className="rounded-[14px] p-4">
                      <div className="flex items-start gap-3.5">
                        {item.posterUrl ? (
                          <img
                            src={item.posterUrl}
                            alt={`Pôster de ${item.title}`}
                            className="h-20 w-14 shrink-0 rounded-[8px] border border-[var(--border)] object-cover"
                          />
                        ) : (
                          <div className="flex h-20 w-14 shrink-0 items-center justify-center rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)]">
                            <Film className="h-5 w-5" aria-hidden="true" />
                          </div>
                        )}

                        <div className="min-w-0 flex-1 space-y-2">
                          <div>
                            <p className="truncate text-sm font-bold text-[var(--text)]">
                              {item.title}
                            </p>
                            {sub ? (
                              <p className="truncate text-xs text-[var(--text-muted)]">{sub}</p>
                            ) : null}
                            <div className="mt-1 flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                              <span className="inline-flex items-center gap-1 font-semibold text-emerald-500">
                                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                Salvo
                              </span>
                              <span>· {formatBytes(fileSize)}</span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <Button
                              variant="primary"
                              disabled={isBusy}
                              onClick={() => void handlePlay(item)}
                              className="gap-1.5 px-3.5 py-1.5 text-xs"
                            >
                              <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                              Assistir Offline
                            </Button>
                            <Button
                              variant="secondary"
                              disabled={isBusy}
                              onClick={() => setConfirmAction({ kind: 'delete', item })}
                              className="gap-1.5 px-3 py-1.5 text-xs"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              Excluir
                            </Button>
                          </div>
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            </section>
          ) : null}
        </div>
      )}

      <Modal
        open={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        title={confirmAction?.kind === 'delete' ? 'Excluir download offline?' : 'Cancelar download?'}
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--text-muted)]">
            {confirmAction?.kind === 'delete'
              ? `Tem certeza que deseja excluir "${confirmAction.item.title}" do armazenamento offline?`
              : `Tem certeza que deseja cancelar o download de "${confirmAction?.item.title ?? ''}"?`}
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirmAction(null)}>
              Voltar
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                const target = confirmAction;
                setConfirmAction(null);
                if (!target) return;
                if (target.kind === 'delete') {
                  void handleDelete(target.item);
                } else {
                  void handleCancel(target.item);
                }
              }}
            >
              Confirmar
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
