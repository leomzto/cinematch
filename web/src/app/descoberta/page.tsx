'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Bookmark,
  Check,
  Clock,
  Film,
  Filter,
  Hand,
  Heart,
  RotateCcw,
  SkipForward,
  SlidersHorizontal,
  Star,
  Tv,
  X,
} from 'lucide-react';
import { BR_AGE_SCALE, classifyRatingBucket, formatBrAgeLabel, MAX_RATING_BUCKETS } from '@claquet/shared';
import { SmartModeControl } from '@/components/smart/SmartModeControl';
import { StreamingFilterBar } from '@/components/content/StreamingFilterBar';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { BrAgeBadge } from '@/components/ui/BrAgeBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { PageHeader } from '@/components/ui/PageHeader';
import { PopcornRating } from '@/components/ui/PopcornRating';
import { useAuth } from '@/context/AuthContext';
import {
  ApiError,
  createBlock,
  getClientAccessToken,
  getDiscovery,
  getGenres,
  getProviders,
  getTmdbPosterUrl,
  swipeDiscovery,
  undoDiscovery,
  updateLibraryItem,
  updateSettings,
} from '@/lib/api';
import type {
  ContentType,
  DiscoveryItemDto,
  GenreDto,
  StreamingProviderDto,
  SwipeAction,
  UserSettingsDto,
} from '@/lib/types';

type MaxAgeFilterValue = number | 'OFF';

interface FilterState {
  genreIds: number[];
  providerIds: number[];
  yearFrom: string;
  yearTo: string;
  minRating: string;
  maxAge: MaxAgeFilterValue;
  smart: boolean;
}

const SWIPE_ENABLED_STORAGE_KEY = 'cinematch:discovery-swipe-enabled';
const UNDO_TOAST_DURATION_MS = 7500;

const SWIPE_LABELS: Record<SwipeAction, string> = {
  WATCHED_LIKED: 'Assistiu e gostou',
  WATCHED_DISLIKED: 'Assistiu e não gostou',
  WISHLIST: 'Watchlist',
  SKIP: 'Pular',
};

function computeDragIntent(x: number, y: number): SwipeAction | null {
  if (Math.abs(x) > Math.abs(y)) {
    if (x < -65) return 'WATCHED_LIKED';
    if (x > 65) return 'WATCHED_DISLIKED';
  } else {
    if (y < -65) return 'WISHLIST';
    if (y > 65) return 'SKIP';
  }
  return null;
}

export default function DescobertaPage() {
  const { isAuthenticated, isLoading: authLoading, settings, setSettingsState } = useAuth();

  const [activeType, setActiveType] = useState<ContentType>('MOVIE');
  const [genres, setGenres] = useState<GenreDto[]>([]);
  const [providers, setProviders] = useState<StreamingProviderDto[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [shortSessionOnly, setShortSessionOnly] = useState(false);

  const [filters, setFilters] = useState<FilterState>(() => ({
    genreIds: [],
    providerIds: [],
    yearFrom: '',
    yearTo: '',
    minRating: '',
    maxAge: settings?.maxCertificationMovie ?? 'OFF',
    smart: settings?.smartEnabled ?? true,
  }));
  const [settingsInitialized, setSettingsInitialized] = useState(() => Boolean(settings));

  const [deck, setDeck] = useState<DiscoveryItemDto[]>([]);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [loadingDeck, setLoadingDeck] = useState(false);
  const [swiping, setSwiping] = useState(false);
  const [undoCount, setUndoCount] = useState(0);
  const [undoToastVisible, setUndoToastVisible] = useState(false);
  const undoToastTimerRef = useRef<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [antiFatigueGenre, setAntiFatigueGenre] = useState<{ id: number; name: string } | null>(null);
  const genreStreakRef = useRef<{ genreId: number | null; count: number }>({ genreId: null, count: 0 });
  const [overviewExpanded, setOverviewExpanded] = useState(false);

  // Post-watched rating modal (RF015)
  const [ratingPromptItem, setRatingPromptItem] = useState<DiscoveryItemDto | null>(null);
  const [promptRatingValue, setPromptRatingValue] = useState<number | null>(null);

  // Visitor login prompt modal for protected actions in public preview
  const [loginPromptAction, setLoginPromptAction] = useState<string | null>(null);

  // SMART fast-config persistence state
  const [savingSmartConfig, setSavingSmartConfig] = useState(false);
  const [smartStatusMessage, setSmartStatusMessage] = useState<string | null>(null);
  const [smartErrorMessage, setSmartErrorMessage] = useState<string | null>(null);
  const [smartReloadNonce, setSmartReloadNonce] = useState(0);

  // Auto-prefetch / seamless deck continuation state
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const prefetchingRef = useRef(false);
  const filtersEpochRef = useRef(0);
  const deckEmptyRetriesRef = useRef(0);
  const deckIdsRef = useRef<Set<number>>(new Set());
  const interactedIdsRef = useRef<Set<number>>(new Set());
  const swipingRef = useRef(false);
  const inFlightSwipeRef = useRef<Promise<void> | null>(null);

  // Swipe gesture toggle (persisted per browser, available on both Mobile & PC)
  const [swipeEnabled, setSwipeEnabled] = useState(true);

  // Smooth 60fps drag gesture state (DOM transform via rAF; React re-renders only when intent threshold crosses)
  const cardRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; pointerId: number } | null>(null);
  const dragOffsetRef = useRef({ x: 0, y: 0 });
  const didDragRef = useRef(false);
  const rafIdRef = useRef<number | null>(null);
  const dragResetTimeoutRef = useRef<number | null>(null);
  const dragIntentRef = useRef<SwipeAction | null>(null);
  const [dragIntent, setDragIntent] = useState<SwipeAction | null>(null);

  const applyCardTransform = useCallback(
    (x: number, y: number, options?: { animate?: boolean; opacity?: number }) => {
      const el = cardRef.current;
      if (!el) return;
      el.style.transition = options?.animate
        ? 'transform 190ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms ease'
        : 'none';
      el.style.transform = `translate3d(${x}px, ${y}px, 0) rotate(${(x * 0.032).toFixed(2)}deg)`;
      if (options?.opacity !== undefined) {
        el.style.opacity = String(options.opacity);
      } else {
        el.style.opacity = '1';
      }
    },
    [],
  );

  const resetDragState = useCallback(
    (animate = false) => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      if (dragResetTimeoutRef.current !== null) {
        window.clearTimeout(dragResetTimeoutRef.current);
        dragResetTimeoutRef.current = null;
      }
      dragStartRef.current = null;
      dragOffsetRef.current = { x: 0, y: 0 };
      if (dragIntentRef.current !== null) {
        dragIntentRef.current = null;
        setDragIntent(null);
      }
      applyCardTransform(0, 0, { animate, opacity: 1 });
    },
    [applyCardTransform],
  );

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(SWIPE_ENABLED_STORAGE_KEY);
      if (stored === 'false') {
        setSwipeEnabled(false);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const handleToggleSwipe = useCallback(() => {
    setSwipeEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SWIPE_ENABLED_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage write errors
      }
      if (!next) {
        didDragRef.current = false;
        resetDragState(false);
      }
      return next;
    });
  }, [resetDragState]);

  useEffect(() => {
    if (!settings || settingsInitialized) return;
    const defaultMaxAge =
      activeType === 'MOVIE' ? settings.maxCertificationMovie : settings.maxCertificationSeries;
    setFilters((prev) => ({
      ...prev,
      smart: settings.smartEnabled ?? true,
      maxAge: defaultMaxAge ?? 'OFF',
    }));
    setSettingsInitialized(true);
  }, [settings, settingsInitialized, activeType]);

  // Sync maxAge default when switching MOVIE <-> SERIES if user came from settings
  const handleSwitchType = useCallback(
    (nextType: ContentType) => {
      setActiveType(nextType);
      if (settings) {
        const defaultAge =
          nextType === 'MOVIE' ? settings.maxCertificationMovie : settings.maxCertificationSeries;
        setFilters((prev) => ({
          ...prev,
          maxAge: defaultAge ?? 'OFF',
        }));
      }
    },
    [settings],
  );

  useEffect(() => {
    let active = true;
    void Promise.all([
      getGenres().catch(() => []),
      typeof getProviders === 'function' ? getProviders().catch(() => []) : Promise.resolve([]),
    ]).then(([genreList, providerList]) => {
      if (!active) return;
      setGenres(genreList);
      setProviders(providerList);
    });
    return () => {
      active = false;
    };
  }, []);

  const savedStreamingIds = useMemo(
    () => (settings?.streamingProviders ?? []).map((sp) => sp.providerId),
    [settings],
  );

  const [debouncedNumericFilters, setDebouncedNumericFilters] = useState({
    yearFrom: '',
    yearTo: '',
    minRating: '',
  });

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedNumericFilters({
        yearFrom: filters.yearFrom,
        yearTo: filters.yearTo,
        minRating: filters.minRating,
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [filters.yearFrom, filters.yearTo, filters.minRating]);

  const buildDiscoveryParams = useCallback(() => {
    const yearFromNum = debouncedNumericFilters.yearFrom.trim()
      ? Number(debouncedNumericFilters.yearFrom)
      : undefined;
    const yearToNum = debouncedNumericFilters.yearTo.trim()
      ? Number(debouncedNumericFilters.yearTo)
      : undefined;
    const minRatingNum = debouncedNumericFilters.minRating.trim()
      ? Number(debouncedNumericFilters.minRating)
      : undefined;

    return {
      type: activeType,
      genreIds: filters.genreIds.length > 0 ? filters.genreIds : undefined,
      providerIds: filters.providerIds.length > 0 ? filters.providerIds : undefined,
      yearFrom: Number.isFinite(yearFromNum) ? yearFromNum : undefined,
      yearTo: Number.isFinite(yearToNum) ? yearToNum : undefined,
      minRating: Number.isFinite(minRatingNum) ? minRatingNum : undefined,
      maxAge: filters.maxAge,
      maxRuntime: shortSessionOnly ? 100 : undefined,
      smart: isAuthenticated ? filters.smart : false,
      limit: 20,
    };
  }, [activeType, filters.genreIds, filters.providerIds, filters.maxAge, filters.smart, debouncedNumericFilters, shortSessionOnly, isAuthenticated]);

  const filterEligibleItems = useCallback((items: DiscoveryItemDto[]) => {
    return items.filter(
      (item) =>
        !interactedIdsRef.current.has(item.id) &&
        item.userState?.isWatched !== true &&
        item.userState?.inWishlist !== true,
    );
  }, []);

  const loadDeck = useCallback(async () => {
    if (authLoading) return;
    const epoch = filtersEpochRef.current;
    setLoadingDeck(true);
    setError(null);
    try {
      let res = await getDiscovery(buildDiscoveryParams());
      if (epoch !== filtersEpochRef.current) return;

      if (isAuthenticated && res.isPublicPreview) {
        await getClientAccessToken(true).catch(() => null);
        if (epoch !== filtersEpochRef.current) return;
        res = await getDiscovery(buildDiscoveryParams());
        if (epoch !== filtersEpochRef.current) return;
        if (res.isPublicPreview) {
          setDeck([]);
          setSuggestions([]);
          setHasLoadedOnce(true);
          setHasMore(false);
          setError(
            'Não foi possível validar sua sessão para filtrar títulos assistidos. Recarregue a página ou tente novamente.',
          );
          return;
        }
      }

      const eligibleItems = filterEligibleItems(res.items);
      setDeck(eligibleItems);
      setSuggestions(res.suggestions ?? []);
      setHasLoadedOnce(true);
      setHasMore(
        isAuthenticated
          ? res.items.length > 0 && (eligibleItems.length > 0 || deckEmptyRetriesRef.current < 2)
          : false,
      );
      if (eligibleItems.length > 0) {
        deckEmptyRetriesRef.current = 0;
      }
      if (isAuthenticated && typeof res.canUndo === 'boolean') {
        setUndoCount((prev) => (res.canUndo ? Math.max(prev, 1) : 0));
      } else if (!isAuthenticated) {
        setUndoCount(0);
      }
    } catch (err) {
      if (epoch !== filtersEpochRef.current) return;
      setHasLoadedOnce(true);
      setHasMore(false);
      setError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível carregar os títulos para descoberta.',
      );
    } finally {
      if (epoch === filtersEpochRef.current) {
        setLoadingDeck(false);
      }
    }
  }, [authLoading, isAuthenticated, buildDiscoveryParams, filterEligibleItems]);

  const prefetchMoreDeck = useCallback(async () => {
    if (
      authLoading ||
      !isAuthenticated ||
      prefetchingRef.current ||
      swipingRef.current ||
      !hasMore
    ) {
      return;
    }
    const epoch = filtersEpochRef.current;
    prefetchingRef.current = true;
    try {
      const res = await getDiscovery(buildDiscoveryParams());
      if (epoch !== filtersEpochRef.current) return;
      if (res.isPublicPreview) return;

      const fresh = filterEligibleItems(res.items).filter(
        (item) => !deckIdsRef.current.has(item.id),
      );
      if (fresh.length > 0) {
        deckEmptyRetriesRef.current = 0;
        setDeck((prev) => {
          const existingIds = new Set(prev.map((item) => item.id));
          const uniqueFresh = filterEligibleItems(fresh).filter(
            (item) => !existingIds.has(item.id),
          );
          return uniqueFresh.length > 0 ? [...prev, ...uniqueFresh] : prev;
        });
      }

      if (res.items.length === 0 && deckIdsRef.current.size === 0) {
        setHasMore(false);
      }
    } catch {
      // Keep current deck intact on transient background prefetch error
    } finally {
      prefetchingRef.current = false;
    }
  }, [authLoading, isAuthenticated, hasMore, buildDiscoveryParams, filterEligibleItems]);

  useEffect(() => {
    deckIdsRef.current = new Set(deck.map((item) => item.id));
  }, [deck]);

  useEffect(() => {
    if (authLoading) return;
    void smartReloadNonce;
    filtersEpochRef.current += 1;
    deckEmptyRetriesRef.current = 0;
    setHasLoadedOnce(false);
    setHasMore(isAuthenticated);
    void loadDeck();
  }, [authLoading, isAuthenticated, loadDeck, smartReloadNonce]);

  const visibleDeck = useMemo(
    () =>
      shortSessionOnly
        ? deck.filter((d) => !d.runtimeMinutes || d.runtimeMinutes <= 100)
        : deck,
    [deck, shortSessionOnly],
  );
  const topCard = visibleDeck[0] ?? null;

  // Silently top up deck while user swipes through remaining cards
  useEffect(() => {
    if (
      authLoading ||
      !isAuthenticated ||
      !hasLoadedOnce ||
      loadingDeck ||
      !hasMore ||
      swiping ||
      prefetchingRef.current
    ) {
      return;
    }
    if (visibleDeck.length > 0 && visibleDeck.length <= 5) {
      void prefetchMoreDeck();
    } else if (visibleDeck.length === 0) {
      if (deckEmptyRetriesRef.current < 2) {
        deckEmptyRetriesRef.current += 1;
        void loadDeck();
      } else {
        setHasMore(false);
      }
    }
  }, [
    authLoading,
    isAuthenticated,
    hasLoadedOnce,
    loadingDeck,
    hasMore,
    visibleDeck.length,
    swiping,
    prefetchMoreDeck,
    loadDeck,
  ]);

  const settingsMaxAge = useMemo(() => {
    if (!settings) return null;
    return activeType === 'MOVIE'
      ? (settings.maxCertificationMovie ?? null)
      : (settings.maxCertificationSeries ?? null);
  }, [settings, activeType]);

  const effectiveUiMaxAge = useMemo(() => {
    if (typeof filters.maxAge === 'number' && typeof settingsMaxAge === 'number') {
      return Math.min(filters.maxAge, settingsMaxAge);
    }
    if (typeof filters.maxAge === 'number') {
      return filters.maxAge;
    }
    return settingsMaxAge;
  }, [filters.maxAge, settingsMaxAge]);

  useEffect(() => {
    resetDragState(false);
    setOverviewExpanded(false);
  }, [topCard?.id, resetDragState]);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
      }
      if (dragResetTimeoutRef.current !== null) {
        window.clearTimeout(dragResetTimeoutRef.current);
      }
      if (undoToastTimerRef.current !== null) {
        window.clearTimeout(undoToastTimerRef.current);
      }
    };
  }, []);

  const hideUndoToast = useCallback(() => {
    if (undoToastTimerRef.current !== null) {
      window.clearTimeout(undoToastTimerRef.current);
      undoToastTimerRef.current = null;
    }
    setUndoToastVisible(false);
  }, []);

  const showUndoToast = useCallback(() => {
    if (undoToastTimerRef.current !== null) {
      window.clearTimeout(undoToastTimerRef.current);
    }
    setUndoToastVisible(true);
    undoToastTimerRef.current = window.setTimeout(() => {
      undoToastTimerRef.current = null;
      setUndoToastVisible(false);
    }, UNDO_TOAST_DURATION_MS);
  }, []);

  const handleSwipe = useCallback(
    async (action: SwipeAction) => {
      if (!topCard || swiping || swipingRef.current) return;
      if (!isAuthenticated) {
        if (action === 'SKIP') {
          const skipped = topCard;
          setDeck((prev) => prev.slice(1));
          setFeedback(`"${skipped.title}" pulado na prévia pública.`);
          resetDragState(false);
        } else {
          resetDragState(true);
          setLoginPromptAction(`marcar "${topCard.title}" como ${SWIPE_LABELS[action]}`);
        }
        return;
      }

      const current = topCard;
      const previousUndoCount = undoCount;
      interactedIdsRef.current.add(current.id);
      setError(null);
      // Optimistic UI: avança imediatamente sem bloquear o próximo cartão
      setDeck((prev) => prev.slice(1));
      setUndoCount((prev) => prev + 1);
      setFeedback(`"${current.title}" marcado como: ${SWIPE_LABELS[action]}.`);
      showUndoToast();
      resetDragState(false);

      if ((action === 'SKIP' || action === 'WATCHED_DISLIKED') && current.genres?.[0]) {
        const g = current.genres[0];
        if (genreStreakRef.current.genreId === g.id) {
          genreStreakRef.current.count += 1;
        } else {
          genreStreakRef.current = { genreId: g.id, count: 1 };
        }
        if (genreStreakRef.current.count >= 3) {
          setAntiFatigueGenre({ id: g.id, name: g.name });
        }
      } else {
        genreStreakRef.current = { genreId: null, count: 0 };
      }

      const isReleased =
        !current.releaseDate ||
        current.releaseDate.slice(0, 10) <= new Date().toISOString().slice(0, 10);
      const openedRatingPromptOptimistically = Boolean(
        settings?.promptRatingAfterWatched &&
          isReleased &&
          (action === 'WATCHED_LIKED' || action === 'WATCHED_DISLIKED'),
      );
      if (openedRatingPromptOptimistically) {
        setRatingPromptItem(current);
        setPromptRatingValue(current.userState?.rating ?? null);
      }

      const swipeEpoch = filtersEpochRef.current;
        let swipePromise: Promise<void> | null = null;
      swipePromise = (async () => {
        try {
          const res = (await swipeDiscovery({ contentId: current.id, action })) as {
            canUndo?: boolean;
            effectiveAction?: SwipeAction;
            promptRating?: boolean;
          };
          const effectiveAction = res?.effectiveAction ?? action;
          if (res?.canUndo === false) {
            setUndoCount(previousUndoCount);
            if (previousUndoCount === 0) {
              hideUndoToast();
            }
          }
          if (effectiveAction !== action) {
            setFeedback(
              effectiveAction === 'WISHLIST'
                ? `"${current.title}" ainda não foi lançado e foi adicionado à sua Watchlist.`
                : `"${current.title}" ainda não foi lançado e foi pulado.`,
            );
          }

          const shouldPromptRating =
            (res?.promptRating ?? settings?.promptRatingAfterWatched) &&
            (effectiveAction === 'WATCHED_LIKED' || effectiveAction === 'WATCHED_DISLIKED');
          if (!shouldPromptRating && openedRatingPromptOptimistically) {
            setRatingPromptItem((prev) => (prev?.id === current.id ? null : prev));
          } else if (shouldPromptRating && !openedRatingPromptOptimistically) {
            setRatingPromptItem(current);
            setPromptRatingValue(current.userState?.rating ?? null);
          }
        } catch (err) {
          // Rollback otimista em caso de erro (somente se o epoch dos filtros não mudou)
          interactedIdsRef.current.delete(current.id);
          if (swipeEpoch === filtersEpochRef.current) {
            setDeck((prev) => [current, ...prev.filter((item) => item.id !== current.id)]);
          }
          setRatingPromptItem((prev) => (prev?.id === current.id ? null : prev));
          setUndoCount((prev) => Math.max(0, prev - 1));
          hideUndoToast();
          setFeedback(null);
          setError(
            err instanceof ApiError
              ? err.message
              : 'Não foi possível registrar sua escolha. Tente novamente.',
          );
        } finally {
          if (inFlightSwipeRef.current === swipePromise) {
            inFlightSwipeRef.current = null;
          }
        }
      })();
      inFlightSwipeRef.current = swipePromise;
    },
    [
      topCard,
      swiping,
      isAuthenticated,
      undoCount,
      settings?.promptRatingAfterWatched,
      resetDragState,
      showUndoToast,
      hideUndoToast,
    ],
  );

  const handleDirectBucketRate = useCallback(
    async (score: number) => {
      if (!topCard || swiping || swipingRef.current) return;
      if (!isAuthenticated) {
        setLoginPromptAction(`avaliar "${topCard.title}"`);
        return;
      }

      const current = topCard;
      const liked = classifyRatingBucket(score);
      const previousUndoCount = undoCount;
      interactedIdsRef.current.add(current.id);
      setError(null);
      setDeck((prev) => prev.slice(1));
      setUndoCount((prev) => prev + 1);
      setFeedback(
        `"${current.title}" avaliado com ${score}/${MAX_RATING_BUCKETS} ${score === 1 ? 'balde' : 'baldes'} (${liked ? 'Assistido + Gostou' : 'Assistido + Não gostou'}).`,
      );
      showUndoToast();
      resetDragState(false);

      const swipeEpoch = filtersEpochRef.current;
      let ratePromise: Promise<void> | null = null;
      ratePromise = (async () => {
        try {
          const res = (await swipeDiscovery({
            contentId: current.id,
            action: liked ? 'WATCHED_LIKED' : 'WATCHED_DISLIKED',
            rating: score,
          } as Parameters<typeof swipeDiscovery>[0])) as {
            canUndo?: boolean;
            effectiveAction?: SwipeAction;
          };
          if (res?.canUndo === false) {
            setUndoCount(previousUndoCount);
            if (previousUndoCount === 0) {
              hideUndoToast();
            }
          }
          if (res?.effectiveAction === 'WISHLIST') {
            setFeedback(`"${current.title}" ainda não foi lançado e foi adicionado à sua Watchlist.`);
          } else if (res?.effectiveAction === 'SKIP') {
            setFeedback(`"${current.title}" ainda não foi lançado e foi pulado.`);
          }
        } catch (err) {
          interactedIdsRef.current.delete(current.id);
          if (swipeEpoch === filtersEpochRef.current) {
            setDeck((prev) => [current, ...prev.filter((item) => item.id !== current.id)]);
          }
          setUndoCount((prev) => Math.max(0, prev - 1));
          hideUndoToast();
          setFeedback(null);
          setError(
            err instanceof ApiError
              ? err.message
              : 'Não foi possível salvar sua avaliação. Tente novamente.',
          );
        } finally {
          if (inFlightSwipeRef.current === ratePromise) {
            inFlightSwipeRef.current = null;
          }
        }
      })();
      inFlightSwipeRef.current = ratePromise;
    },
    [topCard, swiping, isAuthenticated, undoCount, resetDragState, showUndoToast, hideUndoToast],
  );

  const handleUndo = useCallback(async () => {
    if (swiping || swipingRef.current || undoCount === 0) return;
    swipingRef.current = true;
    setSwiping(true);
    setError(null);
    setFeedback(null);
    try {
      if (inFlightSwipeRef.current) {
        await inFlightSwipeRef.current.catch(() => undefined);
      }
      const res = await undoDiscovery();
      const remaining = Math.max(0, undoCount - 1);
      setUndoCount(remaining);
      if (remaining > 0) {
        showUndoToast();
      } else {
        hideUndoToast();
      }
      if (res.item) {
        interactedIdsRef.current.delete(res.item.id);
        setDeck((prev) => [res.item!, ...prev.filter((item) => item.id !== res.item!.id)]);
      } else {
        await loadDeck();
      }
      setFeedback('Última ação desfeita com sucesso.');
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Não há ação recente para desfazer.',
      );
    } finally {
      swipingRef.current = false;
      setSwiping(false);
    }
  }, [swiping, undoCount, loadDeck, showUndoToast, hideUndoToast]);

  const handleQuickBlock = useCallback(async () => {
    if (!topCard || swiping || swipingRef.current) return;
    if (!isAuthenticated) {
      setLoginPromptAction(`bloquear "${topCard.title}"`);
      return;
    }
    const current = topCard;
    swipingRef.current = true;
    interactedIdsRef.current.add(current.id);
    setSwiping(true);
    setError(null);
    setFeedback(null);
    try {
      await createBlock({ target: 'CONTENT', contentId: current.id });
      setDeck((prev) => prev.slice(1));
      setFeedback(`"${current.title}" bloqueado e ocultado das suas recomendações.`);
    } catch (err) {
      interactedIdsRef.current.delete(current.id);
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível bloquear este título.',
      );
    } finally {
      swipingRef.current = false;
      setSwiping(false);
    }
  }, [topCard, swiping, isAuthenticated]);

  // Keyboard shortcuts
  useEffect(() => {
    if (ratingPromptItem || loginPromptAction || filtersOpen) return;

    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        void handleSwipe('WATCHED_LIKED');
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        void handleSwipe('WATCHED_DISLIKED');
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        void handleSwipe('WISHLIST');
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        void handleSwipe('SKIP');
      } else if (
        isAuthenticated &&
        (event.key === 'z' || event.key === 'Z') &&
        (event.ctrlKey || event.metaKey)
      ) {
        event.preventDefault();
        void handleUndo();
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isAuthenticated, ratingPromptItem, loginPromptAction, filtersOpen, handleSwipe, handleUndo]);

  function handleSavePromptRating() {
    if (!ratingPromptItem) return;
    const target = ratingPromptItem;
    const value = promptRatingValue;

    setRatingPromptItem(null);
    setError(null);
    setFeedback(
      value
        ? `Nota ${value}/${MAX_RATING_BUCKETS} ${value === 1 ? 'balde' : 'baldes'} salva para "${target.title}" (${classifyRatingBucket(value) ? 'Assistido + Gostou' : 'Assistido + Não gostou'}).`
        : `Avaliação de "${target.title}" limpa.`,
    );

    void updateLibraryItem(target.id, { rating: value }).catch((err) => {
      setFeedback(null);
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar avaliação.');
    });
  }

  const handleToggleSmart = useCallback(
    async (next: boolean) => {
      setFilters((prev) => ({ ...prev, smart: next }));
      setSmartStatusMessage(null);
      setSmartErrorMessage(null);
      setSavingSmartConfig(true);
      try {
        const updated = await updateSettings({ smartEnabled: next });
        if (settings) {
          setSettingsState?.({ ...settings, ...updated, smartEnabled: next });
        } else {
          setSettingsState?.({ ...updated, smartEnabled: next });
        }
        setSmartStatusMessage(next ? 'Modo SMART ativado.' : 'Modo SMART desativado.');
      } catch (err) {
        setSmartErrorMessage(
          err instanceof ApiError
            ? err.message
            : 'Alterado apenas nesta sessão; não foi possível salvar nas preferências.',
        );
      } finally {
        setSavingSmartConfig(false);
      }
    },
    [settings, setSettingsState],
  );

  const handleFastConfigSmart = useCallback(
    async (patch: Partial<UserSettingsDto>) => {
      setSmartStatusMessage(null);
      setSmartErrorMessage(null);
      setSavingSmartConfig(true);
      try {
        const updated = await updateSettings(patch);
        const base = settings ?? updated;
        setSettingsState?.({
          ...base,
          ...updated,
          ...patch,
        });
        setSmartStatusMessage('Preferência SMART atualizada.');
        if (filters.smart) {
          setSmartReloadNonce((prev) => prev + 1);
        }
      } catch (err) {
        setSmartErrorMessage(
          err instanceof ApiError
            ? err.message
            : 'Não foi possível salvar a configuração rápida do Modo SMART.',
        );
      } finally {
        setSavingSmartConfig(false);
      }
    },
    [settings, setSettingsState, filters.smart],
  );

  function clearAllFilters() {
    setShortSessionOnly(false);
    setFilters((prev) => ({
      ...prev,
      genreIds: [],
      providerIds: [],
      yearFrom: '',
      yearTo: '',
      minRating: '',
      maxAge: 'OFF',
    }));
  }

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (filters.genreIds.length > 0) count += 1;
    if (filters.providerIds.length > 0) count += 1;
    if (filters.yearFrom.trim() || filters.yearTo.trim()) count += 1;
    if (filters.minRating.trim()) count += 1;
    if (filters.maxAge !== 'OFF') count += 1;
    if (shortSessionOnly) count += 1;
    return count;
  }, [filters, shortSessionOnly]);

  if (authLoading) {
    return (
      <div className="mx-auto max-w-2xl py-12 text-center text-sm text-[var(--text-muted)]">
        Carregando sessão...
      </div>
    );
  }

  const compatibilityValue =
    topCard?.compatibilityPercent ?? topCard?.compatibilityScore ?? null;

  return (
    <div className="space-y-7">
      <PageHeader
        eyebrow="SIGA A SUA CURIOSIDADE"
        title="Qual história fica com você?"
        subtitle={
          swipeEnabled
            ? 'Descubra no seu ritmo. Arraste o cartão, clique no pôster para abrir a ficha ou use os botões e as setas do teclado.'
            : 'Swipe desativado. Clique no pôster para abrir a ficha completa ou use os botões e as setas do teclado.'
        }
      />

      {/* Barra de filtros Figma (Filmes / Séries / Seus gêneros / Toggle Swipe + Filtros) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div
            role="tablist"
            aria-label="Tipo de conteúdo na descoberta"
            className="inline-flex gap-2"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeType === 'MOVIE'}
              onClick={() => handleSwitchType('MOVIE')}
              className={`inline-flex h-[38px] touch-manipulation items-center gap-1.5 rounded-[6px] px-4 text-[12px] font-bold transition-colors ${
                activeType === 'MOVIE'
                  ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                  : 'bg-[var(--bg-muted)] text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              <Film className="h-3.5 w-3.5" aria-hidden="true" />
              Filmes
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeType === 'SERIES'}
              onClick={() => handleSwitchType('SERIES')}
              className={`inline-flex h-[38px] touch-manipulation items-center gap-1.5 rounded-[6px] px-4 text-[12px] font-bold transition-colors ${
                activeType === 'SERIES'
                  ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                  : 'bg-[var(--bg-muted)] text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              <Tv className="h-3.5 w-3.5" aria-hidden="true" />
              Séries
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleToggleSwipe}
            aria-pressed={swipeEnabled}
            title={
              swipeEnabled
                ? 'Desativar gesto de arrastar o cartão'
                : 'Ativar gesto de arrastar o cartão'
            }
            className={`inline-flex h-[38px] touch-manipulation items-center gap-1.5 rounded-[6px] border px-3.5 text-[12px] transition-colors ${
              swipeEnabled
                ? 'border-[var(--primary)]/40 bg-[var(--primary)]/15 font-semibold text-[var(--text)] hover:bg-[var(--primary)]/20'
                : 'border-[var(--border)] bg-[var(--bg-muted)] font-medium text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            <Hand
              className={`h-3.5 w-3.5 ${swipeEnabled ? 'text-[var(--primary)]' : 'text-[var(--text-muted)]'}`}
              aria-hidden="true"
            />
            {swipeEnabled ? 'Swipe: Ativado' : 'Swipe: Desativado'}
          </button>

          <Button
            variant="secondary"
            onClick={() => setFiltersOpen((prev) => !prev)}
            aria-expanded={filtersOpen}
            className="h-[38px] px-4 text-[12px]"
          >
            <Filter className="h-3.5 w-3.5" aria-hidden="true" />
            Filtros{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
          </Button>
          <button
            type="button"
            aria-pressed={shortSessionOnly}
            onClick={() => setShortSessionOnly((prev) => !prev)}
            className={`inline-flex h-[38px] touch-manipulation items-center gap-1.5 rounded-[6px] border px-3 text-[12px] font-semibold transition-colors ${
              shortSessionOnly
                ? 'border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--success-text)]'
                : 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            Sessão curta (≤ 100m)
          </button>
        </div>
      </div>

      {/* Visitor banner OR compact SmartModeControl */}
      {!isAuthenticated ? (
        <div className="flex flex-col gap-3 rounded-[8px] border border-[var(--gold)]/30 bg-[var(--gold-tint)] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-0.5">
            <p className="text-[13px] font-semibold text-[var(--text)]">
              Modo visitante — prévia pública de descoberta
            </p>
            <p className="text-[12px] text-[var(--text-muted)]">
              Explore e pule títulos livremente. Entre ou crie sua conta para avaliar em baldes,
              salvar listas e ativar o Modo SMART.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Link
              href="/login"
              className="rounded-[6px] bg-[var(--primary)] px-4 py-2 text-[12px] font-bold text-[var(--primary-foreground)] hover:bg-[var(--primary-hover)]"
            >
              Entrar
            </Link>
            <Link
              href="/cadastro"
              className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-2 text-[12px] font-medium text-[var(--text)]"
            >
              Criar conta
            </Link>
          </div>
        </div>
      ) : (
        <SmartModeControl
          enabled={filters.smart}
          onToggle={(next) => void handleToggleSmart(next)}
          settings={settings}
          activeType={activeType}
          onUpdateSmartSettings={handleFastConfigSmart}
          saving={savingSmartConfig}
          statusMessage={smartStatusMessage}
          errorMessage={smartErrorMessage}
          rightSlot={
            <span className="text-[11px] text-[var(--text-muted)]">
              Classificação máxima:{' '}
              <strong className="text-[var(--text)]">
                {effectiveUiMaxAge === null ? 'Desativado' : formatBrAgeLabel(effectiveUiMaxAge)}
              </strong>
            </span>
          }
        />
      )}

      {/* Filters Drawer/Panel */}
      {filtersOpen ? (
        <Card className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-[22px] font-medium text-[var(--text)]">
              Filtros combináveis
            </h2>
            <Button variant="ghost" onClick={clearAllFilters} className="px-2.5 py-1 text-xs">
              Limpar filtros
            </Button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <label htmlFor="filter-max-age" className="block text-[13px] font-medium text-[var(--text)]">
                Classificação indicativa (BR)
              </label>
              <select
                id="filter-max-age"
                value={filters.maxAge === 'OFF' ? 'OFF' : String(filters.maxAge)}
                onChange={(event) => {
                  const val = event.target.value;
                  setFilters((prev) => ({
                    ...prev,
                    maxAge: val === 'OFF' ? 'OFF' : Number(val),
                  }));
                }}
                className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-2.5 text-[13px] text-[var(--text)]"
              >
                <option value="OFF">
                  {settingsMaxAge !== null
                    ? `Padrão do perfil (Até ${formatBrAgeLabel(settingsMaxAge)})`
                    : 'Desativado (mostrar tudo)'}
                </option>
                {BR_AGE_SCALE.filter(
                  (age) => settingsMaxAge === null || age <= settingsMaxAge,
                ).map((age) => (
                  <option key={age} value={String(age)}>
                    Até {formatBrAgeLabel(age)}
                  </option>
                ))}
              </select>
            </div>

            <Input
              label="Ano inicial"
              name="yearFrom"
              type="number"
              min={1900}
              max={2035}
              placeholder="Ex.: 2000"
              value={filters.yearFrom}
              onChange={(event) => setFilters((prev) => ({ ...prev, yearFrom: event.target.value }))}
            />

            <Input
              label="Ano final"
              name="yearTo"
              type="number"
              min={1900}
              max={2035}
              placeholder="Ex.: 2026"
              value={filters.yearTo}
              onChange={(event) => setFilters((prev) => ({ ...prev, yearTo: event.target.value }))}
            />

            <Input
              label="Nota mínima TMDB (0–10)"
              name="minRating"
              type="number"
              step="0.5"
              min={0}
              max={10}
              placeholder="Ex.: 7.0"
              value={filters.minRating}
              onChange={(event) => setFilters((prev) => ({ ...prev, minRating: event.target.value }))}
            />
          </div>

          {genres.length > 0 ? (
            <div className="space-y-2">
              <span className="block text-[13px] font-medium text-[var(--text)]">Gêneros</span>
              <div className="flex flex-wrap gap-2">
                {genres.map((genre) => {
                  const selected = filters.genreIds.includes(genre.id);
                  return (
                    <button
                      key={genre.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() =>
                        setFilters((prev) => ({
                          ...prev,
                          genreIds: selected
                            ? prev.genreIds.filter((id) => id !== genre.id)
                            : [...prev.genreIds, genre.id],
                        }))
                      }
                      className={`inline-flex items-center gap-1 rounded-[5px] border px-3 py-1 text-[11px] font-semibold transition-colors ${
                        selected
                          ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--text)]'
                          : 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {selected ? <Check className="h-3 w-3 text-[var(--gold)]" aria-hidden="true" /> : null}
                      {genre.name}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {providers.length > 0 ? (
            <StreamingFilterBar
              providers={providers}
              selectedProviderIds={filters.providerIds}
              myProviderIds={savedStreamingIds}
              onChange={(nextIds) =>
                setFilters((prev) => ({
                  ...prev,
                  providerIds: nextIds,
                }))
              }
              label="Streamings disponíveis (BR)"
              compact
            />
          ) : null}
        </Card>
      ) : null}

      {error ? <AlertBanner variant="error" message={error} /> : null}
      {feedback && !(isAuthenticated && undoCount > 0 && undoToastVisible) ? (
        <AlertBanner variant="success" message={feedback} />
      ) : null}
      {antiFatigueGenre ? (
        <div className="mx-auto mb-3 flex max-w-xl items-center justify-between gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-2.5 text-xs">
          <span className="text-[var(--text-muted)]">
            Vários pulos seguidos em <strong className="text-[var(--text)]">{antiFatigueGenre.name}</strong>.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const gid = antiFatigueGenre.id;
                setDeck((prev) => prev.filter((c) => !c.genres?.some((g) => g.id === gid)));
                setAntiFatigueGenre(null);
                genreStreakRef.current = { genreId: null, count: 0 };
                setFeedback(`Títulos de ${antiFatigueGenre.name} ocultados nesta sessão.`);
              }}
              className="rounded-[6px] bg-[var(--primary)] px-3 py-1 font-semibold text-[var(--primary-foreground)]"
            >
              Pular {antiFatigueGenre.name}
            </button>
            <button
              type="button"
              onClick={() => {
                setAntiFatigueGenre(null);
                genreStreakRef.current = { genreId: null, count: 0 };
              }}
              className="text-[var(--text-muted)] hover:text-[var(--text)]"
            >
              Dispensar
            </button>
          </div>
        </div>
      ) : null}

      {/* Main 2-column Discovery Stage (Figma 03 Desktop & 13 Mobile) */}
      {loadingDeck || (!topCard && hasMore) ? (
        <div
          aria-busy="true"
          aria-label="Buscando títulos para sua fila"
          className="grid gap-6 lg:grid-cols-[360px_1fr]"
        >
          <div className="aspect-[2/3] animate-pulse rounded-[14px] border border-[var(--border)] bg-[var(--bg-elevated)]" />
          <div className="space-y-4 rounded-[14px] border border-[var(--border)] bg-[var(--bg-elevated)] p-6">
            <div className="h-7 w-2/3 animate-pulse rounded bg-[var(--bg-muted)]" />
            <div className="h-4 w-1/3 animate-pulse rounded bg-[var(--bg-muted)]" />
            <div className="h-24 w-full animate-pulse rounded bg-[var(--bg-muted)]" />
          </div>
        </div>
      ) : !topCard ? (
        <Card className="mx-auto max-w-xl space-y-5 text-center">
          <div className="space-y-2">
            <Badge>Fim da fila atual</Badge>
            <h2 className="font-display text-[28px] font-medium text-[var(--text)]">
              Nenhum título encontrado com os filtros atuais
            </h2>
            <p className="text-[13px] text-[var(--text-muted)]">
              Experimente ampliar os filtros ou aguarde alguns instantes para sincronizar novos títulos.
            </p>
          </div>

          {suggestions.length > 0 ? (
            <ul className="space-y-1.5 rounded-[7px] border border-[var(--border)] bg-[var(--bg-muted)] p-3 text-left text-xs text-[var(--text-muted)]">
              {suggestions.map((suggestion) => (
                <li key={suggestion}>• {suggestion}</li>
              ))}
            </ul>
          ) : null}

          <div className="flex flex-wrap justify-center gap-2">
            {activeFilterCount > 0 ? (
              <Button variant="primary" onClick={clearAllFilters}>
                Limpar todos os filtros
              </Button>
            ) : null}
            <Button
              variant="secondary"
              onClick={() => {
                deckEmptyRetriesRef.current = 0;
                setHasMore(true);
                void loadDeck();
              }}
            >
              Buscar novos títulos
            </Button>
          </div>
        </Card>
      ) : (
        <div className="space-y-8">
          <article
            aria-label={`Cartão de descoberta: ${topCard.title}`}
            className="grid gap-7 lg:grid-cols-[310px_1fr] lg:items-start lg:gap-10"
          >
            {/* Coluna esquerda: Pôster cinematográfico isolado para o gesto de swipe */}
            <div className="space-y-4">
              <div
                ref={cardRef}
                onDragStart={(event) => event.preventDefault()}
                onPointerDown={(event) => {
                  if (!swipeEnabled || swiping) return;
                  if (event.pointerType === 'mouse' && event.button !== 0) return;
                  if ((event.target as HTMLElement).closest('button')) return;
                  if (dragResetTimeoutRef.current !== null) {
                    window.clearTimeout(dragResetTimeoutRef.current);
                    dragResetTimeoutRef.current = null;
                  }
                  didDragRef.current = false;
                  dragStartRef.current = {
                    x: event.clientX,
                    y: event.clientY,
                    pointerId: event.pointerId,
                  };
                  dragOffsetRef.current = { x: 0, y: 0 };
                }}
                onPointerMove={(event) => {
                  if (!swipeEnabled) return;
                  const start = dragStartRef.current;
                  if (!start || start.pointerId !== event.pointerId) return;
                  const dx = event.clientX - start.x;
                  const dy = event.clientY - start.y;
                  if (!didDragRef.current) {
                    if (Math.hypot(dx, dy) <= 8) return;
                    didDragRef.current = true;
                    event.currentTarget.setPointerCapture?.(event.pointerId);
                  }
                  dragOffsetRef.current = { x: dx, y: dy };
                  if (rafIdRef.current !== null) return;
                  rafIdRef.current = requestAnimationFrame(() => {
                    rafIdRef.current = null;
                    const { x, y } = dragOffsetRef.current;
                    applyCardTransform(x, y, { animate: false, opacity: 1 });
                    const nextIntent = computeDragIntent(x, y);
                    if (nextIntent !== dragIntentRef.current) {
                      dragIntentRef.current = nextIntent;
                      setDragIntent(nextIntent);
                    }
                  });
                }}
                onPointerUp={(event) => {
                  const start = dragStartRef.current;
                  if (!start || start.pointerId !== event.pointerId) return;
                  if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
                    event.currentTarget.releasePointerCapture(event.pointerId);
                  }
                  if (rafIdRef.current !== null) {
                    cancelAnimationFrame(rafIdRef.current);
                    rafIdRef.current = null;
                  }
                  dragStartRef.current = null;
                  if (!didDragRef.current) {
                    return;
                  }
                  const dx = event.clientX - start.x;
                  const dy = event.clientY - start.y;
                  const finalIntent = computeDragIntent(dx, dy);
                  if (finalIntent) {
                    const targetX =
                      finalIntent === 'WATCHED_LIKED'
                        ? -320
                        : finalIntent === 'WATCHED_DISLIKED'
                          ? 320
                          : dx * 0.4;
                    const targetY =
                      finalIntent === 'WISHLIST'
                        ? -260
                        : finalIntent === 'SKIP'
                          ? 260
                          : dy * 0.4;
                    applyCardTransform(targetX, targetY, { animate: true, opacity: 0.25 });
                    void handleSwipe(finalIntent);
                  } else {
                    resetDragState(true);
                  }
                  dragResetTimeoutRef.current = window.setTimeout(() => {
                    didDragRef.current = false;
                    dragResetTimeoutRef.current = null;
                  }, 0);
                }}
                onPointerCancel={(event) => {
                  if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
                    event.currentTarget.releasePointerCapture(event.pointerId);
                  }
                  didDragRef.current = false;
                  resetDragState(true);
                }}
                style={{ willChange: 'transform' }}
                className={`${
                  swipeEnabled
                    ? 'touch-pan-y select-none cursor-grab active:cursor-grabbing'
                    : 'touch-auto cursor-pointer'
                } relative mx-auto w-[232px] overflow-hidden rounded-[9px] border border-[var(--border)]/70 bg-[var(--bg-muted)] shadow-2xl sm:w-[270px] lg:w-full`}
              >
                <Link
                  href={`/conteudo/${topCard.id}`}
                  aria-label={`Ver detalhes de ${topCard.title}`}
                  draggable={false}
                  onDragStart={(event) => event.preventDefault()}
                  onClick={(event) => {
                    if (didDragRef.current) {
                      event.preventDefault();
                      didDragRef.current = false;
                    }
                  }}
                  className={
                    swipeEnabled
                      ? 'block cursor-grab active:cursor-grabbing'
                      : 'block cursor-pointer'
                  }
                >
                  <img
                    src={getTmdbPosterUrl(topCard.posterPath, 'w500')}
                    alt={`Pôster de ${topCard.title}`}
                    draggable={false}
                    decoding="async"
                    className="pointer-events-none aspect-[310/455] w-full object-cover"
                  />
                </Link>

                {dragIntent ? (
                  <div
                    className={`pointer-events-none absolute top-4 left-4 z-10 rounded-[8px] border bg-[#0b101b]/90 px-3 py-1 text-xs font-bold ${
                      dragIntent === 'WATCHED_LIKED'
                        ? 'border-[var(--success-border)] text-[var(--success-text)]'
                        : dragIntent === 'WATCHED_DISLIKED'
                          ? 'border-[var(--danger-text)]/50 text-[var(--danger-text)]'
                          : dragIntent === 'WISHLIST'
                            ? 'border-[var(--gold)] text-[var(--gold)]'
                            : 'border-[var(--border)] text-[var(--text)]'
                    }`}
                  >
                    {SWIPE_LABELS[dragIntent]}
                  </div>
                ) : null}

                {filters.smart && compatibilityValue !== null && compatibilityValue !== undefined ? (
                  <div
                    title="Estimativa privada calculada a partir do seu perfil de gosto"
                    className="absolute top-3.5 left-3.5 rounded-[5px] bg-[var(--bg-muted)]/95 px-3 py-1.5 text-[11px] font-bold text-[var(--gold)] shadow backdrop-blur"
                  >
                    <span className="sr-only">Compatibilidade estimada: </span>
                    {Math.round(compatibilityValue)}% a sua cara
                  </div>
                ) : null}

                <div className="absolute top-3.5 right-3.5 flex items-center gap-1.5">
                  <BrAgeBadge age={topCard.effectiveBrAge} />
                  {topCard.tmdbRating ? (
                    <span className="inline-flex items-center gap-1 rounded-[8px] bg-[#0b101b]/85 px-2 py-1 text-[11px] font-bold text-[#f4f6fc] backdrop-blur-sm">
                      <Star className="h-3 w-3 fill-[var(--star)] text-[var(--star)]" aria-hidden="true" />
                      {topCard.tmdbRating.toFixed(1)}
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="text-center lg:text-left">
                <div className="flex items-center justify-center gap-4 text-[11px] text-[var(--text-muted)] lg:justify-start">
                  <Link href={`/conteudo/${topCard.id}`} className="hover:text-[var(--gold)]">
                    Ver ficha completa →
                  </Link>
                  <button
                    type="button"
                    onClick={() => void handleQuickBlock()}
                    disabled={swiping}
                    className="inline-flex items-center gap-1 hover:text-[var(--danger-text)]"
                  >
                    <Ban className="h-3 w-3" aria-hidden="true" />
                    Bloquear
                  </button>
                </div>
              </div>
            </div>

            {/* Coluna direita: Detalhes, 6 baldes Figma, 4 botões de ação */}
            <div className="space-y-6">
              <div className="space-y-3">
                <p className="eyebrow">SELEÇÃO CLAQUET</p>

                <h2 className="font-display line-clamp-2 min-h-[42px] text-[37px] font-medium leading-[1.08] text-[var(--text)] sm:min-h-[56px] sm:text-[50px]">
                  {topCard.title}
                </h2>

                <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-muted)]">
                  {topCard.releaseYear ? <span>{topCard.releaseYear}</span> : null}
                  {topCard.genres?.length > 0 ? (
                    <>
                      <span>·</span>
                      <span>{topCard.genres.slice(0, 3).map((g) => g.name).join(', ')}</span>
                    </>
                  ) : null}
                  {topCard.runtimeMinutes ? (
                    <>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        {topCard.runtimeMinutes} min
                      </span>
                    </>
                  ) : null}
                  {topCard.effectiveBrAge !== null && topCard.effectiveBrAge !== undefined ? (
                    <>
                      <span>·</span>
                      <span>{formatBrAgeLabel(topCard.effectiveBrAge)}</span>
                    </>
                  ) : null}
                </div>

                {(() => {
                  const overviewText =
                    topCard.overview?.trim() || 'Sem sinopse disponível para este título.';
                  const isLongOverview = overviewText.length > 180;
                  return (
                    <div className="relative min-h-[88px] max-w-2xl">
                      <p className="line-clamp-3 text-[14px] leading-[1.68] text-[var(--text)]/90">
                        {overviewText}
                      </p>
                      {isLongOverview && !overviewExpanded ? (
                        <button
                          type="button"
                          onClick={() => setOverviewExpanded(true)}
                          className="mt-1 text-[12px] font-semibold text-[var(--gold)] hover:underline"
                        >
                          Ver mais
                        </button>
                      ) : null}
                      {isLongOverview && overviewExpanded ? (
                        <div className="absolute inset-x-0 top-0 z-20 rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] p-4 shadow-xl">
                          <p className="max-h-[220px] overflow-y-auto text-[14px] leading-[1.68] text-[var(--text)]/95">
                            {overviewText}
                          </p>
                          <button
                            type="button"
                            onClick={() => setOverviewExpanded(false)}
                            className="mt-2 text-[12px] font-semibold text-[var(--gold)] hover:underline"
                          >
                            Ver menos
                          </button>
                        </div>
                      ) : null}
                    </div>
                  );
                })()}
              </div>

              {/* Card "Já assistiu? O que ficou com você?" com 6 baldes de pipoca Figma */}
              <div
                className="rounded-[8px] border border-[var(--border)]/70 bg-[var(--bg-elevated)] p-5 space-y-4"
                aria-label={`Avalie de 1 a ${MAX_RATING_BUCKETS} baldes`}
              >
                <div className="space-y-1">
                  <h3 className="text-[15px] font-semibold text-[var(--text)]">
                    Já assistiu? O que ficou com você?
                  </h3>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Sua avaliação de 1 a {MAX_RATING_BUCKETS} baldes também marca este título como assistido.
                  </p>
                </div>

                <PopcornRating
                  variant="cards"
                  value={null}
                  disabled={swiping}
                  label={`Avaliar ${topCard.title} de 1 a ${MAX_RATING_BUCKETS} baldes`}
                  onChange={(score) => {
                    if (score !== null) {
                      void handleDirectBucketRate(score);
                    }
                  }}
                />
              </div>

              {/* 4 botões principais de descoberta (Figma 03 Desktop & 13 Mobile) */}
              <div
                className="grid grid-cols-2 gap-3 sm:grid-cols-4"
                aria-label="Ações de descoberta"
              >
                <button
                  type="button"
                  disabled={swiping}
                  onClick={() => void handleSwipe('WATCHED_LIKED')}
                  className="inline-flex h-[48px] items-center justify-center gap-2 rounded-[6px] bg-[var(--primary)] px-3 text-[13px] font-bold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)] disabled:opacity-50"
                >
                  <Heart className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Assistiu e gostou</span>
                </button>
                <button
                  type="button"
                  disabled={swiping}
                  onClick={() => void handleSwipe('WATCHED_DISLIKED')}
                  className="inline-flex h-[48px] items-center justify-center gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 text-[12px] font-bold text-[var(--text)] transition-colors hover:border-[var(--primary)]/50 disabled:opacity-50"
                >
                  <X className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Não gostei</span>
                </button>
                <button
                  type="button"
                  disabled={swiping}
                  onClick={() => void handleSwipe('WISHLIST')}
                  className="inline-flex h-[48px] items-center justify-center gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 text-[13px] font-bold text-[var(--text)] transition-colors hover:border-[var(--gold)]/50 disabled:opacity-50"
                >
                  <Bookmark className="h-4 w-4 shrink-0 text-[var(--gold)]" aria-hidden="true" />
                  <span>Watchlist</span>
                </button>
                <button
                  type="button"
                  disabled={swiping}
                  onClick={() => void handleSwipe('SKIP')}
                  className="inline-flex h-[48px] items-center justify-center gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 text-[13px] font-bold text-[var(--text)] transition-colors hover:border-[var(--border)] disabled:opacity-50"
                >
                  <span>Pular</span>
                  <SkipForward className="h-4 w-4 shrink-0" aria-hidden="true" />
                </button>
              </div>

              <p className="text-[11px] text-[var(--text-muted)]">
                Atalhos: ← Assistiu e gostou · → Não gostei · ↑ Watchlist · ↓ Pular · Ctrl+Z Desfazer
              </p>
            </div>
          </article>

          {/* Faixa inferior editorial: POR QUE ESTE FILME? */}
          <section className="flex flex-col justify-between gap-4 border-t border-[var(--border)] pt-6 sm:flex-row sm:items-center">
            <div className="space-y-1.5">
              <p className="eyebrow">POR QUE ESTE TÍTULO?</p>
              <p className="font-display text-[24px] font-medium text-[var(--text)] sm:text-[26px]">
                {filters.smart
                  ? 'Selecionado em sintonia com o que você mais aprecia.'
                  : 'Destaque do catálogo público para sua descoberta.'}
              </p>
              {topCard.genres?.length > 0 ? (
                <p className="text-[12px] text-[var(--text-muted)]">
                  {topCard.genres.map((g) => g.name).join(' · ')}
                </p>
              ) : null}
            </div>

            <Link
              href="/perfil/gosto"
              className="inline-flex shrink-0 items-center gap-1.5 text-[12px] font-semibold text-[var(--text-muted)] transition-colors hover:text-[var(--gold)]"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ajustar preferências →</span>
            </Link>
          </section>
        </div>
      )}

      {/* RF015: Optional Post-Watched Rating Modal */}
      <Modal
        open={Boolean(ratingPromptItem)}
        onClose={() => setRatingPromptItem(null)}
        title="Avaliar título assistido?"
        description={ratingPromptItem?.title}
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--text-muted)]">
            Você marcou este título como assistido. Deseja atribuir uma nota de 1 a{' '}
            {MAX_RATING_BUCKETS} baldes agora?
          </p>
          <div className="flex justify-center py-2">
            <PopcornRating
              value={promptRatingValue}
              onChange={setPromptRatingValue}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              onClick={() => setRatingPromptItem(null)}
            >
              Agora não
            </Button>
            <Button
              variant="primary"
              onClick={() => handleSavePromptRating()}
            >
              Salvar nota
            </Button>
          </div>
        </div>
      </Modal>

      {/* Public preview login prompt modal */}
      <Modal
        open={Boolean(loginPromptAction)}
        onClose={() => setLoginPromptAction(null)}
        title="Entre para salvar suas ações"
        description={
          loginPromptAction
            ? `Para ${loginPromptAction}, acesse sua conta Claquet.`
            : undefined
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--text-muted)]">
            No modo visitante você pode explorar e pular cartões da prévia pública. Faça login ou
            crie uma conta gratuita para avaliar em baldes, montar sua Watchlist e personalizar
            suas recomendações.
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setLoginPromptAction(null)}>
              Continuar navegando
            </Button>
            <Link
              href="/cadastro"
              className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-4 py-2 text-sm font-medium text-[var(--text)]"
            >
              Criar conta
            </Link>
            <Link
              href="/login"
              className="rounded-[6px] bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-[var(--primary-foreground)] hover:bg-[var(--primary-hover)]"
            >
              Entrar
            </Link>
          </div>
        </div>
      </Modal>
      {/* Toast/popup flutuante de Desfazer posicionado acima do menu inferior mobile */}
      {isAuthenticated && undoCount > 0 && undoToastVisible ? (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] left-1/2 z-40 flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center justify-between gap-3 rounded-[16px] border border-[var(--border)] bg-[var(--bg-elevated)]/95 px-4 py-2.5 shadow-2xl backdrop-blur-xl md:bottom-6"
        >
          <p className="truncate text-[12px] font-medium text-[var(--text)]">
            {feedback || 'Ação registrada na descoberta.'}
          </p>
          <Button
            variant="secondary"
            onClick={() => void handleUndo()}
            disabled={swiping}
            className="h-[34px] shrink-0 px-3 text-[12px]"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Desfazer
          </Button>
        </div>
      ) : null}
    </div>
  );
}
