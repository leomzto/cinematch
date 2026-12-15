'use client';

import { memo, useEffect, useMemo, useState } from 'react';
import { Bookmark, BookmarkCheck, Info, Play, Star } from 'lucide-react';
import { tmdbImageUrl, type TVCatalogRailItem } from './tv-types';

interface TVHeroBannerProps {
  items: TVCatalogRailItem[];
  onPlay: (item: TVCatalogRailItem) => void;
  onWatchTrailer?: (item: TVCatalogRailItem, triggerEl: HTMLElement | null) => void;
  onDetails: (item: TVCatalogRailItem) => void;
  onToggleWatchlist: (item: TVCatalogRailItem) => void;
  watchlistIds: Set<number>;
  isLightTheme?: boolean;
  onMoveLeftToSidebar?: () => void;
}

export const TVHeroBanner = memo(function TVHeroBanner({
  items,
  onPlay,
  onWatchTrailer,
  onDetails,
  onToggleWatchlist,
  watchlistIds,
  isLightTheme = false,
  onMoveLeftToSidebar,
}: TVHeroBannerProps) {
  const candidates = useMemo(
    () => items.filter((i) => Boolean(i.backdropPath || i.posterPath)).slice(0, 6),
    [items],
  );
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (candidates.length <= 1 || paused) return;
    const timer = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % candidates.length);
    }, 10_000);
    return () => clearInterval(timer);
  }, [candidates.length, paused]);

  const current = candidates[activeIndex] ?? items[0] ?? null;
  if (!current) return null;

  const backdrop = tmdbImageUrl(current.backdropPath ?? current.posterPath, 'original');
  const inWatchlist = watchlistIds.has(current.id) || Boolean(current.inWatchlist);

  return (
    <section
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="relative overflow-hidden rounded-2xl md:rounded-3xl border border-white/10 shadow-lg min-h-[320px] sm:min-h-[380px] md:min-h-[58vh] flex items-end"
    >
      {backdrop && (
        <img
          src={backdrop}
          alt={current.title}
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover object-center transition-opacity duration-700"
        />
      )}

      <div
        className={`absolute inset-0 ${
          isLightTheme
            ? 'bg-gradient-to-t from-slate-950 via-slate-950/65 to-slate-950/20 md:bg-gradient-to-r md:from-slate-950 md:via-slate-950/75 md:to-transparent'
            : 'bg-gradient-to-t from-[#050811] via-[#050811]/70 to-[#050811]/20 md:bg-gradient-to-r md:from-[#050811] md:via-[#050811]/75 md:to-transparent'
        }`}
      />

      <div className="relative z-10 w-full max-w-2xl p-5 sm:p-8 md:p-10 text-white">
        <div className="mb-3 flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-200">
          <span className="rounded-full bg-[#0064FF] px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-white">
            Em Destaque
          </span>
          <span>{current.type === 'SERIES' ? 'Série' : 'Filme'}</span>
          {current.releaseYear && <span>• {current.releaseYear}</span>}
          {current.runtimeMinutes && current.type === 'MOVIE' && (
            <span>• {current.runtimeMinutes} min</span>
          )}
          {typeof current.effectiveBrAge === 'number' && (
            <span className="rounded border border-white/30 px-1.5 py-0.5 text-[11px] font-bold">
              {current.effectiveBrAge === 0 ? 'L' : `${current.effectiveBrAge}+`}
            </span>
          )}
          {typeof current.tmdbRating === 'number' && current.tmdbRating > 0 && (
            <span className="inline-flex items-center gap-1 text-amber-400">
              <Star className="h-3.5 w-3.5 fill-amber-400" />
              {current.tmdbRating.toFixed(1)}
            </span>
          )}
        </div>

        <h1 className="text-2xl sm:text-4xl md:text-5xl font-black uppercase tracking-tight text-white drop-shadow">
          {current.title}
        </h1>

        {current.overview && (
          <p className="mt-3 line-clamp-2 sm:line-clamp-3 text-sm sm:text-base text-slate-200/90 leading-relaxed">
            {current.overview}
          </p>
        )}

        <div data-tv-nav-row="hero" className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            data-tv-focusable="true"
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') {
                e.preventDefault();
                onMoveLeftToSidebar?.();
              }
            }}
            onClick={() => onPlay(current)}
            className="inline-flex items-center gap-2.5 rounded-xl border-2 border-white bg-[#0064FF] px-6 py-3 text-sm sm:text-base font-bold text-white shadow-md shadow-[#0064FF]/40 transition-transform duration-150 hover:bg-[#1d75ff] focus:outline-none focus:ring-2 focus:ring-white focus:scale-105"
          >
            <Play className="h-4 w-4 sm:h-5 sm:w-5 fill-white" />
            Assistir
          </button>

          {onWatchTrailer && current.trailerKey !== null && (
            <button
              type="button"
              data-tv-focusable="true"
              onClick={(e) => onWatchTrailer(current, e.currentTarget)}
              className="inline-flex items-center gap-2 rounded-xl border border-white/25 bg-[#070B14]/80 px-4 py-3 text-sm sm:text-base font-semibold text-white transition-transform duration-150 hover:bg-[#070B14]/92 focus:outline-none focus:ring-2 focus:ring-white focus:scale-105"
            >
              <Play className="h-4 w-4" />
              Ver Trailer
            </button>
          )}

          <button
            type="button"
            data-tv-focusable="true"
            onClick={() => onDetails(current)}
            className="inline-flex items-center gap-2 rounded-xl border border-white/25 bg-[#070B14]/80 px-4 py-3 text-sm sm:text-base font-semibold text-white transition-transform duration-150 hover:bg-[#070B14]/92 focus:outline-none focus:ring-2 focus:ring-white focus:scale-105"
          >
            <Info className="h-4 w-4 sm:h-5 sm:w-5" />
            Detalhes
          </button>

          <button
            type="button"
            data-tv-focusable="true"
            onClick={() => onToggleWatchlist(current)}
            className={`inline-flex items-center gap-2 rounded-xl border px-4 py-3 text-sm sm:text-base font-semibold transition-transform duration-150 focus:outline-none focus:ring-2 focus:ring-white focus:scale-105 ${
              inWatchlist
                ? 'border-emerald-400/60 bg-emerald-950/85 text-emerald-200'
                : 'border-white/25 bg-[#070B14]/80 text-white hover:bg-[#070B14]/92'
            }`}
          >
            {inWatchlist ? (
              <BookmarkCheck className="h-4 w-4 sm:h-5 sm:w-5" />
            ) : (
              <Bookmark className="h-4 w-4 sm:h-5 sm:w-5" />
            )}
            <span className="hidden sm:inline">
              {inWatchlist ? 'Na Minha Lista' : '+ Minha Lista'}
            </span>
          </button>
        </div>

        {candidates.length > 1 && (
          <div className="mt-5 flex items-center gap-2">
            {candidates.map((c, idx) => (
              <button
                key={`${c.id}-${idx}`}
                type="button"
                aria-label={`Destaque ${idx + 1}: ${c.title}`}
                onClick={() => setActiveIndex(idx)}
                className={`h-1.5 rounded-full transition-transform duration-150 ${
                  idx === activeIndex ? 'w-7 bg-[#0064FF]' : 'w-2 bg-white/35 hover:bg-white/60'
                }`}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
});
