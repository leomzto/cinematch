'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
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
import { updateSettings } from '@/lib/api';
import {
  createHouseholdProfile,
  deleteHouseholdProfile,
  getActiveHouseholdProfileId,
  listHouseholdProfiles,
  setActiveHouseholdProfileId,
  verifyHouseholdProfilePin,
  type HouseholdProfileDto,
} from '@/lib/social-api';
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
  if (platform === 'tiktok') return `https://tiktok.com/@${cleanHandle}`;
  if (platform === 'letterboxd') return `https://letterboxd.com/${cleanHandle}`;
  if (platform === 'website' && !/^(javascript|data|vbscript):/i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return null;
}

function SocialPlatformIcon({ platform }: { platform: keyof UserSocialLinksDto }) {
  if (platform === 'tiktok') {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true">
        <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-2.88 2.5 2.89 2.89 0 0 1-2.89-2.89 2.89 2.89 0 0 1 2.89-2.89c.28 0 .54.04.79.1v-3.5a6.37 6.37 0 0 0-.79-.05A6.34 6.34 0 0 0 3.15 15.2a6.34 6.34 0 0 0 6.34 6.34 6.34 6.34 0 0 0 6.34-6.34V8.8a8.18 8.18 0 0 0 4.76 1.52V6.87a4.84 4.84 0 0 1-1-.18Z" />
      </svg>
    );
  }
  if (platform === 'instagram') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
        <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
        <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
      </svg>
    );
  }
  if (platform === 'x') {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className="h-3 w-3 text-[var(--primary)]" aria-hidden="true">
        <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
      </svg>
    );
  }
  if (platform === 'letterboxd') {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true">
        <circle cx="6.5" cy="12" r="3.5" opacity="0.85" />
        <circle cx="12" cy="12" r="3.5" />
        <circle cx="17.5" cy="12" r="3.5" opacity="0.85" />
      </svg>
    );
  }
  return <Globe className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />;
}

export default function PerfilPage() {
  const { user, settings, isAuthenticated, isLoading: authLoading, updateProfile } = useAuth();
  const [stats, setStats] = useState<StatsOverviewDto | null>(null);
  const [favorites, setFavorites] = useState<LibraryItemDto[]>([]);
  const [watchedSeries, setWatchedSeries] = useState<LibraryItemDto[]>([]);
  const [watchedMovies, setWatchedMovies] = useState<LibraryItemDto[]>([]);
  const [collectionsCount, setCollectionsCount] = useState<number>(0);
  const [householdProfiles, setHouseholdProfiles] = useState<HouseholdProfileDto[]>([]);
  const [activeProfileId, setActiveProfileIdState] = useState<string | null>(() =>
    getActiveHouseholdProfileId(),
  );
  const [newProfileName, setNewProfileName] = useState('');
  const [newProfileIsKids, setNewProfileIsKids] = useState(false);
  const [newProfileMaxAge, setNewProfileMaxAge] = useState<'0' | '10' | '12'>('12');
  const [newProfilePin, setNewProfilePin] = useState('');
  const [pinPromptProfile, setPinPromptProfile] = useState<HouseholdProfileDto | null>(null);
  const [pinPromptInput, setPinPromptInput] = useState('');
  const [householdBusy, setHouseholdBusy] = useState(false);
  const [householdError, setHouseholdError] = useState<string | null>(null);

  const [avatarPickerOpen, setAvatarPickerOpen] = useState(false);
  const [coverPickerOpen, setCoverPickerOpen] = useState(false);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [returnToEditOnPickerClose, setReturnToEditOnPickerClose] = useState(false);
  const [shareCardOpen, setShareCardOpen] = useState(false);
  const [quickActionItem, setQuickActionItem] = useState<ContentCardDto | null>(null);

  const [editDisplayName, setEditDisplayName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editInstagram, setEditInstagram] = useState('');
  const [editX, setEditX] = useState('');
  const [editTiktok, setEditTiktok] = useState('');
  const [editLetterboxd, setEditLetterboxd] = useState('');
  const [editWebsite, setEditWebsite] = useState('');
  const [editCoverPosX, setEditCoverPosX] = useState(50);
  const [editCoverPosY, setEditCoverPosY] = useState(50);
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
  const [loadingShowcase, setLoadingShowcase] = useState(false);
  const wasEditOpenRef = useRef(false);

  useEffect(() => {
    if (!editProfileOpen) {
      if (!returnToEditOnPickerClose) {
        wasEditOpenRef.current = false;
      }
      return;
    }
    if (!user || wasEditOpenRef.current) return;
    wasEditOpenRef.current = true;
    setEditDisplayName(user.displayName ?? '');
    setEditUsername(user.username ?? '');
    setEditBio(user.bio ?? '');
    setEditInstagram(user.socialLinks?.instagram ?? '');
    setEditX(user.socialLinks?.x ?? '');
    setEditTiktok(user.socialLinks?.tiktok ?? '');
    setEditLetterboxd(user.socialLinks?.letterboxd ?? '');
    setEditWebsite(user.socialLinks?.website ?? '');
    setEditCoverPosX(user.coverPositionX ?? 50);
    setEditCoverPosY(user.coverPositionY ?? 50);
    setEditPrivateProfile(Boolean(user.isPrivateProfile));
    setEditShareActivity(user.shareActivity ?? true);
    setUsernameStatus('idle');
    setProfileEditError(null);
  }, [editProfileOpen, user, returnToEditOnPickerClose]);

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
    if (!isAuthenticated) {
      setLoadingShowcase(false);
      return;
    }
    setLoadingShowcase(true);
    try {
      const [statsRes, favRes, seriesRes, moviesRes, colsRes, profilesRes] = await Promise.all([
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
        typeof listHouseholdProfiles === 'function'
          ? listHouseholdProfiles().catch(() => [])
          : [],
      ]);

      if (Array.isArray(profilesRes)) {
        setHouseholdProfiles(profilesRes);
      }

      if (statsRes) setStats(statsRes);
      if (favRes?.items) {
        const uniqueFavs = favRes.items.filter(
          (item, idx, arr) => arr.findIndex((x) => x.content.id === item.content.id) === idx,
        );
        let ordered = uniqueFavs;
        const remoteTop4 = Array.isArray(
          (settings?.recommendationSectionLayout as Record<string, unknown> | null | undefined)
            ?.top4ContentIds,
        )
          ? (
              (settings?.recommendationSectionLayout as Record<string, unknown>)
                .top4ContentIds as unknown[]
            ).filter((id): id is number => typeof id === 'number')
          : null;

        let savedIds: number[] | null = remoteTop4 && remoteTop4.length > 0 ? remoteTop4 : null;
        if (!savedIds && typeof window !== 'undefined' && user?.id) {
          try {
            const savedRaw = window.localStorage.getItem(`cinematch:top4:${user.id}`);
            if (savedRaw) {
              const parsed = JSON.parse(savedRaw) as number[];
              if (Array.isArray(parsed) && parsed.length > 0) {
                savedIds = parsed;
              }
            }
          } catch {
            // ignore localStorage errors
          }
        }
        if (savedIds && savedIds.length > 0) {
          const byId = new Map(uniqueFavs.map((i) => [i.content.id, i]));
          const prioritized = savedIds
            .map((id) => byId.get(id))
            .filter((i): i is LibraryItemDto => Boolean(i));
          const rest = uniqueFavs.filter((i) => !savedIds.includes(i.content.id));
          ordered = [...prioritized, ...rest];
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
    } finally {
      setLoadingShowcase(false);
    }
  }, [isAuthenticated, user?.id, settings?.recommendationSectionLayout]);

  useEffect(() => {
    void loadProfileShowcase();
  }, [loadProfileShowcase]);

  const persistFavoritesOrder = useCallback(
    (nextList: LibraryItemDto[]) => {
      const ids = nextList.map((i) => i.content.id);
      if (typeof window !== 'undefined' && user?.id) {
        try {
          window.localStorage.setItem(`cinematch:top4:${user.id}`, JSON.stringify(ids));
        } catch {
          // ignore
        }
      }
      if (isAuthenticated) {
        const currentLayout =
          settings?.recommendationSectionLayout &&
          typeof settings.recommendationSectionLayout === 'object'
            ? (settings.recommendationSectionLayout as Record<string, unknown>)
            : {};
        void updateSettings({
          recommendationSectionLayout: {
            ...currentLayout,
            top4ContentIds: ids,
          },
        }).catch(() => {});
      }
    },
    [isAuthenticated, settings?.recommendationSectionLayout, user?.id],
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

  if (authLoading || (isAuthenticated && loadingShowcase && !stats)) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Carregando perfil">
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
              className="touch-manipulation rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)] px-5 py-2.5 text-[13px] font-semibold text-[var(--text)]"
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
      { key: 'tiktok', label: 'TikTok', raw: user.socialLinks?.tiktok },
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
      setEditCoverPosX(payload.coverPositionX);
      setEditCoverPosY(payload.coverPositionY);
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
    if (editTiktok.trim()) nextSocialLinks.tiktok = editTiktok.trim();
    if (editLetterboxd.trim()) nextSocialLinks.letterboxd = editLetterboxd.trim();
    if (editWebsite.trim()) {
      const rawSite = editWebsite.trim();
      nextSocialLinks.website = /^https?:\/\//i.test(rawSite) ? rawSite : `https://${rawSite}`;
    }

    setSavingProfileEdit(true);
    try {
      await updateProfile({
        displayName: trimmedName.length > 0 ? trimmedName : null,
        username: cleanUsername,
        bio: trimmedBio.length > 0 ? trimmedBio : null,
        socialLinks: Object.keys(nextSocialLinks).length > 0 ? nextSocialLinks : null,
        isPrivateProfile: editPrivateProfile,
        shareActivity: editShareActivity,
        ...(activeCoverUrl
          ? {
              coverPositionX: editCoverPosX,
              coverPositionY: editCoverPosY,
            }
          : {}),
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
        actions={
          <Link
            href="/estatisticas"
            className="inline-flex items-center gap-2 rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 py-2 text-[12px] font-semibold text-[var(--text)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
          >
            <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
            Claquet Wrapped
          </Link>
        }
      />

      {mediaError ? <AlertBanner variant="error" message={mediaError} /> : null}
      {mediaFeedback ? <AlertBanner variant="success" message={mediaFeedback} /> : null}

      {/* Hero Social com Capa e Avatar sobreposto (Figma + Moviebase 5/6) */}
      <section className="overflow-hidden rounded-[16px] border border-[var(--border)] bg-[var(--bg-elevated)] shadow-[var(--shadow-card)]">
        <div
          className="relative aspect-[16/5] min-h-[140px] max-h-[240px] w-full bg-[var(--bg-muted)]"
        >
          {coverBackdrop ? (
            <img
              src={coverBackdrop}
              alt="Capa do perfil"
              fetchPriority="high"
              decoding="async"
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
                      decoding="async"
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
                      <SocialPlatformIcon platform={chip.key} />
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
                      aria-label={`Trocar destaque ${slotIndex + 1}: ${item.content.title}`}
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

      {/* Perfis da Casa & Modo Kids */}
      <section className="space-y-4 border-t border-[var(--border)] pt-7">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-[24px] font-medium text-[var(--text)]">
              Perfis da Casa &amp; Modo Kids
            </h2>
            <p className="text-[12px] text-[var(--text-muted)]">
              Alterne entre perfis da família, defina limite de idade BR (0/10/12) e proteja com PIN de 4 dígitos.
            </p>
          </div>
          <Badge>{householdProfiles.length}/4 perfis</Badge>
        </div>

        {householdError ? <AlertBanner variant="error" message={householdError} /> : null}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {householdProfiles.map((profile) => {
            const isActive = activeProfileId
              ? activeProfileId === profile.id
              : profile.isDefault;
            return (
              <Card
                key={profile.id}
                className={`space-y-3 p-4 ${isActive ? 'border-[var(--primary)]' : ''}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-[var(--text)]">{profile.name}</p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {profile.isKids
                        ? `Kids · até ${profile.maxBrAge ?? 12} anos`
                        : 'Perfil adulto'}
                      {profile.hasPin ? ' · PIN ativo' : ''}
                    </p>
                  </div>
                  {isActive ? <Badge>Ativo</Badge> : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {!isActive ? (
                    <Button
                      variant="secondary"
                      className="px-3 py-1.5 text-xs"
                      disabled={householdBusy}
                      onClick={() => {
                        setHouseholdError(null);
                        if (profile.hasPin) {
                          setPinPromptProfile(profile);
                          setPinPromptInput('');
                        } else {
                          setActiveHouseholdProfileId(profile.id);
                          setActiveProfileIdState(profile.id);
                        }
                      }}
                    >
                      Usar perfil
                    </Button>
                  ) : null}
                  {householdProfiles.length > 1 ? (
                    <Button
                      variant="ghost"
                      className="px-3 py-1.5 text-xs"
                      disabled={householdBusy}
                      onClick={async () => {
                        setHouseholdBusy(true);
                        setHouseholdError(null);
                        try {
                          await deleteHouseholdProfile(profile.id);
                          const remaining = householdProfiles.filter((p) => p.id !== profile.id);
                          setHouseholdProfiles(remaining);
                          if (activeProfileId === profile.id) {
                            const nextId = remaining[0]?.id ?? null;
                            setActiveHouseholdProfileId(nextId);
                            setActiveProfileIdState(nextId);
                          }
                        } catch (err) {
                          setHouseholdError(
                            err instanceof Error ? err.message : 'Erro ao excluir perfil.',
                          );
                        } finally {
                          setHouseholdBusy(false);
                        }
                      }}
                    >
                      Excluir
                    </Button>
                  ) : null}
                </div>
              </Card>
            );
          })}
        </div>

        {pinPromptProfile ? (
          <Card className="flex flex-wrap items-end gap-3 p-4">
            <Input
              label={`PIN de ${pinPromptProfile.name}`}
              type="password"
              maxLength={4}
              value={pinPromptInput}
              onChange={(e) => setPinPromptInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="4 dígitos"
            />
            <Button
              className="px-3 py-1.5 text-xs"
              disabled={householdBusy || pinPromptInput.length !== 4}
              onClick={async () => {
                setHouseholdBusy(true);
                setHouseholdError(null);
                try {
                  const res = await verifyHouseholdProfilePin(pinPromptProfile.id, pinPromptInput);
                  if (!(res.valid ?? res.ok)) {
                    setHouseholdError('PIN incorreto.');
                    return;
                  }
                  setActiveHouseholdProfileId(pinPromptProfile.id);
                  setActiveProfileIdState(pinPromptProfile.id);
                  setPinPromptProfile(null);
                  setPinPromptInput('');
                } catch (err) {
                  setHouseholdError(err instanceof Error ? err.message : 'Erro ao validar PIN.');
                } finally {
                  setHouseholdBusy(false);
                }
              }}
            >
              Confirmar PIN
            </Button>
            <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => setPinPromptProfile(null)}>
              Cancelar
            </Button>
          </Card>
        ) : null}

        {householdProfiles.length < 4 ? (
          <Card className="p-4">
            <form
              className="flex flex-wrap items-end gap-3"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newProfileName.trim()) return;
                setHouseholdBusy(true);
                setHouseholdError(null);
                try {
                  const created = await createHouseholdProfile({
                    name: newProfileName.trim(),
                    isKids: newProfileIsKids,
                    maxBrAge: newProfileIsKids ? Number(newProfileMaxAge) : null,
                    pin: newProfilePin.length === 4 ? newProfilePin : null,
                  });
                  setHouseholdProfiles((prev) => [...prev, created]);
                  setNewProfileName('');
                  setNewProfileIsKids(false);
                  setNewProfilePin('');
                } catch (err) {
                  setHouseholdError(err instanceof Error ? err.message : 'Erro ao criar perfil.');
                } finally {
                  setHouseholdBusy(false);
                }
              }}
            >
              <Input
                label="Novo perfil"
                value={newProfileName}
                onChange={(e) => setNewProfileName(e.target.value)}
                placeholder="Ex: Kids, Sala, Maria"
                maxLength={40}
              />
              <label className="flex items-center gap-2 pb-2 text-xs text-[var(--text)]">
                <input
                  type="checkbox"
                  checked={newProfileIsKids}
                  onChange={(e) => setNewProfileIsKids(e.target.checked)}
                />
                Modo Kids
              </label>
              {newProfileIsKids ? (
                <label className="flex flex-col gap-1 text-xs text-[var(--text-muted)]">
                  Idade máx. BR
                  <select
                    value={newProfileMaxAge}
                    onChange={(e) => setNewProfileMaxAge(e.target.value as '0' | '10' | '12')}
                    className="rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--text)]"
                  >
                    <option value="0">Livre (0)</option>
                    <option value="10">10 anos</option>
                    <option value="12">12 anos</option>
                  </select>
                </label>
              ) : null}
              <Input
                label="PIN (opcional)"
                type="password"
                maxLength={4}
                value={newProfilePin}
                onChange={(e) => setNewProfilePin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="4 dígitos"
              />
              <Button type="submit" className="px-3 py-1.5 text-xs" disabled={householdBusy || !newProfileName.trim()}>
                Criar perfil
              </Button>
            </form>
          </Card>
        ) : null}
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
        onClose={() => {
          setAvatarPickerOpen(false);
          if (returnToEditOnPickerClose) {
            setReturnToEditOnPickerClose(false);
            setEditProfileOpen(true);
          }
        }}
        onSelectAvatar={handleSaveAvatar}
      />

      {/* Modal Capa e Enquadramento */}
      <CoverPickerModal
        open={coverPickerOpen}
        currentCoverUrl={user.coverUrl ?? null}
        currentPositionX={user.coverPositionX ?? 50}
        currentPositionY={user.coverPositionY ?? 50}
        saving={savingMedia === 'cover'}
        onClose={() => {
          setCoverPickerOpen(false);
          if (returnToEditOnPickerClose) {
            setReturnToEditOnPickerClose(false);
            setEditProfileOpen(true);
          }
        }}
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

          {/* Capa + Avatar inline com ícones de câmera centralizados */}
          <div className="relative overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--bg-muted)]">
            <div className="relative h-28 w-full bg-[var(--bg)]">
              {coverBackdrop ? (
                <img
                  src={coverBackdrop}
                  alt="Prévia da capa"
                  loading="lazy"
                  decoding="async"
                  style={{ objectPosition: `${editCoverPosX}% ${editCoverPosY}%` }}
                  className="h-full w-full object-cover opacity-75"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-[11px] text-[var(--text-muted)]">
                  Sem capa selecionada
                </div>
              )}
              <button
                type="button"
                aria-label="Trocar imagem da capa"
                title="Trocar imagem da capa"
                onClick={() => {
                  setReturnToEditOnPickerClose(true);
                  setEditProfileOpen(false);
                  setCoverPickerOpen(true);
                }}
                className="absolute inset-0 flex items-center justify-center bg-[#0b101b]/25 transition-colors hover:bg-[#0b101b]/45"
              >
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/25 bg-[#0b101b]/80 text-white shadow-lg backdrop-blur">
                  <Camera className="h-4 w-4" aria-hidden="true" />
                </span>
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-3.5">
              <div className="flex items-center gap-3">
                <div className="relative -mt-8 h-16 w-16 shrink-0 overflow-hidden rounded-full border-2 border-[var(--bg-elevated)] bg-[var(--bg-elevated)] shadow-md">
                  {activeAvatarUrl ? (
                    <img
                      src={activeAvatarUrl}
                      alt={displayName}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center text-sm font-bold text-[var(--primary)]">
                      {initials}
                    </span>
                  )}
                  <button
                    type="button"
                    aria-label="Trocar foto ou avatar"
                    title="Trocar foto ou avatar"
                    onClick={() => {
                      setReturnToEditOnPickerClose(true);
                      setEditProfileOpen(false);
                      setAvatarPickerOpen(true);
                    }}
                    className="absolute inset-0 flex items-center justify-center rounded-full bg-[#0b101b]/45 text-white transition-colors hover:bg-[#0b101b]/65"
                  >
                    <Camera className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
                <div className="mt-1">
                  <p className="text-xs font-semibold text-[var(--text)]">Capa e avatar</p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Toque nos ícones de câmera para alterar.
                  </p>
                </div>
              </div>
            </div>

            {coverBackdrop ? (
              <div className="grid gap-3 border-t border-[var(--border)] bg-[var(--bg-elevated)]/60 px-4 py-3 sm:grid-cols-2">
                <label className="block space-y-1 text-[11px] font-medium text-[var(--text-muted)]">
                  <span>Ajuste horizontal da capa ({editCoverPosX}%)</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    aria-label="Ajuste horizontal da capa"
                    value={editCoverPosX}
                    onChange={(e) => setEditCoverPosX(Number(e.target.value))}
                    className="w-full accent-[var(--primary)]"
                  />
                </label>
                <label className="block space-y-1 text-[11px] font-medium text-[var(--text-muted)]">
                  <span>Ajuste vertical da capa ({editCoverPosY}%)</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    aria-label="Ajuste vertical da capa"
                    value={editCoverPosY}
                    onChange={(e) => setEditCoverPosY(Number(e.target.value))}
                    className="w-full accent-[var(--primary)]"
                  />
                </label>
              </div>
            ) : null}
          </div>

          <Input
            label="Nome de exibição"
            name="displayName"
            maxLength={100}
            value={editDisplayName}
            onChange={(event) => setEditDisplayName(event.target.value)}
            placeholder="Como você quer aparecer no Claquet"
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

          <div className="space-y-2.5 rounded-[12px] border border-[var(--border)] bg-[var(--bg-muted)]/50 p-3.5">
            <p className="text-xs font-semibold text-[var(--text)]">Redes sociais</p>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="social-instagram"
                  className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text)]"
                >
                  <SocialPlatformIcon platform="instagram" />
                  <span>Instagram</span>
                </label>
                <input
                  id="social-instagram"
                  name="instagram"
                  maxLength={120}
                  value={editInstagram}
                  onChange={(e) => setEditInstagram(e.target.value)}
                  placeholder="@seu_perfil"
                  className="w-full rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)] px-3.5 py-2.5 text-[13px] text-[var(--text)] placeholder:text-[var(--text-muted)]/80 transition-colors focus:border-[var(--primary)] focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="social-x"
                  className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text)]"
                >
                  <SocialPlatformIcon platform="x" />
                  <span>X (Twitter)</span>
                </label>
                <input
                  id="social-x"
                  name="x"
                  maxLength={120}
                  value={editX}
                  onChange={(e) => setEditX(e.target.value)}
                  placeholder="@seu_perfil"
                  className="w-full rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)] px-3.5 py-2.5 text-[13px] text-[var(--text)] placeholder:text-[var(--text-muted)]/80 transition-colors focus:border-[var(--primary)] focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="social-tiktok"
                  className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text)]"
                >
                  <SocialPlatformIcon platform="tiktok" />
                  <span>TikTok</span>
                </label>
                <input
                  id="social-tiktok"
                  name="tiktok"
                  maxLength={120}
                  value={editTiktok}
                  onChange={(e) => setEditTiktok(e.target.value)}
                  placeholder="@seu_perfil"
                  className="w-full rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)] px-3.5 py-2.5 text-[13px] text-[var(--text)] placeholder:text-[var(--text-muted)]/80 transition-colors focus:border-[var(--primary)] focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="social-letterboxd"
                  className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text)]"
                >
                  <SocialPlatformIcon platform="letterboxd" />
                  <span>Letterboxd</span>
                </label>
                <input
                  id="social-letterboxd"
                  name="letterboxd"
                  maxLength={120}
                  value={editLetterboxd}
                  onChange={(e) => setEditLetterboxd(e.target.value)}
                  placeholder="seu_usuario"
                  className="w-full rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)] px-3.5 py-2.5 text-[13px] text-[var(--text)] placeholder:text-[var(--text-muted)]/80 transition-colors focus:border-[var(--primary)] focus:outline-none"
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <label
                  htmlFor="social-website"
                  className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text)]"
                >
                  <SocialPlatformIcon platform="website" />
                  <span>Site pessoal</span>
                </label>
                <input
                  id="social-website"
                  name="website"
                  maxLength={120}
                  value={editWebsite}
                  onChange={(e) => setEditWebsite(e.target.value)}
                  placeholder="https://..."
                  className="w-full rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)] px-3.5 py-2.5 text-[13px] text-[var(--text)] placeholder:text-[var(--text-muted)]/80 transition-colors focus:border-[var(--primary)] focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="space-y-2.5 rounded-[12px] border border-[var(--border)] bg-[var(--bg-muted)]/50 p-3.5">
            <p className="text-xs font-semibold text-[var(--text)]">Privacidade</p>
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[13px] font-medium text-[var(--text)]">Perfil privado</p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Só você pode ver seu perfil. Seus seguidores, listas e estatísticas são mantidos.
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
                  Os títulos que você assiste e avalia aparecem no seu perfil público e no feed de quem te segue.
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
                    loading="lazy"
                    decoding="async"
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
