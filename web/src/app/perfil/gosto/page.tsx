'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Lock,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Unlock,
} from 'lucide-react';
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
  createTasteProfile,
  deleteTasteProfile,
  getTasteProfiles,
  recomputeTasteProfile,
  resetTasteProfile,
  setTasteLearningEnabled,
  updateTasteProfile,
  updateTasteProfileWeights,
} from '@/lib/api';
import type {
  TasteProfileDetailDto,
  TasteProfileKind,
  TasteProfileSummaryDto,
  TasteSnapshotDto,
  TasteWeightDto,
} from '@/lib/types';

type TasteLevelKey = 'VERY_LOW' | 'LOW' | 'MEDIUM' | 'HIGH' | 'VERY_HIGH';

interface TasteLevelOption {
  key: TasteLevelKey;
  label: string;
  manualValue: number;
  badgeClass: string;
}

const TASTE_LEVELS: TasteLevelOption[] = [
  {
    key: 'VERY_LOW',
    label: 'Muito Baixo',
    manualValue: -4,
    badgeClass: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
  },
  {
    key: 'LOW',
    label: 'Baixo',
    manualValue: -2,
    badgeClass: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  },
  {
    key: 'MEDIUM',
    label: 'Médio',
    manualValue: 0,
    badgeClass: 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)]',
  },
  {
    key: 'HIGH',
    label: 'Alto',
    manualValue: 2,
    badgeClass: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
  },
  {
    key: 'VERY_HIGH',
    label: 'Muito Alto',
    manualValue: 4,
    badgeClass: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  },
];

function weightToTasteLevel(weight: number): TasteLevelOption {
  if (weight >= 3) return TASTE_LEVELS[4];
  if (weight >= 1) return TASTE_LEVELS[3];
  if (weight > -1) return TASTE_LEVELS[2];
  if (weight > -3) return TASTE_LEVELS[1];
  return TASTE_LEVELS[0];
}

const TASTE_CATEGORIES: Array<{
  id: 'GENRES' | 'ACTORS' | 'DIRECTORS' | 'KEYWORDS';
  title: string;
}> = [
  { id: 'GENRES', title: '1. Gêneros' },
  { id: 'ACTORS', title: '2. Atores/Atrizes' },
  { id: 'DIRECTORS', title: '3. Diretores' },
  { id: 'KEYWORDS', title: '4. Keywords' },
];

const INITIAL_CATEGORY_LIMIT = 5;
const LOAD_MORE_STEP = 10;

type TasteWeightWithRole = TasteWeightDto & {
  personRole?: 'ACTOR' | 'DIRECTOR' | null;
};

function makeWeightKey(dimension: string, refKey: string): string {
  return `${dimension}::${refKey}`;
}

function extractSnapshotEntries(
  snapshot: TasteSnapshotDto,
): Array<{ label: string; weight: number }> {
  if (Array.isArray(snapshot.weights)) {
    return snapshot.weights
      .map((w) => ({
        label: w.label || `${w.dimension}: ${w.refKey}`,
        weight: w.effectiveWeight ?? (w.manualWeight ?? w.learnedWeight ?? 0),
      }))
      .sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight))
      .slice(0, 6);
  }
  if (snapshot.weights && typeof snapshot.weights === 'object') {
    const wrapped = snapshot.weights as { entries?: unknown[] };
    if (Array.isArray(wrapped.entries)) {
      return wrapped.entries
        .map((raw) => {
          const w = raw as {
            dimension?: string;
            refKey?: string;
            label?: string;
            effectiveWeight?: number;
            manualWeight?: number | null;
            learnedWeight?: number;
          };
          const weightVal =
            typeof w.effectiveWeight === 'number'
              ? w.effectiveWeight
              : (w.manualWeight ?? w.learnedWeight ?? 0);
          return {
            label: w.label || `${w.dimension ?? 'Peso'}: ${w.refKey ?? ''}`,
            weight: weightVal,
          };
        })
        .sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight))
        .slice(0, 6);
    }
    return Object.entries(snapshot.weights)
      .filter(([, val]) => typeof val === 'number')
      .map(([key, val]) => ({ label: key, weight: Number(val) }))
      .sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight))
      .slice(0, 6);
  }
  return [];
}

export default function PerfilGostoPage() {
  const { isAuthenticated, isLoading: authLoading } = useAuth();

  const [learningEnabled, setLearningEnabled] = useState(true);
  const [profiles, setProfiles] = useState<TasteProfileSummaryDto[]>([]);
  const [activeProfile, setActiveProfile] = useState<TasteProfileDetailDto | null>(null);

  // Local draft of manualWeight per (dimension::refKey)
  const [manualDrafts, setManualDrafts] = useState<Record<string, number | null>>({});
  const [dirtyKeys, setDirtyKeys] = useState<Record<string, boolean>>({});
  const [visibleCounts, setVisibleCounts] = useState<Record<string, number>>({
    GENRES: INITIAL_CATEGORY_LIMIT,
    ACTORS: INITIAL_CATEGORY_LIMIT,
    DIRECTORS: INITIAL_CATEGORY_LIMIT,
    KEYWORDS: INITIAL_CATEGORY_LIMIT,
  });

  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Create Profile modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newKind, setNewKind] = useState<TasteProfileKind>('CLUSTER');
  const [newActivate, setNewActivate] = useState(true);

  // Reset & Delete confirmation modals
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [deleteProfileTarget, setDeleteProfileTarget] = useState<TasteProfileSummaryDto | null>(null);

  const syncActiveProfile = useCallback((profile: TasteProfileDetailDto | null) => {
    setActiveProfile(profile);
    if (!profile) {
      setManualDrafts({});
      setDirtyKeys({});
      return;
    }
    const drafts: Record<string, number | null> = {};
    for (const w of profile.weights ?? []) {
      drafts[makeWeightKey(w.dimension, w.refKey)] = w.manualWeight;
    }
    setManualDrafts(drafts);
    setDirtyKeys({});
  }, []);

  const loadProfiles = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    setError(null);
    try {
      const res = await getTasteProfiles();
      setLearningEnabled(res.learningEnabled);
      setProfiles(res.profiles);
      syncActiveProfile(res.activeProfile);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível carregar o perfil de gosto.',
      );
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, syncActiveProfile]);

  useEffect(() => {
    if (isAuthenticated) {
      void loadProfiles();
    }
  }, [isAuthenticated, loadProfiles]);

  const categorizedWeights = useMemo(() => {
    const buckets: Record<'GENRES' | 'ACTORS' | 'DIRECTORS' | 'KEYWORDS', TasteWeightWithRole[]> = {
      GENRES: [],
      ACTORS: [],
      DIRECTORS: [],
      KEYWORDS: [],
    };
    const seenKeys = new Set<string>();
    for (const raw of (activeProfile?.weights ?? []) as TasteWeightWithRole[]) {
      const key = makeWeightKey(raw.dimension, raw.refKey);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      if (raw.dimension === 'GENRE') {
        buckets.GENRES.push(raw);
      } else if (raw.dimension === 'PERSON') {
        if (raw.personRole === 'DIRECTOR') {
          buckets.DIRECTORS.push(raw);
        } else {
          buckets.ACTORS.push(raw);
        }
      } else if (raw.dimension === 'KEYWORD') {
        buckets.KEYWORDS.push(raw);
      }
    }

    for (const list of Object.values(buckets)) {
      list.sort((a, b) => Math.abs(b.effectiveWeight) - Math.abs(a.effectiveWeight));
    }

    return TASTE_CATEGORIES.map((cat) => ({
      ...cat,
      items: buckets[cat.id],
    }));
  }, [activeProfile]);

  const totalCategorizedCount = useMemo(
    () => categorizedWeights.reduce((sum, c) => sum + c.items.length, 0),
    [categorizedWeights],
  );

  const dirtyCount = useMemo(
    () => Object.values(dirtyKeys).filter(Boolean).length,
    [dirtyKeys],
  );

  const snapshots = useMemo(() => {
    const list = activeProfile?.snapshots ?? [];
    return [...list].sort((a, b) => b.takenAt.localeCompare(a.takenAt));
  }, [activeProfile]);

  async function handleToggleLearning() {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const next = !learningEnabled;
      const res = await setTasteLearningEnabled(next);
      setLearningEnabled(res.learningEnabled);
      setFeedback(
        res.learningEnabled
          ? 'Aprendizado contínuo retomado.'
          : 'Aprendizado contínuo pausado. Seus pesos atuais foram congelados.',
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao alterar aprendizado.');
    } finally {
      setBusy(false);
    }
  }

  async function handleActivateProfile(profileId: string) {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await updateTasteProfile(profileId, { isActive: true });
      await loadProfiles();
      setFeedback('Perfil ativo alternado com sucesso.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao alternar perfil.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteProfile(profile: TasteProfileSummaryDto) {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await deleteTasteProfile(profile.id);
      await loadProfiles();
      setFeedback(`Perfil "${profile.name}" removido.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao remover perfil.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateProfile(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setError('Informe um nome para o novo perfil.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await createTasteProfile({
        name: trimmed,
        kind: newKind,
        activate: newActivate,
      });
      setCreateOpen(false);
      setNewName('');
      setNewKind('CLUSTER');
      setNewActivate(true);
      await loadProfiles();
      setFeedback(`Perfil "${trimmed}" criado.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao criar perfil.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRecompute() {
    if (!activeProfile) return;
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const updated = await recomputeTasteProfile(activeProfile.id);
      syncActiveProfile(updated);
      setFeedback('Pesos recalculados a partir do seu histórico de biblioteca e interações.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao recalcular perfil.');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmReset() {
    if (!activeProfile) return;
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const updated = await resetTasteProfile(activeProfile.id);
      syncActiveProfile(updated);
      setResetConfirmOpen(false);
      setFeedback('Aprendizado resetado. O perfil passa a aprender a partir de agora.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao resetar aprendizado.');
    } finally {
      setBusy(false);
    }
  }

  function handleChangeWeight(weight: TasteWeightDto, nextManual: number | null) {
    const key = makeWeightKey(weight.dimension, weight.refKey);
    setManualDrafts((prev) => ({ ...prev, [key]: nextManual }));
    setDirtyKeys((prev) => ({ ...prev, [key]: true }));
  }

  async function handleSaveWeights() {
    if (!activeProfile) return;
    const payload: Array<{ dimension: string; refKey: string; manualWeight: number | null }> = [];
    for (const w of activeProfile.weights) {
      const key = makeWeightKey(w.dimension, w.refKey);
      if (dirtyKeys[key]) {
        payload.push({
          dimension: w.dimension,
          refKey: w.refKey,
          manualWeight: manualDrafts[key] ?? null,
        });
      }
    }
    if (payload.length === 0) return;

    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const updated = await updateTasteProfileWeights(activeProfile.id, payload);
      syncActiveProfile(updated);
      setFeedback('Ajustes manuais de pesos salvos.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar ajustes de pesos.');
    } finally {
      setBusy(false);
    }
  }

  if (authLoading) {
    return (
      <Card className="py-12 text-center text-sm text-[var(--text-muted)]">
        Carregando perfil de gosto...
      </Card>
    );
  }

  if (!isAuthenticated) {
    return (
      <Card className="mx-auto max-w-xl space-y-4 text-center">
        <SlidersHorizontal className="mx-auto h-10 w-10 text-[var(--primary)]" aria-hidden="true" />
        <h1 className="text-xl font-bold text-[var(--text)]">Perfil de Gosto</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Entre na sua conta para visualizar pesos aprendidos, criar perfis temáticos e ajustar
          suas preferências de recomendação.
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
        eyebrow="Personalização SMART"
        title="Perfil de Gosto"
        subtitle="Controle seus perfis de gosto, pause ou reinicie o aprendizado automático e ajuste pesos manuais por dimensão."
        className="border-b border-[var(--border-subtle)] pb-5"
        actions={
          <>
            <Link
              href="/recomendacoes"
              className="inline-flex touch-manipulation items-center gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-[13px] font-medium text-[var(--text)] hover:border-[var(--gold)]/60"
            >
              <Sparkles className="h-4 w-4 text-[var(--gold)]" aria-hidden="true" />
              Ver recomendações
            </Link>
            <Button variant="secondary" disabled={busy} onClick={() => void handleToggleLearning()}>
              {learningEnabled ? (
                <>
                  <Pause className="h-4 w-4" aria-hidden="true" />
                  Pausar aprendizado
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                  Retomar aprendizado
                </>
              )}
            </Button>
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Novo perfil
            </Button>
          </>
        }
      />

      {error ? <AlertBanner variant="error" message={error} /> : null}
      {feedback ? <AlertBanner variant="success" message={feedback} /> : null}

      <AlertBanner
        variant="info"
        message={
          learningEnabled
            ? 'Aprendizado automático ativo: suas avaliações, sessões e swipes atualizam os pesos aprendidos.'
            : 'Aprendizado automático pausado: novas interações não alteram os pesos até que você retome.'
        }
      />

      {loading ? (
        <Card className="py-12 text-center text-sm text-[var(--text-muted)]">
          Carregando perfis...
        </Card>
      ) : (
        <>
          {/* Profiles List */}
          <section aria-labelledby="profiles-list-heading" className="space-y-3">
            <h2 id="profiles-list-heading" className="text-lg font-bold text-[var(--text)]">
              Seus perfis ({profiles.length})
            </h2>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {profiles.map((profile) => (
                <Card
                  key={profile.id}
                  className={`flex flex-col justify-between gap-3 p-4 ${
                    profile.isActive ? 'border-[var(--primary)]/60' : ''
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <Badge>
                        {profile.kind === 'GENERAL' ? 'Geral' : 'Cluster temático'}
                      </Badge>
                      {profile.isActive ? (
                        <Badge className="border-emerald-500/40 bg-emerald-500/15 text-emerald-400">
                          <CheckCircle2 className="mr-1 h-3 w-3" aria-hidden="true" />
                          Ativo
                        </Badge>
                      ) : null}
                    </div>
                    <h3 className="text-base font-bold text-[var(--text)]">{profile.name}</h3>
                    <p className="text-xs text-[var(--text-muted)]">
                      Aprendendo desde:{' '}
                      {profile.learningSince
                        ? new Date(profile.learningSince).toLocaleDateString('pt-BR')
                        : 'Desde o início'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    {!profile.isActive ? (
                      <Button
                        variant="secondary"
                        disabled={busy}
                        onClick={() => void handleActivateProfile(profile.id)}
                        className="px-3 py-1.5 text-xs"
                      >
                        Ativar perfil
                      </Button>
                    ) : (
                      <span className="text-xs font-medium text-[var(--primary)]">
                        Em edição abaixo
                      </span>
                    )}

                    {profile.kind !== 'GENERAL' && profiles.length > 1 ? (
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={`Excluir perfil ${profile.name}`}
                        onClick={() => setDeleteProfileTarget(profile)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] border border-[var(--border)] text-[var(--text-muted)] hover:border-[var(--danger-text)]/50 hover:text-[var(--danger-text)] disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                </Card>
              ))}
            </div>
          </section>

          {/* Active Profile Management */}
          {activeProfile ? (
            <section aria-labelledby="active-profile-heading" className="space-y-6">
              <Card className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2
                      id="active-profile-heading"
                      className="text-lg font-bold text-[var(--text)]"
                    >
                      Perfil ativo: {activeProfile.name}
                    </h2>
                    <Badge>
                      {activeProfile.kind === 'GENERAL' ? 'Geral' : 'Cluster'}
                    </Badge>
                  </div>
                  <p className="text-xs text-[var(--text-muted)]">
                    Aprendizado considerado desde{' '}
                    <strong>
                      {activeProfile.learningSince
                        ? new Date(activeProfile.learningSince).toLocaleString('pt-BR')
                        : 'Desde o início'}
                    </strong>
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void handleRecompute()}
                  >
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    Recalcular com histórico
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={() => setResetConfirmOpen(true)}
                    className="text-[var(--danger-text)] hover:bg-[var(--danger-bg)]"
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    Resetar aprendizado
                  </Button>
                </div>
              </Card>

              {/* Weights grouped by dimension */}
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-bold text-[var(--text)]">
                      Preferências por categoria
                    </h3>
                    <p className="text-xs text-[var(--text-muted)]">
                      Escolha um nível qualitativo (Muito Baixo a Muito Alto) para ajustar sua
                      afinidade com segurança ou volte para o modo automático.
                    </p>
                  </div>
                  {dirtyCount > 0 ? (
                    <Button disabled={busy} onClick={() => void handleSaveWeights()}>
                      <Save className="h-4 w-4" aria-hidden="true" />
                      Salvar ajustes ({dirtyCount})
                    </Button>
                  ) : null}
                </div>

                {totalCategorizedCount === 0 ? (
                  <Card className="py-10 text-center text-sm text-[var(--text-muted)]">
                    Nenhuma preferência registrada ainda neste perfil. Clique em &ldquo;Recalcular
                    com histórico&rdquo; ou interaja com títulos em Descoberta e Biblioteca.
                  </Card>
                ) : (
                  <div className="space-y-4">
                    {categorizedWeights.map((category) => {
                      const visibleLimit = visibleCounts[category.id] ?? INITIAL_CATEGORY_LIMIT;
                      const visibleItems = category.items.slice(0, visibleLimit);
                      const remaining = Math.max(0, category.items.length - visibleItems.length);

                      return (
                        <Card key={category.id} className="space-y-4 p-4 sm:p-5">
                          <div className="flex items-center justify-between gap-2">
                            <h4 className="text-sm font-bold uppercase tracking-wider text-[var(--primary)]">
                              {category.title}
                            </h4>
                            <span className="text-xs text-[var(--text-muted)]">
                              {category.items.length}{' '}
                              {category.items.length === 1 ? 'item' : 'itens'}
                            </span>
                          </div>

                          {category.items.length === 0 ? (
                            <p className="text-xs text-[var(--text-muted)]">
                              Nenhum item aprendido nesta categoria ainda.
                            </p>
                          ) : (
                            <>
                              <div className="divide-y divide-[var(--border)]">
                                {visibleItems.map((w) => {
                                  const key = makeWeightKey(w.dimension, w.refKey);
                                  const draftManual =
                                    key in manualDrafts ? manualDrafts[key] : w.manualWeight;
                                  const isManual =
                                    draftManual !== null && draftManual !== undefined;
                                  const currentWeight = isManual ? draftManual : w.effectiveWeight;
                                  const currentLevel = weightToTasteLevel(currentWeight);

                                  return (
                                    <div
                                      key={key}
                                      className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 lg:flex-row lg:items-center lg:justify-between"
                                    >
                                      <div className="min-w-0 space-y-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                          <span className="text-sm font-semibold text-[var(--text)]">
                                            {w.label}
                                          </span>
                                          <Badge className={currentLevel.badgeClass}>
                                            {currentLevel.label}
                                          </Badge>
                                          {isManual ? (
                                            <Badge className="border-[var(--primary)]/40 bg-[var(--primary)]/10 text-[var(--primary)]">
                                              <Lock className="mr-1 h-3 w-3" aria-hidden="true" />
                                              Manual
                                            </Badge>
                                          ) : (
                                            <Badge>
                                              <Unlock className="mr-1 h-3 w-3" aria-hidden="true" />
                                              Automático
                                            </Badge>
                                          )}
                                        </div>
                                      </div>

                                      <div
                                        className="flex flex-wrap items-center gap-1.5"
                                        role="group"
                                        aria-label={`Nível de afinidade para ${w.label}`}
                                      >
                                        {TASTE_LEVELS.map((level) => {
                                          const selected = currentLevel.key === level.key;
                                          return (
                                            <button
                                              key={level.key}
                                              type="button"
                                              aria-pressed={selected}
                                              onClick={() =>
                                                handleChangeWeight(w, level.manualValue)
                                              }
                                              className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                                                selected
                                                  ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]'
                                                  : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:border-[var(--primary)]/50 hover:text-[var(--text)]'
                                              }`}
                                            >
                                              {level.label}
                                            </button>
                                          );
                                        })}
                                        {isManual ? (
                                          <button
                                            type="button"
                                            onClick={() => handleChangeWeight(w, null)}
                                            className="rounded-md border border-[var(--border)] px-2.5 py-1 text-xs text-[var(--text-muted)] hover:text-[var(--text)]"
                                          >
                                            Automático
                                          </button>
                                        ) : null}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>

                              {remaining > 0 ? (
                                <div className="pt-2">
                                  <Button
                                    variant="secondary"
                                    onClick={() =>
                                      setVisibleCounts((prev) => ({
                                        ...prev,
                                        [category.id]:
                                          (prev[category.id] ?? INITIAL_CATEGORY_LIMIT) +
                                          LOAD_MORE_STEP,
                                      }))
                                    }
                                    className="w-full justify-center text-xs sm:w-auto"
                                  >
                                    Exibir mais ({Math.min(LOAD_MORE_STEP, remaining)} de{' '}
                                    {remaining})
                                  </Button>
                                </div>
                              ) : null}
                            </>
                          )}
                        </Card>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Snapshots Timeline */}
              <section aria-labelledby="snapshots-heading" className="space-y-3">
                <h3
                  id="snapshots-heading"
                  className="flex items-center gap-2 text-lg font-bold text-[var(--text)]"
                >
                  <Clock className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
                  Evolução do gosto (Snapshots)
                </h3>

                {snapshots.length === 0 ? (
                  <Card className="py-6 text-center text-sm text-[var(--text-muted)]">
                    Ainda não há snapshots registrados para este perfil.
                  </Card>
                ) : (
                  <div className="space-y-3">
                    {snapshots.map((snap) => {
                      const topEntries = extractSnapshotEntries(snap);
                      return (
                        <Card key={snap.id} className="space-y-2 p-4">
                          <p className="text-xs font-semibold text-[var(--primary)]">
                            {new Date(snap.takenAt).toLocaleString('pt-BR')}
                          </p>
                          {topEntries.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5">
                              {topEntries.map((entry) => (
                                <Badge key={`${snap.id}-${entry.label}`}>
                                  {entry.label}: {weightToTasteLevel(entry.weight).label}
                                </Badge>
                              ))}
                            </div>
                          ) : (
                            <p className="text-xs text-[var(--text-muted)]">
                              Snapshot capturado sem pesos detalhados.
                            </p>
                          )}
                        </Card>
                      );
                    })}
                  </div>
                )}
              </section>
            </section>
          ) : null}
        </>
      )}

      {/* Create Taste Profile Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Novo perfil de gosto"
        description="Crie um perfil secundário (Cluster) para momentos específicos, como maratonas de terror ou animações."
      >
        <form onSubmit={(e) => void handleCreateProfile(e)} className="space-y-4">
          <Input
            label="Nome do perfil"
            name="profileName"
            required
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Ex.: Noite de Suspense"
          />

          <div className="space-y-1.5">
            <label
              htmlFor="taste-profile-kind"
              className="block text-sm font-medium text-[var(--text)]"
            >
              Tipo de perfil
            </label>
            <select
              id="taste-profile-kind"
              value={newKind}
              onChange={(e) => setNewKind(e.target.value as TasteProfileKind)}
              className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--text)]"
            >
              <option value="CLUSTER">Cluster temático</option>
              <option value="GENERAL">Geral</option>
            </select>
          </div>

          <label className="flex items-center gap-2 text-sm text-[var(--text)]">
            <input
              type="checkbox"
              checked={newActivate}
              onChange={(e) => setNewActivate(e.target.checked)}
              className="h-4 w-4 accent-[var(--primary)]"
            />
            Ativar este perfil imediatamente após criar
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={busy}>
              Criar perfil
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Profile Confirm Modal */}
      <Modal
        open={Boolean(deleteProfileTarget)}
        onClose={() => setDeleteProfileTarget(null)}
        title="Excluir perfil de gosto?"
        description={
          deleteProfileTarget
            ? `Tem certeza que deseja excluir o perfil "${deleteProfileTarget.name}"? Esta ação não pode ser desfeita.`
            : undefined
        }
      >
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setDeleteProfileTarget(null)}>
            Cancelar
          </Button>
          <Button
            disabled={busy}
            onClick={() => {
              if (!deleteProfileTarget) return;
              const target = deleteProfileTarget;
              setDeleteProfileTarget(null);
              void handleDeleteProfile(target);
            }}
            className="border border-[var(--danger-text)]/40 bg-[var(--danger-bg)] text-[var(--danger-text)] hover:bg-[var(--danger-text)]/20"
          >
            Confirmar exclusão
          </Button>
        </div>
      </Modal>

      {/* Reset Learning Confirm Modal */}
      <Modal
        open={resetConfirmOpen}
        onClose={() => setResetConfirmOpen(false)}
        title="Resetar aprendizado deste perfil?"
        description="Os pesos aprendidos serão zerados e a data de aprendizado (learningSince) será reiniciada para agora. Suas listas, sessões e avaliações continuam intactas."
      >
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setResetConfirmOpen(false)}>
            Cancelar
          </Button>
          <Button
            disabled={busy}
            onClick={() => void handleConfirmReset()}
            className="border border-[var(--danger-text)]/40 bg-[var(--danger-bg)] text-[var(--danger-text)] hover:bg-[var(--danger-text)]/20"
          >
            Confirmar reset
          </Button>
        </div>
      </Modal>
    </div>
  );
}
