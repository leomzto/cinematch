'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Bookmark,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  History,
  LayoutGrid,
  List as ListIcon,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { escapeCsvField, formatEpisodeCode } from '@claquet/shared';
import { AddWatchLogModal } from '@/components/library/AddWatchLogModal';
import { ImportHistoryModal } from '@/components/library/ImportHistoryModal';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { PageHeader } from '@/components/ui/PageHeader';
import { PopcornRating } from '@/components/ui/PopcornRating';
import { RatingSegments } from '@/components/ui/RatingSegments';
import { useAuth } from '@/context/AuthContext';
import {
  ApiError,
  createDiaryEntry,
  deleteDiaryEntry,
  deleteTimelineActivity,
  getDiaryEntries,
  getSearchSuggestions,
  getStatsOverview,
  getTimeline,
  getTmdbPosterUrl,
  restoreTimelineActivity,
  updateDiaryEntry,
} from '@/lib/api';
import { extractUiPrefsFromSettings, loadLocalUiPrefs } from '@/lib/preferences';
import type {
  DiaryEntryDto,
  SortOrder,
  StatsOverviewDto,
  TimelineActivityType,
  TimelineItemDto,
} from '@/lib/types';

type ActiveTab = 'timeline' | 'diary';
type TimelineViewMode = 'compact' | 'timeline' | 'grid' | 'calendar';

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
  { value: 'COOP_CHOICE', label: 'Escolha no Claquet Match' },
  { value: 'OTHER', label: 'Outra atividade' },
];

const ACTIVITY_TYPE_LABELS: Record<string, string> = Object.fromEntries(
  ACTIVITY_TYPE_OPTIONS.filter((opt) => opt.value !== '').map((opt) => [opt.value, opt.label]),
);

const PLATFORM_OPTIONS = [
  { value: '', label: 'Todas' },
  { value: 'Claquet Web', label: 'Claquet Web' },
  { value: 'Android Mobile', label: 'Android Mobile' },
  { value: 'iOS Mobile', label: 'iOS Mobile' },
  { value: 'Claquet TV+ (Android TV)', label: 'Android TV' },
  { value: 'Claquet TV+ (Tizen)', label: 'Samsung Tizen' },
  { value: 'Claquet TV+ (webOS)', label: 'LG webOS' },
  { value: 'Claquet TV+ (Web)', label: 'Claquet TV+ (Web)' },
] as const;

function getItemPlatform(item: TimelineItemDto): string | null {
  const platform = item.metadata?.platform;
  return typeof platform === 'string' && platform.trim().length > 0 ? platform.trim() : null;
}

const WATCH_ACTIVITY_TYPES = new Set([
  'MOVIE_WATCHED',
  'MOVIE_SESSION',
  'EPISODE_WATCHED',
  'SEASON_WATCHED',
]);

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

function formatRelativeActivityDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;

  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const targetUtc = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  const diffDays = Math.round((todayUtc - targetUtc) / 86_400_000);

  if (diffDays === 0) return 'Hoje';
  if (diffDays === 1) return 'Ontem';

  const sameYear = date.getUTCFullYear() === now.getUTCFullYear();
  return new Intl.DateTimeFormat('pt-BR', {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
    timeZone: 'UTC',
  }).format(date);
}

export default function HistoricoPage() {
  const { isAuthenticated, isLoading: authLoading, settings } = useAuth();

  const [activeTab, setActiveTab] = useState<ActiveTab>('timeline');
  const [timelineView, setTimelineView] = useState<TimelineViewMode>('timeline');
  const [calendarMonth, setCalendarMonth] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });
  const [copiedMonthShare, setCopiedMonthShare] = useState(false);
  const [timelineOrder, setTimelineOrder] = useState<SortOrder>('desc');
  const [timelineSearch, setTimelineSearch] = useState('');
  const [debouncedTimelineSearch, setDebouncedTimelineSearch] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedTimelineSearch(timelineSearch);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [timelineSearch]);

  const [addLogModalOpen, setAddLogModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Timeline state
  const [timelineItems, setTimelineItems] = useState<TimelineItemDto[]>([]);
  const [timelineTotal, setTimelineTotal] = useState(0);
  const [timelinePage, setTimelinePage] = useState(1);
  const [timelineType, setTimelineType] = useState('');
  const [timelinePlatform, setTimelinePlatform] = useState('');
  const [timelineDateFrom, setTimelineDateFrom] = useState('');
  const [timelineDateTo, setTimelineDateTo] = useState('');
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const timelineSearchInputRef = useRef<HTMLInputElement | null>(null);
  const [loadingTimeline, setLoadingTimeline] = useState(false);
  const [busyActivityId, setBusyActivityId] = useState<string | null>(null);
  const [lastDeletedActivity, setLastDeletedActivity] = useState<{
    id: string;
    label: string;
  } | null>(null);
  const [statsOverview, setStatsOverview] = useState<StatsOverviewDto | null>(null);

  const uiPrefs = useMemo(
    () => (settings ? extractUiPrefsFromSettings(settings) : loadLocalUiPrefs()),
    [settings],
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('import') === '1') {
      setImportModalOpen(true);
    }
  }, []);

  const loadStats = useCallback(() => {
    if (!isAuthenticated || typeof getStatsOverview !== 'function') return;
    getStatsOverview()
      .then((res) => {
        setStatsOverview(res);
      })
      .catch(() => {});
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) return;
    loadStats();
  }, [isAuthenticated, loadStats]);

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
  const [newContentTitle, setNewContentTitle] = useState('');
  const [diaryTitleQuery, setDiaryTitleQuery] = useState('');
  const [diaryTitleSuggestions, setDiaryTitleSuggestions] = useState<
    Array<{ id: number; title: string; type: string; releaseYear: number | null }>
  >([]);
  const [newBody, setNewBody] = useState('');
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [editDiaryTitleQuery, setEditDiaryTitleQuery] = useState('');
  const [editDiaryTitleSuggestions, setEditDiaryTitleSuggestions] = useState<
    Array<{ id: number; title: string; type: string; releaseYear: number | null }>
  >([]);

  useEffect(() => {
    const q = diaryTitleQuery.trim();
    if (!createOpen || q.length < 2 || typeof getSearchSuggestions !== 'function') {
      setDiaryTitleSuggestions([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      void getSearchSuggestions(q)
        .then((res) => {
          if (active) setDiaryTitleSuggestions(res.contents ?? []);
        })
        .catch(() => {
          if (active) setDiaryTitleSuggestions([]);
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [createOpen, diaryTitleQuery]);

  useEffect(() => {
    const q = editDiaryTitleQuery.trim();
    if (!editingEntryId || q.length < 2 || typeof getSearchSuggestions !== 'function') {
      setEditDiaryTitleSuggestions([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      void getSearchSuggestions(q)
        .then((res) => {
          if (active) setEditDiaryTitleSuggestions(res.contents ?? []);
        })
        .catch(() => {
          if (active) setEditDiaryTitleSuggestions([]);
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [editingEntryId, editDiaryTitleQuery]);

  // Edit diary state
  const [editDate, setEditDate] = useState('');
  const [editContentId, setEditContentId] = useState('');
  const [editContentTitle, setEditContentTitle] = useState('');
  const [editBody, setEditBody] = useState('');

  const limit = 20;
  const timelineSeqRef = useRef(0);
  const timelineAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      timelineAbortRef.current?.abort();
    };
  }, []);

  const loadTimeline = useCallback(async () => {
    if (!isAuthenticated) return;
    timelineAbortRef.current?.abort();
    const controller = new AbortController();
    timelineAbortRef.current = controller;
    const seq = ++timelineSeqRef.current;

    setLoadingTimeline(true);
    setError(null);
    try {
      let effectiveDateFrom = timelineDateFrom || undefined;
      let effectiveDateTo = timelineDateTo || undefined;
      let effectivePage = timelinePage;
      let effectiveLimit = limit;

      if (timelineView === 'calendar' && /^\d{4}-\d{2}$/.test(calendarMonth)) {
        const [yrStr, moStr] = calendarMonth.split('-');
        const yr = Number(yrStr);
        const mo = Number(moStr);
        if (Number.isInteger(yr) && Number.isInteger(mo) && mo >= 1 && mo <= 12) {
          const lastDay = new Date(Date.UTC(yr, mo, 0)).getUTCDate();
          const monthStart = `${calendarMonth}-01`;
          const monthEnd = `${calendarMonth}-${String(lastDay).padStart(2, '0')}`;
          if (!effectiveDateFrom || effectiveDateFrom < monthStart) {
            effectiveDateFrom = monthStart;
          }
          if (!effectiveDateTo || effectiveDateTo > monthEnd) {
            effectiveDateTo = monthEnd;
          }
          effectivePage = 1;
          effectiveLimit = 200;
        }
      }

      const res = await getTimeline(
        {
          q: debouncedTimelineSearch.trim() || undefined,
          order: timelineOrder,
          type: timelineType || undefined,
          platform: timelinePlatform || undefined,
          dateFrom: effectiveDateFrom,
          dateTo: effectiveDateTo,
          includeDeleted: includeDeleted || undefined,
          page: effectivePage,
          limit: effectiveLimit,
        },
        { signal: controller.signal },
      );
      if (seq !== timelineSeqRef.current) return;
      setTimelineItems(res.items);
      setTimelineTotal(res.total);
    } catch (err) {
      if (controller.signal.aborted || seq !== timelineSeqRef.current) return;
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível carregar a linha do tempo.',
      );
    } finally {
      if (seq === timelineSeqRef.current) {
        setLoadingTimeline(false);
      }
    }
  }, [
    isAuthenticated,
    includeDeleted,
    timelineView,
    calendarMonth,
    timelineDateFrom,
    timelineDateTo,
    timelineOrder,
    timelinePage,
    timelinePlatform,
    debouncedTimelineSearch,
    timelineType,
  ]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const modalOpen = addLogModalOpen || importModalOpen || createOpen || editingEntryId !== null;
      if (modalOpen) return;

      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName;
      const isEditable =
        tagName === 'INPUT' ||
        tagName === 'TEXTAREA' ||
        tagName === 'SELECT' ||
        Boolean(target?.isContentEditable);

      if (event.key === '/' && !isEditable) {
        if (activeTab === 'timeline' && timelineSearchInputRef.current) {
          event.preventDefault();
          timelineSearchInputRef.current.focus();
        }
        return;
      }

      if (event.key === 'Escape') {
        if (isEditable && target !== timelineSearchInputRef.current) return;
        if (target === timelineSearchInputRef.current) {
          setTimelineSearch('');
          setTimelinePage(1);
          timelineSearchInputRef.current?.blur();
          return;
        }
        setTimelineType('');
        setTimelinePlatform('');
        setTimelineDateFrom('');
        setTimelineDateTo('');
        setTimelineSearch('');
        setIncludeDeleted(false);
        setTimelinePage(1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeTab, addLogModalOpen, createOpen, editingEntryId, importModalOpen]);

  const diarySeqRef = useRef(0);

  const loadDiary = useCallback(async () => {
    if (!isAuthenticated) return;
    const seq = ++diarySeqRef.current;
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
      if (seq !== diarySeqRef.current) return;
      setDiaryItems(res.items);
      setDiaryTotal(res.total);
    } catch (err) {
      if (seq !== diarySeqRef.current) return;
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível carregar o diário.',
      );
    } finally {
      if (seq === diarySeqRef.current) {
        setLoadingDiary(false);
      }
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

  const reloadAll = useCallback(() => {
    void loadTimeline();
    void loadDiary();
    loadStats();
  }, [loadDiary, loadStats, loadTimeline]);

  const displayedTimelineItems = useMemo(() => {
    const q = timelineSearch.trim().toLowerCase();
    const filtered = q
      ? timelineItems.filter((item) => {
          const title = item.content?.title?.toLowerCase() ?? '';
          const orig = item.content?.originalTitle?.toLowerCase() ?? '';
          const note = item.note?.toLowerCase() ?? '';
          return title.includes(q) || orig.includes(q) || note.includes(q);
        })
      : timelineItems;

    if (timelineOrder === 'asc') {
      return [...filtered].sort(
        (a, b) => new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime(),
      );
    }
    return filtered;
  }, [timelineItems, timelineOrder, timelineSearch]);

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

  function openDiaryFromActivity(item: TimelineItemDto) {
    setActiveTab('diary');
    setCreateOpen(true);
    setNewEntryDate(item.occurredAt.slice(0, 10));
    if (item.content) {
      setNewContentId(String(item.content.id));
      setNewContentTitle(item.content.title);
      setDiaryTitleQuery('');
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
      setNewContentTitle('');
      setDiaryTitleQuery('');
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
    setEditContentTitle(entry.content?.title ?? '');
    setEditDiaryTitleQuery('');
    setEditDiaryTitleSuggestions([]);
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

  const [pendingDeleteDiaryId, setPendingDeleteDiaryId] = useState<string | null>(null);

  function handleDeleteDiary(id: string) {
    setPendingDeleteDiaryId(id);
  }

  async function executeDeleteDiary() {
    if (!pendingDeleteDiaryId) return;
    const id = pendingDeleteDiaryId;
    setPendingDeleteDiaryId(null);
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
        <h1 className="text-xl font-bold text-[var(--text)]">Histórico &amp; Diário</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Entre na sua conta para visualizar sua linha do tempo de atividades e manter seu diário pessoal.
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
            className="touch-manipulation rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-4 py-2 text-sm font-medium text-[var(--text)]"
          >
            Criar conta
          </Link>
        </div>
      </Card>
    );
  }

  const timelineTotalPages = Math.max(1, Math.ceil(timelineTotal / limit));
  const diaryTotalPages = Math.max(1, Math.ceil(diaryTotal / limit));

  const currentMonthUpper = new Intl.DateTimeFormat('pt-BR', { month: 'long' })
    .format(new Date())
    .toUpperCase();
  const totalHours = Math.floor((statsOverview?.yearTotals.totalWatchMinutes ?? 0) / 60);
  const totalRemMinutes = (statsOverview?.yearTotals.totalWatchMinutes ?? 0) % 60;
  const monthStoriesCount = statsOverview
    ? statsOverview.yearTotals.watchedMovies + statsOverview.yearTotals.watchedSeries
    : timelineTotal;

  function handleExportDiaryCsv() {
    if (typeof document === 'undefined') return;
    const headers = ['data', 'título', 'tipo', 'nota', 'comentário'];
    const rows = diaryItems.map((entry) => {
      const dateValue = entry.entryDate ? entry.entryDate.slice(0, 10) : '';
      const titleValue = entry.content?.title ?? 'Sem título';
      const typeValue =
        entry.content?.type === 'MOVIE'
          ? 'Filme'
          : entry.content?.type === 'SERIES'
            ? 'Série'
            : '';
      const ratingValue =
        entry.content?.userState?.effectiveRating ?? entry.content?.userState?.rating ?? '';
      const commentValue = entry.body ?? '';
      return [dateValue, titleValue, typeValue, ratingValue, commentValue]
        .map(escapeCsvField)
        .join(',');
    });
    const csvContent = `\uFEFF${[headers.map(escapeCsvField).join(','), ...rows].join('\r\n')}`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'claquet-diario.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="space-y-7">
      <PageHeader
        eyebrow="O SEU DIÁRIO DE CINEMA"
        title="Histórico & Diário"
        subtitle="Revisite as sessões e anotações que construíram o seu repertório."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/estatisticas"
              className="inline-flex h-[40px] items-center rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3.5 text-[12px] font-medium text-[var(--text)] transition-colors hover:border-[var(--primary)]"
            >
              Ver Estatísticas
            </Link>
            <Button
              variant="secondary"
              onClick={handleExportDiaryCsv}
              className="h-[40px] px-3.5 text-[12px]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Exportar Diário (CSV)
            </Button>
            <Button
              variant="secondary"
              onClick={() => setImportModalOpen(true)}
              className="h-[40px] px-3.5 text-[12px]"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              Importar histórico
            </Button>
            <Button
              variant="primary"
              onClick={() => setAddLogModalOpen(true)}
              className="h-[40px] px-3.5 text-[12px]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Registrar exibição
            </Button>
          </div>
        }
      />

      {/* Heatmap compacto dos últimos 30 dias */}
      {timelineItems.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-2.5">
          <span className="text-xs font-semibold text-[var(--text-muted)]">
            Atividade exibida (últimos 30 dias)
          </span>
          <div className="flex items-center gap-1" aria-label="Mapa de atividade dos últimos 30 dias">
            {Array.from({ length: 30 }).map((_, idx) => {
              const toLocalDateKey = (date: Date) =>
                `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
              const d = new Date();
              d.setDate(d.getDate() - (29 - idx));
              const dayKey = toLocalDateKey(d);
              const count = timelineItems.filter((it) => {
                const parsed = new Date(it.occurredAt);
                const itemKey = Number.isNaN(parsed.getTime())
                  ? it.occurredAt.slice(0, 10)
                  : toLocalDateKey(parsed);
                return itemKey === dayKey;
              }).length;
              const tone =
                count >= 3
                  ? 'bg-emerald-400'
                  : count === 2
                    ? 'bg-emerald-500/80'
                    : count === 1
                      ? 'bg-emerald-500/45'
                      : 'bg-[var(--bg-muted)]';
              return (
                <span
                  key={dayKey}
                  title={`${dayKey}: ${count} registro(s)`}
                  className={`h-3 w-3 rounded-[3px] ${tone}`}
                />
              );
            })}
          </div>
        </div>
      )}

      {/* Controle segmentado superior: Lista de interesse | Histórico */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          aria-label="Navegação entre Lista de interesse e Histórico"
          className="inline-flex rounded-[10px] border border-[var(--border)] bg-[var(--bg-elevated)] p-1"
        >
          <Link
            href="/watchlist"
            className="inline-flex touch-manipulation items-center gap-1.5 rounded-[8px] px-3.5 py-1.5 text-[12px] font-semibold text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
          >
            <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Lista de interesse</span>
          </Link>
          <span
            aria-current="page"
            className="inline-flex items-center gap-1.5 rounded-[8px] bg-[var(--primary)] px-3.5 py-1.5 text-[12px] font-semibold text-[var(--primary-foreground)]"
          >
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Histórico</span>
          </span>
        </div>

        <span className="text-[12px] font-semibold text-[var(--text-muted)]">
          {activeTab === 'diary' ? diaryTotal : timelineTotal}{' '}
          {(activeTab === 'diary' ? diaryTotal : timelineTotal) === 1 ? 'registro' : 'registros'}
        </span>
      </div>

      {/* Abas estilo Figma underline */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)]">
        <div
          className="flex gap-8"
          role="tablist"
          aria-label="Alternar entre Linha do Tempo e Diário"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'timeline'}
            onClick={() => setActiveTab('timeline')}
            className={`relative inline-flex items-center gap-2 pb-3.5 text-[12px] transition-colors ${
              activeTab === 'timeline'
                ? 'font-bold text-[var(--text)]'
                : 'font-normal text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Linha do Tempo</span>
            {activeTab === 'timeline' ? (
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-[2px] bg-[var(--primary)]"
              />
            ) : null}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'diary'}
            onClick={() => setActiveTab('diary')}
            className={`relative inline-flex items-center gap-2 pb-3.5 text-[12px] transition-colors ${
              activeTab === 'diary'
                ? 'font-bold text-[var(--text)]'
                : 'font-normal text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Diário</span>
            {activeTab === 'diary' ? (
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-[2px] bg-[var(--primary)]"
              />
            ) : null}
          </button>
        </div>

        {activeTab === 'timeline' ? (
          <div className="flex flex-wrap items-center gap-2 pb-2.5">
            {(
              [
                { value: '', label: 'Todas as atividades' },
                { value: 'MOVIE_WATCHED', label: 'Assistidos' },
                { value: 'RATING_CHANGED', label: 'Avaliações' },
                { value: 'COLLECTION_CHANGED', label: 'Listas' },
              ] as const
            ).map((chip) => (
              <button
                key={chip.value || 'ALL'}
                type="button"
                onClick={() => {
                  setTimelineType(chip.value);
                  setTimelinePage(1);
                }}
                className={`rounded-[5px] px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  timelineType === chip.value
                    ? 'bg-[var(--primary-tint)] font-bold text-[var(--text)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {/* Card editorial "<MÊS> EM CENA" */}
      <div className="flex flex-col justify-between gap-6 rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] p-6 lg:flex-row lg:items-center">
        <div className="space-y-1.5">
          <p className="eyebrow">ANO EM CENA · {currentMonthUpper}</p>
          <h2 className="font-display text-[28px] font-medium leading-tight text-[var(--text)]">
            Suas perspectivas acumuladas no ano.
          </h2>
        </div>

        <div className="grid grid-cols-3 gap-6 sm:gap-8">
          <div>
            <p className="text-[26px] font-normal leading-none text-[var(--text)]">
              {monthStoriesCount}
            </p>
            <p className="mt-1.5 text-[10px] text-[var(--text-muted)]">histórias</p>
          </div>
          <div>
            <p className="text-[26px] font-normal leading-none text-[var(--text)]">
              {totalHours}h {String(totalRemMinutes).padStart(2, '0')}
            </p>
            <p className="mt-1.5 text-[10px] text-[var(--text-muted)]">de cinema</p>
          </div>
          <div>
            <p className="text-[26px] font-normal leading-none text-[var(--text)]">
              {statsOverview?.topGenres.length ?? 0}
            </p>
            <p className="mt-1.5 text-[10px] text-[var(--text-muted)]">gêneros</p>
          </div>
        </div>

        <div className="flex shrink-0 items-center">
          <Button
            variant="secondary"
            onClick={() => {
              const watchedInMonth = timelineItems.filter((it) => {
                if (!WATCH_ACTIVITY_TYPES.has(it.type) || !it.content) return false;
                return it.occurredAt.slice(0, 7) === calendarMonth;
              });
              const uniqueTitles = Array.from(
                new Set(watchedInMonth.map((it) => it.content?.title).filter(Boolean)),
              );
              const topList = uniqueTitles.slice(0, 5).join(', ');
              const summaryText = [
                `🎬 Meu mês no Claquet (${calendarMonth})`,
                `• ${uniqueTitles.length || monthStoriesCount} títulos registrados`,
                `• ${totalHours}h ${String(totalRemMinutes).padStart(2, '0')}m de cinema`,
                topList ? `• Destaques: ${topList}` : '',
              ]
                .filter(Boolean)
                .join('\n');
              if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                void navigator.clipboard
                  .writeText(summaryText)
                  .then(() => {
                    setCopiedMonthShare(true);
                    setFeedback('Resumo do mês copiado para a área de transferência!');
                    window.setTimeout(() => setCopiedMonthShare(false), 2500);
                  })
                  .catch(() => {
                    setError('Não foi possível copiar o resumo para a área de transferência.');
                  });
              }
            }}
            className="h-9 px-3 text-xs"
          >
            <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{copiedMonthShare ? 'Resumo copiado!' : 'Compartilhar Meu Mês'}</span>
          </Button>
        </div>
      </div>

      {error ? <AlertBanner variant="error" message={error} /> : null}
      {feedback ? <AlertBanner variant="success" message={feedback} /> : null}

      {/* Undo Soft-Delete Toast Banner */}
      {lastDeletedActivity ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[7px] border border-[var(--primary)]/45 bg-[var(--primary-tint)] px-4 py-3 text-[13px] text-[var(--text)]"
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
        <div className="space-y-5">
          {/* Barra rápida: busca por título + direção + modo de visualização */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 sm:max-w-sm">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                ref={timelineSearchInputRef}
                type="search"
                value={timelineSearch}
                onChange={(e) => {
                  setTimelineSearch(e.target.value);
                  setTimelinePage(1);
                }}
                placeholder="Filtrar histórico por título ou nota..."
                aria-label="Filtrar histórico por título"
                className="h-9 w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] pl-9 pr-8 text-xs text-[var(--text)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none"
              />
              {timelineSearch ? (
                <button
                  type="button"
                  onClick={() => {
                    setTimelineSearch('');
                    setTimelinePage(1);
                  }}
                  aria-label="Limpar busca do histórico"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text)]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-label={`Ordenação cronológica: ${timelineOrder === 'desc' ? 'Mais recentes primeiro' : 'Mais antigos primeiro'}`}
                onClick={() => setTimelineOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
                className="inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 text-xs font-medium text-[var(--text)] hover:border-[var(--primary)]/50"
              >
                {timelineOrder === 'desc' ? (
                  <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{timelineOrder === 'desc' ? 'Mais recentes' : 'Mais antigos'}</span>
              </button>

              <div
                aria-label="Alternar modo de visualização do histórico"
                className="inline-flex rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] p-0.5"
              >
                {(
                  [
                    { id: 'compact', label: 'Compacto', icon: ListIcon },
                    { id: 'timeline', label: 'Linha do tempo', icon: History },
                    { id: 'grid', label: 'Grade', icon: LayoutGrid },
                    { id: 'calendar', label: 'Calendário', icon: Calendar },
                  ] as const
                ).map((mode) => {
                  const Icon = mode.icon;
                  const active = timelineView === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setTimelineView(mode.id)}
                      className={`inline-flex items-center gap-1 rounded-[6px] px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                        active
                          ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                          : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{mode.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <Card className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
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
                className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-2 text-xs text-[var(--text)]"
              >
                {ACTIVITY_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value || 'ALL'} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="timeline-platform-filter" className="block text-xs font-medium text-[var(--text)]">
                Plataforma
              </label>
              <select
                id="timeline-platform-filter"
                aria-label="Plataforma"
                value={timelinePlatform}
                onChange={(event) => {
                  setTimelinePlatform(event.target.value);
                  setTimelinePage(1);
                }}
                className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-2 text-xs text-[var(--text)]"
              >
                {PLATFORM_OPTIONS.map((opt) => (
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
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const today = new Date().toISOString().slice(0, 10);
                    const sevenDaysAgo = new Date(Date.now() - 6 * 86_400_000)
                      .toISOString()
                      .slice(0, 10);
                    if (timelineDateFrom === sevenDaysAgo && timelineDateTo === today) {
                      setTimelineDateFrom('');
                      setTimelineDateTo('');
                    } else {
                      setTimelineDateFrom(sevenDaysAgo);
                      setTimelineDateTo(today);
                    }
                    setTimelinePage(1);
                  }}
                  className={`rounded-[5px] border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    timelineDateFrom &&
                    timelineDateTo &&
                    timelineDateTo === new Date().toISOString().slice(0, 10) &&
                    timelineDateFrom ===
                      new Date(Date.now() - 6 * 86_400_000).toISOString().slice(0, 10)
                      ? 'border-[var(--primary)] bg-[var(--primary-tint)] font-semibold text-[var(--text)]'
                      : 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  Últimos 7 dias
                </button>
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
              </div>
              <Button
                variant="ghost"
                onClick={() => {
                  setTimelineType('');
                  setTimelinePlatform('');
                  setTimelineDateFrom('');
                  setTimelineDateTo('');
                  setTimelineSearch('');
                  setIncludeDeleted(false);
                  setTimelinePage(1);
                }}
              >
                Limpar filtros
              </Button>
            </div>
          </Card>

          {loadingTimeline ? (
            <Card className="py-12 text-center text-[13px] text-[var(--text-muted)]">
              Carregando atividades da linha do tempo...
            </Card>
          ) : displayedTimelineItems.length === 0 ? (
            <Card className="space-y-3 py-12 text-center text-[13px] text-[var(--text-muted)]">
              <p>Nenhuma atividade encontrada para os filtros selecionados.</p>
              <div className="flex justify-center">
                <Button variant="primary" onClick={() => setAddLogModalOpen(true)}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Registrar exibição manual
                </Button>
              </div>
            </Card>
          ) : timelineView === 'calendar' ? (
            (() => {
              const [yearStr, monthStr] = calendarMonth.split('-');
              const yearNum = Number(yearStr) || new Date().getFullYear();
              const monthNum = (Number(monthStr) || new Date().getMonth() + 1) - 1;
              const firstDayOfMonth = new Date(Date.UTC(yearNum, monthNum, 1));
              const startWeekday = firstDayOfMonth.getUTCDay();
              const daysInMonth = new Date(Date.UTC(yearNum, monthNum + 1, 0)).getUTCDate();
              const monthLabel = new Intl.DateTimeFormat('pt-BR', {
                month: 'long',
                year: 'numeric',
                timeZone: 'UTC',
              }).format(firstDayOfMonth);

              const itemsByDay = new Map<number, TimelineItemDto[]>();
              for (const item of displayedTimelineItems) {
                if (!item.content) continue;
                const d = new Date(item.occurredAt);
                if (Number.isNaN(d.getTime())) continue;
                if (d.getUTCFullYear() === yearNum && d.getUTCMonth() === monthNum) {
                  const day = d.getUTCDate();
                  const existing = itemsByDay.get(day) ?? [];
                  if (!existing.some((x) => x.content?.id === item.content?.id)) {
                    existing.push(item);
                  }
                  itemsByDay.set(day, existing);
                }
              }

              const shiftMonth = (delta: number) => {
                const next = new Date(Date.UTC(yearNum, monthNum + delta, 1));
                setCalendarMonth(
                  `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}`,
                );
              };

              const cells: Array<{ day: number | null; key: string }> = [];
              for (let i = 0; i < startWeekday; i += 1) {
                cells.push({ day: null, key: `pad-start-${i}` });
              }
              for (let d = 1; d <= daysInMonth; d += 1) {
                cells.push({ day: d, key: `day-${d}` });
              }

              return (
                <Card className="space-y-4 p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-label="Mês anterior"
                        onClick={() => shiftMonth(-1)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]"
                      >
                        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <h3 className="min-w-[160px] text-center text-sm font-bold capitalize text-[var(--text)]">
                        {monthLabel}
                      </h3>
                      <button
                        type="button"
                        aria-label="Próximo mês"
                        onClick={() => shiftMonth(1)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]"
                      >
                        <ChevronRight className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                    <p className="text-xs text-[var(--text-muted)]">
                      {itemsByDay.size} {itemsByDay.size === 1 ? 'dia com atividade' : 'dias com atividade'} neste mês
                    </p>
                  </div>

                  <div className="grid grid-cols-7 gap-1.5 text-center text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((wd) => (
                      <div key={wd} className="py-1">
                        {wd}
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-7 gap-1.5">
                    {cells.map((cell) => {
                      if (cell.day === null) {
                        return (
                          <div
                            key={cell.key}
                            className="min-h-[76px] rounded-[8px] border border-transparent bg-[var(--bg)]/30"
                          />
                        );
                      }
                      const dayItems = itemsByDay.get(cell.day) ?? [];
                      return (
                        <div
                          key={cell.key}
                          className={`flex min-h-[76px] flex-col gap-1 rounded-[8px] border p-1.5 ${
                            dayItems.length > 0
                              ? 'border-[var(--primary)]/45 bg-[var(--primary-tint)]/35'
                              : 'border-[var(--border)] bg-[var(--bg)]'
                          }`}
                        >
                          <span className="text-[11px] font-bold text-[var(--text-muted)]">
                            {cell.day}
                          </span>
                          {dayItems.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {dayItems.slice(0, 3).map((it) => (
                                <Link
                                  key={it.id}
                                  href={`/conteudo/${it.content!.id}`}
                                  title={it.content!.title}
                                  className="block h-10 w-7 overflow-hidden rounded-[4px] border border-[var(--border)]"
                                >
                                  <img
                                    src={getTmdbPosterUrl(it.content!.posterPath, 'w342')}
                                    alt={it.content!.title}
                                    loading="lazy"
                                    className="h-full w-full object-cover"
                                  />
                                </Link>
                              ))}
                              {dayItems.length > 3 ? (
                                <span className="inline-flex h-10 items-center px-1 text-[10px] font-bold text-[var(--primary)]">
                                  +{dayItems.length - 3}
                                </span>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </Card>
              );
            })()
          ) : timelineView === 'compact' ? (
            <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--bg-elevated)]">
              {displayedTimelineItems.map((item) => {
                const typeLabel = ACTIVITY_TYPE_LABELS[item.type] ?? item.type;
                const isDeleted = Boolean(item.deletedAt);
                const isWatchEvent = WATCH_ACTIVITY_TYPES.has(item.type);
                const genreOrType =
                  item.content?.genres?.[0]?.name ||
                  (item.content?.type === 'SERIES' ? 'Série' : 'Filme');
                const epLabel = item.episode
                  ? formatEpisodeCode(
                      item.episode.seasonNumber,
                      item.episode.episodeNumber,
                      uiPrefs.episodeNumberFormat,
                    )
                  : null;

                return (
                  <div
                    key={item.id}
                    className={`flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[var(--bg-hover)] ${
                      isDeleted ? 'opacity-60' : ''
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3.5">
                      {item.content ? (
                        <Link href={`/conteudo/${item.content.id}`} className="relative shrink-0">
                          <img
                            src={getTmdbPosterUrl(item.content.posterPath, 'w342')}
                            alt={`Pôster de ${item.content.title}`}
                            loading="lazy"
                            decoding="async"
                            className="h-14 w-10 rounded-[5px] border border-[var(--border)] object-cover"
                          />
                          {isWatchEvent ? (
                            <span
                              aria-label="Assistido"
                              className="absolute -bottom-1 -right-1 inline-flex h-4 w-4 items-center justify-center rounded-full bg-[var(--success-text)] text-[var(--primary-foreground)] shadow"
                            >
                              <Check className="h-2.5 w-2.5" aria-hidden="true" />
                            </span>
                          ) : null}
                        </Link>
                      ) : null}

                      <div className="min-w-0 space-y-0.5">
                        {item.content ? (
                          <Link
                            href={`/conteudo/${item.content.id}`}
                            className="block truncate text-[14px] font-semibold text-[var(--text)] hover:text-[var(--primary)]"
                          >
                            {item.content.title}
                            {item.content.releaseYear ? ` (${item.content.releaseYear})` : ''}
                          </Link>
                        ) : (
                          <p className="truncate text-[14px] font-semibold text-[var(--text)]">
                            {typeLabel}
                          </p>
                        )}
                        <p className="truncate text-[11px] text-[var(--text-muted)]">
                          {item.content ? genreOrType : typeLabel}
                          {epLabel ? ` · ${epLabel}` : ''}
                          {item.episode?.name ? ` — ${item.episode.name}` : ''}
                        </p>
                        {getItemPlatform(item) ? (
                          <Badge className="mt-0.5 text-[10px]">{getItemPlatform(item)}</Badge>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-3">
                      {item.rating !== null ? (
                        <div className="hidden sm:block">
                          <PopcornRating value={item.rating} readOnly size="sm" showLegend={false} />
                        </div>
                      ) : null}
                      {item.rating !== null ? (
                        <Badge variant="primary" className="sm:hidden">
                          {item.rating}/6
                        </Badge>
                      ) : null}
                      <span className="text-[11px] font-medium text-[var(--text-muted)]">
                        {formatRelativeActivityDate(item.occurredAt)}
                      </span>
                      {isDeleted ? (
                        <Button
                          variant="secondary"
                          disabled={busyActivityId === item.id}
                          onClick={() => void handleRestoreActivity(item.id)}
                          className="px-2.5 py-1 text-[11px]"
                        >
                          <RotateCcw className="h-3 w-3" aria-hidden="true" />
                          Restaurar
                        </Button>
                      ) : (
                        <button
                          type="button"
                          aria-label={`Remover atividade ${typeLabel}`}
                          disabled={busyActivityId === item.id}
                          onClick={() => void handleDeleteActivity(item)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)] hover:text-[var(--danger-text)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : timelineView === 'grid' ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {displayedTimelineItems.map((item) => {
                const typeLabel = ACTIVITY_TYPE_LABELS[item.type] ?? item.type;
                const isDeleted = Boolean(item.deletedAt);
                const epLabel = item.episode
                  ? formatEpisodeCode(
                      item.episode.seasonNumber,
                      item.episode.episodeNumber,
                      uiPrefs.episodeNumberFormat,
                    )
                  : null;
                return (
                  <Card
                    key={item.id}
                    className={`flex flex-col justify-between gap-3 p-4 ${
                      isDeleted ? 'opacity-60' : ''
                    }`}
                  >
                    <div className="flex gap-3">
                      {item.content ? (
                        <Link href={`/conteudo/${item.content.id}`} className="shrink-0">
                          <img
                            src={getTmdbPosterUrl(item.content.posterPath, 'w342')}
                            alt={`Pôster de ${item.content.title}`}
                            loading="lazy"
                            decoding="async"
                            className="h-24 w-16 rounded-[6px] border border-[var(--border)] object-cover"
                          />
                        </Link>
                      ) : null}
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge>{typeLabel}</Badge>
                            {getItemPlatform(item) ? (
                              <Badge className="text-[10px]">{getItemPlatform(item)}</Badge>
                            ) : null}
                          </div>
                          <span className="text-[10px] text-[var(--text-muted)]">
                            {formatRelativeActivityDate(item.occurredAt)}
                          </span>
                        </div>
                        {item.content ? (
                          <Link
                            href={`/conteudo/${item.content.id}`}
                            className="block truncate text-[15px] font-semibold text-[var(--text)] hover:text-[var(--primary)]"
                          >
                            {item.content.title}
                            {item.content.releaseYear ? ` (${item.content.releaseYear})` : ''}
                          </Link>
                        ) : null}
                        {epLabel ? (
                          <p className="text-[11px] font-medium text-[var(--primary)]">
                            {epLabel}
                            {item.episode?.name ? ` — ${item.episode.name}` : ''}
                          </p>
                        ) : null}
                        {item.rating !== null ? <RatingSegments value={item.rating} /> : null}
                        {item.note ? (
                          <p className="line-clamp-2 text-[11px] text-[var(--text-muted)]">
                            {item.note}
                          </p>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2.5 text-[11px]">
                      <span className="text-[var(--text-muted)]">
                        {formatActivityDate(item.occurredAt, item.hasTime)}
                      </span>
                      {isDeleted ? (
                        <Button
                          variant="secondary"
                          disabled={busyActivityId === item.id}
                          onClick={() => void handleRestoreActivity(item.id)}
                          className="px-2.5 py-1 text-[11px]"
                        >
                          <RotateCcw className="h-3 w-3" aria-hidden="true" />
                          Restaurar
                        </Button>
                      ) : (
                        <button
                          type="button"
                          aria-label={`Remover atividade ${typeLabel}`}
                          disabled={busyActivityId === item.id}
                          onClick={() => void handleDeleteActivity(item)}
                          className="inline-flex items-center gap-1 rounded-[5px] border border-[var(--border)] bg-[var(--bg-muted)] px-2 py-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--danger-text)]"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                          Remover
                        </button>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          ) : (
            <ul className="space-y-0">
              {displayedTimelineItems.map((item, idx) => {
                const typeLabel = ACTIVITY_TYPE_LABELS[item.type] ?? item.type;
                const isDeleted = Boolean(item.deletedAt);
                const epLabel = item.episode
                  ? formatEpisodeCode(
                      item.episode.seasonNumber,
                      item.episode.episodeNumber,
                      uiPrefs.episodeNumberFormat,
                    )
                  : null;

                return (
                  <li key={item.id} className={`flex items-stretch gap-4 sm:gap-6 ${isDeleted ? 'opacity-60' : ''}`}>
                    {/* Coluna de horário / data */}
                    <div className="hidden w-24 shrink-0 pt-6 text-right text-[11px] text-[var(--text-muted)] sm:block">
                      {formatActivityDate(item.occurredAt, item.hasTime)}
                    </div>

                    {/* Trilho vertical */}
                    <div className="relative flex w-4 shrink-0 justify-center">
                      <span aria-hidden="true" className="h-full w-px bg-[var(--border)]" />
                      <span
                        aria-hidden="true"
                        className={`absolute top-6 h-[9px] w-[9px] rounded-full ${
                          idx === 0 && !isDeleted ? 'bg-[var(--primary)]' : 'bg-[var(--border)]'
                        }`}
                      />
                    </div>

                    {/* Conteúdo da atividade */}
                    <div className="flex flex-1 flex-col gap-4 border-b border-[var(--border)] py-5 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex min-w-0 items-center gap-4">
                        {item.content ? (
                          <Link href={`/conteudo/${item.content.id}`} className="shrink-0">
                            <img
                              src={getTmdbPosterUrl(item.content.posterPath, 'w342')}
                              alt={`Pôster de ${item.content.title}`}
                              loading="lazy"
                              decoding="async"
                              className="h-[84px] w-[57px] rounded-[4px] border border-[var(--border)] object-cover"
                            />
                          </Link>
                        ) : null}

                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2 sm:hidden">
                            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                              <Calendar className="h-3 w-3" aria-hidden="true" />
                              {formatActivityDate(item.occurredAt, item.hasTime)}
                            </span>
                          </div>

                          {item.content ? (
                            <Link
                              href={`/conteudo/${item.content.id}`}
                              className="block truncate text-[16px] font-semibold text-[var(--text)] hover:text-[var(--primary)]"
                            >
                              {item.content.title}
                              {item.content.releaseYear ? ` (${item.content.releaseYear})` : ''}
                            </Link>
                          ) : (
                            <p className="text-[15px] font-semibold text-[var(--text)]">{typeLabel}</p>
                          )}

                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-[11px] text-[var(--text-muted)]">
                              {typeLabel}
                              {epLabel
                                ? ` · Episódio ${epLabel}${
                                    item.episode?.name ? ` — ${item.episode.name}` : ''
                                  }`
                                : ''}
                            </p>
                            {getItemPlatform(item) ? (
                              <Badge className="text-[10px]">{getItemPlatform(item)}</Badge>
                            ) : null}
                          </div>

                          {item.note ? (
                            <p className="text-[12px] text-[var(--text-muted)]">{item.note}</p>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-4">
                        {item.rating !== null ? <RatingSegments value={item.rating} /> : null}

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
                          <>
                            {item.content ? (
                              <button
                                type="button"
                                onClick={() => openDiaryFromActivity(item)}
                                title="Anotar no Diário"
                                className="inline-flex items-center gap-1 rounded-[5px] border border-[var(--border)] bg-[var(--bg-muted)] px-2.5 py-1.5 text-[11px] text-[var(--text-muted)] transition-colors hover:border-[var(--primary)]/50 hover:text-[var(--text)]"
                              >
                                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                                <span className="hidden sm:inline">Diário</span>
                              </button>
                            ) : null}
                            <button
                              type="button"
                              aria-label={`Remover atividade ${typeLabel}`}
                              disabled={busyActivityId === item.id}
                              onClick={() => void handleDeleteActivity(item)}
                              className="inline-flex items-center gap-1 rounded-[5px] border border-[var(--border)] bg-[var(--bg-muted)] px-2.5 py-1.5 text-[11px] text-[var(--text-muted)] transition-colors hover:border-[var(--primary)]/50 hover:text-[var(--danger-text)]"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              Remover
                            </button>
                          </>
                        )}
                      </div>
                    </div>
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
                    className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg)] py-2.5 pr-4 pl-10 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)]/70 focus:border-[var(--primary)] focus:outline-none"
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
                  <div className="relative space-y-1.5">
                    <Input
                      label="Vincular título por nome (opcional)"
                      name="contentSearch"
                      type="search"
                      placeholder="Digite o nome do filme ou série..."
                      value={newContentTitle || diaryTitleQuery}
                      onChange={(event) => {
                        setNewContentId('');
                        setNewContentTitle('');
                        setDiaryTitleQuery(event.target.value);
                      }}
                    />
                    {newContentId ? (
                      <div className="flex items-center justify-between rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-2.5 py-1 text-xs">
                        <span className="truncate font-medium text-[var(--text)]">
                          Vinculado: {newContentTitle} (#{newContentId})
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setNewContentId('');
                            setNewContentTitle('');
                            setDiaryTitleQuery('');
                          }}
                          className="ml-2 text-[var(--text-muted)] hover:text-[var(--text)]"
                        >
                          Limpar
                        </button>
                      </div>
                    ) : diaryTitleSuggestions.length > 0 ? (
                      <ul className="absolute z-20 max-h-48 w-full overflow-y-auto rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] p-1 shadow-xl">
                        {diaryTitleSuggestions.map((sug) => (
                          <li key={sug.id}>
                            <button
                              type="button"
                              onClick={() => {
                                setNewContentId(String(sug.id));
                                setNewContentTitle(sug.title);
                                setDiaryTitleQuery('');
                                setDiaryTitleSuggestions([]);
                              }}
                              className="flex w-full items-center justify-between rounded-[6px] px-2.5 py-1.5 text-left text-xs text-[var(--text)] hover:bg-[var(--bg-muted)]"
                            >
                              <span className="truncate font-medium">{sug.title}</span>
                              <span className="ml-2 shrink-0 text-[var(--text-muted)]">
                                {sug.type === 'MOVIE' ? 'Filme' : 'Série'}
                                {sug.releaseYear ? ` • ${sug.releaseYear}` : ''}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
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
                    className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)]/70"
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
                        <div className="relative space-y-1.5">
                          <Input
                            label="Título vinculado (opcional)"
                            name={`edit-content-${entry.id}`}
                            value={editContentTitle || editDiaryTitleQuery}
                            onChange={(event) => {
                              setEditContentId('');
                              setEditContentTitle('');
                              setEditDiaryTitleQuery(event.target.value);
                            }}
                            placeholder="Busque pelo nome do filme ou série..."
                          />
                          {editContentId ? (
                            <div className="flex items-center justify-between rounded-[6px] border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] text-emerald-300">
                              <span className="truncate">
                                Vinculado: {editContentTitle || `Título #${editContentId}`} (#{editContentId})
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditContentId('');
                                  setEditContentTitle('');
                                  setEditDiaryTitleQuery('');
                                }}
                                className="ml-2 font-semibold underline"
                              >
                                Remover
                              </button>
                            </div>
                          ) : null}
                          {!editContentId && editDiaryTitleSuggestions.length > 0 ? (
                            <div className="absolute z-20 max-h-44 w-full overflow-y-auto rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] shadow-lg">
                              {editDiaryTitleSuggestions.map((sug) => (
                                <button
                                  key={sug.id}
                                  type="button"
                                  onClick={() => {
                                    setEditContentId(String(sug.id));
                                    setEditContentTitle(sug.title);
                                    setEditDiaryTitleQuery('');
                                    setEditDiaryTitleSuggestions([]);
                                  }}
                                  className="flex w-full items-center justify-between px-3 py-2 text-left text-xs text-[var(--text)] hover:bg-[var(--bg-muted)]"
                                >
                                  <span className="truncate font-medium">{sug.title}</span>
                                  <span className="ml-2 shrink-0 text-[10px] text-[var(--text-muted)]">
                                    {sug.type === 'SERIES' ? 'Série' : 'Filme'}
                                    {sug.releaseYear ? ` · ${sug.releaseYear}` : ''}
                                  </span>
                                </button>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      </div>
                      <textarea
                        aria-label="Editar texto da entrada do diário"
                        rows={4}
                        value={editBody}
                        onChange={(event) => setEditBody(event.target.value)}
                        className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--text)]"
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
                              loading="lazy"
                              decoding="async"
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

      <AddWatchLogModal
        open={addLogModalOpen}
        onClose={() => setAddLogModalOpen(false)}
        onCreated={() => {
          setFeedback('Exibição registrada no histórico.');
          reloadAll();
        }}
      />

      <ImportHistoryModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        defaultMode="HISTORY"
        onImported={() => {
          reloadAll();
        }}
      />

      <Modal
        open={pendingDeleteDiaryId !== null}
        onClose={() => setPendingDeleteDiaryId(null)}
        title="Excluir entrada do diário"
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--text-muted)]">
            Deseja excluir esta entrada do seu diário permanentemente?
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setPendingDeleteDiaryId(null)}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              disabled={savingDiary}
              className="bg-red-600 text-white hover:bg-red-700"
              onClick={() => void executeDeleteDiary()}
            >
              Excluir
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
