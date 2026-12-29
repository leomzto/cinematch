'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BellRing,
  Bookmark,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Edit3,
  ExternalLink,
  Film,
  FolderHeart,
  Globe,
  Heart,
  Image as ImageIcon,
  Info,
  MoreHorizontal,
  MoreVertical,
  Play,
  Plus,
  Search,
  Share2,
  Star,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Tv,
  User,
} from 'lucide-react';
import {
  classifyRatingBucket,
  formatRuntimeHoursMinutes,
  localizeProductionStatus,
  MAX_RATING_BUCKETS,
} from '@claquet/shared';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { getTitleReviews, upsertTitleReview, type TitleReviewsResponse } from '@/lib/social-api';
import { Badge } from '@/components/ui/Badge';
import { BrAgeBadge } from '@/components/ui/BrAgeBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { PopcornRating } from '@/components/ui/PopcornRating';
import { ExternalRatingsStrip } from '@/components/content/ExternalRatingsStrip';
import { MarkWatchedModal } from '@/components/content/MarkWatchedModal';
import { PersonProfileModal } from '@/components/content/PersonProfileModal';
import { PosterCard } from '@/components/content/PosterCard';
import { QuickActionsSheet } from '@/components/content/QuickActionsSheet';
import { RatingsBreakdownModal } from '@/components/content/RatingsBreakdownModal';
import { RemoveWatchedModal } from '@/components/content/RemoveWatchedModal';
import { SeriesTrackerSection } from '@/components/series/SeriesTrackerSection';
import { ClaquetRemoteModal } from '@/components/cinestream/ClaquetRemoteModal';
import { useAuth } from '@/context/AuthContext';
import {
  ApiError,
  activateReleaseAlert,
  addCollectionItem,
  apiRequest,
  createCollection,
  createSession,
  deactivateReleaseAlert,
  deleteSession,
  getAggregatedRatings,
  getCollections,
  getContentDetail,
  getProviderLogoUrl,
  getRelatedContents,
  getSettings,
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
  ContentCreditDto,
  ContentDetailDto,
  ContentProviderAvailabilityDto,
  ContentVideoDto,
  ExternalRatingItem,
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

const CREW_ROLE_LABELS: Record<string, string> = {
  DIRECTOR: 'Direção',
  CREATOR: 'Criação',
  WRITER: 'Roteiro',
  PRODUCER: 'Produção',
};

const VIDEO_KIND_LABELS: Record<string, string> = {
  trailer: 'Trailer',
  teaser: 'Teaser',
  featurette: 'Bastidores',
  clip: 'Clipe',
  'behind the scenes': 'Bastidores',
  bloopers: 'Erros de gravação',
};

const LANGUAGE_FALLBACK_NAMES: Record<string, string> = {
  pt: 'Português',
  en: 'Inglês',
  es: 'Espanhol',
  fr: 'Francês',
  de: 'Alemão',
  it: 'Italiano',
  ja: 'Japonês',
  ko: 'Coreano',
  zh: 'Chinês',
  ru: 'Russo',
  hi: 'Hindi',
  ar: 'Árabe',
  sv: 'Sueco',
  da: 'Dinamarquês',
  no: 'Norueguês',
  fi: 'Finlandês',
  nl: 'Holandês',
  pl: 'Polonês',
  tr: 'Turco',
};

const SERIES_TYPE_LABELS: Record<string, string> = {
  scripted: 'Roteirizada',
  miniseries: 'Minissérie',
  documentary: 'Documentário',
  news: 'Noticiário',
  'talk show': 'Talk Show',
  talk_show: 'Talk Show',
  reality: 'Reality Show',
  video: 'Vídeo',
};

function localizeLanguageName(code: string | null | undefined): string {
  if (!code) return 'Não informado';
  const normalized = code.trim().toLowerCase();
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
      const display = new Intl.DisplayNames(['pt-BR'], { type: 'language' });
      const name = display.of(normalized);
      if (name && name.toLowerCase() !== normalized) {
        return name.charAt(0).toUpperCase() + name.slice(1);
      }
    }
  } catch {
    // Fallback abaixo
  }
  return LANGUAGE_FALLBACK_NAMES[normalized] ?? code.toUpperCase();
}

function localizeCountryName(code: string): string {
  const normalized = code.trim().toUpperCase();
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
      const display = new Intl.DisplayNames(['pt-BR'], { type: 'region' });
      const name = display.of(normalized);
      if (name) return name;
    }
  } catch {
    // Fallback abaixo
  }
  return normalized;
}

function localizeSeriesType(value: string | null | undefined): string | null {
  if (!value) return null;
  const key = value.trim().toLowerCase();
  return SERIES_TYPE_LABELS[key] ?? value;
}

function formatPtBrDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function formatUsd(amount: number | null | undefined): string | null {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
    return null;
  }
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(amount);
}

function toPercent(rating: number | null | undefined): number | null {
  if (typeof rating !== 'number' || !Number.isFinite(rating) || rating <= 0) return null;
  return rating <= 10 ? Math.round(rating * 10) : Math.round(rating);
}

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
  const router = useRouter();
  const contentId = Number(params?.id);
  const { isAuthenticated, isLoading: authLoading, settings } = useAuth();

  const [detail, setDetail] = useState<ContentDetailDto | null>(null);
  const [related, setRelated] = useState<ContentCardDto[]>([]);
  const [relatedLoading, setRelatedLoading] = useState(true);
  const [externalRatings, setExternalRatings] = useState<ExternalRatingItem[] | null>(null);
  const [externalRatingsLoading, setExternalRatingsLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [userProviderIds, setUserProviderIds] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [scrolledPastHero, setScrolledPastHero] = useState(false);
  const [synopsisExpanded, setSynopsisExpanded] = useState(false);
  const [reviewPanelExpanded, setReviewPanelExpanded] = useState(true);
  const [reviewsData, setReviewsData] = useState<TitleReviewsResponse | null>(null);
  const [revealedSpoilers, setRevealedSpoilers] = useState<Record<string, boolean>>({});
  const [reviewBody, setReviewBody] = useState('');
  const [reviewRating, setReviewRating] = useState<number>(5);
  const [reviewHasSpoiler, setReviewHasSpoiler] = useState(false);
  const [savingReview, setSavingReview] = useState(false);

  // Modals
  const [ratingsModalOpen, setRatingsModalOpen] = useState(false);
  const [quickActionsTarget, setQuickActionsTarget] = useState<ContentCardDto | null>(null);
  const [activeVideo, setActiveVideo] = useState<ContentVideoDto | null>(null);
  const [allCastModalOpen, setAllCastModalOpen] = useState(false);
  const [mediaGalleryTab, setMediaGalleryTab] = useState<'posters' | 'backdrops' | null>(null);

  // User state controls
  const [savingUserState, setSavingUserState] = useState(false);
  const [togglingReleaseAlert, setTogglingReleaseAlert] = useState(false);
  const [generalNote, setGeneralNote] = useState('');
  const [selectedPerson, setSelectedPerson] = useState<{ id: number; name: string } | null>(null);
  const [markWatchedModalOpen, setMarkWatchedModalOpen] = useState(false);
  const [removeModalOpen, setRemoveModalOpen] = useState(false);
  const [removingWatched, setRemovingWatched] = useState(false);

  // Add to collection modal
  const [collectionModalOpen, setCollectionModalOpen] = useState(false);
  const [remoteModalOpen, setRemoteModalOpen] = useState(false);
  const [sendingToTv, setSendingToTv] = useState(false);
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
  const [confirmDeleteSessionId, setConfirmDeleteSessionId] = useState<string | null>(null);

  // Edit WatchSession state
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editStatus, setEditStatus] = useState<SessionStatus>('FINISHED');
  const [editDate, setEditDate] = useState('');
  const [editStartTime, setEditStartTime] = useState('');
  const [editEndTime, setEditEndTime] = useState('');
  const [editRating, setEditRating] = useState<number | null>(null);
  const [editNote, setEditNote] = useState('');

  const contentSeqRef = useRef(0);

  useEffect(() => {
    if (!isAuthenticated) {
      setUserProviderIds(new Set());
      return;
    }
    if (settings) {
      setUserProviderIds(new Set((settings.streamingProviders ?? []).map((p) => p.providerId)));
      return;
    }
    let cancelled = false;
    getSettings()
      .then((s) => {
        if (!cancelled) {
          setUserProviderIds(new Set((s.streamingProviders ?? []).map((p) => p.providerId)));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, settings]);

  const loadContent = useCallback(
    async (silent = false) => {
      if (!Number.isInteger(contentId) || contentId <= 0) {
        setError('Identificador de conteúdo inválido.');
        setLoading(false);
        setRelatedLoading(false);
        return;
      }

      const seq = ++contentSeqRef.current;

      if (!silent) {
        setLoading(true);
        setRelatedLoading(true);
      }
      setError(null);

      // Dispara relacionados em paralelo sem bloquear o conteúdo principal
      const relatedPromise = getRelatedContents(contentId)
        .then((rel) => {
          if (seq === contentSeqRef.current) setRelated(rel);
        })
        .catch(() => {
          if (!silent && seq === contentSeqRef.current) setRelated([]);
        })
        .finally(() => {
          if (seq === contentSeqRef.current) setRelatedLoading(false);
        });

      if (!silent && typeof getTitleReviews === 'function') {
        void getTitleReviews(contentId)
          .then((res) => {
            if (seq === contentSeqRef.current) setReviewsData(res);
          })
          .catch(() => undefined);
      }

      try {
        const item = await getContentDetail(contentId);
        if (seq !== contentSeqRef.current) return;
        setDetail(item);
        if (!silent) {
          setGeneralNote(item.userState?.note ?? item.userNote ?? '');
        }

        if (!silent && typeof getAggregatedRatings === 'function') {
          const mediaType = item.type === 'SERIES' ? 'series' : 'movie';
          const ratingLookupId = item.imdbId || item.tmdbId || item.id;
          if (ratingLookupId) {
            setExternalRatingsLoading(true);
            void getAggregatedRatings(mediaType, ratingLookupId)
              .then((agg) => {
                if (seq === contentSeqRef.current && agg?.ratings && agg.ratings.length > 0) {
                  setExternalRatings(agg.ratings);
                }
              })
              .catch(() => undefined)
              .finally(() => {
                if (seq === contentSeqRef.current) setExternalRatingsLoading(false);
              });
          }
        }
      } catch (err) {
        if (seq !== contentSeqRef.current) return;
        setError(
          err instanceof ApiError
            ? err.message
            : 'Não foi possível carregar os detalhes do título.',
        );
      } finally {
        if (!silent && seq === contentSeqRef.current) {
          setLoading(false);
        }
        void relatedPromise;
      }
    },
    [contentId],
  );

  const initialAuthSnapshotRef = useRef(isAuthenticated);
  const hasSyncedAuthRef = useRef(false);

  useEffect(() => {
    void loadContent(false);
    hasSyncedAuthRef.current = !authLoading;
    initialAuthSnapshotRef.current = isAuthenticated;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadContent]);

  useEffect(() => {
    if (authLoading) return;
    if (!hasSyncedAuthRef.current) {
      hasSyncedAuthRef.current = true;
      if (isAuthenticated && !initialAuthSnapshotRef.current) {
        void loadContent(true);
      }
      return;
    }
    if (isAuthenticated !== initialAuthSnapshotRef.current) {
      initialAuthSnapshotRef.current = isAuthenticated;
      void loadContent(true);
    }
  }, [authLoading, isAuthenticated, loadContent]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    function onScroll() {
      setScrolledPastHero(window.scrollY > 220);
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const isUnreleased = useMemo(() => {
    if (!detail) return false;
    if (detail.releaseDate) {
      const todayIso = new Date().toISOString().slice(0, 10);
      return detail.releaseDate.slice(0, 10) >= todayIso;
    }
    if (
      detail.status &&
      ['RUMORED', 'PLANNED', 'IN_PRODUCTION', 'POST_PRODUCTION'].includes(detail.status)
    ) {
      return true;
    }
    return false;
  }, [detail]);

  const youtubeVideos = useMemo(() => {
    const list = (detail?.videos ?? []).filter((v) => v.site.toLowerCase() === 'youtube');
    const langScore = (lang?: string | null) => {
      const l = (lang ?? '').toLowerCase();
      if (l === 'pt-br' || l === 'pt_br') return 0;
      if (l.startsWith('pt')) return 1;
      if (l.startsWith('en')) return 2;
      return 3;
    };
    return [...list].sort((a, b) => langScore(a.language) - langScore(b.language));
  }, [detail]);

  const primaryTrailer = useMemo(() => {
    return (
      youtubeVideos.find((v) => v.kind?.toLowerCase() === 'trailer') ??
      youtubeVideos[0] ??
      null
    );
  }, [youtubeVideos]);

  const brProviders = useMemo(() => {
    const br = (detail?.availability ?? []).filter((a) => a.country.toUpperCase() === 'BR');
    const source = br.length > 0 ? br : (detail?.availability ?? []);
    const seen = new Set<string>();
    const list: ContentProviderAvailabilityDto[] = [];
    for (const p of source) {
      const key = `${p.kind}-${p.providerId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(p);
    }
    return list;
  }, [detail]);

  const directWatchProviders = useMemo(() => {
    const seen = new Set<number>();
    return brProviders.filter((p) => {
      if (!p.webUrl || seen.has(p.providerId)) return false;
      seen.add(p.providerId);
      return true;
    });
  }, [brProviders]);

  const latestCheckedAt = useMemo(() => {
    const dates = (detail?.availability ?? [])
      .map((a) => a.checkedAt)
      .filter(Boolean)
      .sort()
      .reverse();
    return dates[0] ?? null;
  }, [detail]);

  const topCast = useMemo(() => {
    return (detail?.credits ?? [])
      .filter((c) => c.role === 'ACTOR')
      .sort((a, b) => (a.castOrder ?? 999) - (b.castOrder ?? 999))
      .slice(0, 16);
  }, [detail]);

  const featuredCrew = useMemo(() => {
    const allowed = new Set(['DIRECTOR', 'CREATOR', 'WRITER', 'PRODUCER']);
    const list = (detail?.credits ?? []).filter((c) => allowed.has(c.role));
    const seen = new Set<string>();
    const unique: ContentCreditDto[] = [];
    for (const member of list) {
      const key = `${member.personId}-${member.role}`;
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(member);
    }
    return unique.slice(0, 8);
  }, [detail]);

  const fullCreditsList = useMemo(() => {
    return detail?.credits ?? [];
  }, [detail]);

  function handleBack() {
    if (
      typeof window !== 'undefined' &&
      window.history.length > 1 &&
      typeof router.back === 'function'
    ) {
      router.back();
    } else {
      router.push('/descoberta');
    }
  }

  function scrollToSection(id: string) {
    if (typeof document === 'undefined') return;
    const el = document.getElementById(id);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  async function handleUpdateLibrary(
    payload: {
      isWatched?: boolean;
      inWishlist?: boolean;
      isFavorite?: boolean;
      liked?: boolean | null;
      rating?: number | null;
      note?: string | null;
    },
    message?: string,
  ) {
    if (!detail) return;
    setSavingUserState(true);
    setError(null);
    try {
      await updateLibraryItem(detail.id, payload);
      await loadContent(true);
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
          ? 'Alerta de lançamento ativado para este título.'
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

  const [collectionModalError, setCollectionModalError] = useState<string | null>(null);

  async function handleOpenCollectionModal() {
    setCollectionModalOpen(true);
    setCollectionModalError(null);
    setLoadingCollections(true);
    try {
      const list = await getCollections({ includeDeleted: false });
      setUserCollections(list.filter((c) => !c.deletedAt));
    } catch (err) {
      setCollectionModalError(err instanceof ApiError ? err.message : 'Erro ao carregar coleções.');
    } finally {
      setLoadingCollections(false);
    }
  }

  async function handleAddToCollection(col: CollectionSummaryDto) {
    if (!detail) return;
    setAddingCollectionId(col.id);
    setCollectionModalError(null);
    setError(null);
    try {
      await addCollectionItem(col.id, detail.id);
      setFeedback(`"${detail.title}" adicionado à coleção "${col.name}".`);
      setCollectionModalOpen(false);
    } catch (err) {
      setCollectionModalError(
        err instanceof ApiError ? err.message : 'Não foi possível adicionar à coleção.',
      );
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
    setCollectionModalError(null);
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
      setCollectionModalError(
        err instanceof ApiError ? err.message : 'Não foi possível criar a coleção.',
      );
    } finally {
      setAddingCollectionId(null);
    }
  }

  async function handleToggleWatched() {
    if (!detail) return;
    if (!isAuthenticated) {
      router.push('/login');
      return;
    }
    const isWatched = Boolean(detail.userState?.isWatched);
    if (isWatched && detail.type === 'MOVIE') {
      setRemoveModalOpen(true);
      return;
    }
    if (isWatched) {
      setSavingUserState(true);
      try {
        await removeWatchedFromLibrary(detail.id);
        await loadContent(true);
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
      await loadContent(true);
      setFeedback('Filme removido de Assistidos. Sessões, notas e histórico preservados.');
    } catch (err) {
      setRemoveModalOpen(false);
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
      await loadContent(true);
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
      await loadContent(true);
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
      await loadContent(true);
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
    const summary = `${detail.title}${detail.releaseYear ? ` (${detail.releaseYear})` : ''} — Veja no Claquet: ${url}`;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: `${detail.title} — Claquet`,
          text: summary,
          url,
        });
        setFeedback('Título compartilhado!');
        return;
      }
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
      <div aria-busy="true" aria-label="Carregando ficha do título" className="space-y-6">
        <div className="h-64 animate-pulse rounded-[16px] border border-[var(--border)] bg-[var(--bg-elevated)]" />
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="h-32 animate-pulse rounded-[12px] border border-[var(--border)] bg-[var(--bg-elevated)]" />
          <div className="h-32 animate-pulse rounded-[12px] border border-[var(--border)] bg-[var(--bg-elevated)] sm:col-span-2" />
        </div>
      </div>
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
  const isLongOverview = overview.length > 240;
  const userState = detail.userState;
  const sessionAverage = detail.sessionAverageRating ?? userState?.sessionAverageRating ?? null;
  const effectiveRating = detail.effectiveRating ?? userState?.effectiveRating ?? null;

  const localizedStatus = localizeProductionStatus(detail.status);
  const formattedRuntime = formatRuntimeHoursMinutes(
    detail.type === 'SERIES'
      ? (detail.extendedMeta?.episodeRunTime ?? detail.runtimeMinutes)
      : detail.runtimeMinutes,
  );
  const totalSeriesDuration = formatRuntimeHoursMinutes(
    detail.extendedMeta?.totalDurationMinutes,
  );

  const tmdbPct = toPercent(detail.tmdbRating);
  const traktPct = toPercent(detail.traktRating);
  const hasAnyExternalRating =
    tmdbPct !== null ||
    (detail.imdbRating !== null && detail.imdbRating !== undefined) ||
    traktPct !== null;

  const mediaSummary = detail.extendedMeta?.mediaSummary;
  const hasMediaGallery = Boolean(
    mediaSummary &&
      (mediaSummary.postersCount > 0 ||
        mediaSummary.backdropsCount > 0 ||
        mediaSummary.samplePosters.length > 0 ||
        mediaSummary.sampleBackdrops.length > 0),
  );

  const tmdbExternalUrl = `https://www.themoviedb.org/${detail.type === 'SERIES' ? 'tv' : 'movie'}/${detail.tmdbId}`;
  const imdbExternalUrl = detail.imdbId
    ? `https://www.imdb.com/title/${encodeURIComponent(detail.imdbId)}/`
    : null;
  const traktExternalUrl = detail.traktSlug
    ? `https://trakt.tv/${detail.type === 'SERIES' ? 'shows' : 'movies'}/${encodeURIComponent(detail.traktSlug)}`
    : null;
  const googleSearchUrl = `https://www.google.com/search?q=${encodeURIComponent(
    `${detail.title}${detail.releaseYear ? ` ${detail.releaseYear}` : ''}`,
  )}`;

  const budgetUsd = formatUsd(detail.extendedMeta?.budget);
  const revenueUsd = formatUsd(detail.extendedMeta?.revenue);

  return (
    <div className="space-y-6 pb-10">
      {/* 1. Header Sticky Superior */}
      <div className="sticky top-0 z-20 -mx-1 flex items-center justify-between gap-3 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg)]/90 px-3 py-2.5 backdrop-blur-md">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={handleBack}
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 text-xs font-semibold text-[var(--text)] transition-colors hover:border-[var(--primary)]/60"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Voltar</span>
          </button>

          <span
            aria-hidden={!scrolledPastHero}
            className={`truncate font-display text-base font-semibold text-[var(--text)] transition-opacity duration-200 ${
              scrolledPastHero ? 'opacity-100' : 'pointer-events-none opacity-0'
            }`}
          >
            {detail.title}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => void handleShare()}
            aria-label="Compartilhar título"
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 text-xs font-semibold text-[var(--text)] transition-colors hover:border-[var(--primary)]/50"
          >
            <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Compartilhar</span>
          </button>
          <button
            type="button"
            aria-label="Ações rápidas"
            onClick={() => setQuickActionsTarget(detail)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text)] transition-colors hover:border-[var(--primary)]/60"
          >
            <MoreVertical className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* 2. Hero */}
      <section className="relative overflow-hidden rounded-[16px] border border-[var(--border)] bg-[var(--bg-elevated)] shadow-[var(--shadow-card)]">
        {backdropUrl ? (
          <div className="relative h-44 w-full overflow-hidden sm:h-64">
            <img
              src={backdropUrl}
              alt=""
              aria-hidden="true"
              fetchPriority="high"
              decoding="async"
              className="h-full w-full object-cover opacity-50"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[var(--bg-elevated)] via-[var(--bg-elevated)]/70 to-transparent" />
          </div>
        ) : null}

        <div
          className={`relative flex flex-col items-center gap-5 p-5 text-center sm:flex-row sm:items-end sm:p-7 sm:text-left ${
            backdropUrl ? '-mt-24 sm:-mt-28' : ''
          }`}
        >
          {/* Pôster 2:3 + badge circular Play YouTube */}
          <div className="relative shrink-0">
            <img
              src={getTmdbPosterUrl(detail.posterPath, 'w500')}
              alt={`Pôster de ${detail.title}`}
              decoding="async"
              className="h-60 w-40 rounded-[12px] border border-[var(--border)] object-cover shadow-2xl sm:h-64 sm:w-44"
            />
            {primaryTrailer ? (
              <button
                type="button"
                aria-label="Reproduzir trailer"
                onClick={() => setActiveVideo(primaryTrailer)}
                className="absolute -bottom-2 -right-2 inline-flex h-11 w-11 items-center justify-center rounded-full border-2 border-[var(--bg-elevated)] bg-[var(--primary)] text-[var(--primary-foreground)] shadow-lg transition-transform hover:scale-105 hover:bg-[var(--primary-hover)]"
              >
                <Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden="true" />
              </button>
            ) : null}
          </div>

          {/* Meta principal + Avaliações + Barra de 5 ações rápidas */}
          <div className="min-w-0 flex-1 space-y-3.5">
            <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
              <Badge variant="primary">{detail.type === 'MOVIE' ? 'Filme' : 'Série'}</Badge>
              <BrAgeBadge age={detail.effectiveBrAge} />
              {userState?.isWatched && userState.liked === true ? (
                <Badge variant="success" className="gap-1">
                  <ThumbsUp className="h-3 w-3" aria-hidden="true" />
                  Gostei
                </Badge>
              ) : userState?.isWatched && userState.liked === false ? (
                <Badge variant="danger" className="gap-1">
                  <ThumbsDown className="h-3 w-3" aria-hidden="true" />
                  Não gostei
                </Badge>
              ) : null}
            </div>

            <div>
              <h1 className="font-display text-3xl font-semibold tracking-[-0.02em] text-[var(--text)] sm:text-4xl lg:text-5xl">
                {detail.title}
              </h1>

              <div className="mt-2 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs text-[var(--text-muted)] sm:justify-start sm:text-sm">
                {detail.releaseYear ? <span>{detail.releaseYear}</span> : null}
                {formattedRuntime ? (
                  <>
                    <span aria-hidden="true">•</span>
                    <span>
                      {detail.type === 'SERIES' ? `${formattedRuntime}/ep` : formattedRuntime}
                    </span>
                  </>
                ) : null}
                {detail.series?.numberOfSeasons ? (
                  <>
                    <span aria-hidden="true">•</span>
                    <span>{detail.series.numberOfSeasons} temp.</span>
                  </>
                ) : null}
                <span aria-hidden="true">•</span>
                <span>{localizedStatus}</span>
                <button
                  type="button"
                  aria-label="Ir para informações"
                  title="Ver informações técnicas"
                  onClick={() => scrollToSection('sec-informacoes')}
                  className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)] transition-colors hover:border-[var(--primary)] hover:text-[var(--primary)]"
                >
                  <Info className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Faixa de avaliações agregadas clicável -> RatingsBreakdownModal */}
            <div className="flex justify-center sm:justify-start">
              <ExternalRatingsStrip
                externalRatings={externalRatings}
                loading={externalRatingsLoading}
                tmdbRating={detail.tmdbRating}
                imdbRating={detail.imdbRating}
                traktRating={detail.traktRating}
                onClick={() => setRatingsModalOpen(true)}
              />
            </div>

            {/* Botões Assistir (Claquet TV+) e Trailer */}
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1 sm:justify-start">
              <Link
                href={`/stream/${detail.id}`}
                className="inline-flex h-10 items-center gap-2 rounded-[10px] bg-[var(--primary)] px-4 text-xs font-bold text-[var(--primary-foreground)] shadow transition-colors hover:bg-[var(--primary-hover)]"
              >
                <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                Assistir no Claquet TV+
              </Link>
              <button
                type="button"
                disabled={sendingToTv}
                onClick={async () => {
                  setSendingToTv(true);
                  try {
                    await apiRequest('/auth/tv-remote/command', {
                      method: 'POST',
                      body: {
                        action: 'PLAY_TITLE',
                        contentId: detail.id,
                        mediaType: detail.type,
                      },
                    });
                    setRemoteModalOpen(true);
                  } catch {
                    setRemoteModalOpen(true);
                  } finally {
                    setSendingToTv(false);
                  }
                }}
                className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)] px-4 text-xs font-semibold text-[var(--text)] transition-colors hover:border-[var(--primary)] disabled:opacity-50"
              >
                <Tv className="h-4 w-4" aria-hidden="true" />
                {sendingToTv ? 'Enviando...' : 'Abrir na TV'}
              </button>
              {primaryTrailer ? (
                <button
                  type="button"
                  onClick={() => setActiveVideo(primaryTrailer)}
                  className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)] px-4 text-xs font-semibold text-[var(--text)] transition-colors hover:border-[var(--primary)]"
                >
                  <Film className="h-4 w-4" aria-hidden="true" />
                  Assistir trailer
                </button>
              ) : null}
            </div>

            {/* Barra de 5 ações rápidas compactas */}
            <div className="grid grid-cols-3 gap-2 pt-1 sm:max-w-lg sm:grid-cols-5">
              <button
                type="button"
                disabled={savingUserState || (isUnreleased && !userState?.isWatched)}
                onClick={() => void handleToggleWatched()}
                className={`flex flex-col items-center justify-center gap-1 rounded-[10px] border px-2 py-2.5 text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                  userState?.isWatched
                    ? 'border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--success-text)]'
                    : 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text)] hover:border-[var(--primary)]'
                }`}
              >
                {userState?.isWatched ? (
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Plus className="h-4 w-4" aria-hidden="true" />
                )}
                <span className="truncate max-w-full">
                  {userState?.isWatched
                    ? 'Assistido'
                    : isUnreleased
                      ? 'Em breve'
                      : 'Marcar assistido'}
                </span>
              </button>

              <button
                type="button"
                disabled={savingUserState}
                aria-pressed={Boolean(userState?.inWishlist)}
                onClick={() => {
                  if (!isAuthenticated) {
                    router.push('/login');
                    return;
                  }
                  void handleUpdateLibrary(
                    { inWishlist: !userState?.inWishlist },
                    userState?.inWishlist ? 'Removido da Watchlist.' : 'Adicionado à Watchlist.',
                  );
                }}
                className={`flex touch-manipulation flex-col items-center justify-center gap-1 rounded-[10px] border px-2 py-2.5 text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                  userState?.inWishlist
                    ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--primary)]'
                    : 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text)] hover:border-[var(--primary)]'
                }`}
              >
                <Bookmark
                  className={`h-4 w-4 ${userState?.inWishlist ? 'fill-current' : ''}`}
                  aria-hidden="true"
                />
                <span className="truncate max-w-full">Watchlist</span>
              </button>

              <button
                type="button"
                disabled={savingUserState}
                aria-pressed={Boolean(userState?.isFavorite)}
                onClick={() => {
                  if (!isAuthenticated) {
                    router.push('/login');
                    return;
                  }
                  void handleUpdateLibrary(
                    { isFavorite: !userState?.isFavorite },
                    userState?.isFavorite ? 'Removido dos Favoritos.' : 'Adicionado aos Favoritos.',
                  );
                }}
                className={`flex touch-manipulation flex-col items-center justify-center gap-1 rounded-[10px] border px-2 py-2.5 text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                  userState?.isFavorite
                    ? 'border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger-text)]'
                    : 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text)] hover:border-[var(--primary)]'
                }`}
              >
                <Heart
                  className={`h-4 w-4 ${userState?.isFavorite ? 'fill-current' : ''}`}
                  aria-hidden="true"
                />
                <span className="truncate max-w-full">Favorito</span>
              </button>

              <button
                type="button"
                onClick={() => setRatingsModalOpen(true)}
                className={`flex touch-manipulation flex-col items-center justify-center gap-1 rounded-[10px] border px-2 py-2.5 text-[11px] font-semibold transition-colors ${
                  userState?.rating
                    ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--primary)]'
                    : 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text)] hover:border-[var(--primary)]'
                }`}
              >
                <Star
                  className={`h-4 w-4 ${userState?.rating ? 'fill-[var(--star)] text-[var(--star)]' : ''}`}
                  aria-hidden="true"
                />
                <span className="truncate max-w-full">
                  {userState?.rating ? `${userState.rating}/6` : 'Avaliar'}
                </span>
              </button>

              <button
                type="button"
                aria-label="Abrir menu de ações rápidas"
                onClick={() => setQuickActionsTarget(detail)}
                className="flex touch-manipulation flex-col items-center justify-center gap-1 rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)] px-2 py-2.5 text-[11px] font-semibold text-[var(--text)] transition-colors hover:border-[var(--primary)]"
              >
                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                <span className="truncate max-w-full">Mais</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {error ? <AlertBanner variant="error" message={error} /> : null}
      {feedback ? <AlertBanner variant="success" message={feedback} /> : null}

      {/* 3. Tagline + Sinopse expansível + Chips de Gênero */}
      <Card className="space-y-4">
        {detail.tagline ? (
          <p className="font-display text-lg italic text-[var(--primary)]">
            &ldquo;{detail.tagline}&rdquo;
          </p>
        ) : null}

        <div className="space-y-2">
          <p className="text-sm leading-relaxed text-[var(--text)]">
            {isLongOverview && !synopsisExpanded
              ? `${overview.slice(0, 240).trimEnd()}...`
              : overview}
          </p>
          {isLongOverview ? (
            <button
              type="button"
              onClick={() => setSynopsisExpanded((prev) => !prev)}
              className="text-xs font-bold uppercase tracking-wider text-[var(--primary)] hover:underline"
            >
              {synopsisExpanded ? 'MENOS' : 'MAIS'}
            </button>
          ) : null}
        </div>

        {detail.genres?.length > 0 ? (
          <div className="flex flex-wrap gap-2 pt-1">
            {detail.genres.map((g) => (
              <Link
                key={g.id}
                href={`/busca?genreIds=${g.id}`}
                className="inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-1 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--primary)] hover:text-[var(--primary)]"
              >
                {g.name}
              </Link>
            ))}
          </div>
        ) : null}
      </Card>

      {/* 4. Painel enxuto "Sua avaliação, nota pessoal e sessões" */}
      {isAuthenticated ? (
        <Card id="sec-avaliacao" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[var(--text)]">
                Sua avaliação, nota pessoal e sessões
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                {effectiveRating !== null
                  ? `Nota efetiva: ${effectiveRating.toFixed(1)}/${MAX_RATING_BUCKETS}`
                  : 'Sem avaliação registrada'}
                {(detail.sessions?.length ?? 0) > 0
                  ? ` · ${detail.sessions.length} ${detail.sessions.length === 1 ? 'sessão' : 'sessões'}`
                  : ''}
              </p>
            </div>
            <button
              type="button"
              aria-expanded={reviewPanelExpanded}
              onClick={() => setReviewPanelExpanded((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-1.5 text-xs font-semibold text-[var(--text)] hover:border-[var(--primary)]/50"
            >
              {reviewPanelExpanded ? (
                <>
                  <span>Recolher</span>
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                </>
              ) : (
                <>
                  <span>Expandir</span>
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                </>
              )}
            </button>
          </div>

          {reviewPanelExpanded ? (
            <div className="grid gap-5 border-t border-[var(--border-subtle)] pt-4 lg:grid-cols-2">
              {/* Coluna esquerda: reação, baldes, observação, coleções & alerta */}
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium text-[var(--text-muted)]">Reação:</span>
                    <button
                      type="button"
                      disabled={savingUserState || isUnreleased}
                      aria-pressed={userState?.liked === true}
                      onClick={() => void handleReact(true)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50 ${
                        userState?.liked === true
                          ? 'border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--success-text)]'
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
                          ? 'border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger-text)]'
                          : 'border-[var(--border)] text-[var(--text-muted)]'
                      }`}
                    >
                      <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
                      Não gostei
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      variant="secondary"
                      disabled={savingUserState}
                      onClick={() => void handleOpenCollectionModal()}
                      className="px-2.5 py-1.5 text-xs"
                    >
                      <FolderHeart className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
                      Adicionar à coleção
                    </Button>
                    {isUnreleased ? (
                      <Button
                        variant={detail.releaseAlertActive ? 'primary' : 'secondary'}
                        aria-pressed={Boolean(detail.releaseAlertActive)}
                        disabled={togglingReleaseAlert}
                        onClick={() => void handleToggleReleaseAlert()}
                        className="px-2.5 py-1.5 text-xs"
                      >
                        {detail.releaseAlertActive ? (
                          <BellRing className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        {detail.releaseAlertActive ? 'Alerta ativo' : 'Alerta de lançamento'}
                      </Button>
                    ) : null}
                  </div>
                </div>

                <div className="space-y-3 rounded-[10px] border border-[var(--border)] bg-[var(--bg)] p-3.5">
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
                      <strong className="text-[var(--primary)]">
                        {effectiveRating !== null
                          ? `${effectiveRating.toFixed(1)}/${MAX_RATING_BUCKETS}`
                          : 'Sem nota'}
                      </strong>
                    </span>
                  </div>
                </div>

                <div className="space-y-2">
                  <label htmlFor="content-general-note" className="block text-xs font-semibold text-[var(--text)]">
                    Observação geral
                  </label>
                  <textarea
                    id="content-general-note"
                    rows={2}
                    value={generalNote}
                    onChange={(event) => setGeneralNote(event.target.value)}
                    placeholder="Suas impressões gerais sobre este título..."
                    className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--text)] placeholder:text-[var(--text-muted)]/70"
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
                      className="px-3 py-1.5 text-xs"
                    >
                      Salvar observação
                    </Button>
                  </div>
                </div>
              </div>

              {/* Coluna direita: Sessões de visualização */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[var(--text)]">Sessões de visualização</h3>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Registre datas assistidas, sessões em aberto ou notas por sessão.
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
                    className="space-y-3 rounded-[10px] border border-[var(--border)] bg-[var(--bg)] p-3.5"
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
                  <p className="rounded-[10px] border border-dashed border-[var(--border)] p-4 text-center text-xs text-[var(--text-muted)]">
                    Nenhuma sessão registrada ainda.
                  </p>
                ) : (
                  <ul className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
                    {detail.sessions.map((session) => (
                      <li
                        key={session.id}
                        className="rounded-[10px] border border-[var(--border)] bg-[var(--bg)] p-3"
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
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge variant={session.status === 'OPEN' ? 'primary' : 'success'}>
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
                                {confirmDeleteSessionId === session.id ? (
                                  <div className="inline-flex items-center gap-1 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2 py-1 text-[11px]">
                                    <span className="font-semibold text-[var(--danger-text)]">
                                      Excluir?
                                    </span>
                                    <button
                                      type="button"
                                      disabled={savingSession}
                                      onClick={() => {
                                        setConfirmDeleteSessionId(null);
                                        void handleDeleteSession(session.id);
                                      }}
                                      className="rounded px-1.5 py-0.5 font-bold text-[var(--danger-text)] underline hover:opacity-80"
                                    >
                                      Sim
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteSessionId(null)}
                                      className="rounded px-1.5 py-0.5 text-[var(--text-muted)] hover:text-[var(--text)]"
                                    >
                                      Não
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    aria-label="Excluir sessão"
                                    disabled={savingSession}
                                    onClick={() => setConfirmDeleteSessionId(session.id)}
                                    className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)]"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                )}
                              </div>
                            </div>

                            {session.rating ? (
                              <PopcornRating size="sm" value={session.rating} readOnly />
                            ) : null}
                            {session.note ? (() => {
                              const epMatch = session.note.match(/^(T\d+E\d+)\s*(?:—\s*([^·]+?))?\s*(?:·\s*(.+))?$/);
                              if (epMatch) {
                                const [, epCode, epTitle, epPlatform] = epMatch;
                                return (
                                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)]">
                                    <Badge variant="primary">{epCode}</Badge>
                                    {epTitle ? (
                                      <span className="font-medium text-[var(--text)]">{epTitle.trim()}</span>
                                    ) : null}
                                    {epPlatform ? (
                                      <Badge variant="default">{epPlatform.trim()}</Badge>
                                    ) : null}
                                  </div>
                                );
                              }
                              return <p className="text-xs text-[var(--text-muted)]">{session.note}</p>;
                            })() : null}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ) : null}
        </Card>
      ) : (
        <Card className="flex flex-wrap items-center justify-between gap-4 py-4">
          <p className="text-sm text-[var(--text-muted)]">
            Entre na sua conta para adicionar às suas listas, avaliar em baldes e registrar sessões.
          </p>
          <Link
            href="/login"
            className="rounded-[10px] bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-[var(--primary-foreground)]"
          >
            Entrar
          </Link>
        </Card>
      )}

      {/* 5. Séries — Temporadas e Episódios */}
      {detail.type === 'SERIES' ? (
        <SeriesTrackerSection
          contentId={detail.id}
          isAuthenticated={isAuthenticated}
          backdropPath={detail.backdropPath}
          seasonRatings={detail.extendedMeta?.seasonRatings}
          onProgressUpdated={() => void loadContent(true)}
        />
      ) : null}

      {/* 6. Onde assistir (Watchmode BR) */}
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-bold text-[var(--text)]">Onde assistir (BR)</h2>
            <Badge variant="primary">Watchmode BR</Badge>
          </div>
          {latestCheckedAt ? (
            <span className="text-xs text-[var(--text-muted)]">
              Verificado em {new Date(latestCheckedAt).toLocaleDateString('pt-BR')}
            </span>
          ) : null}
        </div>

        {brProviders.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)]">
            Nenhum provedor de streaming informado no catálogo para o Brasil no momento.
          </p>
        ) : (
          <>
            <div className="flex gap-3 overflow-x-auto pb-2 snap-x">
              {[...brProviders]
                .sort((a, b) => Number(userProviderIds.has(b.providerId)) - Number(userProviderIds.has(a.providerId)))
                .map((p) => {
                const isUserProvider = userProviderIds.has(p.providerId);
                const logoUrl = getProviderLogoUrl(p.logoPath) ?? getTmdbLogoUrl(p.logoPath, 'w92');
                const priceLabel =
                  typeof p.price === 'number' && p.price > 0
                    ? `R$ ${p.price.toFixed(2).replace('.', ',')}`
                    : null;
                const inner = (
                  <>
                    <div className="flex items-center gap-2.5">
                      {logoUrl ? (
                        <img
                          src={logoUrl}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          className="h-9 w-9 shrink-0 rounded-[8px] border border-[var(--border)] object-cover"
                        />
                      ) : (
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] text-xs font-bold text-[var(--text-muted)]">
                          {p.providerName.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-[var(--text)]">
                          {p.providerName}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {PROVIDER_KIND_LABELS[p.kind]}
                        </p>
                      </div>
                    </div>

                    <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {isUserProvider ? (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-400 border border-emerald-500/30">
                            Seu streaming
                          </span>
                        ) : null}
                        {p.format ? (
                          <span className="rounded bg-[var(--bg-muted)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-muted)]">
                            {p.format}
                          </span>
                        ) : null}
                        {priceLabel ? (
                          <span className="font-semibold text-[var(--primary)]">{priceLabel}</span>
                        ) : null}
                      </div>
                      {p.webUrl ? (
                        <ExternalLink className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
                      ) : null}
                    </div>
                  </>
                );

                const cardBorderClass = isUserProvider
                  ? 'border-emerald-500/50 bg-emerald-500/[0.06]'
                  : 'border-[var(--border)] bg-[var(--bg)]';

                const safeWebUrl =
                  p.webUrl && /^https?:\/\//i.test(p.webUrl.trim()) ? p.webUrl.trim() : null;
                if (safeWebUrl) {
                  return (
                    <a
                      key={`${p.kind}-${p.providerId}`}
                      href={safeWebUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={`Assistir em ${p.providerName}`}
                      className={`w-44 shrink-0 snap-start rounded-[12px] border p-3 transition-colors hover:border-[var(--primary)]/60 hover:bg-[var(--bg-hover)] ${cardBorderClass}`}
                    >
                      {inner}
                    </a>
                  );
                }

                return (
                  <div
                    key={`${p.kind}-${p.providerId}`}
                    className={`w-44 shrink-0 snap-start rounded-[12px] border p-3 ${cardBorderClass}`}
                  >
                    {inner}
                  </div>
                );
              })}
            </div>

            {directWatchProviders.length > 0 ? (
              <div className="flex flex-wrap gap-2 pt-1">
                {directWatchProviders.slice(0, 4).map((p) => {
                  const safeQuickUrl =
                    p.webUrl && /^https?:\/\//i.test(p.webUrl.trim()) ? p.webUrl.trim() : null;
                  if (!safeQuickUrl) return null;
                  return (
                    <button
                      key={`quick-${p.providerId}`}
                      type="button"
                      onClick={() => {
                        if (typeof window !== 'undefined') {
                          window.open(safeQuickUrl, '_blank', 'noopener,noreferrer');
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-1.5 text-xs font-semibold text-[var(--text)] transition-colors hover:border-[var(--primary)] hover:text-[var(--primary)]"
                    >
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      Abrir em {p.providerName}
                    </button>
                  );
                })}
              </div>
            ) : null}

            <p className="text-[11px] text-[var(--text-muted)]">
              Disponibilidade regional verificada via Watchmode BR; preços e catálogos podem variar por assinatura.
            </p>
          </>
        )}
      </Card>

      {/* 7. Trailers e vídeos */}
      {youtubeVideos.length > 0 ? (
        <Card className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-[var(--text)]">
              Trailers e vídeos ({youtubeVideos.length})
            </h2>
          </div>

          <div className="flex gap-3.5 overflow-x-auto pb-2 snap-x">
            {youtubeVideos.map((video) => {
              const thumbUrl = `https://img.youtube.com/vi/${encodeURIComponent(video.key)}/hqdefault.jpg`;
              const kindLabel =
                (video.kind && VIDEO_KIND_LABELS[video.kind.toLowerCase()]) ||
                video.kind ||
                'Vídeo';
              return (
                <button
                  key={`${video.site}-${video.key}`}
                  type="button"
                  onClick={() => setActiveVideo(video)}
                  className="group w-64 shrink-0 snap-start overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--bg)] text-left transition-colors hover:border-[var(--primary)]/60 sm:w-72"
                >
                  <div className="relative aspect-video w-full overflow-hidden bg-[var(--bg-muted)]">
                    <img
                      src={thumbUrl}
                      alt={video.name ?? kindLabel}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 flex items-center justify-center bg-black/25 transition-colors group-hover:bg-black/40">
                      <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[var(--primary)] text-[var(--primary-foreground)] shadow-lg">
                        <Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden="true" />
                      </span>
                    </div>
                  </div>
                  <div className="space-y-1 p-3">
                    <Badge>{kindLabel}</Badge>
                    <p className="line-clamp-1 text-xs font-semibold text-[var(--text)]">
                      {video.name ?? `${kindLabel} de ${detail.title}`}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </Card>
      ) : null}

      {/* 8. Elenco & Equipe + Equipe em destaque */}
      {(topCast.length > 0 || featuredCrew.length > 0) ? (
        <Card className="space-y-6">
          {topCast.length > 0 ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-[var(--text)]">Elenco &amp; Equipe</h2>
                <button
                  type="button"
                  onClick={() => setAllCastModalOpen(true)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--primary)] hover:underline"
                >
                  Ver tudo
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              <div className="flex gap-4 overflow-x-auto pb-2 snap-x">
                {topCast.map((actor) => {
                  const profileUrl = getTmdbProfileUrl(actor.profilePath, 'w185');
                  return (
                    <button
                      key={`${actor.personId}-${actor.character ?? ''}`}
                      type="button"
                      onClick={() => setSelectedPerson({ id: actor.personId, name: actor.name })}
                      className="group flex w-24 shrink-0 snap-start flex-col items-center text-center"
                    >
                      <div className="h-20 w-20 overflow-hidden rounded-full border-2 border-[var(--border)] bg-[var(--bg-muted)] transition-colors group-hover:border-[var(--primary)]">
                        {profileUrl ? (
                          <img
                            src={profileUrl}
                            alt={actor.name}
                            loading="lazy"
                            decoding="async"
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[var(--text-muted)]">
                            <User className="h-7 w-7" aria-hidden="true" />
                          </div>
                        )}
                      </div>
                      <p className="mt-2 line-clamp-1 w-full text-xs font-semibold text-[var(--text)] group-hover:text-[var(--primary)]">
                        {actor.name}
                      </p>
                      {actor.character ? (
                        <p className="line-clamp-1 w-full text-[11px] text-[var(--text-muted)]">
                          {actor.character}
                        </p>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {featuredCrew.length > 0 ? (
            <div className="space-y-3 border-t border-[var(--border-subtle)] pt-4">
              <h3 className="text-sm font-bold text-[var(--text)]">Equipe em destaque</h3>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {featuredCrew.map((member) => {
                  const profileUrl = getTmdbProfileUrl(member.profilePath, 'w185');
                  const roleLabel = CREW_ROLE_LABELS[member.role] ?? member.role;
                  return (
                    <button
                      key={`${member.personId}-${member.role}`}
                      type="button"
                      onClick={() => setSelectedPerson({ id: member.personId, name: member.name })}
                      className="flex items-center gap-3 rounded-[10px] border border-[var(--border)] bg-[var(--bg)] p-2.5 text-left transition-colors hover:border-[var(--primary)]/60"
                    >
                      <div className="h-10 w-10 shrink-0 overflow-hidden rounded-full border border-[var(--border)] bg-[var(--bg-muted)]">
                        {profileUrl ? (
                          <img
                            src={profileUrl}
                            alt={member.name}
                            loading="lazy"
                            decoding="async"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[var(--text-muted)]">
                            <User className="h-4 w-4" aria-hidden="true" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-[var(--text)]">
                          {member.name}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)]">{roleLabel}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </Card>
      ) : null}

      {/* Resenhas da Comunidade (anti-spoiler) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-[24px] font-medium text-[var(--text)]">
              Resenhas da Comunidade
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              {reviewsData
                ? `${reviewsData.summary.count} resenha(s)${
                    reviewsData.summary.averageRating !== null
                      ? ` · Média ${reviewsData.summary.averageRating}/6`
                      : ''
                  }`
                : 'Opiniões de quem já assistiu'}
            </p>
          </div>
        </div>

        {isAuthenticated ? (
          <Card className="p-4">
            <form
              className="space-y-3"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!reviewBody.trim() || !Number.isFinite(contentId)) return;
                setSavingReview(true);
                try {
                  await upsertTitleReview(contentId, {
                    rating: reviewRating,
                    body: reviewBody.trim(),
                    hasSpoiler: reviewHasSpoiler,
                  });
                  const refreshed = await getTitleReviews(contentId);
                  setReviewsData(refreshed);
                  setReviewBody('');
                  setReviewHasSpoiler(false);
                } finally {
                  setSavingReview(false);
                }
              }}
            >
              <div className="flex flex-wrap items-center gap-3">
                <label className="text-xs text-[var(--text-muted)]">
                  Nota (1–6):{' '}
                  <select
                    value={reviewRating}
                    onChange={(e) => setReviewRating(Number(e.target.value))}
                    className="ml-1 rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs text-[var(--text)]"
                  >
                    {[6, 5, 4, 3, 2, 1].map((n) => (
                      <option key={n} value={n}>
                        {n}/6
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-2 text-xs text-[var(--text)]">
                  <input
                    type="checkbox"
                    checked={reviewHasSpoiler}
                    onChange={(e) => setReviewHasSpoiler(e.target.checked)}
                  />
                  Contém spoiler
                </label>
              </div>
              <textarea
                rows={2}
                value={reviewBody}
                onChange={(e) => setReviewBody(e.target.value)}
                placeholder="Escreva sua resenha sobre este título..."
                className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] p-2.5 text-sm text-[var(--text)]"
              />
              <Button type="submit" className="px-3 py-1.5 text-xs" disabled={savingReview || reviewBody.trim().length < 2}>
                {savingReview ? 'Publicando...' : 'Publicar resenha'}
              </Button>
            </form>
          </Card>
        ) : null}

        <div className="space-y-3">
          {reviewsData && reviewsData.items.length > 0 ? (
            reviewsData.items.map((rev) => {
              const shouldBlur =
                rev.hasSpoiler &&
                !reviewsData.viewerHasWatched &&
                !revealedSpoilers[rev.id];
              return (
                <Card key={rev.id} className="space-y-2 p-4">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[var(--text)]">
                      {rev.user?.displayName || (rev.user?.username ? `@${rev.user.username}` : rev.username || 'Usuário')}
                    </span>
                    <div className="flex items-center gap-2">
                      {rev.rating ? <Badge>{rev.rating}/6</Badge> : null}
                      {rev.hasSpoiler ? <Badge>Spoiler</Badge> : null}
                    </div>
                  </div>
                  <p
                    className={`text-sm text-[var(--text-muted)] ${
                      shouldBlur ? 'select-none blur-sm' : ''
                    }`}
                  >
                    {rev.body}
                  </p>
                  {shouldBlur ? (
                    <Button
                      variant="secondary"
                      className="px-3 py-1.5 text-xs"
                      onClick={() =>
                        setRevealedSpoilers((prev) => ({ ...prev, [rev.id]: true }))
                      }
                    >
                      Revelar spoiler
                    </Button>
                  ) : null}
                </Card>
              );
            })
          ) : (
            <Card className="p-4 text-xs text-[var(--text-muted)]">
              Nenhuma resenha publicada ainda.
            </Card>
          )}
        </div>
      </section>

      {/* 9. Relacionados & Coleção da Franquia */}
      {(relatedLoading || related.length > 0 || detail.extendedMeta?.collection) ? (
        <section className="space-y-6">
          {detail.extendedMeta?.collection ? (
            <Card className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <img
                  src={getTmdbPosterUrl(detail.extendedMeta.collection.posterPath, 'w342')}
                  alt={detail.extendedMeta.collection.name}
                  loading="lazy"
                  decoding="async"
                  className="h-20 w-14 shrink-0 rounded-[8px] border border-[var(--border)] object-cover"
                />
                <div className="space-y-1">
                  <p className="eyebrow">Franquia / Coleção</p>
                  <h2 className="text-base font-bold text-[var(--text)]">
                    {detail.extendedMeta.collection.name}
                  </h2>
                </div>
              </div>
              <Link
                href={`/busca?q=${encodeURIComponent(detail.extendedMeta.collection.name)}`}
                className="inline-flex items-center gap-1.5 rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)] px-3.5 py-2 text-xs font-semibold text-[var(--text)] transition-colors hover:border-[var(--primary)] hover:text-[var(--primary)]"
              >
                Explorar coleção
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </Card>
          ) : null}

          {relatedLoading && related.length === 0 ? (
            <div className="space-y-3" aria-label="Carregando relacionados">
              <h2 className="text-lg font-bold text-[var(--text)]">Relacionados</h2>
              <div className="flex gap-3.5 overflow-x-auto pb-2">
                {[1, 2, 3, 4].map((idx) => (
                  <div
                    key={idx}
                    className="h-56 w-36 shrink-0 animate-pulse rounded-[12px] border border-[var(--border)] bg-[var(--bg-muted)] sm:w-40"
                  />
                ))}
              </div>
            </div>
          ) : related.length > 0 ? (
            <div className="space-y-3">
              <h2 className="text-lg font-bold text-[var(--text)]">Relacionados</h2>
              <div className="flex gap-3.5 overflow-x-auto pb-2 snap-x">
                {related.map((item) => (
                  <PosterCard
                    key={item.id}
                    item={item}
                    onQuickActions={(selected) => setQuickActionsTarget(selected)}
                    className="w-36 shrink-0 snap-start sm:w-40"
                  />
                ))}
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* 10. Mídia (Pôsteres & Planos de fundo) */}
      {hasMediaGallery && mediaSummary ? (
        <Card className="space-y-4">
          <h2 className="text-lg font-bold text-[var(--text)]">Mídia</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setMediaGalleryTab('posters')}
              className="flex items-center gap-3.5 rounded-[12px] border border-[var(--border)] bg-[var(--bg)] p-3 text-left transition-colors hover:border-[var(--primary)]/60"
            >
              <img
                src={getTmdbPosterUrl(mediaSummary.samplePosters[0] ?? detail.posterPath, 'w342')}
                alt="Prévia de pôsteres"
                loading="lazy"
                decoding="async"
                className="h-16 w-11 shrink-0 rounded-[6px] border border-[var(--border)] object-cover"
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-[var(--text)]">
                  {mediaSummary.postersCount}{' '}
                  {mediaSummary.postersCount === 1 ? 'pôster' : 'pôsteres'}
                </p>
                <p className="text-xs text-[var(--text-muted)]">Ver galeria de pôsteres</p>
              </div>
              <ImageIcon className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setMediaGalleryTab('backdrops')}
              className="flex items-center gap-3.5 rounded-[12px] border border-[var(--border)] bg-[var(--bg)] p-3 text-left transition-colors hover:border-[var(--primary)]/60"
            >
              {mediaSummary.sampleBackdrops[0] ?? detail.backdropPath ? (
                <img
                  src={
                    getTmdbBackdropUrl(
                      mediaSummary.sampleBackdrops[0] ?? detail.backdropPath,
                      'w780',
                    )!
                  }
                  alt="Prévia de planos de fundo"
                  loading="lazy"
                  decoding="async"
                  className="h-14 w-24 shrink-0 rounded-[6px] border border-[var(--border)] object-cover"
                />
              ) : (
                <div className="flex h-14 w-24 shrink-0 items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)]">
                  <ImageIcon className="h-5 w-5" aria-hidden="true" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-[var(--text)]">
                  {mediaSummary.backdropsCount}{' '}
                  {mediaSummary.backdropsCount === 1 ? 'plano de fundo' : 'planos de fundo'}
                </p>
                <p className="text-xs text-[var(--text-muted)]">Ver galeria de planos de fundo</p>
              </div>
              <ImageIcon className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
            </button>
          </div>
        </Card>
      ) : null}

      {/* 11. Informações (#sec-informacoes) */}
      <Card id="sec-informacoes" className="space-y-5">
        <h2 className="text-lg font-bold text-[var(--text)]">Informações</h2>

        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 border-b border-[var(--border-subtle)] pb-5 text-xs sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-0.5">
            <dt className="text-[var(--text-muted)]">Status</dt>
            <dd className="font-semibold text-[var(--text)]">{localizedStatus}</dd>
          </div>

          {detail.type === 'MOVIE' && detail.releaseDate ? (
            <div className="space-y-0.5">
              <dt className="text-[var(--text-muted)]">Data de lançamento</dt>
              <dd className="font-semibold text-[var(--text)]">
                {formatPtBrDate(detail.releaseDate)}
              </dd>
            </div>
          ) : null}

          {detail.type === 'SERIES' && detail.releaseDate ? (
            <div className="space-y-0.5">
              <dt className="text-[var(--text-muted)]">Primeira exibição</dt>
              <dd className="font-semibold text-[var(--text)]">
                {formatPtBrDate(detail.releaseDate)}
              </dd>
            </div>
          ) : null}

          {detail.type === 'SERIES' && detail.series?.lastAirDate ? (
            <div className="space-y-0.5">
              <dt className="text-[var(--text-muted)]">Última exibição</dt>
              <dd className="font-semibold text-[var(--text)]">
                {formatPtBrDate(detail.series.lastAirDate)}
              </dd>
            </div>
          ) : null}

          {formattedRuntime ? (
            <div className="space-y-0.5">
              <dt className="text-[var(--text-muted)]">
                {detail.type === 'SERIES' ? 'Duração do episódio' : 'Duração'}
              </dt>
              <dd className="font-semibold text-[var(--text)]">{formattedRuntime}</dd>
            </div>
          ) : null}

          {detail.type === 'SERIES' && totalSeriesDuration ? (
            <div className="space-y-0.5">
              <dt className="text-[var(--text-muted)]">Duração total</dt>
              <dd className="font-semibold text-[var(--text)]">{totalSeriesDuration}</dd>
            </div>
          ) : null}

          <div className="space-y-0.5">
            <dt className="text-[var(--text-muted)]">Classificação indicativa</dt>
            <dd className="pt-0.5">
              <BrAgeBadge age={detail.effectiveBrAge} showFullLabel />
            </dd>
          </div>

          {detail.type === 'SERIES' && detail.extendedMeta?.seriesType ? (
            <div className="space-y-0.5">
              <dt className="text-[var(--text-muted)]">Tipo de série</dt>
              <dd className="font-semibold text-[var(--text)]">
                {localizeSeriesType(detail.extendedMeta.seriesType)}
              </dd>
            </div>
          ) : null}

          {detail.originalLanguage ? (
            <div className="space-y-0.5">
              <dt className="text-[var(--text-muted)]">Idioma original</dt>
              <dd className="font-semibold text-[var(--text)]">
                {localizeLanguageName(detail.originalLanguage)}
              </dd>
            </div>
          ) : null}

          {detail.originalTitle ? (
            <div className="space-y-0.5">
              <dt className="text-[var(--text-muted)]">Título original</dt>
              <dd className="font-semibold text-[var(--text)]">{detail.originalTitle}</dd>
            </div>
          ) : null}

          {detail.originCountries && detail.originCountries.length > 0 ? (
            <div className="space-y-0.5">
              <dt className="text-[var(--text-muted)]">Países de origem</dt>
              <dd className="font-semibold text-[var(--text)]">
                {detail.originCountries.map(localizeCountryName).join(', ')}
              </dd>
            </div>
          ) : null}

          {budgetUsd ? (
            <div className="space-y-0.5">
              <dt className="text-[var(--text-muted)]">Orçamento</dt>
              <dd className="font-semibold text-[var(--text)]">{budgetUsd}</dd>
            </div>
          ) : null}

          {revenueUsd ? (
            <div className="space-y-0.5">
              <dt className="text-[var(--text-muted)]">Receita</dt>
              <dd className="font-semibold text-[var(--text)]">{revenueUsd}</dd>
            </div>
          ) : null}
        </dl>

        {/* Sub-blocos horizontais: Lançamentos por país, Classificações, Redes e Estúdios */}
        <div className="space-y-4">
          {detail.extendedMeta?.releases && detail.extendedMeta.releases.length > 0 ? (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Lançamentos por país
              </h3>
              <div className="flex gap-2.5 overflow-x-auto pb-1">
                {detail.extendedMeta.releases.map((rel, idx) => (
                  <div
                    key={`${rel.country}-${rel.type}-${idx}`}
                    className="shrink-0 rounded-[10px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs"
                  >
                    <p className="font-bold text-[var(--text)]">
                      {localizeCountryName(rel.country)} ({rel.country})
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {rel.type}
                      {rel.date ? ` · ${formatPtBrDate(rel.date)}` : ''}
                      {rel.certification ? ` · ${rel.certification}` : ''}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {detail.certifications?.length > 0 ? (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Classificações
              </h3>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {detail.certifications.map((cert) => (
                  <Badge key={`${cert.country}-${cert.certification}`} className="shrink-0">
                    {cert.country}: {cert.certification}
                    {cert.brEquivalentAge !== null
                      ? ` (BR: ${cert.brEquivalentAge === 0 ? 'L' : cert.brEquivalentAge})`
                      : ''}
                  </Badge>
                ))}
              </div>
            </div>
          ) : null}

          {detail.extendedMeta?.networks && detail.extendedMeta.networks.length > 0 ? (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Redes
              </h3>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {detail.extendedMeta.networks.map((net) => (
                  <Badge key={net.id} className="shrink-0 gap-1">
                    <Tv className="h-3 w-3" aria-hidden="true" />
                    {net.name}
                  </Badge>
                ))}
              </div>
            </div>
          ) : null}

          {detail.extendedMeta?.studios && detail.extendedMeta.studios.length > 0 ? (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Estúdios
              </h3>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {detail.extendedMeta.studios.map((studio) => (
                  <Badge key={studio.id} className="shrink-0 gap-1">
                    <Film className="h-3 w-3" aria-hidden="true" />
                    {studio.name}
                  </Badge>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </Card>

      {/* 12. Links externos */}
      <Card className="space-y-3">
        <h2 className="text-lg font-bold text-[var(--text)]">Links externos</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <a
            href={tmdbExternalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between gap-2 rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3.5 py-3 text-xs font-semibold text-[var(--text)] transition-colors hover:border-[var(--primary)]/60"
          >
            <span className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
              TMDB
            </span>
            <ExternalLink className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
          </a>

          {imdbExternalUrl ? (
            <a
              href={imdbExternalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between gap-2 rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3.5 py-3 text-xs font-semibold text-[var(--text)] transition-colors hover:border-[var(--primary)]/60"
            >
              <span className="flex items-center gap-2">
                <Star className="h-4 w-4 text-[var(--star)]" aria-hidden="true" />
                IMDb
              </span>
              <ExternalLink className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
            </a>
          ) : null}

          {traktExternalUrl ? (
            <a
              href={traktExternalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between gap-2 rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3.5 py-3 text-xs font-semibold text-[var(--text)] transition-colors hover:border-[var(--primary)]/60"
            >
              <span className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-[var(--danger-text)]" aria-hidden="true" />
                Trakt
              </span>
              <ExternalLink className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
            </a>
          ) : null}

          <a
            href={googleSearchUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between gap-2 rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3.5 py-3 text-xs font-semibold text-[var(--text)] transition-colors hover:border-[var(--primary)]/60"
          >
            <span className="flex items-center gap-2">
              <Search className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
              Pesquisar no Google
            </span>
            <ExternalLink className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
          </a>
        </div>
      </Card>

      {/* Modais auxiliares */}
      <RatingsBreakdownModal
        open={ratingsModalOpen}
        onClose={() => setRatingsModalOpen(false)}
        title={detail.title}
        tmdbRating={detail.tmdbRating}
        tmdbVoteCount={detail.tmdbVoteCount}
        imdbRating={detail.imdbRating}
        imdbVoteCount={detail.imdbVoteCount}
        traktRating={detail.traktRating}
        traktVotes={detail.traktVotes}
        externalRatings={externalRatings}
        loadingExternalRatings={externalRatingsLoading}
        userRating={userState?.rating}
        effectiveRating={effectiveRating}
        isAuthenticated={isAuthenticated}
        saving={savingUserState}
        onRate={async (next) => {
          await handleUpdateLibrary(
            { rating: next },
            next
              ? `Avaliação salva (${next}/${MAX_RATING_BUCKETS} baldes).`
              : 'Avaliação removida.',
          );
          setRatingsModalOpen(false);
        }}
        onOpenFullReview={() => {
          setReviewPanelExpanded(true);
          scrollToSection('sec-avaliacao');
        }}
      />

      <QuickActionsSheet
        open={Boolean(quickActionsTarget)}
        onClose={() => setQuickActionsTarget(null)}
        item={quickActionsTarget}
        isAuthenticated={isAuthenticated}
        onItemUpdated={(updated) => {
          if (updated.id === detail.id) {
            void loadContent(true);
          } else {
            setRelated((prev) =>
              prev.map((relItem) => (relItem.id === updated.id ? updated : relItem)),
            );
          }
        }}
        onHidden={(hiddenId) => {
          if (hiddenId === detail.id) {
            router.push('/descoberta');
          } else {
            setRelated((prev) => prev.filter((relItem) => relItem.id !== hiddenId));
          }
        }}
      />

      {/* Modal Player YouTube */}
      <Modal
        open={Boolean(activeVideo)}
        onClose={() => setActiveVideo(null)}
        title={activeVideo?.name ?? `Trailer · ${detail.title}`}
        maxWidthClass="max-w-3xl"
      >
        {activeVideo ? (
          <div className="space-y-3">
            <div className="aspect-video w-full overflow-hidden rounded-[10px] bg-black">
              <iframe
                title={activeVideo.name ?? `Vídeo de ${detail.title}`}
                src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(activeVideo.key)}?autoplay=1&hl=pt-BR&cc_lang_pref=pt`}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="h-full w-full"
              />
            </div>
            <div className="flex justify-end">
              <a
                href={`https://www.youtube.com/watch?v=${encodeURIComponent(activeVideo.key)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--primary)] hover:underline"
              >
                Abrir no YouTube
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Modal Lista completa de Elenco & Equipe */}
      <Modal
        open={allCastModalOpen}
        onClose={() => setAllCastModalOpen(false)}
        title="Elenco & Equipe completos"
        description={detail.title}
        maxWidthClass="max-w-2xl"
      >
        <div className="max-h-[65vh] divide-y divide-[var(--border-subtle)] overflow-y-auto">
          {fullCreditsList.map((member, idx) => {
            const profileUrl = getTmdbProfileUrl(member.profilePath, 'w185');
            const subtitle =
              member.role === 'ACTOR'
                ? member.character || 'Atuação'
                : CREW_ROLE_LABELS[member.role] || member.role;
            return (
              <button
                key={`${member.personId}-${member.role}-${idx}`}
                type="button"
                onClick={() => {
                  setAllCastModalOpen(false);
                  setSelectedPerson({ id: member.personId, name: member.name });
                }}
                className="flex w-full items-center gap-3 px-2 py-2.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
              >
                <div className="h-11 w-11 shrink-0 overflow-hidden rounded-full border border-[var(--border)] bg-[var(--bg-muted)]">
                  {profileUrl ? (
                    <img src={profileUrl} alt={member.name} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-[var(--text-muted)]">
                      <User className="h-5 w-5" aria-hidden="true" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-[var(--text)]">{member.name}</p>
                  <p className="truncate text-xs text-[var(--text-muted)]">{subtitle}</p>
                </div>
                <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </Modal>

      {/* Modal Galeria de Mídia */}
      <Modal
        open={mediaGalleryTab !== null}
        onClose={() => setMediaGalleryTab(null)}
        title="Galeria de mídia"
        description={detail.title}
        maxWidthClass="max-w-3xl"
      >
        {mediaSummary ? (
          <div className="space-y-4">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setMediaGalleryTab('posters')}
                className={`rounded-[8px] px-3 py-1.5 text-xs font-semibold transition-colors ${
                  mediaGalleryTab === 'posters'
                    ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                    : 'border border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)]'
                }`}
              >
                Pôsteres ({mediaSummary.postersCount})
              </button>
              <button
                type="button"
                onClick={() => setMediaGalleryTab('backdrops')}
                className={`rounded-[8px] px-3 py-1.5 text-xs font-semibold transition-colors ${
                  mediaGalleryTab === 'backdrops'
                    ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                    : 'border border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)]'
                }`}
              >
                Planos de fundo ({mediaSummary.backdropsCount})
              </button>
            </div>

            {mediaGalleryTab === 'posters' ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                {(mediaSummary.samplePosters.length > 0
                  ? mediaSummary.samplePosters
                  : detail.posterPath
                    ? [detail.posterPath]
                    : []
                ).map((path, i) => (
                  <img
                    key={`poster-${i}`}
                    src={getTmdbPosterUrl(path, 'w500')}
                    alt={`Pôster ${i + 1}`}
                    loading="lazy"
                    decoding="async"
                    className="aspect-[2/3] w-full rounded-[10px] border border-[var(--border)] object-cover"
                  />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {(mediaSummary.sampleBackdrops.length > 0
                  ? mediaSummary.sampleBackdrops
                  : detail.backdropPath
                    ? [detail.backdropPath]
                    : []
                ).map((path, i) => (
                  <img
                    key={`backdrop-${i}`}
                    src={getTmdbBackdropUrl(path, 'w780')!}
                    alt={`Plano de fundo ${i + 1}`}
                    loading="lazy"
                    decoding="async"
                    className="aspect-video w-full rounded-[10px] border border-[var(--border)] object-cover"
                  />
                ))}
              </div>
            )}
          </div>
        ) : null}
      </Modal>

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
        onClose={() => {
          setCollectionModalOpen(false);
          setCollectionModalError(null);
        }}
        title="Adicionar à coleção"
        description={`Escolha uma coleção existente para "${detail.title}" ou crie uma nova.`}
      >
        <div className="space-y-4">
          {collectionModalError ? <AlertBanner variant="error" message={collectionModalError} /> : null}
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

      <ClaquetRemoteModal
        open={remoteModalOpen}
        onClose={() => setRemoteModalOpen(false)}
        titleLabel={detail.title}
      />
    </div>
  );
}
