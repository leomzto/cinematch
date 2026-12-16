'use client';

import { ChevronRight, Star } from 'lucide-react';
import type { ExternalRatingItem, RatingProvider } from '@/lib/types';

export interface ExternalRatingsStripProps {
  externalRatings?: ExternalRatingItem[] | null;
  loading?: boolean;
  tmdbRating?: number | null;
  imdbRating?: number | null;
  traktRating?: number | null;
  onClick?: () => void;
  compact?: boolean;
}

const PROVIDER_LABELS: Record<RatingProvider, string> = {
  imdb: 'IMDb',
  tmdb: 'TMDb',
  trakt: 'Trakt',
  rottentomatoes: 'RT',
  metacritic: 'Metacritic',
  letterboxd: 'Letterboxd',
};

function formatDisplayScore(item: ExternalRatingItem): string {
  if (item.provider === 'imdb' || item.provider === 'letterboxd') {
    const n = typeof item.score === 'number' ? item.score : Number(item.score);
    return Number.isFinite(n) ? n.toFixed(1) : String(item.score);
  }
  if (
    item.provider === 'tmdb' ||
    item.provider === 'trakt' ||
    item.provider === 'rottentomatoes'
  ) {
    const n = typeof item.score === 'number' ? item.score : Number(item.score);
    return Number.isFinite(n) ? `${Math.round(n)}%` : String(item.score);
  }
  return String(item.score);
}

export function buildMergedRatingChips(input: {
  externalRatings?: ExternalRatingItem[] | null;
  tmdbRating?: number | null;
  imdbRating?: number | null;
  traktRating?: number | null;
}): ExternalRatingItem[] {
  const byProvider = new Map<RatingProvider, ExternalRatingItem>();

  if (typeof input.imdbRating === 'number' && input.imdbRating > 0) {
    const val = Number(input.imdbRating.toFixed(1));
    byProvider.set('imdb', { provider: 'imdb', score: val, normalizedScore10: val });
  }
  if (typeof input.tmdbRating === 'number' && input.tmdbRating > 0) {
    const pct = input.tmdbRating <= 10 ? Math.round(input.tmdbRating * 10) : Math.round(input.tmdbRating);
    byProvider.set('tmdb', {
      provider: 'tmdb',
      score: pct,
      normalizedScore10: Number((pct / 10).toFixed(1)),
    });
  }
  if (typeof input.traktRating === 'number' && input.traktRating > 0) {
    const pct = input.traktRating <= 10 ? Math.round(input.traktRating * 10) : Math.round(input.traktRating);
    byProvider.set('trakt', {
      provider: 'trakt',
      score: pct,
      normalizedScore10: Number((pct / 10).toFixed(1)),
    });
  }

  for (const item of input.externalRatings ?? []) {
    if (
      item &&
      typeof item.normalizedScore10 === 'number' &&
      Number.isFinite(item.normalizedScore10) &&
      item.normalizedScore10 > 0
    ) {
      byProvider.set(item.provider, item);
    }
  }

  const order: RatingProvider[] = [
    'imdb',
    'tmdb',
    'trakt',
    'rottentomatoes',
    'metacritic',
    'letterboxd',
  ];
  return order
    .map((provider) => byProvider.get(provider))
    .filter((entry): entry is ExternalRatingItem => Boolean(entry));
}

export function ExternalRatingsStrip({
  externalRatings,
  loading = false,
  tmdbRating,
  imdbRating,
  traktRating,
  onClick,
  compact = false,
}: ExternalRatingsStripProps) {
  const items = buildMergedRatingChips({
    externalRatings,
    tmdbRating,
    imdbRating,
    traktRating,
  });

  if (loading && items.length === 0) {
    return (
      <div
        className="flex flex-wrap items-center gap-2"
        aria-label="Carregando avaliações externas"
        aria-busy="true"
      >
        <span className="h-7 w-20 animate-pulse rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)]" />
        <span className="h-7 w-20 animate-pulse rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)]" />
        <span className="h-7 w-20 animate-pulse rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)]" />
      </div>
    );
  }

  if (items.length === 0) {
    return null;
  }

  const content = (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      {items.map((item) => (
        <span
          key={item.provider}
          className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--text)]"
        >
          {item.provider === 'imdb' ? (
            <Star className="h-3.5 w-3.5 fill-[var(--star)] text-[var(--star)]" aria-hidden="true" />
          ) : null}
          <span className="text-[var(--text-muted)]">{PROVIDER_LABELS[item.provider]}</span>
          <span>{formatDisplayScore(item)}</span>
          {item.provider === 'trakt' && typeof traktRating === 'number' && traktRating > 0 ? (
            <span className="text-[11px] font-normal text-[var(--text-muted)]">
              {traktRating.toFixed(1)}
            </span>
          ) : null}
        </span>
      ))}
      {loading ? (
        <span className="h-3 w-10 animate-pulse rounded bg-[var(--bg-elevated)]" aria-hidden="true" />
      ) : null}
      {onClick ? (
        <ChevronRight className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
      ) : null}
    </span>
  );

  if (!onClick) {
    return (
      <div
        className={`inline-flex max-w-full flex-wrap items-center rounded-[12px] border border-[var(--border)] bg-[var(--bg-muted)] ${
          compact ? 'px-2.5 py-1.5' : 'px-3.5 py-2'
        }`}
      >
        {content}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex max-w-full flex-wrap items-center rounded-[12px] border border-[var(--border)] bg-[var(--bg-muted)] text-left transition-colors hover:border-[var(--primary)]/60 hover:bg-[var(--bg-hover)] ${
        compact ? 'px-2.5 py-1.5' : 'px-3.5 py-2'
      }`}
    >
      {content}
    </button>
  );
}
