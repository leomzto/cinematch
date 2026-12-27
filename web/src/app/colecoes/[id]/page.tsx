'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  Copy,
  Edit3,
  ExternalLink,
  Image as ImageIcon,
  Link2,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Search,
  Share2,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import { CollectionCoverPreview } from '@/components/collections/CollectionCoverPreview';
import { SmartCriteriaFields } from '@/components/collections/SmartCriteriaFields';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { BrAgeBadge } from '@/components/ui/BrAgeBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useAuth } from '@/context/AuthContext';
import {
  ApiError,
  addCollectionItem,
  deleteCollection,
  getCollectionDetail,
  getGenres,
  getSearchSuggestions,
  getTmdbPosterUrl,
  recalculateCollection,
  removeCollectionItem,
  reorderCollectionItems,
  revokeCollectionShare,
  shareCollection,
  updateCollection,
  uploadCollectionCover,
} from '@/lib/api';
import type {
  CollectionCoverMode,
  CollectionDetailDto,
  CollectionItemDto,
  GenreDto,
  SearchSuggestionsDto,
  SmartCollectionCriteria,
} from '@/lib/types';

export default function ColecaoDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const collectionId = params?.id ?? '';
  const { isAuthenticated, isLoading: authLoading } = useAuth();

  const [collection, setCollection] = useState<CollectionDetailDto | null>(null);
  const [genres, setGenres] = useState<GenreDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Edit metadata
  const [editingMeta, setEditingMeta] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');

  // SMART criteria
  const [criteriaDraft, setCriteriaDraft] = useState<SmartCollectionCriteria>({});

  // Autocomplete search to add item
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [suggestions, setSuggestions] = useState<SearchSuggestionsDto['contents']>([]);

  // Cover upload & poster picker
  const [coverModeDraft, setCoverModeDraft] = useState<CollectionCoverMode>('AUTO');
  const [coverContentIdDraft, setCoverContentIdDraft] = useState<number | null>(null);
  const [uploadingCover, setUploadingCover] = useState(false);

  // Share
  const [copiedShare, setCopiedShare] = useState(false);
  const [confirmAction, setConfirmAction] = useState<
    'revoke-share' | 'soft-delete' | 'rotate-share' | null
  >(null);

  const loadDetail = useCallback(
    async (silent = false) => {
      if (!collectionId || !isAuthenticated) return;
      if (!silent) setLoading(true);
      setError(null);
      try {
        const [detail, genreList] = await Promise.all([
          getCollectionDetail(collectionId, { includeExcluded: true }),
          getGenres().catch(() => []),
        ]);
        setCollection(detail);
        setGenres(genreList);
        setEditName(detail.name);
        setEditDescription(detail.description ?? '');
        setCriteriaDraft(detail.smartCriteria ?? {});
        setCoverModeDraft(detail.coverMode);
        setCoverContentIdDraft(detail.coverContentId);
      } catch (err) {
        setError(
          err instanceof ApiError ? err.message : 'Não foi possível carregar a coleção.',
        );
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [collectionId, isAuthenticated],
  );

  useEffect(() => {
    if (!authLoading && isAuthenticated) {
      void loadDetail();
    } else if (!authLoading && !isAuthenticated) {
      setLoading(false);
    }
  }, [authLoading, isAuthenticated, loadDetail]);

  // Debounced autocomplete for adding items
  useEffect(() => {
    const q = searchQuery.trim();
    if (!isAuthenticated || q.length < 2) {
      setSearching(false);
      setSuggestions([]);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const res = await getSearchSuggestions(q);
        if (!cancelled) {
          setSuggestions(res.contents ?? []);
        }
      } catch {
        if (!cancelled) setSuggestions([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, isAuthenticated]);

  const includedItems = useMemo(() => {
    const items = (collection?.items ?? []).filter((item) => item.state === 'INCLUDED');
    return [...items].sort((a, b) => {
      if (a.position !== null && b.position !== null) return a.position - b.position;
      if (a.position !== null) return -1;
      if (b.position !== null) return 1;
      return a.addedAt.localeCompare(b.addedAt);
    });
  }, [collection]);

  const excludedItems = useMemo(
    () => (collection?.items ?? []).filter((item) => item.state === 'EXCLUDED'),
    [collection],
  );

  const includedIdsSet = useMemo(
    () => new Set(includedItems.map((i) => i.contentId)),
    [includedItems],
  );

  const shareUrl = useMemo(() => {
    if (!collection?.shareToken) return null;
    const path = `/compartilhar/colecao/${collection.shareToken}`;
    if (typeof window !== 'undefined' && window.location?.origin) {
      return `${window.location.origin}${path}`;
    }
    return path;
  }, [collection?.shareToken]);

  async function hydrateSmartIfNeeded(updated: CollectionDetailDto): Promise<CollectionDetailDto> {
    if (updated.kind === 'SMART') {
      return getCollectionDetail(updated.id, { includeExcluded: true });
    }
    return updated;
  }

  async function handleSaveMeta(event: React.FormEvent) {
    event.preventDefault();
    if (!collection) return;
    const trimmed = editName.trim();
    if (!trimmed) {
      setError('O nome da coleção não pode ficar vazio.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const updated = await updateCollection(collection.id, {
        name: trimmed,
        description: editDescription.trim() || null,
      });
      setCollection(await hydrateSmartIfNeeded(updated));
      setEditingMeta(false);
      setFeedback('Detalhes da coleção atualizados.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao atualizar coleção.');
    } finally {
      setBusy(false);
    }
  }

  async function handleTogglePin() {
    if (!collection) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await updateCollection(collection.id, { pinned: !collection.pinned });
      const hydrated = await hydrateSmartIfNeeded(updated);
      setCollection(hydrated);
      setFeedback(hydrated.pinned ? 'Coleção fixada.' : 'Coleção desafixada.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao fixar coleção.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddItem(contentId: number, title?: string) {
    if (!collection) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await addCollectionItem(collection.id, contentId);
      const hydrated =
        updated.kind === 'SMART'
          ? await getCollectionDetail(updated.id, { includeExcluded: true })
          : updated;
      setCollection(hydrated);
      setSearchQuery('');
      setSuggestions([]);
      setFeedback(title ? `"${title}" adicionado à coleção.` : 'Título adicionado à coleção.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao adicionar título.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveItem(item: CollectionItemDto) {
    if (!collection) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await removeCollectionItem(collection.id, item.contentId);
      const hydrated =
        updated.kind === 'SMART'
          ? await getCollectionDetail(updated.id, { includeExcluded: true })
          : updated;
      setCollection(hydrated);
      setFeedback(
        collection.kind === 'SMART'
          ? `"${item.content.title}" marcado como EXCLUDED nesta coleção SMART.`
          : `"${item.content.title}" removido da coleção.`,
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao remover título.');
    } finally {
      setBusy(false);
    }
  }

  async function handleMoveItem(index: number, direction: -1 | 1) {
    if (!collection) return;
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= includedItems.length) return;

    const reordered = [...includedItems];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIndex, 0, moved);
    const orderedContentIds = reordered.map((item) => item.contentId);

    setBusy(true);
    setError(null);
    try {
      const updated = await reorderCollectionItems(collection.id, orderedContentIds);
      setCollection(await hydrateSmartIfNeeded(updated));
      setFeedback('Ordem da coleção atualizada.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao reordenar itens.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveSmartCriteria() {
    if (!collection) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await updateCollection(collection.id, {
        smartCriteria: criteriaDraft,
      });
      const hydrated =
        updated.kind === 'SMART'
          ? await getCollectionDetail(updated.id, { includeExcluded: true })
          : updated;
      setCollection(hydrated);
      setFeedback('Regras SMART salvas.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar regras SMART.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRecalculate() {
    if (!collection) return;
    setBusy(true);
    setError(null);
    try {
      if (collection.kind === 'SMART') {
        await updateCollection(collection.id, {
          smartCriteria: criteriaDraft,
        });
      }
      const updated = await recalculateCollection(collection.id);
      const hydrated =
        updated.kind === 'SMART'
          ? await getCollectionDetail(updated.id, { includeExcluded: true })
          : updated;
      setCollection(hydrated);
      setFeedback('Coleção SMART recalculada com sucesso.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao recalcular coleção SMART.');
    } finally {
      setBusy(false);
    }
  }

  async function handleApplyCoverMode(nextMode: CollectionCoverMode, nextContentId?: number | null) {
    if (!collection) return;
    setCoverModeDraft(nextMode);
    if (nextMode === 'CUSTOM') {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const updated = await updateCollection(collection.id, {
        coverMode: nextMode,
        coverContentId:
          nextMode === 'POSTER'
            ? (nextContentId ?? coverContentIdDraft ?? includedItems[0]?.contentId ?? null)
            : null,
      });
      const hydrated = await hydrateSmartIfNeeded(updated);
      setCollection(hydrated);
      setCoverModeDraft(hydrated.coverMode);
      setCoverContentIdDraft(hydrated.coverContentId);
      setFeedback('Modo de capa atualizado.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao atualizar capa.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCustomCoverUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file || !collection) return;
    setUploadingCover(true);
    setError(null);
    try {
      const updated = await uploadCollectionCover(collection.id, file);
      const hydrated = await hydrateSmartIfNeeded(updated);
      setCollection(hydrated);
      setCoverModeDraft(hydrated.coverMode);
      setFeedback('Capa personalizada enviada com sucesso.');
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível enviar a imagem de capa.',
      );
    } finally {
      setUploadingCover(false);
      event.target.value = '';
    }
  }

  async function handleGenerateShare() {
    if (!collection) return;
    setBusy(true);
    setError(null);
    try {
      const res = await shareCollection(collection.id);
      setCollection((prev) => (prev ? { ...prev, shareToken: res.shareToken } : prev));
      setFeedback('Link privado de compartilhamento gerado.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao gerar link de compartilhamento.');
    } finally {
      setBusy(false);
    }
  }

  function handleRevokeShare() {
    if (!collection) return;
    setConfirmAction('revoke-share');
  }

  async function executeRevokeShare() {
    if (!collection) return;
    setConfirmAction(null);
    setBusy(true);
    setError(null);
    try {
      await revokeCollectionShare(collection.id);
      setCollection((prev) => (prev ? { ...prev, shareToken: null } : prev));
      setFeedback('Link de compartilhamento revogado.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao revogar link.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyShareUrl() {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedShare(true);
      window.setTimeout(() => setCopiedShare(false), 2000);
    } catch {
      setError('Não foi possível copiar o link automaticamente.');
    }
  }

  function handleSoftDelete() {
    if (!collection) return;
    setConfirmAction('soft-delete');
  }

  async function executeSoftDelete() {
    if (!collection) return;
    setConfirmAction(null);
    setBusy(true);
    setError(null);
    try {
      await deleteCollection(collection.id);
      router.push('/colecoes');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao mover coleção para a lixeira.');
      setBusy(false);
    }
  }

  if (authLoading || loading) {
    return (
      <Card className="py-12 text-center text-sm text-[var(--text-muted)]">
        Carregando coleção...
      </Card>
    );
  }

  if (!isAuthenticated) {
    return (
      <Card className="mx-auto max-w-xl space-y-4 text-center">
        <h1 className="text-xl font-bold text-[var(--text)]">Acesso restrito</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Entre na sua conta para gerenciar e editar esta coleção.
        </p>
        <Link
          href="/login"
          className="inline-flex rounded-[6px] bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-[var(--primary-foreground)]"
        >
          Entrar
        </Link>
      </Card>
    );
  }

  if (!collection) {
    return (
      <div className="space-y-4">
        <AlertBanner variant="error" message={error ?? 'Coleção não encontrada.'} />
        <Link
          href="/colecoes"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--primary)] hover:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Voltar para Coleções
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <Link
          href="/colecoes"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Voltar para Coleções
        </Link>
      </div>

      {error ? <AlertBanner variant="error" message={error} /> : null}
      {feedback ? <AlertBanner variant="success" message={feedback} /> : null}

      {/* Header & Cover */}
      <Card className="space-y-6">
        <div className="flex flex-col gap-6 md:flex-row">
          <CollectionCoverPreview
            name={collection.name}
            coverUrl={collection.coverUrl}
            previewPosters={collection.previewPosters}
            className="h-48 w-full shrink-0 md:w-72"
          />

          <div className="min-w-0 flex-1 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  className={
                    collection.kind === 'SMART'
                      ? 'border-[var(--primary)]/40 bg-[var(--primary)]/10 text-[var(--primary)]'
                      : ''
                  }
                >
                  {collection.kind === 'SMART' ? 'SMART' : 'Manual'}
                </Badge>
                <Badge>
                  {collection.itemCount} {collection.itemCount === 1 ? 'título' : 'títulos'}
                </Badge>
                {collection.pinned ? (
                  <Badge className="border-amber-500/40 text-amber-400">Fixada</Badge>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void handleTogglePin()}
                  className="px-3 py-1.5 text-xs"
                >
                  {collection.pinned ? (
                    <>
                      <PinOff className="h-3.5 w-3.5" aria-hidden="true" />
                      Desafixar
                    </>
                  ) : (
                    <>
                      <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                      Fixar
                    </>
                  )}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => setEditingMeta((prev) => !prev)}
                  className="px-3 py-1.5 text-xs"
                >
                  <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                  Editar info
                </Button>
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void handleSoftDelete()}
                  className="px-3 py-1.5 text-xs text-[var(--danger-text)] hover:bg-[var(--danger-bg)]"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Mover para lixeira
                </Button>
              </div>
            </div>

            {editingMeta ? (
              <form onSubmit={(e) => void handleSaveMeta(e)} className="space-y-3">
                <Input
                  label="Nome da coleção"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  required
                />
                <div className="space-y-1">
                  <label
                    htmlFor="edit-col-desc"
                    className="block text-sm font-medium text-[var(--text)]"
                  >
                    Descrição
                  </label>
                  <textarea
                    id="edit-col-desc"
                    rows={2}
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2 text-sm text-[var(--text)]"
                  />
                </div>
                <div className="flex gap-2">
                  <Button type="submit" disabled={busy} className="px-3 py-1.5 text-xs">
                    Salvar
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => setEditingMeta(false)}
                    className="px-3 py-1.5 text-xs"
                  >
                    Cancelar
                  </Button>
                </div>
              </form>
            ) : (
              <div>
                <h1 className="font-display text-3xl font-semibold tracking-[-0.015em] text-[var(--text)] sm:text-4xl">
                  {collection.name}
                </h1>
                {collection.description ? (
                  <p className="mt-2 text-sm text-[var(--text-muted)]">{collection.description}</p>
                ) : (
                  <p className="mt-2 text-xs italic text-[var(--text-muted)]">
                    Sem descrição adicionada.
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </Card>

      {/* Cover Mode & Private Share */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="space-y-4">
          <div className="flex items-center gap-2">
            <ImageIcon className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
            <h2 className="text-lg font-bold text-[var(--text)]">Capa da coleção</h2>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { mode: 'AUTO', label: 'Automática' },
                { mode: 'POSTER', label: 'Pôster de item' },
                { mode: 'CUSTOM', label: 'Upload próprio' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.mode}
                type="button"
                aria-pressed={coverModeDraft === opt.mode}
                disabled={busy}
                onClick={() => void handleApplyCoverMode(opt.mode)}
                className={`touch-manipulation rounded-[6px] border px-3 py-2 text-xs font-semibold transition-colors ${
                  coverModeDraft === opt.mode
                    ? 'border-[var(--primary)] bg-[var(--primary)]/15 text-[var(--primary)]'
                    : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {coverModeDraft === 'POSTER' ? (
            <div className="space-y-2">
              <label
                htmlFor="cover-poster-select"
                className="block text-xs font-medium text-[var(--text-muted)]"
              >
                Escolha o pôster de um título da coleção
              </label>
              {includedItems.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">
                  Adicione ao menos um título à coleção para usar o pôster dele como capa.
                </p>
              ) : (
                <select
                  id="cover-poster-select"
                  value={coverContentIdDraft ?? includedItems[0]?.contentId ?? ''}
                  onChange={(e) => {
                    const nextId = Number(e.target.value);
                    setCoverContentIdDraft(nextId);
                    void handleApplyCoverMode('POSTER', nextId);
                  }}
                  className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--text)]"
                >
                  {includedItems.map((item) => (
                    <option key={item.contentId} value={item.contentId}>
                      {item.content.title}
                    </option>
                  ))}
                </select>
              )}
            </div>
          ) : null}

          {coverModeDraft === 'CUSTOM' ? (
            <div className="space-y-2">
              <label
                htmlFor="custom-cover-upload"
                className="inline-flex touch-manipulation cursor-pointer items-center gap-2 rounded-[6px] border border-dashed border-[var(--primary)]/60 bg-[var(--bg)] px-4 py-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--bg-muted)]"
              >
                <Upload className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                <span>
                  {uploadingCover
                    ? 'Enviando imagem...'
                    : 'Selecionar imagem (PNG, JPEG ou WebP)'}
                </span>
                <input
                  id="custom-cover-upload"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  disabled={uploadingCover}
                  onChange={(e) => void handleCustomCoverUpload(e)}
                  className="sr-only"
                />
              </label>
            </div>
          ) : null}
        </Card>

        <Card className="space-y-4">
          <div className="flex items-center gap-2">
            <Share2 className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
            <h2 className="text-lg font-bold text-[var(--text)]">Compartilhamento privado</h2>
          </div>

          <p className="text-xs leading-relaxed text-[var(--text-muted)]">
            Gere um link somente leitura para compartilhar esta coleção. Por privacidade, o link
            público exibe apenas títulos, ordem e metadados do catálogo — nunca notas pessoais,
            perfil de gosto ou recomendações.
          </p>

          {shareUrl ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2">
                <Link2 className="h-4 w-4 shrink-0 text-[var(--primary)]" aria-hidden="true" />
                <input
                  type="text"
                  readOnly
                  aria-label="Link privado da coleção"
                  value={shareUrl}
                  className="min-w-0 flex-1 bg-transparent text-xs text-[var(--text)] focus:outline-none"
                />
                <Button
                  variant="secondary"
                  onClick={() => void handleCopyShareUrl()}
                  className="px-2.5 py-1 text-xs touch-manipulation"
                >
                  {copiedShare ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                      Copiado
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      Copiar
                    </>
                  )}
                </Button>
              </div>

              <div className="flex flex-wrap gap-2">
                <Link
                  href={`/compartilhar/colecao/${collection.shareToken}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex touch-manipulation items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-1.5 text-xs font-medium text-[var(--text)] hover:border-[var(--primary)]/60"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  Abrir página pública
                </Link>
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => setConfirmAction('rotate-share')}
                  className="px-3 py-1.5 text-xs touch-manipulation"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Gerar novo link
                </Button>
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void handleRevokeShare()}
                  className="px-3 py-1.5 text-xs text-[var(--danger-text)] hover:bg-[var(--danger-bg)] touch-manipulation"
                >
                  Revogar link
                </Button>
              </div>
            </div>
          ) : (
            <Button disabled={busy} onClick={() => void handleGenerateShare()}>
              <Share2 className="h-4 w-4" aria-hidden="true" />
              Gerar link privado
            </Button>
          )}
        </Card>
      </div>

      {/* SMART Criteria Editor */}
      {collection.kind === 'SMART' ? (
        <Card className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-lg font-bold text-[var(--text)]">Regras da coleção SMART</h2>
              <p className="text-xs text-[var(--text-muted)]">
                Ajuste os filtros automáticos e recalcule para atualizar os títulos incluídos.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => void handleSaveSmartCriteria()}
              >
                Salvar critérios
              </Button>
              <Button disabled={busy} onClick={() => void handleRecalculate()}>
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Recalcular coleção
              </Button>
            </div>
          </div>

          <SmartCriteriaFields
            criteria={criteriaDraft}
            genres={genres}
            onChange={setCriteriaDraft}
            idPrefix="detail-smart"
          />
        </Card>
      ) : null}

      {/* Add Title Autocomplete */}
      <Card className="space-y-3">
        <h2 className="text-lg font-bold text-[var(--text)]">Adicionar título à coleção</h2>
        <div className="relative">
          <div className="flex items-center gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5">
            <Search className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
            <input
              type="search"
              aria-label="Buscar título para adicionar à coleção"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Digite ao menos 2 letras do filme ou série..."
              className="w-full bg-transparent text-sm text-[var(--text)] placeholder:text-[var(--text-muted)]/70 focus:outline-none"
            />
          </div>

          {searching ? (
            <p className="mt-2 text-xs text-[var(--text-muted)]">Buscando títulos...</p>
          ) : suggestions.length > 0 ? (
            <ul
              aria-label="Resultados para adicionar"
              className="mt-2 divide-y divide-[var(--border)] rounded-[6px] border border-[var(--border)] bg-[var(--bg)]"
            >
              {suggestions.map((item) => {
                const alreadyIncluded = includedIdsSet.has(item.id);
                return (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-3 px-3 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <img
                        src={getTmdbPosterUrl(item.posterPath, 'w342')}
                        alt={`Pôster de ${item.title}`}
                        loading="lazy"
                        decoding="async"
                        className="h-12 w-8 shrink-0 rounded-md object-cover"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-[var(--text)]">
                          {item.title}
                        </p>
                        <p className="text-xs text-[var(--text-muted)]">
                          {item.type === 'MOVIE' ? 'Filme' : 'Série'}
                          {item.releaseYear ? ` • ${item.releaseYear}` : ''}
                        </p>
                      </div>
                    </div>
                    <Button
                      variant={alreadyIncluded ? 'secondary' : 'primary'}
                      disabled={busy || alreadyIncluded}
                      onClick={() => void handleAddItem(item.id, item.title)}
                      className="px-3 py-1.5 text-xs"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      {alreadyIncluded ? 'Já incluído' : 'Adicionar'}
                    </Button>
                  </li>
                );
              })}
            </ul>
          ) : searchQuery.trim().length >= 2 ? (
            <p className="mt-2 text-xs text-[var(--text-muted)]">
              Nenhum título encontrado para &ldquo;{searchQuery.trim()}&rdquo;.
            </p>
          ) : null}
        </div>
      </Card>

      {/* Included Items List with Reorder */}
      <section aria-labelledby="collection-items-heading" className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 id="collection-items-heading" className="text-lg font-bold text-[var(--text)]">
            Títulos na coleção ({includedItems.length})
          </h2>
        </div>

        {includedItems.length === 0 ? (
          <Card className="py-10 text-center text-sm text-[var(--text-muted)]">
            Nenhum título incluído ainda. Use a busca acima para adicionar filmes ou séries.
          </Card>
        ) : (
          <div className="space-y-2.5">
            {includedItems.map((item, idx) => (
              <Card
                key={item.contentId}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="w-6 shrink-0 text-center text-xs font-bold text-[var(--text-muted)]">
                    #{idx + 1}
                  </span>
                  <img
                    src={getTmdbPosterUrl(item.content.posterPath, 'w342')}
                    alt={`Pôster de ${item.content.title}`}
                    loading="lazy"
                    decoding="async"
                    className="h-16 w-11 shrink-0 rounded-lg border border-[var(--border)] object-cover"
                  />
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge>{item.content.type === 'MOVIE' ? 'Filme' : 'Série'}</Badge>
                      <BrAgeBadge age={item.content.effectiveBrAge} />
                      <Badge>
                        {item.source === 'SYSTEM' ? 'Automático' : 'Manual'}
                      </Badge>
                    </div>
                    <Link
                      href={`/conteudo/${item.contentId}`}
                      className="block truncate text-sm font-bold text-[var(--text)] hover:text-[var(--primary)]"
                    >
                      {item.content.title}
                    </Link>
                    {item.content.releaseYear ? (
                      <p className="text-xs text-[var(--text-muted)]">
                        {item.content.releaseYear}
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 self-end sm:self-center">
                  <button
                    type="button"
                    disabled={busy || idx === 0}
                    aria-label={`Mover ${item.content.title} para cima`}
                    onClick={() => void handleMoveItem(idx, -1)}
                    className="inline-flex h-8 w-8 touch-manipulation items-center justify-center rounded-lg border border-[var(--border)] text-[var(--text-muted)] hover:border-[var(--primary)]/60 hover:text-[var(--text)] disabled:opacity-40"
                  >
                    <ArrowUp className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={busy || idx === includedItems.length - 1}
                    aria-label={`Mover ${item.content.title} para baixo`}
                    onClick={() => void handleMoveItem(idx, 1)}
                    className="inline-flex h-8 w-8 touch-manipulation items-center justify-center rounded-lg border border-[var(--border)] text-[var(--text-muted)] hover:border-[var(--primary)]/60 hover:text-[var(--text)] disabled:opacity-40"
                  >
                    <ArrowDown className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`Remover ${item.content.title} da coleção`}
                    onClick={() => void handleRemoveItem(item)}
                    className="inline-flex h-8 touch-manipulation items-center gap-1 rounded-lg border border-[var(--border)] px-2.5 text-xs font-medium text-[var(--danger-text)] hover:bg-[var(--danger-bg)] disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Remover
                  </button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      {/* Excluded items (SMART collections) */}
      {excludedItems.length > 0 ? (
        <section aria-labelledby="excluded-items-heading" className="space-y-3">
          <div className="flex items-start gap-2">
            <ShieldAlert className="mt-0.5 h-4 w-4 text-amber-400" aria-hidden="true" />
            <div>
              <h2 id="excluded-items-heading" className="text-sm font-bold text-[var(--text)]">
                Títulos excluídos desta coleção SMART ({excludedItems.length})
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Itens marcados como <span className="font-semibold text-[var(--primary)]">Excluídos</span> não
                voltam automaticamente ao recalcular a coleção SMART.
              </p>
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            {excludedItems.map((item) => (
              <Card
                key={item.contentId}
                className="flex items-center justify-between gap-3 p-3 opacity-85"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <img
                    src={getTmdbPosterUrl(item.content.posterPath, 'w342')}
                    alt={`Pôster de ${item.content.title}`}
                    loading="lazy"
                    decoding="async"
                    className="h-12 w-8 shrink-0 rounded-md object-cover"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Badge className="border-amber-500/40 text-amber-400">Excluídos</Badge>
                    </div>
                    <p className="truncate text-xs font-semibold text-[var(--text)]">
                      {item.content.title}
                    </p>
                  </div>
                </div>
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void handleAddItem(item.contentId, item.content.title)}
                  className="px-2.5 py-1 text-xs"
                >
                  Re-incluir
                </Button>
              </Card>
            ))}
          </div>
        </section>
      ) : null}

      <Modal
        open={confirmAction !== null}
        onClose={() => setConfirmAction(null)}
        title={
          confirmAction === 'revoke-share'
            ? 'Revogar link público'
            : confirmAction === 'rotate-share'
              ? 'Gerar novo link público'
              : 'Mover coleção para a lixeira'
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--text-muted)]">
            {confirmAction === 'revoke-share'
              ? 'Revogar o link público desta coleção? Quem tiver o link perderá o acesso.'
              : confirmAction === 'rotate-share'
                ? 'Gerar um novo link público invalidará o link anterior. Deseja continuar?'
                : `Mover "${collection?.name ?? ''}" para a lixeira?`}
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmAction(null)}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              disabled={busy}
              className={
                confirmAction === 'rotate-share'
                  ? 'bg-[var(--primary)] text-white hover:opacity-90'
                  : 'bg-red-600 text-white hover:bg-red-700'
              }
              onClick={() => {
                if (confirmAction === 'revoke-share') {
                  void executeRevokeShare();
                } else if (confirmAction === 'rotate-share') {
                  setConfirmAction(null);
                  void handleGenerateShare();
                } else {
                  void executeSoftDelete();
                }
              }}
            >
              Confirmar
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
