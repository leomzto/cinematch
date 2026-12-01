'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  BookmarkCheck,
  BookmarkPlus,
  Compass,
  Film,
  Flame,
  Popcorn,
  RefreshCw,
  Search,
  SkipForward,
  Sparkles,
  Star,
  ThumbsUp,
  Tv,
  Users,
} from 'lucide-react';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { BrAgeBadge } from '@/components/ui/BrAgeBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { PopcornRating } from '@/components/ui/PopcornRating';
import { useAuth } from '@/context/AuthContext';
import { getDiscovery, getPopularContents, getTmdbPosterUrl } from '@/lib/api';
import type { ContentCardDto, ContentType } from '@/lib/types';

type PopularFilterType = 'ALL' | ContentType;

const POPULAR_FILTERS: Array<{ value: PopularFilterType; label: string }> = [
  { value: 'ALL', label: 'Todos' },
  { value: 'MOVIE', label: 'Filmes' },
  { value: 'SERIES', label: 'Séries' },
];

export default function HomePage() {
  const router = useRouter();
  const { isAuthenticated, settings } = useAuth();

  const [searchQuery, setSearchQuery] = useState('');
  const [popularType, setPopularType] = useState<PopularFilterType>('ALL');
  const [popularItems, setPopularItems] = useState<ContentCardDto[]>([]);
  const [popularLoading, setPopularLoading] = useState(true);
  const [popularError, setPopularError] = useState<string | null>(null);

  const [previewItems, setPreviewItems] = useState<ContentCardDto[]>([]);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [previewBucket, setPreviewBucket] = useState<number | null>(5);
  const [previewHint, setPreviewHint] = useState<string | null>(null);

  const loadPopular = useCallback(async (type: PopularFilterType) => {
    setPopularLoading(true);
    setPopularError(null);
    try {
      const res = await getPopularContents({ type, limit: 12 });
      setPopularItems(res.items ?? []);
    } catch {
      setPopularError(
        'Não foi possível carregar os títulos em alta agora. Verifique sua conexão ou tente novamente.',
      );
    } finally {
      setPopularLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPopular(popularType);
  }, [popularType, loadPopular]);

  useEffect(() => {
    let cancelled = false;
    async function loadPreview() {
      try {
        const res = await getDiscovery({ type: 'MOVIE', limit: 6 });
        if (!cancelled && res.items.length > 0) {
          setPreviewItems(res.items);
          setPreviewIndex(0);
          return;
        }
      } catch {
        // Fallback silently to popular items below
      }
      if (!cancelled) {
        try {
          const pop = await getPopularContents({ type: 'ALL', limit: 6 });
          if (!cancelled && pop.items.length > 0) {
            setPreviewItems(pop.items);
            setPreviewIndex(0);
          }
        } catch {
          // Keep preview empty gracefully if offline
        }
      }
    }
    void loadPreview();
    return () => {
      cancelled = true;
    };
  }, []);

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = searchQuery.trim();
    if (trimmed.length > 0) {
      router.push(`/busca?q=${encodeURIComponent(trimmed)}`);
      return;
    }
    router.push('/busca');
  }

  const effectivePreviewList = previewItems.length > 0 ? previewItems : popularItems;
  const activePreview =
    effectivePreviewList.length > 0
      ? effectivePreviewList[previewIndex % effectivePreviewList.length]
      : null;

  function handlePreviewNext(actionLabel?: string) {
    if (effectivePreviewList.length === 0) return;
    if (actionLabel) {
      setPreviewHint(actionLabel);
    }
    setPreviewIndex((prev) => (prev + 1) % effectivePreviewList.length);
  }

  return (
    <div className="space-y-12 sm:space-y-16">
      {/* Hero principal */}
      <section className="relative overflow-hidden rounded-3xl border border-[var(--border)] bg-gradient-to-br from-[var(--bg-elevated)] via-[var(--bg-elevated)] to-[var(--bg-muted)] p-6 sm:p-10 lg:p-12">
        <div className="relative z-10 max-w-3xl space-y-6">
          <Badge className="border-[var(--primary)]/40 bg-[var(--primary)]/10 text-[var(--primary)]">
            <Popcorn className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Avaliações de 1 a 6 baldes · Descoberta &amp; Modo Coop
          </Badge>

          <h1 className="text-3xl font-bold tracking-tight text-[var(--text)] sm:text-4xl lg:text-5xl">
            Descubra, avalie e decida o que assistir juntos
          </h1>

          <p className="max-w-2xl text-base leading-relaxed text-[var(--text-muted)] sm:text-lg">
            Explore filmes e séries com swipe inteligente, dê notas de 1 a 6 baldes, acompanhe
            suas temporadas sem spoilers e vote em tempo real com amigos no Modo Coop.
          </p>

          {/* Barra de busca pública integrada */}
          <form
            onSubmit={handleSearchSubmit}
            role="search"
            aria-label="Buscar no catálogo CineMatch"
            className="flex flex-col gap-2.5 sm:flex-row sm:items-center"
          >
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Buscar filmes, séries, atores ou franquias..."
                aria-label="Buscar filmes, séries, atores ou franquias"
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] py-3 pl-10 pr-4 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)]/70 focus:border-[var(--primary)] focus:outline-none"
              />
            </div>
            <Button type="submit" className="shrink-0 py-3 sm:px-6">
              Buscar
            </Button>
          </form>

          {/* CTAs principais */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/descoberta"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-5 py-3 text-sm font-semibold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)]"
            >
              <Compass className="h-4 w-4" aria-hidden="true" />
              Explorar Descoberta
            </Link>

            {isAuthenticated ? (
              <>
                <Link
                  href="/biblioteca"
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg-muted)] px-5 py-3 text-sm font-medium text-[var(--text)] transition-colors hover:border-[var(--primary)]/60"
                >
                  <BookmarkCheck className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                  Minha Biblioteca
                </Link>
                <Link
                  href="/recomendacoes"
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg-muted)] px-5 py-3 text-sm font-medium text-[var(--text)] transition-colors hover:border-[var(--primary)]/60"
                >
                  <Sparkles className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                  Recomendações
                </Link>
                <Link
                  href="/coop"
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg-muted)] px-5 py-3 text-sm font-medium text-[var(--text)] transition-colors hover:border-[var(--primary)]/60"
                >
                  <Users className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                  Coop
                </Link>
              </>
            ) : (
              <>
                <Link
                  href="/cadastro"
                  className="inline-flex items-center justify-center rounded-xl border border-[var(--primary)]/50 bg-[var(--primary)]/10 px-5 py-3 text-sm font-semibold text-[var(--primary)] transition-colors hover:bg-[var(--primary)]/20"
                >
                  Criar conta grátis
                </Link>
                <Link
                  href="/login"
                  className="inline-flex items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--bg-muted)] px-5 py-3 text-sm font-medium text-[var(--text)] transition-colors hover:border-[var(--primary)]/60"
                >
                  Entrar
                </Link>
              </>
            )}
          </div>

          {isAuthenticated && settings?.onboardingStatus === 'PENDING' ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--primary)]/30 bg-[var(--primary)]/10 px-4 py-3 text-sm">
              <span className="text-[var(--text)]">
                Quer calibrar suas recomendações em segundos? Avalie alguns títulos no onboarding.
              </span>
              <Link
                href="/onboarding"
                className="inline-flex items-center gap-1 font-semibold text-[var(--primary)] hover:underline"
              >
                Personalizar agora
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          ) : null}
        </div>
      </section>

      {/* Seção 1: Descoberta com 6 baldes & Swipe + prévia interativa ao vivo */}
      <section
        aria-labelledby="descoberta-preview-heading"
        className="grid gap-6 rounded-3xl border border-[var(--border)] bg-[var(--bg-elevated)] p-6 sm:p-8 lg:grid-cols-12 lg:items-center"
      >
        <div className="space-y-4 lg:col-span-6">
          <Badge className="border-[var(--primary)]/40 text-[var(--primary)]">
            <Compass className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Descoberta com 6 baldes &amp; Swipe
          </Badge>
          <h2
            id="descoberta-preview-heading"
            className="text-2xl font-bold tracking-tight text-[var(--text)] sm:text-3xl"
          >
            Swipe rápido para encontrar o filme ou série ideal
          </h2>
          <p className="text-sm leading-relaxed text-[var(--text-muted)] sm:text-base">
            Navegue por cartões inteligentes, salve na Watchlist com um toque e avalie na escala de{' '}
            <strong className="text-[var(--text)]">1 a 6 baldes</strong> — de 1 a 3 marca como Não
            Gostou e de 4 a 6 como Gostou automaticamente, alimentando seu gosto pessoal.
          </p>

          <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-muted)]/60 p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Escala oficial CineMatch (1 a 6 baldes)
              </span>
              {previewBucket ? (
                <span className="text-xs font-medium text-[var(--primary)]">
                  {previewBucket} {previewBucket === 1 ? 'balde' : 'baldes'} ·{' '}
                  {previewBucket >= 4 ? 'Gostou' : 'Não gostou'}
                </span>
              ) : null}
            </div>
            <PopcornRating
              value={previewBucket}
              onChange={(next) => setPreviewBucket(next)}
              label="Prévia da avaliação de 1 a 6 baldes"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/descoberta"
              className="inline-flex items-center gap-2 rounded-xl bg-[var(--primary)] px-4 py-2.5 text-sm font-semibold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)]"
            >
              Abrir Descoberta
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            {!isAuthenticated ? (
              <Link
                href="/cadastro"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--primary)] hover:underline"
              >
                Criar conta para salvar seu deck
              </Link>
            ) : null}
          </div>
        </div>

        {/* Prévia interativa ao vivo */}
        <div className="lg:col-span-6">
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--primary)]">
                Prévia interativa ao vivo
              </span>
              {effectivePreviewList.length > 0 ? (
                <span className="text-xs text-[var(--text-muted)]">
                  {(previewIndex % effectivePreviewList.length) + 1} de {effectivePreviewList.length}
                </span>
              ) : null}
            </div>

            {activePreview ? (
              <div className="space-y-4">
                <div className="flex flex-col gap-4 sm:flex-row">
                  <Link
                    href={`/conteudo/${activePreview.id}`}
                    className="mx-auto block w-36 shrink-0 overflow-hidden rounded-xl border border-[var(--border)] sm:mx-0"
                  >
                    <img
                      src={getTmdbPosterUrl(activePreview.posterPath, 'w342')}
                      alt={`Pôster de ${activePreview.title}`}
                      className="aspect-[2/3] h-full w-full object-cover"
                    />
                  </Link>
                  <div className="flex flex-1 flex-col justify-between space-y-2.5">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge>
                          {activePreview.type === 'MOVIE' ? 'Filme' : 'Série'}
                        </Badge>
                        <BrAgeBadge age={activePreview.effectiveBrAge} />
                        {activePreview.tmdbRating !== null ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-400">
                            <Star className="h-3.5 w-3.5 fill-amber-400" aria-hidden="true" />
                            {activePreview.tmdbRating.toFixed(1)}
                          </span>
                        ) : null}
                      </div>
                      <Link
                        href={`/conteudo/${activePreview.id}`}
                        className="block text-lg font-bold text-[var(--text)] hover:text-[var(--primary)]"
                      >
                        {activePreview.title}
                      </Link>
                      <p className="text-xs text-[var(--text-muted)]">
                        {activePreview.releaseYear ?? 'Ano N/I'}
                        {activePreview.genres.length > 0
                          ? ` · ${activePreview.genres
                              .slice(0, 3)
                              .map((g) => g.name)
                              .join(', ')}`
                          : ''}
                      </p>
                      {activePreview.overview ? (
                        <p className="line-clamp-3 text-xs leading-relaxed text-[var(--text-muted)]">
                          {activePreview.overview}
                        </p>
                      ) : null}
                    </div>

                    <Link
                      href={`/conteudo/${activePreview.id}`}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[var(--primary)] hover:underline"
                    >
                      Ver detalhes completos
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                </div>

                {previewHint ? (
                  <p className="rounded-xl bg-[var(--bg-muted)] px-3 py-2 text-xs text-[var(--text-muted)]">
                    {previewHint}{' '}
                    {!isAuthenticated ? (
                      <Link href="/cadastro" className="font-semibold text-[var(--primary)] hover:underline">
                        Crie uma conta grátis
                      </Link>
                    ) : (
                      <Link href="/descoberta" className="font-semibold text-[var(--primary)] hover:underline">
                        Continuar na Descoberta
                      </Link>
                    )}
                  </p>
                ) : null}

                <div className="grid grid-cols-3 gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    className="px-3 py-2 text-xs"
                    onClick={() =>
                      handlePreviewNext(`"${activePreview.title}" marcado na prévia como Gostei!`)
                    }
                  >
                    <ThumbsUp className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                    Gostei
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    className="px-3 py-2 text-xs"
                    onClick={() =>
                      handlePreviewNext(`"${activePreview.title}" salvo na prévia de Watchlist!`)
                    }
                  >
                    <BookmarkPlus className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
                    Watchlist
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className="px-3 py-2 text-xs"
                    onClick={() => handlePreviewNext()}
                  >
                    <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                    Próximo
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-3 py-6 text-center">
                <p className="text-sm text-[var(--text-muted)]">
                  Explore o deck completo de cartões na página de Descoberta.
                </p>
                <Link
                  href="/descoberta"
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--primary)] hover:underline"
                >
                  Ir para Descoberta
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Seção 2 & 3: Recomendações Inteligentes (Modo SMART) e Modo Coop em Tempo Real */}
      <section aria-label="Recursos principais do CineMatch" className="grid gap-6 md:grid-cols-2">
        <Card className="flex flex-col justify-between space-y-5 p-6 sm:p-7">
          <div className="space-y-3">
            <div className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--primary)]/15 text-[var(--primary)]">
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            </div>
            <Badge className="border-[var(--primary)]/30 text-[var(--primary)]">Modo SMART</Badge>
            <h2 className="text-xl font-bold text-[var(--text)]">
              Recomendações Inteligentes (Modo SMART)
            </h2>
            <p className="text-sm leading-relaxed text-[var(--text-muted)]">
              Compatibilidade transparente que explica exatamente por que cada título combina com o
              seu perfil de gosto — ajustável por gêneros, diretores, franquias e notas em 1 a 6
              baldes.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href={isAuthenticated ? '/recomendacoes' : '/cadastro'}
              className="inline-flex items-center gap-2 rounded-xl bg-[var(--bg-muted)] px-4 py-2.5 text-sm font-semibold text-[var(--text)] transition-colors hover:border-[var(--primary)]/60 hover:text-[var(--primary)]"
            >
              {isAuthenticated ? 'Ver minhas recomendações' : 'Ativar meu Modo SMART'}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            {isAuthenticated ? (
              <Link
                href="/perfil/gosto"
                className="text-sm font-medium text-[var(--primary)] hover:underline"
              >
                Ajustar perfil de gosto
              </Link>
            ) : null}
          </div>
        </Card>

        <Card className="flex flex-col justify-between space-y-5 p-6 sm:p-7">
          <div className="space-y-3">
            <div className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--accent)]/15 text-[var(--accent)]">
              <Users className="h-5 w-5" aria-hidden="true" />
            </div>
            <Badge className="border-[var(--accent)]/30 text-[var(--accent)]">Tempo real</Badge>
            <h2 className="text-xl font-bold text-[var(--text)]">
              Modo Coop em Tempo Real
            </h2>
            <p className="text-sm leading-relaxed text-[var(--text-muted)]">
              Crie uma sala privada com amigos, família ou casal, vote ao vivo nos mesmos títulos e
              chegue ao match perfeito por quórum ou sorteio instantâneo — sem discussão infinita.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href={isAuthenticated ? '/coop' : '/cadastro'}
              className="inline-flex items-center gap-2 rounded-xl bg-[var(--bg-muted)] px-4 py-2.5 text-sm font-semibold text-[var(--text)] transition-colors hover:border-[var(--primary)]/60 hover:text-[var(--primary)]"
            >
              {isAuthenticated ? 'Abrir salas Coop' : 'Criar sala Coop grátis'}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </Card>
      </section>

      {/* Vitrine de Títulos Populares / Em Alta */}
      <section aria-labelledby="populares-heading" className="space-y-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--primary)]">
              <Flame className="h-4 w-4" aria-hidden="true" />
              Catálogo público CineMatch
            </div>
            <h2 id="populares-heading" className="text-2xl font-bold text-[var(--text)]">
              Títulos Populares e Em Alta
            </h2>
            <p className="text-sm text-[var(--text-muted)]">
              Clique em qualquer filme ou série para ver sinopse, elenco, streamings e classificação.
            </p>
          </div>

          <div
            role="group"
            aria-label="Filtrar vitrine de populares"
            className="inline-flex rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] p-1"
          >
            {POPULAR_FILTERS.map((filter) => {
              const active = popularType === filter.value;
              return (
                <button
                  key={filter.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setPopularType(filter.value)}
                  className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors sm:text-sm ${
                    active
                      ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {filter.label}
                </button>
              );
            })}
          </div>
        </div>

        {popularLoading ? (
          <div
            aria-label="Carregando títulos populares"
            className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6"
          >
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="h-72 animate-pulse rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)]"
              />
            ))}
          </div>
        ) : popularError ? (
          <Card className="space-y-4 p-6">
            <AlertBanner variant="error" message={popularError} />
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                variant="secondary"
                className="px-3.5 py-2 text-xs"
                onClick={() => void loadPopular(popularType)}
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Tentar novamente
              </Button>
              <Link
                href="/busca"
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] px-3.5 py-2 text-xs font-medium text-[var(--text)] hover:border-[var(--primary)]/60"
              >
                Ir para Busca
              </Link>
            </div>
          </Card>
        ) : popularItems.length === 0 ? (
          <Card className="space-y-3 p-6 text-center">
            <p className="text-sm text-[var(--text-muted)]">
              Nenhum título em alta disponível no momento para este filtro.
            </p>
            <div>
              <Link
                href="/busca"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--primary)] hover:underline"
              >
                Explorar catálogo na Busca
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </Card>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {popularItems.map((item) => (
              <Link
                key={item.id}
                href={`/conteudo/${item.id}`}
                className="group flex flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] transition-colors hover:border-[var(--primary)]/70"
              >
                <div className="relative aspect-[2/3] w-full overflow-hidden bg-[var(--bg-muted)]">
                  <img
                    src={getTmdbPosterUrl(item.posterPath, 'w342')}
                    alt={`Pôster de ${item.title}`}
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                  <div className="absolute left-2 top-2">
                    <Badge className="bg-[var(--bg)]/85 backdrop-blur">
                      {item.type === 'MOVIE' ? (
                        <span className="inline-flex items-center gap-1">
                          <Film className="h-3 w-3" aria-hidden="true" />
                          Filme
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1">
                          <Tv className="h-3 w-3" aria-hidden="true" />
                          Série
                        </span>
                      )}
                    </Badge>
                  </div>
                  <div className="absolute right-2 top-2">
                    <BrAgeBadge age={item.effectiveBrAge} />
                  </div>
                </div>

                <div className="flex flex-1 flex-col justify-between gap-2 p-3">
                  <h3 className="line-clamp-2 text-sm font-semibold text-[var(--text)] group-hover:text-[var(--primary)]">
                    {item.title}
                  </h3>
                  <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                    <span>{item.releaseYear ?? '—'}</span>
                    <span className="inline-flex items-center gap-1 font-medium text-amber-400">
                      <Star className="h-3.5 w-3.5 fill-amber-400" aria-hidden="true" />
                      {item.tmdbRating !== null ? item.tmdbRating.toFixed(1) : '—'}
                    </span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
