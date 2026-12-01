'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  Award,
  BarChart3,
  Camera,
  Edit3,
  ImagePlus,
  SlidersHorizontal,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Card } from '@/components/ui/Card';
import { PageHeader } from '@/components/ui/PageHeader';
import { useAuth } from '@/context/AuthContext';
import { compressImageFile } from '@/lib/image-upload';
import {
  ApiError,
  getCollections,
  getLibrary,
  getStatsOverview,
  getTmdbBackdropUrl,
  getTmdbPosterUrl,
} from '@/lib/api';
import type { LibraryItemDto, StatsOverviewDto } from '@/lib/types';

export default function PerfilPage() {
  const { user, isAuthenticated, isLoading: authLoading, updateProfile } = useAuth();
  const [stats, setStats] = useState<StatsOverviewDto | null>(null);
  const [favorites, setFavorites] = useState<LibraryItemDto[]>([]);
  const [collectionsCount, setCollectionsCount] = useState<number>(0);

  const [avatarPreview, setAvatarPreview] = useState<string | null | undefined>(undefined);
  const [coverPreview, setCoverPreview] = useState<string | null | undefined>(undefined);
  const [savingMedia, setSavingMedia] = useState<'avatar' | 'cover' | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [mediaFeedback, setMediaFeedback] = useState<string | null>(null);

  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);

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

  const displayName = user.displayName?.trim() || user.email.split('@')[0];
  const handle = `@${(user.email.split('@')[0] || 'cinema').replace(/[^a-zA-Z0-9_]/g, '').toLowerCase()}`;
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

  const activeAvatarUrl = avatarPreview !== undefined ? avatarPreview : (user.avatarUrl ?? null);
  const activeCoverUrl = coverPreview !== undefined ? coverPreview : (user.coverUrl ?? null);
  const coverBackdrop = activeCoverUrl || fallbackCoverBackdrop;

  async function handleImageUpload(kind: 'avatar' | 'cover', event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setMediaError(null);
    setMediaFeedback(null);
    setSavingMedia(kind);

    try {
      const dataUrl = await compressImageFile(
        file,
        kind === 'avatar'
          ? { maxWidth: 400, maxHeight: 400, quality: 0.84 }
          : { maxWidth: 1440, maxHeight: 540, quality: 0.82 },
      );

      if (kind === 'avatar') {
        setAvatarPreview(dataUrl);
        await updateProfile({ avatarUrl: dataUrl });
        setMediaFeedback('Foto de perfil atualizada!');
      } else {
        setCoverPreview(dataUrl);
        await updateProfile({ coverUrl: dataUrl });
        setMediaFeedback('Foto de capa atualizada!');
      }
    } catch (err) {
      if (kind === 'avatar') setAvatarPreview(undefined);
      else setCoverPreview(undefined);
      setMediaError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Não foi possível salvar a imagem.',
      );
    } finally {
      setSavingMedia(null);
    }
  }

  async function handleRemoveMedia(kind: 'avatar' | 'cover') {
    setMediaError(null);
    setMediaFeedback(null);
    setSavingMedia(kind);
    try {
      if (kind === 'avatar') {
        setAvatarPreview(null);
        await updateProfile({ avatarUrl: null });
        setMediaFeedback('Foto de perfil removida.');
      } else {
        setCoverPreview(null);
        await updateProfile({ coverUrl: null });
        setMediaFeedback('Foto de capa removida.');
      }
    } catch (err) {
      if (kind === 'avatar') setAvatarPreview(undefined);
      else setCoverPreview(undefined);
      setMediaError(
        err instanceof ApiError ? err.message : 'Não foi possível remover a imagem.',
      );
    } finally {
      setSavingMedia(null);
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

      <input
        ref={avatarInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        aria-label="Selecionar foto de perfil"
        onChange={(e) => void handleImageUpload('avatar', e)}
        className="sr-only"
      />
      <input
        ref={coverInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        aria-label="Selecionar foto de capa"
        onChange={(e) => void handleImageUpload('cover', e)}
        className="sr-only"
      />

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
                onClick={() => void handleRemoveMedia('cover')}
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
              onClick={() => coverInputRef.current?.click()}
              className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-white/15 bg-[#0f1214]/85 px-3 text-[11px] font-semibold text-[#f5f6f7] backdrop-blur transition-colors hover:border-[var(--gold)]/70 hover:text-[var(--gold)] disabled:opacity-50"
            >
              <ImagePlus className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
              {savingMedia === 'cover' ? 'Enviando...' : 'Alterar capa'}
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
                  onClick={() => avatarInputRef.current?.click()}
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
                      onClick={() => void handleRemoveMedia('avatar')}
                      className="text-[11px] font-medium text-[var(--danger-text)] hover:underline disabled:opacity-50"
                    >
                      Remover foto de perfil
                    </button>
                  ) : null}
                </div>
              </div>
            </div>

            <Link
              href="/configuracoes"
              className="inline-flex h-[42px] shrink-0 items-center justify-center gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-5 text-[12px] font-bold text-[var(--text)] transition-colors hover:border-[var(--gold)]/45"
            >
              <Edit3 className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
              <span>Editar perfil</span>
            </Link>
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
    </div>
  );
}
