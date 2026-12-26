'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { classifyRatingBucket, MAX_RATING_BUCKETS } from '@claquet/shared';
import {
  ArrowRight,
  Bookmark,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  History,
  Info,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Star,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react';
import { MarkWatchedModal } from '@/components/content/MarkWatchedModal';
import { PosterCard } from '@/components/content/PosterCard';
import { QuickActionsSheet } from '@/components/content/QuickActionsSheet';
import { LIBRARY_UPDATED_EVENT } from '@/components/layout/AppShell';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { BrAgeBadge } from '@/components/ui/BrAgeBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { PageHeader } from '@/components/ui/PageHeader';
import { PopcornRating } from '@/components/ui/PopcornRating';
import { useAuth } from '@/context/AuthContext';
import {
  ApiError,
  clearRecommendationsHistory,
  deleteRecommendationBatch,
  deleteRecommendationFeedback,
  generateRecommendations,
  getRecommendations,
  getRecommendationsHistory,
  getTasteProfiles,
  getTmdbBackdropUrl,
  getTmdbPosterUrl,
  sendRecommendationFeedback,
  updateLibraryItem,
} from '@/lib/api';
import type {
  ContentCardDto,
  ContentType,
  RecommendationFeedbackValue,
  RecommendationHistoryItemDto,
  RecommendationItemDto,
  RecommendationLevel,
  RecommendationsResponseDto,
  TasteProfileSummaryDto,
} from '@/lib/types';

const LEVEL_STYLES: Record<RecommendationLevel, { label: string; className: string }> = {
  HIGH: {
    label: 'Alta',
    className: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400',
  },
  MEDIUM: {
    label: 'Média',
    className: 'border-amber-500/40 bg-amber-500/15 text-amber-400',
  },
  LOW: {
    label: 'Baixa',
    className: 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)]',
  },
};

const DIMENSION_LABELS: Record<string, string> = {
  GENRE: 'Gênero',
  PERSON: 'Elenco / Direção',
  FRANCHISE: 'Franquia',
  KEYWORD: 'Tema / Palavra-chave',
  EXPLORE_GENRE: 'Gênero para explorar',
  AVOID_GENRE: 'Gênero evitado',
  DECADE: 'Década',
  ERA: 'Era',
  TYPE: 'Formato',
  CONTENT_MIX: 'Preferência filme/série',
  LANGUAGE: 'Idioma',
  COUNTRY: 'País',
  POPULARITY: 'Popularidade',
  RATING: 'Nota externa',
  EXTERNAL_RATING: 'Nota externa',
  MIN_RATING: 'Nota mínima',
  BOLDNESS: 'Ousadia',
};

const FLAG_LABELS: Record<string, string> = {
  inWishlist: 'Na Watchlist',
  isWishlist: 'Na Watchlist',
  abandonedSeries: 'Série abandonada',
  isAbandonedSeries: 'Série abandonada',
  isWatched: 'Já assistido',
  isFavorite: 'Favorito',
  inProgress: 'Em andamento',
  lowVoteCount: 'Poucos votos disponíveis',
  belowMinExternalRating: 'Abaixo da nota mínima preferida (exceção por afinidade)',
};

function extractFlagLabels(flags: Record<string, unknown> | null | undefined): string[] {
  if (!flags) return [];
  const labels: string[] = [];
  for (const [key, value] of Object.entries(flags)) {
    if (value === true) {
      labels.push(FLAG_LABELS[key] ?? key);
    } else if (typeof value === 'string' && value.trim()) {
      labels.push(value.trim());
    }
  }
  return labels;
}

type RecommendationsWithEmptyMessage = RecommendationsResponseDto & {
  emptyMessage?: string | null;
};

export default function RecomendacoesPage() {
  const { isAuthenticated, isLoading: authLoading } = useAuth();

  const [data, setData] = useState<RecommendationsResponseDto | null>(null);
  const [profiles, setProfiles] = useState<TasteProfileSummaryDto[]>([]);
  const [history, setHistory] = useState<RecommendationHistoryItemDto[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | ContentType>('ALL');
  const [shortOnly, setShortOnly] = useState(false);

  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [busyFeedbackId, setBusyFeedbackId] = useState<number | null>(null);
  const [exitingIds, setExitingIds] = useState<number[]>([]);
  const [ratedMap, setRatedMap] = useState<Record<number, number | null>>({});
  const [wishlistMap, setWishlistMap] = useState<Record<number, boolean>>({});
  const [pendingMarkWatched, setPendingMarkWatched] = useState<RecommendationItemDto | null>(null);
  const [expandedWhyIds, setExpandedWhyIds] = useState<Record<string, boolean>>({});
  const [showHistory, setShowHistory] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);
  const [quickActionItem, setQuickActionItem] = useState<ContentCardDto | null>(null);

  function syncWishlistMapFromResponse(recs: RecommendationsResponseDto) {
    const nextMap: Record<number, boolean> = {};
    for (const sec of recs.sections ?? []) {
      for (const it of sec.items ?? []) {
        nextMap[it.content.id] = Boolean(it.content.userState?.inWishlist);
      }
    }
    setWishlistMap(nextMap);
  }

  const recsSeqRef = useRef(0);

  const loadAll = useCallback(
    async (silent = false) => {
      if (!isAuthenticated) return;
      const seq = ++recsSeqRef.current;
      if (!silent) setLoading(true);
      setError(null);
    try {
      const [recs, tasteData, hist] = await Promise.all([
        getRecommendations(),
        getTasteProfiles().catch(() => null),
        getRecommendationsHistory().catch(() => []),
      ]);
      if (seq !== recsSeqRef.current) return;
      setData(recs);
      syncWishlistMapFromResponse(recs);
      setHistory(hist);
      if (tasteData) {
        setProfiles(tasteData.profiles);
        const preferredId =
          recs.profileUsed?.id ??
          tasteData.activeProfile?.id ??
          tasteData.profiles.find((p) => p.isActive)?.id ??
          tasteData.profiles[0]?.id ??
          '';
        setSelectedProfileId((prev) => prev || preferredId);
      } else if (recs.profileUsed?.id) {
        setSelectedProfileId((prev) => prev || recs.profileUsed!.id);
      }
    } catch (err) {
      if (seq !== recsSeqRef.current) return;
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível carregar suas recomendações.',
      );
    } finally {
      if (seq === recsSeqRef.current && !silent) {
        setLoading(false);
      }
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated) {
      void loadAll();
    }
  }, [isAuthenticated, loadAll]);

  async function handleGenerate() {
    setGenerating(true);
    setError(null);
    setFeedbackBanner(null);
    setExitingIds([]);
    try {
      const next = await generateRecommendations({
        profileId: selectedProfileId || undefined,
        type: typeFilter === 'ALL' ? undefined : typeFilter,
      });
      setData(next);
      syncWishlistMapFromResponse(next);
      void getRecommendationsHistory()
        .then((hist) => setHistory(hist))
        .catch(() => {});
      setFeedbackBanner(
        next.totalItems > 0
          ? 'Novas recomendações geradas com base no perfil selecionado.'
          : null,
      );
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível gerar novas recomendações.',
      );
    } finally {
      setGenerating(false);
    }
  }

  function updateItemFeedbackLocally(
    contentId: number,
    nextFeedback: RecommendationFeedbackValue | null,
  ) {
    setData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        sections: prev.sections.map((section) => ({
          ...section,
          items: section.items.map((item) =>
            item.content.id === contentId ? { ...item, feedback: nextFeedback } : item,
          ),
        })),
      };
    });
  }

  function removeItemFromRecommendations(contentId: number) {
    setData((prev) => {
      if (!prev) return prev;
      const sections = prev.sections
        .map((section) => ({
          ...section,
          items: section.items.filter((it) => it.content.id !== contentId),
        }))
        .filter((section) => section.items.length > 0);
      const totalItems = sections.reduce((acc, sec) => acc + sec.items.length, 0);
      return {
        ...prev,
        sections,
        totalItems,
      };
    });
    setExitingIds((prev) => prev.filter((id) => id !== contentId));
  }

  async function handleFeedback(
    item: RecommendationItemDto,
    value: RecommendationFeedbackValue,
  ) {
    const contentId = item.content.id;
    const isRemoving = item.feedback === value;
    setBusyFeedbackId(contentId);
    setError(null);
    try {
      if (isRemoving) {
        await deleteRecommendationFeedback(contentId);
        updateItemFeedbackLocally(contentId, null);
      } else {
        const res = await sendRecommendationFeedback({
          contentId,
          recommendationId: item.id,
          value,
        });
        if (value === 'IRRELEVANT') {
          setExitingIds((prev) => (prev.includes(contentId) ? prev : [...prev, contentId]));
          const cooldownDays =
            typeof res?.cooldownDays === 'number' && res.cooldownDays > 0 ? res.cooldownDays : 7;
          setFeedbackBanner(
            `"${item.content.title}" removido das recomendações. Seu perfil foi recalibrado e o título só poderá retornar após ${cooldownDays} dia(s).`,
          );
          window.setTimeout(() => {
            removeItemFromRecommendations(contentId);
          }, 220);
        } else {
          updateItemFeedbackLocally(contentId, value);
        }
      }
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível registrar seu feedback.',
      );
    } finally {
      setBusyFeedbackId(null);
    }
  }

  async function handleQuickRate(item: RecommendationItemDto, score: number | null) {
    if (typeof updateLibraryItem !== 'function' || score === null) return;
    const contentId = item.content.id;
    setBusyFeedbackId(contentId);
    setError(null);
    try {
      const liked = classifyRatingBucket(score);
      await updateLibraryItem(contentId, {
        isWatched: true,
        rating: score,
        liked,
        inWishlist: false,
      });
      setRatedMap((prev) => ({ ...prev, [contentId]: score }));
      setWishlistMap((prev) => ({ ...prev, [contentId]: false }));
      window.dispatchEvent(new Event(LIBRARY_UPDATED_EVENT));
      setExitingIds((prev) => (prev.includes(contentId) ? prev : [...prev, contentId]));
      setFeedbackBanner(
        `"${item.content.title}" avaliado com ${score}/${MAX_RATING_BUCKETS} baldes (${liked ? 'Gostei' : 'Não gostei'}) e enviado para recalibrar suas próximas sugestões.`,
      );
      window.setTimeout(() => {
        removeItemFromRecommendations(contentId);
      }, 220);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível salvar sua avaliação rápida.',
      );
    } finally {
      setBusyFeedbackId(null);
    }
  }

  async function handleConfirmWatched(liked: boolean) {
    if (!pendingMarkWatched || typeof updateLibraryItem !== 'function') return;
    const item = pendingMarkWatched;
    setBusyFeedbackId(item.content.id);
    setError(null);
    try {
      await updateLibraryItem(item.content.id, {
        isWatched: true,
        liked,
        inWishlist: false,
      });
      setPendingMarkWatched(null);
      setWishlistMap((prev) => ({ ...prev, [item.content.id]: false }));
      window.dispatchEvent(new Event(LIBRARY_UPDATED_EVENT));
      setExitingIds((prev) => (prev.includes(item.content.id) ? prev : [...prev, item.content.id]));
      setFeedbackBanner(
        `"${item.content.title}" marcado como assistido (${liked ? 'Gostei' : 'Não gostei'}) — próximas sugestões recalibradas.`,
      );
      window.setTimeout(() => {
        removeItemFromRecommendations(item.content.id);
      }, 220);
    } catch (err) {
      setPendingMarkWatched(null);
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível marcar o título como assistido.',
      );
    } finally {
      setBusyFeedbackId(null);
    }
  }

  function toggleWhy(id: string) {
    setExpandedWhyIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  if (authLoading) {
    return (
      <Card className="py-12 text-center text-sm text-[var(--text-muted)]">
        Carregando recomendações...
      </Card>
    );
  }

  if (!isAuthenticated) {
    return (
      <Card className="mx-auto max-w-xl space-y-4 text-center">
        <Sparkles className="mx-auto h-10 w-10 text-[var(--primary)]" aria-hidden="true" />
        <h1 className="text-xl font-bold text-[var(--text)]">Recomendações Personalizadas</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Entre na sua conta para receber recomendações calculadas com base no seu perfil de gosto,
          explicação dos fatores e compatibilidade estimada.
        </p>
        <div className="flex justify-center gap-3">
          <Link
            href="/login"
            className="rounded-[6px] bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-[var(--primary-foreground)]"
          >
            Entrar
          </Link>
          <Link
            href="/cadastro"
            className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-4 py-2 text-sm font-medium text-[var(--text)]"
          >
            Criar conta
          </Link>
        </div>
      </Card>
    );
  }

  const emptyMessage = (data as RecommendationsWithEmptyMessage | null)?.emptyMessage ?? null;
  const firstFeaturedItem =
    data?.sections
      .flatMap((section) => section.items)
      .find(
        (item) =>
          !shortOnly ||
          (item.content.type === 'MOVIE' &&
            item.content.runtimeMinutes !== null &&
            item.content.runtimeMinutes <= 100),
      ) ?? null;
  const featuredBackdrop = firstFeaturedItem
    ? getTmdbBackdropUrl(firstFeaturedItem.content.backdropPath, 'w1280') ||
      getTmdbPosterUrl(firstFeaturedItem.content.posterPath, 'w780')
    : null;

  async function handleToggleWatchlist(item: RecommendationItemDto) {
    if (typeof updateLibraryItem !== 'function') return;
    const contentId = item.content.id;
    const currentlyInWatchlist =
      wishlistMap[contentId] ?? Boolean(item.content.userState?.inWishlist);
    const nextInWatchlist = !currentlyInWatchlist;
    setBusyFeedbackId(contentId);
    setError(null);
    try {
      await updateLibraryItem(contentId, { inWishlist: nextInWatchlist });
      setWishlistMap((prev) => ({ ...prev, [contentId]: nextInWatchlist }));
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          sections: prev.sections.map((section) => ({
            ...section,
            items: section.items.map((it) =>
              it.content.id === contentId
                ? {
                    ...it,
                    content: {
                      ...it.content,
                      userState: {
                        isWatched: it.content.userState?.isWatched ?? false,
                        inWishlist: nextInWatchlist,
                        isFavorite: it.content.userState?.isFavorite ?? false,
                        liked: it.content.userState?.liked ?? null,
                        rating: it.content.userState?.rating ?? null,
                        effectiveRating: it.content.userState?.effectiveRating ?? null,
                      },
                    },
                  }
                : it,
            ),
          })),
        };
      });
      window.dispatchEvent(new Event(LIBRARY_UPDATED_EVENT));
      setFeedbackBanner(
        nextInWatchlist
          ? `"${item.content.title}" guardado na Watchlist.`
          : `"${item.content.title}" removido da Watchlist.`,
      );
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível atualizar sua Watchlist.',
      );
    } finally {
      setBusyFeedbackId(null);
    }
  }

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="UM OLHAR PARA O SEU GOSTO"
        title="Recomendações"
        subtitle="Feito para o seu momento. Sugestões que vão além do que você já conhece."
        actions={
          <>
            <Link
              href="/perfil/gosto"
              className="inline-flex h-[42px] items-center gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-4 text-[12px] font-bold text-[var(--text)] transition-colors hover:border-[var(--gold)]/45"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
              Ajustar perfil de gosto
            </Link>
            <Button
              disabled={generating}
              onClick={() => void handleGenerate()}
              className="h-[42px] px-4 text-[12px]"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${generating ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              {generating ? 'Gerando...' : 'Gerar novas recomendações'}
            </Button>
          </>
        }
      />

      {/* Controls bar */}
      <Card className="flex flex-col gap-4 p-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="grid flex-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label
              htmlFor="rec-profile-select"
              className="block text-xs font-medium text-[var(--text-muted)]"
            >
              Perfil de gosto utilizado
            </label>
            <select
              id="rec-profile-select"
              value={selectedProfileId}
              onChange={(e) => setSelectedProfileId(e.target.value)}
              className="w-full touch-manipulation rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-2 text-[13px] text-[var(--text)] focus:border-[var(--gold)] focus:outline-none"
            >
              {profiles.length === 0 && data?.profileUsed ? (
                <option value={data.profileUsed.id}>
                  {data.profileUsed.name} ({data.profileUsed.kind})
                </option>
              ) : null}
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.kind === 'GENERAL' ? 'Geral' : 'Cluster'})
                  {p.isActive ? ' — Ativo' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-[var(--text-muted)]">
              Formato para nova geração
            </span>
            <div
              role="group"
              aria-label="Formato para nova geração"
              className="grid grid-cols-3 gap-1.5 rounded-[7px] border border-[var(--border)] bg-[var(--bg-muted)] p-1"
            >
              {(
                [
                  { value: 'ALL', label: 'Todos' },
                  { value: 'MOVIE', label: 'Filmes' },
                  { value: 'SERIES', label: 'Séries' },
                ] as const
              ).map((opt) => {
                const selected = typeFilter === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setTypeFilter(opt.value)}
                    className={`touch-manipulation rounded-[5px] px-3 py-1.5 text-[12px] font-semibold transition-colors ${
                      selected
                        ? 'bg-[var(--primary)] text-[var(--primary-foreground)] shadow-sm'
                        : 'text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              aria-pressed={shortOnly}
              onClick={() => setShortOnly((prev) => !prev)}
              className={`touch-manipulation rounded-[6px] border px-3 py-1.5 text-[12px] font-semibold transition-colors ${
                shortOnly
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-400'
                  : 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              Sessão rápida (≤ 100 min)
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
          {data?.createdAt ? (
            <span>
              Último lote: {new Date(data.createdAt).toLocaleString('pt-BR')}
            </span>
          ) : null}
          {history.length > 0 ? (
            <button
              type="button"
              onClick={() => setShowHistory((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-[5px] border border-[var(--border)] bg-[var(--bg-muted)] px-2.5 py-1.5 text-xs font-medium text-[var(--text)] hover:border-[var(--gold)]/45"
            >
              <History className="h-3.5 w-3.5" aria-hidden="true" />
              Histórico ({history.length})
            </button>
          ) : null}
        </div>
      </Card>

      {showHistory && history.length > 0 ? (
        <Card className="space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[var(--text)]">Lotes recentes de recomendações</h2>
            <Button
              variant="ghost"
              disabled={generating}
              onClick={() => {
                void clearRecommendationsHistory()
                  .then(() => {
                    setHistory([]);
                    setShowHistory(false);
                    setFeedbackBanner('Histórico de recomendações limpo (suas notas e perfil foram preservados).');
                  })
                  .catch((err) => {
                    setError(
                      err instanceof ApiError
                        ? err.message
                        : 'Não foi possível limpar o histórico.',
                    );
                  });
              }}
              className="px-2.5 py-1 text-xs text-[var(--danger-text)] hover:bg-[var(--danger-bg)]"
            >
              Limpar histórico
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            {history.map((h) => (
              <span
                key={h.batchId}
                className="inline-flex items-center gap-1.5 rounded-[5px] border border-[var(--border)] bg-[var(--bg-muted)] px-2.5 py-1 text-xs text-[var(--text-muted)]"
              >
                <span>
                  {new Date(h.createdAt).toLocaleString('pt-BR')} · {h.count} títulos
                </span>
                <button
                  type="button"
                  aria-label="Remover lote do histórico"
                  onClick={() => {
                    void deleteRecommendationBatch(h.batchId)
                      .then(() => {
                        setHistory((prev) => prev.filter((row) => row.batchId !== h.batchId));
                      })
                      .catch((err) => {
                        setError(
                          err instanceof ApiError
                            ? err.message
                            : 'Não foi possível remover este lote.',
                        );
                      });
                  }}
                  className="text-[var(--text-muted)] hover:text-[var(--danger-text)]"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        </Card>
      ) : null}

      {data && !data.smartEnabled ? (
        <AlertBanner
          variant="info"
          message="O modo SMART está desativado nas suas Configurações. As recomendações ainda podem ser geradas manualmente, mas o aprendizado contínuo e ranqueamento inteligente seguem suas preferências de conta."
        />
      ) : null}

      {error ? <AlertBanner variant="error" message={error} /> : null}
      {feedbackBanner ? <AlertBanner variant="success" message={feedbackBanner} /> : null}
      {data && data.totalItems > 0 && emptyMessage ? (
        <AlertBanner variant="info" message={emptyMessage} />
      ) : null}

      {/* D2/T4 private transparency disclaimer */}
      <div className="flex items-start gap-2.5 rounded-[7px] border border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-3 text-[12px] text-[var(--text-muted)]">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gold)]" aria-hidden="true" />
        <span>
          Os percentuais exibidos são <strong>estimativas privadas de compatibilidade</strong>{' '}
          calculadas apenas para você a partir dos pesos do seu perfil e nunca são expostos em links
          compartilhados.
        </span>
      </div>

      {/* Card editorial destaque (Figma 07 · Recomendações) */}
      {!loading && firstFeaturedItem ? (
        <section className="grid overflow-hidden rounded-[8px] border border-[var(--border)]/70 bg-[var(--bg-elevated)] lg:grid-cols-[1.4fr_1fr]">
          <div className="flex flex-col justify-between space-y-5 p-7 sm:p-8">
            <div className="space-y-3">
              <p className="eyebrow">
                {firstFeaturedItem.factors.simple || 'SELEÇÃO EM DESTAQUE PARA O SEU PERFIL'}
              </p>
              <h2 className="font-display text-[38px] font-medium leading-[1.08] text-[var(--text)] sm:text-[48px]">
                {firstFeaturedItem.content.title}
              </h2>
              <p className="line-clamp-2 max-w-xl text-[13px] leading-relaxed text-[var(--text-muted)]">
                {firstFeaturedItem.content.overview ||
                  'Uma escolha refinada em sintonia com o seu histórico e avaliações recentes.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Link
                href={`/conteudo/${firstFeaturedItem.content.id}`}
                className="inline-flex h-[42px] items-center gap-2 rounded-[6px] bg-[var(--primary)] px-5 text-[12px] font-bold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)]"
              >
                <span>Explorar esta história</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
              <Badge className="border-[var(--gold)]/35 bg-[var(--gold-tint)] text-[var(--gold)]">
                {Math.round(firstFeaturedItem.score)}% compatível
              </Badge>
            </div>
          </div>

          {featuredBackdrop ? (
            <div className="relative min-h-[220px] overflow-hidden bg-[var(--bg-muted)]">
              <img
                src={featuredBackdrop}
                alt={`Destaque: ${firstFeaturedItem.content.title}`}
                fetchPriority="high"
                decoding="async"
                className="h-full w-full object-cover"
              />
            </div>
          ) : null}
        </section>
      ) : null}

      {loading ? (
        <Card className="py-12 text-center text-[13px] text-[var(--text-muted)]">
          Carregando recomendações...
        </Card>
      ) : !data || data.sections.length === 0 || data.totalItems === 0 ? (
        data?.batchId || emptyMessage ? (
          <Card className="space-y-4 py-10 text-center">
            <Sparkles className="mx-auto h-9 w-9 text-[var(--gold)]" aria-hidden="true" />
            <div className="mx-auto max-w-lg space-y-1.5">
              <p className="font-display text-[26px] font-medium text-[var(--text)]">
                Nenhum título novo disponível no momento
              </p>
              <p className="text-[12px] leading-relaxed text-[var(--text-muted)]">
                {emptyMessage ??
                  'Todos os títulos elegíveis já foram assistidos, salvos na Watchlist, pulados, bloqueados ou recomendados recentemente.'}
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <Button disabled={generating} onClick={() => void handleGenerate()}>
                Tentar novamente
              </Button>
              <Link
                href="/configuracoes"
                className="inline-flex items-center rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-4 py-2 text-[12px] font-bold text-[var(--text)] hover:border-[var(--gold)]/45"
              >
                Ajustar preferências
              </Link>
            </div>
          </Card>
        ) : (
          <Card className="space-y-3 py-12 text-center">
            <Sparkles className="mx-auto h-9 w-9 text-[var(--gold)]" aria-hidden="true" />
            <p className="font-display text-[26px] font-medium text-[var(--text)]">
              Nenhuma recomendação gerada ainda.
            </p>
            <p className="text-[12px] text-[var(--text-muted)]">
              Clique em &ldquo;Gerar novas recomendações&rdquo; para criar seu primeiro lote com base
              no seu perfil de gosto.
            </p>
            <div>
              <Button disabled={generating} onClick={() => void handleGenerate()}>
                Gerar agora
              </Button>
            </div>
          </Card>
        )
      ) : data.sections.every(
          (section) =>
            section.items.filter(
              (item) =>
                !shortOnly ||
                (item.content.type === 'MOVIE' &&
                  item.content.runtimeMinutes !== null &&
                  item.content.runtimeMinutes <= 100),
            ).length === 0,
        ) ? (
        <Card className="space-y-3 py-10 text-center">
          <p className="text-base font-medium text-[var(--text)]">
            Nenhum título curto (≤ 100 min) encontrado nestas seções.
          </p>
          <p className="mx-auto max-w-md text-sm text-[var(--text-muted)]">
            Desative o filtro &quot;Sessão rápida&quot; para visualizar todas as recomendações.
          </p>
          <div>
            <Button variant="secondary" onClick={() => setShortOnly(false)}>
              Mostrar todos os títulos
            </Button>
          </div>
        </Card>
      ) : (
        <div className="space-y-10">
          {data.sections.map((section) => {
            const visibleSectionItems = section.items.filter(
              (item) =>
                !shortOnly ||
                (item.content.type === 'MOVIE' &&
                  item.content.runtimeMinutes !== null &&
                  item.content.runtimeMinutes <= 100),
            );
            if (visibleSectionItems.length === 0) return null;
            return (
              <section key={section.key} aria-labelledby={`section-${section.key}`} className="space-y-4">
                  <div className="flex items-baseline justify-between gap-2">
                    <h2
                      id={`section-${section.key}`}
                      className="font-display text-[30px] font-medium text-[var(--text)]"
                    >
                      {section.title}
                    </h2>
                    <Badge>{visibleSectionItems.length} títulos</Badge>
                  </div>

                  <div className="grid gap-5 md:grid-cols-2">
                    {visibleSectionItems.map((item) => {
                  const levelMeta = LEVEL_STYLES[item.level] ?? LEVEL_STYLES.MEDIUM;
                  const flagBadges = extractFlagLabels(item.flags);
                  const expanded = Boolean(expandedWhyIds[item.id]);
                  const busy = busyFeedbackId === item.content.id;
                  const isExiting = exitingIds.includes(item.content.id);
                  const quickRatingValue = ratedMap[item.content.id] ?? null;

                  return (
                    <Card
                      key={item.id}
                      className={`flex flex-col justify-between gap-4 p-5 transition-all duration-300 ${
                        isExiting ? 'pointer-events-none scale-95 opacity-0' : 'opacity-100 scale-100'
                      }`}
                    >
                      <div className="flex gap-4">
                        <PosterCard
                          item={item.content}
                          showSubtitle={false}
                          onQuickActions={setQuickActionItem}
                          className="w-[124px] shrink-0"
                        />

                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge className="border-[var(--gold)]/40 bg-[var(--gold-tint)] font-bold text-[var(--gold)]">
                              {Math.round(item.score)}% compatível (estimativa)
                            </Badge>
                            <Badge className={levelMeta.className}>
                              Nível {levelMeta.label}
                            </Badge>
                          </div>

                          <Link
                            href={`/conteudo/${item.content.id}`}
                            className="font-display block line-clamp-2 text-[26px] font-medium leading-[1.12] text-[var(--text)] hover:text-[var(--gold)]"
                          >
                            {item.content.title}
                          </Link>

                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
                            <span>{item.content.type === 'MOVIE' ? 'Filme' : 'Série'}</span>
                            {item.content.releaseYear ? (
                              <span>· {item.content.releaseYear}</span>
                            ) : null}
                            <BrAgeBadge age={item.content.effectiveBrAge} />
                            {item.content.tmdbRating !== null &&
                            item.content.tmdbRating !== undefined ? (
                              <span className="inline-flex items-center gap-1 font-medium text-[var(--gold)]">
                                <Star
                                  className="h-3 w-3 fill-[var(--gold)] text-[var(--gold)]"
                                  aria-hidden="true"
                                />
                                {item.content.tmdbRating.toFixed(1)}
                              </span>
                            ) : null}
                          </div>

                          {flagBadges.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {flagBadges.map((flag) => (
                                <Badge
                                  key={flag}
                                  className="border-[var(--gold)]/35 bg-[var(--gold-tint)] text-[var(--gold)]"
                                >
                                  {flag}
                                </Badge>
                              ))}
                            </div>
                          ) : null}

                          <p className="text-[12px] leading-relaxed text-[var(--text-muted)]">
                            {item.factors.simple}
                          </p>
                        </div>
                      </div>

                      {/* Expandable detailed factors */}
                      {item.factors.detailed?.length > 0 ? (
                        <div className="space-y-2 border-t border-[var(--border)] pt-3">
                          <button
                            type="button"
                            aria-expanded={expanded}
                            onClick={() => toggleWhy(item.id)}
                            className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--gold)] hover:underline"
                          >
                            {expanded ? (
                              <>
                                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                                Ocultar detalhes
                              </>
                            ) : (
                              <>
                                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                                Ver por quê
                              </>
                            )}
                          </button>

                          {expanded ? (
                            <ul className="space-y-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] p-3">
                              {item.factors.detailed.map((factor, idx) => (
                                <li
                                  key={`${factor.dimension}-${factor.label}-${idx}`}
                                  className="flex items-start justify-between gap-2 text-xs"
                                >
                                  <div className="space-y-0.5">
                                    <span className="font-semibold text-[var(--text)]">
                                      {DIMENSION_LABELS[factor.dimension] ?? factor.dimension}:{' '}
                                      {factor.label}
                                    </span>
                                    <p className="text-[var(--text-muted)]">{factor.reason}</p>
                                  </div>
                                  <span
                                    className={`shrink-0 font-bold ${
                                      factor.impact >= 0 ? 'text-[var(--success-text)]' : 'text-[var(--danger-text)]'
                                    }`}
                                  >
                                    {factor.impact >= 0 ? '+' : ''}
                                    {factor.impact.toFixed(1)}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </div>
                      ) : null}

                      {/* Quick rating + watched action */}
                      <div className="space-y-2 border-t border-[var(--border)] pt-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                            Avaliação rápida (1–{MAX_RATING_BUCKETS} baldes)
                          </span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setPendingMarkWatched(item)}
                            className="inline-flex items-center gap-1 rounded-[5px] border border-[var(--border)] bg-[var(--bg-muted)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text)] hover:border-[var(--gold)]/55 disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3 w-3 text-[var(--gold)]" aria-hidden="true" />
                            Já assisti
                          </button>
                        </div>
                        <PopcornRating
                          size="sm"
                          value={quickRatingValue}
                          disabled={busy}
                          label={`Avaliação rápida de ${item.content.title}`}
                          onChange={(nextScore) => void handleQuickRate(item, nextScore)}
                        />
                      </div>

                      {/* Feedback controls */}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
                        <div className="flex flex-wrap items-center gap-2">
                          {(() => {
                            const inWatchlist =
                              wishlistMap[item.content.id] ??
                              Boolean(item.content.userState?.inWishlist);
                            return (
                              <button
                                type="button"
                                disabled={busy}
                                aria-pressed={inWatchlist}
                                onClick={() => void handleToggleWatchlist(item)}
                                className={`inline-flex items-center gap-1.5 rounded-[5px] border px-2.5 py-1.5 text-[11px] font-bold transition-colors disabled:opacity-50 ${
                                  inWatchlist
                                    ? 'border-[#3B82F6] bg-[#2563EB] text-white hover:bg-[#1D4ED8]'
                                    : 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text)] hover:border-[var(--gold)]/45'
                                }`}
                              >
                                <Bookmark
                                  className={`h-3 w-3 ${inWatchlist ? 'fill-current text-white' : 'text-[var(--gold)]'}`}
                                  aria-hidden="true"
                                />
                                {inWatchlist ? 'Na Watchlist' : '+ Watchlist'}
                              </button>
                            );
                          })()}
                          <button
                            type="button"
                            disabled={busy}
                            aria-pressed={item.feedback === 'RELEVANT'}
                            onClick={() => void handleFeedback(item, 'RELEVANT')}
                            className={`inline-flex items-center gap-1.5 rounded-[5px] border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                              item.feedback === 'RELEVANT'
                                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-400'
                                : 'border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]'
                            }`}
                          >
                            <ThumbsUp className="h-3 w-3" aria-hidden="true" />
                            Relevante
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            aria-pressed={item.feedback === 'IRRELEVANT'}
                            onClick={() => void handleFeedback(item, 'IRRELEVANT')}
                            className={`inline-flex items-center gap-1.5 rounded-[5px] border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                              item.feedback === 'IRRELEVANT'
                                ? 'border-[var(--danger-text)]/40 bg-[var(--danger-bg)] text-[var(--danger-text)]'
                                : 'border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]'
                            }`}
                          >
                            <ThumbsDown className="h-3 w-3" aria-hidden="true" />
                            Não relevante
                          </button>
                        </div>

                        <Link
                          href={`/conteudo/${item.content.id}`}
                          className="text-[11px] font-semibold text-[var(--gold)] hover:underline"
                        >
                          Ver detalhes →
                        </Link>
                      </div>
                    </Card>
                  );
                })}
              </div>
            </section>
            );
          })}

          {/* Faixa inferior Figma 07 */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-6 text-[12px]">
            <span className="text-[var(--text-muted)]">
              Quanto mais você avalia, mais o Claquet entende o seu olhar.
            </span>
            <Link href="/perfil/gosto" className="font-semibold text-[var(--gold)] hover:underline">
              Refinar meu gosto →
            </Link>
          </div>
        </div>
      )}

      <MarkWatchedModal
        open={Boolean(pendingMarkWatched)}
        title={pendingMarkWatched?.content.title ?? ''}
        isSubmitting={busyFeedbackId !== null}
        onClose={() => setPendingMarkWatched(null)}
        onConfirm={(liked) => handleConfirmWatched(liked)}
      />

      <QuickActionsSheet
        open={Boolean(quickActionItem)}
        onClose={() => setQuickActionItem(null)}
        item={quickActionItem}
        onItemUpdated={() => void loadAll(true)}
        onHidden={(hiddenId) => removeItemFromRecommendations(hiddenId)}
      />
    </div>
  );
}
