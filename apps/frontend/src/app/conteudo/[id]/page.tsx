'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BellRing,
  Bookmark,
  Calendar,
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  FolderHeart,
  Heart,
  Play,
  Plus,
  Share2,
  Star,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  User,
} from 'lucide-react';
import { classifyRatingBucket, MAX_RATING_BUCKETS } from '@cinematch/shared';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { BrAgeBadge } from '@/components/ui/BrAgeBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { PopcornRating } from '@/components/ui/PopcornRating';
import { MarkWatchedModal } from '@/components/content/MarkWatchedModal';
import { PersonProfileModal } from '@/components/content/PersonProfileModal';
import { RemoveWatchedModal } from '@/components/content/RemoveWatchedModal';
import { SeriesTrackerSection } from '@/components/series/SeriesTrackerSection';
import { useAuth } from '@/context/AuthContext';
import {
  ApiError,
  activateReleaseAlert,
  addCollectionItem,
  createCollection,
  createSession,
  deactivateReleaseAlert,
  deleteSession,
  getCollections,
  getContentDetail,
  getProviderLogoUrl,
  getRelatedContents,
  getTmdbBackdropUrl,
  getTmdbLogoUrl,
  getTmdbPosterUrl,
  getTmdbProfileUrl,
  removeWatchedFromLibrary,
  updateLibraryItem,
  updateSession,
} from '@/lib/api';
import type {
  CollectionSummaryDto,
  ContentCardDto,
  ContentDetailDto,
  ContentProviderAvailabilityDto,
  ProviderKind,
  SessionStatus,
  WatchSessionDto,
} from '@/lib/types';

const PROVIDER_KIND_LABELS: Record<ProviderKind, string> = {
  SUBSCRIPTION: 'Assinatura',
  FREE: 'Grátis',
  ADS: 'Com anúncios',
  RENT: 'Aluguel',
  BUY: 'Compra',
};

const PROVIDER_KIND_ORDER: ProviderKind[] = ['SUBSCRIPTION', 'FREE', 'ADS', 'RENT', 'BUY'];

function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return new Date().toISOString().slice(0, 10);
  return iso.slice(0, 10);
}

function toTimeInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(11, 16);
}

function combineDateAndTime(dateStr: string, timeStr: string): string | null {
  if (!dateStr || !timeStr) return null;
  return new Date(`${dateStr}T${timeStr}:00.000Z`).toISOString();
}

export default function ConteudoDetailPage() {
  const params = useParams<{ id: string }>();
  const contentId = Number(params?.id);
  const { isAuthenticated, isLoading: authLoading } = useAuth();

  const [detail, setDetail] = useState<ContentDetailDto | null>(null);
  const [related, setRelated] = useState<ContentCardDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [synopsisExpanded, setSynopsisExpanded] = useState(false);
  const [showTrailerEmbed, setShowTrailerEmbed] = useState(false);

  // User state controls
  const [savingUserState, setSavingUserState] = useState(false);
  const [togglingReleaseAlert, setTogglingReleaseAlert] = useState(false);
  const [generalNote, setGeneralNote] = useState('');
  // Person modal
  const [selectedPerson, setSelectedPerson] = useState<{ id: number; name: string } | null>(null);
  // Remove watched / mark watched modals
  const [markWatchedModalOpen, setMarkWatchedModalOpen] = useState(false);
  const [removeModalOpen, setRemoveModalOpen] = useState(false);
  const [removingWatched, setRemovingWatched] = useState(false);

  // Add to collection modal
  const [collectionModalOpen, setCollectionModalOpen] = useState(false);
  const [userCollections, setUserCollections] = useState<CollectionSummaryDto[]>([]);
  const [loadingCollections, setLoadingCollections] = useState(false);
  const [addingCollectionId, setAddingCollectionId] = useState<string | null>(null);
  const [newCollectionName, setNewCollectionName] = useState('');

  // New WatchSession form
  const [sessionFormOpen, setSessionFormOpen] = useState(false);
  const [newSessionStatus, setNewSessionStatus] = useState<SessionStatus>('FINISHED');
  const [newSessionDate, setNewSessionDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [newSessionStartTime, setNewSessionStartTime] = useState('');
  const [newSessionEndTime, setNewSessionEndTime] = useState('');
  const [newSessionRating, setNewSessionRating] = useState<number | null>(null);
  const [newSessionNote, setNewSessionNote] = useState('');
  const [savingSession, setSavingSession] = useState(false);

  // Edit WatchSession state
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editStatus, setEditStatus] = useState<SessionStatus>('FINISHED');
  const [editDate, setEditDate] = useState('');
  const [editStartTime, setEditStartTime] = useState('');
  const [editEndTime, setEditEndTime] = useState('');
  const [editRating, setEditRating] = useState<number | null>(null);
  const [editNote, setEditNote] = useState('');

  const loadContent = useCallback(async (silent = false) => {
    if (!Number.isInteger(contentId) || contentId <= 0) {
      setError('Identificador de conteúdo inválido.');
      setLoading(false);
      return;
    }

    if (!silent) {
      setLoading(true);
    }
    setError(null);
    try {
      const [item, rel] = await Promise.all([
        getContentDetail(contentId),
        getRelatedContents(contentId).catch(() => []),
      ]);
      setDetail(item);
      setRelated(rel);
      setGeneralNote(item.userState?.note ?? item.userNote ?? '');
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível carregar os detalhes do título.',
      );
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, [contentId]);

  useEffect(() => {
    if (!authLoading) {
      void loadContent();
    }
  }, [authLoading, loadContent]);

  const isUnreleased = useMemo(() => {
    if (!detail) return false;
    if (
      detail.status &&
      ['RUMORED', 'PLANNED', 'IN_PRODUCTION', 'POST_PRODUCTION'].includes(detail.status)
    ) {
      return true;
    }
    if (detail.releaseDate) {
      const todayIso = new Date().toISOString().slice(0, 10);
      return detail.releaseDate > todayIso;
    }
    return false;
  }, [detail]);

  const trailer = useMemo(() => {
    const videos = detail?.videos ?? [];
    const yt = videos.filter((v) => v.site.toLowerCase() === 'youtube');
    return yt.find((v) => v.kind?.toLowerCase() === 'trailer') ?? yt[0] ?? null;
  }, [detail]);

  const groupedAvailability = useMemo(() => {
    const list = (detail?.availability ?? []).filter((a) => a.country.toUpperCase() === 'BR');
    const source = list.length > 0 ? list : (detail?.availability ?? []);
    const map = new Map<ProviderKind, ContentProviderAvailabilityDto[]>();
    for (const kind of PROVIDER_KIND_ORDER) {
      const entries = source.filter((item) => item.kind === kind);
      if (entries.length > 0) {
        map.set(kind, entries);
      }
    }
    return map;
  }, [detail]);

  const latestCheckedAt = useMemo(() => {
    const dates = (detail?.availability ?? [])
      .map((a) => a.checkedAt)
      .filter(Boolean)
      .sort()
      .reverse();
    return dates[0] ?? null;
  }, [detail]);

  const topCrew = useMemo(() => {
    return (detail?.credits ?? []).filter((c) => c.role === 'DIRECTOR' || c.role === 'CREATOR').slice(0, 6);
  }, [detail]);

  const topCast = useMemo(() => {
    return (detail?.credits ?? [])
      .filter((c) => c.role === 'ACTOR')
      .sort((a, b) => (a.castOrder ?? 999) - (b.castOrder ?? 999))
      .slice(0, 12);
  }, [detail]);

  async function handleUpdateLibrary(payload: {
    isWatched?: boolean;
    inWishlist?: boolean;
    isFavorite?: boolean;
    liked?: boolean | null;
    rating?: number | null;
    note?: string | null;
  }, message?: string) {
    if (!detail) return;
    setSavingUserState(true);
    setError(null);
    try {
      await updateLibraryItem(detail.id, payload);
      await loadContent();
      if (message) setFeedback(message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível salvar alteração.');
    } finally {
      setSavingUserState(false);
    }
  }

  async function handleToggleReleaseAlert() {
    if (!detail) return;
    setTogglingReleaseAlert(true);
    setError(null);
    const currentlyActive = Boolean(detail.releaseAlertActive);
    try {
      const res = currentlyActive
        ? await deactivateReleaseAlert(detail.id)
        : await activateReleaseAlert(detail.id);
      setDetail((prev) => (prev ? { ...prev, releaseAlertActive: res.active } : prev));
      setFeedback(
        res.active
          ? 'Alerta de lançamento ativado para este título (N6).'
          : 'Alerta de lançamento desativado.',
      );
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível atualizar o alerta de lançamento.',
      );
    } finally {
      setTogglingReleaseAlert(false);
    }
  }

  async function handleOpenCollectionModal() {
    setCollectionModalOpen(true);
    setLoadingCollections(true);
    try {
      const list = await getCollections({ includeDeleted: false });
      setUserCollections(list.filter((c) => !c.deletedAt));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar coleções.');
    } finally {
      setLoadingCollections(false);
    }
  }

  async function handleAddToCollection(col: CollectionSummaryDto) {
    if (!detail) return;
    setAddingCollectionId(col.id);
    setError(null);
    try {
      await addCollectionItem(col.id, detail.id);
      setFeedback(`"${detail.title}" adicionado à coleção "${col.name}".`);
      setCollectionModalOpen(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível adicionar à coleção.');
    } finally {
      setAddingCollectionId(null);
    }
  }

  async function handleCreateCollectionWithTitle(event: React.FormEvent) {
    event.preventDefault();
    if (!detail) return;
    const trimmed = newCollectionName.trim();
    if (!trimmed) return;
    setAddingCollectionId('NEW');
    setError(null);
    try {
      const created = await createCollection({
        name: trimmed,
        kind: 'MANUAL',
        initialContentIds: [detail.id],
      });
      setNewCollectionName('');
      setFeedback(`Coleção "${created.name}" criada com "${detail.title}".`);
      setCollectionModalOpen(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível criar a coleção.');
    } finally {
      setAddingCollectionId(null);
    }
  }

  async function handleToggleWatched() {
    if (!detail) return;
    const isWatched = Boolean(detail.userState?.isWatched);
    if (isWatched && detail.type === 'MOVIE') {
      setRemoveModalOpen(true);
      return;
    }
    if (isWatched) {
      setSavingUserState(true);
      try {
        await removeWatchedFromLibrary(detail.id);
        await loadContent();
        setFeedback('Título removido de Assistidos.');
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Erro ao remover de Assistidos.');
      } finally {
        setSavingUserState(false);
      }
    } else {
      setMarkWatchedModalOpen(true);
    }
  }

  async function handleConfirmMarkWatched(liked: boolean) {
    await handleUpdateLibrary(
      { isWatched: true, liked },
      liked ? 'Marcado como Assistido (Gostei).' : 'Marcado como Assistido (Não gostei).',
    );
    setMarkWatchedModalOpen(false);
  }

  async function handleReact(value: boolean) {
    if (!detail) return;
    if (detail.userState?.isWatched && detail.userState?.liked === value) {
      setFeedback(
        'Títulos assistidos mantêm a tag Gostei ou Não gostei. Alterne entre elas ou remova de Assistidos.',
      );
      return;
    }
    await handleUpdateLibrary(
      { isWatched: true, liked: value },
      value ? 'Marcado como Assistido (Gostei).' : 'Marcado como Assistido (Não gostei).',
    );
  }

  async function handleConfirmRemoveWatched(removeFromFavorites: boolean) {
    if (!detail) return;
    setRemovingWatched(true);
    setError(null);
    try {
      await removeWatchedFromLibrary(detail.id, { removeFromFavorites });
      setRemoveModalOpen(false);
      await loadContent();
      setFeedback('Filme removido de Assistidos. Sessões, notas e histórico preservados.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao remover de Assistidos.');
    } finally {
      setRemovingWatched(false);
    }
  }

  async function handleCreateSession(event: React.FormEvent) {
    event.preventDefault();
    if (!detail) return;
    const startedAt = combineDateAndTime(newSessionDate, newSessionStartTime);
    const endedAt =
      newSessionStatus === 'OPEN' ? null : combineDateAndTime(newSessionDate, newSessionEndTime);
    if (startedAt && endedAt && endedAt < startedAt) {
      setError('O horário de término não pode ser anterior ao horário de início.');
      return;
    }
    setSavingSession(true);
    setError(null);
    try {
      const hasTime = Boolean(newSessionStartTime || (newSessionStatus !== 'OPEN' && newSessionEndTime));
      await createSession(detail.id, {
        status: newSessionStatus,
        watchedAt: new Date(`${newSessionDate}T12:00:00.000Z`).toISOString(),
        hasTime,
        startedAt,
        endedAt,
        rating: newSessionRating,
        note: newSessionNote.trim() || null,
      });
      setSessionFormOpen(false);
      setNewSessionRating(null);
      setNewSessionNote('');
      setNewSessionStartTime('');
      setNewSessionEndTime('');
      await loadContent();
      setFeedback('Sessão de visualização registrada.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao criar sessão.');
    } finally {
      setSavingSession(false);
    }
  }

  function startEditingSession(session: WatchSessionDto) {
    setEditingSessionId(session.id);
    setEditStatus(session.status);
    setEditDate(toDateInputValue(session.watchedAt));
    setEditStartTime(toTimeInputValue(session.startedAt));
    setEditEndTime(toTimeInputValue(session.endedAt));
    setEditRating(session.rating);
    setEditNote(session.note ?? '');
  }

  async function handleSaveSessionEdit(sessionId: string) {
    if (!editDate || Number.isNaN(new Date(`${editDate}T12:00:00.000Z`).getTime())) {
      setError('Informe uma data válida para a sessão.');
      return;
    }
    const startedAt = combineDateAndTime(editDate, editStartTime);
    const endedAt = editStatus === 'OPEN' ? null : combineDateAndTime(editDate, editEndTime);
    if (startedAt && endedAt && endedAt < startedAt) {
      setError('O horário de término não pode ser anterior ao horário de início.');
      return;
    }
    setSavingSession(true);
    setError(null);
    try {
      const hasTime = Boolean(editStartTime || (editStatus !== 'OPEN' && editEndTime));
      await updateSession(sessionId, {
        status: editStatus,
        watchedAt: new Date(`${editDate}T12:00:00.000Z`).toISOString(),
        hasTime,
        startedAt,
        endedAt,
        rating: editRating,
        note: editNote.trim() || null,
      });
      setEditingSessionId(null);
      await loadContent();
      setFeedback('Sessão atualizada.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao atualizar sessão.');
    } finally {
      setSavingSession(false);
    }
  }

  async function handleDeleteSession(sessionId: string) {
    setSavingSession(true);
    setError(null);
    try {
      await deleteSession(sessionId);
      await loadContent();
      setFeedback('Sessão removida.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao excluir sessão.');
    } finally {
      setSavingSession(false);
    }
  }

  async function handleShare() {
    if (!detail) return;
    const url = typeof window !== 'undefined' ? window.location.href : '';
    const summary = `${detail.title}${detail.releaseYear ? ` (${detail.releaseYear})` : ''} — Veja no CineMatch: ${url}`;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(summary);
        setFeedback('Link e resumo do título copiados para a área de transferência!');
      }
    } catch {
      setFeedback('Copie o link diretamente na barra do navegador.');
    }
  }

  if (loading) {
    return (
      <Card className="py-12 text-center text-sm text-[var(--text-muted)]">
        Carregando ficha do título...
      </Card>
    );
  }

  if (error && !detail) {
    return (
      <div className="space-y-4">
        <AlertBanner variant="error" message={error} />
        <Link href="/descoberta" className="inline-block text-sm text-[var(--primary)] hover:underline">
          ← Voltar para Descoberta
        </Link>
      </div>
    );
  }

  if (!detail) return null;

  const backdropUrl = getTmdbBackdropUrl(detail.backdropPath, 'w1280');
  const overview = detail.overview?.trim() || 'Sem sinopse disponível.';
  const isLongOverview = overview.length > 260;
  const userState = detail.userState;
  const sessionAverage = detail.sessionAverageRating ?? userState?.sessionAverageRating ?? null;
  const effectiveRating = detail.effectiveRating ?? userState?.effectiveRating ?? null;

  return (
    <div className="space-y-8">
      {/* Hero with optional backdrop */}
      <section className="relative overflow-hidden rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)]">
        {backdropUrl ? (
          <div className="relative h-52 w-full overflow-hidden sm:h-72">
            <img
              src={backdropUrl}
              alt=""
              aria-hidden="true"
              className="h-full w-full object-cover opacity-50"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[var(--bg-elevated)] via-[var(--bg-elevated)]/65 to-transparent" />
          </div>
        ) : null}

        <div className={`relative flex flex-col gap-6 p-6 sm:flex-row sm:p-8 ${backdropUrl ? '-mt-24 sm:-mt-32' : ''}`}>
          <img
            src={getTmdbPosterUrl(detail.posterPath, 'w500')}
            alt={`Pôster de ${detail.title}`}
            className="h-64 w-44 shrink-0 self-center rounded-lg border border-[var(--border)] object-cover shadow-2xl sm:h-72 sm:w-48 sm:self-start"
          />

          <div className="min-w-0 flex-1 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge>{detail.type === 'MOVIE' ? 'Filme' : 'Série'}</Badge>
                <BrAgeBadge age={detail.effectiveBrAge} showFullLabel />
                {detail.status ? <Badge>{detail.status}</Badge> : null}
                {userState?.isWatched && userState.liked === true ? (
                  <Badge className="inline-flex items-center gap-1 border-emerald-500/40 bg-[var(--success-bg)] text-[var(--success-text)]">
                    <ThumbsUp className="h-3 w-3" aria-hidden="true" />
                    Gostei
                  </Badge>
                ) : userState?.isWatched && userState.liked === false ? (
                  <Badge className="inline-flex items-center gap-1 border-[var(--primary)]/50 bg-[var(--danger-bg)] text-[var(--danger-text)]">
                    <ThumbsDown className="h-3 w-3" aria-hidden="true" />
                    Não gostei
                  </Badge>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/comparar?ids=${detail.id}`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-1.5 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--gold)]/60"
                >
                  Comparar
                </Link>
                <Button variant="secondary" onClick={() => void handleShare()} className="px-3 py-1.5 text-xs">
                  <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Compartilhar
                </Button>
              </div>
            </div>

            <div>
              <h1 className="font-display text-3xl font-semibold tracking-[-0.02em] text-[var(--text)] sm:text-5xl">
                {detail.title}
              </h1>
              {detail.originalTitle && detail.originalTitle !== detail.title ? (
                <p className="mt-1 text-sm text-[var(--text-muted)]">
                  Título original: {detail.originalTitle}
                </p>
              ) : null}
              {detail.tagline ? (
                <p className="font-display mt-1 text-base italic text-[var(--gold)]">&ldquo;{detail.tagline}&rdquo;</p>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-4 text-sm text-[var(--text-muted)]">
              {detail.releaseYear ? (
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-4 w-4" aria-hidden="true" />
                  {detail.releaseYear}
                </span>
              ) : null}
              {detail.runtimeMinutes ? (
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-4 w-4" aria-hidden="true" />
                  {detail.runtimeMinutes} min
                </span>
              ) : null}
              {detail.series?.numberOfSeasons ? (
                <span>
                  {detail.series.numberOfSeasons} temporada(s) • {detail.series.numberOfEpisodes ?? '?'} episódios
                </span>
              ) : null}
            </div>

            {/* Genres */}
            {detail.genres?.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {detail.genres.map((g) => (
                  <Badge key={g.id}>{g.name}</Badge>
                ))}
              </div>
            ) : null}

            {/* External Ratings */}
            <div className="flex flex-wrap gap-3">
              {detail.tmdbRating !== null && detail.tmdbRating !== undefined ? (
                <div className="rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs">
                  <span className="text-[var(--text-muted)]">TMDB</span>
                  <p className="mt-0.5 flex items-center gap-1 font-bold text-[var(--text)]">
                    <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
                    {detail.tmdbRating.toFixed(1)}
                    {detail.tmdbVoteCount ? (
                      <span className="font-normal text-[var(--text-muted)]">({detail.tmdbVoteCount})</span>
                    ) : null}
                  </p>
                </div>
              ) : null}
              {detail.traktRating !== null && detail.traktRating !== undefined ? (
                <div className="rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs">
                  <span className="text-[var(--text-muted)]">Trakt</span>
                  <p className="mt-0.5 flex items-center gap-1 font-bold text-[var(--text)]">
                    <Star className="h-3.5 w-3.5 fill-[var(--gold)] text-[var(--gold)]" aria-hidden="true" />
                    {detail.traktRating.toFixed(1)}
                    {detail.traktVotes ? (
                      <span className="ml-1 font-normal text-[var(--text-muted)]">({detail.traktVotes})</span>
                    ) : null}
                  </p>
                </div>
              ) : null}
              {detail.imdbRating !== null && detail.imdbRating !== undefined ? (
                <div className="rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs">
                  <span className="text-[var(--text-muted)]">IMDb</span>
                  <p className="mt-0.5 font-bold text-[var(--text)]">
                    {detail.imdbRating.toFixed(1)}
                    {detail.imdbVoteCount ? (
                      <span className="ml-1 font-normal text-[var(--text-muted)]">({detail.imdbVoteCount})</span>
                    ) : null}
                  </p>
                </div>
              ) : null}
            </div>

            {/* Synopsis */}
            <div className="space-y-1.5">
              <p className="text-sm leading-relaxed text-[var(--text)]">
                {isLongOverview && !synopsisExpanded ? `${overview.slice(0, 260)}...` : overview}
              </p>
              {isLongOverview ? (
                <button
                  type="button"
                  onClick={() => setSynopsisExpanded((prev) => !prev)}
                  className="text-xs font-medium text-[var(--primary)] hover:underline"
                >
                  {synopsisExpanded ? 'Ver menos' : 'Ver mais'}
                </button>
              ) : null}
            </div>

            {/* Certifications original + BR equivalent (N7/S3) */}
            {detail.certifications?.length > 0 ? (
              <div className="space-y-1">
                <p className="text-xs font-medium text-[var(--text-muted)]">
                  Classificações originais e equivalência BR:
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {detail.certifications.map((cert) => (
                    <Badge key={`${cert.country}-${cert.certification}`}>
                      {cert.country}: {cert.certification}
                      {cert.brEquivalentAge !== null
                        ? ` (BR: ${cert.brEquivalentAge === 0 ? 'L' : cert.brEquivalentAge})`
                        : ''}
                    </Badge>
                  ))}
                </div>
              </div>
            ) : null}

            {/* Trailer buttons */}
            {trailer ? (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  variant="secondary"
                  onClick={() => setShowTrailerEmbed((prev) => !prev)}
                >
                  <Play className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                  {showTrailerEmbed ? 'Ocultar trailer' : 'Assistir trailer'}
                </Button>
                <a
                  href={`https://www.youtube.com/watch?v=${encodeURIComponent(trailer.key)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-[6px] border border-[var(--border)] px-3.5 py-2 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
                >
                  Abrir no YouTube
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </div>
            ) : null}
          </div>
        </div>

        {showTrailerEmbed && trailer ? (
          <div className="border-t border-[var(--border)] p-4 sm:p-6">
            <div className="aspect-video w-full overflow-hidden rounded-[8px] bg-black">
              <iframe
                title={trailer.name ?? `Trailer de ${detail.title}`}
                src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(trailer.key)}`}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="h-full w-full"
              />
            </div>
          </div>
        ) : null}
      </section>

      {error ? <AlertBanner variant="error" message={error} /> : null}
      {feedback ? <AlertBanner variant="success" message={feedback} /> : null}

      {/* User Actions, N2/T3 Rating, Notes & Sessions */}
      {isAuthenticated ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="space-y-5">
            <h2 className="text-lg font-bold text-[var(--text)]">Sua lista e avaliação</h2>

            <div className="flex flex-wrap gap-2">
              <Button
                variant={userState?.isWatched ? 'primary' : 'secondary'}
                disabled={savingUserState || (isUnreleased && !userState?.isWatched)}
                onClick={() => void handleToggleWatched()}
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                {userState?.isWatched
                  ? 'Assistido'
                  : isUnreleased
                    ? 'Ainda não lançado'
                    : 'Marcar assistido'}
              </Button>
              <Button
                variant={userState?.inWishlist ? 'primary' : 'secondary'}
                disabled={savingUserState}
                onClick={() =>
                  void handleUpdateLibrary(
                    { inWishlist: !userState?.inWishlist },
                    userState?.inWishlist ? 'Removido da Watchlist.' : 'Adicionado à Watchlist.',
                  )
                }
              >
                <Bookmark className="h-4 w-4" aria-hidden="true" />
                Watchlist
              </Button>
              <Button
                variant={userState?.isFavorite ? 'primary' : 'secondary'}
                disabled={savingUserState}
                onClick={() =>
                  void handleUpdateLibrary(
                    { isFavorite: !userState?.isFavorite },
                    userState?.isFavorite ? 'Removido dos Favoritos.' : 'Adicionado aos Favoritos.',
                  )
                }
              >
                <Heart className="h-4 w-4" aria-hidden="true" />
                Favorito
              </Button>
              <Button
                variant="secondary"
                disabled={savingUserState}
                onClick={() => void handleOpenCollectionModal()}
              >
                <FolderHeart className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                Adicionar à coleção
              </Button>
              <Button
                variant={detail.releaseAlertActive ? 'primary' : 'secondary'}
                aria-pressed={Boolean(detail.releaseAlertActive)}
                disabled={togglingReleaseAlert}
                onClick={() => void handleToggleReleaseAlert()}
              >
                {detail.releaseAlertActive ? (
                  <BellRing className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Bell className="h-4 w-4" aria-hidden="true" />
                )}
                {togglingReleaseAlert
                  ? 'Atualizando alerta...'
                  : detail.releaseAlertActive
                    ? 'Alerta de lançamento ativo'
                    : 'Alerta de lançamento'}
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-[var(--text-muted)]">Reação:</span>
              <button
                type="button"
                disabled={savingUserState || isUnreleased}
                aria-pressed={userState?.liked === true}
                onClick={() => void handleReact(true)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50 ${
                  userState?.liked === true
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-400'
                    : 'border-[var(--border)] text-[var(--text-muted)]'
                }`}
              >
                <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
                Gostei
              </button>
              <button
                type="button"
                disabled={savingUserState || isUnreleased}
                aria-pressed={userState?.liked === false}
                onClick={() => void handleReact(false)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50 ${
                  userState?.liked === false
                    ? 'border-[var(--danger-text)]/40 bg-[var(--danger-bg)] text-[var(--danger-text)]'
                    : 'border-[var(--border)] text-[var(--text-muted)]'
                }`}
              >
                <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
                Não gostei
              </button>
            </div>

            {/* N2/T3: Main rating vs Derived Session Average */}
            <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-4">
              <div className="space-y-2">
                <span className="block text-sm font-semibold text-[var(--text)]">
                  Nota principal (1–{MAX_RATING_BUCKETS} baldes)
                </span>
                <PopcornRating
                  variant="cards"
                  value={userState?.rating}
                  disabled={savingUserState}
                  onChange={(next) =>
                    void handleUpdateLibrary(
                      { rating: next },
                      next
                        ? `Nota principal salva (${next}/${MAX_RATING_BUCKETS} • ${classifyRatingBucket(next) ? 'Gostei' : 'Não gostei'}).`
                        : 'Nota principal removida.',
                    )
                  }
                />
              </div>
              <div className="flex flex-wrap justify-between gap-2 text-xs text-[var(--text-muted)]">
                <span>
                  Média derivada das sessões:{' '}
                  <strong className="text-[var(--text)]">
                    {sessionAverage !== null
                      ? `${sessionAverage.toFixed(1)}/${MAX_RATING_BUCKETS} baldes`
                      : 'Sem sessões avaliadas'}
                  </strong>
                </span>
                <span>
                  Nota efetiva:{' '}
                  <strong className="text-[var(--gold)]">
                    {effectiveRating !== null
                      ? `${effectiveRating.toFixed(1)}/${MAX_RATING_BUCKETS}`
                      : 'Sem nota'}
                  </strong>
                </span>
              </div>
            </div>

            {/* General Note */}
            <div className="space-y-2">
              <label htmlFor="content-general-note" className="block text-sm font-medium text-[var(--text)]">
                Observação geral
              </label>
              <textarea
                id="content-general-note"
                rows={3}
                value={generalNote}
                onChange={(event) => setGeneralNote(event.target.value)}
                placeholder="Suas impressões gerais sobre este título..."
                className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)]/70"
              />
              <div className="flex justify-end">
                <Button
                  variant="secondary"
                  disabled={savingUserState}
                  onClick={() =>
                    void handleUpdateLibrary(
                      { note: generalNote.trim() || null },
                      'Observação geral salva.',
                    )
                  }
                >
                  Salvar observação
                </Button>
              </div>
            </div>
          </Card>

          {/* WatchSession Manager */}
          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-[var(--text)]">Sessões de visualização</h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Registre sessões concluídas ou em aberto (sem expiração automática).
                </p>
              </div>
              <Button
                variant="secondary"
                disabled={isUnreleased}
                onClick={() => setSessionFormOpen((prev) => !prev)}
                className="px-3 py-1.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                {isUnreleased ? 'Aguardando lançamento' : 'Nova sessão'}
              </Button>
            </div>

            {sessionFormOpen ? (
              <form
                onSubmit={(event) => void handleCreateSession(event)}
                className="space-y-3 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] p-4"
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label htmlFor="new-session-status" className="block text-xs font-medium text-[var(--text)]">
                      Status
                    </label>
                    <select
                      id="new-session-status"
                      value={newSessionStatus}
                      onChange={(event) => {
                        const next = event.target.value as SessionStatus;
                        setNewSessionStatus(next);
                        if (next === 'OPEN') setNewSessionEndTime('');
                      }}
                      className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text)]"
                    >
                      <option value="FINISHED">Concluída</option>
                      <option value="OPEN">Em aberto</option>
                    </select>
                  </div>
                  <Input
                    label="Data"
                    name="watchedAt"
                    type="date"
                    value={newSessionDate}
                    onChange={(event) => setNewSessionDate(event.target.value)}
                    required
                  />
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <Input
                    label="Início (opcional)"
                    name="startedAt"
                    type="time"
                    value={newSessionStartTime}
                    onChange={(event) => setNewSessionStartTime(event.target.value)}
                  />
                  <Input
                    label="Fim (opcional)"
                    name="endedAt"
                    type="time"
                    value={newSessionEndTime}
                    onChange={(event) => setNewSessionEndTime(event.target.value)}
                    disabled={newSessionStatus === 'OPEN'}
                  />
                </div>

                <div className="space-y-1">
                  <span className="block text-xs font-medium text-[var(--text)]">Nota da sessão</span>
                  <PopcornRating size="sm" value={newSessionRating} onChange={setNewSessionRating} />
                </div>

                <div className="space-y-1">
                  <label htmlFor="new-session-note" className="block text-xs font-medium text-[var(--text)]">
                    Anotação da sessão
                  </label>
                  <textarea
                    id="new-session-note"
                    rows={2}
                    value={newSessionNote}
                    onChange={(event) => setNewSessionNote(event.target.value)}
                    placeholder="Com quem assistiu, cinema, comentários..."
                    className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text)]"
                  />
                </div>

                <div className="flex justify-end gap-2">
                  <Button
                    variant="ghost"
                    onClick={() => setSessionFormOpen(false)}
                    disabled={savingSession}
                    className="px-3 py-1.5 text-xs"
                  >
                    Cancelar
                  </Button>
                  <Button type="submit" disabled={savingSession} className="px-3 py-1.5 text-xs">
                    {savingSession ? 'Salvando...' : 'Registrar sessão'}
                  </Button>
                </div>
              </form>
            ) : null}

            {(detail.sessions ?? []).length === 0 ? (
              <p className="rounded-[6px] border border-dashed border-[var(--border)] p-4 text-center text-xs text-[var(--text-muted)]">
                Nenhuma sessão registrada ainda.
              </p>
            ) : (
              <ul className="space-y-3">
                {detail.sessions.map((session) => (
                  <li
                    key={session.id}
                    className="rounded-[8px] border border-[var(--border)] bg-[var(--bg)] p-3.5"
                  >
                    {editingSessionId === session.id ? (
                      <div className="space-y-3">
                        <div className="grid gap-2 sm:grid-cols-2">
                          <select
                            aria-label="Status da sessão"
                            value={editStatus}
                            onChange={(event) => {
                              const next = event.target.value as SessionStatus;
                              setEditStatus(next);
                              if (next === 'OPEN') setEditEndTime('');
                            }}
                            className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text)]"
                          >
                            <option value="FINISHED">Concluída</option>
                            <option value="OPEN">Em aberto</option>
                          </select>
                          <input
                            aria-label="Data da sessão"
                            type="date"
                            value={editDate}
                            onChange={(event) => setEditDate(event.target.value)}
                            className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text)]"
                          />
                        </div>
                        <div className="grid gap-2 sm:grid-cols-2">
                          <input
                            aria-label="Hora de início"
                            type="time"
                            value={editStartTime}
                            onChange={(event) => setEditStartTime(event.target.value)}
                            className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text)]"
                          />
                          <input
                            aria-label="Hora de término"
                            type="time"
                            value={editEndTime}
                            onChange={(event) => setEditEndTime(event.target.value)}
                            disabled={editStatus === 'OPEN'}
                            className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text)] disabled:opacity-50"
                          />
                        </div>
                        <PopcornRating size="sm" value={editRating} onChange={setEditRating} />
                        <textarea
                          rows={2}
                          value={editNote}
                          onChange={(event) => setEditNote(event.target.value)}
                          className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text)]"
                        />
                        <div className="flex justify-end gap-2">
                          <Button
                            variant="ghost"
                            onClick={() => setEditingSessionId(null)}
                            className="px-2.5 py-1 text-xs"
                          >
                            Cancelar
                          </Button>
                          <Button
                            variant="primary"
                            disabled={savingSession}
                            onClick={() => void handleSaveSessionEdit(session.id)}
                            className="px-2.5 py-1 text-xs"
                          >
                            Salvar
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge
                              className={
                                session.status === 'OPEN'
                                  ? 'border-amber-500/40 text-amber-400'
                                  : 'border-emerald-500/40 text-emerald-400'
                              }
                            >
                              {session.status === 'OPEN' ? 'Em aberto' : 'Concluída'}
                            </Badge>
                            <span className="text-xs font-medium text-[var(--text)]">
                              {new Date(session.watchedAt).toLocaleDateString('pt-BR')}
                            </span>
                            {session.hasTime && session.startedAt ? (
                              <span className="text-xs text-[var(--text-muted)]">
                                {toTimeInputValue(session.startedAt)}
                                {session.endedAt ? ` – ${toTimeInputValue(session.endedAt)}` : ''}
                              </span>
                            ) : null}
                          </div>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              aria-label="Editar sessão"
                              onClick={() => startEditingSession(session)}
                              className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-muted)] hover:text-[var(--text)]"
                            >
                              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              aria-label="Excluir sessão"
                              disabled={savingSession}
                              onClick={() => void handleDeleteSession(session.id)}
                              className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)]"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        {session.rating ? (
                          <PopcornRating size="sm" value={session.rating} readOnly />
                        ) : null}
                        {session.note ? (
                          <p className="text-xs text-[var(--text-muted)]">{session.note}</p>
                        ) : null}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      ) : (
        <Card className="flex flex-wrap items-center justify-between gap-4">
          <p className="text-sm text-[var(--text-muted)]">
            Entre na sua conta para adicionar às suas listas, avaliar em baldes e registrar sessões.
          </p>
          <Link
            href="/login"
            className="rounded-[6px] bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-[var(--primary-foreground)]"
          >
            Entrar
          </Link>
        </Card>
      )}

      {/* Series Seasons & Episodes Tracker */}
      {detail.type === 'SERIES' ? (
        <SeriesTrackerSection
          contentId={detail.id}
          isAuthenticated={isAuthenticated}
          onProgressUpdated={() => void loadContent(true)}
        />
      ) : null}

      {/* Streaming Providers BR */}
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-[var(--text)]">Onde assistir (BR)</h2>
          {latestCheckedAt ? (
            <span className="text-xs text-[var(--text-muted)]">
              Verificado em {new Date(latestCheckedAt).toLocaleDateString('pt-BR')}
            </span>
          ) : null}
        </div>

        {groupedAvailability.size === 0 ? (
          <p className="text-sm text-[var(--text-muted)]">
            Nenhum provedor de streaming informado no catálogo para o Brasil no momento.
          </p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from(groupedAvailability.entries()).map(([kind, providers]) => (
              <div
                key={kind}
                className="space-y-2 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] p-3.5"
              >
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {PROVIDER_KIND_LABELS[kind]}
                </h3>
                <div className="flex flex-wrap gap-2">
                  {providers.map((p) => {
                    const logoUrl = getProviderLogoUrl(p.logoPath) ?? getTmdbLogoUrl(p.logoPath, 'w92');
                    const priceLabel =
                      typeof p.price === 'number' && p.price > 0
                        ? `R$ ${p.price.toFixed(2).replace('.', ',')}`
                        : null;
                    const badgeBody = (
                      <>
                        {logoUrl ? (
                          <img
                            src={logoUrl}
                            alt=""
                            className="h-5 w-5 shrink-0 rounded-md object-cover"
                          />
                        ) : null}
                        <span>{p.providerName}</span>
                        {p.format ? (
                          <span className="rounded bg-[var(--bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-muted)]">
                            {p.format}
                          </span>
                        ) : null}
                        {priceLabel ? (
                          <span className="text-[11px] text-[var(--gold)]">{priceLabel}</span>
                        ) : null}
                        {p.webUrl ? (
                          <ExternalLink className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
                        ) : null}
                      </>
                    );

                    if (p.webUrl) {
                      return (
                        <a
                          key={`${kind}-${p.providerId}`}
                          href={p.webUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={`Assistir em ${p.providerName}`}
                          className="inline-flex items-center gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--gold)] hover:bg-[var(--primary-tint)]"
                        >
                          {badgeBody}
                        </a>
                      );
                    }

                    return (
                      <div
                        key={`${kind}-${p.providerId}`}
                        className="inline-flex items-center gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text)]"
                      >
                        {badgeBody}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Cast & Crew */}
      {(topCrew.length > 0 || topCast.length > 0) ? (
        <Card className="space-y-5">
          <h2 className="text-lg font-bold text-[var(--text)]">Elenco e equipe</h2>

          {topCrew.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {topCrew.map((member) => (
                <button
                  key={`${member.personId}-${member.role}`}
                  type="button"
                  onClick={() => setSelectedPerson({ id: member.personId, name: member.name })}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 py-1 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--primary)] hover:text-[var(--gold)]"
                >
                  <span>{member.role === 'DIRECTOR' ? 'Direção' : 'Criação'}:</span>
                  <span className="font-semibold underline decoration-[var(--gold)]/40 underline-offset-2">
                    {member.name}
                  </span>
                </button>
              ))}
            </div>
          ) : null}

          {topCast.length > 0 ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
              {topCast.map((actor) => {
                const profileUrl = getTmdbProfileUrl(actor.profilePath, 'w185');
                return (
                  <button
                    key={`${actor.personId}-${actor.character ?? ''}`}
                    type="button"
                    onClick={() => setSelectedPerson({ id: actor.personId, name: actor.name })}
                    className="group cursor-pointer overflow-hidden rounded-[8px] border border-[var(--border)] bg-[var(--bg)] text-left transition-colors hover:border-[var(--primary)]"
                  >
                    <div className="aspect-[3/4] w-full overflow-hidden bg-[var(--bg-muted)]">
                      {profileUrl ? (
                        <img
                          src={profileUrl}
                          alt={actor.name}
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-[var(--text-muted)]">
                          <User className="h-8 w-8" aria-hidden="true" />
                        </div>
                      )}
                    </div>
                    <div className="p-2.5">
                      <p className="truncate text-xs font-semibold text-[var(--text)] transition-colors group-hover:text-[var(--gold)]">
                        {actor.name}
                      </p>
                      {actor.character ? (
                        <p className="truncate text-[11px] text-[var(--text-muted)]">{actor.character}</p>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>
          ) : null}
        </Card>
      ) : null}

      {/* Related Titles */}
      {related.length > 0 ? (
        <section className="space-y-4">
          <h2 className="text-lg font-bold text-[var(--text)]">Títulos relacionados</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {related.map((item) => (
              <Link
                key={item.id}
                href={`/conteudo/${item.id}`}
                className="group overflow-hidden rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] transition-colors hover:border-[var(--primary)]/60"
              >
                <img
                  src={getTmdbPosterUrl(item.posterPath, 'w342')}
                  alt={`Pôster de ${item.title}`}
                  className="aspect-[2/3] w-full object-cover transition-transform duration-200 group-hover:scale-105"
                />
                <div className="p-2.5">
                  <p className="truncate text-xs font-semibold text-[var(--text)]">{item.title}</p>
                  {item.releaseYear ? (
                    <p className="text-[11px] text-[var(--text-muted)]">{item.releaseYear}</p>
                  ) : null}
                </div>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <MarkWatchedModal
        open={markWatchedModalOpen}
        title={detail.title}
        isSubmitting={savingUserState}
        onClose={() => setMarkWatchedModalOpen(false)}
        onConfirm={handleConfirmMarkWatched}
      />

      <RemoveWatchedModal
        open={removeModalOpen}
        title={detail.title}
        isFavorite={Boolean(userState?.isFavorite)}
        isSubmitting={removingWatched}
        onClose={() => setRemoveModalOpen(false)}
        onConfirm={handleConfirmRemoveWatched}
      />

      <Modal
        open={collectionModalOpen}
        onClose={() => setCollectionModalOpen(false)}
        title="Adicionar à coleção"
        description={`Escolha uma coleção existente para "${detail.title}" ou crie uma nova.`}
      >
        <div className="space-y-4">
          {loadingCollections ? (
            <p className="py-4 text-center text-sm text-[var(--text-muted)]">
              Carregando coleções...
            </p>
          ) : userCollections.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)]">
              Você ainda não possui coleções criadas.
            </p>
          ) : (
            <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
              {userCollections.map((col) => (
                <div
                  key={col.id}
                  className="flex items-center justify-between gap-3 rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[var(--text)]">{col.name}</p>
                    <p className="text-xs text-[var(--text-muted)]">
                      {col.kind === 'SMART' ? 'SMART' : 'Manual'} • {col.itemCount} títulos
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    disabled={addingCollectionId !== null}
                    onClick={() => void handleAddToCollection(col)}
                    className="px-3 py-1.5 text-xs"
                  >
                    {addingCollectionId === col.id ? 'Adicionando...' : 'Adicionar'}
                  </Button>
                </div>
              ))}
            </div>
          )}

          <form
            onSubmit={(e) => void handleCreateCollectionWithTitle(e)}
            className="space-y-2 border-t border-[var(--border)] pt-4"
          >
            <Input
              label="Ou criar nova coleção manual"
              value={newCollectionName}
              onChange={(e) => setNewCollectionName(e.target.value)}
              placeholder="Ex.: Favoritos de ficção científica"
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setCollectionModalOpen(false)}>
                Fechar
              </Button>
              <Button
                type="submit"
                disabled={!newCollectionName.trim() || addingCollectionId !== null}
              >
                {addingCollectionId === 'NEW' ? 'Criando...' : 'Criar e adicionar'}
              </Button>
            </div>
          </form>
        </div>
      </Modal>

      {selectedPerson ? (
        <PersonProfileModal
          personId={selectedPerson.id}
          initialName={selectedPerson.name}
          onClose={() => setSelectedPerson(null)}
        />
      ) : null}
    </div>
  );
}
