'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Award, BarChart3, Edit3, SlidersHorizontal, User as UserIcon } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { PageHeader } from '@/components/ui/PageHeader';
import { useAuth } from '@/context/AuthContext';
import {
  getCollections,
  getLibrary,
  getStatsOverview,
  getTmdbBackdropUrl,
  getTmdbPosterUrl,
} from '@/lib/api';
import type { LibraryItemDto, StatsOverviewDto } from '@/lib/types';

export default function PerfilPage() {
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const [stats, setStats] = useState<StatsOverviewDto | null>(null);
  const [favorites, setFavorites] = useState<LibraryItemDto[]>([]);
  const [collectionsCount, setCollectionsCount] = useState<number>(0);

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

  const coverBackdrop = favorites[0]?.content
    ? getTmdbBackdropUrl(favorites[0].content.backdropPath, 'w1280') ||
      getTmdbPosterUrl(favorites[0].content.posterPath, 'w780')
    : null;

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

      {/* Capa + Avatar sobreposto + Info principal (Figma 09) */}
      <section className="space-y-6">
        <div className="relative h-[180px] overflow-hidden rounded-[8px] border border-[var(--border)]/70 bg-gradient-to-br from-[#2a1720] via-[#111116] to-[#25231f] sm:h-[200px]">
          {coverBackdrop ? (
            <img
              src={coverBackdrop}
              alt=""
              aria-hidden="true"
              className="h-full w-full object-cover opacity-55"
            />
          ) : null}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[#0b0b0e]/40"
          />
        </div>

        <div className="relative px-2 sm:px-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:gap-6">
              <div className="-mt-16 flex h-[112px] w-[112px] shrink-0 items-center justify-center rounded-full border-4 border-[var(--bg)] bg-[var(--primary-tint)] text-[30px] font-bold text-[var(--gold)] shadow-xl">
                {initials || <UserIcon className="h-10 w-10" aria-hidden="true" />}
              </div>

              <div className="space-y-1">
                <h2 className="font-display text-[34px] font-medium leading-tight text-[var(--text)] sm:text-[39px]">
                  {displayName}
                </h2>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {handle} &nbsp;·&nbsp; Por aqui desde {memberSince}
                </p>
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
