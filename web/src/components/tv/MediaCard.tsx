'use client';

import { memo, useEffect, useRef } from 'react';
import {
  BookmarkCheck,
  CalendarClock,
  CheckCircle2,
  Clock,
  Download,
  MoreVertical,
  Play,
  Popcorn,
  Star,
  ThumbsDown,
  ThumbsUp,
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
  onOpenActions?: (item: TVCatalogRailItem, triggerEl?: HTMLElement | null) => void;
  downloadBadge?: 'downloading' | 'completed' | null;
}

function formatUpcomingBadgeDate(releaseDate?: string | null, fallbackYear?: number | null): string {
  if (releaseDate) {
    const match = releaseDate.slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (match) {
      return `EM BREVE · ${match[3]}/${match[2]}/${match[1]}`;
    }
  }
  return fallbackYear ? `EM BREVE · ${fallbackYear}` : 'EM BREVE';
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
  onOpenActions,
  downloadBadge = null,
}: MediaCardProps) {
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTriggeredRef = useRef(false);
  const enterPressedOnCardRef = useRef(false);

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => () => clearLongPress(), []);

  const triggerLongPressActions = (targetEl: HTMLElement | null, delayMs = 500) => {
    clearLongPress();
    if (!onOpenActions) return;
    longPressTimerRef.current = setTimeout(() => {
      longPressTimerRef.current = null;
      longPressTriggeredRef.current = true;
      onOpenActions(item, targetEl);
    }, delayMs);
  };
  const isContinue = variant === 'continue';
  const upcomingYear = getUpcomingReleaseYear(item);
  const upcomingBadgeText =
    upcomingYear !== null ? formatUpcomingBadgeDate(item.releaseDate, upcomingYear) : null;
  const isInProgressSeries =
    item.type === 'SERIES' && (userBadge?.seriesStatus === 'IN_PROGRESS' || isContinue);
  const isCompletedSeries =
    item.type === 'SERIES' &&
    !isInProgressSeries &&
    (userBadge?.seriesStatus === 'COMPLETED' || Boolean(userBadge?.isWatched));
  const isWatchedMovie = item.type === 'MOVIE' && Boolean(userBadge?.isWatched);
  const personalRating =
    typeof userBadge?.rating === 'number' && userBadge.rating > 0 ? userBadge.rating : null;
  const hasPersonalReaction = typeof userBadge?.liked === 'boolean';
  const imageUrl = isContinue
    ? tmdbImageUrl(item.backdropPath ?? item.posterPath, 'w500')
    : tmdbImageUrl(item.posterPath ?? item.backdropPath, 'w342');

  const episodePct =
    isContinue &&
    item.durationSeconds &&
    item.durationSeconds > 0 &&
    (item.progressSeconds ?? 0) > 0
      ? Math.min(100, Math.max(2, Math.round(((item.progressSeconds ?? 0) / item.durationSeconds) * 100)))
      : 0;
  const remainingMinutes =
    isContinue &&
    item.durationSeconds &&
    item.durationSeconds > 0 &&
    typeof item.progressSeconds === 'number' &&
    item.progressSeconds >= 0
      ? Math.max(1, Math.round((item.durationSeconds - item.progressSeconds) / 60))
      : null;
  const progressPct = episodePct;
  const seriesPct =
    isContinue && item.type === 'SERIES' && typeof item.seriesCompletionPercent === 'number'
      ? Math.min(100, Math.max(0, Math.round(item.seriesCompletionPercent)))
      : null;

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
    <div className={`group/card relative h-full shrink-0 snap-start ${variant === 'top10' ? 'pl-6 sm:pl-8' : ''}`}>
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
        onPointerDown={(e) => {
          longPressTriggeredRef.current = false;
          if (e.button === 0 || e.pointerType === 'touch') {
            triggerLongPressActions(e.currentTarget);
          }
        }}
        onPointerUp={clearLongPress}
        onPointerCancel={clearLongPress}
        onPointerLeave={clearLongPress}
        onContextMenu={(e) => {
          if (onOpenActions) {
            e.preventDefault();
            clearLongPress();
            onOpenActions(item, e.currentTarget);
          }
        }}
        onBlur={() => {
          enterPressedOnCardRef.current = false;
          clearLongPress();
        }}
        onKeyDown={(e) => {
          const code = e.keyCode || e.which;
          if (e.key === 'Enter' || e.key === 'DPadCenter' || code === 13 || code === 23) {
            e.preventDefault();
            e.stopPropagation();
            enterPressedOnCardRef.current = true;
            if (!e.repeat && !longPressTimerRef.current) {
              longPressTriggeredRef.current = false;
              triggerLongPressActions(e.currentTarget, 600);
            }
            return;
          }
          onKeyDownCard?.(e);
        }}
        onKeyUp={(e) => {
          const code = e.keyCode || e.which;
          if (e.key === 'Enter' || e.key === 'DPadCenter' || code === 13 || code === 23) {
            e.preventDefault();
            e.stopPropagation();
            clearLongPress();
            if (!enterPressedOnCardRef.current) {
              return;
            }
            enterPressedOnCardRef.current = false;
            if (longPressTriggeredRef.current) {
              longPressTriggeredRef.current = false;
              return;
            }
            onSelect(item);
          }
        }}
        onClick={(e) => {
          if (longPressTriggeredRef.current) {
            longPressTriggeredRef.current = false;
            e.preventDefault();
            return;
          }
          // Evita disparo duplicado quando o clique sintético vem logo após onKeyUp de Enter/DPadCenter
          if (e.detail === 0) {
            return;
          }
          onSelect(item);
        }}
        className={`group relative block touch-manipulation overflow-hidden rounded-xl sm:rounded-2xl border text-left transition-transform duration-150 focus:scale-105 focus:z-20 focus:outline-none focus:ring-2 focus:ring-white ${widthClass} ${
          isLightTheme
            ? 'border-slate-200 bg-white text-slate-900 shadow-sm hover:shadow-xl'
            : 'border-white/10 bg-[#0d1424] text-white hover:border-white/30'
        }`}
      >
        <div
          className="relative block w-full overflow-hidden bg-slate-900"
          style={{
            width: '100%',
            height: 0,
            paddingBottom: isContinue ? '56.25%' : '150%',
          }}
        >
          {imageUrl ? (
            <img
              src={imageUrl}
              alt={item.title}
              loading="lazy"
              decoding="async"
              className="object-cover object-center"
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                objectPosition: 'center',
              }}
            />
          ) : (
            <div className="absolute inset-0 flex h-full w-full items-center justify-center p-3 text-center text-sm font-semibold text-slate-300">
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

          <div className="absolute top-2 left-2 right-2 flex items-start justify-between">
            <div className="mr-1 flex flex-col items-start">
              {typeof item.tmdbRating === 'number' && item.tmdbRating > 0 ? (
                <span className="mb-1 last:mb-0 inline-flex items-center rounded-md bg-black/85 px-1.5 py-0.5 text-[11px] font-bold text-amber-400">
                  <Star className="mr-1 h-3 w-3 fill-amber-400" />
                  {item.tmdbRating.toFixed(1)}
                </span>
              ) : null}
              {upcomingBadgeText !== null ? (
                <span className="mb-1 last:mb-0 inline-flex items-center rounded-md bg-indigo-600/90 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-white shadow">
                  <CalendarClock className="mr-1 h-2.5 w-2.5" />
                  {upcomingBadgeText}
                </span>
              ) : isWatchedMovie ? (
                <span className="mb-1 last:mb-0 inline-flex items-center rounded-md bg-emerald-600/90 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-white shadow">
                  <CheckCircle2 className="mr-1 h-2.5 w-2.5" />
                  ASSISTIDO
                </span>
              ) : isCompletedSeries ? (
                <span className="mb-1 last:mb-0 inline-flex items-center rounded-md bg-emerald-600/90 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-white shadow">
                  <CheckCircle2 className="mr-1 h-2.5 w-2.5" />
                  CONCLUÍDA
                </span>
              ) : isInProgressSeries ? (
                <span className="mb-1 last:mb-0 inline-flex items-center rounded-md bg-[#0064FF]/90 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-white shadow">
                  <Clock className="mr-1 h-2.5 w-2.5" />
                  EM PROGRESSO
                </span>
              ) : null}
              {downloadBadge && (
                <span
                  title={downloadBadge === 'completed' ? 'Baixado offline' : 'Baixando offline'}
                  className={`mb-1 last:mb-0 inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-white shadow ${
                    downloadBadge === 'completed' ? 'bg-emerald-600/90' : 'bg-sky-600/90'
                  }`}
                >
                  <Download className="mr-1 h-2.5 w-2.5" />
                  {downloadBadge === 'completed' ? 'OFFLINE' : 'BAIXANDO'}
                </span>
              )}
            </div>
            {inWatchlist && (
              <span
                title="Na Minha Lista"
                className={`inline-flex shrink-0 items-center justify-center rounded-md bg-emerald-500/90 p-1 text-white shadow ${
                  onOpenActions ? 'sm:mr-8' : ''
                }`}
              >
                <BookmarkCheck className="h-3 w-3" />
              </span>
            )}
          </div>

          {(personalRating !== null || hasPersonalReaction) && (
            <div
              className={`absolute left-2 inline-flex items-center rounded-md border border-white/15 bg-black/85 px-1.5 py-0.5 text-[10px] font-extrabold text-white ${
                isContinue ? 'bottom-2.5' : 'bottom-2'
              }`}
            >
              {personalRating !== null && (
                <span className={`inline-flex items-center text-amber-300 ${hasPersonalReaction ? 'mr-1.5' : ''}`}>
                  <Popcorn className="mr-1 h-3 w-3 text-amber-400" />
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

          {isContinue && progressPct > 0 && (
            <div className="absolute bottom-0 left-0 right-0 h-1.5 bg-white/25">
              <div
                className="h-full bg-[#0064FF] transition-all"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          )}
        </div>

        <div className="w-full p-3">
          <p className="truncate text-sm sm:text-base font-extrabold leading-snug">{item.title}</p>
          <p className="mt-1 truncate text-xs sm:text-sm font-semibold opacity-90">
            {isContinue && item.type === 'SERIES' && item.seasonNumber && item.episodeNumber
              ? episodePct > 0
                ? `T${item.seasonNumber} · E${item.episodeNumber}${remainingMinutes ? ` · Faltam ${remainingMinutes}m` : ` · ${episodePct}%`}`
                : `Próximo: T${item.seasonNumber} · E${item.episodeNumber}${seriesPct !== null ? ` · Série ${seriesPct}%` : ''}`
              : isContinue && remainingMinutes
                ? `Faltam ${remainingMinutes}m · ${progressPct}%`
                : `${item.type === 'SERIES' ? 'Série' : 'Filme'}${item.releaseYear ? ` · ${item.releaseYear}` : ''}`}
          </p>
        </div>
      </button>

      {onOpenActions && (
        <button
          type="button"
          tabIndex={-1}
          data-tv-ignore="true"
          aria-label={`Mais ações para ${item.title}`}
          title="Mais opções"
          onClick={(e) => {
            e.stopPropagation();
            onOpenActions(
              item,
              e.currentTarget.parentElement?.querySelector<HTMLElement>('[data-tv-focusable="true"]'),
            );
          }}
          className="hidden sm:flex md:opacity-0 md:group-hover/card:opacity-100 hover:opacity-100 absolute right-2 top-2 z-20 h-7 w-7 touch-manipulation items-center justify-center rounded-full border border-white/25 bg-black/75 text-white shadow-md transition hover:bg-[#0064FF]"
        >
          <MoreVertical className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
