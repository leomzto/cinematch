'use client';

import { memo, useEffect, useMemo, useState } from 'react';
import { Bookmark, BookmarkCheck, ChevronLeft, ChevronRight, Info, Play, Star } from 'lucide-react';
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
  const [docHidden, setDocHidden] = useState(
    () => typeof document !== 'undefined' && document.hidden,
  );

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const onVisibilityChange = () => {
      setDocHidden(document.hidden);
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  useEffect(() => {
    if (candidates.length <= 1 || paused || docHidden) return;
    const timer = setInterval(() => {
      if (
        typeof document !== 'undefined' &&
        (document.hidden || document.querySelector('[role="dialog"][aria-modal="true"]'))
      ) {
        return;
      }
      setActiveIndex((prev) => (prev + 1) % candidates.length);
    }, 10_000);
    return () => clearInterval(timer);
  }, [candidates.length, paused, docHidden]);

  useEffect(() => {
    if (candidates.length > 0 && activeIndex >= candidates.length) {
      setActiveIndex(0);
    }
  }, [candidates.length, activeIndex]);

  const current = candidates[activeIndex] ?? items[0] ?? null;
  if (!current) return null;

  const backdrop = tmdbImageUrl(current.backdropPath ?? current.posterPath, 'original');
  const inWatchlist = watchlistIds.has(current.id) || Boolean(current.inWatchlist);

  return (
    <section
      data-tv-hero-banner="true"
      aria-label={`Destaque: ${current.title}`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setPaused(false);
        }
      }}
      style={{ contain: 'layout style paint' }}
      className="relative overflow-hidden rounded-2xl md:rounded-3xl border border-white/10 bg-[#050811] min-h-[320px] sm:min-h-[380px] md:min-h-[58vh] flex items-end"
    >
      {backdrop && (
        <img
          key={current.id}
          src={backdrop}
          alt={current.title}
          decoding="async"
          fetchPriority="high"
          className="absolute inset-0 h-full w-full object-cover object-center transition-opacity duration-700 animate-in fade-in"
        />
      )}

      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 ${
          isLightTheme
            ? 'bg-gradient-to-t from-slate-950 via-slate-950/65 to-slate-950/20 md:bg-gradient-to-r md:from-slate-950 md:via-slate-950/75 md:to-transparent'
            : 'bg-gradient-to-t from-[#050811] via-[#050811]/70 to-[#050811]/20 md:bg-gradient-to-r md:from-[#050811] md:via-[#050811]/75 md:to-transparent'
        }`}
      />

      <div className="relative z-10 w-full max-w-2xl p-5 sm:p-8 md:p-10 text-white">
        <div className="mb-3 flex flex-wrap items-center text-xs font-semibold text-slate-200">
          <span className="mr-2 mb-1 rounded-full bg-[#0064FF] px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-white">
            Em Destaque{candidates.length > 1 ? ` · ${(activeIndex % candidates.length) + 1}/${candidates.length}` : ''}
          </span>
          <span className="mr-2 mb-1">{current.type === 'SERIES' ? 'Série' : 'Filme'}</span>
          {current.releaseYear && <span className="mr-2 mb-1">• {current.releaseYear}</span>}
          {current.runtimeMinutes && current.type === 'MOVIE' && (
            <span className="mr-2 mb-1">
              •{' '}
              {current.runtimeMinutes >= 60
                ? `${Math.floor(current.runtimeMinutes / 60)}h ${current.runtimeMinutes % 60}m`
                : `${current.runtimeMinutes}m`}
            </span>
          )}
          {typeof current.effectiveBrAge === 'number' && (
            <span className="mr-2 mb-1 rounded border border-white/30 px-1.5 py-0.5 text-[11px] font-bold">
              {current.effectiveBrAge === 0 ? 'L' : `${current.effectiveBrAge}+`}
            </span>
          )}
          {typeof current.tmdbRating === 'number' && current.tmdbRating > 0 && (
            <span className="mr-2 mb-1 inline-flex items-center text-amber-400">
              <Star className="mr-1 h-3.5 w-3.5 fill-amber-400" aria-hidden="true" />
              {current.tmdbRating.toFixed(1)}
            </span>
          )}
          {current.hasPtBrAudio ? (
            <span className="mr-2 mb-1 rounded border border-emerald-400/40 bg-emerald-500/20 px-2 py-0.5 text-[11px] font-bold text-emerald-200">
              Dublado PT-BR
            </span>
          ) : current.hasPtBrSubtitles ? (
            <span className="mr-2 mb-1 rounded border border-sky-400/40 bg-sky-500/20 px-2 py-0.5 text-[11px] font-bold text-sky-200">
              Leg. PT-BR
            </span>
          ) : null}
          {current.genres?.slice(0, 2).map((g) => (
            <span
              key={g.id}
              className="mr-2 mb-1 rounded-full border border-white/15 bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-slate-100"
            >
              {g.name}
            </span>
          ))}
        </div>

        <h1 className="text-2xl sm:text-4xl md:text-5xl font-black uppercase tracking-tight text-white drop-shadow">
          {current.title}
        </h1>

        {current.overview && (
          <p className="mt-3 line-clamp-2 sm:line-clamp-3 text-sm sm:text-base text-slate-200/90 leading-relaxed">
            {current.overview}
          </p>
        )}

        <div data-tv-nav-row="hero" data-tv-nav-wrap="true" className="mt-5 flex flex-wrap items-center">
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
            className="mr-2.5 mb-2 inline-flex touch-manipulation items-center rounded-xl border-2 border-white bg-[#0064FF] px-4 sm:px-5 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-[#1d75ff] focus:outline-none focus:ring-2 focus:ring-white"
          >
            <Play className="mr-2 h-4 w-4 fill-white" aria-hidden="true" />
            {(current.progressSeconds ?? 0) > 30
              ? current.seasonNumber && current.episodeNumber
                ? `Continuar T${current.seasonNumber}:E${current.episodeNumber}`
                : 'Continuar'
              : 'Assistir'}
          </button>

          {onWatchTrailer && current.trailerKey !== null && (
            <button
              type="button"
              data-tv-focusable="true"
              onClick={(e) => onWatchTrailer(current, e.currentTarget)}
              className="mr-2.5 mb-2 inline-flex touch-manipulation items-center rounded-xl border border-white/25 bg-[#070B14]/90 px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-[#070B14] focus:outline-none focus:ring-2 focus:ring-white"
            >
              <Play className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Ver Trailer
            </button>
          )}

          <button
            type="button"
            data-tv-focusable="true"
            onClick={() => onDetails(current)}
            className="mr-2.5 mb-2 inline-flex touch-manipulation items-center rounded-xl border border-white/25 bg-[#070B14]/90 px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-[#070B14] focus:outline-none focus:ring-2 focus:ring-white"
          >
            <Info className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Detalhes
          </button>

          <button
            type="button"
            data-tv-focusable="true"
            aria-pressed={inWatchlist}
            onClick={() => onToggleWatchlist(current)}
            className={`mr-2.5 mb-2 inline-flex touch-manipulation items-center rounded-xl border px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-white ${
              inWatchlist
                ? 'border-emerald-400/60 bg-emerald-950/90 text-emerald-200'
                : 'border-white/25 bg-[#070B14]/90 text-white hover:bg-[#070B14]'
            }`}
          >
            {inWatchlist ? (
              <BookmarkCheck className="mr-2 h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
            ) : (
              <Bookmark className="mr-2 h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">
              {inWatchlist ? 'Na Minha Lista' : '+ Minha Lista'}
            </span>
          </button>

          {candidates.length > 1 && (
            <>
              <button
                type="button"
                data-tv-focusable="true"
                aria-label="Destaque anterior"
                title="Destaque anterior"
                onClick={() =>
                  setActiveIndex((prev) => (prev - 1 + candidates.length) % candidates.length)
                }
                className="mr-3 mb-2 inline-flex touch-manipulation items-center rounded-xl border border-white/25 bg-[#070B14]/80 px-3.5 py-3 text-sm font-semibold text-white last:mr-0 hover:bg-[#070B14]/92 focus:outline-none focus:ring-2 focus:ring-white"
              >
                <ChevronLeft className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
                <span className="sr-only">Destaque anterior</span>
              </button>
              <button
                type="button"
                data-tv-focusable="true"
                aria-label="Próximo destaque"
                title="Próximo destaque"
                onClick={() => setActiveIndex((prev) => (prev + 1) % candidates.length)}
                className="mr-3 mb-2 inline-flex touch-manipulation items-center rounded-xl border border-white/25 bg-[#070B14]/80 px-3.5 py-3 text-sm font-semibold text-white last:mr-0 hover:bg-[#070B14]/92 focus:outline-none focus:ring-2 focus:ring-white"
              >
                <ChevronRight className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
                <span className="sr-only">Próximo destaque</span>
              </button>
            </>
          )}
        </div>

        {candidates.length > 1 && (
          <div className="mt-5 flex items-center">
            {candidates.map((c, idx) => (
              <button
                key={`${c.id}-${idx}`}
                type="button"
                tabIndex={-1}
                data-tv-ignore="true"
                aria-label={`Destaque ${idx + 1}: ${c.title}`}
                aria-current={idx === activeIndex ? 'true' : undefined}
                onClick={() => setActiveIndex(idx)}
                className={`mr-2 last:mr-0 h-1.5 touch-manipulation rounded-full transition-transform duration-150 ${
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
