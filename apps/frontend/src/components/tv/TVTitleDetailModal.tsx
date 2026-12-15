'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  BookmarkCheck,
  Film,
  Loader2,
  Play,
  Star,
  X,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';
import {
  getCinestreamTitleDetail,
  partitionSourcesByPtBr,
  pickBestTrailer,
  type CinestreamCatalogItem,
  type CinestreamSeasonInfo,
  type CinestreamSource,
  type CinestreamTrailerInfo,
} from '@/lib/cinestream-api';
import { getCinestreamAddonStreams } from '@/lib/cinestream-addons-api';
import type { ContentDetailDto } from '@/lib/types';
import { RatingPopcornSelector } from './RatingPopcornSelector';
import { TVTrailerModal } from './TVTrailerModal';
import { useTVGridNavigation } from './useTVGridNavigation';
import { tmdbImageUrl, type TVUserTitleBadge } from './tv-types';

interface TVTitleDetailModalProps {
  item: CinestreamCatalogItem;
  inWatchlist: boolean;
  isLightTheme?: boolean;
  onClose: () => void;
  onWatchlistChange: (contentId: number, inWishlist: boolean) => void;
  onUserStateChange?: (contentId: number, patch: Partial<TVUserTitleBadge>) => void;
  onStartPlayback: (payload: {
    title: string;
    subtitle?: string;
    sources: CinestreamSource[];
    initialSourceIndex: number;
    seasons: CinestreamSeasonInfo[];
    seasonNumber?: number;
    episodeNumber?: number;
  }) => void;
}

export function TVTitleDetailModal({
  item,
  inWatchlist,
  isLightTheme = false,
  onClose,
  onWatchlistChange,
  onUserStateChange,
  onStartPlayback,
}: TVTitleDetailModalProps) {
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<ContentDetailDto | null>(null);
  const [seasons, setSeasons] = useState<CinestreamSeasonInfo[]>([]);
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [selectedEpisode, setSelectedEpisode] = useState<number>(1);
  const [sources, setSources] = useState<CinestreamSource[]>([]);
  const [loadingStreams, setLoadingStreams] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [englishConfirmModal, setEnglishConfirmModal] = useState<{
    open: boolean;
    nonPtSources: CinestreamSource[];
    seasonNumber?: number;
    episodeNumber?: number;
  }>({ open: false, nonPtSources: [] });
  const [rating, setRating] = useState<number | null>(null);
  const [liked, setLiked] = useState<boolean | null>(null);
  const [savingLibrary, setSavingLibrary] = useState(false);
  const [localWatchlist, setLocalWatchlist] = useState(inWatchlist);
  const [apiTrailer, setApiTrailer] = useState<CinestreamTrailerInfo | null>(null);
  const [trailerOpen, setTrailerOpen] = useState(false);
  const [trailerReturnEl, setTrailerReturnEl] = useState<HTMLElement | null>(null);

  useTVGridNavigation({
    enabled: !trailerOpen && !englishConfirmModal.open,
    sidebarExpanded: false,
    onOpenSidebar: () => {},
    onCloseSidebar: () => {},
    containerSelector: '[data-tv-detail-modal="true"]',
  });

  useEffect(() => {
    setLocalWatchlist(inWatchlist);
  }, [inWatchlist]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    getCinestreamTitleDetail(item.id)
      .then((res) => {
        if (!active) return;
        setDetail(res.content);
        setSeasons(res.seasons ?? []);
        const firstSeason = res.seasons?.[0]?.seasonNumber ?? 1;
        setSelectedSeason(firstSeason);
        const firstEp = res.seasons?.[0]?.episodes?.[0]?.episodeNumber ?? 1;
        setSelectedEpisode(firstEp);
        setRating(res.content.userState?.rating ?? null);
        setLiked(res.content.userState?.liked ?? null);
        if (typeof res.content.userState?.inWishlist === 'boolean') {
          setLocalWatchlist(res.content.userState.inWishlist);
        }
        setApiTrailer(res.trailer ?? pickBestTrailer(res.content.videos));
      })
      .catch(() => {
        // fallback para dados básicos do item
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [item.id]);

  const fetchStreams = useCallback(
    async (seasonNum?: number, episodeNum?: number) => {
      setLoadingStreams(true);
      setStreamError(null);
      try {
        const res = await getCinestreamAddonStreams(item.id, {
          season: item.type === 'SERIES' ? seasonNum : undefined,
          episode: item.type === 'SERIES' ? episodeNum : undefined,
        });
        setSources(res.playableSources);
        return res.playableSources;
      } catch {
        setStreamError('Não foi possível consultar os add-ons instalados.');
        return [];
      } finally {
        setLoadingStreams(false);
      }
    },
    [item.id, item.type],
  );

  useEffect(() => {
    if (item.type === 'MOVIE') {
      void fetchStreams();
    } else if (seasons.length > 0) {
      void fetchStreams(selectedSeason, selectedEpisode);
    }
  }, [item.type, seasons.length, selectedSeason, selectedEpisode, fetchStreams]);

  const handlePlayAttempt = async (seasonNum?: number, episodeNum?: number) => {
    const list =
      sources.length > 0 ? sources : await fetchStreams(seasonNum, episodeNum);
    if (list.length === 0) {
      setStreamError('Nenhuma fonte de reprodução encontrada nos add-ons ativos.');
      return;
    }

    const { ptBrSources, nonPtBrSources, hasPtBrAudio } = partitionSourcesByPtBr(list);
    if (!hasPtBrAudio && nonPtBrSources.length > 0) {
      setEnglishConfirmModal({
        open: true,
        nonPtSources: nonPtBrSources,
        seasonNumber: seasonNum,
        episodeNumber: episodeNum,
      });
      return;
    }

    const ordered = [...ptBrSources, ...nonPtBrSources];
    onStartPlayback({
      title: detail?.title ?? item.title,
      subtitle:
        item.type === 'SERIES' && seasonNum && episodeNum
          ? `Temporada ${seasonNum} · Episódio ${episodeNum}`
          : undefined,
      sources: ordered,
      initialSourceIndex: 0,
      seasons,
      seasonNumber: seasonNum,
      episodeNumber: episodeNum,
    });
  };

  const handleToggleWatchlist = async () => {
    const next = !localWatchlist;
    setLocalWatchlist(next);
    setSavingLibrary(true);
    try {
      await apiRequest(`/library/${item.id}`, {
        method: 'PUT',
        body: { inWishlist: next },
      });
      onWatchlistChange(item.id, next);
    } catch {
      setLocalWatchlist(!next);
    } finally {
      setSavingLibrary(false);
    }
  };

  const handleRate = async (nextRating: number) => {
    setRating(nextRating);
    onUserStateChange?.(item.id, {
      rating: nextRating,
      ...(item.type === 'MOVIE' ? { isWatched: true } : {}),
    });
    setSavingLibrary(true);
    try {
      await apiRequest(`/library/${item.id}`, {
        method: 'PUT',
        body: { isWatched: true, rating: nextRating },
      });
    } finally {
      setSavingLibrary(false);
    }
  };

  const handleToggleLike = async (nextLiked: boolean) => {
    setLiked(nextLiked);
    onUserStateChange?.(item.id, {
      liked: nextLiked,
      ...(item.type === 'MOVIE' ? { isWatched: true } : {}),
    });
    setSavingLibrary(true);
    try {
      await apiRequest(`/library/${item.id}`, {
        method: 'PUT',
        body: { liked: nextLiked },
      });
    } finally {
      setSavingLibrary(false);
    }
  };

  const backdrop = tmdbImageUrl(detail?.backdropPath ?? item.backdropPath ?? item.posterPath, 'w1280');
  const activeSeasonObj = seasons.find((s) => s.seasonNumber === selectedSeason) ?? seasons[0];
  const resolvedTrailer = apiTrailer ?? pickBestTrailer(detail?.videos);
  const castList = (detail?.credits ?? []).filter((c) => c.role === 'ACTOR');

  return (
    <div
      data-tv-detail-modal="true"
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/80 backdrop-blur-md p-0 md:p-6"
    >
      <div
        className={`relative w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-t-3xl md:rounded-3xl border shadow-2xl ${
          isLightTheme
            ? 'border-slate-200 bg-white text-slate-900'
            : 'border-white/15 bg-[#0a101d] text-white'
        }`}
      >
        <button
          type="button"
          aria-label="Fechar detalhes"
          onClick={onClose}
          className="absolute right-4 top-4 z-20 flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur hover:bg-black/80 focus:outline-none focus:ring-2 focus:ring-white"
        >
          <X className="h-5 w-5" />
        </button>

        {/* Backdrop Header */}
        <div className="relative h-56 sm:h-72 w-full overflow-hidden bg-slate-900">
          {backdrop && (
            <img src={backdrop} alt={item.title} className="h-full w-full object-cover" />
          )}
          <div
            className={`absolute inset-0 bg-gradient-to-t ${
              isLightTheme ? 'from-white via-white/30' : 'from-[#0a101d] via-[#0a101d]/40'
            } to-transparent`}
          />
        </div>

        <div className="relative -mt-16 px-5 pb-8 sm:px-8 space-y-6">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold opacity-75">
              <span>{item.type === 'SERIES' ? 'Série' : 'Filme'}</span>
              {(detail?.releaseYear ?? item.releaseYear) && (
                <span>• {detail?.releaseYear ?? item.releaseYear}</span>
              )}
              {(detail?.tmdbRating ?? item.tmdbRating) && (
                <span className="inline-flex items-center gap-1 text-amber-400">
                  • <Star className="h-3.5 w-3.5 fill-amber-400" />
                  {(detail?.tmdbRating ?? item.tmdbRating)?.toFixed(1)}
                </span>
              )}
            </div>
            <h2 className="mt-1 text-2xl sm:text-4xl font-black tracking-tight">
              {detail?.title ?? item.title}
            </h2>
            {(detail?.overview ?? item.overview) && (
              <p className="mt-3 text-sm sm:text-base leading-relaxed opacity-85">
                {detail?.overview ?? item.overview}
              </p>
            )}
          </div>

          {/* Ações Principais */}
          <div data-tv-nav-row="detail-actions" className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={loadingStreams}
              onClick={() =>
                void handlePlayAttempt(
                  item.type === 'SERIES' ? selectedSeason : undefined,
                  item.type === 'SERIES' ? selectedEpisode : undefined,
                )
              }
              className="inline-flex items-center gap-2 rounded-xl bg-[#0064FF] px-6 py-3 text-sm font-bold text-white shadow-lg shadow-[#0064FF]/40 transition hover:bg-[#1d75ff] focus:outline-none focus:ring-2 focus:ring-white disabled:opacity-60"
            >
              {loadingStreams ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Play className="h-4 w-4 fill-white" />
              )}
              {item.type === 'SERIES'
                ? `Assistir T${selectedSeason} · E${selectedEpisode}`
                : 'Assistir Agora'}
            </button>

            <button
              type="button"
              disabled={savingLibrary}
              onClick={() => void handleToggleWatchlist()}
              className={`inline-flex items-center gap-2 rounded-xl border px-5 py-3 text-sm font-bold transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                localWatchlist
                  ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-400'
                  : isLightTheme
                    ? 'border-slate-300 bg-slate-100 text-slate-800'
                    : 'border-white/20 bg-white/10 text-white'
              }`}
            >
              {localWatchlist ? (
                <BookmarkCheck className="h-4 w-4" />
              ) : (
                <Bookmark className="h-4 w-4" />
              )}
              {localWatchlist ? 'Na Minha Lista' : '+ Minha Lista'}
            </button>

            {resolvedTrailer && (
              <button
                type="button"
                onClick={(e) => {
                  setTrailerReturnEl(e.currentTarget);
                  setTrailerOpen(true);
                }}
                className={`inline-flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                  isLightTheme
                    ? 'border-slate-300 bg-slate-100 text-slate-800'
                    : 'border-white/20 bg-white/10 text-white'
                }`}
              >
                <Film className="h-4 w-4" />
                Ver Trailer
              </button>
            )}
          </div>

          {streamError && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs font-semibold text-amber-300">
              {streamError}
            </div>
          )}

          {!loadingStreams &&
            sources.length > 0 &&
            !partitionSourcesByPtBr(sources).hasPtBrAudio && (
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-amber-500/55 bg-amber-500/12 p-4">
                <div className="space-y-1">
                  <p className="flex items-center gap-2 text-sm font-extrabold text-amber-400">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    Áudio PT-BR indisponível. Buscar em inglês?
                  </p>
                  <p className="text-xs text-slate-300">
                    Nenhuma fonte dublada em português foi encontrada nos seus add-ons ativos para
                    este título/episódio.
                  </p>
                </div>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      const { nonPtBrSources } = partitionSourcesByPtBr(sources);
                      if (nonPtBrSources.length === 0) return;
                      onStartPlayback({
                        title: detail?.title ?? item.title,
                        subtitle:
                          item.type === 'SERIES'
                            ? `Temporada ${selectedSeason} · Episódio ${selectedEpisode}`
                            : undefined,
                        sources: nonPtBrSources,
                        initialSourceIndex: 0,
                        seasons,
                        seasonNumber: item.type === 'SERIES' ? selectedSeason : undefined,
                        episodeNumber: item.type === 'SERIES' ? selectedEpisode : undefined,
                      });
                    }}
                    className="rounded-xl border-2 border-white bg-[#0064FF] px-4 py-2 text-xs font-bold text-white shadow-[0_0_20px_rgba(0,100,255,0.6)]"
                  >
                    Buscar em inglês
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-xs font-semibold text-white"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}

          {/* Avaliação Baldes de Pipoca + Gostei/Não Gostei */}
          <RatingPopcornSelector
            rating={rating}
            liked={liked}
            saving={savingLibrary}
            isLightTheme={isLightTheme}
            onRate={(r) => void handleRate(r)}
            onToggleLike={(l) => void handleToggleLike(l)}
          />

          {/* Elenco */}
          {castList.length > 0 && (
            <div>
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wider opacity-70">Elenco</h3>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {castList.slice(0, 8).map((person) => (
                  <div
                    key={`${person.personId}-${person.name}`}
                    className={`shrink-0 rounded-xl border px-3 py-2 text-xs ${
                      isLightTheme ? 'border-slate-200 bg-slate-50' : 'border-white/10 bg-white/5'
                    }`}
                  >
                    <p className="font-bold">{person.name}</p>
                    {person.character && <p className="opacity-65">{person.character}</p>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Temporadas e Episódios */}
          {loading ? (
            <div className="flex items-center gap-2 text-sm opacity-70">
              <Loader2 className="h-4 w-4 animate-spin" /> Carregando detalhes completos...
            </div>
          ) : (
            item.type === 'SERIES' &&
            seasons.length > 0 && (
              <div className="space-y-3">
                <div data-tv-nav-row="detail-seasons" className="flex flex-wrap gap-2">
                  {seasons.map((s) => (
                    <button
                      key={s.seasonNumber}
                      type="button"
                      onClick={() => {
                        setSelectedSeason(s.seasonNumber);
                        setSelectedEpisode(s.episodes[0]?.episodeNumber ?? 1);
                      }}
                      className={`rounded-xl px-3.5 py-2 text-xs font-bold transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                        selectedSeason === s.seasonNumber
                          ? 'bg-[#0064FF] text-white'
                          : isLightTheme
                            ? 'bg-slate-200 text-slate-700'
                            : 'bg-white/10 text-slate-300'
                      }`}
                    >
                      {s.name ?? `Temporada ${s.seasonNumber}`}
                    </button>
                  ))}
                </div>

                {activeSeasonObj && (
                  <div data-tv-nav-row="detail-episodes" data-tv-nav-wrap="true" className="grid gap-2 sm:grid-cols-2">
                    {activeSeasonObj.episodes.map((ep) => {
                      const active = ep.episodeNumber === selectedEpisode;
                      return (
                        <button
                          key={ep.episodeNumber}
                          type="button"
                          onClick={() => {
                            setSelectedEpisode(ep.episodeNumber);
                            void handlePlayAttempt(activeSeasonObj.seasonNumber, ep.episodeNumber);
                          }}
                          className={`flex items-center justify-between gap-3 rounded-xl border p-3 text-left transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                            active
                              ? 'border-[#0064FF] bg-[#0064FF]/15'
                              : isLightTheme
                                ? 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                                : 'border-white/10 bg-white/5 hover:bg-white/10'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold">
                              E{ep.episodeNumber} · {ep.name}
                            </p>
                            {ep.overview && (
                              <p className="mt-0.5 line-clamp-1 text-[11px] opacity-65">
                                {ep.overview}
                              </p>
                            )}
                          </div>
                          <Play className="h-4 w-4 shrink-0 text-[#0064FF]" />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )
          )}
        </div>
      </div>

      {/* Confirmação obrigatória antes de usar fontes em Inglês */}
      {englishConfirmModal.open && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/80 p-4">
          <div className="w-full max-w-md rounded-2xl border border-amber-400/40 bg-[#0d1424] p-6 text-white shadow-2xl">
            <div className="flex items-center gap-3 text-amber-400">
              <AlertTriangle className="h-6 w-6 shrink-0" />
              <h3 className="text-lg font-extrabold">Áudio em Português (PT-BR) indisponível</h3>
            </div>
            <p className="mt-3 text-sm text-slate-300 leading-relaxed">
              Não foi encontrado áudio em Português (PT-BR) para este título/episódio nos seus
              add-ons ativos no momento. Deseja exibir/reproduzir fontes com áudio em inglês?
            </p>
            <div className="mt-5 flex flex-wrap justify-end gap-2.5">
              <button
                type="button"
                onClick={() =>
                  setEnglishConfirmModal({ open: false, nonPtSources: [] })
                }
                className="rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white"
              >
                Cancelar / Voltar
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => {
                  const payload = englishConfirmModal;
                  setEnglishConfirmModal({ open: false, nonPtSources: [] });
                  onStartPlayback({
                    title: detail?.title ?? item.title,
                    subtitle:
                      item.type === 'SERIES' && payload.seasonNumber && payload.episodeNumber
                        ? `Temporada ${payload.seasonNumber} · Episódio ${payload.episodeNumber}`
                        : undefined,
                    sources: payload.nonPtSources,
                    initialSourceIndex: 0,
                    seasons,
                    seasonNumber: payload.seasonNumber,
                    episodeNumber: payload.episodeNumber,
                  });
                }}
                className="rounded-xl bg-[#0064FF] px-4 py-2.5 text-sm font-bold text-white"
              >
                Buscar áudio em inglês
              </button>
            </div>
          </div>
        </div>
      )}
      {trailerOpen && resolvedTrailer && (
        <TVTrailerModal
          videoKey={resolvedTrailer.key}
          title={detail?.title ?? item.title}
          language={resolvedTrailer.language}
          returnFocusEl={trailerReturnEl}
          onClose={() => setTrailerOpen(false)}
        />
      )}
    </div>
  );
}
