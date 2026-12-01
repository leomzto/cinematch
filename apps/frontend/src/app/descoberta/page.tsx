'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  BookmarkPlus,
  Check,
  Clock,
  Film,
  Filter,
  RotateCcw,
  SkipForward,
  Star,
  ThumbsDown,
  ThumbsUp,
  Tv,
} from 'lucide-react';
import { BR_AGE_SCALE, classifyRatingBucket, formatBrAgeLabel, MAX_RATING_BUCKETS } from '@cinematch/shared';
import { SmartModeControl } from '@/components/smart/SmartModeControl';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { BrAgeBadge } from '@/components/ui/BrAgeBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { PopcornRating } from '@/components/ui/PopcornRating';
import { useAuth } from '@/context/AuthContext';
import {
  ApiError,
  createBlock,
  getDiscovery,
  getGenres,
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
  SwipeAction,
  UserSettingsDto,
} from '@/lib/types';

type MaxAgeFilterValue = number | 'OFF';

interface FilterState {
  genreIds: number[];
  yearFrom: string;
  yearTo: string;
  minRating: string;
  maxAge: MaxAgeFilterValue;
  smart: boolean;
}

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
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [filters, setFilters] = useState<FilterState>(() => ({
    genreIds: [],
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
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Post-watched rating modal (RF015)
  const [ratingPromptItem, setRatingPromptItem] = useState<DiscoveryItemDto | null>(null);
  const [promptRatingValue, setPromptRatingValue] = useState<number | null>(null);
  const [savingPromptRating, setSavingPromptRating] = useState(false);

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

  // Smooth 60fps drag gesture state (DOM transform via rAF; React re-renders only when intent threshold crosses)
  const cardRef = useRef<HTMLElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; pointerId: number } | null>(null);
  const dragOffsetRef = useRef({ x: 0, y: 0 });
  const rafIdRef = useRef<number | null>(null);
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
    void getGenres()
      .then((list) => {
        if (active) setGenres(list);
      })
      .catch(() => {
        // Ignore non-blocking genres error; filters remain usable
      });
    return () => {
      active = false;
    };
  }, []);

  const buildDiscoveryParams = useCallback(() => {
    const yearFromNum = filters.yearFrom.trim() ? Number(filters.yearFrom) : undefined;
    const yearToNum = filters.yearTo.trim() ? Number(filters.yearTo) : undefined;
    const minRatingNum = filters.minRating.trim() ? Number(filters.minRating) : undefined;

    return {
      type: activeType,
      genreIds: filters.genreIds.length > 0 ? filters.genreIds : undefined,
      yearFrom: Number.isFinite(yearFromNum) ? yearFromNum : undefined,
      yearTo: Number.isFinite(yearToNum) ? yearToNum : undefined,
      minRating: Number.isFinite(minRatingNum) ? minRatingNum : undefined,
      maxAge: filters.maxAge,
      smart: isAuthenticated ? filters.smart : false,
      limit: 20,
    };
  }, [activeType, filters, isAuthenticated]);

  const loadDeck = useCallback(async () => {
    if (authLoading) return;
    const epoch = filtersEpochRef.current;
    setLoadingDeck(true);
    setError(null);
    try {
      const res = await getDiscovery(buildDiscoveryParams());
      if (epoch !== filtersEpochRef.current) return;

      setDeck(res.items);
      setSuggestions(res.suggestions ?? []);
      setHasLoadedOnce(true);
      setHasMore(isAuthenticated ? res.items.length > 0 : false);
      if (res.items.length > 0) {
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
  }, [authLoading, isAuthenticated, buildDiscoveryParams]);

  const prefetchMoreDeck = useCallback(async () => {
    if (authLoading || !isAuthenticated || prefetchingRef.current || !hasMore) return;
    const epoch = filtersEpochRef.current;
    prefetchingRef.current = true;
    try {
      const res = await getDiscovery(buildDiscoveryParams());
      if (epoch !== filtersEpochRef.current) return;

      const fresh = res.items.filter((item) => !deckIdsRef.current.has(item.id));
      if (fresh.length > 0) {
        deckEmptyRetriesRef.current = 0;
        setDeck((prev) => {
          const existingIds = new Set(prev.map((item) => item.id));
          const uniqueFresh = fresh.filter((item) => !existingIds.has(item.id));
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
  }, [authLoading, isAuthenticated, hasMore, buildDiscoveryParams]);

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

  // Silently top up deck while user swipes through remaining cards
  useEffect(() => {
    if (
      authLoading ||
      !isAuthenticated ||
      !hasLoadedOnce ||
      loadingDeck ||
      !hasMore ||
      prefetchingRef.current
    ) {
      return;
    }
    if (deck.length > 0 && deck.length <= 5) {
      void prefetchMoreDeck();
    } else if (deck.length === 0 && !swiping && deckEmptyRetriesRef.current < 2) {
      deckEmptyRetriesRef.current += 1;
      void loadDeck();
    }
  }, [
    authLoading,
    isAuthenticated,
    hasLoadedOnce,
    loadingDeck,
    hasMore,
    deck.length,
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

  const topCard = deck[0] ?? null;
  const nextCard = deck[1] ?? null;

  useEffect(() => {
    resetDragState(false);
  }, [topCard?.id, resetDragState]);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
      }
    };
  }, []);

  const handleSwipe = useCallback(
    async (action: SwipeAction) => {
      if (!topCard || swiping) return;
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
      setSwiping(true);
      setError(null);
      setFeedback(null);

      try {
        const res = await swipeDiscovery({ contentId: current.id, action });
        setDeck((prev) => prev.slice(1));
        setUndoCount((prev) => (res.canUndo === false ? prev : prev + 1));
        setFeedback(`"${current.title}" marcado como: ${SWIPE_LABELS[action]}.`);

        if (
          settings?.promptRatingAfterWatched &&
          (action === 'WATCHED_LIKED' || action === 'WATCHED_DISLIKED')
        ) {
          setRatingPromptItem(current);
          setPromptRatingValue(current.userState?.rating ?? null);
        }
      } catch (err) {
        setError(
          err instanceof ApiError
            ? err.message
            : 'Não foi possível registrar sua escolha. Tente novamente.',
        );
      } finally {
        setSwiping(false);
        resetDragState(false);
      }
    },
    [topCard, swiping, isAuthenticated, settings?.promptRatingAfterWatched, resetDragState],
  );

  const handleDirectBucketRate = useCallback(
    async (score: number) => {
      if (!topCard || swiping) return;
      if (!isAuthenticated) {
        setLoginPromptAction(`avaliar "${topCard.title}"`);
        return;
      }

      const current = topCard;
      const liked = classifyRatingBucket(score);
      setSwiping(true);
      setError(null);
      setFeedback(null);
      setDeck((prev) => prev.slice(1));
      resetDragState(false);

      try {
        await updateLibraryItem(current.id, { rating: score });
        setFeedback(
          `"${current.title}" avaliado com ${score}/${MAX_RATING_BUCKETS} ${score === 1 ? 'balde' : 'baldes'} (${liked ? 'Assistido + Gostou' : 'Assistido + Não gostou'}).`,
        );
      } catch (err) {
        setDeck((prev) => [current, ...prev.filter((item) => item.id !== current.id)]);
        setError(
          err instanceof ApiError
            ? err.message
            : 'Não foi possível salvar sua avaliação. Tente novamente.',
        );
      } finally {
        setSwiping(false);
      }
    },
    [topCard, swiping, isAuthenticated, resetDragState],
  );

  const handleUndo = useCallback(async () => {
    if (swiping || undoCount === 0) return;
    setSwiping(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await undoDiscovery();
      setUndoCount((prev) => Math.max(0, prev - 1));
      if (res.item) {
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
      setSwiping(false);
    }
  }, [swiping, undoCount, loadDeck]);

  const handleQuickBlock = useCallback(async () => {
    if (!topCard || swiping) return;
    if (!isAuthenticated) {
      setLoginPromptAction(`bloquear "${topCard.title}"`);
      return;
    }
    const current = topCard;
    setSwiping(true);
    setError(null);
    setFeedback(null);
    try {
      await createBlock({ target: 'CONTENT', contentId: current.id });
      setDeck((prev) => prev.slice(1));
      setFeedback(`"${current.title}" bloqueado e ocultado das suas recomendações.`);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível bloquear este título.',
      );
    } finally {
      setSwiping(false);
    }
  }, [topCard, swiping, isAuthenticated]);

  // Keyboard shortcuts
  useEffect(() => {
    if (ratingPromptItem || loginPromptAction) return;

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
  }, [isAuthenticated, ratingPromptItem, loginPromptAction, handleSwipe, handleUndo]);

  async function handleSavePromptRating() {
    if (!ratingPromptItem) return;
    setSavingPromptRating(true);
    try {
      await updateLibraryItem(ratingPromptItem.id, { rating: promptRatingValue });
      setFeedback(
        promptRatingValue
          ? `Nota ${promptRatingValue}/${MAX_RATING_BUCKETS} ${promptRatingValue === 1 ? 'balde' : 'baldes'} salva para "${ratingPromptItem.title}" (${classifyRatingBucket(promptRatingValue) ? 'Assistido + Gostou' : 'Assistido + Não gostou'}).`
          : `Avaliação de "${ratingPromptItem.title}" limpa.`,
      );
      setRatingPromptItem(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar avaliação.');
    } finally {
      setSavingPromptRating(false);
    }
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
    setFilters((prev) => ({
      ...prev,
      genreIds: [],
      yearFrom: '',
      yearTo: '',
      minRating: '',
      maxAge: 'OFF',
    }));
  }

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (filters.genreIds.length > 0) count += 1;
    if (filters.yearFrom.trim() || filters.yearTo.trim()) count += 1;
    if (filters.minRating.trim()) count += 1;
    if (filters.maxAge !== 'OFF') count += 1;
    return count;
  }, [filters]);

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
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text)] sm:text-3xl">Descoberta</h1>
          <p className="text-sm text-[var(--text-muted)]">
            Arraste o cartão, use os botões ou navegue com as setas do teclado.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Tipo de conteúdo na descoberta"
            className="inline-flex rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeType === 'MOVIE'}
              onClick={() => handleSwitchType('MOVIE')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors ${
                activeType === 'MOVIE'
                  ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              <Film className="h-4 w-4" aria-hidden="true" />
              Filmes
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeType === 'SERIES'}
              onClick={() => handleSwitchType('SERIES')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors ${
                activeType === 'SERIES'
                  ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              <Tv className="h-4 w-4" aria-hidden="true" />
              Séries
            </button>
          </div>

          <Button
            variant="secondary"
            onClick={() => setFiltersOpen((prev) => !prev)}
            aria-expanded={filtersOpen}
          >
            <Filter className="h-4 w-4" aria-hidden="true" />
            Filtros{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
          </Button>
        </div>
      </div>

      {/* Public preview subtle banner or SMART Toggle Switch */}
      {!isAuthenticated ? (
        <Card className="flex flex-col gap-3 border-[var(--primary)]/30 bg-[var(--primary)]/5 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-[var(--text)]">
              Modo visitante — prévia pública de descoberta
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              Explore e pule títulos livremente. Entre ou crie sua conta para avaliar em baldes,
              salvar listas e ativar o Modo SMART.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Link
              href="/login"
              className="rounded-xl bg-[var(--primary)] px-4 py-2 text-xs font-semibold text-[var(--primary-foreground)] hover:bg-[var(--primary-hover)]"
            >
              Entrar
            </Link>
            <Link
              href="/cadastro"
              className="rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-2 text-xs font-medium text-[var(--text)]"
            >
              Criar conta
            </Link>
          </div>
        </Card>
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
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
              <span>
                Classificação máxima:{' '}
                <strong className="text-[var(--text)]">
                  {effectiveUiMaxAge === null ? 'Desativado' : formatBrAgeLabel(effectiveUiMaxAge)}
                </strong>
              </span>
              <Button
                variant="ghost"
                onClick={() => void handleUndo()}
                disabled={undoCount === 0 || swiping}
                className="px-2.5 py-1.5 text-xs"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Desfazer
              </Button>
            </div>
          }
        />
      )}

      {/* Filters Drawer/Panel */}
      {filtersOpen ? (
        <Card className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[var(--text)]">Filtros combináveis</h2>
            <Button variant="ghost" onClick={clearAllFilters} className="px-2.5 py-1 text-xs">
              Limpar filtros
            </Button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <label htmlFor="filter-max-age" className="block text-sm font-medium text-[var(--text)]">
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
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-sm text-[var(--text)]"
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
              <span className="block text-sm font-medium text-[var(--text)]">Gêneros</span>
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
                      className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                        selected
                          ? 'border-[var(--primary)] bg-[var(--primary)]/20 text-[var(--primary)]'
                          : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {selected ? <Check className="h-3 w-3" aria-hidden="true" /> : null}
                      {genre.name}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </Card>
      ) : null}

      {error ? <AlertBanner variant="error" message={error} /> : null}
      {feedback ? <AlertBanner variant="success" message={feedback} /> : null}

      {/* Main Deck */}
      {loadingDeck || (!topCard && hasMore) ? (
        <Card className="mx-auto flex h-[520px] max-w-md items-center justify-center">
          <p className="text-sm text-[var(--text-muted)]">Buscando títulos para sua fila...</p>
        </Card>
      ) : !topCard ? (
        <Card className="mx-auto max-w-xl space-y-5 text-center">
          <div className="space-y-2">
            <Badge>Fim da fila atual</Badge>
            <h2 className="text-xl font-bold text-[var(--text)]">
              Nenhum título encontrado com os filtros atuais
            </h2>
            <p className="text-sm text-[var(--text-muted)]">
              Experimente ampliar os filtros ou aguarde alguns instantes para sincronizar novos títulos.
            </p>
          </div>

          {suggestions.length > 0 ? (
            <ul className="space-y-1.5 rounded-xl border border-[var(--border)] bg-[var(--bg-muted)] p-3 text-left text-xs text-[var(--text-muted)]">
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
        <div className="mx-auto max-w-md space-y-5">
          <div className="relative">
            {nextCard ? (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-3 top-3 bottom-0 -z-10 rounded-3xl border border-[var(--border)] bg-[var(--bg-muted)] opacity-60"
              />
            ) : null}

            <article
              ref={cardRef}
              aria-label={`Cartão de descoberta: ${topCard.title}`}
              onPointerDown={(event) => {
                if (swiping) return;
                if ((event.target as HTMLElement).closest('a,button')) return;
                dragStartRef.current = {
                  x: event.clientX,
                  y: event.clientY,
                  pointerId: event.pointerId,
                };
                dragOffsetRef.current = { x: 0, y: 0 };
                event.currentTarget.setPointerCapture?.(event.pointerId);
                applyCardTransform(0, 0, { animate: false, opacity: 1 });
              }}
              onPointerMove={(event) => {
                const start = dragStartRef.current;
                if (!start || start.pointerId !== event.pointerId) return;
                dragOffsetRef.current = {
                  x: event.clientX - start.x,
                  y: event.clientY - start.y,
                };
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
                const dx = event.clientX - start.x;
                const dy = event.clientY - start.y;
                if (rafIdRef.current !== null) {
                  cancelAnimationFrame(rafIdRef.current);
                  rafIdRef.current = null;
                }
                dragStartRef.current = null;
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
              }}
              onPointerCancel={() => {
                resetDragState(true);
              }}
              style={{ willChange: 'transform' }}
              className="touch-none select-none cursor-grab active:cursor-grabbing overflow-hidden rounded-3xl border border-[var(--border)] bg-[var(--bg-elevated)] shadow-2xl"
            >
              <div className="relative aspect-[3/4] w-full overflow-hidden bg-[var(--bg-muted)]">
                <img
                  src={getTmdbPosterUrl(topCard.posterPath, 'w500')}
                  alt={`Pôster de ${topCard.title}`}
                  draggable={false}
                  className="pointer-events-none h-full w-full object-cover"
                />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent" />

                {dragIntent ? (
                  <div
                    className={`pointer-events-none absolute top-4 left-4 z-10 rounded-xl border-2 bg-black/80 px-3 py-1 text-sm font-bold ${
                      dragIntent === 'WATCHED_LIKED'
                        ? 'border-emerald-400 text-emerald-400'
                        : dragIntent === 'WATCHED_DISLIKED'
                          ? 'border-rose-400 text-rose-400'
                          : dragIntent === 'WISHLIST'
                            ? 'border-sky-400 text-sky-400'
                            : 'border-slate-300 text-slate-200'
                    }`}
                  >
                    {SWIPE_LABELS[dragIntent]}
                  </div>
                ) : null}

                <div className="absolute top-3 right-3 flex items-center gap-2">
                  <BrAgeBadge age={topCard.effectiveBrAge} />
                  {topCard.tmdbRating ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-black/75 px-2 py-1 text-xs font-semibold text-amber-300">
                      <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
                      {topCard.tmdbRating.toFixed(1)}
                    </span>
                  ) : null}
                </div>

                {filters.smart && compatibilityValue !== null && compatibilityValue !== undefined ? (
                  <div
                    title="Estimativa privada calculada a partir do seu perfil de gosto"
                    className="absolute top-3 left-3 rounded-full border border-amber-400/50 bg-black/75 px-2.5 py-1 text-xs font-semibold text-amber-300"
                  >
                    Compatibilidade estimada: {Math.round(compatibilityValue)}%
                  </div>
                ) : null}

                <div className="absolute inset-x-0 bottom-0 space-y-2 p-5 text-white">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                    <span>{topCard.type === 'MOVIE' ? 'Filme' : 'Série'}</span>
                    {topCard.releaseYear ? <span>• {topCard.releaseYear}</span> : null}
                    {topCard.runtimeMinutes ? (
                      <span className="inline-flex items-center gap-1">
                        • <Clock className="h-3 w-3" aria-hidden="true" /> {topCard.runtimeMinutes} min
                      </span>
                    ) : null}
                  </div>
                  <h2 className="text-2xl font-bold leading-tight">{topCard.title}</h2>
                  {topCard.originalTitle && topCard.originalTitle !== topCard.title ? (
                    <p className="text-xs text-slate-300">{topCard.originalTitle}</p>
                  ) : null}
                  {topCard.genres?.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {topCard.genres.slice(0, 4).map((g) => (
                        <span
                          key={g.id}
                          className="rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-medium text-white backdrop-blur-xs"
                        >
                          {g.name}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>

              <div className="space-y-3 p-5">
                <p className="line-clamp-3 text-sm leading-relaxed text-[var(--text-muted)]">
                  {topCard.overview?.trim() || 'Sem sinopse disponível para este título.'}
                </p>
                <div className="flex items-center justify-between pt-1">
                  <Link
                    href={`/conteudo/${topCard.id}`}
                    className="text-sm font-medium text-[var(--primary)] hover:underline"
                  >
                    Ver ficha completa →
                  </Link>
                  <button
                    type="button"
                    onClick={() => void handleQuickBlock()}
                    disabled={swiping}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-[var(--text-muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)]"
                    title="Bloquear este título"
                  >
                    <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                    Bloquear
                  </button>
                </div>
              </div>
            </article>
          </div>

          {/* Direct 6-bucket rating row above swipe buttons */}
          <div
            className="flex flex-col items-center gap-1.5 rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-3 text-center"
            aria-label={`Avalie de 1 a ${MAX_RATING_BUCKETS} baldes`}
          >
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text)]">
                Avalie de 1 a {MAX_RATING_BUCKETS} baldes
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">
                1–3: Não gostou • 4–6: Gostou
              </span>
            </div>
            <PopcornRating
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

          {/* Equivalent accessible action buttons */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4" aria-label="Ações de descoberta">
            <Button
              variant="primary"
              disabled={swiping}
              onClick={() => void handleSwipe('WATCHED_LIKED')}
              className="flex-col gap-1 py-3 text-xs"
            >
              <ThumbsUp className="h-5 w-5" aria-hidden="true" />
              <span>Assistiu e gostou</span>
            </Button>
            <Button
              variant="secondary"
              disabled={swiping}
              onClick={() => void handleSwipe('WISHLIST')}
              className="flex-col gap-1 py-3 text-xs"
            >
              <BookmarkPlus className="h-5 w-5 text-sky-400" aria-hidden="true" />
              <span>Watchlist</span>
            </Button>
            <Button
              variant="secondary"
              disabled={swiping}
              onClick={() => void handleSwipe('SKIP')}
              className="flex-col gap-1 py-3 text-xs"
            >
              <SkipForward className="h-5 w-5 text-[var(--text-muted)]" aria-hidden="true" />
              <span>Pular</span>
            </Button>
            <Button
              variant="secondary"
              disabled={swiping}
              onClick={() => void handleSwipe('WATCHED_DISLIKED')}
              className="flex-col gap-1 py-3 text-xs"
            >
              <ThumbsDown className="h-5 w-5 text-rose-400" aria-hidden="true" />
              <span>Assistiu e não gostou</span>
            </Button>
          </div>

          <p className="text-center text-[11px] text-[var(--text-muted)]">
            Atalhos: ← Assistiu e gostou • → Assistiu e não gostou • ↑ Watchlist • ↓ Pular • Ctrl+Z Desfazer
          </p>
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
              disabled={savingPromptRating}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              disabled={savingPromptRating}
              onClick={() => setRatingPromptItem(null)}
            >
              Agora não
            </Button>
            <Button
              variant="primary"
              disabled={savingPromptRating}
              onClick={() => void handleSavePromptRating()}
            >
              {savingPromptRating ? 'Salvando...' : 'Salvar nota'}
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
            ? `Para ${loginPromptAction}, acesse sua conta CineMatch.`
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
              className="rounded-xl border border-[var(--border)] bg-[var(--bg-muted)] px-4 py-2 text-sm font-medium text-[var(--text)]"
            >
              Criar conta
            </Link>
            <Link
              href="/login"
              className="rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-[var(--primary-foreground)] hover:bg-[var(--primary-hover)]"
            >
              Entrar
            </Link>
          </div>
        </div>
      </Modal>
    </div>
  );
}
