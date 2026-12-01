'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookmarkPlus,
  CheckCircle2,
  Compass,
  Film,
  Popcorn,
  RefreshCw,
  SkipForward,
  Sparkles,
  Star,
  ThumbsDown,
  ThumbsUp,
  Tv,
} from 'lucide-react';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { BrAgeBadge } from '@/components/ui/BrAgeBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { PopcornRating } from '@/components/ui/PopcornRating';
import { useAuth } from '@/context/AuthContext';
import {
  ApiError,
  getPopularContents,
  getTasteProfiles,
  getTmdbPosterUrl,
  recomputeTasteProfile,
  updateLibraryItem,
  updateSettings,
} from '@/lib/api';
import type { ContentCardDto } from '@/lib/types';

const SUGGESTED_GOAL = 5;

export default function OnboardingPage() {
  const router = useRouter();
  const { isAuthenticated, isLoading: authLoading, settings, setSettingsState } = useAuth();

  const [forceRedo, setForceRedo] = useState(false);
  const [hasForceQuery, setHasForceQuery] = useState(false);

  const [deck, setDeck] = useState<ContentCardDto[]>([]);
  const [loadingDeck, setLoadingDeck] = useState(false);
  const [deckError, setDeckError] = useState<string | null>(null);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [interactedIds, setInteractedIds] = useState<Set<number>>(() => new Set());
  const [ratingsMap, setRatingsMap] = useState<Record<number, number | null>>({});

  const [savingAction, setSavingAction] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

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

  const loadDeck = useCallback(async () => {
    setLoadingDeck(true);
    setDeckError(null);
    try {
      const res = await getPopularContents({
        type: 'ALL',
        limit: 16,
        excludeInteracted: true,
      });
      setDeck(res.items ?? []);
      setCurrentIndex(0);
    } catch {
      setDeckError(
        'Não foi possível carregar os títulos populares para o onboarding agora. Você pode tentar novamente ou ir direto para a Descoberta.',
      );
    } finally {
      setLoadingDeck(false);
    }
  }, []);

  useEffect(() => {
    if (!authLoading && isAuthenticated && !alreadyFinished) {
      void loadDeck();
    }
  }, [authLoading, isAuthenticated, alreadyFinished, loadDeck]);

  const currentItem = currentIndex < deck.length ? deck[currentIndex] : null;
  const interactedCount = interactedIds.size;
  const totalCount = deck.length;
  const suggestedTarget = totalCount > 0 ? Math.min(SUGGESTED_GOAL, totalCount) : SUGGESTED_GOAL;
  const progressPercent =
    totalCount > 0 ? Math.min(100, Math.round((interactedCount / totalCount) * 100)) : 0;

  const progressLabel = useMemo(() => {
    if (totalCount === 0) {
      return `${interactedCount} avaliados/interagidos`;
    }
    return `${interactedCount} de ${totalCount} avaliados/interagidos`;
  }, [interactedCount, totalCount]);

  function recordInteractionAndAdvance(contentId: number, message: string) {
    setInteractedIds((prev) => {
      const next = new Set(prev);
      next.add(contentId);
      return next;
    });
    setFeedback(message);
    setCurrentIndex((prev) => prev + 1);
  }

  async function handleLike(item: ContentCardDto) {
    setSavingAction(true);
    setActionError(null);
    try {
      await updateLibraryItem(item.id, { isWatched: true, liked: true });
      recordInteractionAndAdvance(item.id, `Marcado como Gostei: ${item.title}`);
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Não foi possível salvar sua avaliação.',
      );
    } finally {
      setSavingAction(false);
    }
  }

  async function handleDislike(item: ContentCardDto) {
    setSavingAction(true);
    setActionError(null);
    try {
      await updateLibraryItem(item.id, { isWatched: true, liked: false });
      recordInteractionAndAdvance(item.id, `Marcado como Não gostei: ${item.title}`);
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Não foi possível salvar sua avaliação.',
      );
    } finally {
      setSavingAction(false);
    }
  }

  async function handleWishlist(item: ContentCardDto) {
    setSavingAction(true);
    setActionError(null);
    try {
      await updateLibraryItem(item.id, { inWishlist: true });
      recordInteractionAndAdvance(item.id, `Adicionado à Watchlist: ${item.title}`);
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Não foi possível adicionar à Watchlist.',
      );
    } finally {
      setSavingAction(false);
    }
  }

  async function handleRate(item: ContentCardDto, score: number | null) {
    if (score === null) {
      setRatingsMap((prev) => ({ ...prev, [item.id]: null }));
      return;
    }

    setSavingAction(true);
    setActionError(null);
    try {
      await updateLibraryItem(item.id, { rating: score });
      setRatingsMap((prev) => ({ ...prev, [item.id]: score }));
      recordInteractionAndAdvance(
        item.id,
        `Nota ${score} ${score === 1 ? 'balde' : 'baldes'} salva para ${item.title}`,
      );
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Não foi possível registrar a nota em baldes.',
      );
    } finally {
      setSavingAction(false);
    }
  }

  function handleSkipCard(item: ContentCardDto) {
    setActionError(null);
    setFeedback(`Pulado: ${item.title}`);
    setCurrentIndex((prev) => prev + 1);
  }

  function triggerBackgroundTasteRecompute() {
    if (interactedIds.size === 0) return;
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
      // Non-blocking taste profile refresh
    }
  }

  async function handleCompleteOnboarding() {
    setFinishing(true);
    setActionError(null);
    try {
      const updated = await updateSettings({ onboardingStatus: 'COMPLETED' });
      setSettingsState(updated);
      triggerBackgroundTasteRecompute();
      router.push('/descoberta');
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível concluir o onboarding no momento.',
      );
      setFinishing(false);
    }
  }

  async function handleSkipOnboarding() {
    setFinishing(true);
    setActionError(null);
    try {
      const updated = await updateSettings({ onboardingStatus: 'SKIPPED' });
      setSettingsState(updated);
      triggerBackgroundTasteRecompute();
      router.push('/descoberta');
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível pular o onboarding no momento.',
      );
      setFinishing(false);
    }
  }

  if (authLoading) {
    return (
      <div className="mx-auto max-w-2xl py-10">
        <Card className="space-y-4 p-8 text-center">
          <div className="mx-auto h-8 w-44 animate-pulse rounded-lg bg-[var(--bg-muted)]" />
          <p className="text-sm text-[var(--text-muted)]">Preparando sua experiência...</p>
        </Card>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="mx-auto max-w-xl py-8">
        <Card className="space-y-5 p-6 sm:p-8">
          <p className="eyebrow">Onboarding CineMatch</p>
          <h1 className="font-display text-3xl font-semibold tracking-[-0.015em] text-[var(--text)]">
            Entre ou crie uma conta para personalizar seu perfil
          </h1>
          <p className="text-sm leading-relaxed text-[var(--text-muted)]">
            O onboarding salva suas avaliações iniciais de 1 a 6 baldes e sua Watchlist para
            calibrar as recomendações SMART desde o primeiro acesso.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/cadastro"
              className="inline-flex items-center justify-center rounded-lg bg-[var(--primary)] px-5 py-2.5 text-sm font-semibold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)]"
            >
              Criar conta grátis
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg-muted)] px-5 py-2.5 text-sm font-medium text-[var(--text)] hover:border-[var(--primary)]/60"
            >
              Entrar
            </Link>
            <Link
              href="/descoberta"
              className="inline-flex items-center justify-center rounded-lg px-4 py-2.5 text-sm font-medium text-[var(--gold)] hover:underline"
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
          <div className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--primary-tint)] text-[var(--primary)]">
            <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="font-display text-3xl font-semibold tracking-[-0.015em] text-[var(--text)]">
            {isSkipped
              ? 'Personalização inicial já foi pulada'
              : 'Seu onboarding já foi concluído'}
          </h1>
          <p className="text-sm leading-relaxed text-[var(--text-muted)]">
            Você não precisa refazer esta etapa nos próximos logins. Vá direto para a Descoberta ou,
            se preferir, avalie mais alguns títulos populares agora.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/descoberta"
              className="inline-flex items-center gap-2 rounded-lg bg-[var(--primary)] px-5 py-2.5 text-sm font-semibold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)]"
            >
              <Compass className="h-4 w-4" aria-hidden="true" />
              Ir para Descoberta
            </Link>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setForceRedo(true);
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

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {/* Cabeçalho e barra de progresso */}
      <div className="space-y-4 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] p-6 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <p className="eyebrow inline-flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Onboarding opcional
            </p>
            <h1 className="font-display text-3xl font-semibold tracking-[-0.015em] text-[var(--text)] sm:text-4xl">
              Calibre seu gosto em segundos
            </h1>
            <p className="max-w-xl text-sm text-[var(--text-muted)]">
              Avalie alguns títulos que você já conhece (de 1 a 6 baldes, Gostei/Não gostei ou
              Watchlist). Não há mínimo obrigatório — conclua ou pule quando quiser.
            </p>
          </div>
        </div>

        {/* Barra de progresso */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[var(--text)]">{progressLabel}</span>
            <span className="text-[var(--text-muted)]">
              Meta sugerida: {suggestedTarget} títulos (opcional)
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Progresso do onboarding"
            aria-valuenow={interactedCount}
            aria-valuemin={0}
            aria-valuemax={Math.max(totalCount, 1)}
            className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-muted)]"
          >
            <div
              className="h-full rounded-full bg-[var(--primary)] transition-all duration-300"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>

        {/* Ações globais sempre disponíveis */}
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <Button
            type="button"
            disabled={finishing}
            onClick={() => void handleCompleteOnboarding()}
          >
            Concluir agora e ir para Descoberta
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={finishing}
            onClick={() => void handleSkipOnboarding()}
          >
            Pular personalização por enquanto
          </Button>
        </div>
      </div>

      {actionError ? <AlertBanner variant="error" message={actionError} /> : null}
      {feedback ? <AlertBanner variant="success" message={feedback} /> : null}

      {/* Deck de títulos populares */}
      {loadingDeck ? (
        <Card className="space-y-4 p-8 text-center">
          <div className="mx-auto h-72 w-48 animate-pulse rounded-xl bg-[var(--bg-muted)]" />
          <p className="text-sm text-[var(--text-muted)]">
            Carregando filmes e séries populares...
          </p>
        </Card>
      ) : deckError ? (
        <Card className="space-y-4 p-6">
          <AlertBanner variant="error" message={deckError} />
          <div className="flex flex-wrap gap-3">
            <Button type="button" variant="secondary" onClick={() => void loadDeck()}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Tentar novamente
            </Button>
            <Button
              type="button"
              onClick={() => void handleSkipOnboarding()}
              disabled={finishing}
            >
              Ir para Descoberta
            </Button>
          </div>
        </Card>
      ) : currentItem ? (
        <Card className="overflow-hidden p-5 sm:p-7">
          <div className="mb-4 flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>
              Título {currentIndex + 1} de {deck.length}
            </span>
            <Link
              href={`/conteudo/${currentItem.id}`}
              className="font-medium text-[var(--gold)] hover:underline"
            >
              Ver página completa
            </Link>
          </div>

          <div className="flex flex-col gap-6 md:flex-row">
            <div className="mx-auto w-44 shrink-0 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg-muted)] md:mx-0 md:w-52">
              <img
                src={getTmdbPosterUrl(currentItem.posterPath, 'w500')}
                alt={`Pôster de ${currentItem.title}`}
                className="aspect-[2/3] h-full w-full object-cover"
              />
            </div>

            <div className="flex flex-1 flex-col justify-between space-y-5">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge>
                    {currentItem.type === 'MOVIE' ? (
                      <span className="inline-flex items-center gap-1">
                        <Film className="h-3.5 w-3.5" aria-hidden="true" />
                        Filme
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1">
                        <Tv className="h-3.5 w-3.5" aria-hidden="true" />
                        Série
                      </span>
                    )}
                  </Badge>
                  <BrAgeBadge age={currentItem.effectiveBrAge} />
                  {currentItem.tmdbRating !== null ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--gold)]">
                      <Star className="h-3.5 w-3.5 fill-[var(--gold)]" aria-hidden="true" />
                      {currentItem.tmdbRating.toFixed(1)} TMDB
                    </span>
                  ) : null}
                </div>

                <div>
                  <h2 className="font-display text-2xl font-semibold text-[var(--text)] sm:text-3xl">
                    {currentItem.title}
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    {currentItem.releaseYear ?? 'Ano N/I'}
                    {currentItem.genres.length > 0
                      ? ` · ${currentItem.genres.map((g) => g.name).join(', ')}`
                      : ''}
                  </p>
                </div>

                {currentItem.overview ? (
                  <p className="line-clamp-4 text-sm leading-relaxed text-[var(--text-muted)]">
                    {currentItem.overview}
                  </p>
                ) : null}
              </div>

              {/* Avaliação 1..6 baldes */}
              <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--bg-muted)]/60 p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
                  <Popcorn className="h-4 w-4 text-[var(--gold)]" aria-hidden="true" />
                  Avaliar de 1 a 6 baldes (já marca como assistido)
                </div>
                <PopcornRating
                  variant="cards"
                  value={ratingsMap[currentItem.id] ?? null}
                  onChange={(score) => void handleRate(currentItem, score)}
                  disabled={savingAction || finishing}
                  label="Avaliação de 1 a 6 baldes"
                />
              </div>

              {/* Ações rápidas */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={savingAction || finishing}
                  onClick={() => void handleLike(currentItem)}
                >
                  <ThumbsUp className="h-4 w-4 text-[var(--success-text)]" aria-hidden="true" />
                  Gostei
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={savingAction || finishing}
                  onClick={() => void handleDislike(currentItem)}
                >
                  <ThumbsDown className="h-4 w-4 text-[var(--danger-text)]" aria-hidden="true" />
                  Não gostei
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={savingAction || finishing}
                  onClick={() => void handleWishlist(currentItem)}
                >
                  <BookmarkPlus className="h-4 w-4 text-[var(--gold)]" aria-hidden="true" />
                  Watchlist
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={savingAction || finishing}
                  onClick={() => handleSkipCard(currentItem)}
                >
                  <SkipForward className="h-4 w-4" aria-hidden="true" />
                  Pular
                </Button>
              </div>
            </div>
          </div>
        </Card>
      ) : (
        <Card className="space-y-4 p-8 text-center">
          <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--primary-tint)] text-[var(--primary)]">
            <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="font-display text-2xl font-semibold text-[var(--text)]">
            {deck.length === 0
              ? 'Nenhum título novo disponível no momento'
              : 'Você percorreu todos os títulos sugeridos!'}
          </h2>
          <p className="mx-auto max-w-md text-sm text-[var(--text-muted)]">
            Você interagiu com {interactedCount}{' '}
            {interactedCount === 1 ? 'título' : 'títulos'}. Conclua para começar a explorar na
            Descoberta.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <Button
              type="button"
              disabled={finishing}
              onClick={() => void handleCompleteOnboarding()}
            >
              Concluir agora e ir para Descoberta
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button type="button" variant="secondary" onClick={() => void loadDeck()}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Buscar mais títulos
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
