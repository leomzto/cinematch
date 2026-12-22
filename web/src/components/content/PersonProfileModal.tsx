'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bookmark, CheckCircle2, Clapperboard, Film, Heart, Star, Tv, User } from 'lucide-react';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { useAuth } from '@/context/AuthContext';
import {
  ApiError,
  getSearchPerson,
  getTmdbPosterUrl,
  getTmdbProfileUrl,
  syncTmdbContent,
} from '@/lib/api';
import type { ContentCardDto, PersonCreditDto, PersonDetailDto, PersonFilmographyEntryDto } from '@/lib/types';

export interface PersonProfileModalProps {
  personId: number | null;
  initialName?: string | null;
  onClose: () => void;
}

function formatDepartmentLabel(department?: string | null): string {
  if (!department) return 'Cinema & TV';
  const normalized = department.toLowerCase();
  if (normalized === 'acting') return 'Atuação';
  if (normalized === 'directing') return 'Direção';
  if (normalized === 'writing') return 'Roteiro & Criação';
  if (normalized === 'production') return 'Produção';
  return department;
}

function buildFallbackEntries(
  person: PersonDetailDto,
  targetType: 'MOVIE' | 'SERIES',
): PersonFilmographyEntryDto[] {
  const list: Array<(ContentCardDto | PersonCreditDto) & { role?: string; character?: string | null }> =
    person.credits && person.credits.length > 0
      ? person.credits
      : person.filmography ?? [];
  const seen = new Set<number>();
  const result: PersonFilmographyEntryDto[] = [];
  for (const item of list) {
    if (item.type !== targetType || seen.has(item.id)) continue;
    seen.add(item.id);
    result.push({
      id: item.id,
      tmdbId: item.tmdbId,
      type: item.type,
      title: item.title,
      releaseYear: item.releaseYear,
      posterPath: item.posterPath,
      backdropPath: item.backdropPath,
      tmdbRating: item.tmdbRating,
      role: item.role ?? 'ACTOR',
      character: item.character ?? null,
      job: null,
      userState: item.userState ?? null,
    });
  }
  return result;
}

export function PersonProfileModal({
  personId,
  initialName,
  onClose,
}: PersonProfileModalProps) {
  const router = useRouter();
  const { isAuthenticated } = useAuth();
  const [person, setPerson] = useState<PersonDetailDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'MOVIE' | 'SERIES'>('MOVIE');
  const [expandedBio, setExpandedBio] = useState(false);
  const [openingKey, setOpeningKey] = useState<string | null>(null);

  useEffect(() => {
    if (!personId) {
      setPerson(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setExpandedBio(false);
    getSearchPerson(personId)
      .then((res) => {
        if (cancelled) return;
        setPerson(res);
        const moviesCount = res.movies?.length ?? res.filmography?.filter((c) => c.type === 'MOVIE').length ?? 0;
        const seriesCount = res.series?.length ?? res.filmography?.filter((c) => c.type === 'SERIES').length ?? 0;
        setActiveTab(moviesCount === 0 && seriesCount > 0 ? 'SERIES' : 'MOVIE');
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError ? err.message : 'Não foi possível carregar o perfil desta pessoa.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [personId]);

  const moviesList = useMemo(() => {
    if (!person) return [];
    if (Array.isArray(person.movies) && person.movies.length > 0) return person.movies;
    return buildFallbackEntries(person, 'MOVIE');
  }, [person]);

  const seriesList = useMemo(() => {
    if (!person) return [];
    if (Array.isArray(person.series) && person.series.length > 0) return person.series;
    return buildFallbackEntries(person, 'SERIES');
  }, [person]);

  const activeItems = activeTab === 'MOVIE' ? moviesList : seriesList;

  async function handleOpenTitle(item: PersonFilmographyEntryDto) {
    if (item.id) {
      onClose();
      router.push(`/conteudo/${item.id}`);
      return;
    }
    if (!isAuthenticated) {
      onClose();
      router.push(`/busca?q=${encodeURIComponent(item.title)}`);
      return;
    }
    const key = `${item.type}:${item.tmdbId}`;
    setOpeningKey(key);
    setError(null);
    try {
      const synced = await syncTmdbContent(item.type, item.tmdbId);
      onClose();
      router.push(`/conteudo/${synced.id}`);
    } catch {
      onClose();
      router.push(`/busca?q=${encodeURIComponent(item.title)}`);
    } finally {
      setOpeningKey(null);
    }
  }

  const bioText = person?.biography?.trim() || '';
  const shouldTruncateBio = bioText.length > 280;
  const visibleBio =
    shouldTruncateBio && !expandedBio ? `${bioText.slice(0, 280).trimEnd()}...` : bioText;

  return (
    <Modal
      open={Boolean(personId)}
      onClose={onClose}
      title={person?.name ?? initialName ?? 'Perfil artístico'}
      description={
        person
          ? `${formatDepartmentLabel(person.knownForDepartment)}${person.placeOfBirth ? ` · ${person.placeOfBirth}` : ''}`
          : 'Carregando informações e filmografia...'
      }
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-5">
        {error ? <AlertBanner variant="error" message={error} /> : null}

        {loading ? (
          <div className="space-y-4">
            <div className="flex gap-4">
              <div className="h-28 w-24 shrink-0 animate-pulse rounded-[10px] bg-[var(--bg-muted)]" />
              <div className="flex-1 space-y-2">
                <div className="h-5 w-48 animate-pulse rounded bg-[var(--bg-muted)]" />
                <div className="h-16 w-full animate-pulse rounded bg-[var(--bg-muted)]" />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-24 animate-pulse rounded-[10px] bg-[var(--bg-muted)]" />
              ))}
            </div>
          </div>
        ) : person ? (
          <>
            <div className="flex flex-col gap-4 rounded-[10px] border border-[var(--border)] bg-[var(--bg)] p-4 sm:flex-row">
              <div className="h-32 w-24 shrink-0 overflow-hidden rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)]">
                {getTmdbProfileUrl(person.profilePath, 'w185') ? (
                  <img
                    src={getTmdbProfileUrl(person.profilePath, 'w185')!}
                    alt={person.name}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-[var(--text-muted)]">
                    <User className="h-8 w-8" aria-hidden="true" />
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge className="border-[var(--primary)]/40 text-[var(--gold)]">
                    <Clapperboard className="mr-1 h-3 w-3" aria-hidden="true" />
                    {formatDepartmentLabel(person.knownForDepartment)}
                  </Badge>
                  {person.birthday ? (
                    <Badge>Nasc.: {person.birthday}</Badge>
                  ) : null}
                </div>

                {bioText ? (
                  <div className="space-y-1">
                    <p className="text-xs leading-relaxed text-[var(--text-muted)]">{visibleBio}</p>
                    {shouldTruncateBio ? (
                      <button
                        type="button"
                        onClick={() => setExpandedBio((prev) => !prev)}
                        className="text-xs font-semibold text-[var(--gold)] hover:underline"
                      >
                        {expandedBio ? 'Mostrar menos' : 'Ler biografia completa'}
                      </button>
                    ) : null}
                  </div>
                ) : (
                  <p className="text-xs text-[var(--text-muted)]">
                    Biografia resumida indisponível no momento. Explore os filmes e séries creditados abaixo.
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] pb-3">
              <button
                type="button"
                onClick={() => setActiveTab('MOVIE')}
                aria-pressed={activeTab === 'MOVIE'}
                className={`inline-flex touch-manipulation items-center gap-1.5 rounded-[7px] px-3.5 py-2 text-xs font-semibold transition-colors ${
                  activeTab === 'MOVIE'
                    ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                    : 'border border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                <Film className="h-3.5 w-3.5" aria-hidden="true" />
                Filmes ({moviesList.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('SERIES')}
                aria-pressed={activeTab === 'SERIES'}
                className={`inline-flex touch-manipulation items-center gap-1.5 rounded-[7px] px-3.5 py-2 text-xs font-semibold transition-colors ${
                  activeTab === 'SERIES'
                    ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                    : 'border border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                <Tv className="h-3.5 w-3.5" aria-hidden="true" />
                Séries ({seriesList.length})
              </button>
            </div>

            {activeItems.length === 0 ? (
              <div className="rounded-[10px] border border-dashed border-[var(--border)] bg-[var(--bg)] p-6 text-center text-sm text-[var(--text-muted)]">
                {activeTab === 'MOVIE'
                  ? 'Nenhum filme encontrado na filmografia disponível.'
                  : 'Nenhuma série encontrada na filmografia disponível.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {activeItems.map((entry) => {
                  const key = `${entry.type}:${entry.tmdbId}`;
                  const poster = getTmdbPosterUrl(entry.posterPath, 'w342');
                  const busy = openingKey === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={busy}
                      onClick={() => void handleOpenTitle(entry)}
                      className="flex touch-manipulation items-start gap-3 rounded-[10px] border border-[var(--border)] bg-[var(--bg)] p-2.5 text-left transition-colors hover:border-[var(--primary)]/60 disabled:opacity-60"
                    >
                      <div className="h-20 w-14 shrink-0 overflow-hidden rounded-[6px] bg-[var(--bg-muted)]">
                        {poster ? (
                          <img
                            src={poster}
                            alt={entry.title}
                            loading="lazy"
                            decoding="async"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[var(--text-muted)]">
                            {entry.type === 'SERIES' ? <Tv className="h-5 w-5" /> : <Film className="h-5 w-5" />}
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="line-clamp-1 text-sm font-semibold text-[var(--text)]">
                          {entry.title}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {entry.releaseYear ?? '—'}
                          {entry.character
                            ? ` · ${entry.character}`
                            : entry.job
                              ? ` · ${entry.job}`
                              : entry.role === 'DIRECTOR'
                                ? ' · Direção'
                                : ''}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {entry.tmdbRating ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--gold)]">
                              <Star className="h-3 w-3 fill-current" aria-hidden="true" />
                              {entry.tmdbRating.toFixed(1)}
                            </span>
                          ) : null}
                          {entry.userState?.isWatched ? (
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                              Assistido
                            </span>
                          ) : null}
                          {entry.userState?.inWishlist ? (
                            <span className="inline-flex items-center gap-1 rounded bg-[#2563EB]/20 px-1.5 py-0.5 text-[10px] font-semibold text-blue-300">
                              <Bookmark className="h-3 w-3" aria-hidden="true" />
                              Na Watchlist
                            </span>
                          ) : null}
                          {entry.userState?.isFavorite ? (
                            <span className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                              <Heart className="h-3 w-3" aria-hidden="true" />
                              Favorito
                            </span>
                          ) : null}
                          {busy ? (
                            <span className="text-[10px] text-[var(--text-muted)]">Abrindo...</span>
                          ) : null}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        ) : null}
      </div>
    </Modal>
  );
}
