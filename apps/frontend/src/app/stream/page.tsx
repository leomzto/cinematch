'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  Captions,
  CheckCircle2,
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
      className="group relative flex w-[158px] shrink-0 snap-start flex-col overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--bg-elevated)] transition-transform duration-200 hover:-translate-y-1 hover:border-[var(--primary)]/60 sm:w-[186px]"
    >
      <div className="relative aspect-[2/3] w-full overflow-hidden bg-[var(--bg-muted)]">
        <img
          src={getTmdbPosterUrl(item.posterPath, 'w342')}
          alt={`Pôster de ${item.title}`}
          loading="lazy"
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/25" />

        <div className="absolute top-2 left-2 flex flex-wrap items-center gap-1">
          <BrAgeBadge age={item.effectiveBrAge} />
          {item.hasDirectPlayback && item.hasPtBrSubtitles ? (
            <span className="inline-flex items-center gap-1 rounded-[6px] bg-emerald-500/90 px-1.5 py-0.5 text-[10px] font-bold text-white">
              <Captions className="h-3 w-3" aria-hidden="true" />
              PT-BR
            </span>
          ) : null}
          {item.hasPtBrAudio ? (
            <span className="inline-flex items-center gap-1 rounded-[6px] bg-[var(--primary)]/90 px-1.5 py-0.5 text-[10px] font-bold text-[var(--primary-foreground)]">
              <Volume2 className="h-3 w-3" aria-hidden="true" />
              Dub
            </span>
          ) : null}
        </div>

        {item.tmdbRating ? (
          <span className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-[6px] bg-[#0b101b]/85 px-1.5 py-0.5 text-[11px] font-bold text-white">
            <Star className="h-3 w-3 fill-[var(--star)] text-[var(--star)]" aria-hidden="true" />
            {item.tmdbRating.toFixed(1)}
          </span>
        ) : null}

        <span className="absolute bottom-2.5 right-2.5 inline-flex h-9 w-9 items-center justify-center rounded-full bg-[var(--primary)] text-[var(--primary-foreground)] opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
          <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
        </span>
      </div>

      <div className="flex flex-1 flex-col justify-between gap-1 p-2.5">
        <p className="line-clamp-2 text-[13px] font-semibold leading-tight text-[var(--text)]">
          {item.title}
        </p>
        <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
          <span>
            {item.type === 'MOVIE' ? 'Filme' : 'Série'}
            {item.releaseYear ? ` · ${item.releaseYear}` : ''}
          </span>
          {!item.hasDirectPlayback && item.officialLinksCount > 0 ? (
            <span className="text-[10px] text-[var(--gold)]">Oficial</span>
          ) : null}
        </div>
      </div>
    </Link>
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
      {/* Top Cinema Header & Filter Controls */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <p className="eyebrow">CINESTREAM · REPRODUÇÃO &amp; ONDE ASSISTIR</p>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[var(--text)] sm:text-4xl">
            CineStream
          </h1>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Catálogo integrado com prioridade para fontes com legenda em português (PT-BR) e
            áudio dublado quando confirmado.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setAppliedQuery(searchInput);
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <div className="relative min-w-[220px] flex-1 sm:w-64">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Buscar no CineStream..."
              aria-label="Buscar filmes ou séries no CineStream"
              className="h-[38px] w-full rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)] pr-3.5 pl-9 text-[13px] text-[var(--text)] placeholder:text-[var(--text-muted)]/80 transition-colors focus:border-[var(--primary)] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="h-[38px] rounded-[7px] bg-[var(--primary)] px-4 text-xs font-bold text-[var(--primary-foreground)] hover:bg-[var(--primary-hover)]"
          >
            Buscar
          </button>
        </form>
      </div>

      {/* Category tabs & PT-BR filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Tipo no CineStream" className="inline-flex flex-wrap gap-2">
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
                className={`inline-flex h-[36px] items-center gap-1.5 rounded-[7px] px-3.5 text-xs font-bold transition-colors ${
                  active
                    ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                    : 'border border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)] hover:text-[var(--text)]'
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
              className="h-[36px] rounded-[7px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 text-xs text-[var(--text)]"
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
            className={`inline-flex h-[36px] items-center gap-1.5 rounded-[7px] border px-3 text-xs font-semibold transition-colors ${
              onlyPtBrSubtitles
                ? 'border-[var(--primary)] bg-[var(--primary)]/15 text-[var(--text)]'
                : 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            <Captions className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
            Somente prontos com legenda PT-BR
          </button>
        </div>
      </div>

      {error ? <AlertBanner variant="error" message={error} /> : null}

      {/* Info banner when no direct playback manifest/adapter is configured yet */}
      {!loading && directProvidersCount === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-3 text-xs text-[var(--text-muted)]">
          <div className="flex items-center gap-2">
            <Info className="h-4 w-4 shrink-0 text-[var(--gold)]" aria-hidden="true" />
            <span>
              Nenhum provedor de reprodução direta está configurado neste ambiente no momento. O
              CineStream exibe o catálogo completo e os links oficiais (Watchmode/TMDB) separados
              da reprodução direta.
            </span>
          </div>
        </div>
      ) : null}

      {/* Hero Banner (Netflix / Max style) */}
      {hero ? (
        <section
          aria-label={`Destaque: ${hero.title}`}
          className="relative overflow-hidden rounded-[16px] border border-[var(--border)] bg-[#0b101b] text-white shadow-2xl"
        >
          {heroBackdrop ? (
            <img
              src={heroBackdrop}
              alt=""
              aria-hidden="true"
              className="absolute inset-0 h-full w-full object-cover opacity-45"
            />
          ) : null}
          <div className="absolute inset-0 bg-gradient-to-r from-[#070a12] via-[#070a12]/80 to-transparent" />

          <div className="relative z-10 flex flex-col justify-end gap-4 p-6 sm:min-h-[320px] sm:p-10 lg:max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="primary">Destaque CineStream</Badge>
              <BrAgeBadge age={hero.effectiveBrAge} />
              {hero.hasPtBrSubtitles ? (
                <Badge variant="success">Legenda PT-BR confirmada</Badge>
              ) : null}
              {hero.hasPtBrAudio ? <Badge variant="primary">Dublado PT-BR</Badge> : null}
            </div>

            <h2 className="font-display text-3xl font-semibold leading-tight text-white sm:text-5xl">
              {hero.title}
            </h2>

            {hero.overview ? (
              <p className="line-clamp-3 text-sm leading-relaxed text-slate-200">{hero.overview}</p>
            ) : null}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href={`/stream/${hero.id}`}
                className="inline-flex h-11 items-center gap-2 rounded-[8px] bg-[var(--primary)] px-6 text-sm font-bold text-[var(--primary-foreground)] shadow-lg hover:bg-[var(--primary-hover)]"
              >
                <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                Assistir
              </Link>
              <Link
                href={`/conteudo/${hero.id}`}
                className="inline-flex h-11 items-center gap-2 rounded-[8px] border border-white/25 bg-white/10 px-5 text-sm font-semibold text-white backdrop-blur hover:bg-white/20"
              >
                Ficha no CineMatch
              </Link>
            </div>
          </div>
        </section>
      ) : null}

      {/* Continue Watching shelf */}
      {continueList.length > 0 ? (
        <section className="space-y-3" aria-label="Continuar assistindo">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-lg font-bold text-[var(--text)]">Continuar assistindo</h2>
            <span className="text-xs text-[var(--text-muted)]">Progresso salvo localmente</span>
          </div>
          <div className="flex gap-4 overflow-x-auto pb-2 snap-x">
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
                  className="group w-[220px] shrink-0 snap-start overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--bg-elevated)] hover:border-[var(--primary)]"
                >
                  <div className="relative aspect-video bg-[var(--bg-muted)]">
                    <img
                      src={
                        getTmdbBackdropUrl(entry.backdropPath, 'w780') ??
                        getTmdbPosterUrl(entry.posterPath, 'w342')
                      }
                      alt={entry.title}
                      className="h-full w-full object-cover"
                    />
                    <div className="absolute inset-0 flex items-center justify-center bg-black/35 opacity-0 transition-opacity group-hover:opacity-100">
                      <Play className="h-8 w-8 fill-white text-white" aria-hidden="true" />
                    </div>
                    {entry.completed ? (
                      <span className="absolute top-2 right-2 inline-flex items-center gap-1 rounded bg-emerald-600/90 px-1.5 py-0.5 text-[10px] font-bold text-white">
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        Concluído
                      </span>
                    ) : null}
                    <div className="absolute inset-x-0 bottom-0 h-1 bg-white/20">
                      <div
                        className="h-full bg-[var(--primary)]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                  <div className="p-2.5">
                    <p className="truncate text-xs font-semibold text-[var(--text)]">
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
          </div>
        </section>
      ) : null}

      {/* Search Results */}
      {appliedQuery.trim() ? (
        <section className="space-y-3" aria-label="Resultados da busca">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-[var(--text)]">
              Resultados para &ldquo;{appliedQuery}&rdquo;
            </h2>
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                setAppliedQuery('');
              }}
              className="text-xs text-[var(--primary)] hover:underline"
            >
              Limpar busca
            </button>
          </div>
          {(catalog?.searchResults?.length ?? 0) === 0 ? (
            <Card className="p-6 text-center text-sm text-[var(--text-muted)]">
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

      {/* Loading skeleton */}
      {loading && !catalog ? (
        <Card className="p-10 text-center text-sm text-[var(--text-muted)]">
          Carregando catálogo do CineStream...
        </Card>
      ) : null}

      {/* Horizontal Carousels */}
      {(catalog?.shelves ?? []).map((shelf) => (
        <section key={shelf.id} className="space-y-3" aria-label={shelf.title}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-[var(--text)]">{shelf.title}</h2>
              {shelf.subtitle ? (
                <p className="text-xs text-[var(--text-muted)]">{shelf.subtitle}</p>
              ) : null}
            </div>
          </div>
          <div className="flex gap-4 overflow-x-auto pb-2 snap-x">
            {shelf.items.map((item) => (
              <StreamPosterCard key={`${shelf.id}-${item.id}`} item={item} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
