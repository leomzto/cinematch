'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import {
  Award,
  BarChart3,
  Camera,
  Check,
  Edit3,
  ImagePlus,
  KeyRound,
  Loader2,
  SlidersHorizontal,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import { AvatarPickerModal } from '@/components/profile/AvatarPickerModal';
import { ChangePasswordModal } from '@/components/profile/ChangePasswordModal';
import { CoverPickerModal } from '@/components/profile/CoverPickerModal';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { PageHeader } from '@/components/ui/PageHeader';
import { useAuth } from '@/context/AuthContext';
import {
  ApiError,
  checkUsernameAvailability,
  getCollections,
  getLibrary,
  getStatsOverview,
  getTmdbBackdropUrl,
  getTmdbPosterUrl,
} from '@/lib/api';
import type { LibraryItemDto, StatsOverviewDto } from '@/lib/types';

const USERNAME_REGEX = /^[a-z0-9_]{3,24}$/;

function normalizeUsername(raw: string): string {
  return raw.replace(/^@+/, '').replace(/\s+/g, '').toLowerCase();
}

export default function PerfilPage() {
  const { user, isAuthenticated, isLoading: authLoading, updateProfile } = useAuth();
  const [stats, setStats] = useState<StatsOverviewDto | null>(null);
  const [favorites, setFavorites] = useState<LibraryItemDto[]>([]);
  const [collectionsCount, setCollectionsCount] = useState<number>(0);

  const [avatarPickerOpen, setAvatarPickerOpen] = useState(false);
  const [coverPickerOpen, setCoverPickerOpen] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [editProfileOpen, setEditProfileOpen] = useState(false);

  const [editDisplayName, setEditDisplayName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<
    'idle' | 'invalid' | 'checking' | 'available' | 'taken'
  >('idle');
  const [savingProfileEdit, setSavingProfileEdit] = useState(false);
  const [profileEditError, setProfileEditError] = useState<string | null>(null);

  const [savingMedia, setSavingMedia] = useState<'avatar' | 'cover' | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [mediaFeedback, setMediaFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!editProfileOpen || !user) return;
    setEditDisplayName(user.displayName ?? '');
    setEditUsername(user.username ?? '');
    setUsernameStatus('idle');
    setProfileEditError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editProfileOpen]);

  useEffect(() => {
    if (!editProfileOpen || !user) return;
    const clean = normalizeUsername(editUsername);
    if (!clean) {
      setUsernameStatus('idle');
      return;
    }
    if (!USERNAME_REGEX.test(clean)) {
      setUsernameStatus('invalid');
      return;
    }
    if (clean === (user.username ?? '').toLowerCase()) {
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
  }, [editUsername, editProfileOpen, user]);

  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;

    async function loadProfileShowcase() {
      const [statsRes, favRes, colsRes] = await Promise.all([
        typeof getStatsOverview === 'function' ? getStatsOverview().catch(() => null) : null,
        typeof getLibrary === 'function'
          ? getLibrary({ tab: 'favorites', page: 1, limit: 4 }).catch(() => null)
          : null,
        typeof getCollections === 'function'
          ? getCollections({ includeDeleted: false }).catch(() => [])
          : [],
      ]);

      if (cancelled) return;
      if (statsRes) setStats(statsRes);
      if (favRes?.items) setFavorites(favRes.items.slice(0, 4));
      if (Array.isArray(colsRes)) setCollectionsCount(colsRes.length);
    }

    void loadProfileShowcase();
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated]);

  if (authLoading) {
    return (
      <div className="space-y-6">
        <div className="h-24 animate-pulse rounded-[8px] bg-[var(--bg-elevated)]" />
        <div className="h-64 animate-pulse rounded-[8px] bg-[var(--bg-elevated)]" />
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
            atalhos para preferências.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/login"
              className="rounded-[6px] bg-[var(--primary)] px-5 py-2.5 text-[13px] font-bold text-[var(--primary-foreground)] hover:bg-[var(--primary-hover)]"
            >
              Entrar
            </Link>
            <Link
              href="/cadastro"
              className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-5 py-2.5 text-[13px] font-semibold text-[var(--text)]"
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

  const activeAvatarUrl = user.avatarUrl ?? null;
  const activeCoverUrl = user.coverUrl ?? null;
  const coverBackdrop = activeCoverUrl || fallbackCoverBackdrop;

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

  async function handleSaveCover(nextCoverUrl: string | null) {
    setMediaError(null);
    setMediaFeedback(null);
    setSavingMedia('cover');
    try {
      await updateProfile({ coverUrl: nextCoverUrl });
      setMediaFeedback(
        nextCoverUrl ? 'Capa do perfil atualizada!' : 'Capa do perfil removida.',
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

  async function handleSaveProfileEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProfileEditError(null);
    setMediaFeedback(null);
    const cleanUsername = normalizeUsername(editUsername);
    if (!USERNAME_REGEX.test(cleanUsername)) {
      setProfileEditError(
        'O @username deve ter de 3 a 24 caracteres usando apenas letras, números e underline.',
      );
      return;
    }
    if (usernameStatus === 'taken') {
      setProfileEditError('Este @username já está em uso. Escolha outro.');
      return;
    }

    setSavingProfileEdit(true);
    try {
      await updateProfile({
        username: cleanUsername,
        displayName: editDisplayName.trim() || null,
      });
      setEditProfileOpen(false);
      setMediaFeedback('Dados do perfil atualizados com sucesso!');
    } catch (err) {
      setProfileEditError(
        err instanceof ApiError ? err.message : 'Não foi possível atualizar o perfil.',
      );
    } finally {
      setSavingProfileEdit(false);
    }
  }

  const topGenresText =
    stats && stats.topGenres.length > 0
      ? `Explorando ${stats.topGenres
          .slice(0, 3)
          .map((g) => g.name.toLowerCase())
          .join(', ')} e novas descobertas fora da rota.`
      : 'Colecionando histórias, não só finais. Um pé em cada gênero que marca memória.';

  return (
    <div className="space-y-9">
      <PageHeader
        eyebrow="O CINEMA PELO SEU OLHAR"
        title="Meu perfil"
        subtitle="Seu repertório diz muito sobre você."
      />

      {mediaError ? <AlertBanner variant="error" message={mediaError} /> : null}
      {mediaFeedback ? <AlertBanner variant="success" message={mediaFeedback} /> : null}

      {/* Capa + Avatar sobreposto + Info principal (Figma 09) */}
      <section className="space-y-6">
        <div className="relative h-[180px] overflow-hidden rounded-[8px] border border-[var(--border)]/70 bg-gradient-to-br from-[#1c2127] via-[#15191d] to-[#261f12] sm:h-[210px]">
          {coverBackdrop ? (
            <img
              src={coverBackdrop}
              alt="Capa do perfil"
              className="h-full w-full object-cover opacity-65"
            />
          ) : null}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[#0b0b0e]/35"
          />

          <div className="absolute right-3 bottom-3 z-10 flex items-center gap-2">
            {activeCoverUrl ? (
              <button
                type="button"
                disabled={savingMedia !== null}
                onClick={() => void handleSaveCover(null)}
                aria-label="Remover capa"
                className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-white/15 bg-[#0f1214]/85 px-2.5 text-[11px] font-medium text-[#f5f6f7] backdrop-blur hover:border-rose-400/50 hover:text-rose-300 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Remover capa
              </button>
            ) : null}
            <button
              type="button"
              disabled={savingMedia !== null}
              onClick={() => setCoverPickerOpen(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-white/15 bg-[#0f1214]/85 px-3 text-[11px] font-semibold text-[#f5f6f7] backdrop-blur transition-colors hover:border-[var(--gold)]/70 hover:text-[var(--gold)] disabled:opacity-50"
            >
              <ImagePlus className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
              {savingMedia === 'cover' ? 'Salvando...' : 'Alterar capa'}
            </button>
          </div>
        </div>

        <div className="relative px-2 sm:px-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:gap-6">
              <div className="relative -mt-16 w-[112px] shrink-0">
                <div className="flex h-[112px] w-[112px] items-center justify-center overflow-hidden rounded-full border-4 border-[var(--bg)] bg-[var(--primary-tint)] text-[30px] font-bold text-[var(--gold)] shadow-xl">
                  {activeAvatarUrl ? (
                    <img
                      src={activeAvatarUrl}
                      alt={`Foto de perfil de ${displayName}`}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    initials || <UserIcon className="h-10 w-10" aria-hidden="true" />
                  )}
                </div>
                <button
                  type="button"
                  disabled={savingMedia !== null}
                  onClick={() => setAvatarPickerOpen(true)}
                  aria-label="Alterar foto de perfil"
                  title="Alterar foto de perfil"
                  className="absolute right-0 bottom-0 inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--gold)] shadow-md transition-colors hover:border-[var(--gold)] hover:bg-[var(--bg-muted)] disabled:opacity-50"
                >
                  <Camera className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="space-y-1">
                <h2 className="font-display text-[34px] font-medium leading-tight text-[var(--text)] sm:text-[39px]">
                  {displayName}
                </h2>
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-muted)]">
                  <span>
                    {handle} &nbsp;·&nbsp; Por aqui desde {memberSince}
                  </span>
                  {activeAvatarUrl ? (
                    <button
                      type="button"
                      disabled={savingMedia !== null}
                      onClick={() => void handleSaveAvatar(null)}
                      className="text-[11px] font-medium text-[var(--danger-text)] hover:underline disabled:opacity-50"
                    >
                      Remover foto de perfil
                    </button>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setEditProfileOpen(true)}
                className="inline-flex h-[42px] shrink-0 items-center justify-center gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-4 text-[12px] font-bold text-[var(--text)] transition-colors hover:border-[var(--gold)]/45"
              >
                <Edit3 className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
                <span>Editar perfil</span>
              </button>
              <button
                type="button"
                onClick={() => setPasswordModalOpen(true)}
                className="inline-flex h-[42px] shrink-0 items-center justify-center gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-4 text-[12px] font-bold text-[var(--text)] transition-colors hover:border-[var(--gold)]/45"
              >
                <KeyRound className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
                <span>Alterar senha</span>
              </button>
            </div>
          </div>

          <p className="mt-5 max-w-2xl text-[14px] leading-relaxed text-[var(--text)]/90">
            {topGenresText}
          </p>
        </div>
      </section>

      {/* Divisor + 4 KPIs editoriais (Figma 09) */}
      <section className="grid grid-cols-2 gap-6 border-y border-[var(--border)] py-7 sm:grid-cols-4">
        <div className="space-y-1">
          <p className="text-[31px] font-normal leading-none text-[var(--text)]">
            {stats?.totals.watchedMovies ?? 0}
          </p>
          <p className="text-[10px] text-[var(--text-muted)]">filmes assistidos</p>
        </div>
        <div className="space-y-1">
          <p className="text-[31px] font-normal leading-none text-[var(--text)]">
            {stats?.totals.watchedSeries ?? 0}
          </p>
          <p className="text-[10px] text-[var(--text-muted)]">séries assistidas</p>
        </div>
        <div className="space-y-1">
          <p className="text-[31px] font-normal leading-none text-[var(--text)]">
            {collectionsCount}
          </p>
          <p className="text-[10px] text-[var(--text-muted)]">listas criadas</p>
        </div>
        <div className="space-y-1">
          <p className="text-[31px] font-normal leading-none text-[var(--text)]">
            {stats?.topGenres.length ?? 0}
          </p>
          <p className="text-[10px] text-[var(--text-muted)]">gêneros explorados</p>
        </div>
      </section>

      {/* As histórias que me definem (Figma 09) */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <h2 className="font-display text-[30px] font-medium text-[var(--text)] sm:text-[32px]">
            As histórias que me definem
          </h2>
          <Link
            href="/biblioteca"
            className="text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--gold)]"
          >
            Ver minha coleção →
          </Link>
        </div>

        {favorites.length > 0 ? (
          <div className="grid grid-cols-2 gap-5 sm:grid-cols-4">
            {favorites.map((item) => (
              <Link
                key={item.content.id}
                href={`/conteudo/${item.content.id}`}
                className="group space-y-2.5"
              >
                <div className="overflow-hidden rounded-[5px] border border-[var(--border)]/70 bg-[var(--bg-muted)]">
                  <img
                    src={
                      getTmdbBackdropUrl(item.content.backdropPath, 'w780') ||
                      getTmdbPosterUrl(item.content.posterPath, 'w500')
                    }
                    alt={`Favorito: ${item.content.title}`}
                    className="aspect-[230/196] w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                </div>
                <p className="truncate text-[14px] font-semibold text-[var(--text)] group-hover:text-[var(--gold)]">
                  {item.content.title}
                </p>
              </Link>
            ))}
          </div>
        ) : (
          <Card className="space-y-3 text-center">
            <p className="font-display text-[24px] font-medium text-[var(--text)]">
              Escolha seus primeiros favoritos
            </p>
            <p className="text-[12px] text-[var(--text-muted)]">
              Marque até 4 filmes ou séries como Favoritos na sua coleção para exibi-los aqui.
            </p>
            <div className="pt-1">
              <Link
                href="/biblioteca"
                className="inline-flex rounded-[6px] bg-[var(--primary)] px-4 py-2 text-[12px] font-bold text-[var(--primary-foreground)]"
              >
                Abrir Minha coleção
              </Link>
            </div>
          </Card>
        )}
      </section>

      {/* Atalhos profundos de perfil & analytics */}
      <section className="grid gap-4 border-t border-[var(--border)] pt-7 sm:grid-cols-3">
        <Link
          href="/perfil/gosto"
          className="flex items-center gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] p-4 transition-colors hover:border-[var(--gold)]/45"
        >
          <SlidersHorizontal className="h-5 w-5 shrink-0 text-[var(--gold)]" aria-hidden="true" />
          <div>
            <p className="text-[13px] font-semibold text-[var(--text)]">Perfil de Gosto</p>
            <p className="text-[11px] text-[var(--text-muted)]">Calibrar pesos e aprendizado SMART</p>
          </div>
        </Link>
        <Link
          href="/estatisticas"
          className="flex items-center gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] p-4 transition-colors hover:border-[var(--gold)]/45"
        >
          <BarChart3 className="h-5 w-5 shrink-0 text-[var(--gold)]" aria-hidden="true" />
          <div>
            <p className="text-[13px] font-semibold text-[var(--text)]">Estatísticas</p>
            <p className="text-[11px] text-[var(--text-muted)]">Métricas anuais e exportação JSON</p>
          </div>
        </Link>
        <Link
          href="/retrospectiva"
          className="flex items-center gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] p-4 transition-colors hover:border-[var(--gold)]/45"
        >
          <Award className="h-5 w-5 shrink-0 text-[var(--gold)]" aria-hidden="true" />
          <div>
            <p className="text-[13px] font-semibold text-[var(--text)]">Retrospectiva</p>
            <p className="text-[11px] text-[var(--text-muted)]">Resumo visual do seu ano no cinema</p>
          </div>
        </Link>
      </section>

      <AvatarPickerModal
        open={avatarPickerOpen}
        currentAvatarUrl={activeAvatarUrl}
        saving={savingMedia === 'avatar'}
        onSelectAvatar={handleSaveAvatar}
        onClose={() => setAvatarPickerOpen(false)}
      />

      <CoverPickerModal
        open={coverPickerOpen}
        currentCoverUrl={activeCoverUrl}
        saving={savingMedia === 'cover'}
        onSelectCover={handleSaveCover}
        onClose={() => setCoverPickerOpen(false)}
      />

      <ChangePasswordModal
        open={passwordModalOpen}
        onClose={() => setPasswordModalOpen(false)}
        onSuccess={() => setMediaFeedback('Senha alterada com sucesso!')}
      />

      <Modal
        open={editProfileOpen}
        onClose={() => setEditProfileOpen(false)}
        title="Editar perfil"
        description="Atualize seu nome de exibição e seu identificador único @username."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={(event) => void handleSaveProfileEdit(event)} className="space-y-4">
          <Input
            label="Nome de exibição"
            name="profile-displayName"
            value={editDisplayName}
            onChange={(event) => setEditDisplayName(event.target.value)}
            placeholder="Seu nome no CineMatch"
            disabled={savingProfileEdit}
          />
          <div className="space-y-1.5">
            <label
              htmlFor="profile-username"
              className="block text-[13px] font-medium text-[var(--text)]"
            >
              @username
            </label>
            <div className="relative flex items-center">
              <span className="pointer-events-none absolute left-3.5 text-sm font-semibold text-[var(--gold)]">
                @
              </span>
              <input
                id="profile-username"
                name="profile-username"
                type="text"
                value={editUsername}
                onChange={(event) => setEditUsername(normalizeUsername(event.target.value))}
                disabled={savingProfileEdit}
                required
                className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] py-2.5 pl-8 pr-9 text-[13px] text-[var(--text)] focus:border-[var(--gold)]/70 focus:outline-none disabled:opacity-60"
              />
              {usernameStatus === 'checking' ? (
                <Loader2 className="absolute right-3 h-4 w-4 animate-spin text-[var(--text-muted)]" />
              ) : usernameStatus === 'available' ? (
                <Check className="absolute right-3 h-4 w-4 text-emerald-400" />
              ) : usernameStatus === 'taken' || usernameStatus === 'invalid' ? (
                <X className="absolute right-3 h-4 w-4 text-[var(--danger-text)]" />
              ) : null}
            </div>
            {usernameStatus === 'taken' ? (
              <p className="text-xs text-[var(--danger-text)]">Este @username já está em uso.</p>
            ) : usernameStatus === 'invalid' ? (
              <p className="text-xs text-[var(--danger-text)]">
                Use de 3 a 24 caracteres (letras, números e underline).
              </p>
            ) : usernameStatus === 'available' ? (
              <p className="text-xs text-emerald-400">@{normalizeUsername(editUsername)} disponível.</p>
            ) : null}
          </div>

          {profileEditError ? <AlertBanner variant="error" message={profileEditError} /> : null}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setEditProfileOpen(false)}
              disabled={savingProfileEdit}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={savingProfileEdit}>
              {savingProfileEdit ? 'Salvando...' : 'Salvar perfil'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
