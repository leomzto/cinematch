'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Download,
  Film,
  Flame,
  Globe2,
  RefreshCw,
  Star,
  Tv,
  Users,
} from 'lucide-react';
import { MAX_RATING_BUCKETS } from '@claquet/shared';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { PageHeader } from '@/components/ui/PageHeader';
import { useAuth } from '@/context/AuthContext';
import { ApiError, getStatsOverview } from '@/lib/api';
import type { StatsOverviewDto } from '@/lib/types';

const ROLE_LABELS: Record<string, string> = {
  ACTOR: 'Atuação',
  DIRECTOR: 'Direção',
  CREATOR: 'Criação',
  WRITER: 'Roteiro',
  PRODUCER: 'Produção',
  OTHER: 'Equipe',
};

function formatMinutes(totalMinutes: number): string {
  if (!totalMinutes || totalMinutes <= 0) return '0h';
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours === 0) return `${mins}min`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}min`;
}

function formatMonthLabel(monthKey: string): string {
  // Supports '2026-01', '01', 'Jan', etc.
  const parts = monthKey.split('-');
  const numStr = parts.length > 1 ? parts[1] : parts[0];
  const monthIndex = Number(numStr) - 1;
  const labels = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  if (Number.isInteger(monthIndex) && monthIndex >= 0 && monthIndex < 12) {
    return labels[monthIndex];
  }
  return monthKey;
}

export default function EstatisticasPage() {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const currentYear = new Date().getUTCFullYear();

  const [selectedYear, setSelectedYear] = useState<string>('');
  const [overview, setOverview] = useState<StatsOverviewDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedWrapped, setCopiedWrapped] = useState(false);
  const statsSeqRef = useRef(0);

  const loadData = useCallback(async () => {
    if (!isAuthenticated) return;
    const seq = ++statsSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const yearNum = selectedYear ? Number(selectedYear) : undefined;
      const statsRes = await getStatsOverview(Number.isFinite(yearNum) ? yearNum : undefined);
      if (seq !== statsSeqRef.current) return;
      setOverview(statsRes);
    } catch (err) {
      if (seq !== statsSeqRef.current) return;
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível carregar suas estatísticas.',
      );
    } finally {
      if (seq === statsSeqRef.current) setLoading(false);
    }
  }, [isAuthenticated, selectedYear]);

  useEffect(() => {
    if (isAuthenticated) {
      void loadData();
    }
  }, [isAuthenticated, loadData]);

  const yearOptions = useMemo(() => {
    const years = new Set<number>(overview?.availableYears ?? []);
    years.add(currentYear);
    return Array.from(years).sort((a, b) => b - a);
  }, [overview?.availableYears, currentYear]);

  const ratingBuckets = useMemo(() => {
    const map = new Map<number, number>();
    for (const item of overview?.ratings.distribution ?? []) {
      map.set(item.rating, item.count);
    }
    return Array.from({ length: MAX_RATING_BUCKETS }, (_, idx) => MAX_RATING_BUCKETS - idx).map(
      (rating) => ({
        rating,
        count: map.get(rating) ?? 0,
      }),
    );
  }, [overview]);

  const maxRatingCount = useMemo(
    () => Math.max(1, ...ratingBuckets.map((b) => b.count)),
    [ratingBuckets],
  );

  const maxMonthlyTotal = useMemo(() => {
    const list = overview?.monthlyActivity ?? [];
    return Math.max(1, ...list.map((m) => m.movies + m.episodes + m.sessions));
  }, [overview]);

  const [annualGoal, setAnnualGoal] = useState<number>(50);
  const [customGoalInput, setCustomGoalInput] = useState<string>('50');

  useEffect(() => {
    try {
      const saved = Number(window.localStorage.getItem('claquet_annual_movie_goal'));
      if (Number.isFinite(saved) && saved >= 1 && saved <= 2000) {
        setAnnualGoal(saved);
        setCustomGoalInput(String(saved));
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  if (authLoading) {
    return (
      <div className="mx-auto max-w-2xl py-12 text-center text-sm text-[var(--text-muted)]">
        Carregando sessão...
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <Card className="mx-auto max-w-lg space-y-4 text-center">
        <h1 className="text-2xl font-bold text-[var(--text)]">Entre para ver suas estatísticas</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Acompanhe horas assistidas, distribuição de notas em baldes e sequências.
        </p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <Link
            href="/login"
            className="touch-manipulation rounded-[6px] bg-[var(--primary)] px-5 py-2.5 text-sm font-semibold text-[var(--primary-foreground)]"
          >
            Entrar
          </Link>
          <Link
            href="/cadastro"
            className="touch-manipulation rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-5 py-2.5 text-sm font-medium text-[var(--text)]"
          >
            Criar conta
          </Link>
        </div>
      </Card>
    );
  }

  const maxGenreCount = Math.max(1, ...(overview?.topGenres ?? []).map((g) => g.count));
  const maxDecadeCount = Math.max(1, ...(overview?.byDecade ?? []).map((d) => d.count));
  const maxCountryCount = Math.max(1, ...(overview?.topCountries ?? []).map((c) => c.count));
  const maxPeopleCount = Math.max(1, ...(overview?.topPeople ?? []).map((p) => p.count));

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Análises do seu cinema"
        title="Estatísticas"
        subtitle="Panorama completo do seu histórico, distribuição de notas (N2) e gêneros."
        className="border-b border-[var(--border-subtle)] pb-5"
        actions={
          <>
            <label htmlFor="stats-year-select" className="text-xs font-medium text-[var(--text-muted)]">
              Ano de referência:
            </label>
            <select
              id="stats-year-select"
              aria-label="Selecionar ano das estatísticas"
              value={selectedYear}
              onChange={(event) => setSelectedYear(event.target.value)}
              className="touch-manipulation rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text)]"
            >
              <option value="">Padrão ({overview?.year ?? currentYear})</option>
              {yearOptions.map((y) => (
                <option key={y} value={String(y)}>
                  {y}
                </option>
              ))}
            </select>

            <Button
              variant="secondary"
              disabled={loading}
              onClick={() => void loadData()}
              aria-label="Atualizar estatísticas"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              Atualizar
            </Button>
            {overview ? (
              <Button
                variant="secondary"
                onClick={() => {
                  const blob = new Blob([JSON.stringify(overview, null, 2)], {
                    type: 'application/json;charset=utf-8',
                  });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `claquet-estatisticas-${selectedYear || overview.year || currentYear}.json`;
                  document.body.appendChild(a);
                  a.click();
                  a.remove();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                }}
              >
                Exportar JSON
              </Button>
            ) : null}
          </>
        }
      />

      {error ? <AlertBanner variant="error" message={error} /> : null}

      {loading && !overview ? (
        <Card className="py-12 text-center text-sm text-[var(--text-muted)]">
          Carregando estatísticas...
        </Card>
      ) : overview ? (
        <>
          {overview.totals.watchedMovies === 0 &&
          overview.totals.watchedEpisodes === 0 &&
          overview.totals.totalSessions === 0 &&
          overview.totals.totalDiaryEntries === 0 ? (
            <Card className="space-y-3 border-[var(--primary)]/30 bg-[var(--bg-elevated)] p-6 text-center">
              <h2 className="text-lg font-bold text-[var(--text)]">
                Seu painel de estatísticas ainda está vazio
              </h2>
              <p className="mx-auto max-w-lg text-sm text-[var(--text-muted)]">
                Explore filmes e séries para marcar o que já assistiu ou registre suas primeiras
                sessões no histórico para desbloquear gráficos, recordes e o seu Claquet Wrapped.
              </p>
              <div className="flex flex-wrap justify-center gap-3 pt-1">
                <Link
                  href="/descoberta"
                  className="touch-manipulation rounded-[6px] bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)]"
                >
                  Explorar catálogo
                </Link>
                <Link
                  href="/historico"
                  className="touch-manipulation rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-4 py-2 text-sm font-medium text-[var(--text)] hover:bg-[var(--bg)]"
                >
                  Ir para o histórico
                </Link>
              </div>
            </Card>
          ) : null}

          {/* Claquet Wrapped — Cartão Resumo Compartilhável */}
          <Card className="flex flex-wrap items-center justify-between gap-4 border-[var(--primary)]/30 bg-gradient-to-r from-[var(--primary)]/10 via-[var(--surface)] to-emerald-500/10 p-5">
            <div className="space-y-1">
              <p className="text-xs font-bold uppercase tracking-wider text-[var(--primary)]">
                Claquet Wrapped · Em {selectedYear || (overview.year ?? currentYear)}
              </p>
              <p className="text-sm font-semibold text-[var(--text)]">
                {overview.yearTotals?.watchedMovies ?? overview.totals.watchedMovies} filmes em{' '}
                {selectedYear || (overview.year ?? currentYear)} ·{' '}
                {overview.totals.watchedSeries} séries ({overview.totals.watchedEpisodes} episódios no histórico total) ·{' '}
                {overview.totals.favoritesCount} favoritos
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="primary"
                onClick={() => {
                  if (!overview || typeof document === 'undefined') return;
                  const canvas = document.createElement('canvas');
                  canvas.width = 1080;
                  canvas.height = 1350;
                  const ctx = canvas.getContext('2d');
                  if (!ctx) {
                    setError('Não foi possível inicializar o canvas para o cartão Wrapped.');
                    return;
                  }

                  const yearLabel = String(selectedYear || (overview.year ?? currentYear));
                  const totalMinutes = overview.yearTotals?.totalWatchMinutes ?? overview.totals.totalWatchMinutes ?? 0;
                  const hoursWatched = Math.round(totalMinutes / 60);
                  const titlesWatched =
                    (overview.yearTotals?.watchedMovies ?? overview.totals.watchedMovies) +
                    (overview.yearTotals?.watchedSeries ?? overview.totals.watchedSeries);
                  const avgBuckets =
                    overview.ratings?.averageEffectiveRating != null
                      ? `${overview.ratings.averageEffectiveRating.toFixed(1)} / ${MAX_RATING_BUCKETS}`
                      : '—';
                  const topGenres = (overview.topGenres ?? []).slice(0, 5);

                  const grad = ctx.createLinearGradient(0, 0, 1080, 1350);
                  grad.addColorStop(0, '#0B0D14');
                  grad.addColorStop(0.55, '#131726');
                  grad.addColorStop(1, '#1B1124');
                  ctx.fillStyle = grad;
                  ctx.fillRect(0, 0, 1080, 1350);

                  ctx.fillStyle = '#F5C518';
                  ctx.font = 'bold 34px sans-serif';
                  ctx.fillText(`CLAQUET WRAPPED · ${yearLabel}`, 80, 120);

                  ctx.fillStyle = '#FFFFFF';
                  ctx.font = 'bold 64px sans-serif';
                  ctx.fillText('Seu ano no cinema', 80, 200);

                  const statsBlocks = [
                    { label: 'HORAS ASSISTIDAS', value: `${hoursWatched}h` },
                    { label: 'TÍTULOS VISTOS', value: String(titlesWatched) },
                    { label: 'MÉDIA DE BALDES', value: avgBuckets },
                  ];

                  statsBlocks.forEach((block, idx) => {
                    const y = 280 + idx * 190;
                    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
                    ctx.fillRect(80, y, 920, 150);
                    ctx.fillStyle = '#A1A1AA';
                    ctx.font = 'bold 24px sans-serif';
                    ctx.fillText(block.label, 116, y + 52);
                    ctx.fillStyle = '#FFFFFF';
                    ctx.font = 'bold 54px sans-serif';
                    ctx.fillText(block.value, 116, y + 118);
                  });

                  ctx.fillStyle = '#F5C518';
                  ctx.font = 'bold 28px sans-serif';
                  ctx.fillText('TOP GÊNEROS DO ANO', 80, 910);

                  if (topGenres.length === 0) {
                    ctx.fillStyle = '#A1A1AA';
                    ctx.font = '32px sans-serif';
                    ctx.fillText('Nenhum gênero registrado ainda', 80, 970);
                  } else {
                    topGenres.forEach((g, idx) => {
                      ctx.fillStyle = '#FFFFFF';
                      ctx.font = 'bold 34px sans-serif';
                      ctx.fillText(`${idx + 1}. ${g.name} (${g.count})`, 80, 970 + idx * 56);
                    });
                  }

                  ctx.fillStyle = '#71717A';
                  ctx.font = '24px sans-serif';
                  ctx.fillText('claquet.app', 80, 1275);

                  const triggerDownload = (href: string, revokeAfter: boolean) => {
                    const a = document.createElement('a');
                    a.href = href;
                    a.download = 'claquet-wrapped.png';
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    if (revokeAfter) {
                      setTimeout(() => URL.revokeObjectURL(href), 1000);
                    }
                  };

                  if (typeof canvas.toBlob === 'function') {
                    canvas.toBlob((blob) => {
                      if (blob) {
                        triggerDownload(URL.createObjectURL(blob), true);
                      } else if (typeof canvas.toDataURL === 'function') {
                        triggerDownload(canvas.toDataURL('image/png'), false);
                      }
                    }, 'image/png');
                  } else if (typeof canvas.toDataURL === 'function') {
                    triggerDownload(canvas.toDataURL('image/png'), false);
                  }
                }}
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Baixar Cartão Wrapped (PNG)
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  const summary = `🎬 Meu Claquet Wrapped (${overview.year ?? currentYear}): ${overview.yearTotals?.watchedMovies ?? overview.totals.watchedMovies} filmes no ano (${overview.totals.watchedMovies} no total), ${overview.totals.watchedSeries} séries (${overview.totals.watchedEpisodes} eps) e ${overview.totals.favoritesCount} favoritos!`;
                  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                    void navigator.clipboard
                      .writeText(summary)
                      .then(() => {
                        setCopiedWrapped(true);
                        window.setTimeout(() => setCopiedWrapped(false), 2000);
                      })
                      .catch(() => {
                        setError('Não foi possível copiar o resumo.');
                      });
                  }
                }}
              >
                {copiedWrapped ? 'Resumo copiado!' : 'Copiar Resumo Wrapped'}
              </Button>
            </div>
          </Card>

          {/* Meta Anual de Cinema */}
          <Card className="space-y-3 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Meta Anual de Filmes ({overview.year ?? currentYear})
                </p>
                <p className="text-sm font-semibold text-[var(--text)]">
                  {overview.yearTotals?.watchedMovies ?? 0} de {annualGoal} filmes assistidos (
                  {Math.min(
                    100,
                    Math.round(((overview.yearTotals?.watchedMovies ?? 0) / Math.max(1, annualGoal)) * 100),
                  )}
                  %)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {[20, 50, 100].map((target) => (
                  <button
                    key={target}
                    type="button"
                    onClick={() => {
                      setAnnualGoal(target);
                      setCustomGoalInput(String(target));
                      if (typeof window !== 'undefined') {
                        window.localStorage.setItem('claquet_annual_movie_goal', String(target));
                      }
                    }}
                    className={`rounded-lg px-2.5 py-1 text-xs font-bold transition-colors ${
                      annualGoal === target
                        ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                        : 'border border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)]'
                    }`}
                  >
                    {target}
                  </button>
                ))}
                <label className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)]">
                  <span className="sr-only">Meta anual personalizada</span>
                  <input
                    type="number"
                    min={1}
                    max={2000}
                    value={customGoalInput}
                    onChange={(e) => {
                      setCustomGoalInput(e.target.value);
                      const parsed = Number(e.target.value);
                      if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 2000) {
                        const rounded = Math.round(parsed);
                        setAnnualGoal(rounded);
                        if (typeof window !== 'undefined') {
                          window.localStorage.setItem('claquet_annual_movie_goal', String(rounded));
                        }
                      }
                    }}
                    className="h-7 w-16 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-center text-xs font-semibold text-[var(--text)] focus:border-[var(--primary)] focus:outline-none"
                    placeholder="Meta"
                  />
                </label>
              </div>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-muted)]">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                style={{
                  width: `${Math.min(
                    100,
                    Math.round(((overview.yearTotals?.watchedMovies ?? 0) / Math.max(1, annualGoal)) * 100),
                  )}%`,
                }}
              />
            </div>
          </Card>

          {/* Summary KPI Cards */}
          <section aria-labelledby="kpi-heading" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="kpi-heading" className="text-lg font-semibold text-[var(--text)]">
                Histórico total e resumo em {selectedYear || (overview.year ?? currentYear)}
              </h2>
              <div className="flex flex-wrap gap-2 text-xs text-[var(--text-muted)]">
                <Badge>{overview.totals.wishlistCount} na Watchlist</Badge>
                <Badge>{overview.totals.favoritesCount} favoritos</Badge>
                <Badge>{overview.totals.totalDiaryEntries} entradas no diário</Badge>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card className="space-y-2 p-5">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span className="text-xs font-semibold uppercase tracking-wider">
                    Filmes assistidos (Histórico total)
                  </span>
                  <Film className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                </div>
                <p className="text-3xl font-bold text-[var(--text)]">{overview.totals.watchedMovies}</p>
                <p className="text-xs text-[var(--text-muted)]">
                  Em {selectedYear || (overview.year ?? currentYear)}:{' '}
                  <strong className="text-[var(--text)]">
                    {overview.yearTotals?.watchedMovies ?? 0}
                  </strong>
                </p>
              </Card>

              <Card className="space-y-2 p-5">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span className="text-xs font-semibold uppercase tracking-wider">
                    Séries &amp; Episódios (Histórico total)
                  </span>
                  <Tv className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                </div>
                <p className="text-3xl font-bold text-[var(--text)]">
                  {overview.totals.watchedSeries}{' '}
                  <span className="text-base font-medium text-[var(--text-muted)]">
                    ({overview.totals.watchedEpisodes} eps)
                  </span>
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  Conclusão: <strong className="text-[var(--primary)]">{overview.seriesCompletionRate}%</strong>{' '}
                  • {overview.totals.completedSeries} concluídas
                </p>
              </Card>

              <Card className="space-y-2 p-5">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span className="text-xs font-semibold uppercase tracking-wider">
                    Tempo assistido (Histórico total)
                  </span>
                  <Clock className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                </div>
                <p className="text-3xl font-bold text-[var(--text)]">
                  {formatMinutes(overview.totals.totalWatchMinutes)}
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  Em {selectedYear || (overview.year ?? currentYear)}:{' '}
                  <strong className="text-[var(--text)]">
                    {formatMinutes(overview.yearTotals?.totalWatchMinutes ?? 0)}
                  </strong>{' '}
                  • {overview.totals.totalSessions} sessões
                </p>
              </Card>

              <Card className="space-y-2 p-5">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span className="text-xs font-semibold uppercase tracking-wider">Sequência (Streak)</span>
                  <Flame className="h-4 w-4 text-amber-400" aria-hidden="true" />
                </div>
                <p className="text-3xl font-bold text-[var(--text)]">
                  {overview.streakDays.current}{' '}
                  <span className="text-base font-medium text-[var(--text-muted)]">dias</span>
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  Recorde pessoal: <strong className="text-[var(--text)]">{overview.streakDays.longest} dias</strong>
                </p>
              </Card>
            </div>
          </section>

          {/* Popcorn Rating Distribution + Monthly Activity */}
          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-[var(--text)]">Distribuição de notas (N2)</h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    Histórico total • nota efetiva ou média derivada das sessões.
                  </p>
                </div>
                <div className="text-right">
                  <p className="flex items-center justify-end gap-1 text-lg font-bold text-[var(--primary)]">
                    <Star className="h-4 w-4 fill-amber-400 text-amber-400" aria-hidden="true" />
                    {typeof overview.ratings.averageEffectiveRating === 'number'
                      ? overview.ratings.averageEffectiveRating.toFixed(2)
                      : '—'}
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {overview.ratings.ratedCount} títulos avaliados
                  </p>
                </div>
              </div>

              <div
                className="space-y-2.5"
                role="list"
                aria-label={`Distribuição de notas de 1 a ${MAX_RATING_BUCKETS} baldes`}
              >
                {ratingBuckets.map(({ rating, count }) => {
                  const pct = Math.round((count / maxRatingCount) * 100);
                  return (
                    <div key={rating} role="listitem" className="flex items-center gap-3 text-sm">
                      <span className="w-20 shrink-0 font-medium text-[var(--text)]">
                        {rating} {rating === 1 ? 'balde' : 'baldes'}
                      </span>
                      <div className="h-3 flex-1 overflow-hidden rounded-full bg-[var(--bg)]">
                        <div
                          className="h-full rounded-full bg-[var(--primary)] transition-all"
                          style={{ width: `${count > 0 ? Math.max(4, pct) : 0}%` }}
                          aria-hidden="true"
                        />
                      </div>
                      <span className="w-10 text-right text-xs font-semibold text-[var(--text-muted)]">
                        {count}
                      </span>
                    </div>
                  );
                })}
              </div>
            </Card>

            <Card className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-[var(--text)]">
                    Atividade mensal · Em {selectedYear || (overview.year ?? currentYear)}
                  </h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    Filmes, episódios e sessões registrados por mês.
                  </p>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-[var(--text-muted)]">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-sm bg-[var(--primary)]" /> Filmes
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-sm bg-sky-400" /> Episódios
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-sm bg-emerald-400" /> Sessões
                  </span>
                </div>
              </div>

              {overview.monthlyActivity.length === 0 ? (
                <p className="py-8 text-center text-sm text-[var(--text-muted)]">
                  Nenhuma atividade registrada neste período.
                </p>
              ) : (
                <div className="grid grid-cols-6 gap-2 pt-2 sm:grid-cols-12">
                  {overview.monthlyActivity.map((m) => {
                    const total = m.movies + m.episodes + m.sessions;
                    const heightPct = total > 0 ? Math.max(8, Math.round((total / maxMonthlyTotal) * 100)) : 2;
                    const moviePct = total > 0 ? (m.movies / total) * 100 : 0;
                    const epPct = total > 0 ? (m.episodes / total) * 100 : 0;
                    const sesPct = total > 0 ? (m.sessions / total) * 100 : 0;

                    return (
                      <div
                        key={m.month}
                        className="flex flex-col items-center gap-1.5"
                        title={`${formatMonthLabel(m.month)}: ${m.movies} filmes, ${m.episodes} episódios, ${m.sessions} sessões`}
                      >
                        <span className="text-[10px] font-medium text-[var(--text-muted)]">{total}</span>
                        <div className="flex h-28 w-full max-w-[24px] flex-col justify-end overflow-hidden rounded-lg bg-[var(--bg)]">
                          <div
                            className="flex w-full flex-col overflow-hidden rounded-t-md"
                            style={{ height: `${heightPct}%` }}
                          >
                            {m.sessions > 0 ? (
                              <div className="w-full bg-emerald-400" style={{ height: `${sesPct}%` }} />
                            ) : null}
                            {m.episodes > 0 ? (
                              <div className="w-full bg-sky-400" style={{ height: `${epPct}%` }} />
                            ) : null}
                            {m.movies > 0 ? (
                              <div className="w-full bg-[var(--primary)]" style={{ height: `${moviePct}%` }} />
                            ) : null}
                          </div>
                        </div>
                        <span className="text-[11px] text-[var(--text-muted)]">
                          {formatMonthLabel(m.month)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>

          {/* Breakdowns: Top Genres, Decades, Countries, People */}
          <div className="grid gap-6 md:grid-cols-2">
            <Card className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-[var(--text)]">Top gêneros</h2>
                <span className="text-[11px] text-[var(--text-muted)]">Histórico total</span>
              </div>
              {overview.topGenres.length === 0 ? (
                <p className="text-sm text-[var(--text-muted)]">Nenhum gênero contabilizado ainda.</p>
              ) : (
                <ul className="space-y-2.5">
                  {overview.topGenres.map((genre) => (
                    <li key={genre.genreId} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-medium text-[var(--text)]">{genre.name}</span>
                        <span className="text-[var(--text-muted)]">{genre.count}</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-[var(--bg)]">
                        <div
                          className="h-full rounded-full bg-[var(--primary)]"
                          style={{ width: `${Math.max(5, Math.round((genre.count / maxGenreCount) * 100))}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-[var(--text)]">Por década</h2>
                <span className="text-[11px] text-[var(--text-muted)]">Histórico total</span>
              </div>
              {overview.byDecade.length === 0 ? (
                <p className="text-sm text-[var(--text-muted)]">Nenhuma década contabilizada ainda.</p>
              ) : (
                <ul className="space-y-2.5">
                  {overview.byDecade.map((dec) => (
                    <li key={dec.decade} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-medium text-[var(--text)]">{dec.decade}</span>
                        <span className="text-[var(--text-muted)]">{dec.count}</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-[var(--bg)]">
                        <div
                          className="h-full rounded-full bg-sky-400"
                          style={{ width: `${Math.max(5, Math.round((dec.count / maxDecadeCount) * 100))}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-lg font-bold text-[var(--text)]">
                  <Globe2 className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                  Principais países
                </h2>
                <span className="text-[11px] text-[var(--text-muted)]">Histórico total</span>
              </div>
              {overview.topCountries.length === 0 ? (
                <p className="text-sm text-[var(--text-muted)]">Nenhum país contabilizado ainda.</p>
              ) : (
                <ul className="space-y-2.5">
                  {overview.topCountries.map((country) => (
                    <li key={country.country} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-medium text-[var(--text)]">{country.country}</span>
                        <span className="text-[var(--text-muted)]">{country.count}</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-[var(--bg)]">
                        <div
                          className="h-full rounded-full bg-emerald-400"
                          style={{ width: `${Math.max(5, Math.round((country.count / maxCountryCount) * 100))}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-lg font-bold text-[var(--text)]">
                  <Users className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                  Pessoas mais assistidas
                </h2>
                <span className="text-[11px] text-[var(--text-muted)]">Histórico total</span>
              </div>
              {overview.topPeople.length === 0 ? (
                <p className="text-sm text-[var(--text-muted)]">Nenhuma pessoa contabilizada ainda.</p>
              ) : (
                <ul className="space-y-2.5">
                  {overview.topPeople.map((person) => (
                    <li key={`${person.personId}-${person.role}`} className="space-y-1">
                      <div className="flex justify-between gap-2 text-xs">
                        <span className="truncate font-medium text-[var(--text)]">
                          {person.name}{' '}
                          <span className="text-[var(--text-muted)]">
                            ({ROLE_LABELS[person.role] ?? person.role})
                          </span>
                        </span>
                        <span className="shrink-0 text-[var(--text-muted)]">{person.count}</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-[var(--bg)]">
                        <div
                          className="h-full rounded-full bg-[var(--accent)]"
                          style={{ width: `${Math.max(5, Math.round((person.count / maxPeopleCount) * 100))}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          {/* Heatmap Anual de Atividade */}
          <Card className="space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-[var(--text)]">
                  Heatmap Anual ({overview.year ?? currentYear})
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Intensidade mensal de filmes, episódios e sessões registradas.
                </p>
              </div>
              <div className="flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
                <span>Menos</span>
                <span className="h-3 w-3 rounded-[3px] bg-[var(--bg-muted)]" />
                <span className="h-3 w-3 rounded-[3px] bg-emerald-500/30" />
                <span className="h-3 w-3 rounded-[3px] bg-emerald-500/60" />
                <span className="h-3 w-3 rounded-[3px] bg-emerald-500" />
                <span>Mais</span>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-12">
              {(() => {
                const activityByMonthNum = new Map<number, (typeof overview.monthlyActivity)[number]>();
                for (const row of overview.monthlyActivity ?? []) {
                  const parts = String(row.month || '').split('-');
                  const mNum = Number(parts[1]);
                  if (Number.isInteger(mNum) && mNum >= 1 && mNum <= 12) {
                    activityByMonthNum.set(mNum, row);
                  }
                }
                return Array.from({ length: 12 }, (_, idx) => {
                  const monthRow = activityByMonthNum.get(idx + 1);
                  const total = monthRow ? monthRow.movies + monthRow.episodes + monthRow.sessions : 0;
                  const ratio = maxMonthlyTotal > 0 ? total / maxMonthlyTotal : 0;
                  const intensityClass =
                    total === 0
                      ? 'bg-[var(--bg-muted)] text-[var(--text-muted)]'
                      : ratio < 0.34
                        ? 'bg-emerald-500/25 text-emerald-300 border-emerald-500/30'
                        : ratio < 0.67
                          ? 'bg-emerald-500/55 text-white border-emerald-500/50'
                          : 'bg-emerald-500 text-slate-950 border-emerald-400';
                  const shortName = new Intl.DateTimeFormat('pt-BR', {
                    month: 'short',
                    timeZone: 'UTC',
                  })
                    .format(new Date(Date.UTC(2025, idx, 1)))
                    .replace('.', '');
                  return (
                    <div
                      key={`heat-m-${idx}`}
                      title={`${shortName}: ${total} atividade(s)`}
                      className={`flex flex-col items-center justify-center rounded-[8px] border border-[var(--border)] px-2 py-3 text-center transition-colors ${intensityClass}`}
                    >
                      <span className="text-[11px] font-bold uppercase">{shortName}</span>
                      <span className="mt-1 text-base font-extrabold">{total}</span>
                    </div>
                  );
                });
              })()}
            </div>
          </Card>

          {/* Desafios Temáticos & Progresso de Filmografias */}
          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="space-y-4 p-5">
              <div>
                <h2 className="text-lg font-bold text-[var(--text)]">Desafios Temáticos</h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Metas dinâmicas baseadas na diversidade do seu histórico.
                </p>
              </div>
              <div className="space-y-3">
                {[
                  {
                    id: 'world-tour',
                    label: 'Volta ao Mundo (Países distintos)',
                    current: overview.topCountries.length,
                    target: 10,
                    color: 'bg-emerald-500',
                  },
                  {
                    id: 'time-machine',
                    label: 'Túnel do Tempo (Décadas exploradas)',
                    current: overview.byDecade.length,
                    target: 6,
                    color: 'bg-sky-500',
                  },
                  {
                    id: 'genre-master',
                    label: 'Curador Eclético (Gêneros assistidos)',
                    current: overview.topGenres.length,
                    target: 8,
                    color: 'bg-violet-500',
                  },
                  {
                    id: 'watchlist-clear',
                    label: 'Meta Anual de Filmes',
                    current: overview.yearTotals?.watchedMovies ?? 0,
                    target: annualGoal,
                    color: 'bg-amber-500',
                  },
                ].map((ch) => {
                  const pct = Math.min(100, Math.round((ch.current / Math.max(1, ch.target)) * 100));
                  return (
                    <div key={ch.id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-[var(--text)]">{ch.label}</span>
                        <span className="text-[var(--text-muted)]">
                          {ch.current}/{ch.target} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-[var(--bg-muted)]">
                        <div
                          className={`h-full rounded-full ${ch.color} transition-all`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>

            <Card className="space-y-4 p-5">
              <div>
                <h2 className="text-lg font-bold text-[var(--text)]">Progresso de Filmografias</h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Diretores e artistas que mais aparecem no seu histórico (meta de 10 obras).
                </p>
              </div>
              {overview.topPeople.length === 0 ? (
                <p className="text-sm text-[var(--text-muted)]">
                  Assista mais filmes e séries para acompanhar o progresso por cineasta ou ator.
                </p>
              ) : (
                <div className="space-y-3">
                  {overview.topPeople.slice(0, 5).map((person) => {
                    const target = Math.max(10, Math.ceil(person.count / 5) * 5);
                    const pct = Math.min(100, Math.round((person.count / target) * 100));
                    return (
                      <div key={`filmography-${person.personId}-${person.role}`} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="truncate font-semibold text-[var(--text)]">
                            {person.name}{' '}
                            <span className="font-normal text-[var(--text-muted)]">
                              ({ROLE_LABELS[person.role] ?? person.role})
                            </span>
                          </span>
                          <span className="shrink-0 text-[var(--text-muted)]">
                            {person.count}/{target} obras ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-[var(--bg-muted)]">
                          <div
                            className="h-full rounded-full bg-[var(--primary)] transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
}
