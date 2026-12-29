'use client';

import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Captions,
  CheckCircle2,
  ExternalLink,
  Film,
  Info,
  Play,
  SkipForward,
  Star,
  Tv,
  Volume2,
} from 'lucide-react';
import { classifyRatingBucket, MAX_RATING_BUCKETS } from '@claquet/shared';
import { CineStreamPlayer } from '@/components/cinestream/CineStreamPlayer';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { BrAgeBadge } from '@/components/ui/BrAgeBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { PopcornRating } from '@/components/ui/PopcornRating';
import { useAuth } from '@/context/AuthContext';
import {
  ApiError,
  createSession,
  getTmdbBackdropUrl,
  getTmdbPosterUrl,
  getTmdbStillUrl,
  updateEpisodeProgress,
  updateLibraryItem,
} from '@/lib/api';
import {
  getCinestreamAddonStreams,
  type CinestreamAddonStreamsResponse,
} from '@/lib/cinestream-addons-api';
import {
  detectPlaybackPlatform,
  fetchRemotePlaybackProgress,
  getCinestreamTitleDetail,
  getSavedPlaybackProgress,
  mergeRemotePlaybackProgress,
  savePlaybackProgress,
  syncPlaybackProgressToServer,
  type CinestreamContinueWatchingEntry,
  type CinestreamSource,
  type CinestreamTitleDetailResponse,
} from '@/lib/cinestream-api';
import {
  clearPrewarmedEpisodes,
  getPrewarmedEpisode,
  prewarmNextEpisode,
  type PrewarmableStream,
} from '@/lib/player-engine';

export default function CineStreamTitlePage() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { isAuthenticated, isLoading: authLoading, user } = useAuth();

  const contentId = Number(params.id);
  const initialSeasonParam = searchParams.get('season');
  const initialEpisodeParam = searchParams.get('episode');
  const cinePartyCode = searchParams.get('cineparty')?.trim() || null;

  const [addonStreams, setAddonStreams] = useState<CinestreamAddonStreamsResponse | null>(null);
  const [addonStreamsLoading, setAddonStreamsLoading] = useState(false);

  const [selectedSeason, setSelectedSeason] = useState<number | undefined>(() =>
    initialSeasonParam ? Number(initialSeasonParam) : undefined,
  );
  const [selectedEpisode, setSelectedEpisode] = useState<number | undefined>(() =>
    initialEpisodeParam ? Number(initialEpisodeParam) : undefined,
  );

  const [data, setData] = useState<CinestreamTitleDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [showPlayer, setShowPlayer] = useState(true);
  const [trailerOpen, setTrailerOpen] = useState(false);

  // Post-completion rating prompt modal (never auto-assigns rating)
  const [ratingModalOpen, setRatingModalOpen] = useState(false);
  const [pendingRating, setPendingRating] = useState<number | null>(null);
  const [savingRating, setSavingRating] = useState(false);

  const sessionRecordedKeysRef = useRef<Set<string>>(new Set());
  const prewarmAddonResponseRef = useRef<Map<string, CinestreamAddonStreamsResponse>>(new Map());
  const playerSectionRef = useRef<HTMLDivElement | null>(null);
  const lastSavedTickRef = useRef(0);
  const lastRemoteSyncRef = useRef(0);
  const latestProgressEntryRef = useRef<CinestreamContinueWatchingEntry | null>(null);
  const [remoteProgressVersion, setRemoteProgressVersion] = useState(0);

  useEffect(() => {
    if (!isAuthenticated || !user?.id) return;
    let cancelled = false;
    const activeUserId = user.id;

    fetchRemotePlaybackProgress()
      .then((res) => {
        if (cancelled) return;
        mergeRemotePlaybackProgress(activeUserId, res.items ?? []);
        setRemoteProgressVersion((v) => v + 1);
      })
      .catch(() => {
        // Mantém fallback local sem interromper reprodução
      });

    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, user?.id, contentId]);

  useEffect(() => {
    lastRemoteSyncRef.current = 0;
  }, [contentId, selectedSeason, selectedEpisode]);

  const initialSeasonRef = useRef(initialSeasonParam);
  const initialEpisodeRef = useRef(initialEpisodeParam);

  useEffect(() => {
    const parsedSeason = initialSeasonParam ? Number(initialSeasonParam) : NaN;
    const parsedEpisode = initialEpisodeParam ? Number(initialEpisodeParam) : NaN;
    if (Number.isInteger(parsedSeason) && parsedSeason > 0) {
      setSelectedSeason(parsedSeason);
    } else {
      setSelectedSeason(undefined);
    }
    if (Number.isInteger(parsedEpisode) && parsedEpisode > 0) {
      setSelectedEpisode(parsedEpisode);
    } else {
      setSelectedEpisode(undefined);
    }
  }, [contentId, initialSeasonParam, initialEpisodeParam]);

  const loadDetail = useCallback(async () => {
    if (!Number.isFinite(contentId) || contentId <= 0) {
      setError('Identificador de título inválido.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const parsedSeason = initialSeasonRef.current ? Number(initialSeasonRef.current) : NaN;
    const parsedEpisode = initialEpisodeRef.current ? Number(initialEpisodeRef.current) : NaN;
    const seasonNum = Number.isInteger(parsedSeason) && parsedSeason > 0 ? parsedSeason : undefined;
    const episodeNum = Number.isInteger(parsedEpisode) && parsedEpisode > 0 ? parsedEpisode : undefined;
    try {
      const res = await getCinestreamTitleDetail(contentId, {
        season: seasonNum,
        episode: episodeNum,
      });
      setData(res);

      if (res.content.type === 'SERIES' && res.seasons.length > 0) {
        const currentSeason =
          res.seasons.find((s) => s.seasonNumber === seasonNum) ?? res.seasons[0];
        if (seasonNum === undefined && currentSeason) {
          setSelectedSeason(currentSeason.seasonNumber);
        }
        if (episodeNum === undefined && currentSeason?.episodes[0]) {
          setSelectedEpisode(currentSeason.episodes[0].episodeNumber);
        }
      }
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível carregar este título no Claquet TV+.',
      );
    } finally {
      setLoading(false);
    }
  }, [contentId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const effectiveSeriesSeason =
    data?.content.type === 'SERIES'
      ? (selectedSeason ?? data.seasons[0]?.seasonNumber)
      : undefined;
  const effectiveSeriesEpisode =
    data?.content.type === 'SERIES' && typeof effectiveSeriesSeason === 'number'
      ? (selectedEpisode ??
        data.seasons.find((s) => s.seasonNumber === effectiveSeriesSeason)?.episodes[0]
          ?.episodeNumber ??
        data.seasons[0]?.episodes[0]?.episodeNumber ??
        1)
      : undefined;

  useEffect(() => {
    const prewarmMap = prewarmAddonResponseRef.current;
    return () => {
      clearPrewarmedEpisodes();
      prewarmMap.clear();
    };
  }, [contentId]);

  useEffect(() => {
    if (authLoading) return;
    if (!Number.isFinite(contentId) || contentId <= 0 || !data?.content) return;
    if (
      data.content.type === 'SERIES' &&
      (typeof effectiveSeriesSeason !== 'number' || typeof effectiveSeriesEpisode !== 'number')
    ) {
      return;
    }

    const prewarmKey = `${contentId}:${effectiveSeriesSeason ?? 0}:${effectiveSeriesEpisode ?? 0}`;
    const prewarmed = getPrewarmedEpisode(prewarmKey);
    if (prewarmed && prewarmed.streams.length > 0) {
      const cachedResponse = prewarmAddonResponseRef.current.get(prewarmKey);
      if (cachedResponse) {
        setAddonStreams(cachedResponse);
      } else {
        setAddonStreams({
          playableSources: prewarmed.streams as unknown as CinestreamSource[],
          externalLinks: [],
          subtitles: [],
          hasPtBrAudio: false,
          hasPtBrSubtitles: false,
          audioNotice: '',
          errors: [],
        });
      }
      setAddonStreamsLoading(false);
      return undefined;
    }

    let cancelled = false;
    setAddonStreams(null);
    setAddonStreamsLoading(true);
    void getCinestreamAddonStreams(contentId, {
      season: effectiveSeriesSeason,
      episode: effectiveSeriesEpisode,
    })
      .then((res) => {
        if (!cancelled) setAddonStreams(res);
      })
      .catch(() => {
        if (!cancelled) setAddonStreams(null);
      })
      .finally(() => {
        if (!cancelled) setAddonStreamsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [authLoading, user?.id, contentId, data?.content, effectiveSeriesSeason, effectiveSeriesEpisode]);

  const content = data?.content ?? null;
  const seasons = useMemo(() => {
    return (data?.seasons ?? []).map((s) => {
      if (s.episodes.length === 0 && (s.episodeCount ?? 0) > 0) {
        const count = Math.min(Number(s.episodeCount), 200);
        return {
          ...s,
          episodes: Array.from({ length: count }, (_, idx) => ({
            id: undefined,
            episodeNumber: idx + 1,
            name: `Episódio ${idx + 1}`,
            overview: null,
            airDate: null,
            runtimeMinutes: null,
            stillPath: null,
            tmdbRating: null,
          })),
        };
      }
      return s;
    });
  }, [data?.seasons]);

  const navigateToEpisode = useCallback(
    (seasonNumber: number, episodeNumber: number) => {
      setSelectedSeason(seasonNumber);
      setSelectedEpisode(episodeNumber);
      setShowPlayer(true);
      if (content) {
        const qs = new URLSearchParams({
          season: String(seasonNumber),
          episode: String(episodeNumber),
        });
        router.replace(`/stream/${content.id}?${qs.toString()}`);
      }
      if (typeof window !== 'undefined') {
        window.requestAnimationFrame(() => {
          playerSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      }
    },
    [content, router],
  );

  const currentSeasonObj = useMemo(
    () => seasons.find((s) => s.seasonNumber === selectedSeason) ?? seasons[0] ?? null,
    [seasons, selectedSeason],
  );

  const currentEpisodeObj = useMemo(() => {
    if (!currentSeasonObj) return null;
    return (
      currentSeasonObj.episodes.find((ep) => ep.episodeNumber === selectedEpisode) ??
      currentSeasonObj.episodes[0] ??
      null
    );
  }, [currentSeasonObj, selectedEpisode]);

  const nextEpisodeTarget = useMemo(() => {
    if (!currentSeasonObj || !currentEpisodeObj) return null;
    const epIdx = currentSeasonObj.episodes.findIndex(
      (ep) => ep.episodeNumber === currentEpisodeObj.episodeNumber,
    );
    if (epIdx >= 0 && epIdx + 1 < currentSeasonObj.episodes.length) {
      return {
        seasonNumber: currentSeasonObj.seasonNumber,
        episodeNumber: currentSeasonObj.episodes[epIdx + 1].episodeNumber,
      };
    }
    const seasonIdx = seasons.findIndex((s) => s.seasonNumber === currentSeasonObj.seasonNumber);
    if (seasonIdx >= 0 && seasonIdx + 1 < seasons.length && seasons[seasonIdx + 1].episodes[0]) {
      return {
        seasonNumber: seasons[seasonIdx + 1].seasonNumber,
        episodeNumber: seasons[seasonIdx + 1].episodes[0].episodeNumber,
      };
    }
    return null;
  }, [seasons, currentSeasonObj, currentEpisodeObj]);

  const handlePrewarmNextEpisode = useCallback(() => {
    if (!content || content.type !== 'SERIES' || !nextEpisodeTarget) return;
    const key = `${content.id}:${nextEpisodeTarget.seasonNumber}:${nextEpisodeTarget.episodeNumber}`;
    void prewarmNextEpisode({
      key,
      resolveStreams: async () => {
        const res = await getCinestreamAddonStreams(content.id, {
          season: nextEpisodeTarget.seasonNumber,
          episode: nextEpisodeTarget.episodeNumber,
        });
        prewarmAddonResponseRef.current.set(key, res);
        return (res.playableSources ?? []) as unknown as PrewarmableStream[];
      },
    });
  }, [content, nextEpisodeTarget]);

  const primaryTrailer = useMemo(() => {
    const videos = (content?.videos ?? []).filter((v) => v.site?.toLowerCase() === 'youtube');
    return videos.find((v) => v.kind?.toLowerCase() === 'trailer') ?? videos[0] ?? null;
  }, [content?.videos]);

  const initialPositionSeconds = useMemo(() => {
    if (!content) return 0;
    const saved = getSavedPlaybackProgress(
      content.id,
      content.type === 'SERIES' ? currentSeasonObj?.seasonNumber : undefined,
      content.type === 'SERIES' ? currentEpisodeObj?.episodeNumber : undefined,
      user?.id ?? null,
    );
    return saved && !saved.completed ? saved.positionSeconds : 0;
  }, [
    content,
    currentSeasonObj?.seasonNumber,
    currentEpisodeObj?.episodeNumber,
    user?.id,
    remoteProgressVersion,
  ]);

  useEffect(() => {
    const flushProgress = () => {
      const entry = latestProgressEntryRef.current;
      if (!entry || entry.completed) return;
      savePlaybackProgress(entry);
      if (isAuthenticated && user?.id) {
        void syncPlaybackProgressToServer(entry, { keepalive: true });
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushProgress();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', flushProgress);
    return () => {
      flushProgress();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', flushProgress);
    };
  }, [isAuthenticated, user?.id]);

  const handleProgress = useCallback(
    (
      positionSeconds: number,
      durationSeconds: number,
      meta?: { platform?: string; watchedAt?: string; force?: boolean },
    ) => {
      if (!content) return;
      const nowIso = new Date().toISOString();
      const entry: CinestreamContinueWatchingEntry = {
        userId: user?.id ?? null,
        contentId: content.id,
        type: content.type,
        title: content.title,
        posterPath: content.posterPath,
        backdropPath: content.backdropPath ?? null,
        seasonNumber: content.type === 'SERIES' ? currentSeasonObj?.seasonNumber : undefined,
        episodeNumber: content.type === 'SERIES' ? currentEpisodeObj?.episodeNumber : undefined,
        positionSeconds,
        durationSeconds,
        // Nunca conclui automaticamente apenas por progresso isolado.
        completed: false,
        platform: meta?.platform ?? detectPlaybackPlatform(),
        watchedAt: meta?.watchedAt ?? nowIso,
        updatedAt: nowIso,
      };
      latestProgressEntryRef.current = entry;

      const now = Date.now();
      if (!meta?.force && now - lastSavedTickRef.current < 3000) return;
      lastSavedTickRef.current = now;
      savePlaybackProgress(entry);

      if (isAuthenticated && user?.id && (meta?.force || now - lastRemoteSyncRef.current >= 10000)) {
        lastRemoteSyncRef.current = now;
        void syncPlaybackProgressToServer(entry);
      }
    },
    [content, currentSeasonObj?.seasonNumber, currentEpisodeObj?.episodeNumber, isAuthenticated, user?.id],
  );

  const handlePlaybackComplete = useCallback(
    async (
      durationSeconds: number,
      meta?: { platform?: string; watchedAt?: string },
    ) => {
      if (!content) return;
      const key = `${user?.id ?? 'anon'}:${content.id}:${currentSeasonObj?.seasonNumber ?? 0}:${currentEpisodeObj?.episodeNumber ?? 0}`;
      const nowIso = new Date().toISOString();
      const completedEntry: CinestreamContinueWatchingEntry = {
        userId: user?.id ?? null,
        contentId: content.id,
        type: content.type,
        title: content.title,
        posterPath: content.posterPath,
        backdropPath: content.backdropPath ?? null,
        seasonNumber: content.type === 'SERIES' ? currentSeasonObj?.seasonNumber : undefined,
        episodeNumber: content.type === 'SERIES' ? currentEpisodeObj?.episodeNumber : undefined,
        positionSeconds: durationSeconds,
        durationSeconds,
        completed: true,
        platform: meta?.platform ?? detectPlaybackPlatform(),
        watchedAt: meta?.watchedAt ?? nowIso,
        updatedAt: nowIso,
      };
      latestProgressEntryRef.current = completedEntry;
      savePlaybackProgress(completedEntry);

      if (content.type === 'SERIES' && nextEpisodeTarget) {
        savePlaybackProgress({
          userId: user?.id ?? null,
          contentId: content.id,
          type: 'SERIES',
          title: content.title,
          posterPath: content.posterPath,
          backdropPath: content.backdropPath ?? null,
          seasonNumber: nextEpisodeTarget.seasonNumber,
          episodeNumber: nextEpisodeTarget.episodeNumber,
          positionSeconds: 0,
          durationSeconds: 0,
          completed: false,
          updatedAt: new Date(Date.now() + 10).toISOString(),
        });
      }

      if (sessionRecordedKeysRef.current.has(key)) return;
      sessionRecordedKeysRef.current.add(key);

      if (!isAuthenticated) {
        if (isAuthenticated && user?.id) {
          void syncPlaybackProgressToServer(completedEntry);
        }
        setFeedback('Reprodução concluída! Entre na sua conta para salvar histórico e avaliações.');
        return;
      }

      try {
        await syncPlaybackProgressToServer(completedEntry);

        if (content.type === 'SERIES' && currentEpisodeObj?.id) {
          await updateEpisodeProgress(content.id, currentEpisodeObj.id, {
            watched: true,
          });
        }
        // Registra WatchSession concluída sem atribuir nota automática
        await createSession(content.id, {
          status: 'FINISHED',
          watchedAt: completedEntry.watchedAt,
          note:
            content.type === 'SERIES' && currentSeasonObj && currentEpisodeObj
              ? `Claquet TV+ · T${currentSeasonObj.seasonNumber}E${currentEpisodeObj.episodeNumber}`
              : 'Assistido via Claquet TV+',
        });

        if (content.type === 'SERIES' && nextEpisodeTarget) {
          await syncPlaybackProgressToServer({
            ...completedEntry,
            seasonNumber: nextEpisodeTarget.seasonNumber,
            episodeNumber: nextEpisodeTarget.episodeNumber,
            positionSeconds: 0,
            durationSeconds: 0,
            completed: false,
          });
          setFeedback(
            `Episódio T${currentSeasonObj?.seasonNumber ?? 1}E${currentEpisodeObj?.episodeNumber ?? 1} concluído! Próximo: T${nextEpisodeTarget.seasonNumber}E${nextEpisodeTarget.episodeNumber}.`,
          );
          return;
        }

        setFeedback('Sessão registrada no Claquet com sucesso!');
        setPendingRating(content.userState?.rating ?? null);
        setRatingModalOpen(true);
      } catch (err) {
        sessionRecordedKeysRef.current.delete(key);
        setFeedback(
          err instanceof ApiError
            ? err.message
            : 'Reprodução concluída (não foi possível sincronizar a sessão agora).',
        );
      }
    },
    [
      content,
      currentSeasonObj,
      currentEpisodeObj,
      nextEpisodeTarget,
      isAuthenticated,
      user?.id,
    ],
  );

  const playerCast = useMemo(() => {
    if (!content?.credits?.length) return undefined;
    const actors = content.credits
      .filter((c) => c.role === 'ACTOR')
      .sort((a, b) => (a.castOrder ?? 999) - (b.castOrder ?? 999));
    const list = actors.length > 0 ? actors : content.credits;
    return list.slice(0, 16).map((c) => ({
      id: c.personId,
      name: c.name,
      character: c.character,
      profilePath: c.profilePath,
    }));
  }, [content?.credits]);

  const handleQuickRate = useCallback(
    (rating: number) => {
      if (!content) return;
      if (!isAuthenticated) {
        setFeedback('Entre na sua conta para salvar sua avaliação.');
        return;
      }
      void updateLibraryItem(content.id, {
        isWatched: true,
        liked: classifyRatingBucket(rating),
        rating,
      })
        .then(() => {
          setFeedback(
            `Avaliação ${rating}/${MAX_RATING_BUCKETS} salva para "${content.title}".`,
          );
        })
        .catch((err) => {
          setError(err instanceof ApiError ? err.message : 'Erro ao salvar sua avaliação.');
        });
    },
    [content, isAuthenticated],
  );

  async function handleSaveUserRating() {
    if (!content || pendingRating === null) {
      setRatingModalOpen(false);
      return;
    }
    setSavingRating(true);
    try {
      await updateLibraryItem(content.id, {
        isWatched: true,
        liked: classifyRatingBucket(pendingRating),
        rating: pendingRating,
      });
      setFeedback(
        `Avaliação ${pendingRating}/${MAX_RATING_BUCKETS} salva para "${content.title}".`,
      );
      setRatingModalOpen(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar sua avaliação.');
    } finally {
      setSavingRating(false);
    }
  }

  if (loading && !data) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Carregando Claquet TV+">
        <Card className="p-8 text-center text-sm text-[var(--text-muted)]">
          Carregando Claquet TV+...
        </Card>
        <div className="h-[340px] animate-pulse rounded-[22px] border border-[var(--border)] bg-[var(--bg-elevated)]" />
        <div className="h-[360px] animate-pulse rounded-[18px] border border-[var(--border)] bg-[var(--bg-muted)]" />
      </div>
    );
  }

  if (error && !content) {
    return (
      <div className="space-y-4">
        <AlertBanner variant="error" message={error} />
        <Link href="/stream" className="text-sm text-[var(--primary)] hover:underline">
          ← Voltar ao catálogo Claquet TV+
        </Link>
      </div>
    );
  }

  if (!content || !data) return null;

  const backdropUrl = getTmdbBackdropUrl(content.backdropPath ?? content.posterPath, 'w1280');

  return (
    <div className="space-y-8">
      {/* Top Cinema Breadcrumb Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-xs text-[var(--text-muted)]">
          <Link
            href="/stream"
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-1.5 font-medium text-[var(--text)] transition-colors hover:border-[var(--primary)]/60"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Claquet TV+
          </Link>
          <span>/</span>
          <span className="truncate font-semibold text-[var(--text)]">{content.title}</span>
        </div>

        <Link
          href={`/conteudo/${content.id}`}
          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg-elevated)] px-3.5 py-1.5 text-xs font-semibold text-[var(--primary)] transition-colors hover:border-[var(--primary)]/60"
        >
          Ver ficha completa no Claquet →
        </Link>
      </div>

      {error ? <AlertBanner variant="error" message={error} /> : null}
      {feedback ? <AlertBanner variant="success" message={feedback} /> : null}

      {/* Paramount+ / HBO Max Showcase Hero */}
      <section className="relative overflow-hidden rounded-[12px] border border-white/10 bg-[#02060d] text-white shadow-[0_32px_80px_-24px_rgba(0,0,0,0.95)]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-1/3 w-2/3 bg-[radial-gradient(circle_at_60%_35%,rgba(0,115,230,0.22),transparent_65%)]"
        />
        {backdropUrl ? (
          <img
            src={backdropUrl}
            alt=""
            aria-hidden="true"
            fetchPriority="high"
            decoding="async"
            className="absolute inset-0 h-full w-full scale-[1.02] object-cover opacity-45"
          />
        ) : null}
        <div className="absolute inset-0 bg-gradient-to-r from-[#02060d] via-[#02060d]/90 to-[#02060d]/55" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#02060d] via-transparent to-[#02060d]/35" />

        <div className="relative z-10 flex flex-col gap-6 p-6 sm:flex-row sm:items-end sm:p-9">
          <img
            src={getTmdbPosterUrl(content.posterPath, 'w342')}
            alt={`Pôster de ${content.title}`}
            decoding="async"
            className="h-60 w-40 shrink-0 rounded-[8px] border border-white/15 object-cover shadow-[0_18px_40px_rgba(0,0,0,0.85)] ring-1 ring-white/15"
          />

          <div className="min-w-0 flex-1 space-y-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="primary">
                {content.type === 'MOVIE' ? (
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
              <BrAgeBadge age={content.effectiveBrAge} />
              {content.tmdbRating ? (
                <span className="inline-flex items-center gap-1 rounded-[4px] border border-white/15 bg-black/55 px-2 py-0.5 text-xs font-bold backdrop-blur-md">
                  <Star className="h-3.5 w-3.5 fill-[var(--star)] text-[var(--star)]" aria-hidden="true" />
                  {content.tmdbRating.toFixed(1)}
                </span>
              ) : null}
            </div>

            <h1 className="font-display text-3xl font-extrabold uppercase leading-[1.04] tracking-tight text-white sm:text-5xl">
              {content.title}
            </h1>

            {(data.sources.hasPtBrSubtitles || data.sources.hasPtBrAudio) ? (
              <div className="flex flex-wrap items-center gap-3">
                {data.sources.hasPtBrSubtitles ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-[0.12em] text-emerald-400">
                    <Captions className="h-3.5 w-3.5" aria-hidden="true" />
                    Legenda PT-BR
                  </span>
                ) : null}
                {data.sources.hasPtBrAudio ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-[0.12em] text-sky-400">
                    <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Dublado PT-BR
                  </span>
                ) : null}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-300">
              {content.releaseYear ? <span>{content.releaseYear}</span> : null}
              {content.runtimeMinutes ? <span>· {content.runtimeMinutes} min</span> : null}
              {content.genres?.length > 0 ? (
                <span>· {content.genres.map((g) => g.name).join(' · ')}</span>
              ) : null}
            </div>

            {content.overview ? (
              <p className="max-w-3xl text-sm leading-relaxed text-slate-200/95">
                {content.overview}
              </p>
            ) : null}

            {/* Botão Assistir Paramount+ ao lado do botão de Trailer */}
            <div className="flex flex-wrap items-center gap-3 pt-1.5">
              <Button
                variant="primary"
                onClick={() => {
                  setShowPlayer(true);
                  window.requestAnimationFrame(() => {
                    playerSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  });
                }}
                className="touch-manipulation gap-2 rounded-[4px] border-0 bg-[#0064FF] px-7 text-xs font-extrabold uppercase tracking-[0.12em] text-white shadow-[0_12px_28px_-8px_rgba(0,100,255,0.7)] hover:bg-[#0052d4]"
              >
                <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                Assistir
                {content.type === 'SERIES' && currentSeasonObj && currentEpisodeObj
                  ? ` T${currentSeasonObj.seasonNumber}E${currentEpisodeObj.episodeNumber}`
                  : ''}
              </Button>

              {primaryTrailer ? (
                <Button
                  variant="secondary"
                  onClick={() => setTrailerOpen(true)}
                  className="touch-manipulation gap-2 rounded-[4px] border-white/25 bg-white/10 text-xs font-bold uppercase tracking-wider text-white backdrop-blur-md hover:bg-white/20"
                >
                  <Film className="h-4 w-4" aria-hidden="true" />
                  Assistir trailer
                </Button>
              ) : null}

              <Link
                href={`/conteudo/${content.id}`}
                className="inline-flex h-10 touch-manipulation items-center gap-2 rounded-[4px] border border-white/25 bg-white/10 px-4 text-xs font-bold uppercase tracking-wider text-white backdrop-blur-md transition-colors hover:bg-white/20"
              >
                <Info className="h-4 w-4" aria-hidden="true" />
                Ficha &amp; Avaliações
              </Link>

            </div>
          </div>
        </div>
      </section>

      {/* Status das fontes via Add-ons */}
      {addonStreamsLoading && !addonStreams ? (
        <div
          aria-busy="true"
          className="h-12 w-full animate-pulse rounded-[10px] border border-white/10 bg-[#071126]"
        />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-white/10 bg-[#071126] px-4 py-3">
          <span className="text-xs font-extrabold uppercase tracking-wider text-white">
            Fontes dos Add-ons ({addonStreams?.playableSources.length ?? 0})
          </span>
          <p className="text-xs text-slate-300">
            {addonStreamsLoading
              ? 'Consultando add-ons ativos...'
              : 'Fontes fornecidas pelos add-ons ativos no seu Claquet TV+.'}
          </p>
        </div>
      )}

      {/* Theater-Mode Player Section */}
      {showPlayer ? (
        <div
          ref={playerSectionRef}
          className="rounded-[20px] bg-gradient-to-b from-[#0b101b]/50 to-transparent p-1 sm:p-1.5"
        >
          <CineStreamPlayer
            key={`${content.id}-${currentSeasonObj?.seasonNumber ?? 0}-${currentEpisodeObj?.episodeNumber ?? 0}`}
            contentId={String(content.id)}
            cinePartyCode={cinePartyCode}
            posterUrl={content.posterPath ? getTmdbPosterUrl(content.posterPath, 'w342') : undefined}
            mediaType={content.type === 'SERIES' ? 'series' : 'movie'}
            seasonNumber={currentSeasonObj?.seasonNumber}
            episodeNumber={currentEpisodeObj?.episodeNumber}
            title={content.title}
            subtitle={
              content.type === 'SERIES' && currentSeasonObj && currentEpisodeObj
                ? `Temporada ${currentSeasonObj.seasonNumber} · Episódio ${currentEpisodeObj.episodeNumber}: ${currentEpisodeObj.name}`
                : content.releaseYear
                  ? String(content.releaseYear)
                  : undefined
            }
            sources={addonStreams?.playableSources ?? []}
            audioNotice={addonStreams?.audioNotice}
            initialPositionSeconds={initialPositionSeconds}
            expectedMedia={{
              tmdbId: content.tmdbId,
              type: content.type,
              seasonNumber: currentSeasonObj?.seasonNumber,
              episodeNumber: currentEpisodeObj?.episodeNumber,
            }}
            castMeta={{
              contentId: content.id,
              mediaType: content.type,
              posterPath: content.posterPath,
              backdropPath: content.backdropPath,
              seasonNumber: currentSeasonObj?.seasonNumber,
              episodeNumber: currentEpisodeObj?.episodeNumber,
              seasons: seasons.map((s) => ({
                seasonNumber: s.seasonNumber,
                episodes: s.episodes.map((ep) => ({
                  seasonNumber: s.seasonNumber,
                  episodeNumber: ep.episodeNumber,
                  name: ep.name,
                })),
              })),
            }}
            onProgress={handleProgress}
            onPlaybackComplete={(dur, meta) => void handlePlaybackComplete(dur, meta)}
            hasNextEpisode={Boolean(nextEpisodeTarget)}
            onPrewarmNextEpisode={nextEpisodeTarget ? handlePrewarmNextEpisode : undefined}
            onNextEpisode={
              nextEpisodeTarget
                ? () =>
                    navigateToEpisode(
                      nextEpisodeTarget.seasonNumber,
                      nextEpisodeTarget.episodeNumber,
                    )
                : undefined
            }
            cast={playerCast}
            onQuickRate={handleQuickRate}
          />
        </div>
      ) : null}

      {/* Episódios e Temporadas (Séries — estilo Netflix / Max) */}
      {content.type === 'SERIES' && seasons.length > 0 ? (
        <Card className="space-y-5 rounded-[18px] p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
            <div className="flex items-start gap-2.5">
              <span
                aria-hidden="true"
                className="mt-1 h-5 w-1 shrink-0 rounded-full bg-[var(--primary)]"
              />
              <div>
                <h2 className="text-lg font-bold text-[var(--text)]">Temporadas e episódios</h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Selecione a temporada e o episódio desejado para reprodução.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Selecionar temporada"
                value={currentSeasonObj?.seasonNumber ?? ''}
                onChange={(e) => {
                  const nextS = Number(e.target.value);
                  const firstEp =
                    seasons.find((s) => s.seasonNumber === nextS)?.episodes[0]?.episodeNumber ?? 1;
                  navigateToEpisode(nextS, firstEp);
                }}
                className="h-9 rounded-full border border-[var(--border)] bg-[var(--bg-muted)] px-4 text-xs font-semibold text-[var(--text)]"
              >
                {seasons.map((s) => (
                  <option key={s.seasonNumber} value={s.seasonNumber}>
                    {s.name ?? `Temporada ${s.seasonNumber}`} ({s.episodeCount} eps)
                  </option>
                ))}
              </select>

              {(currentSeasonObj?.episodes?.length ?? 0) > 0 ? (
                <select
                  aria-label="Selecionar episódio"
                  value={currentEpisodeObj?.episodeNumber ?? 1}
                  onChange={(e) => {
                    const nextEp = Number(e.target.value);
                    if (currentSeasonObj) {
                      navigateToEpisode(currentSeasonObj.seasonNumber, nextEp);
                    }
                  }}
                  className="h-9 max-w-[210px] rounded-full border border-[var(--border)] bg-[var(--bg-muted)] px-4 text-xs font-semibold text-[var(--text)]"
                >
                  {currentSeasonObj?.episodes.map((ep) => (
                    <option key={ep.episodeNumber} value={ep.episodeNumber}>
                      Ep. {ep.episodeNumber}
                      {ep.name && ep.name !== `Episódio ${ep.episodeNumber}` ? ` · ${ep.name}` : ''}
                    </option>
                  ))}
                </select>
              ) : null}

              {nextEpisodeTarget ? (
                <Button
                  variant="secondary"
                  className="touch-manipulation rounded-full px-3.5 py-1.5 text-xs"
                  onClick={() =>
                    navigateToEpisode(
                      nextEpisodeTarget.seasonNumber,
                      nextEpisodeTarget.episodeNumber,
                    )
                  }
                >
                  <SkipForward className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                  Próximo ep.
                </Button>
              ) : null}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {(currentSeasonObj?.episodes ?? []).map((ep) => {
              const active = ep.episodeNumber === currentEpisodeObj?.episodeNumber;
              return (
                <button
                  key={ep.episodeNumber}
                  type="button"
                  aria-current={active ? 'true' : undefined}
                  onClick={() => {
                    if (currentSeasonObj) {
                      navigateToEpisode(currentSeasonObj.seasonNumber, ep.episodeNumber);
                    }
                  }}
                  className={`group flex touch-manipulation flex-col overflow-hidden rounded-[8px] border text-left transition-all duration-200 ${
                    active
                      ? 'border-white bg-[#0064FF]/15 ring-1 ring-white shadow-[0_12px_28px_-14px_rgba(0,100,255,0.6)]'
                      : 'border-[var(--border)] bg-[var(--bg-muted)]/50 hover:-translate-y-0.5 hover:border-white/75'
                  }`}
                >
                  <div className="relative aspect-video w-full overflow-hidden bg-[var(--bg-elevated)]">
                    {ep.stillPath ? (
                      <img
                        src={getTmdbStillUrl(ep.stillPath, 'w300') ?? undefined}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-sm font-bold text-[var(--text-muted)]">
                        Episódio {ep.episodeNumber}
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
                    <span className="absolute bottom-2 left-2.5 rounded-[4px] bg-black/75 px-2 py-0.5 text-[10px] font-bold text-white backdrop-blur-sm">
                      E{ep.episodeNumber}
                      {ep.runtimeMinutes ? ` · ${ep.runtimeMinutes} min` : ''}
                    </span>
                    {active ? (
                      <span className="absolute top-0 left-0 rounded-br-[4px] bg-[#0064FF] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white shadow">
                        Reproduzindo
                      </span>
                    ) : (
                      <span className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity group-hover:opacity-100">
                        <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#0064FF] text-white shadow-lg">
                          <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                        </span>
                      </span>
                    )}
                  </div>

                  <div className="flex flex-1 flex-col gap-1 p-3.5">
                    <p className="line-clamp-1 text-[13px] font-bold text-[var(--text)]">
                      {ep.episodeNumber}. {ep.name}
                    </p>
                    {ep.overview ? (
                      <p className="line-clamp-2 text-[11px] leading-relaxed text-[var(--text-muted)]">
                        {ep.overview}
                      </p>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>
        </Card>
      ) : null}

      {/* Onde assistir oficialmente (Watchmode / TMDB - separado de reprodução direta) */}
      <Card className="space-y-4 rounded-[18px] p-5 sm:p-6">
        <div className="flex items-start gap-2.5">
          <span
            aria-hidden="true"
            className="mt-1 h-5 w-1 shrink-0 rounded-full bg-[var(--primary)]"
          />
          <div>
            <h2 className="text-base font-bold text-[var(--text)]">
              Onde assistir (Brasil)
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Links oficiais para assistir nas plataformas disponíveis no Brasil (abrem em nova aba).
            </p>
          </div>
        </div>

        {data.sources.officialLinks.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">
            Nenhum link disponível no momento para este título no Brasil.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2.5">
            {data.sources.officialLinks.map((link, idx) => (
              <a
                key={`${link.providerId}-${idx}`}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--bg-muted)]/80 px-4 py-2 text-xs font-semibold text-[var(--text)] transition-all hover:-translate-y-0.5 hover:border-[var(--primary)] hover:bg-[var(--primary-tint)]"
              >
                <span>{link.label ?? link.providerName}</span>
                <ExternalLink className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
              </a>
            ))}
          </div>
        )}
      </Card>

      {/* Trailer Modal */}
      <Modal
        open={trailerOpen}
        onClose={() => setTrailerOpen(false)}
        title={`Trailer · ${content.title}`}
        maxWidthClass="max-w-3xl"
      >
        {primaryTrailer ? (
          <div className="aspect-video w-full overflow-hidden rounded-[12px] bg-black">
            <iframe
              src={`https://www.youtube.com/embed/${primaryTrailer.key}?autoplay=1`}
              title={primaryTrailer.name ?? `Trailer de ${content.title}`}
              className="h-full w-full border-0"
              allowFullScreen
              allow="autoplay; encrypted-media"
            />
          </div>
        ) : null}
      </Modal>

      {/* Post-completion optional Rating Modal (never auto-assigns rating) */}
      <Modal
        open={ratingModalOpen}
        onClose={() => setRatingModalOpen(false)}
        title="Deseja avaliar o que você acabou de assistir?"
      >
        <div className="space-y-4">
          <p className="text-xs text-[var(--text-muted)]">
            Sua sessão foi registrada em <strong className="text-[var(--text)]">{content.title}</strong>.
            Se quiser, escolha uma nota de 1 a {MAX_RATING_BUCKETS} baldes (opcional).
          </p>

          <PopcornRating
            value={pendingRating}
            onChange={(val) => setPendingRating(val)}
            size="md"
          />

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setRatingModalOpen(false)}>
              Agora não
            </Button>
            <Button
              variant="primary"
              disabled={savingRating || pendingRating === null}
              onClick={() => void handleSaveUserRating()}
            >
              <CheckCircle2 className="mr-1.5 h-4 w-4" aria-hidden="true" />
              {savingRating ? 'Salvando...' : 'Salvar avaliação'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
