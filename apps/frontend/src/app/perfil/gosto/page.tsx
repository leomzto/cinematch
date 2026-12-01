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

const DIMENSION_LABELS: Record<string, string> = {
  GENRE: 'Gêneros',
  PERSON: 'Atores, diretores e criadores',
  FRANCHISE: 'Franquias',
  KEYWORD: 'Palavras-chave e temas',
  DECADE: 'Décadas',
  ERA: 'Eras',
  TYPE: 'Tipo de conteúdo',
  LANGUAGE: 'Idiomas',
  COUNTRY: 'Países',
  STYLE: 'Estilo',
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

  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Create Profile modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newKind, setNewKind] = useState<TasteProfileKind>('CLUSTER');
  const [newActivate, setNewActivate] = useState(true);

  // Reset confirmation modal
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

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

  const groupedWeights = useMemo(() => {
    const map = new Map<string, TasteWeightDto[]>();
    for (const w of activeProfile?.weights ?? []) {
      const list = map.get(w.dimension) ?? [];
      list.push(w);
      map.set(w.dimension, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => Math.abs(b.effectiveWeight) - Math.abs(a.effectiveWeight));
    }
    return Array.from(map.entries());
  }, [activeProfile]);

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

  return (
    <div className="space-y-8">
      <header className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="eyebrow">Personalização SMART</p>
          <h1 className="font-display mt-1 text-3xl font-semibold tracking-[-0.015em] text-[var(--text)] sm:text-4xl">
            Perfil de Gosto
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Controle seus perfis de gosto, pause ou reinicie o aprendizado automático e ajuste
            pesos manuais por dimensão.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/recomendacoes"
            className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm font-medium text-[var(--text)] hover:border-[var(--gold)]/60"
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
        </div>
      </header>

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
                        onClick={() => void handleDeleteProfile(profile)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] text-[var(--text-muted)] hover:border-rose-500/50 hover:text-[var(--danger-text)] disabled:opacity-50"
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
                      Pesos por dimensão
                    </h3>
                    <p className="text-xs text-[var(--text-muted)]">
                      Ajuste o controle deslizante para definir um peso manual (substitui o peso
                      aprendido) ou limpe o ajuste manual para voltar ao aprendizado automático.
                    </p>
                  </div>
                  {dirtyCount > 0 ? (
                    <Button disabled={busy} onClick={() => void handleSaveWeights()}>
                      <Save className="h-4 w-4" aria-hidden="true" />
                      Salvar pesos ({dirtyCount})
                    </Button>
                  ) : null}
                </div>

                {groupedWeights.length === 0 ? (
                  <Card className="py-10 text-center text-sm text-[var(--text-muted)]">
                    Nenhum peso registrado ainda neste perfil. Clique em &ldquo;Recalcular com
                    histórico&rdquo; ou interaja com títulos em Descoberta e Biblioteca.
                  </Card>
                ) : (
                  <div className="space-y-4">
                    {groupedWeights.map(([dimension, weights]) => (
                      <Card key={dimension} className="space-y-4 p-4 sm:p-5">
                        <h4 className="text-sm font-bold uppercase tracking-wider text-[var(--primary)]">
                          {DIMENSION_LABELS[dimension] ?? dimension}
                        </h4>

                        <div className="divide-y divide-[var(--border)]">
                          {weights.map((w) => {
                            const key = makeWeightKey(w.dimension, w.refKey);
                            const draftManual =
                              key in manualDrafts ? manualDrafts[key] : w.manualWeight;
                            const isManual = draftManual !== null && draftManual !== undefined;
                            const sliderValue = isManual ? draftManual : w.learnedWeight;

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
                                  <p className="text-xs text-[var(--text-muted)]">
                                    Aprendido: <strong>{w.learnedWeight.toFixed(1)}</strong> •
                                    Efetivo:{' '}
                                    <strong>
                                      {(isManual ? draftManual : w.effectiveWeight).toFixed(1)}
                                    </strong>
                                  </p>
                                </div>

                                <div className="flex flex-wrap items-center gap-3">
                                  <input
                                    type="range"
                                    min={-10}
                                    max={10}
                                    step={0.5}
                                    aria-label={`Peso manual de ${w.label}`}
                                    value={Math.max(-10, Math.min(10, sliderValue))}
                                    onChange={(e) =>
                                      handleChangeWeight(w, Number(e.target.value))
                                    }
                                    className="w-36 accent-[var(--primary)]"
                                  />
                                  <input
                                    type="number"
                                    min={-10}
                                    max={10}
                                    step={0.5}
                                    aria-label={`Valor numérico de ${w.label}`}
                                    value={isManual ? draftManual : ''}
                                    placeholder={w.learnedWeight.toFixed(1)}
                                    onChange={(e) => {
                                      const raw = e.target.value.trim();
                                      handleChangeWeight(w, raw === '' ? null : Number(raw));
                                    }}
                                    className="w-20 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-right text-xs text-[var(--text)]"
                                  />
                                  {isManual ? (
                                    <button
                                      type="button"
                                      onClick={() => handleChangeWeight(w, null)}
                                      className="rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs text-[var(--text-muted)] hover:text-[var(--text)]"
                                    >
                                      Limpar manual
                                    </button>
                                  ) : null}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </Card>
                    ))}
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
                                  {entry.label}: {entry.weight >= 0 ? '+' : ''}
                                  {entry.weight.toFixed(1)}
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
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--text)]"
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
            className="bg-rose-600 text-white hover:bg-rose-500"
          >
            Confirmar reset
          </Button>
        </div>
      </Modal>
    </div>
  );
}
