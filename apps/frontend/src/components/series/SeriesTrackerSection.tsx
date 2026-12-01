'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  Clock,
  EyeOff,
  FastForward,
  MessageSquare,
  PlayCircle,
  Star,
  Tv,
} from 'lucide-react';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { MAX_RATING_BUCKETS } from '@cinematch/shared';
import { PopcornRating } from '@/components/ui/PopcornRating';
import {
  ApiError,
  getSeriesProgress,
  getTmdbStillUrl,
  markSeasonWatched,
  markUpToEpisode,
  rateSeriesSeason,
  unmarkSeasonWatched,
  updateEpisodeProgress,
  updateSeriesStatus,
} from '@/lib/api';
import {
  SERIES_STATUS_BADGE_CLASSES,
  SERIES_STATUS_LABELS,
  SERIES_STATUS_ORDER,
  getSystemStatusReasonLabel,
} from '@/lib/series-utils';
import type { SeriesEpisodeProgressDto, SeriesProgressDto, SeriesStatus } from '@/lib/types';

export interface SeriesTrackerSectionProps {
  contentId: number;
  isAuthenticated: boolean;
  onProgressUpdated?: () => void;
}

export function SeriesTrackerSection({
  contentId,
  isAuthenticated,
  onProgressUpdated,
}: SeriesTrackerSectionProps) {
  const [progress, setProgress] = useState<SeriesProgressDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [requiresAuthError, setRequiresAuthError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [expandedSeasons, setExpandedSeasons] = useState<Record<number, boolean>>({});
  const [commentDrafts, setCommentDrafts] = useState<Record<number, string>>({});
  const [openComments, setOpenComments] = useState<Record<number, boolean>>({});
  const [notifyNewEpisodes, setNotifyNewEpisodes] = useState<boolean>(true);

  const loadProgress = useCallback(async () => {
    if (!isAuthenticated) {
      setProgress(null);
      setRequiresAuthError(true);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    setRequiresAuthError(false);
    try {
      const data = await getSeriesProgress(contentId);
      setProgress(data);
      setNotifyNewEpisodes(data.notifyNewEpisodes ?? true);

      // Initialize comment drafts
      const drafts: Record<number, string> = {};
      for (const season of data.seasons) {
        for (const ep of season.episodes) {
          drafts[ep.id] = ep.comment ?? '';
        }
      }
      setCommentDrafts(drafts);

      // Auto-expand next episode's season or first season on first load
      setExpandedSeasons((prev) => {
        if (Object.keys(prev).length > 0) return prev;
        const targetSeason =
          data.nextEpisode?.seasonNumber ?? data.seasons[0]?.seasonNumber ?? 1;
        return { [targetSeason]: true };
      });
    } catch (err) {
      if (err instanceof ApiError && err.statusCode === 401 && !isAuthenticated) {
        setRequiresAuthError(true);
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
  }, [contentId, isAuthenticated]);

  useEffect(() => {
    void loadProgress();
  }, [loadProgress]);

  async function runMutation(key: string, fn: () => Promise<unknown>, successMessage?: string) {
    setBusyKey(key);
    setError(null);
    setFeedback(null);
    try {
      await fn();
      await loadProgress();
      onProgressUpdated?.();
      if (successMessage) setFeedback(successMessage);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível salvar a alteração.');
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
    if (!ep.isAired || !isAuthenticated) return;
    void runMutation(
      `ep-${ep.id}`,
      () => updateEpisodeProgress(contentId, ep.id, { watched: !ep.watched }),
      !ep.watched ? 'Episódio marcado como assistido.' : 'Marcação do episódio removida.',
    );
  }

  if (loading) {
    return (
      <Card className="py-8 text-center text-sm text-[var(--text-muted)]">
        Carregando temporadas e progresso da série...
      </Card>
    );
  }

  if (requiresAuthError) {
    return (
      <Card className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="flex items-center gap-2 text-lg font-bold text-[var(--text)]">
            <Tv className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
            Temporadas e Episódios
          </h2>
          <p className="text-sm text-[var(--text-muted)]">
            Entre na sua conta para acompanhar episódios assistidos, avaliar temporadas e ativar alertas de lançamento.
          </p>
        </div>
        <Link
          href="/login"
          className="rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-[var(--primary-foreground)]"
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

  return (
    <Card className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-[var(--border)] pb-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="flex items-center gap-2 text-xl font-bold text-[var(--text)]">
              <Tv className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
              Temporadas e Episódios
            </h2>
            {progress.userStatus ? (
              <Badge className={SERIES_STATUS_BADGE_CLASSES[progress.userStatus]}>
                {SERIES_STATUS_LABELS[progress.userStatus]}
              </Badge>
            ) : null}
            {progress.userStatus && progress.statusSource === 'SYSTEM' ? (
              <Badge className="border-amber-500/40 bg-amber-500/10 text-amber-300">
                {getSystemStatusReasonLabel(progress.userStatus)}
              </Badge>
            ) : null}
            {progress.strictSpoilerProtection ? (
              <Badge className="border-sky-500/40 bg-sky-500/10 text-sky-300">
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

          {/* Progress Bar */}
          <div className="h-2 w-full max-w-md overflow-hidden rounded-full bg-[var(--bg-muted)]">
            <div
              className="h-full rounded-full bg-[var(--primary)] transition-all duration-300"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        {/* Status Selector & N6 Alert Toggle */}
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
                className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-xs font-medium text-[var(--text)]"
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
          <Badge>Modo somente leitura — entre para marcar episódios</Badge>
        )}
      </div>

      {/* Next Episode Quick Action */}
      {progress.nextEpisode ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--primary)]/30 bg-[var(--primary)]/10 p-4">
          <div className="space-y-0.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--primary)]">
              Próximo episódio disponível
            </p>
            <p className="text-sm font-semibold text-[var(--text)]">
              T{progress.nextEpisode.seasonNumber}E{progress.nextEpisode.episodeNumber}
              {progress.nextEpisode.name ? ` — ${progress.nextEpisode.name}` : ''}
            </p>
            {progress.nextEpisode.airDate ? (
              <p className="text-xs text-[var(--text-muted)]">
                Exibido em{' '}
                {new Date(progress.nextEpisode.airDate).toLocaleDateString('pt-BR', {
                  timeZone: 'UTC',
                })}
              </p>
            ) : null}
          </div>
          {isAuthenticated ? (
            <Button
              disabled={busyKey !== null}
              onClick={() =>
                void runMutation(
                  'next-ep',
                  () =>
                    updateEpisodeProgress(contentId, progress.nextEpisode!.id, {
                      watched: true,
                    }),
                  `T${progress.nextEpisode!.seasonNumber}E${progress.nextEpisode!.episodeNumber} marcado como assistido!`,
                )
              }
            >
              <PlayCircle className="h-4 w-4" aria-hidden="true" />
              Marcar próximo episódio
            </Button>
          ) : null}
        </div>
      ) : null}

      {error ? <AlertBanner variant="error" message={error} /> : null}
      {feedback ? <AlertBanner variant="success" message={feedback} /> : null}

      {/* Seasons Accordion */}
      {progress.seasons.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[var(--border)] p-6 text-center text-sm text-[var(--text-muted)]">
          Nenhuma temporada cadastrada para esta série ainda.
        </p>
      ) : (
        <div className="space-y-3">
          {progress.seasons.map((season) => {
            const isExpanded = Boolean(expandedSeasons[season.seasonNumber]);
            const seasonLabel = season.name?.trim() || `Temporada ${season.seasonNumber}`;
            const seasonBusy = busyKey === `season-${season.seasonNumber}`;
            const allAiredWatched =
              season.totalAiredCount > 0 && season.watchedCount >= season.totalAiredCount;

            return (
              <div
                key={season.id}
                className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg)]"
              >
                <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() => toggleSeason(season.seasonNumber)}
                    className="flex flex-1 items-center gap-3 text-left"
                  >
                    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text)]">
                      {isExpanded ? (
                        <ChevronUp className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-4 w-4" aria-hidden="true" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-base font-bold text-[var(--text)]">{seasonLabel}</p>
                      <p className="text-xs text-[var(--text-muted)]">
                        {season.watchedCount} / {season.totalAiredCount} episódios assistidos
                        {season.airDate ? ` • ${season.airDate.slice(0, 4)}` : ''}
                      </p>
                    </div>
                  </button>

                  <div className="flex flex-wrap items-center gap-3">
                    {/* N2: Manual season PopcornRating + derived/effective info */}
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

                    {isAuthenticated ? (
                      <div className="flex flex-wrap gap-1.5">
                        {!allAiredWatched ? (
                          <Button
                            variant="secondary"
                            disabled={busyKey !== null || season.totalAiredCount === 0}
                            onClick={() =>
                              void runMutation(
                                `season-${season.seasonNumber}`,
                                () => markSeasonWatched(contentId, season.seasonNumber),
                                `${seasonLabel} marcada como assistida.`,
                              )
                            }
                            className="px-3 py-1.5 text-xs"
                          >
                            <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            {seasonBusy ? 'Salvando...' : 'Marcar temporada assistida'}
                          </Button>
                        ) : null}
                        {season.watchedCount > 0 ? (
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
                            className="px-2.5 py-1.5 text-xs"
                          >
                            Desmarcar temporada
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>

                {/* Episodes List */}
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
                              {/* Episode Checkbox */}
                              <div className="flex items-start gap-3">
                                <input
                                  type="checkbox"
                                  aria-label={`Marcar episódio T${season.seasonNumber}E${ep.episodeNumber} como assistido`}
                                  checked={ep.watched}
                                  disabled={!ep.isAired || !isAuthenticated || busyKey !== null}
                                  onChange={() => handleToggleEpisodeWatched(ep)}
                                  className="mt-1 h-4 w-4 shrink-0 rounded border-[var(--border)] accent-[var(--primary)] disabled:cursor-not-allowed disabled:opacity-40"
                                />

                                {/* Still or Spoiler Hidden placeholder */}
                                {ep.spoilerHidden ? (
                                  <div className="flex h-20 w-36 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-[var(--border)] bg-[var(--bg-muted)] p-2 text-center">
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
                                    className="h-20 w-36 shrink-0 rounded-xl border border-[var(--border)] object-cover"
                                  />
                                ) : null}
                              </div>

                              {/* Episode Details */}
                              <div className="min-w-0 flex-1 space-y-1.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-xs font-bold text-[var(--primary)]">
                                    E{String(ep.episodeNumber).padStart(2, '0')}
                                  </span>
                                  <h3 className="text-sm font-semibold text-[var(--text)]">
                                    {ep.name || `Episódio ${ep.episodeNumber}`}
                                  </h3>
                                  {!ep.isAired ? (
                                    <Badge className="border-amber-500/40 bg-amber-500/10 text-amber-300">
                                      Não exibido ainda
                                    </Badge>
                                  ) : null}
                                </div>

                                <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)]">
                                  {ep.airDate ? (
                                    <span>
                                      {new Date(ep.airDate).toLocaleDateString('pt-BR', {
                                        timeZone: 'UTC',
                                      })}
                                    </span>
                                  ) : null}
                                  {ep.runtimeMinutes ? (
                                    <span className="inline-flex items-center gap-1">
                                      <Clock className="h-3 w-3" aria-hidden="true" />
                                      {ep.runtimeMinutes} min
                                    </span>
                                  ) : null}
                                  {ep.tmdbRating !== null ? (
                                    <span className="inline-flex items-center gap-1 text-amber-400">
                                      <Star className="h-3 w-3 fill-amber-400" aria-hidden="true" />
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

                              {/* Episode Actions (Rating, Mark up to, Comment) */}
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
                                            `Episódios marcados até T${season.seasonNumber}E${ep.episodeNumber}.`,
                                          )
                                        }
                                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--text)] hover:border-[var(--primary)]/60 hover:text-[var(--primary)]"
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
                                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
                                    >
                                      <MessageSquare className="h-3 w-3" aria-hidden="true" />
                                      {ep.comment ? 'Editar comentário' : 'Comentário'}
                                    </button>
                                  </div>
                                </div>
                              ) : null}
                            </div>

                            {/* Existing comment display when collapsed */}
                            {!commentOpen && ep.comment ? (
                              <p className="rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text)]">
                                {ep.comment}
                              </p>
                            ) : null}

                            {/* Comment Editor */}
                            {commentOpen && isAuthenticated ? (
                              <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] p-3">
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
                                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--text)]"
                                />
                                <div className="flex justify-end gap-2">
                                  <Button
                                    variant="ghost"
                                    onClick={() =>
                                      setOpenComments((prev) => ({ ...prev, [ep.id]: false }))
                                    }
                                    className="px-2.5 py-1 text-xs"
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
                                      ).then(() =>
                                        setOpenComments((prev) => ({ ...prev, [ep.id]: false })),
                                      )
                                    }
                                    className="px-2.5 py-1 text-xs"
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
      )}
    </Card>
  );
}
