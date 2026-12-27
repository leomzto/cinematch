'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CalendarDays,
  Eye,
  Flame,
  Heart,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { PosterCard } from '@/components/content/PosterCard';
import { QuickActionsSheet } from '@/components/content/QuickActionsSheet';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { PageHeader } from '@/components/ui/PageHeader';
import { useOptionalAuth } from '@/context/AuthContext';
import { ApiError, getTrends } from '@/lib/api';
import type {
  ContentCardDto,
  ContentType,
  TrendContentItemDto,
  TrendsCategory,
  TrendsResponseDto,
} from '@/lib/types';

const TYPE_OPTIONS: Array<{ value: 'ALL' | ContentType; label: string }> = [
  { value: 'ALL', label: 'Todos' },
  { value: 'MOVIE', label: 'Filmes' },
  { value: 'SERIES', label: 'Séries' },
];

const CATEGORY_TABS: Array<{ value: TrendsCategory; label: string }> = [
  { value: 'ALL', label: 'Visão geral' },
  { value: 'TRENDING', label: 'Em alta' },
  { value: 'POPULAR', label: 'Mais populares' },
  { value: 'ANTICIPATED', label: 'Em Breve (Mais Aguardados)' },
  { value: 'NOW_PLAYING', label: 'Em cartaz / No ar' },
];

function TrendGrid({
  items,
  onQuickActions,
  hasActiveFilters,
  onClearFilters,
}: {
  items: TrendContentItemDto[];
  onQuickActions: (item: ContentCardDto) => void;
  hasActiveFilters?: boolean;
  onClearFilters?: () => void;
}) {
  if (items.length === 0) {
    return (
      <div className="space-y-3 rounded-[12px] border border-[var(--border)] bg-[var(--bg-elevated)] p-6 text-sm text-[var(--text-muted)]">
        <p>Nenhum título disponível nesta categoria com os filtros atuais.</p>
        {hasActiveFilters && onClearFilters ? (
          <button
            type="button"
            onClick={onClearFilters}
            className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-3.5 text-xs font-semibold text-[var(--text)] hover:border-[var(--primary)]"
          >
            Limpar filtros
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="cm-density-grid grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
      {items.map((item) => (
        <div key={item.id} className="space-y-1.5">
          <PosterCard item={item} onQuickActions={onQuickActions} />
          <div className="flex flex-wrap items-center gap-2 text-[10px] text-[var(--text-muted)]">
            {item.sources.map((src) => (
              <span
                key={src}
                className="rounded-[4px] border border-[var(--border)] bg-[var(--bg-muted)] px-1.5 py-0.5 font-semibold"
              >
                {src}
              </span>
            ))}
            {typeof item.traktWatchers === 'number' && item.traktWatchers > 0 ? (
              <span className="inline-flex items-center gap-1 text-[var(--primary)]">
                <Eye className="h-3 w-3" aria-hidden="true" />
                {item.traktWatchers} assistindo
              </span>
            ) : null}
            {typeof item.traktListCount === 'number' && item.traktListCount > 0 ? (
              <span className="inline-flex items-center gap-1 text-[var(--primary)]">
                <Heart className="h-3 w-3" aria-hidden="true" />
                {item.traktListCount} listas
              </span>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );
}

export default function TendenciasPage() {
  const auth = useOptionalAuth();
  const isAuthenticated = auth ? auth.isAuthenticated : false;
  const [typeFilter, setTypeFilter] = useState<'ALL' | ContentType>('ALL');
  const [category, setCategory] = useState<TrendsCategory>('ALL');
  const [data, setData] = useState<TrendsResponseDto | null>(null);
  const [limit, setLimit] = useState(12);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [quickActionItem, setQuickActionItem] = useState<ContentCardDto | null>(null);
  const [hiddenIds, setHiddenIds] = useState<Set<number>>(() => new Set());
  const [hideWatchedOrListed, setHideWatchedOrListed] = useState(false);
  const [highRatedOnly, setHighRatedOnly] = useState(false);

  const filterTrendItems = useCallback(
    (items: TrendContentItemDto[]) =>
      items.filter((i) => {
        if (hiddenIds.has(i.id)) return false;
        if (hideWatchedOrListed && (i.userState?.isWatched || i.userState?.inWishlist)) {
          return false;
        }
        if (highRatedOnly && (typeof i.tmdbRating !== 'number' || i.tmdbRating < 7)) {
          return false;
        }
        return true;
      }),
    [hiddenIds, hideWatchedOrListed, highRatedOnly],
  );

  const trendsSeqRef = useRef(0);

  const loadTrends = useCallback(async () => {
    const seq = ++trendsSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await getTrends({ type: typeFilter, category, limit });
      if (seq !== trendsSeqRef.current) return;
      setData(res);
    } catch (err) {
      if (seq !== trendsSeqRef.current) return;
      setError(err instanceof ApiError ? err.message : 'Não foi possível carregar as tendências.');
    } finally {
      if (seq === trendsSeqRef.current) {
        setLoading(false);
      }
    }
  }, [typeFilter, category, limit]);

  useEffect(() => {
    void loadTrends();
  }, [loadTrends]);

  const showSection = (target: TrendsCategory) => category === 'ALL' || category === target;
  const hasActiveFilters =
    typeFilter !== 'ALL' || category !== 'ALL' || hideWatchedOrListed || highRatedOnly;
  const handleClearFilters = () => {
    setTypeFilter('ALL');
    setCategory('ALL');
    setHideWatchedOrListed(false);
    setHighRatedOnly(false);
    setLimit(12);
  };

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="RADAR DA COMUNIDADE"
        title="Tendências"
        subtitle="Filmes e séries em destaque no TMDB e na comunidade Trakt, com métricas mantidas separadamente e atualização em cache."
        actions={
          <Link
            href="/calendario"
            className="inline-flex h-[40px] touch-manipulation items-center gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-4 text-xs font-semibold text-[var(--text)] hover:border-[var(--gold)]/55"
          >
            <CalendarDays className="h-4 w-4 text-[var(--gold)]" aria-hidden="true" />
            <span>Ver calendário de lançamentos</span>
          </Link>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar por formato">
          {TYPE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              aria-pressed={typeFilter === opt.value}
              onClick={() => {
                setTypeFilter(opt.value);
                setLimit(12);
              }}
              className={`touch-manipulation rounded-[6px] border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                typeFilter === opt.value
                  ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]'
                  : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              {opt.label}
            </button>
          ))}
          {isAuthenticated ? (
            <button
              type="button"
              aria-pressed={hideWatchedOrListed}
              onClick={() => setHideWatchedOrListed((prev) => !prev)}
              className={`touch-manipulation rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                hideWatchedOrListed
                  ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]'
                  : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              Ocultar assistidos/lista
            </button>
          ) : null}
          <button
            type="button"
            aria-pressed={highRatedOnly}
            onClick={() => setHighRatedOnly((prev) => !prev)}
            className={`touch-manipulation rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
              highRatedOnly
                ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            Nota ≥ 7.0
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Categorias de tendências">
          {CATEGORY_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={category === tab.value}
              onClick={() => {
                setCategory(tab.value);
                setLimit(12);
              }}
              className={`touch-manipulation rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                category === tab.value
                  ? 'bg-[var(--primary-tint)] font-semibold text-[var(--gold)]'
                  : 'text-[var(--text-muted)] hover:bg-[var(--bg-muted)] hover:text-[var(--text)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <div className="space-y-2">
          <AlertBanner variant="error" message={error} />
          <div>
            <button
              type="button"
              onClick={() => void loadTrends()}
              className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3.5 text-xs font-semibold text-[var(--text)] hover:border-[var(--primary)]"
            >
              Tentar novamente
            </button>
          </div>
        </div>
      ) : null}

      {loading && !data ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-6">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="aspect-[2/3] animate-pulse rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)]"
            />
          ))}
        </div>
      ) : null}

      {data ? (
        <div className={`space-y-10 transition-opacity ${loading ? 'opacity-60' : ''}`}>
          {showSection('TRENDING') ? (
            <section className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-2 font-display text-2xl font-medium text-[var(--text)]">
                    <Flame className="h-5 w-5 text-[var(--gold)]" aria-hidden="true" />
                    <span>{data.sections.trending.title}</span>
                  </h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    {data.sections.trending.description}
                  </p>
                </div>
                <Badge>TMDB + Trakt</Badge>
              </div>
              <TrendGrid
                items={filterTrendItems(data.sections.trending.items)}
                onQuickActions={setQuickActionItem}
                hasActiveFilters={hasActiveFilters}
                onClearFilters={handleClearFilters}
              />
            </section>
          ) : null}

          {showSection('POPULAR') ? (
            <section className="space-y-4">
              <div>
                <h2 className="flex items-center gap-2 font-display text-2xl font-medium text-[var(--text)]">
                  <TrendingUp className="h-5 w-5 text-[var(--gold)]" aria-hidden="true" />
                  <span>{data.sections.popular.title}</span>
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  {data.sections.popular.description}
                </p>
              </div>
              <TrendGrid
                items={filterTrendItems(data.sections.popular.items)}
                onQuickActions={setQuickActionItem}
                hasActiveFilters={hasActiveFilters}
                onClearFilters={handleClearFilters}
              />
            </section>
          ) : null}

          {showSection('ANTICIPATED') ? (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-2 font-display text-2xl font-medium text-[var(--text)]">
                    <Sparkles className="h-5 w-5 text-[var(--gold)]" aria-hidden="true" />
                    <span>Em Breve (Mais Aguardados)</span>
                  </h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    {data.sections.anticipated.description}
                  </p>
                </div>
                <Badge variant="primary">Em Breve</Badge>
              </div>
              <TrendGrid
                items={filterTrendItems(data.sections.anticipated.items)}
                onQuickActions={setQuickActionItem}
                hasActiveFilters={hasActiveFilters}
                onClearFilters={handleClearFilters}
              />
            </section>
          ) : null}

          {showSection('NOW_PLAYING') ? (
            <section className="space-y-4">
              <div>
                <h2 className="font-display text-2xl font-medium text-[var(--text)]">
                  {data.sections.nowPlaying.title}
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  {data.sections.nowPlaying.description}
                </p>
              </div>
              <TrendGrid
                items={filterTrendItems(data.sections.nowPlaying.items)}
                onQuickActions={setQuickActionItem}
                hasActiveFilters={hasActiveFilters}
                onClearFilters={handleClearFilters}
              />
            </section>
          ) : null}

          {(data.sections.trending.items.length >= limit ||
            data.sections.popular.items.length >= limit ||
            data.sections.anticipated.items.length >= limit ||
            data.sections.nowPlaying.items.length >= limit) &&
          limit < 48 ? (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => setLimit((prev) => Math.min(48, prev + 12))}
                className="inline-flex h-10 touch-manipulation items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] px-5 text-xs font-semibold text-[var(--text)] transition-colors hover:border-[var(--primary)] disabled:opacity-50"
              >
                {loading ? 'Carregando...' : 'Ver mais títulos'}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      <QuickActionsSheet
        open={Boolean(quickActionItem)}
        onClose={() => setQuickActionItem(null)}
        item={quickActionItem}
        isAuthenticated={isAuthenticated}
        mode="trends"
        onItemUpdated={(updated) => {
          setQuickActionItem(updated);
          setData((prev) => {
            if (!prev) return prev;
            const patchList = (list: TrendContentItemDto[]) =>
              list.map((it) =>
                it.id === updated.id
                  ? { ...it, id: updated.id, userState: updated.userState }
                  : it,
              );
            return {
              ...prev,
              sections: {
                trending: { ...prev.sections.trending, items: patchList(prev.sections.trending.items) },
                popular: { ...prev.sections.popular, items: patchList(prev.sections.popular.items) },
                anticipated: {
                  ...prev.sections.anticipated,
                  items: patchList(prev.sections.anticipated.items),
                },
                nowPlaying: {
                  ...prev.sections.nowPlaying,
                  items: patchList(prev.sections.nowPlaying.items),
                },
              },
            };
          });
        }}
        onHidden={(hiddenId) => {
          setHiddenIds((prev) => new Set(prev).add(hiddenId));
        }}
      />
    </div>
  );
}
