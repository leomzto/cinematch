'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Camera,
  Check,
  ChevronRight,
  Edit3,
  Film,
  Globe,
  ImagePlus,
  Loader2,
  Lock,
  Plus,
  Search,
  Settings,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Star,
  Tv,
  User as UserIcon,
  X,
} from 'lucide-react';
import { PosterCard, libraryItemToContentCard } from '@/components/content/PosterCard';
import { QuickActionsSheet } from '@/components/content/QuickActionsSheet';
import { AvatarPickerModal } from '@/components/profile/AvatarPickerModal';
import { CoverPickerModal, type CoverPickerSavePayload } from '@/components/profile/CoverPickerModal';
import { ShareProfileCardModal } from '@/components/profile/ShareProfileCardModal';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { PageHeader } from '@/components/ui/PageHeader';
import { Switch } from '@/components/ui/Switch';
import { useAuth } from '@/context/AuthContext';
import { resolveAvatarUrl } from '@/lib/native-avatars';
import {
  ApiError,
  checkUsernameAvailability,
  getCollections,
  getLibrary,
  getStatsOverview,
  getTmdbBackdropUrl,
  getTmdbPosterUrl,
  updateLibraryItem,
} from '@/lib/api';
import type {
  ContentCardDto,
  LibraryItemDto,
  StatsOverviewDto,
  UserSocialLinksDto,
} from '@/lib/types';

const USERNAME_REGEX = /^[a-z0-9_]{3,24}$/;
const BIO_MAX_LENGTH = 160;

function normalizeUsername(raw: string): string {
  return raw.replace(/^@+/, '').replace(/\s+/g, '').toLowerCase();
}

function formatWatchTime(totalMinutes: number): string {
  if (!totalMinutes || totalMinutes <= 0) return '0h';
  const totalHours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (totalHours >= 24) {
    const days = Math.floor(totalHours / 24);
    const remHours = totalHours % 24;
    return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
  }
  return mins > 0 ? `${totalHours}h ${mins}m` : `${totalHours}h`;
}

function normalizeSocialHref(platform: keyof UserSocialLinksDto, value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const cleanHandle = trimmed.replace(/^@+/, '');
  if (platform === 'instagram') return `https://instagram.com/${cleanHandle}`;
  if (platform === 'x') return `https://x.com/${cleanHandle}`;
  if (platform === 'letterboxd') return `https://letterboxd.com/${cleanHandle}`;
  return null;
}

export default function PerfilPage() {
  const { user, isAuthenticated, isLoading: authLoading, updateProfile } = useAuth();
  const [stats, setStats] = useState<StatsOverviewDto | null>(null);
  const [favorites, setFavorites] = useState<LibraryItemDto[]>([]);
  const [watchedSeries, setWatchedSeries] = useState<LibraryItemDto[]>([]);
  const [watchedMovies, setWatchedMovies] = useState<LibraryItemDto[]>([]);
  const [collectionsCount, setCollectionsCount] = useState<number>(0);

  const [avatarPickerOpen, setAvatarPickerOpen] = useState(false);
  const [coverPickerOpen, setCoverPickerOpen] = useState(false);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [shareCardOpen, setShareCardOpen] = useState(false);
  const [quickActionItem, setQuickActionItem] = useState<ContentCardDto | null>(null);

  const [editDisplayName, setEditDisplayName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editInstagram, setEditInstagram] = useState('');
  const [editX, setEditX] = useState('');
  const [editLetterboxd, setEditLetterboxd] = useState('');
  const [editWebsite, setEditWebsite] = useState('');
  const [editPrivateProfile, setEditPrivateProfile] = useState(false);
  const [editShareActivity, setEditShareActivity] = useState(true);

  const [usernameStatus, setUsernameStatus] = useState<
    'idle' | 'invalid' | 'checking' | 'available' | 'taken'
  >('idle');
  const [savingProfileEdit, setSavingProfileEdit] = useState(false);
  const [profileEditError, setProfileEditError] = useState<string | null>(null);

  const [savingMedia, setSavingMedia] = useState<'avatar' | 'cover' | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [mediaFeedback, setMediaFeedback] = useState<string | null>(null);

  // Modal de seleção dos "Quatro títulos"
  const [favPickerSlot, setFavPickerSlot] = useState<number | null>(null);
  const [likedCandidates, setLikedCandidates] = useState<LibraryItemDto[]>([]);
  const [loadingLiked, setLoadingLiked] = useState(false);
  const [favSearch, setFavSearch] = useState('');
  const [savingFavSlot, setSavingFavSlot] = useState(false);

  useEffect(() => {
    if (!editProfileOpen || !user) return;
    setEditDisplayName(user.displayName ?? '');
    setEditUsername(user.username ?? '');
    setEditBio(user.bio ?? '');
    setEditInstagram(user.socialLinks?.instagram ?? '');
    setEditX(user.socialLinks?.x ?? '');
    setEditLetterboxd(user.socialLinks?.letterboxd ?? '');
    setEditWebsite(user.socialLinks?.website ?? '');
    setEditPrivateProfile(Boolean(user.isPrivateProfile));
    setEditShareActivity(user.shareActivity ?? true);
    setUsernameStatus('idle');
    setProfileEditError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editProfileOpen]);

  const currentUsernameLower = (user?.username ?? '').toLowerCase();

  useEffect(() => {
    if (!editProfileOpen || !currentUsernameLower) return;
    const clean = normalizeUsername(editUsername);
    if (!clean) {
      setUsernameStatus('idle');
      return;
    }
    if (!USERNAME_REGEX.test(clean)) {
      setUsernameStatus('invalid');
      return;
    }
    if (clean === currentUsernameLower) {
      setUsernameStatus('available');
      return;
    }
    if (typeof checkUsernameAvailability !== 'function') {
      setUsernameStatus('idle');
      return;
    }
    let cancelled = false;
    setUsernameStatus('checking');
    const timer = window.setTimeout(async () => {
      try {
        const res = await checkUsernameAvailability(clean);
        if (!cancelled) {
          setUsernameStatus(res.available ? 'available' : 'taken');
        }
      } catch {
        if (!cancelled) setUsernameStatus('idle');
      }
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [editUsername, editProfileOpen, currentUsernameLower]);

  const loadProfileShowcase = useCallback(async () => {
    if (!isAuthenticated) return;
    const [statsRes, favRes, seriesRes, moviesRes, colsRes] = await Promise.all([
      typeof getStatsOverview === 'function' ? getStatsOverview().catch(() => null) : null,
      typeof getLibrary === 'function'
        ? getLibrary({ tab: 'favorites', page: 1, limit: 8 }).catch(() => null)
        : null,
      typeof getLibrary === 'function'
        ? getLibrary({ tab: 'watched', type: 'SERIES', page: 1, limit: 12 }).catch(() => null)
        : null,
      typeof getLibrary === 'function'
        ? getLibrary({ tab: 'watched', type: 'MOVIE', page: 1, limit: 12 }).catch(() => null)
        : null,
      typeof getCollections === 'function'
        ? getCollections({ includeDeleted: false }).catch(() => [])
        : [],
    ]);

    if (statsRes) setStats(statsRes);
    if (favRes?.items) {
      const uniqueFavs = favRes.items.filter(
        (item, idx, arr) => arr.findIndex((x) => x.content.id === item.content.id) === idx,
      );
      let ordered = uniqueFavs;
      if (typeof window !== 'undefined' && user?.id) {
        try {
          const savedRaw = window.localStorage.getItem(`cinematch:top4:${user.id}`);
          if (savedRaw) {
            const savedIds = JSON.parse(savedRaw) as number[];
            if (Array.isArray(savedIds) && savedIds.length > 0) {
              const byId = new Map(uniqueFavs.map((i) => [i.content.id, i]));
              const prioritized = savedIds
                .map((id) => byId.get(id))
                .filter((i): i is LibraryItemDto => Boolean(i));
              const rest = uniqueFavs.filter((i) => !savedIds.includes(i.content.id));
              ordered = [...prioritized, ...rest];
            }
          }
        } catch {
          // ignore localStorage errors
        }
      }
      setFavorites(ordered.slice(0, 4));
    }
    if (seriesRes?.items) {
      setWatchedSeries(seriesRes.items.filter((i) => i.content.type === 'SERIES'));
    }
    if (moviesRes?.items) {
      setWatchedMovies(moviesRes.items.filter((i) => i.content.type === 'MOVIE'));
    }
    if (Array.isArray(colsRes)) setCollectionsCount(colsRes.length);
  }, [isAuthenticated]);

  useEffect(() => {
    void loadProfileShowcase();
  }, [loadProfileShowcase]);

  const persistFavoritesOrder = useCallback(
    (nextList: LibraryItemDto[]) => {
      if (typeof window !== 'undefined' && user?.id) {
        try {
          window.localStorage.setItem(
            `cinematch:top4:${user.id}`,
            JSON.stringify(nextList.map((i) => i.content.id)),
          );
        } catch {
          // ignore
        }
      }
    },
    [user?.id],
  );

  async function openFavPicker(slotIndex: number) {
    setFavPickerSlot(slotIndex);
    setFavSearch('');
    setLoadingLiked(true);
    try {
      const res =
        typeof getLibrary === 'function'
          ? await getLibrary({ tab: 'watched', page: 1, limit: 100 }).catch(() => null)
          : null;
      const items = (res?.items ?? [])
        .filter((item) => item.liked === true || item.isFavorite || (item.rating ?? 0) >= 4)
        .filter(
          (item, idx, arr) => arr.findIndex((x) => x.content.id === item.content.id) === idx,
        );
      items.sort((a, b) => {
        const ra = a.rating ?? a.content.tmdbRating ?? -1;
        const rb = b.rating ?? b.content.tmdbRating ?? -1;
        if (rb !== ra) return rb - ra;
        return a.content.title.localeCompare(b.content.title, 'pt-BR');
      });
      setLikedCandidates(items);
    } finally {
      setLoadingLiked(false);
    }
  }

  async function handleSelectFavoriteForSlot(candidate: LibraryItemDto) {
    if (favPickerSlot === null) return;
    setSavingFavSlot(true);
    setMediaError(null);
    try {
      if (!candidate.isFavorite && typeof updateLibraryItem === 'function') {
        await updateLibraryItem(candidate.content.id, { isFavorite: true });
      }
      const next = [...favorites];
      const existingIdx = next.findIndex((i) => i.content.id === candidate.content.id);
      if (existingIdx !== -1) {
        next.splice(existingIdx, 1);
      }
      const updatedCandidate: LibraryItemDto = { ...candidate, isFavorite: true };
      if (favPickerSlot < next.length) {
        next[favPickerSlot] = updatedCandidate;
      } else {
        next.push(updatedCandidate);
      }
      const trimmed = next.slice(0, 4);
      setFavorites(trimmed);
      persistFavoritesOrder(trimmed);
      setFavPickerSlot(null);
      setMediaFeedback(`"${candidate.content.title}" adicionado aos seus Quatro títulos!`);
    } catch (err) {
      setMediaError(
        err instanceof ApiError ? err.message : 'Não foi possível atualizar seus favoritos.',
      );
    } finally {
      setSavingFavSlot(false);
    }
  }

  function handleMoveFavorite(index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= favorites.length) return;
    const next = [...favorites];
    const [moved] = next.splice(index, 1);
    next.splice(targetIndex, 0, moved);
    setFavorites(next);
    persistFavoritesOrder(next);
  }

  const filteredLikedCandidates = useMemo(() => {
    const q = favSearch.trim().toLowerCase();
    const chosenIds = new Set(favorites.map((f) => f.content.id));
    return likedCandidates.filter((item) => {
      if (chosenIds.has(item.content.id)) return false;
      if (!q) return true;
      return item.content.title.toLowerCase().includes(q);
    });
  }, [likedCandidates, favSearch, favorites]);

  const topGenresText = useMemo(() => {
    return stats?.topGenres?.length
      ? `Com afinidade especial por ${stats.topGenres
          .slice(0, 2)
          .map((g) => g.name)
          .join(' e ')}.`
      : 'Seu repertório cinematográfico em construção.';
  }, [stats]);

  if (authLoading) {
    return (
      <div className="space-y-6">
        <div className="h-24 animate-pulse rounded-[14px] bg-[var(--bg-elevated)]" />
        <div className="h-64 animate-pulse rounded-[14px] bg-[var(--bg-elevated)]" />
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="O CINEMA PELO SEU OLHAR"
          title="Meu perfil"
          subtitle="Seu repertório diz muito sobre você."
        />
        <Card className="max-w-lg space-y-4">
          <p className="text-[14px] text-[var(--text-muted)]">
            Entre na sua conta para visualizar suas estatísticas, favoritos que definem seu gosto e
            seu cartão compartilhável.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/login"
              className="rounded-[10px] bg-[var(--primary)] px-5 py-2.5 text-[13px] font-semibold text-[var(--primary-foreground)] hover:bg-[var(--primary-hover)]"
            >
              Entrar
            </Link>
            <Link
              href="/cadastro"
              className="rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)] px-5 py-2.5 text-[13px] font-semibold text-[var(--text)]"
            >
              Criar conta
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  const displayName = user.displayName?.trim() || user.username || user.email.split('@')[0];
  const handle = `@${user.username || (user.email.split('@')[0] || 'cinema').replace(/[^a-zA-Z0-9_]/g, '').toLowerCase()}`;
  const memberSince = user.createdAt
    ? new Date(user.createdAt).getFullYear()
    : new Date().getFullYear();
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();

  const fallbackCoverBackdrop = favorites[0]?.content
    ? getTmdbBackdropUrl(favorites[0].content.backdropPath, 'w1280') ||
      getTmdbPosterUrl(favorites[0].content.posterPath, 'w780')
    : null;

  const activeAvatarUrl = resolveAvatarUrl(user.avatarUrl);
  const activeCoverUrl = user.coverUrl ?? null;
  const coverBackdrop = activeCoverUrl || fallbackCoverBackdrop;
  const coverPosX = user.coverPositionX ?? 50;
  const coverPosY = user.coverPositionY ?? 50;

  const totalWatchMinutes =
    stats?.totals?.totalWatchMinutes ?? stats?.yearTotals?.totalWatchMinutes ?? 0;
  const watchTimeLabel = formatWatchTime(totalWatchMinutes);
  const totalWatched =
    (stats?.totals?.watchedMovies ?? 0) + (stats?.totals?.watchedSeries ?? 0);
  const totalRatings = stats?.ratings?.ratedCount ?? favorites.length;
  const followersCount = user.followersCount ?? 0;
  const followingCount = user.followingCount ?? 0;

  const activeSocialChips = (
    [
      { key: 'instagram', label: 'Instagram', raw: user.socialLinks?.instagram },
      { key: 'x', label: 'X', raw: user.socialLinks?.x },
      { key: 'letterboxd', label: 'Letterboxd', raw: user.socialLinks?.letterboxd },
      { key: 'website', label: 'Site', raw: user.socialLinks?.website },
    ] as const
  )
    .map((entry) => {
      if (!entry.raw?.trim()) return null;
      return {
        ...entry,
        href: normalizeSocialHref(entry.key, entry.raw),
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));

  async function handleSaveAvatar(nextAvatarUrl: string | null) {
    setMediaError(null);
    setMediaFeedback(null);
    setSavingMedia('avatar');
    try {
      await updateProfile({ avatarUrl: nextAvatarUrl });
      setMediaFeedback(
        nextAvatarUrl ? 'Foto de perfil atualizada!' : 'Foto de perfil removida.',
      );
    } catch (err) {
      setMediaError(
        err instanceof ApiError ? err.message : 'Não foi possível atualizar a foto de perfil.',
      );
      throw err;
    } finally {
      setSavingMedia(null);
    }
  }

  async function handleSaveCover(payload: CoverPickerSavePayload) {
    setMediaError(null);
    setMediaFeedback(null);
    setSavingMedia('cover');
    try {
      await updateProfile({
        coverUrl: payload.coverUrl,
        coverPositionX: payload.coverPositionX,
        coverPositionY: payload.coverPositionY,
      });
      setMediaFeedback(
        payload.coverUrl ? 'Capa e enquadramento atualizados!' : 'Capa do perfil removida.',
      );
    } catch (err) {
      setMediaError(
        err instanceof ApiError ? err.message : 'Não foi possível atualizar a capa do perfil.',
      );
      throw err;
    } finally {
      setSavingMedia(null);
    }
  }

  async function handleSaveProfileEdit(event: FormEvent) {
    event.preventDefault();
    if (!user) return;
    setProfileEditError(null);

    const cleanUsername = normalizeUsername(editUsername);
    if (!USERNAME_REGEX.test(cleanUsername)) {
      setProfileEditError('Use de 3 a 24 caracteres (letras, números e underline) no @username.');
      return;
    }
    if (usernameStatus === 'taken') {
      setProfileEditError('Este @username já está em uso. Escolha outro.');
      return;
    }

    const trimmedName = editDisplayName.trim();
    const trimmedBio = editBio.trim();
    const nextSocialLinks: UserSocialLinksDto = {};
    if (editInstagram.trim()) nextSocialLinks.instagram = editInstagram.trim();
    if (editX.trim()) nextSocialLinks.x = editX.trim();
    if (editLetterboxd.trim()) nextSocialLinks.letterboxd = editLetterboxd.trim();
    if (editWebsite.trim()) nextSocialLinks.website = editWebsite.trim();

    setSavingProfileEdit(true);
    try {
      await updateProfile({
        displayName: trimmedName.length > 0 ? trimmedName : null,
        username: cleanUsername,
        bio: trimmedBio.length > 0 ? trimmedBio : null,
        socialLinks: Object.keys(nextSocialLinks).length > 0 ? nextSocialLinks : null,
        isPrivateProfile: editPrivateProfile,
        shareActivity: editShareActivity,
      });
      setEditProfileOpen(false);
      setMediaFeedback('Perfil atualizado com sucesso!');
    } catch (err) {
      setProfileEditError(
        err instanceof ApiError ? err.message : 'Não foi possível salvar as alterações do perfil.',
      );
    } finally {
      setSavingProfileEdit(false);
    }
  }

  const remainingBioChars = BIO_MAX_LENGTH - editBio.length;

  return (
    <div className="space-y-8 pb-8">
      <PageHeader
        eyebrow="O CINEMA PELO SEU OLHAR"
        title="Meu perfil"
        subtitle="Seu repertório, estatísticas, séries, filmes e cartão compartilhável."
      />

      {mediaError ? <AlertBanner variant="error" message={mediaError} /> : null}
      {mediaFeedback ? <AlertBanner variant="success" message={mediaFeedback} /> : null}

      {/* Hero Social com Capa e Avatar sobreposto (Figma + Moviebase 5/6) */}
      <section className="overflow-hidden rounded-[16px] border border-[var(--border)] bg-[var(--bg-elevated)] shadow-[var(--shadow-card)]">
        <div
          role="button"
          tabIndex={0}
          onClick={() => setCoverPickerOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setCoverPickerOpen(true);
            }
          }}
          aria-label="Abrir opções da capa do perfil"
          className="relative aspect-[16/5] min-h-[140px] max-h-[240px] w-full cursor-pointer bg-[var(--bg-muted)]"
        >
          {coverBackdrop ? (
            <img
              src={coverBackdrop}
              alt="Capa do perfil"
              style={{ objectPosition: `${coverPosX}% ${coverPosY}%` }}
              className="h-full w-full object-cover opacity-80"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#1b2638] via-[#121a28] to-[#0b101b] px-4 text-center text-[12px] text-[#8e97a8]">
              Escolha um título favorito ou assistido para usar como capa do perfil
            </div>
          )}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[#0b101b]/35"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[var(--bg-elevated)] to-transparent"
          />

          <div className="absolute right-3 bottom-3 flex flex-wrap items-center gap-2 sm:right-5 sm:bottom-4">
            <button
              type="button"
              disabled={savingMedia !== null}
              onClick={(e) => {
                e.stopPropagation();
                setCoverPickerOpen(true);
              }}
              aria-label="Alterar / reposicionar capa"
              className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-white/15 bg-[#0b101b]/85 px-3 text-[11px] font-semibold text-[#f4f6fc] backdrop-blur transition-colors hover:border-[var(--primary)]/70 hover:text-[#9ba8ff] disabled:opacity-50"
            >
              <ImagePlus className="h-3.5 w-3.5 text-[#9ba8ff]" aria-hidden="true" />
              <span>{activeCoverUrl ? 'Alterar / reposicionar capa' : 'Escolher capa'}</span>
            </button>
          </div>
        </div>

        <div className="px-5 pb-6 sm:px-8">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:gap-6">
              <div className="relative -mt-14 w-[104px] shrink-0 sm:-mt-16 sm:w-[112px]">
                <button
                  type="button"
                  disabled={savingMedia !== null}
                  onClick={() => setAvatarPickerOpen(true)}
                  aria-label="Editar ou remover foto de perfil"
                  className={`flex h-[104px] w-[104px] cursor-pointer items-center justify-center overflow-hidden rounded-full border-4 border-[var(--bg-elevated)] text-[28px] font-bold text-[var(--primary)] shadow-xl ring-1 ring-[var(--border)] transition-opacity hover:opacity-95 sm:h-[112px] sm:w-[112px] ${
                    activeAvatarUrl ? 'bg-white' : 'bg-[var(--primary-tint)]'
                  }`}
                >
                  {activeAvatarUrl ? (
                    <img
                      src={activeAvatarUrl}
                      alt={`Foto de perfil de ${displayName}`}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    initials || <UserIcon className="h-10 w-10" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  disabled={savingMedia !== null}
                  onClick={() => setAvatarPickerOpen(true)}
                  aria-label="Alterar foto de perfil"
                  title="Alterar foto de perfil"
                  className="absolute right-0 bottom-0 inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--primary)] shadow-md transition-colors hover:border-[var(--primary)] hover:bg-[var(--bg-muted)] disabled:opacity-50"
                >
                  <Camera className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-[32px] font-semibold leading-tight text-[var(--text)] sm:text-[38px]">
                    {displayName}
                  </h2>
                  {user.isPrivateProfile ? (
                    <Badge variant="default" className="inline-flex items-center gap-1">
                      <Lock className="h-3 w-3" aria-hidden="true" />
                      Privado
                    </Badge>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
                  <span className="font-medium text-[var(--text)]">{handle}</span>
                  <span>·</span>
                  <span>
                    <strong className="text-[var(--text)]">{followersCount}</strong> seguidores ·{' '}
                    <strong className="text-[var(--text)]">{followingCount}</strong> seguindo
                  </span>
                  <span>·</span>
                  <span>Desde {memberSince}</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Link
                href="/series"
                className="inline-flex h-[40px] shrink-0 items-center justify-center gap-2 rounded-[10px] border border-[var(--border)] bg-[var(--bg)] px-4 text-[12px] font-semibold text-[var(--text)] transition-colors hover:border-[var(--primary)]/50 hover:text-[var(--primary)]"
              >
                <Tv className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
                <span>Minhas séries</span>
              </Link>
              <button
                type="button"
                onClick={() => setEditProfileOpen(true)}
                className="inline-flex h-[40px] shrink-0 items-center justify-center gap-2 rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)] px-4 text-[12px] font-semibold text-[var(--text)] transition-colors hover:border-[var(--primary)]/50"
              >
                <Edit3 className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
                <span>Editar perfil</span>
              </button>
              <Link
                href="/configuracoes"
                className="inline-flex h-[40px] shrink-0 items-center justify-center gap-2 rounded-[10px] border border-[var(--border)] bg-[var(--bg)] px-4 text-[12px] font-semibold text-[var(--text-muted)] transition-colors hover:border-[var(--primary)]/50 hover:text-[var(--text)]"
              >
                <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Configurar</span>
              </Link>
            </div>
          </div>

          <div className="mt-4 space-y-2.5">
            <p className="max-w-2xl text-[14px] leading-relaxed text-[var(--text)]/90">
              {user.bio?.trim() || topGenresText}
            </p>

            {activeSocialChips.length > 0 ? (
              <div className="flex flex-wrap gap-2 pt-1">
                {activeSocialChips.map((chip) =>
                  chip.href ? (
                    <a
                      key={chip.key}
                      href={chip.href}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-1 text-[11px] font-medium text-[var(--text)] transition-colors hover:border-[var(--primary)]/50 hover:text-[var(--primary)]"
                    >
                      <Globe className="h-3 w-3 text-[var(--primary)]" aria-hidden="true" />
                      <span>
                        {chip.label}: {chip.raw}
                      </span>
                    </a>
                  ) : (
                    <Badge key={chip.key}>
                      {chip.label}: {chip.raw}
                    </Badge>
                  ),
                )}
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {/* Cards Horizontais de Métricas Reais (Moviebase 5/6) */}
      <section aria-label="Métricas de visualização" className="grid gap-3.5 sm:grid-cols-3">
        <div className="rounded-[14px] border border-[var(--border)] bg-[var(--bg-elevated)] p-5 shadow-[var(--shadow-card)]">
          <p className="eyebrow">TEMPO ASSISTIDO</p>
          <p className="mt-2 font-display text-3xl font-semibold text-[var(--text)]">
            {watchTimeLabel}
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Acumulado em filmes, episódios e sessões
          </p>
        </div>

        <div className="rounded-[14px] border border-[var(--border)] bg-[var(--bg-elevated)] p-5 shadow-[var(--shadow-card)]">
          <p className="eyebrow">ASSISTIDOS</p>
          <p className="mt-2 font-display text-3xl font-semibold text-[var(--text)]">
            {totalWatched}
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {stats?.totals?.watchedMovies ?? 0} filmes · {stats?.totals?.watchedSeries ?? 0} séries ·{' '}
            {collectionsCount} listas
          </p>
        </div>

        <div className="rounded-[14px] border border-[var(--border)] bg-[var(--bg-elevated)] p-5 shadow-[var(--shadow-card)]">
          <p className="eyebrow">AVALIAÇÕES</p>
          <p className="mt-2 font-display text-3xl font-semibold text-[var(--text)]">
            {totalRatings}
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {stats?.ratings?.averageEffectiveRating
              ? `Média de ${stats.ratings.averageEffectiveRating.toFixed(1)} / 6 baldes`
              : `${stats?.topGenres?.length ?? 0} gêneros explorados`}
          </p>
        </div>
      </section>

      {/* Banner "Seu cartão está pronto / Cartão para compartilhar" (Moviebase 5/6) */}
      <section className="overflow-hidden rounded-[16px] border border-[var(--primary)]/30 bg-gradient-to-r from-[var(--primary-tint)] via-[var(--bg-elevated)] to-[var(--bg-elevated)] p-5 shadow-[var(--shadow-card)] sm:p-6">
        <div className="flex flex-col items-start justify-between gap-5 sm:flex-row sm:items-center">
          <div className="flex items-center gap-4">
            <div
              aria-hidden="true"
              className="hidden h-16 w-12 shrink-0 -rotate-6 flex-col justify-between rounded-[8px] border border-[var(--primary)]/40 bg-[#0b101b] p-2 text-white shadow-md sm:flex"
            >
              <span className="h-1.5 w-6 rounded-full bg-[#687bff]" />
              <div className="grid grid-cols-2 gap-1">
                <span className="h-3 rounded-[2px] bg-[#1b2638]" />
                <span className="h-3 rounded-[2px] bg-[#1b2638]" />
              </div>
            </div>
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--primary)]">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Cartão para compartilhar</span>
              </div>
              <h2 className="font-display text-2xl font-semibold text-[var(--text)]">
                Seu cartão está pronto
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Gere um cartão visual com seu tempo assistido e seus 4 títulos favoritos para
                postar nas redes ou mandar aos amigos.
              </p>
            </div>
          </div>

          <Button
            variant="primary"
            onClick={() => setShareCardOpen(true)}
            className="shrink-0"
          >
            <Share2 className="h-4 w-4" aria-hidden="true" />
            <span>Abrir cartão para compartilhar</span>
          </Button>
        </div>
      </section>

      {/* Quatro títulos favoritos / As histórias que me definem */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <div className="space-y-1">
            <p className="eyebrow">QUATRO TÍTULOS, MUITO SOBRE MIM</p>
            <h2 className="font-display text-[28px] font-semibold text-[var(--text)]">
              As histórias que me definem
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Escolha até 4 títulos entre os que você marcou como Gostei, reordene as posições e
              destaque-os no seu perfil e no cartão compartilhável.
            </p>
          </div>
          <Link
            href="/biblioteca"
            className="text-xs font-semibold text-[var(--primary)] hover:underline"
          >
            Ver minha coleção →
          </Link>
        </div>

        <div className="cm-density-grid grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[0, 1, 2, 3].map((slotIndex) => {
            const item = favorites[slotIndex];
            if (item) {
              return (
                <div key={item.content.id} className="space-y-2">
                  <PosterCard
                    item={libraryItemToContentCard(item)}
                    onQuickActions={setQuickActionItem}
                  />
                  <div className="flex items-center justify-between gap-1 px-0.5">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={slotIndex === 0}
                        onClick={() => handleMoveFavorite(slotIndex, -1)}
                        aria-label={`Mover ${item.content.title} para esquerda`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:border-[var(--primary)]/50 hover:text-[var(--text)] disabled:opacity-35"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={slotIndex >= favorites.length - 1}
                        onClick={() => handleMoveFavorite(slotIndex, 1)}
                        aria-label={`Mover ${item.content.title} para direita`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:border-[var(--primary)]/50 hover:text-[var(--text)] disabled:opacity-35"
                      >
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => void openFavPicker(slotIndex)}
                      className="rounded-md border border-[var(--border)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--text-muted)] hover:border-[var(--primary)]/50 hover:text-[var(--text)]"
                    >
                      Trocar
                    </button>
                  </div>
                </div>
              );
            }
            return (
              <button
                key={`empty-slot-${slotIndex}`}
                type="button"
                onClick={() => void openFavPicker(slotIndex)}
                aria-label={`Adicionar título na posição ${slotIndex + 1}`}
                className="flex aspect-[2/3] w-full flex-col items-center justify-center gap-2 rounded-[12px] border-2 border-dashed border-[var(--border)] bg-[var(--bg-elevated)]/50 p-4 text-center text-[var(--text-muted)] transition-colors hover:border-[var(--primary)]/70 hover:bg-[var(--primary-tint)]/20 hover:text-[var(--text)]"
              >
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-dashed border-[var(--border)] bg-[var(--bg)] text-[var(--primary)]">
                  <Plus className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="text-xs font-semibold">Adicionar título</span>
                <span className="text-[11px] opacity-75">Posição {slotIndex + 1}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Carrossel horizontal separado: Séries (Moviebase 5/6) */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/series"
            className="group inline-flex items-center gap-2 font-display text-2xl font-semibold text-[var(--text)] hover:text-[var(--primary)]"
          >
            <Tv className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
            <span>Séries</span>
            <ChevronRight className="h-5 w-5 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
          </Link>
          <span className="text-xs text-[var(--text-muted)]">
            {watchedSeries.length} recentes
          </span>
        </div>

        {watchedSeries.length > 0 ? (
          <div className="flex gap-4 overflow-x-auto pb-2">
            {watchedSeries.map((item) => (
              <div key={item.content.id} className="w-[140px] shrink-0 sm:w-[158px]">
                <PosterCard
                  item={libraryItemToContentCard(item)}
                  onQuickActions={setQuickActionItem}
                />
              </div>
            ))}
          </div>
        ) : (
          <Card className="p-5 text-xs text-[var(--text-muted)]">
            Você ainda não marcou séries como assistidas.{' '}
            <Link href="/series" className="font-semibold text-[var(--primary)] hover:underline">
              Explorar séries →
            </Link>
          </Card>
        )}
      </section>

      {/* Carrossel horizontal separado: Filmes (Moviebase 5/6) */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/biblioteca?type=MOVIE"
            className="group inline-flex items-center gap-2 font-display text-2xl font-semibold text-[var(--text)] hover:text-[var(--primary)]"
          >
            <Film className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
            <span>Filmes</span>
            <ChevronRight className="h-5 w-5 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
          </Link>
          <span className="text-xs text-[var(--text-muted)]">
            {watchedMovies.length} recentes
          </span>
        </div>

        {watchedMovies.length > 0 ? (
          <div className="flex gap-4 overflow-x-auto pb-2">
            {watchedMovies.map((item) => (
              <div key={item.content.id} className="w-[140px] shrink-0 sm:w-[158px]">
                <PosterCard
                  item={libraryItemToContentCard(item)}
                  onQuickActions={setQuickActionItem}
                />
              </div>
            ))}
          </div>
        ) : (
          <Card className="p-5 text-xs text-[var(--text-muted)]">
            Você ainda não marcou filmes como assistidos.{' '}
            <Link href="/descoberta" className="font-semibold text-[var(--primary)] hover:underline">
              Descobrir filmes →
            </Link>
          </Card>
        )}
      </section>

      {/* Atalhos profundos de perfil & analytics */}
      <section className="grid gap-4 border-t border-[var(--border)] pt-7 sm:grid-cols-2">
        <Link
          href="/perfil/gosto"
          className="flex items-center gap-3 rounded-[14px] border border-[var(--border)] bg-[var(--bg-elevated)] p-4 transition-colors hover:border-[var(--primary)]/50"
        >
          <SlidersHorizontal className="h-5 w-5 shrink-0 text-[var(--primary)]" aria-hidden="true" />
          <div>
            <p className="text-[13px] font-semibold text-[var(--text)]">Perfil de Gosto</p>
            <p className="text-[11px] text-[var(--text-muted)]">Calibrar pesos e aprendizado SMART</p>
          </div>
        </Link>
        <Link
          href="/estatisticas"
          className="flex items-center gap-3 rounded-[14px] border border-[var(--border)] bg-[var(--bg-elevated)] p-4 transition-colors hover:border-[var(--primary)]/50"
        >
          <BarChart3 className="h-5 w-5 shrink-0 text-[var(--primary)]" aria-hidden="true" />
          <div>
            <p className="text-[13px] font-semibold text-[var(--text)]">Estatísticas completas</p>
            <p className="text-[11px] text-[var(--text-muted)]">Décadas, diretores e ritmo anual</p>
          </div>
        </Link>
      </section>

      {/* Modal Avatares Nativos */}
      <AvatarPickerModal
        open={avatarPickerOpen}
        currentAvatarUrl={user.avatarUrl ?? null}
        saving={savingMedia === 'avatar'}
        onClose={() => setAvatarPickerOpen(false)}
        onSelectAvatar={handleSaveAvatar}
      />

      {/* Modal Capa e Enquadramento */}
      <CoverPickerModal
        open={coverPickerOpen}
        currentCoverUrl={user.coverUrl ?? null}
        currentPositionX={user.coverPositionX ?? 50}
        currentPositionY={user.coverPositionY ?? 50}
        saving={savingMedia === 'cover'}
        onClose={() => setCoverPickerOpen(false)}
        onSaveCover={handleSaveCover}
      />

      {/* Modal Cartão Compartilhável */}
      <ShareProfileCardModal
        open={shareCardOpen}
        onClose={() => setShareCardOpen(false)}
        user={user}
        watchTimeLabel={watchTimeLabel}
        watchedCount={totalWatched}
        ratedCount={totalRatings}
        favorites={favorites}
      />

      {/* Modal / Sheet Edição Completa do Perfil (Moviebase 7.jpeg) */}
      <Modal
        open={editProfileOpen}
        onClose={() => setEditProfileOpen(false)}
        title="Editar perfil"
        description="Personalize sua identidade pública, bio, redes sociais e privacidade."
        variant="sheet"
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={(event) => void handleSaveProfileEdit(event)} className="space-y-4">
          {profileEditError ? <AlertBanner variant="error" message={profileEditError} /> : null}

          {/* Capa + Avatar inline com atalhos de câmera (Moviebase 7.jpeg) */}
          <div className="relative overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--bg-muted)]">
            <div className="relative h-24 w-full">
              {coverBackdrop ? (
                <img
                  src={coverBackdrop}
                  alt="Prévia da capa"
                  style={{ objectPosition: `${coverPosX}% ${coverPosY}%` }}
                  className="h-full w-full object-cover opacity-75"
                />
              ) : null}
              <button
                type="button"
                onClick={() => {
                  setEditProfileOpen(false);
                  setCoverPickerOpen(true);
                }}
                className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-[#0b101b]/80 px-2.5 py-1 text-[10px] font-semibold text-white backdrop-blur hover:bg-[var(--primary)]"
              >
                <Camera className="h-3 w-3" aria-hidden="true" />
                Alterar capa
              </button>
            </div>
            <div className="flex items-center gap-3 px-4 pb-3">
              <div className="relative -mt-7 flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-[var(--bg-elevated)] bg-[var(--bg-elevated)]">
                {activeAvatarUrl ? (
                  <img
                    src={activeAvatarUrl}
                    alt={displayName}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="text-sm font-bold text-[var(--primary)]">{initials}</span>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditProfileOpen(false);
                  setAvatarPickerOpen(true);
                }}
                className="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--primary)] hover:underline"
              >
                <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                Trocar foto ou avatar
              </button>
            </div>
          </div>

          <Input
            label="Nome de exibição"
            name="displayName"
            maxLength={100}
            value={editDisplayName}
            onChange={(event) => setEditDisplayName(event.target.value)}
            placeholder="Como você quer aparecer no CineMatch"
          />

          <div className="space-y-1.5">
            <Input
              label="@username"
              name="username"
              maxLength={24}
              value={editUsername}
              onChange={(event) => setEditUsername(normalizeUsername(event.target.value))}
              placeholder="meu_username"
            />
            <div className="flex items-center gap-1.5 text-[11px]">
              {usernameStatus === 'checking' ? (
                <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  Verificando disponibilidade...
                </span>
              ) : usernameStatus === 'available' ? (
                <span className="inline-flex items-center gap-1 text-[var(--success-text)]">
                  <Check className="h-3 w-3" aria-hidden="true" />
                  @{normalizeUsername(editUsername)} disponível
                </span>
              ) : usernameStatus === 'taken' ? (
                <span className="inline-flex items-center gap-1 text-[var(--danger-text)]">
                  <X className="h-3 w-3" aria-hidden="true" />
                  Este @username já está em uso
                </span>
              ) : usernameStatus === 'invalid' ? (
                <span className="text-[var(--danger-text)]">
                  Use 3 a 24 caracteres com letras, números e underline (_).
                </span>
              ) : null}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="edit-profile-bio" className="text-[13px] font-medium text-[var(--text)]">
                Biografia
              </label>
              <span className="text-[11px] text-[var(--text-muted)]">
                {editBio.length}/{BIO_MAX_LENGTH} ({remainingBioChars} restantes)
              </span>
            </div>
            <textarea
              id="edit-profile-bio"
              rows={3}
              maxLength={BIO_MAX_LENGTH}
              value={editBio}
              onChange={(event) => setEditBio(event.target.value.slice(0, BIO_MAX_LENGTH))}
              placeholder="Conte sobre seus gêneros, diretores ou sessões favoritas..."
              className="w-full rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)] px-3.5 py-2.5 text-[13px] text-[var(--text)] placeholder:text-[var(--text-muted)]/80 focus:border-[var(--primary)] focus:outline-none"
            />
          </div>

          <div className="space-y-2 rounded-[12px] border border-[var(--border)] bg-[var(--bg-muted)]/50 p-3.5">
            <p className="text-xs font-semibold text-[var(--text)]">Links sociais</p>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <Input
                label="Instagram"
                name="instagram"
                maxLength={120}
                value={editInstagram}
                onChange={(e) => setEditInstagram(e.target.value)}
                placeholder="@seu_perfil"
              />
              <Input
                label="X (Twitter)"
                name="x"
                maxLength={120}
                value={editX}
                onChange={(e) => setEditX(e.target.value)}
                placeholder="@seu_perfil"
              />
              <Input
                label="Letterboxd"
                name="letterboxd"
                maxLength={120}
                value={editLetterboxd}
                onChange={(e) => setEditLetterboxd(e.target.value)}
                placeholder="seu_usuario"
              />
              <Input
                label="Site pessoal"
                name="website"
                maxLength={120}
                value={editWebsite}
                onChange={(e) => setEditWebsite(e.target.value)}
                placeholder="https://..."
              />
            </div>
          </div>

          <div className="space-y-2.5 rounded-[12px] border border-[var(--border)] bg-[var(--bg-muted)]/50 p-3.5">
            <p className="text-xs font-semibold text-[var(--text)]">Privacidade</p>
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[13px] font-medium text-[var(--text)]">Perfil privado</p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Restringe a visualização do seu perfil público.
                </p>
              </div>
              <Switch
                checked={editPrivateProfile}
                ariaLabel="Perfil privado"
                size="sm"
                showStateLabel={false}
                onChange={setEditPrivateProfile}
              />
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-[var(--border)] pt-2.5">
              <div>
                <p className="text-[13px] font-medium text-[var(--text)]">
                  Compartilhar minha atividade
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Exibe seus marcos recentes e preferências em cartões sociais.
                </p>
              </div>
              <Switch
                checked={editShareActivity}
                ariaLabel="Compartilhar minha atividade"
                size="sm"
                showStateLabel={false}
                onChange={setEditShareActivity}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="ghost"
              disabled={savingProfileEdit}
              onClick={() => setEditProfileOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={
                savingProfileEdit ||
                usernameStatus === 'taken' ||
                usernameStatus === 'invalid' ||
                usernameStatus === 'checking'
              }
            >
              {savingProfileEdit ? 'Salvando...' : 'Salvar perfil'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={favPickerSlot !== null}
        onClose={() => setFavPickerSlot(null)}
        title={`Escolher título — Posição ${(favPickerSlot ?? 0) + 1}`}
        description="Selecione um título entre os que você marcou como Gostei (ordenados pela sua nota). Ele será favoritado automaticamente."
      >
        <div className="space-y-4">
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={favSearch}
              onChange={(e) => setFavSearch(e.target.value)}
              placeholder="Buscar entre os títulos que você gostou..."
              aria-label="Buscar títulos marcados como Gostei"
              className="w-full rounded-[10px] border border-[var(--border)] bg-[var(--bg)] py-2 pr-3 pl-9 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none"
            />
          </div>

          {loadingLiked ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-[var(--text-muted)]">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Carregando títulos marcados como Gostei...</span>
            </div>
          ) : filteredLikedCandidates.length === 0 ? (
            <p className="py-6 text-center text-xs text-[var(--text-muted)]">
              Nenhum título disponível encontrado. Marque filmes como &ldquo;Gostei&rdquo; na
              Descoberta ou na sua Biblioteca para adicioná-los aqui.
            </p>
          ) : (
            <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
              {filteredLikedCandidates.map((candidate) => (
                <button
                  key={candidate.content.id}
                  type="button"
                  disabled={savingFavSlot}
                  onClick={() => void handleSelectFavoriteForSlot(candidate)}
                  className="flex w-full items-center gap-3 rounded-[10px] border border-[var(--border)] bg-[var(--bg)] p-2 text-left transition-colors hover:border-[var(--primary)]/60 hover:bg-[var(--bg-muted)] disabled:opacity-50"
                >
                  <img
                    src={getTmdbPosterUrl(candidate.content.posterPath, 'w342')}
                    alt={`Pôster de ${candidate.content.title}`}
                    className="h-14 w-10 shrink-0 rounded-[6px] object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-[var(--text)]">
                      {candidate.content.title}
                    </p>
                    <p className="mt-0.5 flex items-center gap-2 text-xs text-[var(--text-muted)]">
                      {candidate.content.releaseYear ? (
                        <span>{candidate.content.releaseYear}</span>
                      ) : null}
                      {candidate.rating !== null && candidate.rating !== undefined ? (
                        <span className="inline-flex items-center gap-1 text-amber-400">
                          <Star className="h-3 w-3 fill-amber-400" aria-hidden="true" />
                          {candidate.rating} / 6
                        </span>
                      ) : candidate.content.tmdbRating !== null ? (
                        <span className="inline-flex items-center gap-1 text-amber-400">
                          <Star className="h-3 w-3 fill-amber-400" aria-hidden="true" />
                          {candidate.content.tmdbRating.toFixed(1)}
                        </span>
                      ) : null}
                    </p>
                  </div>
                  <span className="rounded-md bg-[var(--primary)]/15 px-2.5 py-1 text-[11px] font-semibold text-[var(--primary)]">
                    Escolher
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </Modal>

      <QuickActionsSheet
        open={Boolean(quickActionItem)}
        onClose={() => setQuickActionItem(null)}
        item={quickActionItem}
        onItemUpdated={() => void loadProfileShowcase()}
        onHidden={() => void loadProfileShowcase()}
      />
    </div>
  );
}
