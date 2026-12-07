'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Captions,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Play,
  Plus,
  Search,
  Sparkles,
  Star,
  Tv,
  Volume2,
} from 'lucide-react';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { BrAgeBadge } from '@/components/ui/BrAgeBadge';
import { Card } from '@/components/ui/Card';
import { useAuth } from '@/context/AuthContext';
import { getTmdbBackdropUrl, getTmdbPosterUrl } from '@/lib/api';
import {
  getCinestreamCatalog,
  loadContinueWatchingList,
  type CinestreamCatalogItem,
  type CinestreamCatalogResponse,
  type CinestreamContinueWatchingEntry,
} from '@/lib/cinestream-api';
import type { ContentType } from '@/lib/types';

function formatPublicProviderName(name: string): string {
  const cleaned = name.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned || name;
}

function buildTitleStreamHref(id: number, providerId?: string): string {
  if (!providerId) return `/stream/${id}`;
  return `/stream/${id}?providerId=${encodeURIComponent(providerId)}`;
}

function StreamPosterCard({
  item,
  providerId,
}: {
  item: CinestreamCatalogItem;
  providerId?: string;
}) {
  const ribbonText = item.hasPtBrAudio
    ? 'DUBLADO PT-BR'
    : item.hasDirectPlayback && item.hasPtBrSubtitles
      ? 'PT-BR'
      : item.hasDirectPlayback
        ? 'DISPONÍVEL'
        : null;

  return (
    <Link
      href={buildTitleStreamHref(item.id, providerId)}
      className="group relative flex w-[148px] shrink-0 snap-start flex-col sm:w-[184px]"
    >
      <div className="relative aspect-[2/3] w-full overflow-hidden rounded-[6px] bg-[#0a1222] transition-all duration-250 group-hover:scale-[1.03] group-hover:ring-2 group-hover:ring-white">
        <img
          src={getTmdbPosterUrl(item.posterPath, 'w342')}
          alt={`Pôster de ${item.title}`}
          loading="lazy"
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/15 opacity-60 transition-opacity group-hover:opacity-85" />

        {ribbonText ? (
          <span className="absolute top-0 left-0 rounded-br-[4px] bg-[#0064FF] px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-white shadow-sm">
            {ribbonText}
          </span>
        ) : null}

        {item.tmdbRating ? (
          <span className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-[4px] bg-black/70 px-1.5 py-0.5 text-[10px] font-bold text-white opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100">
            <Star className="h-2.5 w-2.5 fill-[var(--star)] text-[var(--star)]" aria-hidden="true" />
            {item.tmdbRating.toFixed(1)}
          </span>
        ) : null}
      </div>

      <div className="mt-2 space-y-0.5 px-0.5">
        <p className="line-clamp-1 text-[13px] font-medium text-[var(--text)] transition-colors group-hover:text-white">
          {item.title}
        </p>
        <p className="text-[11px] text-[var(--text-muted)]">
          {item.type === 'MOVIE' ? 'Filme' : 'Série'}
          {item.releaseYear ? ` · ${item.releaseYear}` : ''}
        </p>
      </div>
    </Link>
  );
}

function StreamCarouselRow({
  ariaLabel,
  title,
  subtitle,
  rightSlot,
  children,
}: {
  ariaLabel: string;
  title: string;
  subtitle?: string;
  rightSlot?: ReactNode;
  children: ReactNode;
}) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  const scrollRow = (direction: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const distance = Math.max(320, Math.round(el.clientWidth * 0.78));
    el.scrollBy?.({ left: direction * distance, behavior: 'smooth' });
  };

  return (
    <section className="group/row relative space-y-3" aria-label={ariaLabel}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-bold tracking-tight text-[var(--text)] sm:text-lg">
            {title}
          </h2>
          {subtitle ? <p className="text-xs text-[var(--text-muted)]">{subtitle}</p> : null}
        </div>

        <div className="flex items-center gap-2">
          {rightSlot}
          <div className="hidden items-center gap-1.5 sm:inline-flex">
            <button
              type="button"
              onClick={() => scrollRow(-1)}
              aria-label={`Rolar ${title} para a esquerda`}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/50 text-white/80 transition-colors hover:border-white hover:text-white"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => scrollRow(1)}
              aria-label={`Rolar ${title} para a direita`}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/50 text-white/80 transition-colors hover:border-white hover:text-white"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      <div
        ref={scrollerRef}
        className="scrollbar-none flex gap-3.5 overflow-x-auto pb-2 pt-1 snap-x scroll-smooth"
      >
        {children}
      </div>
    </section>
  );
}

export default function CineStreamHomePage() {
  const { isLoading: authLoading, user } = useAuth();

  const [activeType, setActiveType] = useState<'ALL' | ContentType>('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [selectedGenreId, setSelectedGenreId] = useState<number | undefined>(undefined);
  const [selectedProviderId, setSelectedProviderId] = useState<string | undefined>(undefined);
  const [onlyPtBrSubtitles, setOnlyPtBrSubtitles] = useState(false);

  const [catalog, setCatalog] = useState<CinestreamCatalogResponse | null>(null);
  const [continueList, setContinueList] = useState<CinestreamContinueWatchingEntry[]>([]);
  const [activeHeroIndex, setActiveHeroIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    setContinueList(loadContinueWatchingList(user?.id ?? null));
  }, [authLoading, user?.id]);

  const fetchCatalog = useCallback(async () => {
    if (authLoading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await getCinestreamCatalog({
        type: activeType,
        q: appliedQuery || undefined,
        genreId: selectedGenreId,
        providerId: selectedProviderId,
        onlyPtBrSubtitles,
      });
      setCatalog(res);
      setActiveHeroIndex(0);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Não foi possível carregar o catálogo do CineStream.',
      );
    } finally {
      setLoading(false);
    }
  }, [authLoading, activeType, appliedQuery, selectedGenreId, selectedProviderId, onlyPtBrSubtitles]);

  useEffect(() => {
    void fetchCatalog();
  }, [fetchCatalog]);

  const activeDirectProviders = useMemo(
    () => (catalog?.providers ?? []).filter((p) => p.kind === 'DIRECT_PLAYBACK' && p.configured),
    [catalog?.providers],
  );

  const effectiveProviderId =
    catalog?.selectedProviderId ?? selectedProviderId ?? activeDirectProviders[0]?.id;
  const linkProviderId = selectedProviderId ?? catalog?.selectedProviderId ?? undefined;

  const featuredHeroes = useMemo(() => {
    const map = new Map<number, CinestreamCatalogItem>();
    if (catalog?.hero) {
      map.set(catalog.hero.id, catalog.hero);
    }
    for (const shelf of catalog?.shelves ?? []) {
      for (const item of shelf.items) {
        if (!map.has(item.id)) {
          map.set(item.id, item);
        }
        if (map.size >= 6) break;
      }
      if (map.size >= 6) break;
    }
    return [...map.values()];
  }, [catalog]);

  const activeHero = featuredHeroes[activeHeroIndex] ?? featuredHeroes[0] ?? null;
  const heroBackdrop = getTmdbBackdropUrl(
    activeHero?.backdropPath ?? activeHero?.posterPath,
    'w1280',
  );

  const hasAvailableTitles = Boolean(activeHero) || (catalog?.shelves?.length ?? 0) > 0;

  return (
    <div className="space-y-7">
      {/* Top Navigation Bar enxuta (Paramount+ / HBO Max) */}
      <nav
        aria-label="Navegação do CineStream"
        className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-3.5"
      >
        <div className="flex flex-wrap items-center gap-6">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#0064FF] text-white shadow-[0_0_18px_rgba(0,100,255,0.6)]">
              <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
            </span>
            <h1 className="font-display text-xl font-bold tracking-tight text-[var(--text)] sm:text-2xl">
              CineStream
            </h1>
          </div>

          <div
            role="tablist"
            aria-label="Tipo no CineStream"
            className="flex items-center gap-5"
          >
            {(
              [
                { value: 'ALL', label: 'Tudo' },
                { value: 'SERIES', label: 'Séries' },
                { value: 'MOVIE', label: 'Filmes' },
              ] as const
            ).map(({ value, label }) => {
              const active = activeType === value;
              return (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveType(value)}
                  className={`relative py-1.5 text-xs font-bold uppercase tracking-[0.1em] transition-colors ${
                    active
                      ? 'text-[var(--text)] after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-[#0064FF]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {(catalog?.genres?.length ?? 0) > 0 ? (
            <select
              aria-label="Filtrar por gênero"
              value={selectedGenreId ?? ''}
              onChange={(e) =>
                setSelectedGenreId(e.target.value ? Number(e.target.value) : undefined)
              }
              className="h-9 rounded-[4px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 text-xs font-medium text-[var(--text)] focus:border-[#0064FF] focus:outline-none"
            >
              <option value="">Todos os gêneros</option>
              {catalog?.genres.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          ) : null}

          <button
            type="button"
            aria-pressed={onlyPtBrSubtitles}
            onClick={() => setOnlyPtBrSubtitles((prev) => !prev)}
            className={`inline-flex h-9 items-center gap-1.5 rounded-[4px] border px-3 text-xs font-bold transition-colors ${
              onlyPtBrSubtitles
                ? 'border-[#0064FF] bg-[#0064FF]/20 text-[var(--text)]'
                : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            <Captions className="h-3.5 w-3.5 text-[#0064FF]" aria-hidden="true" />
            Somente prontos com legenda PT-BR
          </button>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              setAppliedQuery(searchInput);
            }}
            className="flex items-center gap-1.5"
          >
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Buscar no CineStream..."
                aria-label="Buscar filmes ou séries no CineStream"
                className="h-9 w-44 rounded-[4px] border border-[var(--border)] bg-[var(--bg-elevated)] pr-3 pl-8 text-xs text-[var(--text)] transition-all placeholder:text-[var(--text-muted)] focus:w-56 focus:border-[#0064FF] focus:outline-none sm:w-52"
              />
            </div>
            <button
              type="submit"
              className="h-9 rounded-[4px] bg-[#0064FF] px-3.5 text-xs font-extrabold uppercase tracking-wider text-white transition-colors hover:bg-[#0052d4]"
            >
              Buscar
            </button>
          </form>
        </div>
      </nav>

      {/* Seletor de Provedor Habilitado (mostra apenas provedores com configured=true) */}
      {activeDirectProviders.length > 0 ? (
        <section
          aria-label="Provedores disponíveis no CineStream"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-white/10 bg-gradient-to-r from-[#071126] via-[#050c1b] to-[#071126] px-4 py-3"
        >
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] text-slate-300">
            <Tv className="h-3.5 w-3.5 text-[#0064FF]" aria-hidden="true" />
            <span>Provedor</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeDirectProviders.map((provider) => {
              const selected = effectiveProviderId === provider.id;
              return (
                <button
                  key={provider.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setSelectedProviderId(provider.id)}
                  className={`inline-flex items-center gap-2 rounded-[4px] border px-3.5 py-1.5 text-xs font-extrabold tracking-wide transition-all ${
                    selected
                      ? 'border-[#0064FF] bg-[#0064FF] text-white shadow-[0_6px_18px_-4px_rgba(0,100,255,0.7)]'
                      : 'border-white/15 bg-white/5 text-slate-300 hover:border-white/50 hover:text-white'
                  }`}
                >
                  <span>{formatPublicProviderName(provider.name)}</span>
                  {provider.formats.length > 0 ? (
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[9px] uppercase ${
                        selected ? 'bg-black/25 text-white' : 'bg-white/10 text-slate-400'
                      }`}
                    >
                      {provider.formats.join('·')}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {error ? <AlertBanner variant="error" message={error} /> : null}

      {/* Estado público elegante quando nenhum provedor está habilitado */}
      {!loading && activeDirectProviders.length === 0 ? (
        <section
          aria-label="CineStream em preparação"
          className="relative overflow-hidden rounded-[12px] border border-white/10 bg-[#02060d] p-8 text-white shadow-[0_32px_80px_-24px_rgba(0,0,0,0.95)] sm:p-12"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 right-0 h-72 w-72 rounded-full bg-[#0064FF]/20 blur-3xl"
          />
          <div className="relative z-10 max-w-2xl space-y-4">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-[0.14em] text-[#3b82f6]">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              CineStream
            </span>
            <h2 className="font-display text-2xl font-extrabold uppercase tracking-tight text-white sm:text-4xl">
              Nenhum provedor de streaming ativo no momento
            </h2>
            <p className="text-sm leading-relaxed text-slate-300">
              Para exibir apenas fontes reais e disponíveis, o catálogo do CineStream é atualizado
              automaticamente conforme os provedores licenciados estiverem habilitados.
            </p>
            <div className="pt-2">
              <Link
                href="/descoberta"
                className="inline-flex h-11 items-center gap-2 rounded-[4px] bg-[#0064FF] px-6 text-xs font-extrabold uppercase tracking-[0.12em] text-white shadow-[0_10px_28px_-6px_rgba(0,100,255,0.65)] transition-colors hover:bg-[#0052d4]"
              >
                <Compass className="h-4 w-4" aria-hidden="true" />
                Explorar catálogo CineMatch
              </Link>
            </div>
          </div>
        </section>
      ) : null}

      {/* Hero Billboard Interativo estilo Paramount+ */}
      {activeHero ? (
        <section
          aria-label={`Destaque: ${activeHero.title}`}
          className="relative overflow-hidden rounded-[12px] border border-white/10 bg-[#02060d] text-white shadow-[0_32px_80px_-24px_rgba(0,0,0,0.95)]"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-1/3 w-2/3 bg-[radial-gradient(circle_at_60%_35%,rgba(0,115,230,0.22),transparent_65%)]"
          />

          {heroBackdrop ? (
            <img
              src={heroBackdrop}
              alt=""
              aria-hidden="true"
              className="absolute inset-0 h-full w-full object-cover object-center opacity-70 transition-all duration-500"
            />
          ) : null}

          <div className="absolute inset-0 bg-gradient-to-r from-[#02060d] via-[#02060d]/80 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#02060d] via-[#02060d]/25 to-black/35" />

          <div className="relative z-10 flex min-h-[430px] flex-col justify-end gap-6 p-6 sm:min-h-[500px] sm:p-10 lg:min-h-[540px] lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-xl space-y-3.5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                <BrAgeBadge age={activeHero.effectiveBrAge} />
                <span className="font-semibold uppercase tracking-wider text-slate-200">
                  {activeHero.type === 'MOVIE' ? 'Filme' : 'Série'}
                </span>
                {activeHero.releaseYear ? <span>· {activeHero.releaseYear}</span> : null}
                {activeHero.runtimeMinutes ? <span>· {activeHero.runtimeMinutes} min</span> : null}
                {activeHero.tmdbRating ? (
                  <span className="inline-flex items-center gap-1 font-bold text-white">
                    ·
                    <Star className="h-3.5 w-3.5 fill-[var(--star)] text-[var(--star)]" aria-hidden="true" />
                    {activeHero.tmdbRating.toFixed(1)}
                  </span>
                ) : null}
              </div>

              <h2 className="font-display text-3xl font-extrabold uppercase leading-[1.02] tracking-tight text-white sm:text-5xl lg:text-6xl">
                {activeHero.title}
              </h2>

              <div className="flex flex-wrap items-center gap-3">
                <p className="text-xs font-extrabold uppercase tracking-[0.14em] text-emerald-400">
                  {activeHero.hasPtBrSubtitles
                    ? 'Legenda PT-BR confirmada'
                    : activeHero.hasPtBrAudio
                      ? 'Dublado em PT-BR disponível'
                      : 'Disponível para reprodução'}
                </p>
                {activeHero.hasPtBrAudio && activeHero.hasPtBrSubtitles ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-sky-300">
                    <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Dublado PT-BR
                  </span>
                ) : null}
              </div>

              {activeHero.overview ? (
                <p className="line-clamp-3 text-sm leading-relaxed text-slate-200/90">
                  {activeHero.overview}
                </p>
              ) : null}

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Link
                  href={buildTitleStreamHref(activeHero.id, linkProviderId)}
                  className="inline-flex h-11 items-center gap-2 rounded-[4px] bg-[#0064FF] px-7 text-xs font-extrabold uppercase tracking-[0.12em] text-white shadow-[0_10px_28px_-6px_rgba(0,100,255,0.65)] transition-all hover:scale-[1.02] hover:bg-[#0052d4]"
                >
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  Assistir agora
                </Link>
                <Link
                  href={`/conteudo/${activeHero.id}`}
                  aria-label={`Ficha de ${activeHero.title} no CineMatch`}
                  title="Ver ficha completa no CineMatch"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/40 bg-black/45 text-white backdrop-blur-sm transition-colors hover:border-white hover:bg-white/15"
                >
                  <Plus className="h-5 w-5" aria-hidden="true" />
                </Link>
              </div>
            </div>

            {featuredHeroes.length > 1 ? (
              <div
                aria-label="Destaques em cartaz"
                className="scrollbar-none flex items-end gap-2.5 overflow-x-auto pt-2 pb-1 lg:max-w-[52%] lg:justify-end"
              >
                {featuredHeroes.map((item, idx) => {
                  const selected = item.id === activeHero.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveHeroIndex(idx)}
                      aria-label={`Selecionar destaque ${item.title}`}
                      aria-pressed={selected}
                      className={`group relative aspect-[2/3] w-[66px] shrink-0 overflow-hidden rounded-[6px] bg-[#0a1222] transition-all duration-200 sm:w-[82px] ${
                        selected
                          ? 'scale-[1.06] opacity-100 ring-2 ring-white shadow-[0_12px_28px_rgba(0,0,0,0.85)]'
                          : 'opacity-65 hover:opacity-100 hover:ring-1 hover:ring-white/70'
                      }`}
                    >
                      <img
                        src={getTmdbPosterUrl(item.posterPath, 'w342')}
                        alt={item.title}
                        className="h-full w-full object-cover"
                      />
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* Faixa de Hubs estilo Disney+ (exibida quando há provedor ativo) */}
      {activeDirectProviders.length > 0 ? (
        <section aria-label="Atalhos rápidos do catálogo" className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {(
            [
              {
                label: 'CineStream',
                sub: 'Tudo disponível',
                active:
                  activeType === 'ALL' && !onlyPtBrSubtitles && !selectedGenreId && !appliedQuery,
                onClick: () => {
                  setActiveType('ALL');
                  setOnlyPtBrSubtitles(false);
                  setSelectedGenreId(undefined);
                  setSearchInput('');
                  setAppliedQuery('');
                },
              },
              {
                label: 'Filmes',
                sub: 'Longas em cartaz',
                active: activeType === 'MOVIE',
                onClick: () => setActiveType('MOVIE'),
              },
              {
                label: 'Séries',
                sub: 'Temporadas disponíveis',
                active: activeType === 'SERIES',
                onClick: () => setActiveType('SERIES'),
              },
              {
                label: 'PT-BR',
                sub: 'Legendas confirmadas',
                active: onlyPtBrSubtitles,
                onClick: () => setOnlyPtBrSubtitles((prev) => !prev),
              },
              {
                label: 'Catálogo',
                sub: 'Limpar filtros',
                active: false,
                onClick: () => {
                  setSelectedGenreId(undefined);
                  setSearchInput('');
                  setAppliedQuery('');
                  setOnlyPtBrSubtitles(false);
                },
              },
            ] as const
          ).map((hub) => (
            <button
              key={hub.label}
              type="button"
              onClick={hub.onClick}
              className={`group relative overflow-hidden rounded-[10px] border bg-gradient-to-b from-[#13295e] via-[#0c1c42] to-[#060f24] px-4 py-4 text-center shadow-lg transition-all duration-200 hover:-translate-y-0.5 hover:border-white/70 hover:shadow-[0_12px_30px_-10px_rgba(0,100,255,0.55)] ${
                hub.active ? 'border-white ring-1 ring-white/70' : 'border-white/15'
              }`}
            >
              <span className="block font-display text-base font-extrabold tracking-wide text-white sm:text-lg">
                {hub.label}
              </span>
              <span className="mt-0.5 block text-[10px] font-medium uppercase tracking-wider text-slate-300/80">
                {hub.sub}
              </span>
            </button>
          ))}
        </section>
      ) : null}

      {/* Continuar assistindo (Widescreen 16:9 estilo Disney+ / Paramount+) */}
      {continueList.length > 0 && activeDirectProviders.length > 0 ? (
        <StreamCarouselRow
          ariaLabel="Continuar assistindo"
          title="Continuar assistindo"
          rightSlot={
            <span className="text-[11px] font-medium text-[var(--text-muted)]">
              Retome de onde parou
            </span>
          }
        >
          {continueList.map((entry) => {
            const pct =
              entry.durationSeconds > 0
                ? Math.min(100, Math.round((entry.positionSeconds / entry.durationSeconds) * 100))
                : 0;
            const qs = new URLSearchParams();
            if (entry.type === 'SERIES' && entry.seasonNumber && entry.episodeNumber) {
              qs.set('season', String(entry.seasonNumber));
              qs.set('episode', String(entry.episodeNumber));
            }
            if (linkProviderId) {
              qs.set('providerId', linkProviderId);
            }
            const suffix = qs.toString();
            const href = `/stream/${entry.contentId}${suffix ? `?${suffix}` : ''}`;

            return (
              <Link
                key={`${entry.contentId}-${entry.seasonNumber ?? 0}-${entry.episodeNumber ?? 0}`}
                href={href}
                className="group w-[240px] shrink-0 snap-start sm:w-[272px]"
              >
                <div className="relative aspect-video overflow-hidden rounded-[8px] bg-[#0a1222] transition-all duration-200 group-hover:scale-[1.02] group-hover:ring-2 group-hover:ring-white">
                  <img
                    src={
                      getTmdbBackdropUrl(entry.backdropPath, 'w780') ??
                      getTmdbPosterUrl(entry.posterPath, 'w342')
                    }
                    alt={entry.title}
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/15" />
                  <div className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-200 group-hover:opacity-100">
                    <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#0064FF] text-white shadow-xl">
                      <Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden="true" />
                    </span>
                  </div>
                  {entry.completed ? (
                    <span className="absolute top-0 left-0 inline-flex items-center gap-1 rounded-br-[4px] bg-emerald-600 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-white">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      Concluído
                    </span>
                  ) : null}
                  <div className="absolute inset-x-0 bottom-0 h-1 bg-white/25">
                    <div className="h-full bg-[#0064FF]" style={{ width: `${pct}%` }} />
                  </div>
                </div>
                <div className="mt-1.5 px-0.5">
                  <p className="truncate text-[13px] font-medium text-[var(--text)] transition-colors group-hover:text-white">
                    {entry.title}
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {entry.type === 'SERIES' && entry.seasonNumber && entry.episodeNumber
                      ? `T${entry.seasonNumber} · E${entry.episodeNumber} · ${pct}%`
                      : `${pct}% assistido`}
                  </p>
                </div>
              </Link>
            );
          })}
        </StreamCarouselRow>
      ) : null}

      {/* Resultados da busca */}
      {appliedQuery.trim() && activeDirectProviders.length > 0 ? (
        <section className="space-y-4" aria-label="Resultados da busca">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[var(--text)] sm:text-lg">
              Resultados para &ldquo;{appliedQuery}&rdquo;
            </h2>
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                setAppliedQuery('');
              }}
              className="rounded-[4px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-1 text-xs font-semibold text-[#0064FF] hover:border-[#0064FF]"
            >
              Limpar busca
            </button>
          </div>
          {(catalog?.searchResults?.length ?? 0) === 0 ? (
            <Card className="p-8 text-center text-sm text-[var(--text-muted)]">
              Nenhum título disponível neste provedor para os filtros atuais.
            </Card>
          ) : (
            <div className="flex flex-wrap gap-3.5">
              {catalog?.searchResults?.map((item) => (
                <StreamPosterCard key={item.id} item={item} providerId={linkProviderId} />
              ))}
            </div>
          )}
        </section>
      ) : null}

      {/* Estado vazio quando provedor ativo não possui títulos para os filtros selecionados */}
      {!loading &&
      activeDirectProviders.length > 0 &&
      !hasAvailableTitles &&
      !appliedQuery.trim() ? (
        <Card className="space-y-3 p-8 text-center">
          <p className="text-sm font-semibold text-[var(--text)]">
            Nenhum título disponível neste provedor para os filtros selecionados.
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            Tente limpar os filtros ou selecionar outro provedor habilitado acima.
          </p>
          {(onlyPtBrSubtitles || selectedGenreId !== undefined || activeType !== 'ALL') ? (
            <div>
              <button
                type="button"
                onClick={() => {
                  setActiveType('ALL');
                  setSelectedGenreId(undefined);
                  setOnlyPtBrSubtitles(false);
                }}
                className="rounded-[4px] bg-[#0064FF] px-4 py-2 text-xs font-extrabold uppercase tracking-wider text-white hover:bg-[#0052d4]"
              >
                Limpar filtros
              </button>
            </div>
          ) : null}
        </Card>
      ) : null}

      {/* Skeleton de carregamento */}
      {loading && !catalog ? (
        <div className="space-y-6" aria-busy="true" aria-label="Carregando catálogo do CineStream">
          <div className="h-[420px] animate-pulse rounded-[12px] border border-white/10 bg-[#081020]" />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div
                key={idx}
                className="h-16 animate-pulse rounded-[10px] border border-white/10 bg-[#0c1c42]/60"
              />
            ))}
          </div>
          <div className="flex gap-3.5 overflow-hidden">
            {Array.from({ length: 7 }).map((_, idx) => (
              <div
                key={idx}
                className="aspect-[2/3] w-[148px] shrink-0 animate-pulse rounded-[6px] bg-[var(--bg-muted)] sm:w-[184px]"
              />
            ))}
          </div>
        </div>
      ) : null}

      {/* Trilhos horizontais (HBO Max / Paramount+) */}
      {(catalog?.shelves ?? []).map((shelf) => (
        <StreamCarouselRow
          key={shelf.id}
          ariaLabel={shelf.title}
          title={shelf.title}
          subtitle={shelf.subtitle}
        >
          {shelf.items.map((item) => (
            <StreamPosterCard
              key={`${shelf.id}-${item.id}`}
              item={item}
              providerId={linkProviderId}
            />
          ))}
        </StreamCarouselRow>
      ))}
    </div>
  );
}
