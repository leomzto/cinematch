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
import { classifyRatingBucket, MAX_RATING_BUCKETS } from '@cinematch/shared';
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
  getCinestreamTitleDetail,
  getSavedPlaybackProgress,
  savePlaybackProgress,
  type CinestreamTitleDetailResponse,
} from '@/lib/cinestream-api';

export default function CineStreamTitlePage() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { isAuthenticated } = useAuth();

  const contentId = Number(params.id);
  const initialSeasonParam = searchParams.get('season');
  const initialEpisodeParam = searchParams.get('episode');

  const [selectedSeason, setSelectedSeason] = useState<number | undefined>(() =>
    initialSeasonParam ? Number(initialSeasonParam) : undefined,
  );
  const [selectedEpisode, setSelectedEpisode] = useState<number | undefined>(() =>
    initialEpisodeParam ? Number(initialEpisodeParam) : undefined,
  );
  const [preferredProviderId, setPreferredProviderId] = useState<string | undefined>(undefined);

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
  const lastSavedTickRef = useRef(0);

  const loadDetail = useCallback(async () => {
    if (!Number.isFinite(contentId) || contentId <= 0) {
      setError('Identificador de título inválido.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await getCinestreamTitleDetail(contentId, {
        season: selectedSeason,
        episode: selectedEpisode,
        providerId: preferredProviderId,
      });
      setData(res);

      if (res.content.type === 'SERIES' && res.seasons.length > 0) {
        const currentSeason =
          res.seasons.find((s) => s.seasonNumber === selectedSeason) ?? res.seasons[0];
        if (selectedSeason === undefined && currentSeason) {
          setSelectedSeason(currentSeason.seasonNumber);
        }
        if (selectedEpisode === undefined && currentSeason?.episodes[0]) {
          setSelectedEpisode(currentSeason.episodes[0].episodeNumber);
        }
      }
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível carregar este título no CineStream.',
      );
    } finally {
      setLoading(false);
    }
  }, [contentId, selectedSeason, selectedEpisode, preferredProviderId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const content = data?.content ?? null;
  const seasons = data?.seasons ?? [];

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
    );
    return saved && !saved.completed ? saved.positionSeconds : 0;
  }, [content, currentSeasonObj?.seasonNumber, currentEpisodeObj?.episodeNumber]);

  const handleProgress = useCallback(
    (positionSeconds: number, durationSeconds: number) => {
      if (!content) return;
      const now = Date.now();
      if (now - lastSavedTickRef.current < 3000) return;
      lastSavedTickRef.current = now;
      savePlaybackProgress({
        contentId: content.id,
        type: content.type,
        title: content.title,
        posterPath: content.posterPath,
        backdropPath: content.backdropPath ?? null,
        seasonNumber: content.type === 'SERIES' ? currentSeasonObj?.seasonNumber : undefined,
        episodeNumber: content.type === 'SERIES' ? currentEpisodeObj?.episodeNumber : undefined,
        positionSeconds,
        durationSeconds,
        completed: durationSeconds > 0 && positionSeconds / durationSeconds >= 0.9,
        updatedAt: new Date().toISOString(),
      });
    },
    [content, currentSeasonObj?.seasonNumber, currentEpisodeObj?.episodeNumber],
  );

  const handlePlaybackComplete = useCallback(
    async (durationSeconds: number) => {
      if (!content) return;
      const key = `${content.id}:${currentSeasonObj?.seasonNumber ?? 0}:${currentEpisodeObj?.episodeNumber ?? 0}`;
      savePlaybackProgress({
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
        updatedAt: new Date().toISOString(),
      });

      if (sessionRecordedKeysRef.current.has(key)) return;
      sessionRecordedKeysRef.current.add(key);

      if (!isAuthenticated) {
        setFeedback('Reprodução concluída! Entre na sua conta para salvar histórico e avaliações.');
        return;
      }

      try {
        if (content.type === 'SERIES' && currentEpisodeObj?.id) {
          await updateEpisodeProgress(content.id, currentEpisodeObj.id, {
            watched: true,
          });
        }
        // Registra WatchSession concluída sem atribuir nota automática
        await createSession(content.id, {
          status: 'FINISHED',
          watchedAt: new Date().toISOString(),
          note:
            content.type === 'SERIES' && currentSeasonObj && currentEpisodeObj
              ? `CineStream · T${currentSeasonObj.seasonNumber}E${currentEpisodeObj.episodeNumber}`
              : 'Assistido via CineStream',
        });
        setFeedback('Sessão registrada no CineMatch com sucesso!');
        setPendingRating(content.userState?.rating ?? null);
        setRatingModalOpen(true);
      } catch (err) {
        setFeedback(
          err instanceof ApiError
            ? err.message
            : 'Reprodução concluída (não foi possível sincronizar a sessão agora).',
        );
      }
    },
    [content, currentSeasonObj, currentEpisodeObj, isAuthenticated],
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
      <Card className="p-10 text-center text-sm text-[var(--text-muted)]">
        Carregando CineStream...
      </Card>
    );
  }

  if (error && !content) {
    return (
      <div className="space-y-4">
        <AlertBanner variant="error" message={error} />
        <Link href="/stream" className="text-sm text-[var(--primary)] hover:underline">
          ← Voltar ao catálogo CineStream
        </Link>
      </div>
    );
  }

  if (!content || !data) return null;

  const backdropUrl = getTmdbBackdropUrl(content.backdropPath ?? content.posterPath, 'w1280');
  const uniqueDirectProviders = [
    ...new Map(
      data.sources.directSources.map((s) => [s.providerId, s.providerName]),
    ).entries(),
  ];

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3 text-xs text-[var(--text-muted)]">
          <Link href="/stream" className="inline-flex items-center gap-1 hover:text-[var(--text)]">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            CineStream
          </Link>
          <span>/</span>
          <span className="truncate font-medium text-[var(--text)]">{content.title}</span>
        </div>

        <Link
          href={`/conteudo/${content.id}`}
          className="text-xs font-semibold text-[var(--primary)] hover:underline"
        >
          Ver ficha completa no CineMatch →
        </Link>
      </div>

      {error ? <AlertBanner variant="error" message={error} /> : null}
      {feedback ? <AlertBanner variant="success" message={feedback} /> : null}

      {/* Hero Info + Assistir + Trailer */}
      <section className="relative overflow-hidden rounded-[16px] border border-[var(--border)] bg-[#0b101b] text-white">
        {backdropUrl ? (
          <img
            src={backdropUrl}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 h-full w-full object-cover opacity-30"
          />
        ) : null}
        <div className="absolute inset-0 bg-gradient-to-r from-[#080c14] via-[#080c14]/90 to-[#080c14]/65" />

        <div className="relative z-10 flex flex-col gap-6 p-6 sm:flex-row sm:items-end sm:p-8">
          <img
            src={getTmdbPosterUrl(content.posterPath, 'w342')}
            alt={`Pôster de ${content.title}`}
            className="h-56 w-36 shrink-0 rounded-[10px] border border-white/15 object-cover shadow-2xl"
          />

          <div className="min-w-0 flex-1 space-y-3">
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
              {data.sources.hasPtBrSubtitles ? (
                <Badge variant="success">
                  <Captions className="mr-1 inline h-3 w-3" aria-hidden="true" />
                  Legenda PT-BR
                </Badge>
              ) : null}
              {data.sources.hasPtBrAudio ? (
                <Badge variant="primary">
                  <Volume2 className="mr-1 inline h-3 w-3" aria-hidden="true" />
                  Dublado PT-BR
                </Badge>
              ) : null}
              {content.tmdbRating ? (
                <span className="inline-flex items-center gap-1 rounded-[6px] bg-black/50 px-2 py-0.5 text-xs font-bold">
                  <Star className="h-3.5 w-3.5 fill-[var(--star)] text-[var(--star)]" aria-hidden="true" />
                  {content.tmdbRating.toFixed(1)}
                </span>
              ) : null}
            </div>

            <h1 className="font-display text-3xl font-semibold text-white sm:text-4xl">
              {content.title}
            </h1>

            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
              {content.releaseYear ? <span>{content.releaseYear}</span> : null}
              {content.runtimeMinutes ? <span>· {content.runtimeMinutes} min</span> : null}
              {content.genres?.length > 0 ? (
                <span>· {content.genres.map((g) => g.name).join(', ')}</span>
              ) : null}
            </div>

            {content.overview ? (
              <p className="max-w-3xl text-sm leading-relaxed text-slate-200">{content.overview}</p>
            ) : null}

            {/* Botão Assistir ao lado do botão de Trailer */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button
                variant="primary"
                onClick={() => setShowPlayer(true)}
                className="gap-2"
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
                  className="gap-2"
                >
                  <Film className="h-4 w-4" aria-hidden="true" />
                  Assistir trailer
                </Button>
              ) : null}

              {uniqueDirectProviders.length > 1 ? (
                <select
                  aria-label="Escolher provedor preferencial"
                  value={preferredProviderId ?? ''}
                  onChange={(e) => setPreferredProviderId(e.target.value || undefined)}
                  className="h-10 rounded-[8px] border border-white/20 bg-[#121928] px-3 text-xs text-white"
                >
                  <option value="">Melhor fonte automática</option>
                  {uniqueDirectProviders.map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      {/* Player Section */}
      {showPlayer ? (
        <CineStreamPlayer
          title={content.title}
          subtitle={
            content.type === 'SERIES' && currentSeasonObj && currentEpisodeObj
              ? `Temporada ${currentSeasonObj.seasonNumber} · Episódio ${currentEpisodeObj.episodeNumber}: ${currentEpisodeObj.name}`
              : content.releaseYear
                ? String(content.releaseYear)
                : undefined
          }
          sources={data.sources.directSources}
          audioNotice={data.sources.audioNotice}
          initialPositionSeconds={initialPositionSeconds}
          onProgress={handleProgress}
          onPlaybackComplete={(dur) => void handlePlaybackComplete(dur)}
          hasNextEpisode={Boolean(nextEpisodeTarget)}
          onNextEpisode={
            nextEpisodeTarget
              ? () => {
                  setSelectedSeason(nextEpisodeTarget.seasonNumber);
                  setSelectedEpisode(nextEpisodeTarget.episodeNumber);
                  router.replace(
                    `/stream/${content.id}?season=${nextEpisodeTarget.seasonNumber}&episode=${nextEpisodeTarget.episodeNumber}`,
                  );
                }
              : undefined
          }
        />
      ) : null}

      {/* Episódios e Temporadas (Séries) */}
      {content.type === 'SERIES' && seasons.length > 0 ? (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-[var(--text)]">Temporadas e episódios</h2>
              <p className="text-xs text-[var(--text-muted)]">
                Selecione a temporada e o episódio desejado para reprodução.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <select
                aria-label="Selecionar temporada"
                value={currentSeasonObj?.seasonNumber ?? ''}
                onChange={(e) => {
                  const nextS = Number(e.target.value);
                  setSelectedSeason(nextS);
                  const firstEp =
                    seasons.find((s) => s.seasonNumber === nextS)?.episodes[0]?.episodeNumber ?? 1;
                  setSelectedEpisode(firstEp);
                }}
                className="h-9 rounded-[7px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 text-xs font-semibold text-[var(--text)]"
              >
                {seasons.map((s) => (
                  <option key={s.seasonNumber} value={s.seasonNumber}>
                    {s.name ?? `Temporada ${s.seasonNumber}`} ({s.episodeCount} eps)
                  </option>
                ))}
              </select>

              {nextEpisodeTarget ? (
                <Button
                  variant="secondary"
                  className="px-3 py-1.5 text-xs"
                  onClick={() => {
                    setSelectedSeason(nextEpisodeTarget.seasonNumber);
                    setSelectedEpisode(nextEpisodeTarget.episodeNumber);
                  }}
                >
                  <SkipForward className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                  Próximo ep.
                </Button>
              ) : null}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(currentSeasonObj?.episodes ?? []).map((ep) => {
              const active = ep.episodeNumber === currentEpisodeObj?.episodeNumber;
              return (
                <button
                  key={ep.episodeNumber}
                  type="button"
                  onClick={() => {
                    setSelectedSeason(currentSeasonObj?.seasonNumber);
                    setSelectedEpisode(ep.episodeNumber);
                    setShowPlayer(true);
                  }}
                  className={`flex gap-3 rounded-[10px] border p-3 text-left transition-colors ${
                    active
                      ? 'border-[var(--primary)] bg-[var(--primary)]/10'
                      : 'border-[var(--border)] bg-[var(--bg-muted)]/60 hover:border-[var(--primary)]/50'
                  }`}
                >
                  {ep.stillPath ? (
                    <img
                      src={getTmdbStillUrl(ep.stillPath, 'w300') ?? undefined}
                      alt=""
                      className="h-16 w-28 shrink-0 rounded-[6px] object-cover"
                    />
                  ) : (
                    <div className="flex h-16 w-28 shrink-0 items-center justify-center rounded-[6px] bg-[var(--bg-elevated)] text-xs font-bold text-[var(--text-muted)]">
                      E{ep.episodeNumber}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold text-[var(--text)]">
                      {ep.episodeNumber}. {ep.name}
                    </p>
                    {ep.runtimeMinutes ? (
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {ep.runtimeMinutes} min
                      </p>
                    ) : null}
                    {ep.overview ? (
                      <p className="mt-1 line-clamp-2 text-[11px] text-[var(--text-muted)]">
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
      <Card className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[var(--text)]">
              Onde assistir oficialmente (Brasil)
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Links oficiais verificados via Watchmode / TMDB (abrem em nova aba na plataforma
              oficial).
            </p>
          </div>
        </div>

        {data.sources.officialLinks.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">
            Nenhum link oficial mapeado no momento para este título no Brasil.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2.5">
            {data.sources.officialLinks.map((link, idx) => (
              <a
                key={`${link.providerId}-${idx}`}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] px-3.5 py-2 text-xs font-semibold text-[var(--text)] hover:border-[var(--primary)]"
              >
                <span>{link.label ?? link.providerName}</span>
                <ExternalLink className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
              </a>
            ))}
          </div>
        )}

        {data.providerErrors.length > 0 ? (
          <div className="rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] p-3 text-[11px] text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1 font-semibold text-[var(--text)]">
              <Info className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
              Avisos de provedores:
            </span>{' '}
            {data.providerErrors.map((pe) => `${pe.providerName}: ${pe.message}`).join(' · ')}
          </div>
        ) : null}
      </Card>

      {/* Trailer Modal */}
      <Modal
        open={trailerOpen}
        onClose={() => setTrailerOpen(false)}
        title={`Trailer · ${content.title}`}
        maxWidthClass="max-w-3xl"
      >
        {primaryTrailer ? (
          <div className="aspect-video w-full overflow-hidden rounded-[10px] bg-black">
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
