'use client';

import { memo } from 'react';
import {
  BookmarkCheck,
  CalendarClock,
  CheckCircle2,
  Clock,
  Play,
  Popcorn,
  Star,
  ThumbsDown,
  ThumbsUp,
  X,
} from 'lucide-react';
import {
  getUpcomingReleaseYear,
  tmdbImageUrl,
  type TVCatalogRailItem,
  type TVUserTitleBadge,
} from './tv-types';

interface MediaCardProps {
  item: TVCatalogRailItem;
  onSelect: (item: TVCatalogRailItem) => void;
  variant?: 'poster' | 'continue' | 'top10';
  rank?: number;
  inWatchlist?: boolean;
  userBadge?: TVUserTitleBadge;
  compact?: boolean;
  fullWidth?: boolean;
  isLightTheme?: boolean;
  onFocusCard?: (el: HTMLButtonElement, item: TVCatalogRailItem) => void;
  onKeyDownCard?: (e: React.KeyboardEvent<HTMLButtonElement>) => void;
  onRemoveContinue?: (item: TVCatalogRailItem) => void;
}

export const MediaCard = memo(MediaCardImpl);

function MediaCardImpl({
  item,
  onSelect,
  variant = 'poster',
  rank,
  inWatchlist = false,
  userBadge,
  compact = false,
  fullWidth = false,
  isLightTheme = false,
  onFocusCard,
  onKeyDownCard,
  onRemoveContinue,
}: MediaCardProps) {
  const isContinue = variant === 'continue';
  const upcomingYear = item.type === 'MOVIE' ? getUpcomingReleaseYear(item) : null;
  const isCompletedSeries =
    item.type === 'SERIES' &&
    (userBadge?.seriesStatus === 'COMPLETED' ||
      (Boolean(userBadge?.isWatched) && userBadge?.seriesStatus !== 'IN_PROGRESS'));
  const isInProgressSeries =
    item.type === 'SERIES' && userBadge?.seriesStatus === 'IN_PROGRESS';
  const isWatchedMovie = item.type === 'MOVIE' && Boolean(userBadge?.isWatched);
  const personalRating =
    typeof userBadge?.rating === 'number' && userBadge.rating > 0 ? userBadge.rating : null;
  const hasPersonalReaction = typeof userBadge?.liked === 'boolean';
  const imageUrl = isContinue
    ? tmdbImageUrl(item.backdropPath ?? item.posterPath, 'w500')
    : tmdbImageUrl(item.posterPath ?? item.backdropPath, 'w342');

  const progressPct =
    isContinue && item.durationSeconds && item.durationSeconds > 0
      ? Math.min(100, Math.max(2, Math.round(((item.progressSeconds ?? 0) / item.durationSeconds) * 100)))
      : 0;

  const widthClass = fullWidth
    ? 'w-full'
    : isContinue
      ? compact
        ? 'w-56 sm:w-64'
        : 'w-64 sm:w-72'
      : compact
        ? 'w-32 sm:w-36'
        : 'w-36 sm:w-44 md:w-48';

  return (
    <div className={`relative shrink-0 snap-start ${variant === 'top10' ? 'pl-6 sm:pl-8' : ''}`}>
      {variant === 'top10' && typeof rank === 'number' && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -left-1 bottom-8 z-10 select-none text-6xl sm:text-7xl font-black leading-none tracking-tighter text-[#3b82f6] drop-shadow-[0_4px_12px_rgba(0,0,0,0.9)]"
        >
          {rank}
        </span>
      )}

      <button
        type="button"
        data-tv-focusable="true"
        data-tv-card-id={item.id}
        onFocus={(e) => {
          onFocusCard?.(e.currentTarget, item);
        }}
        onKeyDown={onKeyDownCard}
        onClick={() => onSelect(item)}
        className={`group relative flex flex-col overflow-hidden rounded-xl sm:rounded-2xl border text-left transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-white focus:scale-[1.04] hover:scale-[1.03] ${widthClass} ${
          isLightTheme
            ? 'border-slate-200 bg-white text-slate-900 shadow-sm hover:shadow-xl'
            : 'border-white/10 bg-[#0d1424] text-white hover:border-white/30'
        }`}
      >
        <div
          className={`relative w-full overflow-hidden bg-slate-900 ${
            isContinue ? 'aspect-video' : 'aspect-[2/3]'
          }`}
        >
          {imageUrl ? (
            <img
              src={imageUrl}
              alt={item.title}
              loading="lazy"
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center p-3 text-center text-xs text-slate-400">
              {item.title}
            </div>
          )}

          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-80" />

          {isContinue && (
            <div className="absolute inset-0 flex items-center justify-center opacity-0 transition group-hover:opacity-100 group-focus:opacity-100">
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#0064FF] text-white shadow-lg">
                <Play className="h-5 w-5 fill-white" />
              </span>
            </div>
          )}

          <div className="absolute top-2 left-2 right-2 flex items-start justify-between gap-1">
            <div className="flex flex-col items-start gap-1">
              {typeof item.tmdbRating === 'number' && item.tmdbRating > 0 ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-black/75 px-1.5 py-0.5 text-[11px] font-bold text-amber-400 backdrop-blur">
                  <Star className="h-3 w-3 fill-amber-400" />
                  {item.tmdbRating.toFixed(1)}
                </span>
              ) : null}
              {upcomingYear !== null ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-indigo-600/90 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-white shadow">
                  <CalendarClock className="h-2.5 w-2.5" />
                  EM BREVE - {upcomingYear}
                </span>
              ) : isWatchedMovie ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-600/90 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-white shadow">
                  <CheckCircle2 className="h-2.5 w-2.5" />
                  ASSISTIDO
                </span>
              ) : isCompletedSeries ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-600/90 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-white shadow">
                  <CheckCircle2 className="h-2.5 w-2.5" />
                  CONCLUÍDA
                </span>
              ) : isInProgressSeries ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-[#0064FF]/90 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-white shadow">
                  <Clock className="h-2.5 w-2.5" />
                  EM PROGRESSO
                </span>
              ) : null}
            </div>
            {inWatchlist && (
              <span
                title="Na Minha Lista"
                className="inline-flex shrink-0 items-center justify-center rounded-md bg-emerald-500/90 p-1 text-white shadow"
              >
                <BookmarkCheck className="h-3 w-3" />
              </span>
            )}
          </div>

          {(personalRating !== null || hasPersonalReaction) && (
            <div
              className={`absolute left-2 inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-black/80 px-1.5 py-0.5 text-[10px] font-extrabold text-white backdrop-blur ${
                isContinue ? 'bottom-2.5' : 'bottom-2'
              }`}
            >
              {personalRating !== null && (
                <span className="inline-flex items-center gap-1 text-amber-300">
                  <Popcorn className="h-3 w-3 text-amber-400" />
                  {Number.isInteger(personalRating) ? personalRating : personalRating.toFixed(1)}
                </span>
              )}
              {userBadge?.liked === true && (
                <ThumbsUp className="h-3 w-3 text-emerald-400" aria-label="Gostei" />
              )}
              {userBadge?.liked === false && (
                <ThumbsDown className="h-3 w-3 text-rose-400" aria-label="Não Gostei" />
              )}
            </div>
          )}

          {isContinue && (
            <div className="absolute bottom-0 left-0 right-0 h-1.5 bg-white/25">
              <div
                className="h-full bg-[#0064FF] transition-all"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          )}
        </div>

        <div className="p-2.5 sm:p-3">
          <p className="truncate text-xs sm:text-sm font-bold">{item.title}</p>
          <p className="mt-0.5 truncate text-[11px] opacity-65">
            {isContinue && item.type === 'SERIES' && item.seasonNumber && item.episodeNumber
              ? `T${item.seasonNumber} · E${item.episodeNumber}`
              : `${item.type === 'SERIES' ? 'Série' : 'Filme'}${item.releaseYear ? ` · ${item.releaseYear}` : ''}`}
          </p>
        </div>
      </button>

      {isContinue && onRemoveContinue && (
        <button
          type="button"
          data-tv-focusable="true"
          aria-label={`Remover ${item.title} de Continuar Assistindo`}
          title="Remover de Continuar Assistindo"
          onClick={(e) => {
            e.stopPropagation();
            onRemoveContinue(item);
          }}
          className="absolute right-2 top-2 z-20 flex h-7 w-7 items-center justify-center rounded-full border border-white/25 bg-black/75 text-white shadow-md backdrop-blur transition hover:bg-rose-600 focus:outline-none focus:ring-2 focus:ring-white focus:scale-110"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
