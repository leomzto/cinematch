'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  BellRing,
  Check,
  CheckCircle2,
  Compass,
  Film,
  Flame,
  Ghost,
  Heart,
  Laugh,
  Music,
  RefreshCw,
  Rocket,
  Search,
  Shield,
  Sparkles,
  Star,
  Sword,
  Theater,
  Tv,
  Wand2,
} from 'lucide-react';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Switch } from '@/components/ui/Switch';
import { useAuth } from '@/context/AuthContext';
import {
  ApiError,
  getGenres,
  getPopularContents,
  getProviderLogoUrl,
  getProviders,
  getTasteProfiles,
  getTmdbPosterUrl,
  getTrends,
  recomputeTasteProfile,
  syncTmdbContent,
  updateGenrePreferences,
  updateLibraryItem,
  updateNotificationPreferences,
  updateSettings,
} from '@/lib/api';
import { partitionStreamingProviders } from '@/lib/streaming-providers';
import type {
  ContentCardDto,
  GenreDto,
  NotificationCategory,
  StreamingProviderDto,
  TrendContentItemDto,
} from '@/lib/types';

type OnboardingStep = 1 | 2 | 3;
type MediaFilter = 'ALL' | 'MOVIE' | 'SERIES';

const STEP_NOTIFICATIONS: Array<{
  category: NotificationCategory;
  label: string;
  description: string;
}> = [
  {
    category: 'NEW_EPISODE',
    label: 'Novos episódios',
    description: 'Avise quando sair o próximo episódio das séries que você acompanha.',
  },
  {
    category: 'NEW_SEASON',
    label: 'Novas temporadas',
    description: 'Receba alertas de estreia de novas temporadas.',
  },
  {
    category: 'UPCOMING_RELEASE',
    label: 'Lançamentos da Watchlist',
    description: 'Saiba quando um filme aguardado estrear nos cinemas ou streamings.',
  },
  {
    category: 'RECOMMENDATION',
    label: 'Curadoria semanal',
    description: 'Destaques alinhados ao seu perfil de gosto.',
  },
];

function getGenreIcon(name: string) {
  const normalized = name.toLowerCase();
  if (normalized.includes('ação') || normalized.includes('aventura')) return Sword;
  if (normalized.includes('comédia')) return Laugh;
  if (normalized.includes('terror') || normalized.includes('horror')) return Ghost;
  if (normalized.includes('romance')) return Heart;
  if (normalized.includes('ficção') || normalized.includes('sci-fi')) return Rocket;
  if (normalized.includes('fantasia') || normalized.includes('animação')) return Wand2;
  if (normalized.includes('mistério') || normalized.includes('thriller') || normalized.includes('crime')) {
    return Search;
  }
  if (normalized.includes('música') || normalized.includes('musical')) return Music;
  if (normalized.includes('documentário') || normalized.includes('história')) return Compass;
  if (normalized.includes('guerra')) return Shield;
  if (normalized.includes('drama')) return Theater;
  return Film;
}

function dedupeItems(items: ContentCardDto[]): ContentCardDto[] {
  const seen = new Set<string>();
  const out: ContentCardDto[] = [];
  for (const item of items) {
    const key = `${item.type}:${item.tmdbId || item.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

export default function OnboardingPage() {
  const router = useRouter();
  const { isAuthenticated, isLoading: authLoading, settings, setSettingsState } = useAuth();

  const [forceRedo, setForceRedo] = useState(false);
  const [hasForceQuery, setHasForceQuery] = useState(false);
  const [step, setStep] = useState<OnboardingStep>(1);

  // Step 1: Genres
  const [genres, setGenres] = useState<GenreDto[]>([]);
  const [selectedGenreIds, setSelectedGenreIds] = useState<number[]>([]);
  const [loadingGenres, setLoadingGenres] = useState(false);

  // Step 2: Watched titles
  const [trendingItems, setTrendingItems] = useState<TrendContentItemDto[]>([]);
  const [popularMovies, setPopularMovies] = useState<ContentCardDto[]>([]);
  const [popularSeries, setPopularSeries] = useState<ContentCardDto[]>([]);
  const [mediaFilter, setMediaFilter] = useState<MediaFilter>('ALL');
  const [selectedWatchedMap, setSelectedWatchedMap] = useState<Record<string, ContentCardDto>>({});
  const [loadingTitles, setLoadingTitles] = useState(false);

  // Step 3: Showcase + Notifications
  const [providers, setProviders] = useState<StreamingProviderDto[]>([]);
  const [notifState, setNotifState] = useState<Record<NotificationCategory, boolean>>({
    NEW_EPISODE: true,
    NEW_SEASON: true,
    UPCOMING_RELEASE: true,
    RECOMMENDATION: true,
    COOP: true,
    SYSTEM: true,
  });

  const [savingStep, setSavingStep] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('force') === '1') {
        setHasForceQuery(true);
      }
    }
  }, []);

  const alreadyFinished =
    !forceRedo &&
    !hasForceQuery &&
    (settings?.onboardingStatus === 'COMPLETED' || settings?.onboardingStatus === 'SKIPPED');

  const loadInitialData = useCallback(async () => {
    setLoadingGenres(true);
    setLoadingTitles(true);
    setError(null);
    try {
      const [genresRes, trendsRes, moviesRes, seriesRes, providersRes] = await Promise.all([
        getGenres().catch(() => [] as GenreDto[]),
        getTrends({ type: 'ALL', limit: 16 }).catch(() => null),
        getPopularContents({ type: 'MOVIE', limit: 16, excludeInteracted: true }).catch(() => ({
          items: [] as ContentCardDto[],
        })),
        getPopularContents({ type: 'SERIES', limit: 16, excludeInteracted: true }).catch(() => ({
          items: [] as ContentCardDto[],
        })),
        getProviders().catch(() => [] as StreamingProviderDto[]),
      ]);

      setGenres(genresRes);
      if (settings?.genrePreferences?.length) {
        const preselected = settings.genrePreferences
          .filter((gp) => gp.mode === 'EXPLORE')
          .map((gp) => gp.genreId);
        if (preselected.length > 0) {
          setSelectedGenreIds(preselected);
        }
      }

      const trendPool = [
        ...(trendsRes?.sections?.trending?.items ?? []),
        ...(trendsRes?.sections?.popular?.items ?? []),
      ];
      const uniqueTrends = dedupeItems(trendPool) as TrendContentItemDto[];
      setTrendingItems(uniqueTrends);
      setPopularMovies(dedupeItems(moviesRes?.items ?? []));
      setPopularSeries(dedupeItems(seriesRes?.items ?? []));
      setProviders(providersRes);
    } catch {
      setError('Não foi possível carregar todas as sugestões agora, mas você pode continuar.');
    } finally {
      setLoadingGenres(false);
      setLoadingTitles(false);
    }
  }, [settings?.genrePreferences]);

  useEffect(() => {
    if (!authLoading && isAuthenticated && !alreadyFinished) {
      void loadInitialData();
    }
  }, [authLoading, isAuthenticated, alreadyFinished, loadInitialData]);

  const featuredShowcase = useMemo(() => {
    return trendingItems[0] ?? popularMovies[0] ?? popularSeries[0] ?? null;
  }, [trendingItems, popularMovies, popularSeries]);

  const topStreamingLogos = useMemo(() => {
    return partitionStreamingProviders(providers).featured.slice(0, 6);
  }, [providers]);

  const filteredTrending = useMemo(() => {
    if (mediaFilter === 'ALL') return trendingItems;
    return trendingItems.filter((item) => item.type === mediaFilter);
  }, [trendingItems, mediaFilter]);

  const selectedWatchedList = useMemo(
    () => Object.values(selectedWatchedMap),
    [selectedWatchedMap],
  );

  function toggleGenre(genreId: number) {
    setSelectedGenreIds((prev) =>
      prev.includes(genreId) ? prev.filter((id) => id !== genreId) : [...prev, genreId],
    );
  }

  function itemSelectionKey(item: ContentCardDto): string {
    return `${item.type}:${item.id || item.tmdbId}`;
  }

  function toggleWatchedItem(item: ContentCardDto) {
    const key = itemSelectionKey(item);
    setSelectedWatchedMap((prev) => {
      const next = { ...prev };
      if (next[key]) {
        delete next[key];
      } else {
        next[key] = item;
      }
      return next;
    });
  }

  function triggerBackgroundTasteRecompute() {
    try {
      void Promise.resolve(getTasteProfiles())
        .then((res) => {
          const target = res?.profiles?.find((p) => p.kind === 'GENERAL') ?? res?.activeProfile;
          if (target?.id) {
            return recomputeTasteProfile(target.id);
          }
          return undefined;
        })
        .catch(() => undefined);
    } catch {
      // Recálculo não bloqueante
    }
  }

  async function handleStep1Continue() {
    setSavingStep(true);
    setError(null);
    try {
      if (selectedGenreIds.length > 0) {
        await updateGenrePreferences(
          selectedGenreIds.map((genreId) => ({ genreId, mode: 'EXPLORE' })),
        );
      }
      setStep(2);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível salvar seus gêneros favoritos agora.',
      );
    } finally {
      setSavingStep(false);
    }
  }

  async function handleStep2Continue() {
    setSavingStep(true);
    setError(null);
    try {
      if (selectedWatchedList.length > 0) {
        await Promise.all(
          selectedWatchedList.map(async (item) => {
            let targetId = item.id;
            if (!targetId || targetId <= 0) {
              const synced = await syncTmdbContent(item.type, item.tmdbId);
              targetId = synced.id;
            }
            if (targetId > 0) {
              await updateLibraryItem(targetId, { isWatched: true });
            }
          }),
        );
        triggerBackgroundTasteRecompute();
      }
      setStep(3);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Erro ao salvar os títulos selecionados. Você pode continuar mesmo assim.',
      );
    } finally {
      setSavingStep(false);
    }
  }

  async function handleFinishOnboarding(saveNotifications: boolean) {
    setSavingStep(true);
    setError(null);
    try {
      if (saveNotifications) {
        await updateNotificationPreferences(
          STEP_NOTIFICATIONS.map(({ category }) => ({
            category,
            enabled: notifState[category],
            frequency: notifState[category] ? 'INSTANT' : 'OFF',
          })),
        );
      }
      const updated = await updateSettings({ onboardingStatus: 'COMPLETED' });
      setSettingsState(updated);
      triggerBackgroundTasteRecompute();
      router.push('/descoberta');
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível concluir a personalização inicial.',
      );
      setSavingStep(false);
    }
  }

  async function handleSkipOnboarding() {
    setSavingStep(true);
    setError(null);
    try {
      const updated = await updateSettings({ onboardingStatus: 'SKIPPED' });
      setSettingsState(updated);
      router.push('/descoberta');
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível pular a personalização agora.',
      );
      setSavingStep(false);
    }
  }

  if (authLoading) {
    return (
      <div className="mx-auto max-w-3xl py-10">
        <Card className="space-y-4 p-8 text-center">
          <div className="mx-auto h-8 w-44 animate-pulse rounded-lg bg-[var(--bg-muted)]" />
          <p className="text-sm text-[var(--text-muted)]">Preparando sua personalização...</p>
        </Card>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="mx-auto max-w-xl py-8">
        <Card className="space-y-5 p-6 sm:p-8">
          <p className="eyebrow">Onboarding Claquet</p>
          <h1 className="font-display text-3xl font-semibold tracking-[-0.015em] text-[var(--text)]">
            Entre ou crie uma conta para personalizar seu perfil
          </h1>
          <p className="text-sm leading-relaxed text-[var(--text-muted)]">
            Em 3 etapas rápidas você escolhe seus gêneros favoritos, marca o que já assistiu e
            ativa alertas de lançamentos.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/cadastro"
              className="inline-flex items-center justify-center rounded-[10px] bg-[var(--primary)] px-5 py-2.5 text-sm font-semibold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)]"
            >
              Criar conta grátis
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center justify-center rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)] px-5 py-2.5 text-sm font-medium text-[var(--text)] hover:border-[var(--primary)]/60"
            >
              Entrar
            </Link>
            <Link
              href="/descoberta"
              className="inline-flex items-center justify-center rounded-[10px] px-4 py-2.5 text-sm font-medium text-[var(--primary)] hover:underline"
            >
              Explorar prévia pública
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  if (alreadyFinished) {
    const isSkipped = settings?.onboardingStatus === 'SKIPPED';
    return (
      <div className="mx-auto max-w-xl py-8">
        <Card className="space-y-5 p-6 sm:p-8">
          <div className="inline-flex h-11 w-11 items-center justify-center rounded-[12px] border border-[var(--border)] bg-[var(--primary-tint)] text-[var(--primary)]">
            <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="font-display text-3xl font-semibold tracking-[-0.015em] text-[var(--text)]">
            {isSkipped
              ? 'Personalização inicial foi pulada'
              : 'Seu onboarding já foi concluído'}
          </h1>
          <p className="text-sm leading-relaxed text-[var(--text-muted)]">
            Suas preferências já estão ativas. Você pode explorar novas recomendações ou refazer
            este guia a qualquer momento.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/descoberta"
              className="inline-flex items-center justify-center gap-2 rounded-[10px] bg-[var(--primary)] px-5 py-2.5 text-sm font-semibold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)]"
            >
              <Compass className="h-4 w-4" aria-hidden="true" />
              Ir para Descoberta
            </Link>
            <Button
              variant="secondary"
              onClick={() => {
                setForceRedo(true);
                setStep(1);
              }}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Refazer personalização
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  const progressPercent = step === 1 ? 33 : step === 2 ? 66 : 100;

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-10">
      {/* Top chrome com barra de progresso, Voltar e Pular */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {step > 1 ? (
              <button
                type="button"
                aria-label="Voltar para etapa anterior"
                onClick={() => setStep((prev) => (prev === 3 ? 2 : 1))}
                className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text)] transition-colors hover:border-[var(--primary)]/50"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
            <div>
              <p className="eyebrow">ETAPA {step} DE 3</p>
              <p className="text-xs text-[var(--text-muted)]">
                Personalização inicial do seu catálogo
              </p>
            </div>
          </div>

          <Button
            variant="ghost"
            disabled={savingStep}
            onClick={() => void handleSkipOnboarding()}
            className="text-xs"
          >
            Pular
          </Button>
        </div>

        <div
          role="progressbar"
          aria-valuenow={progressPercent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Progresso do onboarding"
          className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-muted)]"
        >
          <div
            className="h-full rounded-full bg-[var(--primary)] transition-all duration-300"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>

      {error ? <AlertBanner variant="error" message={error} /> : null}

      {/* ================================================================= */}
      {/* ETAPA 1: GÊNEROS FAVORITOS                                         */}
      {/* ================================================================= */}
      {step === 1 ? (
        <section aria-label="Etapa 1: Gêneros favoritos" className="space-y-6">
          <div className="space-y-1.5">
            <h1 className="font-display text-3xl font-semibold tracking-[-0.015em] text-[var(--text)] sm:text-4xl">
              O que você adora assistir?
            </h1>
            <p className="text-sm text-[var(--text-muted)]">
              Escolha os gêneros que mais combinam com você para calibrar suas primeiras
              recomendações.
            </p>
          </div>

          {loadingGenres ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {Array.from({ length: 8 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-20 animate-pulse rounded-[14px] border border-[var(--border)] bg-[var(--bg-elevated)]"
                />
              ))}
            </div>
          ) : genres.length === 0 ? (
            <Card className="p-6 text-center text-sm text-[var(--text-muted)]">
              Catálogo de gêneros ainda não carregado. Clique em Continuar para avançar.
            </Card>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {genres.map((genre) => {
                const selected = selectedGenreIds.includes(genre.id);
                const Icon = getGenreIcon(genre.name);
                return (
                  <button
                    key={genre.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleGenre(genre.id)}
                    className={`relative flex items-center gap-3 rounded-[14px] border p-4 text-left transition-all ${
                      selected
                        ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--text)] ring-2 ring-[var(--primary)]/25'
                        : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:border-[var(--primary)]/45 hover:text-[var(--text)]'
                    }`}
                  >
                    <span
                      className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] ${
                        selected
                          ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                          : 'bg-[var(--bg-muted)] text-[var(--primary)]'
                      }`}
                    >
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-[var(--text)]">
                      {genre.name}
                    </span>
                    {selected ? (
                      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary)] text-[var(--primary-foreground)]">
                        <Check className="h-3 w-3" aria-hidden="true" />
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-5">
            <span className="text-xs text-[var(--text-muted)]">
              {selectedGenreIds.length === 0
                ? 'Selecione quantos quiser (opcional)'
                : `${selectedGenreIds.length} ${selectedGenreIds.length === 1 ? 'gênero selecionado' : 'gêneros selecionados'}`}
            </span>
            <Button
              variant="primary"
              disabled={savingStep}
              onClick={() => void handleStep1Continue()}
              className="min-w-[180px]"
            >
              <span>{savingStep ? 'Salvando...' : 'Continuar'}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </section>
      ) : null}

      {/* ================================================================= */}
      {/* ETAPA 2: SELEÇÃO RÁPIDA DE JÁ ASSISTIDOS                          */}
      {/* ================================================================= */}
      {step === 2 ? (
        <section aria-label="Etapa 2: Títulos já assistidos" className="space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="space-y-1.5">
              <h1 className="font-display text-3xl font-semibold tracking-[-0.015em] text-[var(--text)] sm:text-4xl">
                Selecione o que você já assistiu
              </h1>
              <p className="text-sm text-[var(--text-muted)]">
                Toque nos pôsteres que já fazem parte da sua história para começar sua coleção e
                evitar recomendações repetidas.
              </p>
            </div>
            <Badge variant="primary" className="self-start sm:self-auto">
              {selectedWatchedList.length}{' '}
              {selectedWatchedList.length === 1 ? 'selecionado' : 'selecionados'}
            </Badge>
          </div>

          {/* Filtro Filmes / Séries */}
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'ALL', label: 'Todos', icon: Sparkles },
                { id: 'MOVIE', label: 'Filmes', icon: Film },
                { id: 'SERIES', label: 'Séries', icon: Tv },
              ] as const
            ).map(({ id, label, icon: Icon }) => {
              const active = mediaFilter === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setMediaFilter(id)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]'
                      : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {loadingTitles ? (
            <div className="flex gap-3 overflow-hidden">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className="aspect-[2/3] w-36 shrink-0 animate-pulse rounded-[12px] bg-[var(--bg-muted)]"
                />
              ))}
            </div>
          ) : (
            <div className="space-y-6">
              {filteredTrending.length > 0 ? (
                <OnboardingCarouselRow
                  title="Em alta agora"
                  icon={<Flame className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />}
                  items={filteredTrending}
                  selectedMap={selectedWatchedMap}
                  keyFn={itemSelectionKey}
                  onToggle={toggleWatchedItem}
                />
              ) : null}

              {mediaFilter !== 'SERIES' && popularMovies.length > 0 ? (
                <OnboardingCarouselRow
                  title="Filmes populares"
                  icon={<Film className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />}
                  items={popularMovies}
                  selectedMap={selectedWatchedMap}
                  keyFn={itemSelectionKey}
                  onToggle={toggleWatchedItem}
                />
              ) : null}

              {mediaFilter !== 'MOVIE' && popularSeries.length > 0 ? (
                <OnboardingCarouselRow
                  title="Séries populares"
                  icon={<Tv className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />}
                  items={popularSeries}
                  selectedMap={selectedWatchedMap}
                  keyFn={itemSelectionKey}
                  onToggle={toggleWatchedItem}
                />
              ) : null}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-5">
            <span className="text-xs text-[var(--text-muted)]">
              {selectedWatchedList.length > 0
                ? `${selectedWatchedList.length} título(s) serão adicionados aos assistidos.`
                : 'Você também pode avançar e marcar títulos depois.'}
            </span>
            <Button
              variant="primary"
              disabled={savingStep}
              onClick={() => void handleStep2Continue()}
              className="min-w-[180px]"
            >
              <span>{savingStep ? 'Registrando...' : 'Continuar'}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </section>
      ) : null}

      {/* ================================================================= */}
      {/* ETAPA 3: FIQUE POR DENTRO & ALERTAS DE LANÇAMENTO                 */}
      {/* ================================================================= */}
      {step === 3 ? (
        <section aria-label="Etapa 3: Recursos e notificações" className="space-y-6">
          <div className="space-y-1.5">
            <h1 className="font-display text-3xl font-semibold tracking-[-0.015em] text-[var(--text)] sm:text-4xl">
              Fique por dentro de cada lançamento
            </h1>
            <p className="text-sm text-[var(--text-muted)]">
              Veja onde assistir no Brasil e receba avisos quando sair episódio
              novo ou lançamento da sua Watchlist.
            </p>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* Prévia visual "Fique por dentro" (Moviebase 8.jpeg adaptado ao Claquet) */}
            <Card className="space-y-4 p-5 sm:p-6">
              <div className="flex items-center justify-between">
                <p className="eyebrow">FIQUE POR DENTRO</p>
                <Badge variant="primary">Catálogo &amp; Streaming BR</Badge>
              </div>

              {featuredShowcase ? (
                <div className="flex gap-4 rounded-[12px] border border-[var(--border)] bg-[var(--bg-muted)] p-3.5">
                  <img
                    src={getTmdbPosterUrl(featuredShowcase.posterPath, 'w342')}
                    alt={featuredShowcase.title}
                    loading="lazy"
                    decoding="async"
                    className="h-28 w-20 shrink-0 rounded-[8px] object-cover"
                  />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="truncate font-display text-xl font-semibold text-[var(--text)]">
                        {featuredShowcase.title}
                      </h2>
                      {featuredShowcase.tmdbRating ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-bold text-[var(--text)]">
                          <Star className="h-3 w-3 fill-[var(--star)] text-[var(--star)]" aria-hidden="true" />
                          {featuredShowcase.tmdbRating.toFixed(1)}
                        </span>
                      ) : null}
                    </div>
                    <p className="line-clamp-2 text-xs leading-relaxed text-[var(--text-muted)]">
                      {featuredShowcase.overview ||
                        'Sinopse completa, elenco, avaliações em baldes e onde assistir no Brasil.'}
                    </p>
                  </div>
                </div>
              ) : null}

              <div className="space-y-2">
                <p className="text-xs font-semibold text-[var(--text)]">Onde assistir no Brasil</p>
                <div className="flex flex-wrap items-center gap-2">
                  {topStreamingLogos.length > 0 ? (
                    topStreamingLogos.map((provider) => {
                      const logo = getProviderLogoUrl(provider.logoPath);
                      return (
                        <div
                          key={provider.id}
                          title={provider.name}
                          className="inline-flex items-center gap-2 rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)] px-2.5 py-1.5"
                        >
                          {logo ? (
                            <img
                              src={logo}
                              alt={provider.name}
                              loading="lazy"
                              decoding="async"
                              className="h-5 w-5 rounded-[4px] object-cover"
                            />
                          ) : null}
                          <span className="text-[11px] font-medium text-[var(--text)]">
                            {provider.name}
                          </span>
                        </div>
                      );
                    })
                  ) : (
                    <span className="text-xs text-[var(--text-muted)]">
                      Links diretos para os seus streamings configurados.
                    </span>
                  )}
                </div>
              </div>

              {/* Cartões inclinados de notificação (Moviebase 2.jpeg) */}
              <div className="space-y-2 pt-1">
                <div className="flex items-center gap-3 rounded-[10px] border border-[var(--primary)]/30 bg-[var(--primary-tint)] px-3.5 py-2.5">
                  <BellRing className="h-4 w-4 shrink-0 text-[var(--primary)]" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-[var(--text)]">
                      Novo episódio disponível hoje
                    </p>
                    <p className="truncate text-[11px] text-[var(--text-muted)]">
                      Acompanhe suas séries sem perder nenhuma estreia
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3 rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)] px-3.5 py-2.5">
                  <Bell className="h-4 w-4 shrink-0 text-[var(--primary)]" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-[var(--text)]">
                      Título da Watchlist chegou ao streaming
                    </p>
                    <p className="truncate text-[11px] text-[var(--text-muted)]">
                      Calendário de estreias e episódios atualizado
                    </p>
                  </div>
                </div>
              </div>
            </Card>

            {/* Controles reais de Notificações */}
            <Card className="flex flex-col justify-between space-y-5 p-5 sm:p-6">
              <div className="space-y-4">
                <div>
                  <p className="eyebrow">ALERTAS PERSONALIZADOS</p>
                  <h2 className="mt-1 font-display text-2xl font-semibold text-[var(--text)]">
                    Não perca nenhum lançamento
                  </h2>
                </div>

                <div className="space-y-3">
                  {STEP_NOTIFICATIONS.map((item) => (
                    <div
                      key={item.category}
                      className="flex items-center justify-between gap-3 rounded-[12px] border border-[var(--border)] bg-[var(--bg-muted)]/60 px-4 py-3"
                    >
                      <div className="space-y-0.5">
                        <p className="text-[13px] font-semibold text-[var(--text)]">{item.label}</p>
                        <p className="text-[11px] text-[var(--text-muted)]">{item.description}</p>
                      </div>
                      <Switch
                        checked={notifState[item.category]}
                        ariaLabel={`Ativar ${item.label}`}
                        size="sm"
                        showStateLabel={false}
                        onChange={(checked) =>
                          setNotifState((prev) => ({ ...prev, [item.category]: checked }))
                        }
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-2.5 border-t border-[var(--border)] pt-4 sm:flex-row sm:items-center sm:justify-between">
                <Button
                  variant="ghost"
                  disabled={savingStep}
                  onClick={() => void handleFinishOnboarding(false)}
                  className="text-xs"
                >
                  Finalizar sem alertas
                </Button>
                <Button
                  variant="primary"
                  disabled={savingStep}
                  onClick={() => void handleFinishOnboarding(true)}
                >
                  <span>
                    {savingStep ? 'Finalizando...' : 'Ativar notificações e finalizar'}
                  </span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </Card>
          </div>
        </section>
      ) : null}
    </div>
  );
}

function OnboardingCarouselRow({
  title,
  icon,
  items,
  selectedMap,
  keyFn,
  onToggle,
}: {
  title: string;
  icon: React.ReactNode;
  items: ContentCardDto[];
  selectedMap: Record<string, ContentCardDto>;
  keyFn: (item: ContentCardDto) => string;
  onToggle: (item: ContentCardDto) => void;
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        {icon}
        <h2 className="font-display text-xl font-semibold text-[var(--text)]">{title}</h2>
      </div>
      <div className="flex gap-3.5 overflow-x-auto pb-2">
        {items.map((item) => {
          const key = keyFn(item);
          const selected = Boolean(selectedMap[key]);
          return (
            <button
              key={key}
              type="button"
              aria-pressed={selected}
              aria-label={`${selected ? 'Remover' : 'Selecionar'} ${item.title}`}
              onClick={() => onToggle(item)}
              className="group w-[132px] shrink-0 text-left sm:w-[148px]"
            >
              <div
                className={`relative aspect-[2/3] overflow-hidden rounded-[12px] border bg-[var(--bg-muted)] transition-all ${
                  selected
                    ? 'border-[var(--primary)] ring-2 ring-[var(--primary)]'
                    : 'border-[var(--border)] group-hover:border-[var(--primary)]/55'
                }`}
              >
                <img
                  src={getTmdbPosterUrl(item.posterPath, 'w342')}
                  alt={`Pôster de ${item.title}`}
                  loading="lazy"
                  decoding="async"
                  className={`h-full w-full object-cover transition-transform duration-200 ${
                    selected ? 'scale-[1.02] brightness-90' : 'group-hover:scale-[1.03]'
                  }`}
                />
                {item.tmdbRating ? (
                  <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-[#0b101b]/80 px-2 py-0.5 text-[10px] font-bold text-white backdrop-blur-sm">
                    <Star className="h-2.5 w-2.5 fill-[var(--star)] text-[var(--star)]" aria-hidden="true" />
                    {item.tmdbRating.toFixed(1)}
                  </span>
                ) : null}
                {selected ? (
                  <span className="absolute bottom-2 right-2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 text-white shadow">
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                ) : null}
              </div>
              <p className="mt-2 line-clamp-1 text-xs font-semibold text-[var(--text)]">
                {item.title}
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">
                {item.type === 'SERIES' ? 'Série' : 'Filme'}
                {item.releaseYear ? ` · ${item.releaseYear}` : ''}
              </p>
            </button>
          );
        })}
      </div>
    </div>
  );
}
