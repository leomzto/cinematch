'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  FolderHeart,
  LayoutGrid,
  List as ListIcon,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Share2,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import {
  CollectionCoverPreview,
} from '@/components/collections/CollectionCoverPreview';
import {
  SmartCriteriaFields,
  formatSmartCriteriaSummary,
} from '@/components/collections/SmartCriteriaFields';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { PageHeader } from '@/components/ui/PageHeader';
import { useAuth } from '@/context/AuthContext';
import {
  ApiError,
  acceptSmartCollectionSuggestion,
  createCollection,
  deleteCollection,
  dismissSmartCollectionSuggestion,
  duplicateCollection,
  generateSmartCollectionSuggestions,
  getCollections,
  getGenres,
  getSmartCollectionSuggestions,
  restoreCollection,
  updateCollection,
  updateSettings,
} from '@/lib/api';
import type {
  CollectionKind,
  CollectionSummaryDto,
  GenreDto,
  SmartCollectionCriteria,
  SmartCollectionSuggestionDto,
  ViewMode,
} from '@/lib/types';

type CollectionFilterTab = 'ALL' | 'MANUAL' | 'SMART' | 'TRASH';

const FILTER_TABS: Array<{ id: CollectionFilterTab; label: string }> = [
  { id: 'ALL', label: 'Todas' },
  { id: 'MANUAL', label: 'Manuais' },
  { id: 'SMART', label: 'SMART' },
  { id: 'TRASH', label: 'Lixeira' },
];

export default function ColecoesPage() {
  const { isAuthenticated, isLoading: authLoading, settings, setSettingsState } = useAuth();

  const [tab, setTab] = useState<CollectionFilterTab>('ALL');
  const [onlyPinned, setOnlyPinned] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>('GRID');
  const [viewInitialized, setViewInitialized] = useState(false);

  const [collections, setCollections] = useState<CollectionSummaryDto[]>([]);
  const [suggestions, setSuggestions] = useState<SmartCollectionSuggestionDto[]>([]);
  const [genres, setGenres] = useState<GenreDto[]>([]);

  const [loading, setLoading] = useState(false);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [generatingSuggestions, setGeneratingSuggestions] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Create Collection Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newKind, setNewKind] = useState<CollectionKind>('MANUAL');
  const [newPinned, setNewPinned] = useState(false);
  const [newCriteria, setNewCriteria] = useState<SmartCollectionCriteria>({});
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // Permanent delete confirm
  const [permanentDeleteTarget, setPermanentDeleteTarget] = useState<CollectionSummaryDto | null>(
    null,
  );

  useEffect(() => {
    if (settings && !viewInitialized) {
      setViewMode(settings.collectionViewMode ?? 'GRID');
      setViewInitialized(true);
    }
  }, [settings, viewInitialized]);

  const collectionsSeqRef = useRef(0);

  const loadCollections = useCallback(async () => {
    if (!isAuthenticated) return;
    const seq = ++collectionsSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const items = await getCollections({
        includeDeleted: tab === 'TRASH',
        kind: tab === 'MANUAL' || tab === 'SMART' ? tab : undefined,
      });
      if (seq !== collectionsSeqRef.current) return;
      setCollections(items);
    } catch (err) {
      if (seq !== collectionsSeqRef.current) return;
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível carregar suas coleções.',
      );
    } finally {
      if (seq === collectionsSeqRef.current) {
        setLoading(false);
      }
    }
  }, [isAuthenticated, tab]);

  const loadSuggestionsAndGenres = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoadingSuggestions(true);
    try {
      const [sugg, genreList] = await Promise.all([
        getSmartCollectionSuggestions().catch(() => []),
        getGenres().catch(() => []),
      ]);
      setSuggestions(sugg);
      setGenres(genreList);
    } finally {
      setLoadingSuggestions(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated) {
      void loadCollections();
    }
  }, [isAuthenticated, loadCollections]);

  useEffect(() => {
    if (isAuthenticated) {
      void loadSuggestionsAndGenres();
    }
  }, [isAuthenticated, loadSuggestionsAndGenres]);

  const visibleCollections = useMemo(() => {
    const filtered =
      tab === 'TRASH'
        ? collections.filter((c) => Boolean(c.deletedAt))
        : collections.filter((c) => !c.deletedAt && (!onlyPinned || c.pinned));

    return [...filtered].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      return a.name.localeCompare(b.name, 'pt-BR');
    });
  }, [collections, tab, onlyPinned]);

  const pendingSuggestions = useMemo(
    () => suggestions.filter((s) => s.status === 'PENDING'),
    [suggestions],
  );

  async function handleToggleViewMode(nextMode: ViewMode) {
    setViewMode(nextMode);
    try {
      const updated = await updateSettings({ collectionViewMode: nextMode });
      setSettingsState(updated);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível salvar a visualização.');
    }
  }

  async function handleCreateSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setCreateError('Informe um nome para a coleção.');
      return;
    }

    setCreating(true);
    setCreateError(null);
    setError(null);
    setFeedback(null);
    try {
      await createCollection({
        name: trimmed,
        description: newDescription.trim() || undefined,
        kind: newKind,
        pinned: newPinned,
        smartCriteria: newKind === 'SMART' ? newCriteria : undefined,
      });
      setCreateOpen(false);
      setNewName('');
      setNewDescription('');
      setNewKind('MANUAL');
      setNewPinned(false);
      setNewCriteria({});
      setFeedback(`Coleção "${trimmed}" criada com sucesso.`);
      await loadCollections();
    } catch (err) {
      setCreateError(err instanceof ApiError ? err.message : 'Não foi possível criar a coleção.');
    } finally {
      setCreating(false);
    }
  }

  async function handleTogglePin(col: CollectionSummaryDto) {
    setBusyId(col.id);
    setError(null);
    try {
      await updateCollection(col.id, { pinned: !col.pinned });
      setFeedback(
        col.pinned
          ? `Coleção "${col.name}" desafixada.`
          : `Coleção "${col.name}" fixada no topo.`,
      );
      await loadCollections();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao atualizar fixação.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleSoftDelete(col: CollectionSummaryDto) {
    setBusyId(col.id);
    setError(null);
    try {
      await deleteCollection(col.id);
      setFeedback(`Coleção "${col.name}" movida para a Lixeira.`);
      await loadCollections();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao mover coleção para a Lixeira.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleRestore(col: CollectionSummaryDto) {
    setBusyId(col.id);
    setError(null);
    try {
      await restoreCollection(col.id);
      setFeedback(`Coleção "${col.name}" restaurada com sucesso.`);
      await loadCollections();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao restaurar coleção.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmPermanentDelete() {
    if (!permanentDeleteTarget) return;
    setBusyId(permanentDeleteTarget.id);
    setError(null);
    try {
      await deleteCollection(permanentDeleteTarget.id, { permanent: true });
      setFeedback(`Coleção "${permanentDeleteTarget.name}" excluída definitivamente.`);
      setPermanentDeleteTarget(null);
      await loadCollections();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao excluir coleção.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDuplicate(col: CollectionSummaryDto) {
    if (col.kind !== 'MANUAL') return;
    setBusyId(col.id);
    setError(null);
    try {
      const duplicated = await duplicateCollection(col.id);
      setFeedback(`Coleção "${col.name}" duplicada como "${duplicated.name}".`);
      await loadCollections();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao duplicar coleção.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleGenerateSuggestions() {
    setGeneratingSuggestions(true);
    setError(null);
    try {
      const next = await generateSmartCollectionSuggestions();
      setSuggestions(next);
      setFeedback('Sugestões de coleções SMART atualizadas.');
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível gerar sugestões no momento.',
      );
    } finally {
      setGeneratingSuggestions(false);
    }
  }

  async function handleAcceptSuggestion(suggestion: SmartCollectionSuggestionDto) {
    setBusyId(suggestion.id);
    setError(null);
    try {
      await acceptSmartCollectionSuggestion(suggestion.id);
      setSuggestions((prev) => prev.filter((s) => s.id !== suggestion.id));
      setFeedback(`Coleção SMART "${suggestion.name}" adicionada às suas coleções.`);
      await loadCollections();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao aceitar sugestão.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDismissSuggestion(suggestion: SmartCollectionSuggestionDto) {
    setBusyId(suggestion.id);
    setError(null);
    try {
      await dismissSmartCollectionSuggestion(suggestion.id);
      setSuggestions((prev) => prev.filter((s) => s.id !== suggestion.id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao dispensar sugestão.');
    } finally {
      setBusyId(null);
    }
  }

  if (authLoading) {
    return (
      <Card className="py-12 text-center text-sm text-[var(--text-muted)]">
        Carregando coleções...
      </Card>
    );
  }

  if (!isAuthenticated) {
    return (
      <Card className="mx-auto max-w-xl space-y-4 text-center">
        <FolderHeart className="mx-auto h-10 w-10 text-[var(--primary)]" aria-hidden="true" />
        <h1 className="text-xl font-bold text-[var(--text)]">Coleções Manuais e SMART</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Entre na sua conta para criar coleções temáticas, configurar regras automáticas SMART e
          compartilhar listas somente leitura com amigos.
        </p>
        <div className="flex justify-center gap-3">
          <Link
            href="/login"
            className="touch-manipulation rounded-[6px] bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-[var(--primary-foreground)]"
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

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Curadoria pessoal"
        title="Coleções"
        subtitle="Organize títulos em listas manuais curadas ou coleções SMART atualizadas por regras."
        className="border-b border-[var(--border-subtle)] pb-5"
        actions={
          <>
            <div
              role="group"
              aria-label="Modo de visualização"
              className="inline-flex rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] p-1"
            >
            <button
              type="button"
              aria-label="Visualização em grade"
              aria-pressed={viewMode === 'GRID'}
              onClick={() => void handleToggleViewMode('GRID')}
              className={`inline-flex touch-manipulation items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium ${
                viewMode === 'GRID'
                  ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
              Grade
            </button>
            <button
              type="button"
              aria-label="Visualização em lista"
              aria-pressed={viewMode === 'LIST'}
              onClick={() => void handleToggleViewMode('LIST')}
              className={`inline-flex touch-manipulation items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium ${
                viewMode === 'LIST'
                  ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              <ListIcon className="h-3.5 w-3.5" aria-hidden="true" />
              Lista
            </button>
          </div>

          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Nova coleção
          </Button>
          </>
        }
      />

      {error ? <AlertBanner variant="error" message={error} /> : null}
      {feedback ? <AlertBanner variant="success" message={feedback} /> : null}

      {/* Filter tabs */}
      <div role="tablist" aria-label="Filtrar coleções" className="flex flex-wrap gap-2">
        {FILTER_TABS.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              role="tab"
              type="button"
              aria-selected={active}
              onClick={() => setTab(item.id)}
              className={`rounded-[6px] border px-3.5 py-2 text-sm font-medium transition-colors ${
                active
                  ? 'border-[var(--primary)] bg-[var(--primary)]/15 text-[var(--primary)]'
                  : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              {item.label}
            </button>
          );
        })}
        {tab !== 'TRASH' && (
          <button
            type="button"
            aria-pressed={onlyPinned}
            onClick={() => setOnlyPinned((prev) => !prev)}
            className={`rounded-[6px] border px-3.5 py-2 text-sm font-medium transition-colors ${
              onlyPinned
                ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            Somente fixadas
          </button>
        )}
      </div>

      {/* Collections grid/list */}
      {loading ? (
        <Card className="py-12 text-center text-sm text-[var(--text-muted)]">
          Carregando coleções...
        </Card>
      ) : visibleCollections.length === 0 ? (
        <Card className="space-y-3 py-12 text-center">
          <FolderHeart className="mx-auto h-9 w-9 text-[var(--text-muted)]" aria-hidden="true" />
          <p className="text-sm font-medium text-[var(--text)]">
            {tab === 'TRASH'
              ? 'Nenhuma coleção na Lixeira.'
              : 'Você ainda não possui coleções nesta categoria.'}
          </p>
          {tab !== 'TRASH' ? (
            <div>
              <Button variant="secondary" onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Criar primeira coleção
              </Button>
            </div>
          ) : null}
        </Card>
      ) : (
        <div
          className={
            viewMode === 'GRID'
              ? 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3'
              : 'flex flex-col gap-3'
          }
        >
          {visibleCollections.map((col) => {
            const isDeleted = Boolean(col.deletedAt);
            const busy = busyId === col.id;
            const criteriaTags =
              col.kind === 'SMART' ? formatSmartCriteriaSummary(col.smartCriteria, genres) : [];

            return (
              <Card
                key={col.id}
                className={`flex ${
                  viewMode === 'LIST'
                    ? 'flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between'
                    : 'flex-col justify-between gap-4 p-4'
                }`}
              >
                <div
                  className={
                    viewMode === 'LIST'
                      ? 'flex min-w-0 flex-1 flex-col gap-4 sm:flex-row sm:items-center'
                      : 'space-y-3'
                  }
                >
                  <CollectionCoverPreview
                    name={col.name}
                    coverUrl={col.coverUrl}
                    previewPosters={col.previewPosters}
                    className={viewMode === 'LIST' ? 'h-24 w-full shrink-0 sm:w-36' : 'h-36 w-full'}
                  />

                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        className={
                          col.kind === 'SMART'
                            ? 'border-[var(--primary)]/40 bg-[var(--primary)]/10 text-[var(--primary)]'
                            : ''
                        }
                      >
                        {col.kind === 'SMART' ? 'SMART' : 'Manual'}
                      </Badge>
                      <Badge>
                        {col.itemCount} {col.itemCount === 1 ? 'título' : 'títulos'}
                      </Badge>
                      {col.pinned && !isDeleted ? (
                        <Badge className="border-amber-500/40 text-amber-400">Fixada</Badge>
                      ) : null}
                      {col.shareToken && !isDeleted ? (
                        <Badge className="border-emerald-500/40 text-emerald-400">
                          <Share2 className="mr-1 h-3 w-3" aria-hidden="true" />
                          Compartilhada
                        </Badge>
                      ) : null}
                    </div>

                    {isDeleted ? (
                      <h2 className="truncate text-base font-bold text-[var(--text)]">{col.name}</h2>
                    ) : (
                      <Link
                        href={`/colecoes/${col.id}`}
                        className="block truncate text-base font-bold text-[var(--text)] hover:text-[var(--primary)]"
                      >
                        {col.name}
                      </Link>
                    )}

                    {col.description ? (
                      <p className="line-clamp-2 text-xs text-[var(--text-muted)]">
                        {col.description}
                      </p>
                    ) : null}

                    {criteriaTags.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {criteriaTags.slice(0, 3).map((tag) => (
                          <span
                            key={tag}
                            className="rounded-md bg-[var(--bg-muted)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3 sm:border-t-0 sm:pt-0">
                  {isDeleted ? (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="secondary"
                        disabled={busy}
                        onClick={() => void handleRestore(col)}
                        className="px-3 py-1.5 text-xs touch-manipulation"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        Restaurar
                      </Button>
                      <Button
                        variant="ghost"
                        disabled={busy}
                        onClick={() => setPermanentDeleteTarget(col)}
                        className="px-3 py-1.5 text-xs text-[var(--danger-text)] hover:bg-[var(--danger-bg)] touch-manipulation"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Excluir definitivo
                      </Button>
                    </div>
                  ) : (
                    <>
                      <Link
                        href={`/colecoes/${col.id}`}
                        className="inline-flex touch-manipulation items-center rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-1.5 text-xs font-medium text-[var(--text)] hover:border-[var(--primary)]/60"
                      >
                        Abrir coleção
                      </Link>
                      <div className="flex items-center gap-1.5">
                        {col.kind === 'MANUAL' ? (
                          <button
                            type="button"
                            disabled={busy}
                            aria-label={`Duplicar ${col.name}`}
                            title="Duplicar coleção manual"
                            onClick={() => void handleDuplicate(col)}
                            className="inline-flex h-8 w-8 touch-manipulation items-center justify-center rounded-lg border border-[var(--border)] text-[var(--text-muted)] hover:border-[var(--primary)]/60 hover:text-[var(--primary)] disabled:opacity-50"
                          >
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        ) : null}
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={col.pinned ? `Desafixar ${col.name}` : `Fixar ${col.name}`}
                          title={col.pinned ? 'Desafixar' : 'Fixar no topo'}
                          onClick={() => void handleTogglePin(col)}
                          className="inline-flex h-8 w-8 touch-manipulation items-center justify-center rounded-lg border border-[var(--border)] text-[var(--text-muted)] hover:border-[var(--primary)]/60 hover:text-[var(--primary)] disabled:opacity-50"
                        >
                          {col.pinned ? (
                            <PinOff className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`Mover ${col.name} para a lixeira`}
                          title="Mover para lixeira"
                          onClick={() => void handleSoftDelete(col)}
                          className="inline-flex h-8 w-8 touch-manipulation items-center justify-center rounded-[6px] border border-[var(--border)] text-[var(--text-muted)] hover:border-[var(--danger-text)]/50 hover:text-[var(--danger-text)] disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Smart Collection Suggestions Panel */}
      <section aria-labelledby="smart-suggestions-heading" className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2
              id="smart-suggestions-heading"
              className="flex items-center gap-2 text-lg font-bold text-[var(--text)]"
            >
              <Wand2 className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
              Sugestões de Coleções SMART
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Ideias automáticas baseadas na sua biblioteca e histórico para criar coleções em 1
              clique.
            </p>
          </div>
          <Button
            variant="secondary"
            disabled={generatingSuggestions}
            onClick={() => void handleGenerateSuggestions()}
          >
            <Sparkles className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
            {generatingSuggestions ? 'Gerando...' : 'Gerar sugestões'}
          </Button>
        </div>

        {loadingSuggestions ? (
          <Card className="py-6 text-center text-xs text-[var(--text-muted)]">
            Carregando sugestões SMART...
          </Card>
        ) : pendingSuggestions.length === 0 ? (
          <Card className="py-6 text-center text-sm text-[var(--text-muted)]">
            Nenhuma sugestão pendente no momento. Clique em &ldquo;Gerar sugestões&rdquo; para
            buscar novas ideias.
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {pendingSuggestions.map((sugg) => {
              const summaryTags = formatSmartCriteriaSummary(sugg.criteria, genres);
              const previewCount =
                sugg.preview?.matchedCount ??
                sugg.preview?.itemCount ??
                sugg.preview?.added?.length ??
                sugg.preview?.items?.length ??
                null;
              const addedPreview = Array.isArray(sugg.preview?.added) ? sugg.preview.added : [];
              const busy = busyId === sugg.id;
              return (
                <Card key={sugg.id} className="flex flex-col justify-between gap-4 p-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <Badge className="border-[var(--primary)]/40 text-[var(--primary)]">
                        Sugestão SMART
                      </Badge>
                      {previewCount !== null ? (
                        <span className="text-xs text-[var(--text-muted)]">
                          ~{previewCount} {previewCount === 1 ? 'título' : 'títulos'}
                        </span>
                      ) : null}
                    </div>
                    <h3 className="text-base font-bold text-[var(--text)]">{sugg.name}</h3>
                    {sugg.preview?.description ? (
                      <p className="text-xs text-[var(--text-muted)]">
                        {sugg.preview.description}
                      </p>
                    ) : null}
                    {addedPreview.length > 0 ? (
                      <p className="text-xs text-[var(--text-muted)]">
                        Inclui:{' '}
                        {addedPreview
                          .slice(0, 3)
                          .map((a) => a.title || `#${a.contentId ?? a.id ?? ''}`)
                          .join(', ')}
                        {addedPreview.length > 3 ? ` (+${addedPreview.length - 3})` : ''}
                      </p>
                    ) : null}
                    {summaryTags.length > 0 ? (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {summaryTags.map((tag) => (
                          <span
                            key={tag}
                            className="rounded-md bg-[var(--bg-muted)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-2 pt-2">
                    <Button
                      disabled={busy}
                      onClick={() => void handleAcceptSuggestion(sugg)}
                      className="flex-1 px-3 py-1.5 text-xs"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      Aceitar
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onClick={() => void handleDismissSuggestion(sugg)}
                      className="px-3 py-1.5 text-xs"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                      Dispensar
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* Create Collection Modal */}
      <Modal
        open={createOpen}
        onClose={() => {
          setCreateOpen(false);
          setCreateError(null);
        }}
        title="Nova coleção"
        description="Crie uma lista manual curada ou configure regras SMART automáticas."
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={(e) => void handleCreateSubmit(e)} className="space-y-4">
          {createError ? <AlertBanner variant="error" message={createError} /> : null}
          <Input
            label="Nome da coleção"
            name="collectionName"
            required
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Ex.: Clássicos Sci-Fi dos anos 90"
          />

          <div className="space-y-1.5">
            <label
              htmlFor="collection-description"
              className="block text-sm font-medium text-[var(--text)]"
            >
              Descrição (opcional)
            </label>
            <textarea
              id="collection-description"
              rows={2}
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              placeholder="Para maratonar no fim de semana..."
              className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)]/70"
            />
          </div>

          <div className="space-y-1.5">
            <span className="block text-sm font-medium text-[var(--text)]">Tipo de coleção</span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                aria-pressed={newKind === 'MANUAL'}
                onClick={() => setNewKind('MANUAL')}
                className={`rounded-[6px] border px-3 py-2.5 text-left text-sm transition-colors ${
                  newKind === 'MANUAL'
                    ? 'border-[var(--primary)] bg-[var(--primary)]/15 text-[var(--primary)]'
                    : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)]'
                }`}
              >
                <span className="block font-semibold">Manual</span>
                <span className="block text-xs opacity-80">Você escolhe e ordena os títulos</span>
              </button>
              <button
                type="button"
                aria-pressed={newKind === 'SMART'}
                onClick={() => setNewKind('SMART')}
                className={`rounded-[6px] border px-3 py-2.5 text-left text-sm transition-colors ${
                  newKind === 'SMART'
                    ? 'border-[var(--primary)] bg-[var(--primary)]/15 text-[var(--primary)]'
                    : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)]'
                }`}
              >
                <span className="block font-semibold">SMART</span>
                <span className="block text-xs opacity-80">Preenchida por regras e filtros</span>
              </button>
            </div>
          </div>

          {newKind === 'SMART' ? (
            <div className="space-y-1.5">
              <span className="block text-sm font-medium text-[var(--text)]">
                Regras automáticas (SMART)
              </span>
              <SmartCriteriaFields
                criteria={newCriteria}
                genres={genres}
                onChange={setNewCriteria}
                idPrefix="create-smart"
              />
            </div>
          ) : null}

          <label className="flex items-center gap-2 text-sm text-[var(--text)]">
            <input
              type="checkbox"
              checked={newPinned}
              onChange={(e) => setNewPinned(e.target.checked)}
              className="h-4 w-4 accent-[var(--primary)]"
            />
            Fixar coleção no topo da listagem
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={creating}>
              {creating ? 'Criando...' : 'Criar coleção'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Permanent Delete Modal */}
      <Modal
        open={Boolean(permanentDeleteTarget)}
        onClose={() => setPermanentDeleteTarget(null)}
        title="Excluir coleção definitivamente?"
        description="Esta ação remove a coleção permanentemente e não pode ser desfeita. Seus filmes, séries e avaliações continuam salvos."
      >
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setPermanentDeleteTarget(null)}>
            Cancelar
          </Button>
          <Button
            disabled={busyId === permanentDeleteTarget?.id}
            onClick={() => void handleConfirmPermanentDelete()}
            className="border border-[var(--danger-text)]/40 bg-[var(--danger-bg)] text-[var(--danger-text)] hover:bg-[var(--danger-text)]/20"
          >
            Excluir definitivamente
          </Button>
        </div>
      </Modal>
    </div>
  );
}
