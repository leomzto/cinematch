'use client';

import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { MediaCard } from './MediaCard';
import { resolveUserBadge, type TVCatalogRailItem, type TVUserBadgesMap } from './tv-types';

interface MediaRailProps {
  id: string;
  title: string;
  subtitle?: string;
  items: TVCatalogRailItem[];
  variant?: 'poster' | 'continue' | 'top10';
  watchlistIds: Set<number>;
  userBadges?: TVUserBadgesMap;
  compact?: boolean;
  isLightTheme?: boolean;
  onSelectItem: (item: TVCatalogRailItem) => void;
  onLoadMore?: () => void;
  onFocusCard?: (el: HTMLButtonElement, item: TVCatalogRailItem) => void;
  onOpenActions?: (item: TVCatalogRailItem, triggerEl?: HTMLElement | null) => void;
}

export const MediaRail = memo(function MediaRail({
  id,
  title,
  subtitle,
  items,
  variant = 'poster',
  watchlistIds,
  userBadges,
  compact = false,
  isLightTheme = false,
  onSelectItem,
  onLoadMore,
  onFocusCard,
  onOpenActions,
}: MediaRailProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const loadedMoreRef = useRef(false);
  const [focusedPreview, setFocusedPreview] = useState<TVCatalogRailItem | null>(null);
  const itemsRef = useRef(items);
  const onLoadMoreRef = useRef(onLoadMore);
  const onFocusCardRef = useRef(onFocusCard);

  itemsRef.current = items;
  onLoadMoreRef.current = onLoadMore;
  onFocusCardRef.current = onFocusCard;

  useEffect(() => {
    loadedMoreRef.current = false;
  }, [id, items.length]);

  const handleFocusCard = useCallback((el: HTMLButtonElement, focusedItem: TVCatalogRailItem) => {
    setFocusedPreview(focusedItem);
    const list = itemsRef.current;
    const loadMore = onLoadMoreRef.current;
    if (loadMore && !loadedMoreRef.current && list.length > 0) {
      const idx = list.findIndex((it) => it.id === focusedItem.id);
      if (idx !== -1 && idx >= list.length - 3) {
        loadedMoreRef.current = true;
        loadMore();
      }
    }
    onFocusCardRef.current?.(el, focusedItem);
  }, []);

  if (items.length === 0) return null;

  const scrollByAmount = (direction: 'left' | 'right') => {
    const el = scrollerRef.current;
    if (!el) return;
    const delta = Math.round(el.clientWidth * 0.78) * (direction === 'left' ? -1 : 1);
    el.scrollLeft = Math.max(0, Math.min(el.scrollWidth - el.clientWidth, el.scrollLeft + delta));
    if (direction === 'right' && onLoadMore && !loadedMoreRef.current) {
      if (el.scrollLeft + el.clientWidth >= el.scrollWidth - 400) {
        loadedMoreRef.current = true;
        onLoadMore();
      }
    }
  };

  return (
    <section
      aria-labelledby={`rail-${id}`}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setFocusedPreview(null);
        }
      }}
      className="group/rail relative"
    >
      <div className="mb-3 flex items-end justify-between px-1">
        <div className="mr-4">
          <h2
            id={`rail-${id}`}
            className={`text-base sm:text-lg md:text-xl font-extrabold tracking-tight ${
              isLightTheme ? 'text-slate-900' : 'text-white'
            }`}
          >
            {title}
          </h2>
          {subtitle && (
            <p className={`text-xs ${isLightTheme ? 'text-slate-500' : 'text-slate-400'}`}>
              {subtitle}
            </p>
          )}
          <p
            className={`mt-1 min-h-[1.25rem] truncate text-xs font-semibold ${
              isLightTheme ? 'text-sky-700' : 'text-sky-300'
            }`}
          >
            {focusedPreview ? (
              <>
                {focusedPreview.title}
                {focusedPreview.releaseYear ? ` · ${focusedPreview.releaseYear}` : ''}
                {typeof focusedPreview.tmdbRating === 'number' && focusedPreview.tmdbRating > 0
                  ? ` · ★ ${focusedPreview.tmdbRating.toFixed(1)}`
                  : ''}
              </>
            ) : null}
          </p>
        </div>

        <div className="hidden md:flex items-center opacity-0 transition-opacity duration-150 group-hover/rail:opacity-100 group-focus-within/rail:opacity-100">
          <button
            type="button"
            tabIndex={-1}
            aria-label={`Rolar ${title} para esquerda`}
            onClick={() => scrollByAmount('left')}
            className={`mr-1.5 flex h-8 w-8 touch-manipulation items-center justify-center rounded-full border transition-transform duration-150 active:scale-95 ${
              isLightTheme
                ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                : 'border-white/15 bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label={`Rolar ${title} para direita`}
            onClick={() => scrollByAmount('right')}
            className={`flex h-8 w-8 touch-manipulation items-center justify-center rounded-full border transition-transform duration-150 active:scale-95 ${
              isLightTheme
                ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                : 'border-white/15 bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div
        ref={scrollerRef}
        data-tv-rail={id}
        data-tv-nav-row={`rail-${id}`}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (
            onLoadMore &&
            !loadedMoreRef.current &&
            el.scrollLeft + el.clientWidth >= el.scrollWidth - 320
          ) {
            loadedMoreRef.current = true;
            onLoadMore();
          }
        }}
        className="flex overflow-x-auto py-4 px-3 snap-x snap-mandatory scrollbar-none"
      >
        {items.map((item, idx) => {
          const badge = resolveUserBadge(userBadges, item);
          return (
            <div key={`${id}-${item.id}-${idx}`} className="mr-4 sm:mr-5 last:mr-0 shrink-0">
              <MediaCard
                item={item}
                variant={variant}
                rank={variant === 'top10' ? idx + 1 : undefined}
                inWatchlist={watchlistIds.has(item.id) || Boolean(item.inWatchlist) || Boolean(badge?.inWishlist)}
                userBadge={badge}
                compact={compact}
                isLightTheme={isLightTheme}
                onSelect={onSelectItem}
                onOpenActions={onOpenActions}
                onFocusCard={handleFocusCard}
              />
            </div>
          );
        })}
      </div>
    </section>
  );
});
