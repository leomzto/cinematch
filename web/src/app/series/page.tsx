'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  CheckCircle2,
  Clock,
  LayoutGrid,
  List as ListIcon,
  MoreVertical,
  PlayCircle,
  Search,
  Star,
  Tv,
  X,
} from 'lucide-react';
import { formatEpisodeCode, localizeProductionStatus } from '@claquet/shared';
import { QuickActionsSheet } from '@/components/content/QuickActionsSheet';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { BrAgeBadge } from '@/components/ui/BrAgeBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { PageHeader } from '@/components/ui/PageHeader';
import { useAuth } from '@/context/AuthContext';
import {
  ApiError,
  getSeriesList,
  getTmdbPosterUrl,
  getUpcomingSeriesEpisodes,
  updateEpisodeProgress,
  updateSeriesStatus,
} from '@/lib/api';
import { extractUiPrefsFromSettings, loadLocalUiPrefs } from '@/lib/preferences';
import {
  SERIES_STATUS_BADGE_CLASSES,
  SERIES_STATUS_LABELS,
  SERIES_STATUS_ORDER,
  SERIES_STATUS_TAB_LABELS,
  getSystemStatusReasonLabel,
} from '@/lib/series-utils';
import type {
  ContentCardDto,
  SeriesListItemDto,
  SeriesStatus,
  SeriesStatusFilter,
  SortOrder,
  UpcomingEpisodeDto,
  ViewMode,
} from '@/lib/types';

type SeriesSectionTab = 'progress' | 'upcoming';
type SeriesSortBy = 'recent' | 'title' | 'progress' | 'releaseDate' | 'remaining';

const STATUS_TABS: Array<{ id: SeriesStatusFilter; label: string }> = [
  { id: 'ALL', label: 'Todas' },
  ...SERIES_STATUS_ORDER.map((st) => ({
    id: st,
    label: SERIES_STATUS_TAB_LABELS[st],
  })),
];

const VALID_STATUS_SET = new Set<SeriesStatusFilter>([
  'ALL',
  'WANT_TO_WATCH',
  'WATCHING',
  'PAUSED',
  'COMPLETED',
  'ABANDONED',
]);

function formatUpcomingDateHeader(isoDate: string): string {
  const datePart = isoDate.slice(0, 10);
  const parsed = new Date(`${datePart}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return new Intl.DateTimeFormat('pt-BR', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(parsed);
}

function formatCountdownLabel(daysUntil: number): string {
  if (daysUntil <= 0) return 'Hoje';
  if (daysUntil === 1) return 'Amanhã';
  return `${daysUntil} dias`;
}

export default function SeriesPage() {
  const { isAuthenticated, isLoading: authLoading, settings } = useAuth();

  const [sectionTab, setSectionTab] = useState<SeriesSectionTab>('progress');
  const [statusFilter, setStatusFilter] = useState<SeriesStatusFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SeriesSortBy>('recent');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');
  const [viewMode, setViewMode] = useState<ViewMode>('GRID');
  const viewModeHydratedRef = useRef(false);
  const [timeBudgetMinutes, setTimeBudgetMinutes] = useState<null | 30 | 60 | 120>(null);
  const [marathonTargetDate, setMarathonTargetDate] = useState<string>('');

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem('claquet:series:viewMode');
      if (stored === 'LIST' || stored === 'GRID') {
        setViewMode(stored);
      }
    } catch {
      // ignore storage errors
    } finally {
      viewModeHydratedRef.current = true;
    }
  }, []);

  useEffect(() => {
    if (!viewModeHydratedRef.current) return;
    try {
      window.localStorage.setItem('claquet:series:viewMode', viewMode);
    } catch {
      // ignore storage errors
    }
  }, [viewMode]);

  const [items, setItems] = useState<SeriesListItemDto[]>([]);
  const [counts, setCounts] = useState<Record<SeriesStatus, number>>({
    WANT_TO_WATCH: 0,
    WATCHING: 0,
    PAUSED: 0,
    COMPLETED: 0,
    ABANDONED: 0,
  });
  const [upcomingEpisodes, setUpcomingEpisodes] = useState<UpcomingEpisodeDto[]>([]);
  const [loadingUpcoming, setLoadingUpcoming] = useState(false);

  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [quickActionItem, setQuickActionItem] = useState<ContentCardDto | null>(null);

  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const uiPrefs = useMemo(
    () => (settings ? extractUiPrefsFromSettings(settings) : loadLocalUiPrefs()),
    [settings],
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const rawStatus = params.get('status')?.toUpperCase() as SeriesStatusFilter | undefined;
    if (rawStatus && VALID_STATUS_SET.has(rawStatus)) {
      setStatusFilter(rawStatus);
    }
    if (params.get('tab') === 'upcoming') {
      setSectionTab('upcoming');
    }
  }, []);

  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null);

  function startLongPress(card: ContentCardDto, clientX: number, clientY: number) {
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressOriginRef.current = { x: clientX, y: clientY };
    longPressTimerRef.current = setTimeout(() => {
      longPressOriginRef.current = null;
      setQuickActionItem(card);
    }, 450);
  }

  function moveLongPress(clientX: number, clientY: number) {
    const origin = longPressOriginRef.current;
    if (!origin) return;
    if (Math.hypot(clientX - origin.x, clientY - origin.y) > 8) {
      cancelLongPress();
    }
  }

  function cancelLongPress() {
    longPressOriginRef.current = null;
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }

  useEffect(() => {
    return () => cancelLongPress();
  }, []);

  const seriesSeqRef = useRef(0);
  const [upcomingError, setUpcomingError] = useState<string | null>(null);

  const loadSeries = useCallback(async (silent = false) => {
    if (!isAuthenticated) return;
    const seq = ++seriesSeqRef.current;
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const res = await getSeriesList(statusFilter);
      if (seq !== seriesSeqRef.current) return;
      setItems(res.items);
      setCounts(res.counts);
    } catch (err) {
      if (seq !== seriesSeqRef.current) return;
      if (!silent) {
        setError(
          err instanceof ApiError ? err.message : 'Não foi possível carregar suas séries.',
        );
      }
    } finally {
      if (seq === seriesSeqRef.current && !silent) setLoading(false);
    }
  }, [isAuthenticated, statusFilter]);

  const upcomingSeqRef = useRef(0);

  const loadUpcoming = useCallback(async () => {
    if (!isAuthenticated || typeof getUpcomingSeriesEpisodes !== 'function') return;
    const seq = ++upcomingSeqRef.current;
    setLoadingUpcoming(true);
    setUpcomingError(null);
    try {
      const res = await getUpcomingSeriesEpisodes(60);
      if (seq !== upcomingSeqRef.current) return;
      setUpcomingEpisodes(res?.items ?? []);
    } catch (err) {
      if (seq !== upcomingSeqRef.current) return;
      setUpcomingError(
        err instanceof ApiError ? err.message : 'Não foi possível carregar os próximos episódios.',
      );
    } finally {
      if (seq === upcomingSeqRef.current) {
        setLoadingUpcoming(false);
      }
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated) {
      void loadSeries();
    }
  }, [isAuthenticated, loadSeries]);

  useEffect(() => {
    if (!isAuthenticated || typeof window === 'undefined') return undefined;
    let lastRefreshAt = 0;
    const refreshOnFocus = () => {
      const now = Date.now();
      if (now - lastRefreshAt < 2000) return;
      lastRefreshAt = now;
      void loadSeries(true);
      if (sectionTab === 'upcoming') {
        void loadUpcoming();
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refreshOnFocus();
      }
    };
    window.addEventListener('focus', refreshOnFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('focus', refreshOnFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [isAuthenticated, loadSeries, loadUpcoming, sectionTab]);

  useEffect(() => {
    if (isAuthenticated && sectionTab === 'upcoming') {
      void loadUpcoming();
    }
  }, [isAuthenticated, loadUpcoming, sectionTab]);

  const totalCount = useMemo(
    () => Object.values(counts).reduce((sum, n) => sum + (Number.isFinite(n) ? n : 0), 0),
    [counts],
  );

  const visibleItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const byQuery = q
      ? items.filter((item) => {
          const title = item.content.title.toLowerCase();
          const orig = (item.content.originalTitle ?? '').toLowerCase();
          return title.includes(q) || orig.includes(q);
        })
      : items;

    const filtered = timeBudgetMinutes
      ? byQuery.filter((item) => {
          const epRuntime = item.content.runtimeMinutes ?? 45;
          return epRuntime <= timeBudgetMinutes + 5;
        })
      : byQuery;

    const dir = sortOrder === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sortBy === 'title') {
        return a.content.title.localeCompare(b.content.title, 'pt-BR') * dir;
      }
      if (sortBy === 'progress') {
        return (a.completionPercent - b.completionPercent) * dir;
      }
      if (sortBy === 'remaining') {
        const aRem = Math.max(0, a.totalAiredEpisodes - a.watchedEpisodesCount);
        const bRem = Math.max(0, b.totalAiredEpisodes - b.watchedEpisodesCount);
        return (aRem - bRem) * dir;
      }
      if (sortBy === 'releaseDate') {
        const aYear = a.content.releaseDate
          ? new Date(a.content.releaseDate).getTime()
          : a.content.releaseYear
            ? Date.UTC(a.content.releaseYear, 0, 1)
            : 0;
        const bYear = b.content.releaseDate
          ? new Date(b.content.releaseDate).getTime()
          : b.content.releaseYear
            ? Date.UTC(b.content.releaseYear, 0, 1)
            : 0;
        return (aYear - bYear) * dir;
      }
      const aTime = new Date(a.lastInteractionAt).getTime();
      const bTime = new Date(b.lastInteractionAt).getTime();
      return (aTime - bTime) * dir;
    });
  }, [items, searchQuery, timeBudgetMinutes, sortBy, sortOrder]);

  const groupedUpcoming = useMemo(() => {
    const groups = new Map<string, UpcomingEpisodeDto[]>();
    const sorted = [...upcomingEpisodes].sort(
      (a, b) => new Date(a.airDate).getTime() - new Date(b.airDate).getTime(),
    );
    for (const ep of sorted) {
      const key = ep.airDate.slice(0, 10);
      const list = groups.get(key) ?? [];
      list.push(ep);
      groups.set(key, list);
    }
    return Array.from(groups.entries()).map(([dateKey, episodes]) => ({
      dateKey,
      headerLabel: formatUpcomingDateHeader(dateKey),
      episodes,
    }));
  }, [upcomingEpisodes]);

  async function handleMarkNextEpisode(item: SeriesListItemDto) {
    if (!item.nextEpisode) return;
    setBusyId(item.content.id);
    setError(null);
    setFeedback(null);
    try {
      await updateEpisodeProgress(item.content.id, item.nextEpisode.id, { watched: true });
      const epCode = formatEpisodeCode(
        item.nextEpisode.seasonNumber,
        item.nextEpisode.episodeNumber,
        uiPrefs.episodeNumberFormat,
      );
      setFeedback(`"${item.content.title}": ${epCode} marcado como assistido!`);
      await loadSeries(true);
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
      await loadSeries(true);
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
          Entre na sua conta para acompanhar episódios assistidos, progresso por temporada, próximo episódio e calendário de estreias.
        </p>
        <div className="flex justify-center gap-3">
          <Link
            href="/login"
            className="rounded-[6px] bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-[var(--primary-foreground)]"
          >
            Entrar
          </Link>
          <Link
            href="/cadastro"
            className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-4 py-2 text-sm font-medium text-[var(--text)]"
          >
            Criar conta
          </Link>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Acompanhamento"
        title="Minhas Séries"
        subtitle="Controle de status, progresso de episódios exibidos, avanço rápido e próximos lançamentos."
        className="border-b border-[var(--border-subtle)] pb-5"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {items.length > 0 ? (
              <span className="inline-flex items-center rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2 text-[12px] font-semibold text-[var(--text-muted)]">
                {items.reduce(
                  (sum, it) => sum + Math.max(0, it.totalAiredEpisodes - it.watchedEpisodesCount),
                  0,
                )}{' '}
                eps pendentes
              </span>
            ) : null}
            <Link
              href="/busca?type=SERIES"
              className="inline-flex touch-manipulation items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-2.5 text-[12px] font-medium text-[var(--text)] hover:border-[var(--primary)]/60"
            >
              Buscar novas séries
            </Link>
          </div>
        }
      />

      {/* Controle segmentado: Progresso | Em breve */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          aria-label="Alternar entre Progresso e Em breve"
          className="inline-flex rounded-[10px] border border-[var(--border)] bg-[var(--bg-elevated)] p-1"
        >
          <button
            type="button"
            aria-pressed={sectionTab === 'progress'}
            onClick={() => {
              setSectionTab('progress');
              if (typeof window !== 'undefined' && window.history?.replaceState) {
                const qs = new URLSearchParams(window.location.search);
                qs.delete('tab');
                const str = qs.toString();
                window.history.replaceState(null, '', str ? `/series?${str}` : '/series');
              }
            }}
            className={`inline-flex touch-manipulation items-center gap-1.5 rounded-[8px] px-4 py-1.5 text-[12px] font-semibold transition-colors ${
              sectionTab === 'progress'
                ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            <Tv className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Progresso</span>
          </button>
          <button
            type="button"
            aria-pressed={sectionTab === 'upcoming'}
            onClick={() => {
              setSectionTab('upcoming');
              if (typeof window !== 'undefined' && window.history?.replaceState) {
                const qs = new URLSearchParams(window.location.search);
                qs.set('tab', 'upcoming');
                window.history.replaceState(null, '', `/series?${qs.toString()}`);
              }
            }}
            className={`inline-flex touch-manipulation items-center gap-1.5 rounded-[8px] px-4 py-1.5 text-[12px] font-semibold transition-colors ${
              sectionTab === 'upcoming'
                ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Em breve</span>
          </button>
        </div>

        <span className="text-[12px] font-medium text-[var(--text-muted)]">
          {sectionTab === 'progress'
            ? `${visibleItems.length} ${visibleItems.length === 1 ? 'série' : 'séries'}`
            : `${upcomingEpisodes.length} ${upcomingEpisodes.length === 1 ? 'episódio previsto' : 'episódios previstos'}`}
        </span>
      </div>

      {error ? <AlertBanner variant="error" message={error} /> : null}
      {feedback ? <AlertBanner variant="success" message={feedback} /> : null}

      {sectionTab === 'progress' ? (
        <>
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
                  onClick={() => {
                    setStatusFilter(tab.id);
                    if (typeof window !== 'undefined' && window.history?.replaceState) {
                      const nextUrl = new URL(window.location.href);
                      if (tab.id === 'ALL') {
                        nextUrl.searchParams.delete('status');
                      } else {
                        nextUrl.searchParams.set('status', tab.id);
                      }
                      window.history.replaceState(null, '', `${nextUrl.pathname}${nextUrl.search}`);
                    }
                  }}
                  className={`inline-flex touch-manipulation items-center gap-2 rounded-[6px] border px-3.5 py-2 text-xs font-medium transition-colors ${
                    active
                      ? 'border-[var(--primary)] bg-[var(--primary)] font-semibold text-[var(--primary-foreground)]'
                      : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold ${
                      active
                        ? 'bg-[var(--primary-hover)] text-[var(--primary-foreground)]'
                        : 'bg-[var(--bg-muted)] text-[var(--text)]'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Busca interna + Ordenação + Direção + Grade/Lista */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 sm:max-w-sm">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar série na sua lista..."
                aria-label="Buscar série na sua lista"
                className="h-9 w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] pl-9 pr-8 text-xs text-[var(--text)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Limpar busca de séries"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text)]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                <span>Ordenar:</span>
                <select
                  aria-label="Ordenar séries por"
                  value={sortBy}
                  onChange={(e) => {
                    const next = e.target.value as SeriesSortBy;
                    setSortBy(next);
                    setSortOrder(next === 'title' || next === 'remaining' ? 'asc' : 'desc');
                  }}
                  className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs text-[var(--text)] focus:border-[var(--primary)] focus:outline-none"
                >
                  <option value="recent">Assistidos recentemente</option>
                  <option value="title">Título</option>
                  <option value="progress">Progresso %</option>
                  <option value="remaining">Menos episódios restantes</option>
                  <option value="releaseDate">Mais recentes</option>
                </select>
              </label>

              <button
                type="button"
                aria-label={`Direção da ordenação: ${sortOrder === 'asc' ? 'Crescente' : 'Decrescente'}`}
                title={sortOrder === 'asc' ? 'Crescente (↑)' : 'Decrescente (↓)'}
                onClick={() => setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
                className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text)] hover:border-[var(--primary)]/50"
              >
                {sortOrder === 'asc' ? (
                  <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>

              <div className="inline-flex rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] p-0.5">
                <button
                  type="button"
                  aria-label="Visualização em grade"
                  aria-pressed={viewMode === 'GRID'}
                  onClick={() => setViewMode('GRID')}
                  className={`rounded-[5px] p-1.5 ${
                    viewMode === 'GRID'
                      ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Visualização em lista"
                  aria-pressed={viewMode === 'LIST'}
                  onClick={() => setViewMode('LIST')}
                  className={`rounded-[5px] p-1.5 ${
                    viewMode === 'LIST'
                      ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <ListIcon className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          {/* Planejador de Maratona & Quanto tempo tenho hoje? */}
          <Card className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Quanto tempo tenho hoje?
              </span>
              {(
                [
                  { value: null, label: 'Qualquer' },
                  { value: 30, label: '30m' },
                  { value: 60, label: '1h' },
                  { value: 120, label: '2h' },
                ] as const
              ).map((opt) => (
                <button
                  key={String(opt.value)}
                  type="button"
                  aria-pressed={timeBudgetMinutes === opt.value}
                  onClick={() => setTimeBudgetMinutes(opt.value)}
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    timeBudgetMinutes === opt.value
                      ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]'
                      : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                <span>Meta de maratona até:</span>
                <input
                  type="date"
                  value={marathonTargetDate}
                  min={new Date().toISOString().slice(0, 10)}
                  onChange={(e) => setMarathonTargetDate(e.target.value)}
                  className="rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs text-[var(--text)] focus:border-[var(--primary)] focus:outline-none"
                />
              </label>
              {marathonTargetDate
                ? (() => {
                    const targetMs = new Date(`${marathonTargetDate}T23:59:59`).getTime();
                    const daysLeft = Math.max(1, Math.ceil((targetMs - Date.now()) / 86_400_000));
                    const remainingEps = visibleItems.reduce(
                      (acc, it) => acc + Math.max(0, it.totalAiredEpisodes - it.watchedEpisodesCount),
                      0,
                    );
                    const epsPerDay = Math.max(0, Math.ceil((remainingEps / daysLeft) * 10) / 10);
                    return (
                      <Badge className="border-[var(--primary)]/40 text-[var(--primary)]">
                        {remainingEps} eps restantes · {epsPerDay.toFixed(1)} eps/dia ({daysLeft}d)
                      </Badge>
                    );
                  })()
                : null}
            </div>
          </Card>

          {loading ? (
            <Card className="py-12 text-center text-sm text-[var(--text-muted)]">
              Carregando progresso das suas séries...
            </Card>
          ) : visibleItems.length === 0 ? (
            <Card className="space-y-3 py-12 text-center">
              <Tv className="mx-auto h-8 w-8 text-[var(--text-muted)]" aria-hidden="true" />
              <p className="text-base font-semibold text-[var(--text)]">
                {searchQuery.trim()
                  ? 'Nenhuma série encontrada para esta busca.'
                  : 'Nenhuma série nesta categoria.'}
              </p>
              <p className="text-sm text-[var(--text-muted)]">
                Explore séries na Descoberta ou na Busca e defina o status ou marque episódios assistidos.
              </p>
              <div className="flex justify-center gap-3 pt-1">
                <Link
                  href="/descoberta"
                  className="rounded-[6px] bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-[var(--primary-foreground)]"
                >
                  Ir para Descoberta
                </Link>
                <Link
                  href="/busca?type=SERIES"
                  className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-4 py-2 text-sm font-medium text-[var(--text)]"
                >
                  Buscar séries
                </Link>
              </div>
            </Card>
          ) : (
            <div className={viewMode === 'GRID' ? 'grid gap-4 lg:grid-cols-2' : 'flex flex-col gap-3'}>
              {visibleItems.map((item) => {
                const pct = Math.min(100, Math.max(0, Math.round(item.completionPercent)));
                const isBusy = busyId === item.content.id;
                const formattedNextCode = item.nextEpisode
                  ? formatEpisodeCode(
                      item.nextEpisode.seasonNumber,
                      item.nextEpisode.episodeNumber,
                      uiPrefs.episodeNumberFormat,
                    )
                  : null;
                const prodStatus = localizeProductionStatus(item.content.status);

                return (
                  <Card
                    key={item.content.id}
                    onPointerDown={(e) => startLongPress(item.content, e.clientX, e.clientY)}
                    onPointerMove={(e) => moveLongPress(e.clientX, e.clientY)}
                    onPointerUp={cancelLongPress}
                    onPointerLeave={cancelLongPress}
                    onPointerCancel={cancelLongPress}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setQuickActionItem(item.content);
                    }}
                    className={
                      viewMode === 'LIST'
                        ? 'flex flex-col gap-3 p-4 sm:flex-row sm:items-center'
                        : 'flex flex-col gap-4 p-4 sm:flex-row'
                    }
                  >
                    <Link
                      href={`/conteudo/${item.content.id}`}
                      className="shrink-0 self-center sm:self-start"
                    >
                      <img
                        src={getTmdbPosterUrl(item.content.posterPath, 'w342')}
                        alt={`Pôster de ${item.content.title}`}
                        loading="lazy"
                        decoding="async"
                        className={
                          viewMode === 'LIST'
                            ? 'h-24 w-16 rounded-[6px] border border-[var(--border)] object-cover'
                            : 'h-44 w-28 rounded-[6px] border border-[var(--border)] object-cover'
                        }
                      />
                    </Link>

                    <div className="flex min-w-0 flex-1 flex-col justify-between gap-3">
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <Link
                              href={`/conteudo/${item.content.id}`}
                              className="block truncate text-base font-bold text-[var(--text)] hover:text-[var(--primary)]"
                            >
                              {item.content.title}
                            </Link>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                              {item.content.releaseYear ? <span>{item.content.releaseYear}</span> : null}
                              <BrAgeBadge age={item.content.effectiveBrAge} />
                              {item.content.tmdbRating !== null ? (
                                <span className="inline-flex items-center gap-1 text-[var(--star)]">
                                  <Star className="h-3 w-3 fill-[var(--star)]" aria-hidden="true" />
                                  {item.content.tmdbRating.toFixed(1)}
                                </span>
                              ) : null}
                              {prodStatus !== 'Desconhecido' ? (
                                <span>· {prodStatus}</span>
                              ) : null}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge className={SERIES_STATUS_BADGE_CLASSES[item.status]}>
                              {SERIES_STATUS_LABELS[item.status]}
                            </Badge>
                            {item.statusSource === 'SYSTEM' &&
                            (item.status === 'ABANDONED' || item.status === 'PAUSED') ? (
                              <Badge variant="default">
                                {getSystemStatusReasonLabel(item.status)}
                              </Badge>
                            ) : null}
                            <button
                              type="button"
                              aria-label={`Ações rápidas para ${item.content.title}`}
                              onClick={() => setQuickActionItem(item.content)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)] hover:border-[var(--primary)]/50 hover:text-[var(--text)]"
                            >
                              <MoreVertical className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        {/* Progress Bar */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-[var(--text-muted)]">
                              {item.watchedEpisodesCount} / {item.totalAiredEpisodes} episódios exibidos
                              {item.content.runtimeMinutes &&
                              item.totalAiredEpisodes > item.watchedEpisodesCount
                                ? ` · ~${Math.max(1, Math.round(((item.totalAiredEpisodes - item.watchedEpisodesCount) * item.content.runtimeMinutes) / 60))}h restantes`
                                : ''}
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
                        {item.nextEpisode && formattedNextCode ? (
                          <div className="rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs">
                            <span className="font-semibold text-[var(--primary)]">
                              Próximo: {formattedNextCode}
                            </span>
                            <span className="sr-only">
                              {' '}
                              (T{item.nextEpisode.seasonNumber}E{item.nextEpisode.episodeNumber})
                            </span>
                            {item.nextEpisode.name ? (
                              <span className="text-[var(--text)]"> — {item.nextEpisode.name}</span>
                            ) : null}
                          </div>
                        ) : item.status === 'COMPLETED' ? (
                          <p className="inline-flex items-center gap-1.5 text-xs text-[var(--success-text)]">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Todos os episódios exibidos assistidos!
                          </p>
                        ) : null}
                      </div>

                      {/* Actions */}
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
                            className="rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--text)]"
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
        </>
      ) : (
        /* ABA EM BREVE */
        <div className="space-y-6">
          {upcomingError ? (
            <div className="space-y-3">
              <AlertBanner variant="error" message={upcomingError} />
              <Button variant="secondary" onClick={() => void loadUpcoming()}>
                Tentar novamente
              </Button>
            </div>
          ) : loadingUpcoming ? (
            <Card className="py-12 text-center text-sm text-[var(--text-muted)]">
              Carregando próximos episódios das suas séries...
            </Card>
          ) : groupedUpcoming.length === 0 ? (
            <Card className="space-y-3 py-12 text-center">
              <CalendarClock className="mx-auto h-9 w-9 text-[var(--primary)]" aria-hidden="true" />
              <h2 className="font-display text-[26px] font-medium text-[var(--text)]">
                Nenhum episódio previsto nos próximos 60 dias
              </h2>
              <p className="mx-auto max-w-md text-sm text-[var(--text-muted)]">
                Adicione séries em exibição ou marque-as como &ldquo;Assistindo&rdquo; para acompanhar aqui os dias exatos dos próximos episódios.
              </p>
              <div className="pt-2">
                <Link
                  href="/busca?type=SERIES"
                  className="inline-flex items-center gap-2 rounded-[8px] bg-[var(--primary)] px-4 py-2.5 text-xs font-bold text-[var(--primary-foreground)] hover:bg-[var(--primary-hover)]"
                >
                  <Search className="h-3.5 w-3.5" aria-hidden="true" />
                  Descobrir e acompanhar séries
                </Link>
              </div>
            </Card>
          ) : (
            <div className="space-y-6">
              {groupedUpcoming.map((group) => (
                <section key={group.dateKey} className="space-y-3">
                  <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] pb-2">
                    <span className="h-2 w-2 rounded-full bg-[var(--primary)]" aria-hidden="true" />
                    <h2 className="text-sm font-bold capitalize text-[var(--text)]">
                      {group.headerLabel}
                    </h2>
                    <Badge variant="default">
                      {group.episodes.length}{' '}
                      {group.episodes.length === 1 ? 'episódio' : 'episódios'}
                    </Badge>
                  </div>

                  <div className="grid gap-3 md:grid-cols-2">
                    {group.episodes.map((ep) => {
                      const code = formatEpisodeCode(
                        ep.seasonNumber,
                        ep.episodeNumber,
                        uiPrefs.episodeNumberFormat,
                      );
                      const countdown = formatCountdownLabel(ep.daysUntil);
                      const isImminent = ep.daysUntil <= 1;

                      return (
                        <article
                          key={ep.episodeId}
                          className="flex items-stretch justify-between gap-3 overflow-hidden rounded-[10px] border border-[var(--border)] bg-[var(--bg-elevated)] transition-colors hover:border-[var(--primary)]/45"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-3.5 p-3.5">
                            <Link href={`/conteudo/${ep.seriesId}`} className="shrink-0">
                              <img
                                src={getTmdbPosterUrl(ep.posterPath, 'w342')}
                                alt={`Pôster de ${ep.seriesTitle}`}
                                loading="lazy"
                                decoding="async"
                                className="h-20 w-14 rounded-[6px] border border-[var(--border)] object-cover"
                              />
                            </Link>

                            <div className="min-w-0 space-y-1">
                              <Link
                                href={`/conteudo/${ep.seriesId}`}
                                className="block truncate text-[15px] font-bold text-[var(--text)] hover:text-[var(--primary)]"
                              >
                                {ep.seriesTitle}
                              </Link>
                              <p className="truncate text-xs font-semibold text-[var(--primary)]">
                                {code}
                                {ep.episodeName ? (
                                  <span className="font-normal text-[var(--text)]">
                                    {' '}
                                    · {ep.episodeName}
                                  </span>
                                ) : null}
                              </p>
                              <p className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                                <Clock className="h-3 w-3" aria-hidden="true" />
                                <span>{formatUpcomingDateHeader(ep.airDate)}</span>
                              </p>
                            </div>
                          </div>

                          {/* Pílula lateral vertical de contagem regressiva */}
                          <div
                            className={`flex w-16 shrink-0 flex-col items-center justify-center border-l px-2 text-center ${
                              isImminent
                                ? 'border-[var(--primary)]/40 bg-[var(--primary-tint)] text-[var(--primary)]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-muted)] text-[var(--text-muted)]'
                            }`}
                          >
                            <span className="text-[11px] font-bold leading-tight">
                              {countdown}
                            </span>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      )}

      <QuickActionsSheet
        open={Boolean(quickActionItem)}
        onClose={() => setQuickActionItem(null)}
        item={quickActionItem}
        onItemUpdated={() => void loadSeries()}
        onHidden={() => void loadSeries()}
      />
    </div>
  );
}
