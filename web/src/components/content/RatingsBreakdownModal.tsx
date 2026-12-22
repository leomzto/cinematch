'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ExternalLink, Star, Trash2 } from 'lucide-react';
import { MAX_RATING_BUCKETS } from '@claquet/shared';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { PopcornRating } from '@/components/ui/PopcornRating';
import { buildMergedRatingChips } from '@/components/content/ExternalRatingsStrip';
import type { ExternalRatingItem, RatingProvider } from '@/lib/types';

export interface RatingsBreakdownModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  tmdbRating?: number | null;
  tmdbVoteCount?: number | null;
  imdbRating?: number | null;
  imdbVoteCount?: number | null;
  traktRating?: number | null;
  traktVotes?: number | null;
  externalRatings?: ExternalRatingItem[] | null;
  loadingExternalRatings?: boolean;
  userRating?: number | null;
  effectiveRating?: number | null;
  isAuthenticated?: boolean;
  saving?: boolean;
  onRate?: (next: number | null) => Promise<void> | void;
  onOpenFullReview?: () => void;
}

const PROVIDER_META: Record<
  RatingProvider,
  { label: string; barClass: string; subtitle: string; iconTone: string }
> = {
  imdb: {
    label: 'IMDb',
    barClass: 'bg-[var(--star)]',
    subtitle: 'Escala 0–10',
    iconTone: 'fill-[var(--star)] text-[var(--star)]',
  },
  tmdb: {
    label: 'TMDb',
    barClass: 'bg-[var(--primary)]',
    subtitle: 'Comunidade',
    iconTone: 'fill-[var(--star)] text-[var(--star)]',
  },
  trakt: {
    label: 'Trakt',
    barClass: 'bg-[var(--success-text)]',
    subtitle: 'Comunidade',
    iconTone: 'fill-[var(--primary)] text-[var(--primary)]',
  },
  rottentomatoes: {
    label: 'Rotten Tomatoes',
    barClass: 'bg-[var(--danger-text)]',
    subtitle: 'Tomatometer',
    iconTone: 'fill-[var(--danger-text)] text-[var(--danger-text)]',
  },
  metacritic: {
    label: 'Metacritic',
    barClass: 'bg-[var(--primary)]',
    subtitle: 'Metascore',
    iconTone: 'fill-[var(--primary)] text-[var(--primary)]',
  },
  letterboxd: {
    label: 'Letterboxd',
    barClass: 'bg-[var(--success-text)]',
    subtitle: 'Escala 0–5',
    iconTone: 'fill-[var(--success-text)] text-[var(--success-text)]',
  },
};

function formatCompactVotes(count: number | null | undefined): string | null {
  if (typeof count !== 'number' || !Number.isFinite(count) || count <= 0) {
    return null;
  }
  if (count >= 1_000_000) {
    return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (count >= 1_000) {
    return `${(count / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  }
  return String(Math.round(count));
}

function formatScoreValue(item: ExternalRatingItem): string {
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

export function RatingsBreakdownModal({
  open,
  onClose,
  title,
  tmdbRating,
  tmdbVoteCount,
  imdbRating,
  imdbVoteCount,
  traktRating,
  traktVotes,
  externalRatings,
  loadingExternalRatings = false,
  userRating,
  effectiveRating,
  isAuthenticated = false,
  saving = false,
  onRate,
  onOpenFullReview,
}: RatingsBreakdownModalProps) {
  const [draftRating, setDraftRating] = useState<number | null>(userRating ?? null);

  useEffect(() => {
    if (open) {
      setDraftRating(userRating ?? null);
    }
  }, [open, userRating]);

  const items = buildMergedRatingChips({
    externalRatings,
    tmdbRating,
    imdbRating,
    traktRating,
  }).map((item) => {
    const fallbackVotes =
      item.provider === 'tmdb'
        ? tmdbVoteCount
        : item.provider === 'imdb'
          ? imdbVoteCount
          : item.provider === 'trakt'
            ? traktVotes
            : undefined;
    return {
      ...item,
      votes: item.votes ?? fallbackVotes ?? undefined,
    };
  });

  const hasChanges = (draftRating ?? null) !== (userRating ?? null);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Avaliações"
      description={title}
      variant="sheet"
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-5">
        {loadingExternalRatings && items.length === 0 ? (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-24 animate-pulse rounded-[12px] border border-[var(--border)] bg-[var(--bg-muted)]"
              />
            ))}
          </div>
        ) : items.length > 0 ? (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {items.map((item) => {
              const meta = PROVIDER_META[item.provider];
              const votesLabel = formatCompactVotes(item.votes);
              const pctWidth = Math.min(100, Math.max(0, Math.round(item.normalizedScore10 * 10)));
              return (
                <div
                  key={item.provider}
                  className="rounded-[12px] border border-[var(--border)] bg-[var(--bg-muted)] p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      {meta.label}
                    </span>
                    <Star className={`h-3.5 w-3.5 shrink-0 ${meta.iconTone}`} aria-hidden="true" />
                  </div>
                  <p className="mt-1.5 text-2xl font-bold leading-none text-[var(--text)]">
                    {formatScoreValue(item)}
                  </p>
                  <p className="mt-1.5 text-[11px] text-[var(--text-muted)]">
                    {votesLabel ? `${votesLabel} votos` : meta.subtitle}
                  </p>
                  <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                    <div
                      className={`h-full rounded-full ${meta.barClass}`}
                      style={{ width: `${pctWidth}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="rounded-[12px] border border-[var(--border)] bg-[var(--bg-muted)] px-3.5 py-3 text-xs text-[var(--text-muted)]">
            Ainda não há avaliações externas disponíveis para este título.
          </p>
        )}

        {/* Seção Sua avaliação */}
        <div className="space-y-3 rounded-[14px] border border-[var(--border)] bg-[var(--bg)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[var(--text)]">Sua avaliação</h3>
            {effectiveRating !== null && effectiveRating !== undefined ? (
              <span className="text-xs font-semibold text-[var(--primary)]">
                Nota efetiva: {effectiveRating.toFixed(1)}/{MAX_RATING_BUCKETS}
              </span>
            ) : null}
          </div>

          {isAuthenticated ? (
            <>
              <PopcornRating
                variant="cards"
                value={draftRating}
                disabled={saving}
                onChange={(next) => setDraftRating(next)}
                label="Sua avaliação em baldes de pipoca"
              />

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="primary"
                    disabled={saving || !hasChanges || !onRate}
                    onClick={() => void onRate?.(draftRating)}
                    className="px-3.5 py-2 text-xs"
                  >
                    {saving ? 'Salvando...' : draftRating === null ? 'Remover nota' : 'Salvar nota'}
                  </Button>
                  {userRating !== null && userRating !== undefined && onRate ? (
                    <Button
                      variant="ghost"
                      disabled={saving}
                      onClick={() => {
                        setDraftRating(null);
                        void onRate(null);
                      }}
                      className="px-2.5 py-2 text-xs text-[var(--danger-text)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Limpar
                    </Button>
                  ) : null}
                </div>

                {onOpenFullReview ? (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenFullReview();
                    }}
                    className="inline-flex touch-manipulation items-center gap-1 text-xs font-semibold text-[var(--primary)] hover:underline"
                  >
                    Avaliação completa
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            </>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)] p-3 text-xs text-[var(--text-muted)]">
              <span>Entre na sua conta para avaliar com baldes de pipoca.</span>
              <Link
                href="/login"
                onClick={onClose}
                className="touch-manipulation font-semibold text-[var(--primary)] hover:underline"
              >
                Entrar
              </Link>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
