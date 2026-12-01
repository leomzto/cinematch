'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  GitCompare,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { MAX_RATING_BUCKETS } from '@cinematch/shared';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { BrAgeBadge } from '@/components/ui/BrAgeBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { compareContents, getTmdbPosterUrl, searchCatalog } from '@/lib/api';
import type { ContentCardDto, ContentDetailDto } from '@/lib/types';

function parseIdsParam(raw: string | null): number[] {
  if (!raw) return [];
  const nums = raw
    .split(',')
    .map((part) => Number(part.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);
  return [...new Set(nums)].slice(0, 4);
}

function CompararContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const urlIds = useMemo(() => parseIdsParam(searchParams.get('ids')), [searchParams]);

  const [items, setItems] = useState<ContentDetailDto[]>([]);
  const [loadingComparison, setLoadingComparison] = useState(false);

  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<ContentCardDto[]>([]);
  const [error, setError] = useState<string | null>(null);

  const syncIdsToUrl = useCallback(
    (nextIds: number[]) => {
      const clean = [...new Set(nextIds.filter((n) => Number.isInteger(n) && n > 0))].slice(0, 4);
      const nextUrl = clean.length > 0 ? `${pathname}?ids=${clean.join(',')}` : pathname;
      router.replace(nextUrl, { scroll: false });
    },
    [pathname, router],
  );

  useEffect(() => {
    if (urlIds.length === 0) {
      setItems([]);
      return;
    }

    let cancelled = false;
    setLoadingComparison(true);
    setError(null);

    compareContents(urlIds)
      .then((res) => {
        if (!cancelled) {
          setItems(res.items ?? []);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : 'Não foi possível comparar os títulos selecionados.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingComparison(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [urlIds]);

  async function handleSearch(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      setSearchResults([]);
      return;
    }
    setSearching(true);
    setError(null);
    try {
      const res = await searchCatalog({ q: trimmed, limit: 8, saveHistory: false });
      setSearchResults(res.items ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao buscar títulos para comparar.');
    } finally {
      setSearching(false);
    }
  }

  function handleAddId(id: number) {
    if (urlIds.includes(id)) return;
    if (urlIds.length >= 4) {
      setError('Você pode comparar no máximo 4 títulos simultaneamente.');
      return;
    }
    setError(null);
    syncIdsToUrl([...urlIds, id]);
    setSearchResults([]);
    setQuery('');
  }

  function handleRemoveId(id: number) {
    syncIdsToUrl(urlIds.filter((item) => item !== id));
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="eyebrow">Lado a lado</p>
          <h1 className="font-display mt-1 flex items-center gap-2 text-3xl font-semibold tracking-[-0.015em] text-[var(--text)] sm:text-4xl">
            <GitCompare className="h-6 w-6 text-[var(--gold)]" aria-hidden="true" />
            Comparar Títulos
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            Compare até 4 filmes ou séries lado a lado: notas externas, classificação BR, duração, elenco e onde assistir.
          </p>
        </div>

        {urlIds.length > 0 ? (
          <Button variant="secondary" onClick={() => syncIdsToUrl([])} className="w-fit text-xs">
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            Limpar seleção ({urlIds.length}/4)
          </Button>
        ) : null}
      </div>

      {error ? <AlertBanner variant="error" message={error} /> : null}

      {/* Search & Add Title */}
      <Card className="space-y-4">
        <form onSubmit={(e) => void handleSearch(e)} className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <label htmlFor="compare-search-input" className="sr-only">
              Buscar título para adicionar à comparação
            </label>
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <input
              id="compare-search-input"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar filme ou série para comparar (máx. 4)..."
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] py-2.5 pl-10 pr-4 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)]/70"
            />
          </div>
          <Button type="submit" disabled={searching || urlIds.length >= 4}>
            {searching ? 'Buscando...' : 'Buscar título'}
          </Button>
        </form>

        {/* Selected Chips */}
        {items.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {items.map((item) => (
              <span
                key={item.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--primary)]/40 bg-[var(--primary)]/10 px-3 py-1 text-xs font-medium text-[var(--text)]"
              >
                <span>{item.title}</span>
                <button
                  type="button"
                  aria-label={`Remover ${item.title} da comparação`}
                  onClick={() => handleRemoveId(item.id)}
                  className="rounded-full p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-muted)] hover:text-[var(--text)]"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
        ) : null}

        {/* Search Results Dropdown */}
        {searchResults.length > 0 ? (
          <div className="space-y-2 border-t border-[var(--border)] pt-3">
            <p className="text-xs font-medium text-[var(--text-muted)]">
              Resultados encontrados ({searchResults.length}):
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {searchResults.map((res) => {
                const alreadyAdded = urlIds.includes(res.id);
                return (
                  <div
                    key={res.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <img
                        src={getTmdbPosterUrl(res.posterPath, 'w342')}
                        alt={`Pôster de ${res.title}`}
                        className="h-12 w-8 shrink-0 rounded-lg object-cover"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[var(--text)]">
                          {res.title}
                        </p>
                        <p className="text-xs text-[var(--text-muted)]">
                          {res.type === 'MOVIE' ? 'Filme' : 'Série'}
                          {res.releaseYear ? ` • ${res.releaseYear}` : ''}
                        </p>
                      </div>
                    </div>

                    <Button
                      variant="secondary"
                      disabled={alreadyAdded || urlIds.length >= 4}
                      onClick={() => handleAddId(res.id)}
                      className="shrink-0 px-2.5 py-1 text-xs"
                    >
                      {alreadyAdded ? (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                          Adicionado
                        </>
                      ) : (
                        <>
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          Adicionar
                        </>
                      )}
                    </Button>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </Card>

      {/* Comparison Matrix */}
      {loadingComparison ? (
        <Card className="py-12 text-center text-sm text-[var(--text-muted)]">
          Carregando comparação...
        </Card>
      ) : items.length === 0 ? (
        <Card className="space-y-3 py-12 text-center">
          <p className="text-sm text-[var(--text-muted)]">
            Nenhum título selecionado ainda. Use a busca acima para adicionar até 4 títulos à matriz de comparação.
          </p>
        </Card>
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[640px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--bg)]">
                <th className="w-44 p-4 align-top text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Critério
                </th>
                {items.map((item) => (
                  <th key={item.id} className="min-w-[190px] p-4 align-top">
                    <div className="space-y-2.5">
                      <div className="relative">
                        <img
                          src={getTmdbPosterUrl(item.posterPath, 'w342')}
                          alt={`Pôster de ${item.title}`}
                          className="h-44 w-32 rounded-xl border border-[var(--border)] object-cover"
                        />
                        <button
                          type="button"
                          aria-label={`Remover ${item.title}`}
                          onClick={() => handleRemoveId(item.id)}
                          className="mt-2 inline-flex items-center gap-1 rounded-lg border border-[var(--border)] px-2 py-1 text-[11px] font-medium text-[var(--text-muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)]"
                        >
                          <X className="h-3 w-3" aria-hidden="true" />
                          Remover
                        </button>
                      </div>
                      <Link
                        href={`/conteudo/${item.id}`}
                        className="block text-base font-bold text-[var(--text)] hover:text-[var(--primary)]"
                      >
                        {item.title}
                      </Link>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>

            <tbody className="divide-y divide-[var(--border)]">
              <tr>
                <th scope="row" className="p-4 text-xs font-semibold text-[var(--text-muted)]">
                  Tipo &amp; Ano
                </th>
                {items.map((item) => (
                  <td key={item.id} className="p-4 text-sm text-[var(--text)]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge>{item.type === 'MOVIE' ? 'Filme' : 'Série'}</Badge>
                      <span>{item.releaseYear ?? '—'}</span>
                    </div>
                  </td>
                ))}
              </tr>

              <tr>
                <th scope="row" className="p-4 text-xs font-semibold text-[var(--text-muted)]">
                  Classificação BR (N7)
                </th>
                {items.map((item) => (
                  <td key={item.id} className="p-4">
                    <div className="space-y-1.5">
                      <BrAgeBadge age={item.effectiveBrAge} showFullLabel />
                      {item.certifications?.length > 0 ? (
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {item.certifications
                            .slice(0, 2)
                            .map((c) => `${c.country}: ${c.certification}`)
                            .join(' • ')}
                        </p>
                      ) : null}
                    </div>
                  </td>
                ))}
              </tr>

              <tr>
                <th scope="row" className="p-4 text-xs font-semibold text-[var(--text-muted)]">
                  Duração / Temporadas
                </th>
                {items.map((item) => (
                  <td key={item.id} className="p-4 text-sm text-[var(--text)]">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                      {item.type === 'SERIES' && item.series?.numberOfSeasons
                        ? `${item.series.numberOfSeasons} temp. (${item.series.numberOfEpisodes ?? '?'} eps)`
                        : item.runtimeMinutes
                          ? `${item.runtimeMinutes} min`
                          : '—'}
                    </span>
                  </td>
                ))}
              </tr>

              <tr>
                <th scope="row" className="p-4 text-xs font-semibold text-[var(--text-muted)]">
                  Avaliações externas
                </th>
                {items.map((item) => (
                  <td key={item.id} className="space-y-1 p-4 text-xs text-[var(--text)]">
                    <p className="flex items-center gap-1">
                      <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
                      TMDB:{' '}
                      <strong>
                        {item.tmdbRating !== null && item.tmdbRating !== undefined
                          ? item.tmdbRating.toFixed(1)
                          : '—'}
                      </strong>
                    </p>
                    <p>
                      IMDb:{' '}
                      <strong>
                        {item.imdbRating !== null && item.imdbRating !== undefined
                          ? item.imdbRating.toFixed(1)
                          : '—'}
                      </strong>
                    </p>
                    <p>
                      Metascore: <strong>{item.metascore ?? '—'}</strong> • RT:{' '}
                      <strong>
                        {item.rottenTomatoes !== null && item.rottenTomatoes !== undefined
                          ? `${item.rottenTomatoes}%`
                          : '—'}
                      </strong>
                    </p>
                  </td>
                ))}
              </tr>

              <tr>
                <th scope="row" className="p-4 text-xs font-semibold text-[var(--text-muted)]">
                  Gêneros
                </th>
                {items.map((item) => (
                  <td key={item.id} className="p-4">
                    <div className="flex flex-wrap gap-1">
                      {(item.genres ?? []).map((g) => (
                        <Badge key={g.id}>{g.name}</Badge>
                      ))}
                    </div>
                  </td>
                ))}
              </tr>

              <tr>
                <th scope="row" className="p-4 text-xs font-semibold text-[var(--text-muted)]">
                  Elenco principal
                </th>
                {items.map((item) => {
                  const cast = (item.credits ?? [])
                    .filter((c) => c.role === 'ACTOR')
                    .slice(0, 4)
                    .map((c) => c.name);
                  return (
                    <td key={item.id} className="p-4 text-xs text-[var(--text-muted)]">
                      {cast.length > 0 ? cast.join(', ') : '—'}
                    </td>
                  );
                })}
              </tr>

              <tr>
                <th scope="row" className="p-4 text-xs font-semibold text-[var(--text-muted)]">
                  Onde assistir (BR)
                </th>
                {items.map((item) => {
                  const brProviders = (item.availability ?? []).filter(
                    (a) => a.country.toUpperCase() === 'BR',
                  );
                  const names = [...new Set(brProviders.map((p) => p.providerName))];
                  return (
                    <td key={item.id} className="p-4">
                      {names.length === 0 ? (
                        <span className="text-xs text-[var(--text-muted)]">Não informado</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {names.slice(0, 5).map((name) => (
                            <Badge key={name}>{name}</Badge>
                          ))}
                        </div>
                      )}
                    </td>
                  );
                })}
              </tr>

              <tr>
                <th scope="row" className="p-4 text-xs font-semibold text-[var(--text-muted)]">
                  Sua biblioteca
                </th>
                {items.map((item) => {
                  const st = item.userState;
                  if (!st) {
                    return (
                      <td key={item.id} className="p-4 text-xs text-[var(--text-muted)]">
                        Sem registro / não autenticado
                      </td>
                    );
                  }
                  const flags = [
                    st.isWatched ? 'Assistido' : null,
                    st.inWishlist ? 'Watchlist' : null,
                    st.isFavorite ? 'Favorito' : null,
                  ].filter(Boolean);
                  return (
                    <td key={item.id} className="space-y-1 p-4 text-xs text-[var(--text)]">
                      <p>{flags.length > 0 ? flags.join(' • ') : 'Fora das listas'}</p>
                      <p className="text-[var(--text-muted)]">
                        Nota efetiva:{' '}
                        <strong className="text-[var(--primary)]">
                          {st.effectiveRating !== null
                            ? `${st.effectiveRating.toFixed(1)}/${MAX_RATING_BUCKETS}`
                            : '—'}
                        </strong>
                      </p>
                    </td>
                  );
                })}
              </tr>
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}

export default function CompararPage() {
  return (
    <Suspense
      fallback={
        <Card className="py-12 text-center text-sm text-[var(--text-muted)]">
          Carregando comparador...
        </Card>
      }
    >
      <CompararContent />
    </Suspense>
  );
}
