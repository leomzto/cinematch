'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownUp,
  Bell,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  EyeOff,
  FastForward,
  MessageSquare,
  Plus,
  Sparkles,
  Star,
  Tv,
} from 'lucide-react';
import {
  formatEpisodeCode,
  MAX_RATING_BUCKETS,
} from '@claquet/shared';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { PopcornRating } from '@/components/ui/PopcornRating';
import {
  ApiError,
  getPublicContentSeasons,
  getSeriesProgress,
  getTmdbBackdropUrl,
  getTmdbPosterUrl,
  getTmdbStillUrl,
  markSeasonWatched,
  markUpToEpisode,
  rateSeriesSeason,
  unmarkSeasonWatched,
  updateEpisodeProgress,
  updateSeriesStatus,
} from '@/lib/api';
import { loadLocalUiPrefs } from '@/lib/preferences';
import {
  SERIES_STATUS_BADGE_CLASSES,
  SERIES_STATUS_LABELS,
  SERIES_STATUS_ORDER,
  getSystemStatusReasonLabel,
} from '@/lib/series-utils';
import type {
  PublicSeriesSeasonsDto,
  SeriesEpisodeProgressDto,
  SeriesProgressDto,
  SeriesSeasonProgressDto,
  SeriesStatus,
} from '@/lib/types';

export interface SeriesTrackerSectionProps {
  contentId: number;
  isAuthenticated: boolean;
  backdropPath?: string | null;
  seasonRatings?: Record<number, number>;
  onProgressUpdated?: () => void;
}

function formatLongPtDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('pt-BR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function mapPublicSeasonsToProgress(data: PublicSeriesSeasonsDto): SeriesProgressDto {
  const seasons: SeriesSeasonProgressDto[] = (data.seasons ?? []).map((s) => {
    const episodes: SeriesEpisodeProgressDto[] = (s.episodes ?? []).map((ep) => ({
      id: ep.id,
      episodeNumber: ep.episodeNumber,
      name: ep.name,
      overview: ep.overview,
      airDate: ep.airDate,
      isAired: ep.isAired,
      runtimeMinutes: ep.runtimeMinutes,
      stillPath: ep.stillPath,
      tmdbRating: ep.tmdbRating,
      spoilerHidden: false,
      watched: Boolean(ep.watched),
      watchedAt: null,
      rating: null,
      comment: null,
    }));
    const totalAiredCount = episodes.filter((ep) => ep.isAired).length;
    const watchedCount = episodes.filter((ep) => ep.watched).length;
    return {
      id: s.id,
      seasonNumber: s.seasonNumber,
      name: s.name,
      airDate: s.airDate,
      episodeCount: s.episodeCount,
      posterPath: s.posterPath,
      watchedCount,
      totalAiredCount,
      userRating: null,
      effectiveRating: null,
      episodes,
    };
  });

  const totalAiredEpisodes = seasons.reduce((acc, s) => acc + s.totalAiredCount, 0);
  const watchedEpisodesCount = seasons.reduce((acc, s) => acc + s.watchedCount, 0);
  const firstUnwatched = seasons
    .filter((s) => s.seasonNumber > 0)
    .flatMap((s) =>
      s.episodes
        .filter((ep) => ep.isAired && !ep.watched)
        .map((ep) => ({
          id: ep.id,
          seasonNumber: s.seasonNumber,
          episodeNumber: ep.episodeNumber,
          name: ep.name,
          airDate: ep.airDate,
        })),
    )[0] ?? null;

  return {
    contentId: data.contentId,
    title: '',
    userStatus: null,
    statusSource: null,
    notifyNewEpisodes: null,
    lastInteractionAt: null,
    completedAt: null,
    abandonedAt: null,
    watchedEpisodesCount,
    totalAiredEpisodes,
    completionPercent:
      totalAiredEpisodes > 0 ? Math.round((watchedEpisodesCount / totalAiredEpisodes) * 100) : 0,
    nextEpisode: firstUnwatched,
    seriesRating: null,
    effectiveSeriesRating: null,
    strictSpoilerProtection: false,
    seasons,
  };
}

export function SeriesTrackerSection({
  contentId,
  isAuthenticated,
  backdropPath,
  seasonRatings,
  onProgressUpdated,
}: SeriesTrackerSectionProps) {
  const [progress, setProgress] = useState<SeriesProgressDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [requiresAuthFallback, setRequiresAuthFallback] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [guestPrompt, setGuestPrompt] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [expandedSeasons, setExpandedSeasons] = useState<Record<number, boolean>>({});
  const [commentDrafts, setCommentDrafts] = useState<Record<number, string>>({});
  const [openComments, setOpenComments] = useState<Record<number, boolean>>({});
  const [notifyNewEpisodes, setNotifyNewEpisodes] = useState<boolean>(true);

  const [seasonSortOrder, setSeasonSortOrder] = useState<'asc' | 'desc'>('asc');
  const [showAllSeasons, setShowAllSeasons] = useState(false);
  const [justCompletedSeries, setJustCompletedSeries] = useState(false);
  const [uiPrefs] = useState(() => loadLocalUiPrefs());

  const applyLoadedProgress = useCallback((data: SeriesProgressDto) => {
    setProgress(data);
    setNotifyNewEpisodes(data.notifyNewEpisodes ?? true);

    const drafts: Record<number, string> = {};
    for (const season of data.seasons) {
      for (const ep of season.episodes) {
        drafts[ep.id] = ep.comment ?? '';
      }
    }
    setCommentDrafts(drafts);

    setExpandedSeasons((prev) => {
      if (Object.keys(prev).length > 0) return prev;
      const targetSeason =
        data.nextEpisode?.seasonNumber ?? data.seasons[0]?.seasonNumber ?? 1;
      return { [targetSeason]: true };
    });
  }, []);

  const loadProgress = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
    }
    setError(null);
    setRequiresAuthFallback(false);

    if (!isAuthenticated) {
      if (typeof getPublicContentSeasons !== 'function') {
        setProgress(null);
        setRequiresAuthFallback(true);
        setLoading(false);
        return;
      }
      try {
        const publicData = await getPublicContentSeasons(contentId);
        applyLoadedProgress(mapPublicSeasonsToProgress(publicData));
      } catch (err) {
        if (err instanceof ApiError && err.statusCode === 401) {
          setRequiresAuthFallback(true);
        } else {
          setError(
            err instanceof ApiError
              ? err.message
              : 'Não foi possível carregar as temporadas e episódios.',
          );
        }
      } finally {
        setLoading(false);
      }
      return;
    }

    try {
      const data = await getSeriesProgress(contentId);
      applyLoadedProgress(data);
      return data;
    } catch (err) {
      if (err instanceof ApiError && err.statusCode === 401 && !isAuthenticated) {
        setRequiresAuthFallback(true);
      } else {
        setError(
          err instanceof ApiError
            ? err.message
            : 'Não foi possível carregar as temporadas e episódios.',
        );
      }
    } finally {
      setLoading(false);
    }
    return undefined;
  }, [applyLoadedProgress, contentId, isAuthenticated]);

  useEffect(() => {
    void loadProgress();
  }, [loadProgress]);

  function promptGuestLogin() {
    setGuestPrompt('Entre para marcar episódios vistos');
  }

  async function runMutation(
    key: string,
    fn: () => Promise<unknown>,
    successMessage?: string,
  ): Promise<boolean> {
    if (!isAuthenticated) {
      promptGuestLogin();
      return false;
    }
    const prevPct = progress?.completionPercent ?? 0;
    setBusyKey(key);
    setError(null);
    setFeedback(null);
    setGuestPrompt(null);
    try {
      await fn();
      const updated = await loadProgress(true);
      if (
        uiPrefs.celebrateCompletedSeries &&
        updated &&
        updated.totalAiredEpisodes > 0 &&
        updated.completionPercent >= 100 &&
        prevPct < 100
      ) {
        setJustCompletedSeries(true);
      } else if (updated && updated.completionPercent < 100) {
        setJustCompletedSeries(false);
      }
      onProgressUpdated?.();
      if (successMessage) setFeedback(successMessage);
      return true;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível salvar a alteração.');
      return false;
    } finally {
      setBusyKey(null);
    }
  }

  function toggleSeason(seasonNumber: number) {
    setExpandedSeasons((prev) => ({
      ...prev,
      [seasonNumber]: !prev[seasonNumber],
    }));
  }

  function handleStatusChange(nextStatus: SeriesStatus) {
    void runMutation(
      'status',
      () => updateSeriesStatus(contentId, { status: nextStatus }),
      `Status atualizado para "${SERIES_STATUS_LABELS[nextStatus]}".`,
    );
  }

  function handleToggleNotify(checked: boolean) {
    setNotifyNewEpisodes(checked);
    const activeStatus = progress?.userStatus ?? 'WATCHING';
    void runMutation(
      'notify',
      () => updateSeriesStatus(contentId, { status: activeStatus, notifyNewEpisodes: checked }),
      checked
        ? 'Alertas de novos episódios ativados para esta série.'
        : 'Alertas de novos episódios desativados para esta série.',
    );
  }

  function handleToggleEpisodeWatched(ep: SeriesEpisodeProgressDto) {
    if (!isAuthenticated) {
      promptGuestLogin();
      return;
    }
    if (!ep.isAired) return;
    void runMutation(
      `ep-${ep.id}`,
      () => updateEpisodeProgress(contentId, ep.id, { watched: !ep.watched }),
      !ep.watched ? 'Episódio marcado como assistido.' : 'Marcação do episódio removida.',
    );
  }

  const highlightEpisode = useMemo(() => {
    if (!progress) return null;
    if (progress.nextEpisode) {
      const season = progress.seasons.find(
        (s) => s.seasonNumber === progress.nextEpisode!.seasonNumber,
      );
      const fullEp = season?.episodes.find((e) => e.id === progress.nextEpisode!.id);
      return {
        kind: 'next' as const,
        seasonNumber: progress.nextEpisode.seasonNumber,
        episodeNumber: progress.nextEpisode.episodeNumber,
        id: progress.nextEpisode.id,
        name: progress.nextEpisode.name,
        airDate: progress.nextEpisode.airDate,
        stillPath: fullEp?.stillPath ?? null,
        spoilerHidden: Boolean(fullEp?.spoilerHidden),
        isAired: fullEp?.isAired ?? true,
      };
    }

    const airedEpisodes = progress.seasons
      .filter((s) => s.seasonNumber > 0)
      .flatMap((s) =>
        s.episodes
          .filter((ep) => ep.isAired)
          .map((ep) => ({
            kind: 'last' as const,
            seasonNumber: s.seasonNumber,
            episodeNumber: ep.episodeNumber,
            id: ep.id,
            name: ep.name,
            airDate: ep.airDate,
            stillPath: ep.stillPath,
            spoilerHidden: ep.spoilerHidden,
            isAired: ep.isAired,
          })),
      );
    return airedEpisodes.length > 0 ? airedEpisodes[airedEpisodes.length - 1] : null;
  }, [progress]);

  const sortedSeasons = useMemo(() => {
    const list = [...(progress?.seasons ?? [])];
    list.sort((a, b) =>
      seasonSortOrder === 'asc'
        ? a.seasonNumber - b.seasonNumber
        : b.seasonNumber - a.seasonNumber,
    );
    return list;
  }, [progress?.seasons, seasonSortOrder]);

  const visibleSeasons = useMemo(() => {
    if (showAllSeasons || sortedSeasons.length <= 5) {
      return sortedSeasons;
    }
    return sortedSeasons.slice(0, 5);
  }, [sortedSeasons, showAllSeasons]);

  if (loading) {
    return (
      <Card className="py-8 text-center text-sm text-[var(--text-muted)]">
        Carregando temporadas e progresso da série...
      </Card>
    );
  }

  if (requiresAuthFallback) {
    return (
      <Card className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="flex items-center gap-2 text-lg font-bold text-[var(--text)]">
            <Tv className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
            Temporadas e Episódios
          </h2>
          <p className="text-sm text-[var(--text-muted)]">
            Entre para marcar episódios vistos, avaliar temporadas e ativar alertas de lançamento.
          </p>
        </div>
        <Link
          href="/login"
          className="rounded-[10px] bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-[var(--primary-foreground)]"
        >
          Entrar para acompanhar
        </Link>
      </Card>
    );
  }

  if (!progress) {
    return error ? <AlertBanner variant="error" message={error} /> : null;
  }

  const pct = Math.min(100, Math.max(0, Math.round(progress.completionPercent)));
  const highlightThumb = highlightEpisode?.spoilerHidden
    ? null
    : getTmdbStillUrl(highlightEpisode?.stillPath ?? null, 'w300') ??
      getTmdbBackdropUrl(backdropPath ?? null, 'w780');

  return (
    <Card className="space-y-6">
      {/* Celebração ao concluir a série */}
      {uiPrefs.celebrateCompletedSeries && justCompletedSeries ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-3 text-xs text-[var(--success-text)]"
        >
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="font-semibold">
              Série concluída! Você completou 100% dos episódios exibidos.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setJustCompletedSeries(false)}
            className="font-semibold underline-offset-2 hover:underline"
          >
            Fechar
          </button>
        </div>
      ) : null}

      <div className="flex flex-col gap-4 border-b border-[var(--border)] pb-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display flex items-center gap-2 text-2xl font-semibold text-[var(--text)]">
              <Tv className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
              Temporadas e Episódios
            </h2>
            {progress.userStatus ? (
              <Badge className={SERIES_STATUS_BADGE_CLASSES[progress.userStatus]}>
                {SERIES_STATUS_LABELS[progress.userStatus]}
              </Badge>
            ) : null}
            {progress.userStatus && progress.statusSource === 'SYSTEM' ? (
              <Badge variant="primary">
                {getSystemStatusReasonLabel(progress.userStatus)}
              </Badge>
            ) : null}
            {progress.strictSpoilerProtection ? (
              <Badge variant="primary">
                Proteção contra spoilers ativa
              </Badge>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--text-muted)]">
            <span>
              Progresso:{' '}
              <strong className="text-[var(--text)]">
                {progress.watchedEpisodesCount} / {progress.totalAiredEpisodes}
              </strong>{' '}
              episódios exibidos ({pct}%)
            </span>
            {progress.effectiveSeriesRating !== null ? (
              <span>
                Nota efetiva da série:{' '}
                <strong className="text-[var(--primary)]">
                  {progress.effectiveSeriesRating.toFixed(1)}/{MAX_RATING_BUCKETS}
                </strong>
              </span>
            ) : null}
          </div>

          {/* Barra de progresso */}
          <div className="h-2 w-full max-w-md overflow-hidden rounded-full bg-[var(--bg-muted)]">
            <div
              className="h-full rounded-full bg-[var(--primary)] transition-all duration-300"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        {/* Seletor de status & alerta de novos episódios */}
        {isAuthenticated ? (
          <div className="flex flex-col items-start gap-2 sm:items-end">
            <div className="flex items-center gap-2">
              <label htmlFor="series-detail-status" className="text-xs font-medium text-[var(--text-muted)]">
                Status da série:
              </label>
              <select
                id="series-detail-status"
                disabled={busyKey !== null}
                value={progress.userStatus ?? ''}
                onChange={(event) => {
                  const val = event.target.value as SeriesStatus | '';
                  if (val) handleStatusChange(val);
                }}
                className="rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-xs font-medium text-[var(--text)]"
              >
                <option value="">Definir status...</option>
                {SERIES_STATUS_ORDER.map((st) => (
                  <option key={st} value={st}>
                    {SERIES_STATUS_LABELS[st]}
                  </option>
                ))}
              </select>
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--text-muted)]">
              <input
                type="checkbox"
                checked={notifyNewEpisodes}
                disabled={busyKey !== null}
                onChange={(event) => handleToggleNotify(event.target.checked)}
                className="h-3.5 w-3.5 rounded border-[var(--border)] accent-[var(--primary)]"
              />
              <Bell className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
              Alertar sobre novos episódios desta série
            </label>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <Badge>Visitante · somente leitura</Badge>
            <Link
              href="/login"
              className="text-xs font-semibold text-[var(--primary)] hover:underline"
            >
              Entrar
            </Link>
          </div>
        )}
      </div>

      {/* Card de destaque: Próximo episódio / Último episódio */}
      {highlightEpisode ? (
        <div className="flex flex-col gap-3 rounded-[12px] border border-[var(--primary)]/30 bg-[var(--primary-tint)] p-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3.5">
            {highlightEpisode.spoilerHidden ? (
              <div className="flex aspect-video w-28 shrink-0 flex-col items-center justify-center gap-1 rounded-[8px] border border-dashed border-[var(--border)] bg-[var(--bg-muted)] text-center sm:w-36">
                <EyeOff className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
                <span className="text-[10px] font-medium text-[var(--text-muted)]">Spoiler oculto</span>
              </div>
            ) : highlightThumb ? (
              <img
                src={highlightThumb}
                alt={highlightEpisode.name ?? 'Cena do episódio'}
                className="aspect-video w-28 shrink-0 rounded-[8px] border border-[var(--border)] object-cover sm:w-36"
              />
            ) : (
              <div className="flex aspect-video w-28 shrink-0 items-center justify-center rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)] sm:w-36">
                <Tv className="h-5 w-5" aria-hidden="true" />
              </div>
            )}

            <div className="min-w-0 space-y-0.5">
              <p className="eyebrow">
                {highlightEpisode.kind === 'next' ? 'Próximo episódio' : 'Último episódio'}
              </p>
              <p className="truncate text-sm font-bold text-[var(--text)]">
                {formatEpisodeCode(
                  highlightEpisode.seasonNumber,
                  highlightEpisode.episodeNumber,
                  uiPrefs.episodeNumberFormat,
                )}
                {highlightEpisode.name ? ` · ${highlightEpisode.name}` : ''}
              </p>
              {highlightEpisode.airDate ? (
                <p className="text-xs text-[var(--text-muted)]">
                  {formatLongPtDate(highlightEpisode.airDate)}
                </p>
              ) : null}
            </div>
          </div>

          {highlightEpisode.kind === 'next' && highlightEpisode.isAired ? (
            <button
              type="button"
              disabled={busyKey !== null}
              aria-label={`Marcar próximo episódio ${formatEpisodeCode(
                highlightEpisode.seasonNumber,
                highlightEpisode.episodeNumber,
                uiPrefs.episodeNumberFormat,
              )} como assistido`}
              onClick={() => {
                if (!isAuthenticated) {
                  promptGuestLogin();
                  return;
                }
                void runMutation(
                  'next-ep',
                  () =>
                    updateEpisodeProgress(contentId, highlightEpisode.id, {
                      watched: true,
                    }),
                  `${formatEpisodeCode(
                    highlightEpisode.seasonNumber,
                    highlightEpisode.episodeNumber,
                    uiPrefs.episodeNumberFormat,
                  )} marcado como assistido!`,
                );
              }}
              className="inline-flex h-10 w-10 shrink-0 touch-manipulation items-center justify-center self-end rounded-full bg-[var(--primary)] text-[var(--primary-foreground)] shadow-sm transition-colors hover:bg-[var(--primary-hover)] disabled:opacity-50 sm:self-center"
            >
              <Plus className="h-5 w-5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}

      {guestPrompt ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)] px-3.5 py-2.5 text-xs text-[var(--text)]"
        >
          <span>{guestPrompt}</span>
          <Link href="/login" className="touch-manipulation font-semibold text-[var(--primary)] hover:underline">
            Entrar agora
          </Link>
        </div>
      ) : null}
      {error ? <AlertBanner variant="error" message={error} /> : null}
      {feedback ? <AlertBanner variant="success" message={feedback} /> : null}

      {/* Lista de Temporadas */}
      {sortedSeasons.length === 0 ? (
        <p className="rounded-[10px] border border-dashed border-[var(--border)] p-6 text-center text-sm text-[var(--text-muted)]">
          Nenhuma temporada cadastrada para esta série ainda.
        </p>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[var(--text)]">
              Temporadas ({sortedSeasons.length})
            </h3>
            <button
              type="button"
              onClick={() =>
                setSeasonSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'))
              }
              className="inline-flex touch-manipulation items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] px-2.5 py-1.5 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--primary)]/50"
            >
              <ArrowDownUp className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
              {seasonSortOrder === 'asc' ? 'Mais antigos ↑' : 'Mais recentes ↓'}
            </button>
          </div>

          <div className="space-y-3">
            {visibleSeasons.map((season) => {
              const isExpanded = Boolean(expandedSeasons[season.seasonNumber]);
              const seasonLabel = season.name?.trim() || `Temporada ${season.seasonNumber}`;
              const seasonBusy = busyKey === `season-${season.seasonNumber}`;
              const allAiredWatched =
                season.totalAiredCount > 0 && season.watchedCount >= season.totalAiredCount;
              const tmdbSeasonScore = seasonRatings?.[season.seasonNumber];
              const premiereFormatted = formatLongPtDate(season.airDate);

              return (
                <div
                  key={season.id}
                  className="overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--bg)]"
                >
                  <div className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => toggleSeason(season.seasonNumber)}
                      className="flex min-w-0 flex-1 touch-manipulation items-center gap-3 text-left"
                    >
                      <img
                        src={getTmdbPosterUrl(season.posterPath, 'w342')}
                        alt={seasonLabel}
                        loading="lazy"
                        decoding="async"
                        className="h-16 w-11 shrink-0 rounded-[6px] border border-[var(--border)] object-cover bg-[var(--bg-muted)]"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-sm font-bold text-[var(--text)] sm:text-base">
                            {seasonLabel}
                          </p>
                          {typeof tmdbSeasonScore === 'number' && tmdbSeasonScore > 0 ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--bg-muted)] px-2 py-0.5 text-[10px] font-bold text-[var(--text)]">
                              <Star
                                className="h-2.5 w-2.5 fill-[var(--star)] text-[var(--star)]"
                                aria-hidden="true"
                              />
                              {tmdbSeasonScore.toFixed(1)}
                            </span>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                          <span className="font-semibold text-[var(--text)]">
                            {season.watchedCount}/{season.totalAiredCount}
                          </span>
                          <span>episódios</span>
                          {premiereFormatted ? (
                            <span>• {premiereFormatted}</span>
                          ) : season.airDate ? (
                            <span>• {season.airDate.slice(0, 4)}</span>
                          ) : null}
                        </div>
                      </div>

                      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)]">
                        {isExpanded ? (
                          <ChevronUp className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-4 w-4" aria-hidden="true" />
                        )}
                      </span>
                    </button>

                    <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end">
                      <div className="flex flex-col items-start gap-0.5 sm:items-end">
                        <PopcornRating
                          size="sm"
                          readOnly={!isAuthenticated}
                          disabled={busyKey !== null}
                          value={season.userRating}
                          label={`Avaliação manual da ${seasonLabel}`}
                          onChange={(next) =>
                            void runMutation(
                              `season-rate-${season.seasonNumber}`,
                              () => rateSeriesSeason(contentId, season.seasonNumber, next),
                              next
                                ? `Nota da ${seasonLabel} salva (${next}/${MAX_RATING_BUCKETS}).`
                                : `Nota manual da ${seasonLabel} removida.`,
                            )
                          }
                        />
                        {season.effectiveRating !== null ? (
                          <span className="text-[11px] text-[var(--text-muted)]">
                            Efetiva: {season.effectiveRating.toFixed(1)}/{MAX_RATING_BUCKETS}
                            {season.userRating === null ? ' (média dos eps)' : ''}
                          </span>
                        ) : null}
                      </div>

                      <div className="flex items-center gap-2">
                        {!allAiredWatched && season.watchedCount > 0 && isAuthenticated ? (
                          <Button
                            variant="ghost"
                            disabled={busyKey !== null}
                            onClick={() =>
                              void runMutation(
                                `season-${season.seasonNumber}`,
                                () => unmarkSeasonWatched(contentId, season.seasonNumber),
                                `Marcação da ${seasonLabel} removida.`,
                              )
                            }
                            className="px-2 py-1 text-[11px]"
                          >
                            Desmarcar
                          </Button>
                        ) : null}

                        {!allAiredWatched ? (
                          <button
                            type="button"
                            aria-label="Marcar temporada assistida"
                            title={seasonBusy ? 'Salvando...' : 'Marcar temporada assistida'}
                            disabled={busyKey !== null || season.totalAiredCount === 0}
                            onClick={() => {
                              if (!isAuthenticated) {
                                promptGuestLogin();
                                return;
                              }
                              void runMutation(
                                `season-${season.seasonNumber}`,
                                () => markSeasonWatched(contentId, season.seasonNumber),
                                `${seasonLabel} marcada como assistida.`,
                              );
                            }}
                            className="inline-flex h-8 w-8 shrink-0 touch-manipulation items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text)] transition-colors hover:border-[var(--primary)] hover:bg-[var(--primary)] hover:text-[var(--primary-foreground)] disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <Plus className="h-4 w-4" aria-hidden="true" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            aria-label="Desmarcar temporada"
                            title="Temporada assistida · clique para desmarcar"
                            disabled={busyKey !== null}
                            onClick={() => {
                              if (!isAuthenticated) {
                                promptGuestLogin();
                                return;
                              }
                              void runMutation(
                                `season-${season.seasonNumber}`,
                                () => unmarkSeasonWatched(contentId, season.seasonNumber),
                                `Marcação da ${seasonLabel} removida.`,
                              );
                            }}
                            className="inline-flex h-8 w-8 shrink-0 touch-manipulation items-center justify-center rounded-full border border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--success-text)] transition-colors hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <Check className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Lista de Episódios */}
                  {isExpanded ? (
                    <div className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
                      {season.episodes.length === 0 ? (
                        <p className="p-4 text-xs text-[var(--text-muted)]">
                          Nenhum episódio listado nesta temporada.
                        </p>
                      ) : (
                        season.episodes.map((ep) => {
                          const stillUrl = ep.spoilerHidden
                            ? null
                            : getTmdbStillUrl(ep.stillPath, 'w300');
                          const commentOpen = Boolean(openComments[ep.id]);

                          return (
                            <div key={ep.id} className="space-y-3 p-4">
                              <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                                <div className="flex items-start gap-3">
                                  <input
                                    type="checkbox"
                                    aria-label={`Marcar episódio T${season.seasonNumber}E${ep.episodeNumber} como assistido`}
                                    checked={ep.watched}
                                    disabled={!ep.isAired || busyKey !== null}
                                    onChange={() => handleToggleEpisodeWatched(ep)}
                                    className="mt-1 h-4 w-4 shrink-0 touch-manipulation rounded border-[var(--border)] accent-[var(--primary)] disabled:cursor-not-allowed disabled:opacity-40"
                                  />

                                  {ep.spoilerHidden ? (
                                    <div className="flex h-20 w-36 shrink-0 flex-col items-center justify-center gap-1 rounded-[6px] border border-dashed border-[var(--border)] bg-[var(--bg-muted)] p-2 text-center">
                                      <EyeOff
                                        className="h-4 w-4 text-[var(--text-muted)]"
                                        aria-hidden="true"
                                      />
                                      <span className="text-[10px] font-medium text-[var(--text-muted)]">
                                        Spoiler oculto
                                      </span>
                                    </div>
                                  ) : stillUrl ? (
                                    <img
                                      src={stillUrl}
                                      alt={`Cena do episódio ${ep.episodeNumber}`}
                                      loading="lazy"
                                      decoding="async"
                                      className="h-20 w-36 shrink-0 rounded-[6px] border border-[var(--border)] object-cover"
                                    />
                                  ) : null}
                                </div>

                                <div className="min-w-0 flex-1 space-y-1.5">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-xs font-bold text-[var(--primary)]">
                                      {formatEpisodeCode(
                                        season.seasonNumber,
                                        ep.episodeNumber,
                                        uiPrefs.episodeNumberFormat,
                                      )}
                                    </span>
                                    <h4 className="text-sm font-semibold text-[var(--text)]">
                                      {ep.name || `Episódio ${ep.episodeNumber}`}
                                    </h4>
                                    {!ep.isAired ? (
                                      <Badge variant="default">Não exibido ainda</Badge>
                                    ) : null}
                                  </div>

                                  <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)]">
                                    {ep.airDate ? (
                                      <span>{formatLongPtDate(ep.airDate)}</span>
                                    ) : null}
                                    {ep.runtimeMinutes ? (
                                      <span className="inline-flex items-center gap-1">
                                        <Clock className="h-3 w-3" aria-hidden="true" />
                                        {ep.runtimeMinutes} min
                                      </span>
                                    ) : null}
                                    {ep.tmdbRating !== null ? (
                                      <span className="inline-flex items-center gap-1 text-[var(--star)]">
                                        <Star className="h-3 w-3 fill-[var(--star)]" aria-hidden="true" />
                                        {ep.tmdbRating.toFixed(1)}
                                      </span>
                                    ) : null}
                                  </div>

                                  {ep.spoilerHidden ? (
                                    <p className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--bg-muted)] px-2.5 py-1.5 text-xs text-[var(--text-muted)]">
                                      <EyeOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                      Sinopse oculta pela proteção contra spoilers até você assistir.
                                    </p>
                                  ) : ep.overview ? (
                                    <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                                      {ep.overview}
                                    </p>
                                  ) : null}
                                </div>

                                {isAuthenticated ? (
                                  <div className="flex flex-col items-start gap-2 sm:items-end">
                                    <PopcornRating
                                      size="sm"
                                      disabled={busyKey !== null}
                                      value={ep.rating}
                                      label={`Avaliar episódio ${ep.episodeNumber}`}
                                      onChange={(next) =>
                                        void runMutation(
                                          `ep-rate-${ep.id}`,
                                          () =>
                                            updateEpisodeProgress(contentId, ep.id, {
                                              rating: next,
                                            }),
                                          next
                                            ? `Episódio ${ep.episodeNumber} avaliado com ${next}/${MAX_RATING_BUCKETS}.`
                                            : `Nota do episódio ${ep.episodeNumber} removida.`,
                                        )
                                      }
                                    />

                                    <div className="flex flex-wrap gap-1.5">
                                      {season.seasonNumber > 0 && ep.isAired && !ep.watched ? (
                                        <button
                                          type="button"
                                          disabled={busyKey !== null}
                                          onClick={() =>
                                            void runMutation(
                                              `ep-upto-${ep.id}`,
                                              () => markUpToEpisode(contentId, ep.id),
                                              `Episódios marcados até ${formatEpisodeCode(
                                                season.seasonNumber,
                                                ep.episodeNumber,
                                                uiPrefs.episodeNumberFormat,
                                              )}.`,
                                            )
                                          }
                                          className="inline-flex touch-manipulation items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--text)] hover:border-[var(--primary)]/60 hover:text-[var(--primary)]"
                                        >
                                          <FastForward className="h-3 w-3" aria-hidden="true" />
                                          Marcar até este ep
                                        </button>
                                      ) : null}

                                      <button
                                        type="button"
                                        onClick={() =>
                                          setOpenComments((prev) => ({
                                            ...prev,
                                            [ep.id]: !prev[ep.id],
                                          }))
                                        }
                                        className="inline-flex touch-manipulation items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
                                      >
                                        <MessageSquare className="h-3 w-3" aria-hidden="true" />
                                        {ep.comment ? 'Editar comentário' : 'Comentário'}
                                      </button>
                                    </div>
                                  </div>
                                ) : null}
                              </div>

                              {!commentOpen && ep.comment ? (
                                <p className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text)]">
                                  {ep.comment}
                                </p>
                              ) : null}

                              {commentOpen && isAuthenticated ? (
                                <div className="space-y-2 rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] p-3">
                                  <label
                                    htmlFor={`ep-comment-${ep.id}`}
                                    className="block text-xs font-medium text-[var(--text)]"
                                  >
                                    Comentário do episódio {ep.episodeNumber}
                                  </label>
                                  <textarea
                                    id={`ep-comment-${ep.id}`}
                                    rows={2}
                                    value={commentDrafts[ep.id] ?? ''}
                                    onChange={(event) =>
                                      setCommentDrafts((prev) => ({
                                        ...prev,
                                        [ep.id]: event.target.value,
                                      }))
                                    }
                                    placeholder="Anotações rápidas sobre este episódio..."
                                    className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--text)]"
                                  />
                                  <div className="flex justify-end gap-2">
                                    <Button
                                      variant="ghost"
                                      onClick={() =>
                                        setOpenComments((prev) => ({ ...prev, [ep.id]: false }))
                                      }
                                      className="px-2.5 py-1 text-xs touch-manipulation"
                                    >
                                      Fechar
                                    </Button>
                                    <Button
                                      disabled={busyKey !== null}
                                      onClick={() =>
                                        void runMutation(
                                          `ep-comment-${ep.id}`,
                                          () =>
                                            updateEpisodeProgress(contentId, ep.id, {
                                              comment: (commentDrafts[ep.id] ?? '').trim() || null,
                                            }),
                                          'Comentário salvo.',
                                        ).then((ok) => {
                                          if (ok) {
                                            setOpenComments((prev) => ({ ...prev, [ep.id]: false }));
                                          }
                                        })
                                      }
                                      className="px-2.5 py-1 text-xs touch-manipulation"
                                    >
                                      Salvar comentário
                                    </Button>
                                  </div>
                                </div>
                              ) : null}
                            </div>
                          );
                        })
                      )}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>

          {sortedSeasons.length > 5 ? (
            <div className="flex justify-center pt-1">
              <Button
                variant="secondary"
                onClick={() => setShowAllSeasons((prev) => !prev)}
                className="px-4 py-2 text-xs touch-manipulation"
              >
                {showAllSeasons
                  ? 'Mostrar apenas 5 temporadas'
                  : `Ver todas as ${sortedSeasons.length} temporadas`}
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </Card>
  );
}
