'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Dices, ExternalLink, RefreshCw, Sparkles, Star } from 'lucide-react';
import { BR_AGE_SCALE, formatBrAgeLabel } from '@claquet/shared';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { BrAgeBadge } from '@/components/ui/BrAgeBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { PageHeader } from '@/components/ui/PageHeader';
import { MarkWatchedModal } from '@/components/content/MarkWatchedModal';
import { useAuth } from '@/context/AuthContext';
import {
  ApiError,
  drawSmartRecommendation,
  drawWishlistWithFilters,
  getGenres,
  getTmdbPosterUrl,
  sendRecommendationFeedback,
  updateLibraryItem,
} from '@/lib/api';
import type { ContentCardDto, ContentType, GenreDto } from '@/lib/types';

export default function SorteioPage() {
  const { isAuthenticated, isLoading: authLoading } = useAuth();

  const [genres, setGenres] = useState<GenreDto[]>([]);
  const [sourceMode, setSourceMode] = useState<'WATCHLIST' | 'SMART'>('WATCHLIST');
  const [rejectedIds, setRejectedIds] = useState<number[]>([]);
  const [type, setType] = useState<'ALL' | ContentType>('ALL');
  const [selectedGenreIds, setSelectedGenreIds] = useState<number[]>([]);
  const [maxBrAge, setMaxBrAge] = useState<string>('');
  const [maxRuntimeMinutes, setMaxRuntimeMinutes] = useState<string>('');

  const [drawing, setDrawing] = useState(false);
  const [markingWatched, setMarkingWatched] = useState(false);
  const [savingWishlist, setSavingWishlist] = useState(false);
  const [quickMood, setQuickMood] = useState<'LIGHT' | 'TENSE' | 'EMOTIONAL' | 'ACTION' | null>(null);
  const [quickTime, setQuickTime] = useState<'' | '90' | '120'>('');
  const [markWatchedModalOpen, setMarkWatchedModalOpen] = useState(false);
  const [hasDrawn, setHasDrawn] = useState(false);
  const [drawnItem, setDrawnItem] = useState<ContentCardDto | null>(null);
  const [totalCandidates, setTotalCandidates] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (isAuthenticated) {
      getGenres().then(setGenres).catch(() => undefined);
    }
  }, [isAuthenticated]);

  function toggleGenre(id: number) {
    setSelectedGenreIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  async function handleDraw(extraExcludeIds: number[] = []) {
    setDrawing(true);
    setError(null);
    setFeedback(null);
    try {
      const parsedRuntime = Number(maxRuntimeMinutes);
      const excludeList = Array.from(new Set([...rejectedIds, ...extraExcludeIds]));
      const payload = {
        type,
        genreIds: selectedGenreIds.length > 0 ? selectedGenreIds : undefined,
        maxBrAge: maxBrAge !== '' ? Number(maxBrAge) : undefined,
        maxRuntimeMinutes:
          maxRuntimeMinutes && Number.isInteger(parsedRuntime) && parsedRuntime > 0
            ? parsedRuntime
            : undefined,
      };
      const drawFn =
        sourceMode === 'SMART'
          ? () => drawSmartRecommendation({ ...payload, excludeContentIds: excludeList })
          : () =>
              drawWishlistWithFilters(
                excludeList.length > 0 ? { ...payload, excludeContentIds: excludeList } : payload,
              );

      let res = await drawFn();
      if (drawnItem && res.totalCandidates > 1 && res.item?.id === drawnItem.id) {
        res = await drawFn();
      }
      setDrawnItem(res.item);
      setTotalCandidates(res.totalCandidates);
      setHasDrawn(true);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : sourceMode === 'SMART'
            ? 'Não foi possível sortear recomendações SMART.'
            : 'Não foi possível sortear da sua Watchlist.',
      );
    } finally {
      setDrawing(false);
    }
  }

  async function handleNotInMood() {
    if (!drawnItem) return;
    const rejectedId = drawnItem.id;
    setRejectedIds((prev) => (prev.includes(rejectedId) ? prev : [...prev, rejectedId]));
    if (sourceMode === 'SMART') {
      try {
        await sendRecommendationFeedback({ contentId: rejectedId, value: 'IRRELEVANT' });
      } catch {
        // segue para o próximo sorteio mesmo se feedback falhar
      }
    }
    await handleDraw([rejectedId]);
  }

  async function handleSaveToWatchlist() {
    if (!drawnItem) return;
    setSavingWishlist(true);
    setError(null);
    try {
      await updateLibraryItem(drawnItem.id, { inWishlist: true });
      setDrawnItem((prev) =>
        prev
          ? {
              ...prev,
              userState: {
                ...(prev.userState ?? {}),
                isWatched: prev.userState?.isWatched ?? false,
                liked: prev.userState?.liked ?? null,
                isFavorite: prev.userState?.isFavorite ?? false,
                rating: prev.userState?.rating ?? null,
                effectiveRating: prev.userState?.effectiveRating ?? null,
                inWishlist: true,
              },
            }
          : prev,
      );
      setFeedback(`"${drawnItem.title}" salvo na sua Watchlist!`);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível salvar na Watchlist.',
      );
    } finally {
      setSavingWishlist(false);
    }
  }

  async function handleQuickThreeTapDraw() {
    const moodKeywords: Record<'LIGHT' | 'TENSE' | 'EMOTIONAL' | 'ACTION', string[]> = {
      LIGHT: ['comédia', 'animação', 'família', 'aventura'],
      TENSE: ['suspense', 'thriller', 'terror', 'mistério', 'crime'],
      EMOTIONAL: ['drama', 'romance', 'história'],
      ACTION: ['ação', 'ficção', 'fantasia'],
    };
    const matchedGenreIds = quickMood
      ? genres
          .filter((g) =>
            moodKeywords[quickMood].some((kw) => g.name.toLowerCase().includes(kw)),
          )
          .map((g) => g.id)
      : [];

    setSelectedGenreIds(matchedGenreIds);
    setMaxRuntimeMinutes(quickTime);
    setRejectedIds([]);
    setDrawing(true);
    setError(null);
    setFeedback(null);
    try {
      const parsedRuntime = Number(quickTime);
      const payload = {
        type,
        genreIds: matchedGenreIds.length > 0 ? matchedGenreIds : undefined,
        maxBrAge: maxBrAge !== '' ? Number(maxBrAge) : undefined,
        maxRuntimeMinutes:
          quickTime && Number.isInteger(parsedRuntime) && parsedRuntime > 0
            ? parsedRuntime
            : undefined,
      };
      const res =
        sourceMode === 'SMART'
          ? await drawSmartRecommendation(payload)
          : await drawWishlistWithFilters(payload);
      setDrawnItem(res.item);
      setTotalCandidates(res.totalCandidates);
      setHasDrawn(true);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível concluir o sorteio rápido.',
      );
    } finally {
      setDrawing(false);
    }
  }

  async function handleConfirmMarkWatched(liked: boolean) {
    if (!drawnItem) return;
    setMarkingWatched(true);
    setError(null);
    try {
      await updateLibraryItem(drawnItem.id, { isWatched: true, liked });
      setDrawnItem((prev) =>
        prev
          ? {
              ...prev,
              userState: {
                ...(prev.userState ?? {}),
                inWishlist: prev.userState?.inWishlist ?? false,
                isFavorite: prev.userState?.isFavorite ?? false,
                rating: prev.userState?.rating ?? null,
                effectiveRating: prev.userState?.effectiveRating ?? null,
                isWatched: true,
                liked,
              },
            }
          : prev,
      );
      setMarkWatchedModalOpen(false);
      setFeedback(
        `"${drawnItem.title}" marcado como Assistido (${liked ? 'Gostei' : 'Não gostei'})!`,
      );
    } catch (err) {
      setMarkWatchedModalOpen(false);
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível marcar o título como assistido.',
      );
    } finally {
      setMarkingWatched(false);
    }
  }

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
        <h1 className="text-2xl font-bold text-[var(--text)]">Entre para sortear da sua Watchlist</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Deixe o Claquet escolher seu próximo filme ou série com base em tempo disponível, gêneros e classificação BR.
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

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Sessão rápida"
        title={sourceMode === 'SMART' ? 'Sorteio SMART' : 'Sorteio da Watchlist'}
        subtitle={
          sourceMode === 'SMART'
            ? 'Deixe o motor SMART escolher um filme ou série alinhado ao seu perfil de gosto.'
            : 'Filtre sua lista de desejos e sorteie o que assistir hoje sem indecisão.'
        }
        className="border-b border-[var(--border-subtle)] pb-5"
        actions={
          <Link
            href="/watchlist"
            className="inline-flex w-fit touch-manipulation items-center rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-4 py-2.5 text-[12px] font-medium text-[var(--text)] hover:border-[var(--gold)]/60"
          >
            Ver minha Watchlist completa
          </Link>
        }
      />

      {error ? <AlertBanner variant="error" message={error} /> : null}
      {feedback ? <AlertBanner variant="success" message={feedback} /> : null}

      {/* Feature #2: Escolha em 3 Toques — Humor & Tempo Agora */}
      <Card className="space-y-4 border-[var(--primary)]/30 bg-[var(--bg-elevated)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--primary)]">
              Escolha em 3 Toques
            </p>
            <h2 className="text-base font-bold text-[var(--text)]">
              Humor &amp; Tempo Agora
            </h2>
          </div>
          <Button
            onClick={() => void handleQuickThreeTapDraw()}
            disabled={drawing}
            className="h-9 px-4 text-xs"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            {drawing ? 'Escolhendo...' : 'Escolher agora'}
          </Button>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-1.5">
            <span className="block text-[11px] font-semibold text-[var(--text-muted)]">
              1. Como você está agora?
            </span>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'LIGHT', label: 'Leve & Divertido' },
                  { id: 'TENSE', label: 'Tenso & Suspense' },
                  { id: 'EMOTIONAL', label: 'Emocionante' },
                  { id: 'ACTION', label: 'Ação & Sci-Fi' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={quickMood === m.id}
                  onClick={() => setQuickMood((prev) => (prev === m.id ? null : m.id))}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                    quickMood === m.id
                      ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]'
                      : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-[11px] font-semibold text-[var(--text-muted)]">
              2. Quanto tempo disponível?
            </span>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: '90', label: 'Até 90 min' },
                  { id: '120', label: 'Até 2h' },
                  { id: '', label: 'Sem limite' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id || 'ANY'}
                  type="button"
                  aria-pressed={quickTime === t.id}
                  onClick={() => setQuickTime(t.id)}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                    quickTime === t.id
                      ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]'
                      : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Filters */}
        <Card className="space-y-5 lg:col-span-5">
          <h2 className="text-lg font-bold text-[var(--text)]">Filtros do sorteio</h2>

          <div className="grid grid-cols-2 gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] p-1">
            <button
              type="button"
              onClick={() => {
                setSourceMode('WATCHLIST');
                setRejectedIds([]);
              }}
              className={`rounded-[6px] px-3 py-1.5 text-xs font-semibold transition-colors ${
                sourceMode === 'WATCHLIST'
                  ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              Minha Watchlist
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceMode('SMART');
                setRejectedIds([]);
              }}
              className={`rounded-[6px] px-3 py-1.5 text-xs font-semibold transition-colors ${
                sourceMode === 'SMART'
                  ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              Motor SMART
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setType('MOVIE');
                setMaxRuntimeMinutes('100');
              }}
              className="rounded-full border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-1 text-xs font-semibold text-[var(--text-muted)] transition-colors hover:border-[var(--primary)] hover:text-[var(--text)]"
            >
              Filme curto (≤ 100 min)
            </button>
            <button
              type="button"
              onClick={() => {
                setType('SERIES');
                setMaxRuntimeMinutes('');
              }}
              className="rounded-full border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-1 text-xs font-semibold text-[var(--text-muted)] transition-colors hover:border-[var(--primary)] hover:text-[var(--text)]"
            >
              Série para maratonar
            </button>
            <button
              type="button"
              onClick={() => {
                setType('ALL');
                setSelectedGenreIds([]);
                setMaxBrAge('');
                setMaxRuntimeMinutes('');
                setRejectedIds([]);
                setQuickMood(null);
                setQuickTime('');
              }}
              className="rounded-full border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-1 text-xs font-semibold text-[var(--text-muted)] transition-colors hover:border-[var(--primary)] hover:text-[var(--text)]"
            >
              Limpar filtros
            </button>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="draw-type" className="block text-sm font-medium text-[var(--text)]">
              Tipo
            </label>
            <select
              id="draw-type"
              value={type}
              onChange={(e) => setType(e.target.value as 'ALL' | ContentType)}
              className="w-full touch-manipulation rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--text)]"
            >
              <option value="ALL">Filmes e Séries</option>
              <option value="MOVIE">Somente Filmes</option>
              <option value="SERIES">Somente Séries</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="draw-max-age" className="block text-sm font-medium text-[var(--text)]">
              Classificação máxima BR (N7)
            </label>
            <select
              id="draw-max-age"
              value={maxBrAge}
              onChange={(e) => setMaxBrAge(e.target.value)}
              className="w-full touch-manipulation rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--text)]"
            >
              <option value="">Sem limite de idade</option>
              {BR_AGE_SCALE.map((age) => (
                <option key={age} value={String(age)}>
                  {formatBrAgeLabel(age)}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <Input
              label="Duração máxima (minutos)"
              name="maxRuntimeMinutes"
              type="number"
              min={15}
              max={600}
              value={maxRuntimeMinutes}
              onChange={(e) => setMaxRuntimeMinutes(e.target.value)}
              placeholder="Ex.: 120"
            />
            <div className="flex flex-wrap gap-1.5">
              {[90, 120, 150].map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => setMaxRuntimeMinutes(String(mins))}
                  className={`rounded-lg border px-2.5 py-1 text-xs ${
                    maxRuntimeMinutes === String(mins)
                      ? 'border-[var(--primary)] bg-[var(--primary)]/15 text-[var(--primary)]'
                      : 'border-[var(--border)] text-[var(--text-muted)]'
                  }`}
                >
                  Até {mins} min
                </button>
              ))}
              {maxRuntimeMinutes ? (
                <button
                  type="button"
                  onClick={() => setMaxRuntimeMinutes('')}
                  className="rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs text-[var(--text-muted)]"
                >
                  Limpar
                </button>
              ) : null}
            </div>
          </div>

          {genres.length > 0 ? (
            <div className="space-y-2">
              <span className="block text-sm font-medium text-[var(--text)]">Gêneros</span>
              <div className="flex flex-wrap gap-1.5">
                {genres.map((g) => {
                  const selected = selectedGenreIds.includes(g.id);
                  return (
                    <button
                      key={g.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleGenre(g.id)}
                      className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                        selected
                          ? 'border-[var(--primary)] bg-[var(--primary)]/15 text-[var(--primary)]'
                          : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {g.name}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <Button onClick={() => void handleDraw()} disabled={drawing} fullWidth>
            <Dices className={`h-4 w-4 ${drawing ? 'animate-spin' : ''}`} aria-hidden="true" />
            {drawing
              ? 'Sorteando...'
              : sourceMode === 'SMART'
                ? 'Sortear com SMART'
                : 'Sortear da Watchlist'}
          </Button>
        </Card>

        {/* Result Reveal */}
        <div className="lg:col-span-7">
          {!hasDrawn ? (
            <Card className="flex h-full flex-col items-center justify-center space-y-4 py-16 text-center">
              <div className="inline-flex h-16 w-16 items-center justify-center rounded-[10px] bg-[var(--primary)]/15 text-[var(--primary)]">
                <Sparkles className="h-8 w-8" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h2 className="text-xl font-bold text-[var(--text)]">Pronto para o sorteio?</h2>
                <p className="mx-auto max-w-sm text-sm text-[var(--text-muted)]">
                  {sourceMode === 'SMART'
                    ? 'Ajuste os filtros ao lado ou sorteie uma recomendação SMART personalizada para o seu perfil.'
                    : 'Ajuste os filtros ao lado ou sorteie diretamente de toda a sua Watchlist.'}
                </p>
              </div>
            </Card>
          ) : !drawnItem ? (
            <Card className="flex h-full flex-col items-center justify-center space-y-4 py-16 text-center">
              <p className="text-base font-semibold text-[var(--text)]">
                {sourceMode === 'SMART'
                  ? 'Nenhuma recomendação SMART encontrada para estes filtros.'
                  : 'Nenhum título encontrado na sua Watchlist para estes filtros.'}
              </p>
              <p className="max-w-md text-sm text-[var(--text-muted)]">
                Candidatos compatíveis: {totalCandidates}. Tente remover algum filtro ou adicionar novos títulos na Descoberta.
              </p>
              <Link
                href="/descoberta"
                className="rounded-[6px] bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-[var(--primary-foreground)]"
              >
                Explorar na Descoberta
              </Link>
            </Card>
          ) : (
            <Card className="space-y-5 border-[var(--primary)]/40 transition-all">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge className="border-[var(--primary)]/40 text-[var(--primary)]">
                  Sorteado entre {totalCandidates}{' '}
                  {totalCandidates === 1 ? 'candidato' : 'candidatos'}
                </Badge>
                <Button
                  variant="secondary"
                  disabled={drawing}
                  onClick={() => void handleDraw(drawnItem ? [drawnItem.id] : [])}
                  className="px-3 py-1.5 text-xs"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${drawing ? 'animate-spin' : ''}`} aria-hidden="true" />
                  Sortear outro
                </Button>
              </div>

              <div className="flex flex-col gap-5 sm:flex-row">
                <img
                  src={getTmdbPosterUrl(drawnItem.posterPath, 'w500')}
                  alt={`Pôster de ${drawnItem.title}`}
                  decoding="async"
                  className="h-64 w-44 shrink-0 self-center rounded-[8px] border border-[var(--border)] object-cover shadow-xl sm:self-start"
                />
                <div className="min-w-0 flex-1 space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge>{drawnItem.type === 'MOVIE' ? 'Filme' : 'Série'}</Badge>
                    <BrAgeBadge age={drawnItem.effectiveBrAge} showFullLabel />
                    {drawnItem.tmdbRating !== null ? (
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-[var(--text)]">
                        <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
                        {drawnItem.tmdbRating.toFixed(1)}
                      </span>
                    ) : null}
                  </div>

                  <h2 className="text-2xl font-bold text-[var(--text)]">{drawnItem.title}</h2>

                  <div className="flex flex-wrap gap-3 text-xs text-[var(--text-muted)]">
                    {drawnItem.releaseYear ? <span>{drawnItem.releaseYear}</span> : null}
                    {drawnItem.runtimeMinutes ? (
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        {drawnItem.runtimeMinutes} min
                      </span>
                    ) : null}
                  </div>

                  {drawnItem.genres?.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {drawnItem.genres.map((g) => (
                        <Badge key={g.id}>{g.name}</Badge>
                      ))}
                    </div>
                  ) : null}

                  {drawnItem.overview ? (
                    <p className="text-sm leading-relaxed text-[var(--text-muted)]">
                      {drawnItem.overview}
                    </p>
                  ) : null}

                  <div className="flex flex-wrap gap-2 pt-2">
                    <Link
                      href={`/conteudo/${drawnItem.id}`}
                      className="inline-flex items-center gap-2 rounded-[6px] bg-[var(--primary)] px-4 py-2.5 text-sm font-semibold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)]"
                    >
                      <ExternalLink className="h-4 w-4" aria-hidden="true" />
                      Abrir detalhes
                    </Link>
                    <Button
                      variant="secondary"
                      disabled={markingWatched}
                      onClick={() => setMarkWatchedModalOpen(true)}
                    >
                      <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                      {markingWatched ? 'Salvando...' : 'Marcar como assistido'}
                    </Button>
                    {sourceMode === 'SMART' && !drawnItem.userState?.inWishlist ? (
                      <Button
                        variant="secondary"
                        disabled={savingWishlist}
                        onClick={() => void handleSaveToWatchlist()}
                      >
                        {savingWishlist ? 'Salvando...' : 'Salvar na Watchlist'}
                      </Button>
                    ) : null}
                    <Button
                      variant="secondary"
                      disabled={drawing}
                      onClick={() => void handleNotInMood()}
                    >
                      Não estou no clima
                    </Button>
                  </div>
                </div>
              </div>
            </Card>
          )}
        </div>
      </div>

      <MarkWatchedModal
        open={markWatchedModalOpen && Boolean(drawnItem)}
        title={drawnItem?.title ?? ''}
        isSubmitting={markingWatched}
        onClose={() => setMarkWatchedModalOpen(false)}
        onConfirm={handleConfirmMarkWatched}
      />
    </div>
  );
}
