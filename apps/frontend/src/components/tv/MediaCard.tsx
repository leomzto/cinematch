'use client';

import { BookmarkCheck, Play, Star } from 'lucide-react';
import { tmdbImageUrl, type TVCatalogRailItem } from './tv-types';

interface MediaCardProps {
  item: TVCatalogRailItem;
  onSelect: (item: TVCatalogRailItem) => void;
  variant?: 'poster' | 'continue' | 'top10';
  rank?: number;
  inWatchlist?: boolean;
  compact?: boolean;
  fullWidth?: boolean;
  isLightTheme?: boolean;
  onFocusCard?: (el: HTMLButtonElement, item: TVCatalogRailItem) => void;
  onKeyDownCard?: (e: React.KeyboardEvent<HTMLButtonElement>) => void;
}

export function MediaCard({
  item,
  onSelect,
  variant = 'poster',
  rank,
  inWatchlist = false,
  compact = false,
  fullWidth = false,
  isLightTheme = false,
  onFocusCard,
  onKeyDownCard,
}: MediaCardProps) {
  const isContinue = variant === 'continue';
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

          <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-1">
            {typeof item.tmdbRating === 'number' && item.tmdbRating > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-bold text-amber-400 backdrop-blur">
                <Star className="h-3 w-3 fill-amber-400" />
                {item.tmdbRating.toFixed(1)}
              </span>
            ) : (
              <span />
            )}
            {inWatchlist && (
              <span
                title="Na Minha Lista"
                className="inline-flex items-center justify-center rounded-md bg-emerald-500/90 p-1 text-white shadow"
              >
                <BookmarkCheck className="h-3 w-3" />
              </span>
            )}
          </div>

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
    </div>
  );
}
