'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, PlayCircle, Star, Tv } from 'lucide-react';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { BrAgeBadge } from '@/components/ui/BrAgeBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useAuth } from '@/context/AuthContext';
import {
  ApiError,
  getSeriesList,
  getTmdbPosterUrl,
  updateEpisodeProgress,
  updateSeriesStatus,
} from '@/lib/api';
import {
  SERIES_STATUS_BADGE_CLASSES,
  SERIES_STATUS_LABELS,
  SERIES_STATUS_ORDER,
  SERIES_STATUS_TAB_LABELS,
  getSystemStatusReasonLabel,
} from '@/lib/series-utils';
import type {
  SeriesListItemDto,
  SeriesStatus,
  SeriesStatusFilter,
} from '@/lib/types';

const STATUS_TABS: Array<{ id: SeriesStatusFilter; label: string }> = [
  { id: 'ALL', label: 'Todas' },
  ...SERIES_STATUS_ORDER.map((st) => ({
    id: st,
    label: SERIES_STATUS_TAB_LABELS[st],
  })),
];

export default function SeriesPage() {
  const { isAuthenticated, isLoading: authLoading } = useAuth();

  const [statusFilter, setStatusFilter] = useState<SeriesStatusFilter>('ALL');
  const [items, setItems] = useState<SeriesListItemDto[]>([]);
  const [counts, setCounts] = useState<Record<SeriesStatus, number>>({
    WANT_TO_WATCH: 0,
    WATCHING: 0,
    PAUSED: 0,
    COMPLETED: 0,
    ABANDONED: 0,
  });
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadSeries = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    setError(null);
    try {
      const res = await getSeriesList(statusFilter);
      setItems(res.items);
      setCounts(res.counts);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível carregar suas séries.',
      );
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, statusFilter]);

  useEffect(() => {
    if (isAuthenticated) {
      void loadSeries();
    }
  }, [isAuthenticated, loadSeries]);

  const totalCount = useMemo(
    () => Object.values(counts).reduce((sum, n) => sum + (Number.isFinite(n) ? n : 0), 0),
    [counts],
  );

  async function handleMarkNextEpisode(item: SeriesListItemDto) {
    if (!item.nextEpisode) return;
    setBusyId(item.content.id);
    setError(null);
    setFeedback(null);
    try {
      await updateEpisodeProgress(item.content.id, item.nextEpisode.id, { watched: true });
      setFeedback(
        `"${item.content.title}": T${item.nextEpisode.seasonNumber}E${item.nextEpisode.episodeNumber} marcado como assistido!`,
      );
      await loadSeries();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível marcar o próximo episódio.',
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleStatusChange(item: SeriesListItemDto, nextStatus: SeriesStatus) {
    setBusyId(item.content.id);
    setError(null);
    setFeedback(null);
    try {
      await updateSeriesStatus(item.content.id, { status: nextStatus });
      setFeedback(
        `Status de "${item.content.title}" alterado para "${SERIES_STATUS_LABELS[nextStatus]}".`,
      );
      await loadSeries();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível atualizar o status.');
    } finally {
      setBusyId(null);
    }
  }

  if (authLoading) {
    return (
      <Card className="py-12 text-center text-sm text-[var(--text-muted)]">
        Carregando séries...
      </Card>
    );
  }

  if (!isAuthenticated) {
    return (
      <Card className="mx-auto max-w-xl space-y-4 text-center">
        <Tv className="mx-auto h-10 w-10 text-[var(--primary)]" aria-hidden="true" />
        <h1 className="text-xl font-bold text-[var(--text)]">Acompanhamento de Séries</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Entre na sua conta para acompanhar episódios assistidos, progresso por temporada, próximo episódio e status automático.
        </p>
        <div className="flex justify-center gap-3">
          <Link
            href="/login"
            className="rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-[var(--primary-foreground)]"
          >
            Entrar
          </Link>
          <Link
            href="/cadastro"
            className="rounded-xl border border-[var(--border)] bg-[var(--bg-muted)] px-4 py-2 text-sm font-medium text-[var(--text)]"
          >
            Criar conta
          </Link>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 border-b border-[var(--border-subtle)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow">Acompanhamento</p>
          <h1 className="font-display mt-1 text-3xl font-semibold tracking-[-0.015em] text-[var(--text)] sm:text-4xl">
            Minhas Séries
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Controle de status, progresso de episódios exibidos e avanço rápido em 1 clique.
          </p>
        </div>
        <Link
          href="/busca"
          className="inline-flex items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-2 text-xs font-medium text-[var(--text)] hover:border-[var(--gold)]/60"
        >
          Buscar novas séries
        </Link>
      </header>

      {/* Status Filter Tabs with Live Counts */}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filtrar séries por status">
        {STATUS_TABS.map((tab) => {
          const active = statusFilter === tab.id;
          const count = tab.id === 'ALL' ? totalCount : (counts[tab.id] ?? 0);
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setStatusFilter(tab.id)}
              className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium transition-colors ${
                active
                  ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)] font-semibold'
                  : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold ${
                  active ? 'bg-black/20 text-current' : 'bg-[var(--bg-muted)] text-[var(--text)]'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {error ? <AlertBanner variant="error" message={error} /> : null}
      {feedback ? <AlertBanner variant="success" message={feedback} /> : null}

      {loading ? (
        <Card className="py-12 text-center text-sm text-[var(--text-muted)]">
          Carregando progresso das suas séries...
        </Card>
      ) : items.length === 0 ? (
        <Card className="space-y-3 py-12 text-center">
          <Tv className="mx-auto h-8 w-8 text-[var(--text-muted)]" aria-hidden="true" />
          <p className="text-base font-semibold text-[var(--text)]">
            Nenhuma série nesta categoria.
          </p>
          <p className="text-sm text-[var(--text-muted)]">
            Explore séries na Descoberta ou na Busca e defina o status ou marque episódios assistidos.
          </p>
          <div className="flex justify-center gap-3 pt-1">
            <Link
              href="/descoberta"
              className="rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-[var(--primary-foreground)]"
            >
              Ir para Descoberta
            </Link>
            <Link
              href="/busca"
              className="rounded-xl border border-[var(--border)] bg-[var(--bg-muted)] px-4 py-2 text-sm font-medium text-[var(--text)]"
            >
              Buscar séries
            </Link>
          </div>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {items.map((item) => {
            const pct = Math.min(100, Math.max(0, Math.round(item.completionPercent)));
            const isBusy = busyId === item.content.id;

            return (
              <Card key={item.content.id} className="flex flex-col gap-4 p-4 sm:flex-row">
                <Link href={`/conteudo/${item.content.id}`} className="shrink-0 self-center sm:self-start">
                  <img
                    src={getTmdbPosterUrl(item.content.posterPath, 'w342')}
                    alt={`Pôster de ${item.content.title}`}
                    className="h-44 w-28 rounded-xl border border-[var(--border)] object-cover"
                  />
                </Link>

                <div className="flex min-w-0 flex-1 flex-col justify-between gap-3">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <Link
                          href={`/conteudo/${item.content.id}`}
                          className="text-base font-bold text-[var(--text)] hover:text-[var(--primary)]"
                        >
                          {item.content.title}
                        </Link>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                          {item.content.releaseYear ? <span>{item.content.releaseYear}</span> : null}
                          <BrAgeBadge age={item.content.effectiveBrAge} />
                          {item.content.tmdbRating !== null ? (
                            <span className="inline-flex items-center gap-1 text-amber-400">
                              <Star className="h-3 w-3 fill-amber-400" aria-hidden="true" />
                              {item.content.tmdbRating.toFixed(1)}
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge className={SERIES_STATUS_BADGE_CLASSES[item.status]}>
                          {SERIES_STATUS_LABELS[item.status]}
                        </Badge>
                        {item.statusSource === 'SYSTEM' ? (
                          <Badge className="border-amber-500/40 bg-amber-500/10 text-amber-300">
                            {getSystemStatusReasonLabel(item.status)}
                          </Badge>
                        ) : null}
                      </div>
                    </div>

                    {/* Progress Bar */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[var(--text-muted)]">
                          {item.watchedEpisodesCount} / {item.totalAiredEpisodes} episódios exibidos
                        </span>
                        <span className="font-semibold text-[var(--primary)]">{pct}%</span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-muted)]">
                        <div
                          className="h-full rounded-full bg-[var(--primary)] transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    {/* Next Episode Badge */}
                    {item.nextEpisode ? (
                      <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs">
                        <span className="font-semibold text-[var(--primary)]">
                          Próximo: T{item.nextEpisode.seasonNumber}E{item.nextEpisode.episodeNumber}
                        </span>
                        {item.nextEpisode.name ? (
                          <span className="text-[var(--text)]"> — {item.nextEpisode.name}</span>
                        ) : null}
                      </div>
                    ) : item.status === 'COMPLETED' ? (
                      <p className="inline-flex items-center gap-1.5 text-xs text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Todos os episódios exibidos assistidos!
                      </p>
                    ) : null}
                  </div>

                  {/* Actions: 1-click next episode, status switcher, details link */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
                    <div className="flex flex-wrap items-center gap-2">
                      {item.nextEpisode ? (
                        <Button
                          disabled={isBusy}
                          onClick={() => void handleMarkNextEpisode(item)}
                          className="px-3 py-1.5 text-xs"
                        >
                          <PlayCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          Marcar próximo episódio
                        </Button>
                      ) : null}

                      <select
                        aria-label={`Alterar status de ${item.content.title}`}
                        disabled={isBusy}
                        value={item.status}
                        onChange={(event) =>
                          void handleStatusChange(item, event.target.value as SeriesStatus)
                        }
                        className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--text)]"
                      >
                        {SERIES_STATUS_ORDER.map((st) => (
                          <option key={st} value={st}>
                            {SERIES_STATUS_LABELS[st]}
                          </option>
                        ))}
                      </select>
                    </div>

                    <Link
                      href={`/conteudo/${item.content.id}`}
                      className="text-xs font-medium text-[var(--primary)] hover:underline"
                    >
                      Ver episódios →
                    </Link>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
