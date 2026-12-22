'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { Check, MoreHorizontal, Star } from 'lucide-react';
import { getTmdbPosterUrl, syncTmdbContent } from '@/lib/api';
import type { ContentCardDto, LibraryItemDto } from '@/lib/types';

export function libraryItemToContentCard(item: LibraryItemDto): ContentCardDto {
  return {
    ...item.content,
    userState: {
      isWatched: item.isWatched,
      inWishlist: item.inWishlist,
      isFavorite: item.isFavorite,
      liked: item.liked,
      rating: item.rating,
      effectiveRating: item.effectiveRating,
    },
  };
}

export interface PosterCardProps {
  item: ContentCardDto;
  href?: string;
  onQuickActions: (item: ContentCardDto) => void;
  showSubtitle?: boolean;
  subtitleText?: string;
  className?: string;
}

const LONG_PRESS_MS = 450;
const MOVE_THRESHOLD_PX = 10;

export function PosterCard({
  item,
  href,
  onQuickActions,
  showSubtitle = true,
  subtitleText,
  className = '',
}: PosterCardProps) {
  const [syncing, setSyncing] = useState(false);
  const timerRef = useRef<number | null>(null);
  const startPointRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTriggeredRef = useRef(false);

  const targetHref = href ?? (item.id > 0 ? `/conteudo/${item.id}` : `/busca?q=${encodeURIComponent(item.title)}`);
  const isWatched = Boolean(item.userState?.isWatched);
  const userRating = item.userState?.rating ?? null;

  function clearTimer() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startPointRef.current = null;
  }

  useEffect(() => () => clearTimer(), []);

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    longPressTriggeredRef.current = false;
    startPointRef.current = { x: event.clientX, y: event.clientY };
    timerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(12);
      }
      onQuickActions(item);
      clearTimer();
    }, LONG_PRESS_MS);
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!startPointRef.current) return;
    const dx = Math.abs(event.clientX - startPointRef.current.x);
    const dy = Math.abs(event.clientY - startPointRef.current.y);
    if (dx > MOVE_THRESHOLD_PX || dy > MOVE_THRESHOLD_PX) {
      clearTimer();
    }
  }

  function handleContextMenu(event: MouseEvent<HTMLDivElement>) {
    event.preventDefault();
    clearTimer();
    onQuickActions(item);
  }

  async function handleLinkClick(event: MouseEvent<HTMLAnchorElement>) {
    if (longPressTriggeredRef.current) {
      event.preventDefault();
      longPressTriggeredRef.current = false;
      return;
    }
    if (!href && item.id <= 0 && item.tmdbId > 0) {
      event.preventDefault();
      if (syncing) return;
      setSyncing(true);
      try {
        const synced = await syncTmdbContent(item.type, item.tmdbId);
        window.location.assign(`/conteudo/${synced.id}`);
      } catch {
        window.location.assign(`/busca?q=${encodeURIComponent(item.title)}`);
      } finally {
        setSyncing(false);
      }
    }
  }

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={clearTimer}
      onPointerCancel={clearTimer}
      onContextMenu={handleContextMenu}
      className={`group relative select-none ${className}`}
    >
      <div className="relative aspect-[2/3] overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--bg-muted)] shadow-sm transition-all duration-200 group-hover:border-[var(--primary)]/60">
        <Link
          href={targetHref}
          onClick={handleLinkClick}
          draggable={false}
          className="block h-full w-full touch-manipulation"
        >
          <img
            src={getTmdbPosterUrl(item.posterPath, 'w342')}
            alt={`Pôster de ${item.title}`}
            loading="lazy"
            decoding="async"
            draggable={false}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        </Link>

        {/* Botão sutil de ações rápidas (desktop/acessível) */}
        <button
          type="button"
          aria-label={`Ações rápidas para ${item.title}`}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onQuickActions(item);
          }}
          className="absolute left-2 top-2 inline-flex h-7 w-7 touch-manipulation items-center justify-center rounded-full bg-[#0b101b]/75 text-white opacity-90 backdrop-blur-sm transition-opacity hover:bg-[var(--primary)] sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
        >
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        </button>

        {/* Badge superior direito: média TMDB (Moviebase 4.jpeg) */}
        {item.tmdbRating ? (
          <span className="pointer-events-none absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-[#0b101b]/80 px-2 py-0.5 text-[10px] font-bold text-white backdrop-blur-sm">
            <Star className="h-2.5 w-2.5 fill-[var(--star)] text-[var(--star)]" aria-hidden="true" />
            {item.tmdbRating.toFixed(1)}
          </span>
        ) : null}

        {/* Badges inferiores direitos: nota do usuário + visto verde (Moviebase 4.jpeg) */}
        {(isWatched || userRating !== null) ? (
          <div className="pointer-events-none absolute bottom-2 right-2 flex items-center gap-1">
            {userRating !== null ? (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--primary)] px-2 py-0.5 text-[10px] font-bold text-white shadow">
                ★ {userRating}/6
              </span>
            ) : null}
            {isWatched ? (
              <span
                aria-label="Assistido"
                className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500 text-white shadow"
              >
                <Check className="h-3 w-3" aria-hidden="true" />
              </span>
            ) : null}
          </div>
        ) : null}
      </div>

      {showSubtitle ? (
        <Link href={targetHref} onClick={handleLinkClick} className="mt-2 block touch-manipulation space-y-0.5">
          <p className="line-clamp-1 text-[13px] font-semibold text-[var(--text)] transition-colors group-hover:text-[var(--primary)]">
            {item.title}
          </p>
          <p className="truncate text-[11px] text-[var(--text-muted)]">
            {subtitleText ??
              `${item.type === 'SERIES' ? 'Série' : 'Filme'}${item.releaseYear ? ` · ${item.releaseYear}` : ''}`}
          </p>
        </Link>
      ) : null}
    </div>
  );
}
