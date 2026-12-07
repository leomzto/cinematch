'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Captions,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Film,
  Info,
  Play,
  Search,
  Sparkles,
  Star,
  Tv,
  Volume2,
} from 'lucide-react';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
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

function StreamPosterCard({ item }: { item: CinestreamCatalogItem }) {
  return (
    <Link
      href={`/stream/${item.id}`}
      className="group relative flex w-[156px] shrink-0 snap-start flex-col overflow-hidden rounded-[14px] border border-[var(--border)] bg-[var(--bg-elevated)] shadow-md transition-all duration-300 hover:-translate-y-1.5 hover:border-[var(--primary)]/70 hover:shadow-[0_18px_36px_-14px_rgba(104,123,255,0.42)] sm:w-[192px]"
    >
      <div className="relative aspect-[2/3] w-full overflow-hidden bg-[var(--bg-muted)]">
        <img
          src={getTmdbPosterUrl(item.posterPath, 'w342')}
          alt={`Pôster de ${item.title}`}
          loading="lazy"
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#060912] via-[#060912]/20 to-black/35 opacity-85 transition-opacity group-hover:opacity-95" />

        <div className="absolute top-2.5 left-2.5 flex flex-wrap items-center gap-1">
          <BrAgeBadge age={item.effectiveBrAge} />
          {item.hasDirectPlayback && item.hasPtBrSubtitles ? (
            <span className="inline-flex items-center gap-1 rounded-[6px] bg-emerald-500/90 px-1.5 py-0.5 text-[10px] font-bold text-white shadow-sm backdrop-blur-sm">
              <Captions className="h-3 w-3" aria-hidden="true" />
              PT-BR
            </span>
          ) : null}
          {item.hasPtBrAudio ? (
            <span className="inline-flex items-center gap-1 rounded-[6px] bg-[var(--primary)]/95 px-1.5 py-0.5 text-[10px] font-bold text-[var(--primary-foreground)] shadow-sm backdrop-blur-sm">
              <Volume2 className="h-3 w-3" aria-hidden="true" />
              Dub
            </span>
          ) : null}
        </div>

        {item.tmdbRating ? (
          <span className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded-[7px] border border-white/15 bg-black/65 px-1.5 py-0.5 text-[11px] font-bold text-white backdrop-blur-md">
            <Star className="h-3 w-3 fill-[var(--star)] text-[var(--star)]" aria-hidden="true" />
            {item.tmdbRating.toFixed(1)}
          </span>
        ) : null}

        <span className="absolute bottom-3 right-3 inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/25 bg-[var(--primary)]/95 text-[var(--primary-foreground)] opacity-0 shadow-[0_8px_24px_rgba(104,123,255,0.6)] backdrop-blur-md transition-all duration-300 group-hover:scale-105 group-hover:opacity-100">
          <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
        </span>
      </div>

      <div className="flex flex-1 flex-col justify-between gap-1.5 p-3">
        <p className="line-clamp-2 text-[13px] font-semibold leading-snug text-[var(--text)] transition-colors group-hover:text-[var(--primary)]">
          {item.title}
        </p>
        <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
          <span>
            {item.type === 'MOVIE' ? 'Filme' : 'Série'}
            {item.releaseYear ? ` · ${item.releaseYear}` : ''}
          </span>
          {!item.hasDirectPlayback && item.officialLinksCount > 0 ? (
            <span className="rounded bg-[var(--primary-tint)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--primary)]">
              Oficial
            </span>
          ) : null}
        </div>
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
    <section className="group/row space-y-3.5" aria-label={ariaLabel}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <span
            aria-hidden="true"
            className="mt-1 h-5 w-1 shrink-0 rounded-full bg-[var(--primary)] shadow-[0_0_12px_rgba(104,123,255,0.65)]"
          />
          <div>
            <h2 className="text-lg font-bold tracking-tight text-[var(--text)] sm:text-xl">
              {title}
            </h2>
            {subtitle ? (
              <p className="text-xs text-[var(--text-muted)]">{subtitle}</p>
            ) : null}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {rightSlot}
          <div className="hidden items-center gap-1.5 sm:inline-flex">
            <button
              type="button"
              onClick={() => scrollRow(-1)}
              aria-label={`Rolar ${title} para a esquerda`}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] transition-colors hover:border-[var(--primary)]/60 hover:text-[var(--text)]"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => scrollRow(1)}
              aria-label={`Rolar ${title} para a direita`}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] transition-colors hover:border-[var(--primary)]/60 hover:text-[var(--text)]"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      <div
        ref={scrollerRef}
        className="scrollbar-none flex gap-4 overflow-x-auto pb-2 snap-x scroll-smooth"
      >
        {children}
      </div>
    </section>
  );
}

export default function CineStreamHomePage() {
  const { isLoading: authLoading } = useAuth();

  const [activeType, setActiveType] = useState<'ALL' | ContentType>('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [selectedGenreId, setSelectedGenreId] = useState<number | undefined>(undefined);
  const [onlyPtBrSubtitles, setOnlyPtBrSubtitles] = useState(false);

  const [catalog, setCatalog] = useState<CinestreamCatalogResponse | null>(null);
  const [continueList, setContinueList] = useState<CinestreamContinueWatchingEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setContinueList(loadContinueWatchingList());
  }, []);

  const fetchCatalog = useCallback(async () => {
    if (authLoading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await getCinestreamCatalog({
        type: activeType,
        q: appliedQuery || undefined,
        genreId: selectedGenreId,
        onlyPtBrSubtitles,
      });
      setCatalog(res);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Não foi possível carregar o catálogo do CineStream.',
      );
    } finally {
      setLoading(false);
    }
  }, [authLoading, activeType, appliedQuery, selectedGenreId, onlyPtBrSubtitles]);

  useEffect(() => {
    void fetchCatalog();
  }, [fetchCatalog]);

  const directProvidersCount = (catalog?.providers ?? []).filter(
    (p) => p.kind === 'DIRECT_PLAYBACK' && p.configured,
  ).length;

  const hero = catalog?.hero ?? null;
  const heroBackdrop = getTmdbBackdropUrl(hero?.backdropPath ?? hero?.posterPath, 'w1280');

  return (
    <div className="space-y-8">
      {/* Top Cinema Header & Frosted Glass Search */}
      <div className="relative overflow-hidden rounded-[20px] border border-[var(--border)] bg-[var(--bg-elevated)]/85 p-5 shadow-lg backdrop-blur-md sm:p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 h-56 w-56 rounded-full bg-[var(--primary)]/15 blur-3xl"
        />
        <div className="relative flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="eyebrow">CINESTREAM · STREAMING &amp; ONDE ASSISTIR</p>
            <h1 className="mt-0.5 font-display text-3xl font-semibold tracking-tight text-[var(--text)] sm:text-4xl">
              CineStream
            </h1>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[var(--text-muted)]">
              Experiência de catálogo com destaque cinematográfico, trilhos horizontais e prioridade
              para fontes com legenda em português (PT-BR) e áudio dublado confirmado.
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              setAppliedQuery(searchInput);
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <div className="relative min-w-[220px] flex-1 sm:w-72">
              <Search
                className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Buscar no CineStream..."
                aria-label="Buscar filmes ou séries no CineStream"
                className="h-10 w-full rounded-full border border-[var(--border)] bg-[var(--bg-muted)]/90 pr-4 pl-10 text-[13px] text-[var(--text)] placeholder:text-[var(--text-muted)]/80 transition-colors focus:border-[var(--primary)] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="h-10 rounded-full bg-[var(--primary)] px-5 text-xs font-bold text-[var(--primary-foreground)] shadow-[0_6px_20px_-6px_rgba(104,123,255,0.65)] transition-all hover:bg-[var(--primary-hover)]"
            >
              Buscar
            </button>
          </form>
        </div>

        {/* Category Segmented Pills & PT-BR Dock */}
        <div className="relative mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
          <div
            role="tablist"
            aria-label="Tipo no CineStream"
            className="inline-flex flex-wrap gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg-muted)]/80 p-1"
          >
            {(
              [
                { value: 'ALL', label: 'Tudo', icon: Sparkles },
                { value: 'MOVIE', label: 'Filmes', icon: Film },
                { value: 'SERIES', label: 'Séries', icon: Tv },
              ] as const
            ).map(({ value, label, icon: Icon }) => {
              const active = activeType === value;
              return (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveType(value)}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-full px-4 text-xs font-bold transition-all ${
                    active
                      ? 'bg-[var(--primary)] text-[var(--primary-foreground)] shadow-sm'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(catalog?.genres?.length ?? 0) > 0 ? (
              <select
                aria-label="Filtrar por gênero"
                value={selectedGenreId ?? ''}
                onChange={(e) =>
                  setSelectedGenreId(e.target.value ? Number(e.target.value) : undefined)
                }
                className="h-9 rounded-full border border-[var(--border)] bg-[var(--bg-muted)]/90 px-3.5 text-xs font-medium text-[var(--text)] focus:border-[var(--primary)] focus:outline-none"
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
              className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-all ${
                onlyPtBrSubtitles
                  ? 'border-[var(--primary)] bg-[var(--primary)]/15 text-[var(--text)] shadow-sm'
                  : 'border-[var(--border)] bg-[var(--bg-muted)]/80 text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              <Captions className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
              Somente prontos com legenda PT-BR
            </button>
          </div>
        </div>
      </div>

      {error ? <AlertBanner variant="error" message={error} /> : null}

      {/* Info banner when no direct playback manifest/adapter is configured yet */}
      {!loading && directProvidersCount === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[var(--border)] bg-[var(--bg-elevated)]/90 px-4 py-3 text-xs text-[var(--text-muted)]">
          <div className="flex items-center gap-2.5">
            <Info className="h-4 w-4 shrink-0 text-[var(--gold)]" aria-hidden="true" />
            <span>
              Nenhum provedor de reprodução direta está configurado neste ambiente no momento. O
              CineStream exibe o catálogo completo e os links oficiais (Watchmode/TMDB) separados
              da reprodução direta.
            </span>
          </div>
        </div>
      ) : null}

      {/* Cinematic Billboard Hero (Netflix / Max / Disney+ style) */}
      {hero ? (
        <section
          aria-label={`Destaque: ${hero.title}`}
          className="relative overflow-hidden rounded-[22px] border border-white/10 bg-[#060911] text-white shadow-[0_28px_64px_-24px_rgba(2,6,23,0.9)]"
        >
          {heroBackdrop ? (
            <img
              src={heroBackdrop}
              alt=""
              aria-hidden="true"
              className="absolute inset-0 h-full w-full scale-[1.02] object-cover opacity-55"
            />
          ) : null}
          <div className="absolute inset-0 bg-gradient-to-r from-[#050811] via-[#050811]/82 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#050811] via-transparent to-[#050811]/35" />

          <div className="relative z-10 flex min-h-[340px] flex-col justify-end gap-4 p-6 sm:min-h-[430px] sm:p-10 lg:min-h-[470px] lg:max-w-3xl">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="primary">Destaque CineStream</Badge>
              <BrAgeBadge age={hero.effectiveBrAge} />
              {hero.hasPtBrSubtitles ? (
                <Badge variant="success">Legenda PT-BR confirmada</Badge>
              ) : null}
              {hero.hasPtBrAudio ? <Badge variant="primary">Dublado PT-BR</Badge> : null}
              {hero.tmdbRating ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/55 px-2.5 py-0.5 text-xs font-bold backdrop-blur-md">
                  <Star className="h-3.5 w-3.5 fill-[var(--star)] text-[var(--star)]" aria-hidden="true" />
                  {hero.tmdbRating.toFixed(1)}
                </span>
              ) : null}
            </div>

            <h2 className="font-display text-3xl font-semibold leading-[1.08] tracking-tight text-white sm:text-5xl lg:text-6xl">
              {hero.title}
            </h2>

            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-300">
              <span>{hero.type === 'MOVIE' ? 'Filme' : 'Série'}</span>
              {hero.releaseYear ? <span>· {hero.releaseYear}</span> : null}
              {hero.runtimeMinutes ? <span>· {hero.runtimeMinutes} min</span> : null}
              {hero.genres?.length > 0 ? (
                <span>· {hero.genres.slice(0, 3).map((g) => g.name).join(' · ')}</span>
              ) : null}
            </div>

            {hero.overview ? (
              <p className="line-clamp-3 max-w-2xl text-sm leading-relaxed text-slate-200/95">
                {hero.overview}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link
                href={`/stream/${hero.id}`}
                className="inline-flex h-12 items-center gap-2.5 rounded-full bg-[var(--primary)] px-7 text-sm font-bold text-[var(--primary-foreground)] shadow-[0_12px_30px_-8px_rgba(104,123,255,0.75)] transition-all hover:scale-[1.02] hover:bg-[var(--primary-hover)]"
              >
                <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                Assistir
              </Link>
              <Link
                href={`/conteudo/${hero.id}`}
                className="inline-flex h-12 items-center gap-2 rounded-full border border-white/25 bg-white/10 px-6 text-sm font-semibold text-white backdrop-blur-md transition-colors hover:bg-white/20"
              >
                Ficha no CineMatch
              </Link>
            </div>
          </div>
        </section>
      ) : null}

      {/* Continue Watching shelf (Widescreen Netflix / Disney+ cards) */}
      {continueList.length > 0 ? (
        <StreamCarouselRow
          ariaLabel="Continuar assistindo"
          title="Continuar assistindo"
          rightSlot={
            <span className="text-xs text-[var(--text-muted)]">Progresso salvo localmente</span>
          }
        >
          {continueList.map((entry) => {
            const pct =
              entry.durationSeconds > 0
                ? Math.min(100, Math.round((entry.positionSeconds / entry.durationSeconds) * 100))
                : 0;
            const href =
              entry.type === 'SERIES' && entry.seasonNumber && entry.episodeNumber
                ? `/stream/${entry.contentId}?season=${entry.seasonNumber}&episode=${entry.episodeNumber}`
                : `/stream/${entry.contentId}`;
            return (
              <Link
                key={`${entry.contentId}-${entry.seasonNumber ?? 0}-${entry.episodeNumber ?? 0}`}
                href={href}
                className="group w-[250px] shrink-0 snap-start overflow-hidden rounded-[14px] border border-[var(--border)] bg-[var(--bg-elevated)] shadow-md transition-all duration-300 hover:-translate-y-1 hover:border-[var(--primary)]/75 hover:shadow-[0_16px_32px_-16px_rgba(104,123,255,0.45)] sm:w-[276px]"
              >
                <div className="relative aspect-video overflow-hidden bg-[var(--bg-muted)]">
                  <img
                    src={
                      getTmdbBackdropUrl(entry.backdropPath, 'w780') ??
                      getTmdbPosterUrl(entry.posterPath, 'w342')
                    }
                    alt={entry.title}
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/20" />
                  <div className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-300 group-hover:opacity-100">
                    <span className="inline-flex h-12 w-12 items-center justify-center rounded-full border border-white/30 bg-black/60 text-white shadow-xl backdrop-blur-md">
                      <Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden="true" />
                    </span>
                  </div>
                  {entry.completed ? (
                    <span className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded-full bg-emerald-600/95 px-2 py-0.5 text-[10px] font-bold text-white shadow">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      Concluído
                    </span>
                  ) : null}
                  <div className="absolute inset-x-0 bottom-0 h-1.5 bg-white/20">
                    <div
                      className="h-full bg-[var(--primary)] shadow-[0_0_10px_rgba(104,123,255,0.8)]"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
                <div className="p-3">
                  <p className="truncate text-[13px] font-semibold text-[var(--text)] transition-colors group-hover:text-[var(--primary)]">
                    {entry.title}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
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

      {/* Search Results */}
      {appliedQuery.trim() ? (
        <section className="space-y-4" aria-label="Resultados da busca">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="h-5 w-1 rounded-full bg-[var(--primary)]"
              />
              <h2 className="text-lg font-bold text-[var(--text)]">
                Resultados para &ldquo;{appliedQuery}&rdquo;
              </h2>
            </div>
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                setAppliedQuery('');
              }}
              className="rounded-full border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-1 text-xs font-semibold text-[var(--primary)] hover:border-[var(--primary)]"
            >
              Limpar busca
            </button>
          </div>
          {(catalog?.searchResults?.length ?? 0) === 0 ? (
            <Card className="p-8 text-center text-sm text-[var(--text-muted)]">
              Nenhum título encontrado para os filtros atuais no CineStream.
            </Card>
          ) : (
            <div className="flex flex-wrap gap-4">
              {catalog?.searchResults?.map((item) => (
                <StreamPosterCard key={item.id} item={item} />
              ))}
            </div>
          )}
        </section>
      ) : null}

      {/* Cinema Loading Skeleton */}
      {loading && !catalog ? (
        <div className="space-y-6" aria-busy="true" aria-label="Carregando catálogo do CineStream">
          <Card className="p-8 text-center text-sm text-[var(--text-muted)]">
            Carregando catálogo do CineStream...
          </Card>
          <div className="h-[260px] animate-pulse rounded-[22px] border border-[var(--border)] bg-[var(--bg-elevated)]" />
          <div className="flex gap-4 overflow-hidden">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="aspect-[2/3] w-[156px] shrink-0 animate-pulse rounded-[14px] bg-[var(--bg-muted)] sm:w-[192px]"
              />
            ))}
          </div>
        </div>
      ) : null}

      {/* Horizontal Carousels */}
      {(catalog?.shelves ?? []).map((shelf) => (
        <StreamCarouselRow
          key={shelf.id}
          ariaLabel={shelf.title}
          title={shelf.title}
          subtitle={shelf.subtitle}
        >
          {shelf.items.map((item) => (
            <StreamPosterCard key={`${shelf.id}-${item.id}`} item={item} />
          ))}
        </StreamCarouselRow>
      ))}
    </div>
  );
}
