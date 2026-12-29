'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookmarkCheck,
  CalendarDays,
  Compass,
  Flame,
  Heart,
  RefreshCw,
  Search,
  SkipForward,
  Sparkles,
  ThumbsUp,
} from 'lucide-react';
import { PosterCard } from '@/components/content/PosterCard';
import { QuickActionsSheet } from '@/components/content/QuickActionsSheet';
import { RadarCarousel } from '@/components/home/RadarCarousel';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Button } from '@/components/ui/Button';
import { PopcornRating } from '@/components/ui/PopcornRating';
import { useAuth } from '@/context/AuthContext';
import {
  getCollections,
  getDiscovery,
  getPopularContents,
  getRecommendations,
  getReleaseAlerts,
  getStatsOverview,
  getTimeline,
  getTmdbBackdropUrl,
  getTmdbPosterUrl,
  getTrends,
} from '@/lib/api';
import { getSocialFeed, type SocialFeedItemDto } from '@/lib/social-api';
import type {
  ContentCardDto,
  ContentType,
  RecommendationItemDto,
  ReleaseAlertItemDto,
  StatsOverviewDto,
  TimelineItemDto,
  TrendContentItemDto,
} from '@/lib/types';

type PopularFilterType = 'ALL' | ContentType;

const POPULAR_FILTERS: Array<{ value: PopularFilterType; label: string }> = [
  { value: 'ALL', label: 'Todos' },
  { value: 'MOVIE', label: 'Filmes' },
  { value: 'SERIES', label: 'Séries' },
];

function formatEditorialDatePt(date = new Date()): string {
  const formatted = new Intl.DateTimeFormat('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(date);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

function tmdbScoreToBucket(tmdbRating: number | null | undefined): number {
  if (typeof tmdbRating !== 'number' || tmdbRating <= 0) return 5;
  return Math.max(1, Math.min(6, Math.round((tmdbRating / 10) * 6)));
}

function formatActivityTitle(item: TimelineItemDto): string {
  const title = item.content?.title ?? 'um título';
  switch (item.type) {
    case 'RATING_CHANGED':
      return `Você avaliou ${title}`;
    case 'WISHLIST_ADDED':
      return `${title} entrou na sua watchlist`;
    case 'MOVIE_WATCHED':
    case 'SERIES_COMPLETED':
    case 'EPISODE_WATCHED':
      return `Você assistiu ${title}`;
    case 'FAVORITE_ADDED':
      return `${title} entrou nos favoritos`;
    default:
      return item.content ? `Atividade em ${title}` : 'Atividade recente';
  }
}

function formatActivitySubtitle(item: TimelineItemDto): string {
  const date = new Date(item.occurredAt);
  const dateLabel = Number.isNaN(date.getTime())
    ? ''
    : new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' }).format(date);
  if (typeof item.rating === 'number' && item.rating >= 1) {
    return `${item.rating} de 6 baldes${dateLabel ? ` · ${dateLabel}` : ''}`;
  }
  if (item.type === 'WISHLIST_ADDED') {
    return `Watchlist${dateLabel ? ` · ${dateLabel}` : ''}`;
  }
  return dateLabel || 'No seu histórico';
}

export default function HomePage() {
  const router = useRouter();
  const { isAuthenticated, user, settings } = useAuth();

  // Público & Descoberta prévia
  const [searchQuery, setSearchQuery] = useState('');
  const [popularType, setPopularType] = useState<PopularFilterType>('ALL');
  const [popularItems, setPopularItems] = useState<ContentCardDto[]>([]);
  const [popularLoading, setPopularLoading] = useState(true);
  const [popularError, setPopularError] = useState<string | null>(null);

  const [previewItems, setPreviewItems] = useState<ContentCardDto[]>([]);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [previewBucket, setPreviewBucket] = useState<number | null>(5);
  const [previewHint, setPreviewHint] = useState<string | null>(null);

  // Dashboard autenticado ("02 · Meu cinema")
  const [stats, setStats] = useState<StatsOverviewDto | null>(null);
  const [recommendations, setRecommendations] = useState<RecommendationItemDto[]>([]);
  const [timeline, setTimeline] = useState<TimelineItemDto[]>([]);
  const [collectionsCount, setCollectionsCount] = useState<number | null>(null);
  const [releaseAlerts, setReleaseAlerts] = useState<ReleaseAlertItemDto[]>([]);
  const [trendingPreview, setTrendingPreview] = useState<TrendContentItemDto[]>([]);
  const [socialFeed, setSocialFeed] = useState<SocialFeedItemDto[]>([]);
  const [quickActionItem, setQuickActionItem] = useState<ContentCardDto | null>(null);

  const loadPopular = useCallback(async (type: PopularFilterType) => {
    setPopularLoading(true);
    setPopularError(null);
    try {
      const res = await getPopularContents({ type, limit: 5 });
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
    if (!isAuthenticated) {
      void loadPopular(popularType);
    }
  }, [isAuthenticated, popularType, loadPopular]);

  useEffect(() => {
    if (isAuthenticated) return;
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
        // Fallback silencioso para populares
      }
      if (!cancelled) {
        try {
          const pop = await getPopularContents({ type: 'ALL', limit: 6 });
          if (!cancelled && pop.items.length > 0) {
            setPreviewItems(pop.items);
            setPreviewIndex(0);
          }
        } catch {
          // Offline fallback silencioso
        }
      }
    }
    void loadPreview();
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;

    async function loadDashboardData() {
      const [statsRes, recsRes, timelineRes, colsRes, alertsRes, trendsRes, feedRes] = await Promise.all([
        typeof getStatsOverview === 'function' ? getStatsOverview().catch(() => null) : null,
        typeof getRecommendations === 'function' ? getRecommendations().catch(() => null) : null,
        typeof getTimeline === 'function'
          ? getTimeline({ page: 1, limit: 4 }).catch(() => null)
          : null,
        typeof getCollections === 'function'
          ? getCollections({ includeDeleted: false }).catch(() => null)
          : null,
        typeof getReleaseAlerts === 'function' ? getReleaseAlerts().catch(() => []) : [],
        typeof getTrends === 'function'
          ? getTrends({ type: 'ALL', category: 'TRENDING', limit: 6 }).catch(() => null)
          : null,
        typeof getSocialFeed === 'function'
          ? getSocialFeed(6).catch(() => ({ items: [] }))
          : { items: [] },
      ]);

      if (cancelled) return;
      if (statsRes) setStats(statsRes);
      if (recsRes?.sections) {
        const flattened = recsRes.sections.flatMap((section) => section.items);
        setRecommendations(flattened);
        if (flattened.length === 0) {
          void loadPopular('ALL');
        }
      } else {
        void loadPopular('ALL');
      }
      if (timelineRes?.items) {
        setTimeline(timelineRes.items);
      }
      if (Array.isArray(colsRes)) {
        setCollectionsCount(colsRes.length);
      }
      if (Array.isArray(alertsRes)) {
        setReleaseAlerts(alertsRes);
      }
      if (trendsRes?.sections?.trending?.items) {
        setTrendingPreview(trendsRes.sections.trending.items.slice(0, 6));
      }
      if (Array.isArray(feedRes?.items)) {
        setSocialFeed(feedRes.items);
      }
    }

    void loadDashboardData();
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated]);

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

  const featuredPublicItem = popularItems[0] ?? activePreview;
  const coopPreviewItem = popularItems[1] ?? popularItems[0] ?? activePreview;
  const curatedPublicGrid = useMemo(() => popularItems.slice(0, 5), [popularItems]);

  // =========================================================================
  // 02 · MEU CINEMA (Dashboard Autenticado — Figma Frames 2:3 e 2:13)
  // =========================================================================
  if (isAuthenticated) {
    const firstName =
      user?.displayName?.trim().split(/\s+/)[0] ||
      user?.email?.split('@')[0] ||
      'cinéfilo';
    const featuredRec = recommendations[0] ?? null;
    const featuredItem = featuredRec?.content ?? featuredPublicItem;
    const featuredBackdrop = featuredItem
      ? getTmdbBackdropUrl(featuredItem.backdropPath, 'w1280') ||
        getTmdbPosterUrl(featuredItem.posterPath, 'w780')
      : null;

    const chosenForYou =
      recommendations.length > 1
        ? recommendations.slice(1, 4).map((r) => ({
            content: r.content,
            reason: r.factors?.simple || 'Alinhado ao seu olhar',
          }))
        : popularItems.slice(0, 3).map((item) => ({
            content: item,
            reason:
              item.genres[0]?.name
                ? `Para quem explora ${item.genres[0].name}`
                : 'Em alta no catálogo',
          }));

    const currentMonthName = new Intl.DateTimeFormat('pt-BR', { month: 'long' }).format(
      new Date(),
    );

    return (
      <div className="space-y-10" data-testid="meu-cinema-dashboard">
        {/* Banner de onboarding pendente */}
        {settings?.onboardingStatus === 'PENDING' ? (
          <div className="flex flex-col justify-between gap-4 rounded-[8px] border border-[var(--gold)]/35 bg-[var(--gold-tint)] p-4 sm:flex-row sm:items-center">
            <div className="space-y-1">
              <p className="text-[13px] font-semibold text-[var(--text)]">
                Complete sua personalização inicial em menos de 1 minuto
              </p>
              <p className="text-[12px] text-[var(--text-muted)]">
                Marque alguns filmes e séries populares para calibrar seu Modo SMART logo no início.
              </p>
            </div>
            <Link
              href="/onboarding"
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-[6px] bg-[var(--primary)] px-4 py-2 text-[12px] font-bold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)]"
            >
              Personalizar agora
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        ) : null}

        {/* Cabeçalho editorial */}
        <section className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-2">
            <p className="eyebrow">SEU REPERTÓRIO, EM MOVIMENTO</p>
            <h1 className="font-display text-[37px] font-medium leading-[1.12] text-[var(--text)] sm:text-[43px]">
              Bom te ver, {firstName}.
            </h1>
            <p className="text-[13px] text-[var(--text-muted)]">
              Tem uma boa história esperando por você hoje.
            </p>
          </div>

          <div className="hidden h-[34px] shrink-0 items-center rounded-[5px] bg-[var(--bg-muted)] px-3.5 text-[11px] text-[var(--text-muted)] sm:inline-flex">
            {formatEditorialDatePt()}
          </div>
        </section>

        {/* Bento 1: História para hoje + Seu repertório */}
        <section className="grid gap-6 lg:grid-cols-[1.65fr_1fr]">
          <div className="relative flex min-h-[286px] flex-col justify-between overflow-hidden rounded-[9px] border border-[var(--border)]/70 bg-[var(--bg-elevated)] p-6 sm:min-h-[330px] sm:p-8">
            {featuredBackdrop ? (
              <img
                src={featuredBackdrop}
                alt=""
                aria-hidden="true"
                fetchPriority="high"
                decoding="async"
                className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-55"
              />
            ) : null}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0b101b]/95 via-[#0b101b]/75 to-[#0b101b]/20"
            />

            <div className="relative z-10 max-w-md space-y-3">
              <p className="eyebrow">UMA HISTÓRIA PARA HOJE</p>
              <h2 className="font-display text-[38px] font-medium leading-[1.02] text-[#f3f0ec] sm:text-[50px]">
                {featuredItem ? featuredItem.title : 'Sua próxima descoberta'}
              </h2>
              <p className="text-[11px] text-[#d9d4cd] sm:text-[12px]">
                {featuredItem
                  ? [
                      featuredItem.genres.slice(0, 2).map((g) => g.name).join(', '),
                      featuredItem.releaseYear,
                      featuredItem.runtimeMinutes ? `${featuredItem.runtimeMinutes} min` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : 'Curadoria personalizada pronta para explorar'}
              </p>
            </div>

            <div className="relative z-10 mt-6">
              <Link
                href={featuredItem ? `/conteudo/${featuredItem.id}` : '/descoberta'}
                className="inline-flex h-[44px] w-full items-center justify-center gap-2 rounded-[6px] bg-[var(--primary)] px-5 text-[12px] font-bold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)] sm:w-auto"
              >
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
                <span>{featuredItem ? 'Ver detalhes' : 'Explorar Descoberta'}</span>
              </Link>
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-[9px] border border-[var(--border)]/70 bg-[var(--bg-elevated)] p-6">
            <div className="space-y-1.5">
              <p className="eyebrow">SEU REPERTÓRIO</p>
              <h2 className="font-display text-[26px] font-medium leading-tight text-[var(--text)]">
                Cada história conta.
              </h2>
            </div>

            <div className="mt-6 grid grid-cols-3 gap-4 sm:grid-cols-2 sm:gap-y-6">
              <Link href="/biblioteca" className="group space-y-1">
                <p className="text-[30px] font-normal leading-none text-[var(--text)] transition-colors group-hover:text-[var(--gold)]">
                  {stats?.totals.watchedMovies ?? 0}
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">filmes assistidos</p>
              </Link>
              <Link href="/series" className="group space-y-1">
                <p className="text-[30px] font-normal leading-none text-[var(--text)] transition-colors group-hover:text-[var(--gold)]">
                  {stats?.totals.watchedSeries ?? 0}
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">séries assistidas</p>
              </Link>
              <Link href="/estatisticas" className="group hidden space-y-1 sm:block">
                <p className="text-[30px] font-normal leading-none text-[var(--text)] transition-colors group-hover:text-[var(--gold)]">
                  {stats?.topGenres.length ?? 0}
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">gêneros explorados</p>
              </Link>
              <Link href="/colecoes" className="group space-y-1">
                <p className="text-[30px] font-normal leading-none text-[var(--text)] transition-colors group-hover:text-[var(--gold)]">
                  {collectionsCount ?? 0}
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">listas criadas</p>
              </Link>
            </div>
          </div>
        </section>

        {/* Acessos rápidos com prévias: Tendências, Lançamentos e Recomendações */}
        <section aria-label="Acessos rápidos" className="grid gap-4 md:grid-cols-3">
          <Link
            href="/tendencias"
            className="group flex flex-col justify-between gap-3 rounded-[9px] border border-[var(--border)]/70 bg-[var(--bg-elevated)] p-5 transition-colors hover:border-[var(--gold)]/55"
          >
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--gold)]">
                  <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                  Tendências
                </span>
                <ArrowRight
                  className="h-4 w-4 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--gold)]"
                  aria-hidden="true"
                />
              </div>
              <h2 className="font-display text-[22px] font-medium text-[var(--text)]">
                Em alta e nos cinemas
              </h2>
              <p className="line-clamp-2 text-[12px] text-[var(--text-muted)]">
                {trendingPreview.length > 0
                  ? `Destaques agora: ${trendingPreview
                      .slice(0, 2)
                      .map((t) => t.title)
                      .join(', ')}.`
                  : 'Veja o que está em alta, mais populares, em cartaz e mais aguardados.'}
              </p>
            </div>
          </Link>

          <Link
            href="/calendario"
            className="group flex flex-col justify-between gap-3 rounded-[9px] border border-[var(--border)]/70 bg-[var(--bg-elevated)] p-5 transition-colors hover:border-[var(--gold)]/55"
          >
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--gold)]">
                  <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                  Lançamentos
                </span>
                <ArrowRight
                  className="h-4 w-4 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--gold)]"
                  aria-hidden="true"
                />
              </div>
              <h2 className="font-display text-[22px] font-medium text-[var(--text)]">
                Estreias e episódios
              </h2>
              <p className="line-clamp-2 text-[12px] text-[var(--text-muted)]">
                {releaseAlerts.length > 0
                  ? `${releaseAlerts.length} alerta(s) ativo(s) no seu radar de estreias.`
                  : 'Acompanhe próximas estreias de filmes, temporadas e novos episódios.'}
              </p>
            </div>
          </Link>

          <Link
            href="/recomendacoes"
            className="group flex flex-col justify-between gap-3 rounded-[9px] border border-[var(--border)]/70 bg-[var(--bg-elevated)] p-5 transition-colors hover:border-[var(--gold)]/55"
          >
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--gold)]">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  Recomendações
                </span>
                <ArrowRight
                  className="h-4 w-4 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--gold)]"
                  aria-hidden="true"
                />
              </div>
              <h2 className="font-display text-[22px] font-medium text-[var(--text)]">
                Feitas para o seu perfil
              </h2>
              <p className="line-clamp-2 text-[12px] text-[var(--text-muted)]">
                {recommendations.length > 0
                  ? `${recommendations.length} sugestão(ões) prontas, começando por ${recommendations[0].content.title}.`
                  : 'Gere sugestões personalizadas com base nas suas avaliações e gosto.'}
              </p>
            </div>
          </Link>
        </section>

        {/* Bento 2: Escolhidos para você + Sua atividade */}
        <section className="grid gap-8 lg:grid-cols-[1.65fr_1fr]">
          <div className="space-y-5">
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="font-display text-[29px] font-medium leading-tight text-[var(--text)] sm:text-[32px]">
                Escolhidos para você
              </h2>
              <Link
                href="/recomendacoes"
                className="text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--gold)]"
              >
                Ver recomendações →
              </Link>
            </div>

            {chosenForYou.length > 0 ? (
              <div className="cm-density-grid grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-5">
                {chosenForYou.map(({ content, reason }) => (
                  <PosterCard
                    key={content.id}
                    item={content}
                    subtitleText={reason}
                    onQuickActions={setQuickActionItem}
                  />
                ))}
              </div>
            ) : (
              <div className="rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] p-6 text-[13px] text-[var(--text-muted)]">
                Avalie alguns títulos na Descoberta para liberar suas recomendações personalizadas.
              </div>
            )}
          </div>

          <div className="space-y-5">
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="font-display text-[29px] font-medium leading-tight text-[var(--text)] sm:text-[32px]">
                Sua atividade
              </h2>
              <Link
                href="/historico"
                className="text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--gold)]"
              >
                Ver tudo →
              </Link>
            </div>

            {timeline.length > 0 ? (
              <div className="divide-y divide-[var(--border)]">
                {timeline.slice(0, 3).map((item) => (
                  <Link
                    key={item.id}
                    href={item.content ? `/conteudo/${item.content.id}` : '/historico'}
                    className="flex items-center gap-3.5 py-3.5 transition-colors hover:opacity-90 first:pt-0"
                  >
                    <img
                      src={getTmdbPosterUrl(item.content?.posterPath, 'w342')}
                      alt={item.content?.title ? `Pôster de ${item.content.title}` : ''}
                      loading="lazy"
                      decoding="async"
                      className="h-[67px] w-[46px] shrink-0 rounded-[4px] border border-[var(--border)]/60 object-cover"
                    />
                    <div className="min-w-0 space-y-1">
                      <p className="truncate text-[13px] font-semibold text-[var(--text)]">
                        {formatActivityTitle(item)}
                      </p>
                      <p className="truncate text-[11px] text-[var(--text-muted)]">
                        {formatActivitySubtitle(item)}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] p-5 text-[12px] text-[var(--text-muted)]">
                Nenhuma atividade recente ainda. Comece explorando a fila de descoberta.
              </div>
            )}
          </div>
        </section>

        {/* Faixa inferior: Resumo do mês + No seu radar */}
        <section className="grid gap-6 border-t border-[var(--border)] pt-7 lg:grid-cols-[1.65fr_1fr]">
          <div className="space-y-1.5">
            <p className="eyebrow">SEU MÊS EM CENA</p>
            <h2 className="font-display text-[26px] font-medium text-[var(--text)] sm:text-[30px]">
              {stats
                ? `${stats.yearTotals.watchedMovies + stats.yearTotals.watchedSeries} histórias no seu radar em ${currentMonthName}.`
                : `Seu repertório segue ganhando forma em ${currentMonthName}.`}
            </h2>
            <p className="text-[12px] text-[var(--text-muted)]">
              {stats?.totals.favoritesCount
                ? `Você já reuniu ${stats.totals.favoritesCount} favoritos e ${stats.totals.wishlistCount} títulos na Watchlist.`
                : 'Continue avaliando filmes e séries em 1 a 6 baldes para refinar seu perfil.'}
            </p>
          </div>

          <RadarCarousel alerts={releaseAlerts} />
        </section>

        {trendingPreview.length > 0 ? (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-[26px] font-medium text-[var(--text)]">
                  Em alta agora
                </h2>
                <p className="text-[12px] text-[var(--text-muted)]">
                  Radar combinado TMDB e Trakt com atualizações em cache.
                </p>
              </div>
              <div className="flex items-center gap-4 text-[12px] font-semibold">
                <Link href="/tendencias" className="text-[var(--gold)] hover:underline">
                  Ver tendências →
                </Link>
                <Link href="/calendario" className="text-[var(--text-muted)] hover:text-[var(--text)]">
                  Lançamentos →
                </Link>
              </div>
            </div>
            <div className="cm-density-grid grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-6">
              {trendingPreview.map((item) => (
                <PosterCard
                  key={item.id}
                  item={item}
                  subtitleText={
                    typeof item.traktWatchers === 'number' && item.traktWatchers > 0
                      ? `${item.traktWatchers} assistindo`
                      : undefined
                  }
                  onQuickActions={setQuickActionItem}
                />
              ))}
            </div>
          </section>
        ) : null}

        {socialFeed.length > 0 ? (
          <section className="space-y-4 border-t border-[var(--border)] pt-7">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-[24px] font-medium text-[var(--text)]">
                  Feed dos Amigos
                </h2>
                <p className="text-[12px] text-[var(--text-muted)]">
                  Resenhas e atividades recentes de quem você segue.
                </p>
              </div>
            </div>
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {socialFeed.map((item) => (
                <div
                  key={item.id}
                  className="rounded-[12px] border border-[var(--border)] bg-[var(--bg-elevated)] p-4 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[var(--text)]">
                      {item.user.displayName || `@${item.user.username}`}
                    </span>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {item.kind === 'review' ? 'Resenha' : item.activityType}
                    </span>
                  </div>
                  {item.content ? (
                    <Link
                      href={`/conteudo/${item.content.id}`}
                      className="block text-sm font-medium text-[var(--primary)] hover:underline"
                    >
                      {item.content.title}
                    </Link>
                  ) : null}
                  {item.text ? (
                    <p className="line-clamp-2 text-xs text-[var(--text-muted)]">{item.text}</p>
                  ) : null}
                </div>
              ))}
            </div>
          </section>
        ) : null}

        <QuickActionsSheet
          open={Boolean(quickActionItem)}
          onClose={() => setQuickActionItem(null)}
          item={quickActionItem}
          isAuthenticated={isAuthenticated}
          onItemUpdated={(updated) => {
            setRecommendations((prev) =>
              prev.map((rec) =>
                rec.content.id === updated.id ? { ...rec, content: updated } : rec,
              ),
            );
            setTrendingPreview((prev) =>
              prev.map((it) => (it.id === updated.id ? { ...it, userState: updated.userState } : it)),
            );
          }}
          onHidden={(hiddenId) => {
            setRecommendations((prev) => prev.filter((rec) => rec.content.id !== hiddenId));
            setTrendingPreview((prev) => prev.filter((it) => it.id !== hiddenId));
          }}
        />
      </div>
    );
  }

  // =========================================================================
  // 01 · HOME PÚBLICA (Figma Frames 2:2 Desktop e 2:12 Mobile)
  // =========================================================================
  const heroBg = featuredPublicItem
    ? getTmdbBackdropUrl(featuredPublicItem.backdropPath, 'w1280') ||
      getTmdbPosterUrl(featuredPublicItem.posterPath, 'w780')
    : null;
  const coopPoster = coopPreviewItem
    ? getTmdbPosterUrl(coopPreviewItem.posterPath, 'w500')
    : null;

  return (
    <div className="bg-[var(--bg)] text-[var(--text)]">
      {/* Hero full-bleed cinematográfico (690px desktop / 598px mobile) */}
      <section className="relative overflow-hidden border-b border-[var(--border)]/60">
        <div className="relative mx-auto min-h-[580px] max-w-[1440px] lg:h-[690px]">
          {heroBg ? (
            <img
              src={heroBg}
              alt=""
              aria-hidden="true"
              fetchPriority="high"
              decoding="async"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover"
            />
          ) : null}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#0b101b]/25 via-[#0b101b]/75 to-[#0b101b] lg:bg-gradient-to-r lg:from-[#0b101b]/98 lg:via-[#0b101b]/75 lg:to-[#0b101b]/10"
          />

          <div className="relative z-10 flex h-full flex-col justify-between px-6 py-12 sm:px-12 lg:px-20 lg:py-16">
            <div className="max-w-[710px] space-y-6">
              <p className="eyebrow">PARA QUEM VIVE O CINEMA</p>

              <h1 className="font-display text-[52px] font-medium leading-[0.98] tracking-[-0.01em] text-[#f3f0ec] sm:text-[68px] lg:text-[82px]">
                Boas histórias merecem ficar com você.
              </h1>

              <p className="max-w-[560px] text-[14px] leading-[1.7] text-[#f3f0ec]/90 sm:text-[16px]">
                Descubra o próximo favorito. Guarde o que te marcou. Viva filmes e séries em
                avaliações de 1 a 6 baldes, coleções e sessões compartilhadas.
              </p>

              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-5">
                <Link
                  href="/cadastro"
                  className="inline-flex h-[50px] items-center justify-center gap-2.5 rounded-[7px] bg-[var(--primary)] px-6 text-[14px] font-bold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)]"
                >
                  <span>Começar minha história</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link
                  href="/descoberta"
                  className="inline-flex h-[50px] items-center justify-center gap-2 rounded-[10px] border border-[#f4f6fc]/20 bg-[#0b101b]/65 px-5 text-[13px] font-semibold text-[#f4f6fc] backdrop-blur transition-colors hover:border-[var(--primary)]/60"
                >
                  <Compass className="h-4 w-4 text-[var(--gold)]" aria-hidden="true" />
                  <span>Explorar Descoberta</span>
                </Link>
              </div>

              <p className="text-[12px] text-[#92929b]">
                Seu repertório começa aqui. É grátis.
              </p>

              {/* Busca pública integrada mantendo acesso direto sem login */}
              <form onSubmit={handleSearchSubmit} className="max-w-lg pt-1">
                <div className="flex items-center gap-2 rounded-[7px] border border-[#292930] bg-[#111116]/90 p-1.5 backdrop-blur">
                  <Search className="ml-2.5 h-4 w-4 shrink-0 text-[var(--gold)]" aria-hidden="true" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="Buscar filmes, séries, atores ou franquias..."
                    aria-label="Buscar filmes, séries, atores ou franquias"
                    className="w-full bg-transparent px-2 py-2 text-[13px] text-[#f3f0ec] placeholder:text-[#92929b] focus:outline-none"
                  />
                  <Button type="submit" variant="secondary" className="h-9 px-4 text-[12px]">
                    Buscar
                  </Button>
                </div>
              </form>
            </div>

            {featuredPublicItem ? (
              <div className="mt-8 hidden self-end text-right lg:block">
                <p className="eyebrow">EM CENA &nbsp;/&nbsp; 01</p>
                <Link
                  href={`/conteudo/${featuredPublicItem.id}`}
                  className="font-display text-[22px] font-medium text-[#f3f0ec] hover:text-[var(--gold)]"
                >
                  {featuredPublicItem.title}
                </Link>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-[1440px] space-y-20 px-6 py-12 sm:px-12 lg:px-20 lg:py-16">
        {/* 3 Pilares editoriais (01 · 02 · 03) */}
        <section
          id="experiencia"
          className="grid gap-8 border-b border-[var(--border)] pb-14 md:grid-cols-3"
        >
          <div className="flex items-start gap-4">
            <span className="mt-1 text-[12px] text-[var(--gold)]">01</span>
            <div className="space-y-1.5">
              <h2 className="text-[18px] font-semibold text-[var(--text)]">
                Seu olhar, seu repertório
              </h2>
              <p className="text-[12px] leading-relaxed text-[var(--text-muted)]">
                Todos os filmes e séries que fizeram parte de você, com notas de 1 a 6 baldes.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-4">
            <span className="mt-1 text-[12px] text-[var(--gold)]">02</span>
            <div className="space-y-1.5">
              <h2 className="text-[18px] font-semibold text-[var(--text)]">
                Menos busca. Mais cinema.
              </h2>
              <p className="text-[12px] leading-relaxed text-[var(--text-muted)]">
                Descobertas inteligentes que conversam com o seu gosto e os seus streamings.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-4">
            <span className="mt-1 text-[12px] text-[var(--gold)]">03</span>
            <div className="space-y-1.5">
              <h2 className="text-[18px] font-semibold text-[var(--text)]">
                A próxima sessão é nossa
              </h2>
              <p className="text-[12px] leading-relaxed text-[var(--text-muted)]">
                Encontre uma história que combine com vocês em tempo real pelo Claquet Match.
              </p>
            </div>
          </div>
        </section>

        {/* Acessos rápidos públicos: Tendências, Lançamentos e Recomendações */}
        <section aria-label="Explorar Claquet" className="grid gap-4 md:grid-cols-3">
          <Link
            href="/tendencias"
            className="group flex flex-col justify-between gap-3 rounded-[9px] border border-[var(--border)]/70 bg-[var(--bg-elevated)] p-5 transition-colors hover:border-[var(--gold)]/55"
          >
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--gold)]">
                  <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                  Tendências
                </span>
                <ArrowRight
                  className="h-4 w-4 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--gold)]"
                  aria-hidden="true"
                />
              </div>
              <h2 className="font-display text-[22px] font-medium text-[var(--text)]">
                Em alta e nos cinemas
              </h2>
              <p className="text-[12px] text-[var(--text-muted)]">
                Explore os títulos mais populares, em cartaz no Brasil e mais aguardados.
              </p>
            </div>
          </Link>

          <Link
            href="/calendario"
            className="group flex flex-col justify-between gap-3 rounded-[9px] border border-[var(--border)]/70 bg-[var(--bg-elevated)] p-5 transition-colors hover:border-[var(--gold)]/55"
          >
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--gold)]">
                  <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                  Lançamentos
                </span>
                <ArrowRight
                  className="h-4 w-4 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--gold)]"
                  aria-hidden="true"
                />
              </div>
              <h2 className="font-display text-[22px] font-medium text-[var(--text)]">
                Estreias e episódios
              </h2>
              <p className="text-[12px] text-[var(--text-muted)]">
                Fique por dentro das próximas estreias de filmes, temporadas e episódios.
              </p>
            </div>
          </Link>

          <Link
            href="/recomendacoes"
            className="group flex flex-col justify-between gap-3 rounded-[9px] border border-[var(--border)]/70 bg-[var(--bg-elevated)] p-5 transition-colors hover:border-[var(--gold)]/55"
          >
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--gold)]">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  Recomendações
                </span>
                <ArrowRight
                  className="h-4 w-4 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--gold)]"
                  aria-hidden="true"
                />
              </div>
              <h2 className="font-display text-[22px] font-medium text-[var(--text)]">
                Curadoria sob medida
              </h2>
              <p className="text-[12px] text-[var(--text-muted)]">
                Descubra filmes e séries com estimativa de compatibilidade para o seu gosto.
              </p>
            </div>
          </Link>
        </section>

        {/* Siga a sua curiosidade — Vitrine de Populares */}
        <section className="space-y-8">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div className="space-y-2">
              <p className="eyebrow">UM NOVO FAVORITO ESTÁ POR AQUI</p>
              <h2 className="font-display text-[40px] font-medium leading-[1.08] text-[var(--text)] sm:text-[52px]">
                Siga a sua curiosidade.
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] p-1">
                {POPULAR_FILTERS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={popularType === opt.value}
                    onClick={() => setPopularType(opt.value)}
                    className={`rounded-[5px] px-3 py-1.5 text-[12px] font-medium transition-colors ${
                      popularType === opt.value
                        ? 'bg-[var(--primary)] font-bold text-[var(--primary-foreground)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <Link
                href="/descoberta"
                className="text-[13px] font-semibold text-[var(--text)] transition-colors hover:text-[var(--gold)]"
              >
                Explore além do óbvio →
              </Link>
            </div>
          </div>

          {popularError ? (
            <div className="space-y-3 rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] p-6">
              <AlertBanner variant="error" message={popularError} />
              <Button variant="secondary" onClick={() => void loadPopular(popularType)}>
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Tentar novamente
              </Button>
            </div>
          ) : popularLoading && popularItems.length === 0 ? (
            <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-5">
              {Array.from({ length: 5 }).map((_, idx) => (
                <div
                  key={idx}
                  className="aspect-[240/340] animate-pulse rounded-[6px] bg-[var(--bg-muted)]"
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-5">
              {curatedPublicGrid.map((item) => {
                const buckets = tmdbScoreToBucket(item.tmdbRating);
                return (
                  <Link
                    key={item.id}
                    href={`/conteudo/${item.id}`}
                    className="group space-y-3"
                  >
                    <div className="relative aspect-[240/340] overflow-hidden rounded-[6px] border border-[var(--border)]/60 bg-[var(--bg-muted)]">
                      <img
                        src={getTmdbPosterUrl(item.posterPath, 'w500')}
                        alt={`Pôster de ${item.title}`}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-b from-transparent to-[#0b101b]/95"
                      />
                      <h3 className="font-display absolute inset-x-4 bottom-3.5 line-clamp-2 text-[22px] font-medium leading-[1.1] text-[#f3f0ec] sm:text-[24px]">
                        {item.title}
                      </h3>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[12px]">
                      <span className="truncate text-[var(--text-muted)]">
                        {item.genres[0]?.name || (item.type === 'SERIES' ? 'Série' : 'Filme')} ·{' '}
                        {item.releaseYear ?? '—'}
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1.5 font-bold text-[var(--gold)]">
                        <img
                          src="/icons/popcorn-filled.svg"
                          width={14}
                          height={17}
                          alt=""
                          aria-hidden="true"
                          className="h-[17px] w-[14px]"
                        />
                        {buckets}/6
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}

          <p className="text-[13px] text-[var(--text-muted)]">
            Histórias para todos os seus lados. Sem dar play no piloto automático.
          </p>
        </section>

        {/* Prévia interativa da Descoberta (1 a 6 baldes sem login) */}
        {activePreview ? (
          <section className="rounded-[9px] border border-[var(--border)] bg-[var(--bg-elevated)] p-6 sm:p-8">
            <div className="grid gap-6 lg:grid-cols-[200px_1fr] lg:items-center">
              <img
                src={getTmdbPosterUrl(activePreview.posterPath, 'w500')}
                alt={`Pôster de ${activePreview.title}`}
                loading="lazy"
                decoding="async"
                className="mx-auto aspect-[2/3] w-44 rounded-[6px] border border-[var(--border)] object-cover lg:w-full"
              />
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="eyebrow">PRÉVIA INTERATIVA · ESCALA DE 1 A 6 BALDES</p>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {(previewIndex % effectivePreviewList.length) + 1} de{' '}
                    {effectivePreviewList.length}
                  </span>
                </div>

                <div>
                  <h3 className="font-display text-[32px] font-medium leading-tight text-[var(--text)]">
                    {activePreview.title}
                  </h3>
                  <p className="mt-1 line-clamp-2 text-[13px] text-[var(--text-muted)]">
                    {activePreview.overview ||
                      'Experimente os seis baldes ou deslize direto para a fila pública de descoberta.'}
                  </p>
                </div>

                <PopcornRating
                  value={previewBucket}
                  onChange={(next) => {
                    setPreviewBucket(next);
                    if (next !== null) {
                      setPreviewHint(
                        `${activePreview.title}: ${next} ${next === 1 ? 'balde' : 'baldes'} (${next >= 4 ? 'Gostei' : 'Não gostei'}) na prévia.`,
                      );
                    }
                  }}
                />

                {previewHint ? (
                  <p className="text-[12px] text-[var(--gold)]">{previewHint}</p>
                ) : null}

                <div className="flex flex-wrap gap-2.5 pt-1">
                  <Button
                    variant="primary"
                    onClick={() =>
                      handlePreviewNext(`"${activePreview.title}" marcado na prévia como Gostei.`)
                    }
                  >
                    <ThumbsUp className="h-4 w-4" aria-hidden="true" />
                    Gostei
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() =>
                      handlePreviewNext(`"${activePreview.title}" guardado na Watchlist (prévia).`)
                    }
                  >
                    <BookmarkCheck className="h-4 w-4" aria-hidden="true" />
                    Watchlist
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => handlePreviewNext(`"${activePreview.title}" pulado na prévia.`)}
                  >
                    <SkipForward className="h-4 w-4" aria-hidden="true" />
                    Pular
                  </Button>
                  <Link
                    href="/descoberta"
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-[12px] font-semibold text-[var(--gold)] hover:underline"
                  >
                    Abrir modo completo →
                  </Link>
                </div>
              </div>
            </div>
          </section>
        ) : null}

        {/* Card Claquet Match (Figma 01 & 11) */}
        <section className="rounded-[10px] border border-[var(--border)] bg-[var(--bg-elevated)] p-6 sm:p-10">
          <div className="grid gap-8 lg:grid-cols-[1fr_1.05fr] lg:items-center">
            <div className="space-y-6">
              <p className="eyebrow">CLAQUET MATCH</p>
              <h2 className="font-display text-[38px] font-medium leading-[1.06] text-[var(--text)] sm:text-[52px]">
                Duas pessoas.
                <br />
                Um próximo favorito.
              </h2>
              <p className="max-w-md text-[14px] leading-relaxed text-[var(--text-muted)]">
                Chega de passar a noite escolhendo. Conectem seus gostos e descubram o que vocês
                vão amar assistir juntos, com match em tempo real.
              </p>
              <Link
                href="/coop"
                className="inline-flex h-[48px] w-full items-center justify-center gap-2.5 rounded-[7px] bg-[var(--primary)] px-6 text-[14px] font-bold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)] sm:w-auto"
              >
                <span>Conhecer o Claquet Match</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>

            <div className="rounded-[9px] border border-[var(--border)] bg-[var(--bg-muted)] p-5 sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex -space-x-2">
                    <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[var(--primary)] text-[11px] font-bold text-[var(--primary-foreground)] ring-2 ring-[var(--bg-muted)]">
                      MC
                    </span>
                    <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[var(--gold)] text-[11px] font-bold text-[var(--primary-foreground)] ring-2 ring-[var(--bg-muted)]">
                      RL
                    </span>
                  </div>
                  <span className="text-[13px] font-semibold text-[var(--text)]">
                    Marina + Rafael
                  </span>
                </div>
                <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-[var(--gold)]">
                  SESSÃO A DOIS
                </span>
              </div>

              <div className="mt-5 grid gap-5 sm:grid-cols-[164px_1fr] sm:items-center">
                {coopPoster ? (
                  <img
                    src={coopPoster}
                    alt={coopPreviewItem ? `Pôster de ${coopPreviewItem.title}` : ''}
                    loading="lazy"
                    decoding="async"
                    className="mx-auto aspect-[2/3] w-36 rounded-[5px] border border-[var(--border)] object-cover sm:w-full"
                  />
                ) : (
                  <div className="aspect-[2/3] rounded-[5px] bg-[var(--bg-elevated)]" />
                )}

                <div className="space-y-3">
                  <p className="eyebrow">DEU MATCH!</p>
                  <h3 className="font-display text-[32px] font-medium leading-[1.05] text-[var(--text)] sm:text-[38px]">
                    {coopPreviewItem?.title || 'O verão de nós'}
                  </h3>
                  <p className="line-clamp-2 text-[12px] text-[var(--text-muted)]">
                    {coopPreviewItem?.overview ||
                      'Uma história para sair da rotina. E uma escolha a menos para fazer.'}
                  </p>
                  <div className="inline-flex items-center gap-2 rounded-[5px] border border-[var(--border)] bg-[var(--gold-tint)] px-3.5 py-2 text-[12px] font-semibold text-[var(--gold)]">
                    <Heart className="h-4 w-4" aria-hidden="true" />
                    <span>94% de sintonia com vocês</span>
                  </div>
                </div>
              </div>

              <p className="mt-4 text-[11px] text-[var(--text-muted)]">
                Vocês curtiram. A noite já tem uma história.
              </p>
            </div>
          </div>
        </section>

        {/* Manifesto editorial */}
        <section className="space-y-2 border-b border-[var(--border)] pb-14">
          <p className="font-display text-[32px] font-medium leading-[1.15] text-[var(--text)] sm:text-[50px]">
            Não é sobre assistir mais.
          </p>
          <p className="font-display text-[26px] italic leading-[1.2] text-[var(--text-muted)] sm:text-[40px]">
            É sobre se conectar melhor com o que você assiste.
          </p>
        </section>

        {/* CTA Final */}
        <section className="flex flex-col justify-between gap-6 sm:flex-row sm:items-center">
          <div className="space-y-2">
            <h2 className="font-display text-[36px] font-medium leading-[1.06] text-[var(--text)] sm:text-[54px]">
              Seu próximo grande
              <br />
              encontro começa aqui.
            </h2>
            <p className="text-[13px] text-[var(--text-muted)]">
              Sem ruído. Sem pressa. Só boas histórias.
            </p>
          </div>

          <Link
            href="/cadastro"
            className="inline-flex h-[50px] shrink-0 items-center justify-center gap-2.5 rounded-[7px] bg-[var(--primary)] px-7 text-[14px] font-bold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)]"
          >
            <span>Criar minha conta grátis</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </section>
      </div>
    </div>
  );
}
