'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Edit3,
  History,
  Plus,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { PopcornRating } from '@/components/ui/PopcornRating';
import { useAuth } from '@/context/AuthContext';
import {
  ApiError,
  createDiaryEntry,
  deleteDiaryEntry,
  deleteTimelineActivity,
  getDiaryEntries,
  getTimeline,
  getTmdbPosterUrl,
  restoreTimelineActivity,
  updateDiaryEntry,
} from '@/lib/api';
import type { DiaryEntryDto, TimelineActivityType, TimelineItemDto } from '@/lib/types';

type ActiveTab = 'timeline' | 'diary';

const ACTIVITY_TYPE_OPTIONS: Array<{ value: '' | TimelineActivityType; label: string }> = [
  { value: '', label: 'Todas as atividades' },
  { value: 'MOVIE_WATCHED', label: 'Filme assistido' },
  { value: 'MOVIE_SESSION', label: 'Sessão de filme' },
  { value: 'EPISODE_WATCHED', label: 'Episódio assistido' },
  { value: 'SEASON_WATCHED', label: 'Temporada assistida' },
  { value: 'SERIES_STATUS_CHANGED', label: 'Status de série alterado' },
  { value: 'RATING_CHANGED', label: 'Avaliação atualizada' },
  { value: 'WISHLIST_ADDED', label: 'Adicionado à Watchlist' },
  { value: 'WISHLIST_REMOVED', label: 'Removido da Watchlist' },
  { value: 'FAVORITE_ADDED', label: 'Adicionado aos Favoritos' },
  { value: 'FAVORITE_REMOVED', label: 'Removido dos Favoritos' },
  { value: 'WATCHED_REMOVED', label: 'Removido de Assistidos' },
  { value: 'COLLECTION_CHANGED', label: 'Coleção atualizada' },
  { value: 'COOP_CHOICE', label: 'Escolha no Modo Coop' },
  { value: 'OTHER', label: 'Outra atividade' },
];

const ACTIVITY_TYPE_LABELS: Record<string, string> = Object.fromEntries(
  ACTIVITY_TYPE_OPTIONS.filter((opt) => opt.value !== '').map((opt) => [opt.value, opt.label]),
);

function formatActivityDate(iso: string, hasTime: boolean): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  if (hasTime) {
    return date.toLocaleString('pt-BR', {
      dateStyle: 'short',
      timeStyle: 'short',
    });
  }
  return date.toLocaleDateString('pt-BR', { timeZone: 'UTC' });
}

export default function HistoricoPage() {
  const { isAuthenticated, isLoading: authLoading } = useAuth();

  const [activeTab, setActiveTab] = useState<ActiveTab>('timeline');
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Timeline state
  const [timelineItems, setTimelineItems] = useState<TimelineItemDto[]>([]);
  const [timelineTotal, setTimelineTotal] = useState(0);
  const [timelinePage, setTimelinePage] = useState(1);
  const [timelineType, setTimelineType] = useState('');
  const [timelineDateFrom, setTimelineDateFrom] = useState('');
  const [timelineDateTo, setTimelineDateTo] = useState('');
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [loadingTimeline, setLoadingTimeline] = useState(false);
  const [busyActivityId, setBusyActivityId] = useState<string | null>(null);
  const [lastDeletedActivity, setLastDeletedActivity] = useState<{
    id: string;
    label: string;
  } | null>(null);

  // Diary state
  const [diaryItems, setDiaryItems] = useState<DiaryEntryDto[]>([]);
  const [diaryTotal, setDiaryTotal] = useState(0);
  const [diaryPage, setDiaryPage] = useState(1);
  const [diaryQuery, setDiaryQuery] = useState('');
  const [appliedDiaryQuery, setAppliedDiaryQuery] = useState('');
  const [diaryDateFrom, setDiaryDateFrom] = useState('');
  const [diaryDateTo, setDiaryDateTo] = useState('');
  const [loadingDiary, setLoadingDiary] = useState(false);
  const [savingDiary, setSavingDiary] = useState(false);

  // Create diary form
  const [createOpen, setCreateOpen] = useState(false);
  const [newEntryDate, setNewEntryDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [newContentId, setNewContentId] = useState('');
  const [newBody, setNewBody] = useState('');

  // Edit diary state
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editContentId, setEditContentId] = useState('');
  const [editBody, setEditBody] = useState('');

  const limit = 20;

  const loadTimeline = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoadingTimeline(true);
    setError(null);
    try {
      const res = await getTimeline({
        type: timelineType || undefined,
        dateFrom: timelineDateFrom || undefined,
        dateTo: timelineDateTo || undefined,
        includeDeleted: includeDeleted || undefined,
        page: timelinePage,
        limit,
      });
      setTimelineItems(res.items);
      setTimelineTotal(res.total);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível carregar a linha do tempo.',
      );
    } finally {
      setLoadingTimeline(false);
    }
  }, [
    isAuthenticated,
    includeDeleted,
    timelineDateFrom,
    timelineDateTo,
    timelinePage,
    timelineType,
  ]);

  const loadDiary = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoadingDiary(true);
    setError(null);
    try {
      const res = await getDiaryEntries({
        q: appliedDiaryQuery || undefined,
        dateFrom: diaryDateFrom || undefined,
        dateTo: diaryDateTo || undefined,
        page: diaryPage,
        limit,
      });
      setDiaryItems(res.items);
      setDiaryTotal(res.total);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível carregar o diário.',
      );
    } finally {
      setLoadingDiary(false);
    }
  }, [appliedDiaryQuery, diaryDateFrom, diaryDateTo, diaryPage, isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) return;
    if (activeTab === 'timeline') {
      void loadTimeline();
    } else {
      void loadDiary();
    }
  }, [activeTab, isAuthenticated, loadDiary, loadTimeline]);

  async function handleDeleteActivity(item: TimelineItemDto) {
    setBusyActivityId(item.id);
    setError(null);
    setFeedback(null);
    try {
      await deleteTimelineActivity(item.id);
      setLastDeletedActivity({
        id: item.id,
        label: item.content?.title ?? ACTIVITY_TYPE_LABELS[item.type] ?? 'Atividade',
      });
      await loadTimeline();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao remover atividade.');
    } finally {
      setBusyActivityId(null);
    }
  }

  async function handleRestoreActivity(activityId: string) {
    setBusyActivityId(activityId);
    setError(null);
    try {
      await restoreTimelineActivity(activityId);
      setLastDeletedActivity(null);
      setFeedback('Atividade restaurada na linha do tempo.');
      await loadTimeline();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao restaurar atividade.');
    } finally {
      setBusyActivityId(null);
    }
  }

  async function handleCreateDiary(event: React.FormEvent) {
    event.preventDefault();
    if (!newBody.trim()) return;

    const parsedContentId = newContentId.trim() ? Number(newContentId) : undefined;
    if (newContentId.trim() && (!Number.isInteger(parsedContentId) || parsedContentId! <= 0)) {
      setError('Informe um ID de título válido ou deixe em branco.');
      return;
    }

    setSavingDiary(true);
    setError(null);
    setFeedback(null);
    try {
      await createDiaryEntry({
        body: newBody.trim(),
        entryDate: newEntryDate || undefined,
        contentId: parsedContentId,
      });
      setNewBody('');
      setNewContentId('');
      setCreateOpen(false);
      setDiaryPage(1);
      setFeedback('Registro adicionado ao diário.');
      await loadDiary();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível criar a entrada do diário.');
    } finally {
      setSavingDiary(false);
    }
  }

  function startEditingDiary(entry: DiaryEntryDto) {
    setEditingEntryId(entry.id);
    setEditDate(entry.entryDate.slice(0, 10));
    setEditContentId(entry.contentId ? String(entry.contentId) : '');
    setEditBody(entry.body);
  }

  async function handleSaveDiaryEdit(id: string) {
    if (!editBody.trim()) {
      setError('O texto do diário não pode ficar vazio.');
      return;
    }

    const parsedContentId = editContentId.trim() ? Number(editContentId) : null;
    if (editContentId.trim() && (!Number.isInteger(parsedContentId) || parsedContentId! <= 0)) {
      setError('Informe um ID de título válido ou deixe em branco.');
      return;
    }

    setSavingDiary(true);
    setError(null);
    setFeedback(null);
    try {
      await updateDiaryEntry(id, {
        body: editBody.trim(),
        entryDate: editDate || undefined,
        contentId: parsedContentId,
      });
      setEditingEntryId(null);
      setFeedback('Entrada do diário atualizada.');
      await loadDiary();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível atualizar a entrada.');
    } finally {
      setSavingDiary(false);
    }
  }

  async function handleDeleteDiary(id: string) {
    setSavingDiary(true);
    setError(null);
    setFeedback(null);
    try {
      await deleteDiaryEntry(id);
      setFeedback('Entrada removida do diário.');
      await loadDiary();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao excluir entrada do diário.');
    } finally {
      setSavingDiary(false);
    }
  }

  if (authLoading) {
    return (
      <Card className="py-12 text-center text-sm text-[var(--text-muted)]">
        Carregando histórico e diário...
      </Card>
    );
  }

  if (!isAuthenticated) {
    return (
      <Card className="mx-auto max-w-xl space-y-4 text-center">
        <History className="mx-auto h-10 w-10 text-[var(--primary)]" aria-hidden="true" />
        <h1 className="text-xl font-bold text-[var(--text)]">Histórico & Diário</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Entre na sua conta para visualizar sua linha do tempo de atividades e manter seu diário pessoal.
        </p>
        <div className="flex justify-center gap-3">
          <Link
            href="/login"
            className="rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-[var(--primary-foreground)]"
          >
            Entrar
          </Link>
          <Link
            href="/cadastro"
            className="rounded-xl border border-[var(--border)] bg-[var(--bg-muted)] px-4 py-2 text-sm font-medium text-[var(--text)]"
          >
            Criar conta
          </Link>
        </div>
      </Card>
    );
  }

  const timelineTotalPages = Math.max(1, Math.ceil(timelineTotal / limit));
  const diaryTotalPages = Math.max(1, Math.ceil(diaryTotal / limit));

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text)]">Histórico & Diário</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Acompanhe todas as suas ações na plataforma e registre reflexões pessoais com busca em português.
          </p>
        </div>
      </header>

      {/* Dual Tabs */}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Alternar entre Linha do Tempo e Diário">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'timeline'}
          onClick={() => setActiveTab('timeline')}
          className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-medium transition-colors ${
            activeTab === 'timeline'
              ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)] font-semibold'
              : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text)]'
          }`}
        >
          <History className="h-4 w-4" aria-hidden="true" />
          Linha do Tempo
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'diary'}
          onClick={() => setActiveTab('diary')}
          className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-medium transition-colors ${
            activeTab === 'diary'
              ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)] font-semibold'
              : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text)]'
          }`}
        >
          <BookOpen className="h-4 w-4" aria-hidden="true" />
          Diário
        </button>
      </div>

      {error ? <AlertBanner variant="error" message={error} /> : null}
      {feedback ? <AlertBanner variant="success" message={feedback} /> : null}

      {/* Undo Soft-Delete Toast Banner */}
      {lastDeletedActivity ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-[var(--text)]"
        >
          <span>
            Atividade removida: <strong>{lastDeletedActivity.label}</strong>
          </span>
          <Button
            variant="secondary"
            disabled={busyActivityId === lastDeletedActivity.id}
            onClick={() => void handleRestoreActivity(lastDeletedActivity.id)}
            className="px-3 py-1.5 text-xs"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Desfazer exclusão
          </Button>
        </div>
      ) : null}

      {/* TIMELINE TAB */}
      {activeTab === 'timeline' ? (
        <div className="space-y-4">
          <Card className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <label htmlFor="timeline-type-filter" className="block text-xs font-medium text-[var(--text)]">
                Tipo de atividade
              </label>
              <select
                id="timeline-type-filter"
                value={timelineType}
                onChange={(event) => {
                  setTimelineType(event.target.value);
                  setTimelinePage(1);
                }}
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--text)]"
              >
                {ACTIVITY_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value || 'ALL'} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <Input
              label="De"
              name="timelineDateFrom"
              type="date"
              value={timelineDateFrom}
              onChange={(event) => {
                setTimelineDateFrom(event.target.value);
                setTimelinePage(1);
              }}
            />

            <Input
              label="Até"
              name="timelineDateTo"
              type="date"
              value={timelineDateTo}
              onChange={(event) => {
                setTimelineDateTo(event.target.value);
                setTimelinePage(1);
              }}
            />

            <div className="flex flex-wrap items-end justify-between gap-2 sm:col-span-2 lg:col-span-1">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--text-muted)]">
                <input
                  type="checkbox"
                  checked={includeDeleted}
                  onChange={(event) => {
                    setIncludeDeleted(event.target.checked);
                    setTimelinePage(1);
                  }}
                  className="h-3.5 w-3.5 rounded border-[var(--border)] accent-[var(--primary)]"
                />
                Exibir na lixeira
              </label>
              <Button
                variant="ghost"
                onClick={() => {
                  setTimelineType('');
                  setTimelineDateFrom('');
                  setTimelineDateTo('');
                  setIncludeDeleted(false);
                  setTimelinePage(1);
                }}
              >
                Limpar filtros
              </Button>
            </div>
          </Card>

          {loadingTimeline ? (
            <Card className="py-12 text-center text-sm text-[var(--text-muted)]">
              Carregando atividades da linha do tempo...
            </Card>
          ) : timelineItems.length === 0 ? (
            <Card className="py-12 text-center text-sm text-[var(--text-muted)]">
              Nenhuma atividade encontrada para os filtros selecionados.
            </Card>
          ) : (
            <ul className="space-y-3">
              {timelineItems.map((item) => {
                const typeLabel = ACTIVITY_TYPE_LABELS[item.type] ?? item.type;
                const isDeleted = Boolean(item.deletedAt);

                return (
                  <li key={item.id}>
                    <Card className={`flex flex-col gap-4 p-4 sm:flex-row sm:items-center ${isDeleted ? 'opacity-65' : ''}`}>
                      {item.content ? (
                        <Link href={`/conteudo/${item.content.id}`} className="shrink-0">
                          <img
                            src={getTmdbPosterUrl(item.content.posterPath, 'w342')}
                            alt={`Pôster de ${item.content.title}`}
                            className="h-20 w-14 rounded-lg border border-[var(--border)] object-cover"
                          />
                        </Link>
                      ) : null}

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge>{typeLabel}</Badge>
                          <span className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)]">
                            <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                            {formatActivityDate(item.occurredAt, item.hasTime)}
                          </span>
                        </div>

                        {item.content ? (
                          <Link
                            href={`/conteudo/${item.content.id}`}
                            className="block text-sm font-bold text-[var(--text)] hover:text-[var(--primary)]"
                          >
                            {item.content.title}
                            {item.content.releaseYear ? ` (${item.content.releaseYear})` : ''}
                          </Link>
                        ) : null}

                        {item.episode ? (
                          <p className="text-xs font-medium text-[var(--primary)]">
                            Episódio T{item.episode.seasonNumber}E{item.episode.episodeNumber}
                            {item.episode.name ? ` — ${item.episode.name}` : ''}
                          </p>
                        ) : null}

                        {item.rating !== null ? (
                          <PopcornRating size="sm" value={item.rating} readOnly />
                        ) : null}

                        {item.note ? (
                          <p className="text-xs text-[var(--text-muted)]">{item.note}</p>
                        ) : null}
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {isDeleted ? (
                          <Button
                            variant="secondary"
                            disabled={busyActivityId === item.id}
                            onClick={() => void handleRestoreActivity(item.id)}
                            className="px-3 py-1.5 text-xs"
                          >
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            Restaurar
                          </Button>
                        ) : (
                          <button
                            type="button"
                            aria-label={`Remover atividade ${typeLabel}`}
                            disabled={busyActivityId === item.id}
                            onClick={() => void handleDeleteActivity(item)}
                            className="inline-flex items-center gap-1 rounded-xl border border-[var(--border)] px-3 py-1.5 text-xs text-[var(--text-muted)] hover:border-rose-500/40 hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Remover
                          </button>
                        )}
                      </div>
                    </Card>
                  </li>
                );
              })}
            </ul>
          )}

          {timelineTotal > limit ? (
            <div className="flex items-center justify-center gap-3 pt-2">
              <Button
                variant="secondary"
                disabled={timelinePage <= 1 || loadingTimeline}
                onClick={() => setTimelinePage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                Anterior
              </Button>
              <span className="text-xs text-[var(--text-muted)]">
                Página {timelinePage} de {timelineTotalPages}
              </span>
              <Button
                variant="secondary"
                disabled={timelinePage >= timelineTotalPages || loadingTimeline}
                onClick={() => setTimelinePage((p) => p + 1)}
              >
                Próxima
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        /* DIARY TAB */
        <div className="space-y-4">
          <Card className="space-y-4 p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  setAppliedDiaryQuery(diaryQuery.trim());
                  setDiaryPage(1);
                }}
                className="flex flex-1 flex-col gap-2 sm:flex-row"
              >
                <div className="relative flex-1">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    aria-label="Buscar no diário"
                    value={diaryQuery}
                    onChange={(event) => setDiaryQuery(event.target.value)}
                    placeholder="Buscar anotações no diário (em português)..."
                    className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] py-2.5 pr-4 pl-10 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)]/70 focus:border-[var(--primary)] focus:outline-none"
                  />
                </div>
                <Button type="submit" variant="secondary">
                  Buscar no diário
                </Button>
              </form>

              <Button onClick={() => setCreateOpen((prev) => !prev)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Nova entrada
              </Button>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <Input
                label="Data inicial"
                name="diaryDateFrom"
                type="date"
                value={diaryDateFrom}
                onChange={(event) => {
                  setDiaryDateFrom(event.target.value);
                  setDiaryPage(1);
                }}
              />
              <Input
                label="Data final"
                name="diaryDateTo"
                type="date"
                value={diaryDateTo}
                onChange={(event) => {
                  setDiaryDateTo(event.target.value);
                  setDiaryPage(1);
                }}
              />
              <div className="flex items-end">
                <Button
                  variant="ghost"
                  onClick={() => {
                    setDiaryQuery('');
                    setAppliedDiaryQuery('');
                    setDiaryDateFrom('');
                    setDiaryDateTo('');
                    setDiaryPage(1);
                  }}
                >
                  Limpar busca
                </Button>
              </div>
            </div>
          </Card>

          {/* Create Diary Entry Form */}
          {createOpen ? (
            <Card>
              <form onSubmit={(event) => void handleCreateDiary(event)} className="space-y-4">
                <h2 className="text-base font-bold text-[var(--text)]">Nova entrada no diário</h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input
                    label="Data da entrada"
                    name="entryDate"
                    type="date"
                    value={newEntryDate}
                    onChange={(event) => setNewEntryDate(event.target.value)}
                    required
                  />
                  <Input
                    label="ID do título vinculado (opcional)"
                    name="contentId"
                    type="number"
                    min="1"
                    placeholder="Ex.: 101"
                    value={newContentId}
                    onChange={(event) => setNewContentId(event.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="new-diary-body" className="block text-sm font-medium text-[var(--text)]">
                    Texto da entrada
                  </label>
                  <textarea
                    id="new-diary-body"
                    rows={4}
                    required
                    value={newBody}
                    onChange={(event) => setNewBody(event.target.value)}
                    placeholder="Escreva suas impressões, análises ou lembranças sobre o que assistiu..."
                    className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)]/70"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" onClick={() => setCreateOpen(false)} disabled={savingDiary}>
                    Cancelar
                  </Button>
                  <Button type="submit" disabled={savingDiary || !newBody.trim()}>
                    {savingDiary ? 'Salvando...' : 'Salvar entrada'}
                  </Button>
                </div>
              </form>
            </Card>
          ) : null}

          {loadingDiary ? (
            <Card className="py-12 text-center text-sm text-[var(--text-muted)]">
              Carregando entradas do diário...
            </Card>
          ) : diaryItems.length === 0 ? (
            <Card className="space-y-3 py-12 text-center">
              <BookOpen className="mx-auto h-8 w-8 text-[var(--text-muted)]" aria-hidden="true" />
              <p className="text-sm font-semibold text-[var(--text)]">
                Nenhuma entrada encontrada no diário.
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                Crie sua primeira anotação para registrar pensamentos e resenhas pessoais.
              </p>
            </Card>
          ) : (
            <div className="space-y-3">
              {diaryItems.map((entry) => (
                <Card key={entry.id} className="space-y-3 p-4">
                  {editingEntryId === entry.id ? (
                    <div className="space-y-3">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Input
                          label="Data"
                          name={`edit-date-${entry.id}`}
                          type="date"
                          value={editDate}
                          onChange={(event) => setEditDate(event.target.value)}
                        />
                        <Input
                          label="ID do título vinculado (opcional)"
                          name={`edit-content-${entry.id}`}
                          type="number"
                          min="1"
                          value={editContentId}
                          onChange={(event) => setEditContentId(event.target.value)}
                        />
                      </div>
                      <textarea
                        aria-label="Editar texto da entrada do diário"
                        rows={4}
                        value={editBody}
                        onChange={(event) => setEditBody(event.target.value)}
                        className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--text)]"
                      />
                      <div className="flex justify-end gap-2">
                        <Button
                          variant="ghost"
                          onClick={() => setEditingEntryId(null)}
                          disabled={savingDiary}
                        >
                          Cancelar
                        </Button>
                        <Button
                          disabled={savingDiary}
                          onClick={() => void handleSaveDiaryEdit(entry.id)}
                        >
                          Salvar alterações
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge>
                            <Calendar className="mr-1 h-3 w-3" aria-hidden="true" />
                            {new Date(entry.entryDate).toLocaleDateString('pt-BR', {
                              timeZone: 'UTC',
                            })}
                          </Badge>
                          {entry.content ? (
                            <Link
                              href={`/conteudo/${entry.content.id}`}
                              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--primary)] hover:underline"
                            >
                              {entry.content.title}
                            </Link>
                          ) : entry.contentId ? (
                            <Link
                              href={`/conteudo/${entry.contentId}`}
                              className="text-xs font-medium text-[var(--primary)] hover:underline"
                            >
                              Título #{entry.contentId}
                            </Link>
                          ) : null}
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            aria-label="Editar entrada do diário"
                            onClick={() => startEditingDiary(entry)}
                            className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-muted)] hover:text-[var(--text)]"
                          >
                            <Edit3 className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            aria-label="Excluir entrada do diário"
                            disabled={savingDiary}
                            onClick={() => void handleDeleteDiary(entry.id)}
                            className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)]"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <div className="flex gap-4">
                        {entry.content ? (
                          <Link href={`/conteudo/${entry.content.id}`} className="hidden shrink-0 sm:block">
                            <img
                              src={getTmdbPosterUrl(entry.content.posterPath, 'w342')}
                              alt={`Pôster de ${entry.content.title}`}
                              className="h-20 w-14 rounded-lg border border-[var(--border)] object-cover"
                            />
                          </Link>
                        ) : null}
                        <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--text)]">
                          {entry.body}
                        </p>
                      </div>
                    </>
                  )}
                </Card>
              ))}
            </div>
          )}

          {diaryTotal > limit ? (
            <div className="flex items-center justify-center gap-3 pt-2">
              <Button
                variant="secondary"
                disabled={diaryPage <= 1 || loadingDiary}
                onClick={() => setDiaryPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                Anterior
              </Button>
              <span className="text-xs text-[var(--text-muted)]">
                Página {diaryPage} de {diaryTotalPages}
              </span>
              <Button
                variant="secondary"
                disabled={diaryPage >= diaryTotalPages || loadingDiary}
                onClick={() => setDiaryPage((p) => p + 1)}
              >
                Próxima
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
