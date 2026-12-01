'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bell, ChevronDown, ChevronUp, KeyRound, ShieldAlert, Sliders, Trash2, Tv, User } from 'lucide-react';
import { BR_AGE_SCALE, formatBrAgeLabel } from '@cinematch/shared';
import { SmartModeControl } from '@/components/smart/SmartModeControl';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { StatusIndicator } from '@/components/ui/StatusIndicator';
import { Switch } from '@/components/ui/Switch';
import { TimezoneSelect } from '@/components/ui/TimezoneSelect';
import { useAuth } from '@/context/AuthContext';
import { partitionStreamingProviders } from '@/lib/streaming-providers';
import {
  ApiError,
  changePassword,
  deleteBlock,
  getGenres,
  getProviders,
  getSettings,
  updateGenrePreferences,
  updateNotificationPreferences,
  updateSettings,
  updateStreamingProviders,
} from '@/lib/api';
import type {
  BlockedEntityDto,
  ContentMix,
  GenreDto,
  GenrePreferenceMode,
  NotificationCategory,
  NotificationFrequency,
  NotificationPreferenceDto,
  StreamingProviderDto,
  ThemeMode,
  UserSettingsDto,
  ViewMode,
} from '@/lib/types';

const NOTIFICATION_LABELS: Record<NotificationCategory, string> = {
  NEW_EPISODE: 'Novos episódios',
  NEW_SEASON: 'Novas temporadas',
  RECOMMENDATION: 'Novas recomendações',
  UPCOMING_RELEASE: 'Próximos lançamentos',
  COOP: 'Modo Coop',
  SYSTEM: 'Avisos do sistema',
};

const ALL_NOTIFICATION_CATEGORIES: NotificationCategory[] = [
  'NEW_EPISODE',
  'NEW_SEASON',
  'RECOMMENDATION',
  'UPCOMING_RELEASE',
  'COOP',
  'SYSTEM',
];

function getBlockLabel(block: BlockedEntityDto): string {
  if (block.target === 'CONTENT') {
    return block.content?.title || block.content?.originalTitle || `Conteúdo #${block.contentId}`;
  }
  if (block.target === 'PERSON') {
    return block.person?.name || `Pessoa #${block.personId}`;
  }
  return block.franchise?.name || `Franquia #${block.franchiseId}`;
}

export default function ConfiguracoesPage() {
  const router = useRouter();
  const {
    user,
    isAuthenticated,
    isLoading: authLoading,
    updateProfile,
    deleteAccount,
    applyTheme,
    setSettingsState,
  } = useAuth();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Profile form
  const [displayName, setDisplayName] = useState('');
  const [timeZone, setTimeZone] = useState('America/Sao_Paulo');
  const [savingProfile, setSavingProfile] = useState(false);

  // Change password form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  // Settings state
  const [form, setForm] = useState<UserSettingsDto | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);

  // Genres & Providers & Notifications & Blocks
  const [genres, setGenres] = useState<GenreDto[]>([]);
  const [providers, setProviders] = useState<StreamingProviderDto[]>([]);
  const [genreModes, setGenreModes] = useState<Record<number, GenrePreferenceMode | 'NEUTRAL'>>({});
  const [selectedProviderIds, setSelectedProviderIds] = useState<number[]>([]);
  const [notifications, setNotifications] = useState<NotificationPreferenceDto[]>([]);
  const [blocks, setBlocks] = useState<BlockedEntityDto[]>([]);

  const [savingGenres, setSavingGenres] = useState(false);
  const [savingProviders, setSavingProviders] = useState(false);
  const [showAllProviders, setShowAllProviders] = useState(false);
  const [savingNotifications, setSavingNotifications] = useState(false);

  const { featured: featuredProviders, others: otherProviders } = useMemo(
    () => partitionStreamingProviders(providers),
    [providers],
  );

  // LGPD delete account modal
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  const loadAll = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    setError(null);
    try {
      const [loadedSettings, genreList, providerList] = await Promise.all([
        getSettings(),
        getGenres().catch(() => []),
        getProviders().catch(() => []),
      ]);

      setForm(loadedSettings);
      setSettingsState(loadedSettings);
      setGenres(genreList);
      setProviders(providerList);

      const gMap: Record<number, GenrePreferenceMode | 'NEUTRAL'> = {};
      for (const pref of loadedSettings.genrePreferences ?? []) {
        gMap[pref.genreId] = pref.mode;
      }
      setGenreModes(gMap);

      setSelectedProviderIds(
        (loadedSettings.streamingProviders ?? []).map((p) => p.providerId),
      );

      const notifMap = new Map(
        (loadedSettings.notificationPreferences ?? []).map((n) => [n.category, n]),
      );
      setNotifications(
        ALL_NOTIFICATION_CATEGORIES.map(
          (category) =>
            notifMap.get(category) ?? {
              category,
              enabled: false,
              frequency: 'INSTANT',
            },
        ),
      );

      setBlocks(loadedSettings.blockedEntities ?? []);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível carregar suas configurações.',
      );
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, setSettingsState]);

  const hasInitialLoadedRef = useRef(false);

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName ?? '');
      setTimeZone(user.timeZone || 'America/Sao_Paulo');
    }
  }, [user]);

  useEffect(() => {
    if (authLoading) return;
    if (!isAuthenticated) {
      hasInitialLoadedRef.current = false;
      setLoading(false);
      return;
    }
    if (hasInitialLoadedRef.current) return;
    hasInitialLoadedRef.current = true;
    void loadAll();
  }, [isAuthenticated, authLoading, loadAll]);

  async function handleChangePassword(event: React.FormEvent) {
    event.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (!currentPassword) {
      setPasswordError('Informe sua senha atual.');
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError('A nova senha deve ter pelo menos 8 caracteres.');
      return;
    }
    if (newPassword.length > 128) {
      setPasswordError('A nova senha pode ter no máximo 128 caracteres.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError('A confirmação da nova senha não confere.');
      return;
    }

    setChangingPassword(true);
    try {
      await changePassword({
        currentPassword,
        newPassword,
        confirmPassword: confirmNewPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPasswordSuccess('Senha alterada com sucesso. Outras sessões ativas foram encerradas.');
    } catch (err) {
      setPasswordError(
        err instanceof ApiError ? err.message : 'Não foi possível alterar a senha.',
      );
    } finally {
      setChangingPassword(false);
    }
  }

  async function handleSaveProfile(event: React.FormEvent) {
    event.preventDefault();
    setSavingProfile(true);
    setError(null);
    setFeedback(null);
    try {
      await updateProfile({
        displayName: displayName.trim() || null,
        timeZone: timeZone.trim() || 'America/Sao_Paulo',
      });
      setFeedback('Perfil atualizado com sucesso.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar perfil.');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleSaveSettings(event: React.FormEvent) {
    event.preventDefault();
    if (!form) return;
    setSavingSettings(true);
    setError(null);
    setFeedback(null);
    try {
      const updated = await updateSettings({
        theme: form.theme,
        listViewMode: form.listViewMode,
        searchViewMode: form.searchViewMode,
        collectionViewMode: form.collectionViewMode,
        smartEnabled: form.smartEnabled,
        learningEnabled: form.learningEnabled,
        personalizationLevel: form.personalizationLevel,
        promptRatingAfterWatched: form.promptRatingAfterWatched,
        smartCollectionsAutomation: form.smartCollectionsAutomation,
        strictSpoilerProtection: form.strictSpoilerProtection,
        skipReappearDays: Math.max(1, Number(form.skipReappearDays) || 7),
        abandonAfterDays:
          form.abandonAfterDays === null ? null : Math.max(1, Number(form.abandonAfterDays) || 90),
        maxCertificationMovie: form.maxCertificationMovie,
        maxCertificationSeries: form.maxCertificationSeries,
        contentMix: form.contentMix,
        moviePopularity: form.moviePopularity,
        seriesPopularity: form.seriesPopularity,
        eraPreference: form.eraPreference,
        boldness: form.boldness,
        externalRatingInfluence: form.externalRatingInfluence,
      });
      const merged: UserSettingsDto = {
        ...form,
        ...updated,
        genrePreferences: updated.genrePreferences ?? form.genrePreferences,
        streamingProviders: updated.streamingProviders ?? form.streamingProviders,
        notificationPreferences: updated.notificationPreferences ?? form.notificationPreferences,
        blockedEntities: updated.blockedEntities ?? form.blockedEntities,
      };
      setForm(merged);
      setSettingsState(merged);
      applyTheme(merged.theme);
      setFeedback('Preferências gerais salvas com sucesso.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar preferências.');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSaveGenres() {
    setSavingGenres(true);
    setError(null);
    setFeedback(null);
    try {
      const preferences = Object.entries(genreModes)
        .filter(([, mode]) => mode === 'EXPLORE' || mode === 'AVOID')
        .map(([genreId, mode]) => ({
          genreId: Number(genreId),
          mode: mode as GenrePreferenceMode,
        }));
      await updateGenrePreferences(preferences);
      setFeedback('Preferências de gêneros salvas.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar gêneros.');
    } finally {
      setSavingGenres(false);
    }
  }

  async function handleSaveProviders() {
    setSavingProviders(true);
    setError(null);
    setFeedback(null);
    try {
      await updateStreamingProviders(selectedProviderIds);
      setFeedback('Provedores de streaming atualizados.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar provedores.');
    } finally {
      setSavingProviders(false);
    }
  }

  async function handleSaveNotifications() {
    setSavingNotifications(true);
    setError(null);
    setFeedback(null);
    try {
      await updateNotificationPreferences(notifications);
      setFeedback('Preferências de notificações salvas.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar notificações.');
    } finally {
      setSavingNotifications(false);
    }
  }

  async function handleUnblock(blockId: string) {
    setError(null);
    setFeedback(null);
    try {
      await deleteBlock(blockId);
      setBlocks((prev) => prev.filter((b) => b.id !== blockId));
      setFeedback('Bloqueio removido.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível remover o bloqueio.');
    }
  }

  async function handleConfirmDeleteAccount() {
    if (deleteConfirmText.trim().toUpperCase() !== 'EXCLUIR') return;
    setDeletingAccount(true);
    setError(null);
    try {
      await deleteAccount();
      setDeleteModalOpen(false);
      router.push('/');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível excluir a conta.');
      setDeletingAccount(false);
    }
  }

  if (authLoading || loading) {
    return (
      <Card className="py-12 text-center text-sm text-[var(--text-muted)]">
        Carregando configurações...
      </Card>
    );
  }

  if (!isAuthenticated || !user) {
    return (
      <Card className="mx-auto max-w-lg space-y-4 text-center">
        <h1 className="text-2xl font-bold text-[var(--text)]">Entre para gerenciar configurações</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Ajuste tema, classificação indicativa, serviços de streaming, bloqueios e dados LGPD.
        </p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <Link
            href="/login"
            className="rounded-xl bg-[var(--primary)] px-5 py-2.5 text-sm font-semibold text-[var(--primary-foreground)]"
          >
            Entrar
          </Link>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-[var(--text)] sm:text-3xl">Configurações</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Personalize seu perfil, aparência, classificação indicativa, recomendações e privacidade.
        </p>
      </div>

      {error ? <AlertBanner variant="error" message={error} /> : null}
      {feedback ? <AlertBanner variant="success" message={feedback} /> : null}

      {/* Profile */}
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <User className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
            <h2 className="text-lg font-bold text-[var(--text)]">Perfil da conta</h2>
          </div>
          <StatusIndicator active={false} label="E-mail imutável" tone="muted" />
        </div>

        <form onSubmit={(event) => void handleSaveProfile(event)} className="grid gap-4 sm:grid-cols-2">
          <Input
            label="E-mail"
            name="email"
            value={user.email}
            disabled
            hint="O e-mail da conta é permanente e não pode ser alterado."
          />
          <Input
            label="Nome de exibição"
            name="displayName"
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            placeholder="Seu nome no CineMatch"
          />
          <TimezoneSelect
            label="Fuso horário"
            value={timeZone}
            onChange={setTimeZone}
          />
          <div className="flex items-end">
            <Button type="submit" disabled={savingProfile}>
              {savingProfile ? 'Salvando...' : 'Salvar perfil'}
            </Button>
          </div>
        </form>
      </Card>

      {/* Change Password */}
      <Card className="space-y-4">
        <div className="flex items-center gap-2">
          <KeyRound className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
          <div>
            <h2 className="text-lg font-bold text-[var(--text)]">Alterar senha</h2>
            <p className="text-xs text-[var(--text-muted)]">
              Ao atualizar sua senha, outras sessões ativas serão encerradas automaticamente.
            </p>
          </div>
        </div>

        <form onSubmit={(event) => void handleChangePassword(event)} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <PasswordInput
              label="Senha atual"
              name="currentPassword"
              autoComplete="current-password"
              placeholder="Sua senha atual"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              disabled={changingPassword}
              required
            />
            <PasswordInput
              label="Nova senha"
              name="newPassword"
              autoComplete="new-password"
              placeholder="Mínimo de 8 caracteres"
              hint="Entre 8 e 128 caracteres."
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              disabled={changingPassword}
              required
            />
            <PasswordInput
              label="Confirmar nova senha"
              name="confirmNewPassword"
              autoComplete="new-password"
              placeholder="Repita a nova senha"
              value={confirmNewPassword}
              onChange={(event) => setConfirmNewPassword(event.target.value)}
              disabled={changingPassword}
              required
            />
          </div>

          {passwordError ? <AlertBanner variant="error" message={passwordError} /> : null}
          {passwordSuccess ? <AlertBanner variant="success" message={passwordSuccess} /> : null}

          <div className="flex justify-end">
            <Button type="submit" variant="secondary" disabled={changingPassword}>
              {changingPassword ? 'Alterando senha...' : 'Alterar senha'}
            </Button>
          </div>
        </form>
      </Card>

      {/* General Settings */}
      {form ? (
        <form onSubmit={(event) => void handleSaveSettings(event)} className="space-y-6">
          <Card className="space-y-5">
            <div className="flex items-center gap-2">
              <Sliders className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
              <h2 className="text-lg font-bold text-[var(--text)]">
                Aparência, classificação BR e regras de descoberta
              </h2>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1.5">
                <label htmlFor="cfg-theme" className="block text-sm font-medium text-[var(--text)]">
                  Tema da interface
                </label>
                <select
                  id="cfg-theme"
                  value={form.theme}
                  onChange={(event) => {
                    const nextTheme = event.target.value as ThemeMode;
                    setForm({ ...form, theme: nextTheme });
                    applyTheme(nextTheme);
                  }}
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--text)]"
                >
                  <option value="SYSTEM">Automático (Sistema)</option>
                  <option value="DARK">Escuro (Cinema)</option>
                  <option value="LIGHT">Claro</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="cfg-list-view" className="block text-sm font-medium text-[var(--text)]">
                  Visualização padrão de Minha Biblioteca
                </label>
                <select
                  id="cfg-list-view"
                  value={form.listViewMode}
                  onChange={(event) => setForm({ ...form, listViewMode: event.target.value as ViewMode })}
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--text)]"
                >
                  <option value="GRID">Grade</option>
                  <option value="LIST">Lista</option>
                </select>
              </div>

              {/* N7/S3: BR Age limits */}
              <div className="space-y-1.5">
                <label htmlFor="cfg-max-movie" className="block text-sm font-medium text-[var(--text)]">
                  Classificação máxima — Filmes (BR)
                </label>
                <select
                  id="cfg-max-movie"
                  value={form.maxCertificationMovie === null ? 'NULL' : String(form.maxCertificationMovie)}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      maxCertificationMovie:
                        event.target.value === 'NULL' ? null : Number(event.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--text)]"
                >
                  <option value="NULL">Sem limite (mostrar inclusive N/I)</option>
                  {BR_AGE_SCALE.map((age) => (
                    <option key={age} value={String(age)}>
                      {formatBrAgeLabel(age)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="cfg-max-series" className="block text-sm font-medium text-[var(--text)]">
                  Classificação máxima — Séries (BR)
                </label>
                <select
                  id="cfg-max-series"
                  value={form.maxCertificationSeries === null ? 'NULL' : String(form.maxCertificationSeries)}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      maxCertificationSeries:
                        event.target.value === 'NULL' ? null : Number(event.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--text)]"
                >
                  <option value="NULL">Sem limite (mostrar inclusive N/I)</option>
                  {BR_AGE_SCALE.map((age) => (
                    <option key={age} value={String(age)}>
                      {formatBrAgeLabel(age)}
                    </option>
                  ))}
                </select>
              </div>

              <Input
                label="Dias para reaparecer títulos pulados"
                name="skipReappearDays"
                type="number"
                min={1}
                value={String(form.skipReappearDays)}
                onChange={(event) =>
                  setForm({ ...form, skipReappearDays: Number(event.target.value) || 1 })
                }
              />

              <div className="space-y-1.5">
                <label htmlFor="cfg-mix" className="block text-sm font-medium text-[var(--text)]">
                  Mix de conteúdo
                </label>
                <select
                  id="cfg-mix"
                  value={form.contentMix}
                  onChange={(event) =>
                    setForm({ ...form, contentMix: event.target.value as ContentMix })
                  }
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--text)]"
                >
                  <option value="BALANCED">Equilibrado</option>
                  <option value="PRIORITIZE_MOVIES">Priorizar filmes</option>
                  <option value="PRIORITIZE_SERIES">Priorizar séries</option>
                </select>
              </div>

              <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <label htmlFor="cfg-abandon" className="text-sm font-medium text-[var(--text)]">
                        Controlar séries inativas
                      </label>
                      <StatusIndicator
                        active={form.abandonAfterDays !== null}
                        activeLabel="Monitoramento ativo"
                        inactiveLabel="Desativado"
                      />
                    </div>
                    <p className="text-xs text-[var(--text-muted)]">
                      Define após quantos dias sem interação uma série passa a ser considerada abandonada.
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <input
                      id="cfg-abandon"
                      type="number"
                      min={1}
                      aria-label="Dias para considerar série abandonada"
                      disabled={form.abandonAfterDays === null}
                      value={form.abandonAfterDays === null ? '' : String(form.abandonAfterDays)}
                      placeholder="Desativado"
                      onChange={(event) =>
                        setForm({
                          ...form,
                          abandonAfterDays: Math.max(1, Number(event.target.value) || 90),
                        })
                      }
                      className="w-28 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text)] disabled:opacity-50"
                    />
                    <Switch
                      checked={form.abandonAfterDays !== null}
                      ariaLabel="Controlar séries inativas"
                      onChange={(checked) =>
                        setForm({
                          ...form,
                          abandonAfterDays: checked ? 90 : null,
                        })
                      }
                    />
                  </div>
                </div>
              </div>
            </div>

            <SmartModeControl
              enabled={form.smartEnabled}
              onToggle={(next) => setForm((prev) => (prev ? { ...prev, smartEnabled: next } : prev))}
              settings={form}
              onUpdateSmartSettings={(patch) =>
                setForm((prev) => (prev ? { ...prev, ...patch } : prev))
              }
              showFooterLinks={false}
            />

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5">
                <div className="space-y-1">
                  <p className="text-sm font-medium text-[var(--text)]">
                    Perguntar nota em baldes após marcar como assistido
                  </p>
                  <StatusIndicator
                    active={form.promptRatingAfterWatched}
                    activeLabel="Ativado"
                    inactiveLabel="Desativado"
                  />
                </div>
                <Switch
                  checked={form.promptRatingAfterWatched}
                  ariaLabel="Perguntar nota em baldes após marcar como assistido"
                  onChange={(checked) =>
                    setForm({ ...form, promptRatingAfterWatched: checked })
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5">
                <div className="space-y-1">
                  <p className="text-sm font-medium text-[var(--text)]">
                    Proteção reforçada contra spoilers
                  </p>
                  <StatusIndicator
                    active={form.strictSpoilerProtection}
                    activeLabel="Protegido"
                    inactiveLabel="Desativado"
                  />
                </div>
                <Switch
                  checked={form.strictSpoilerProtection}
                  ariaLabel="Proteção reforçada contra spoilers"
                  onChange={(checked) =>
                    setForm({ ...form, strictSpoilerProtection: checked })
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5">
                <div className="space-y-1">
                  <p className="text-sm font-medium text-[var(--text)]">
                    Automação de coleções inteligentes
                  </p>
                  <StatusIndicator
                    active={form.smartCollectionsAutomation}
                    activeLabel="Ativa"
                    inactiveLabel="Desativada"
                  />
                </div>
                <Switch
                  checked={form.smartCollectionsAutomation}
                  ariaLabel="Automação de coleções inteligentes"
                  onChange={(checked) =>
                    setForm({ ...form, smartCollectionsAutomation: checked })
                  }
                />
              </div>
            </div>

            <div className="flex justify-end">
              <Button type="submit" disabled={savingSettings}>
                {savingSettings ? 'Salvando...' : 'Salvar preferências gerais'}
              </Button>
            </div>
          </Card>
        </form>
      ) : null}

      {/* Genre Preferences */}
      {genres.length > 0 ? (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-[var(--text)]">Preferências de gêneros</h2>
              <p className="text-xs text-[var(--text-muted)]">
                Defina gêneros para explorar mais ou evitar nas recomendações (não é bloqueio rígido).
              </p>
            </div>
            <Button
              variant="secondary"
              disabled={savingGenres}
              onClick={() => void handleSaveGenres()}
            >
              {savingGenres ? 'Salvando...' : 'Salvar gêneros'}
            </Button>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {genres.map((genre) => {
              const mode = genreModes[genre.id] ?? 'NEUTRAL';
              return (
                <div
                  key={genre.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2"
                >
                  <span className="truncate text-sm text-[var(--text)]">{genre.name}</span>
                  <select
                    aria-label={`Preferência para ${genre.name}`}
                    value={mode}
                    onChange={(event) =>
                      setGenreModes((prev) => ({
                        ...prev,
                        [genre.id]: event.target.value as GenrePreferenceMode | 'NEUTRAL',
                      }))
                    }
                    className="rounded-lg border border-[var(--border)] bg-[var(--bg-elevated)] px-2 py-1 text-xs text-[var(--text)]"
                  >
                    <option value="NEUTRAL">Neutro</option>
                    <option value="EXPLORE">Explorar</option>
                    <option value="AVOID">Evitar</option>
                  </select>
                </div>
              );
            })}
          </div>
        </Card>
      ) : null}

      {/* Streaming Providers */}
      {providers.length > 0 ? (() => {
        const selectedOthers = otherProviders.filter((p) =>
          selectedProviderIds.includes(p.id),
        );
        const visibleProviders = showAllProviders
          ? [...featuredProviders, ...otherProviders]
          : [...featuredProviders, ...selectedOthers];
        const hiddenCount = otherProviders.length - selectedOthers.length;

        return (
          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Tv className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
                <div>
                  <h2 className="text-lg font-bold text-[var(--text)]">Meus streamings</h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    Selecione os serviços que você assina para priorizar títulos disponíveis.
                  </p>
                </div>
              </div>
              <Button
                variant="secondary"
                disabled={savingProviders}
                onClick={() => void handleSaveProviders()}
              >
                {savingProviders ? 'Salvando...' : 'Salvar streamings'}
              </Button>
            </div>

            <div className="flex flex-wrap gap-2">
              {visibleProviders.map((provider) => {
                const checked = selectedProviderIds.includes(provider.id);
                return (
                  <button
                    key={provider.id}
                    type="button"
                    aria-pressed={checked}
                    onClick={() =>
                      setSelectedProviderIds((prev) =>
                        checked ? prev.filter((id) => id !== provider.id) : [...prev, provider.id],
                      )
                    }
                    className={`rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                      checked
                        ? 'border-[var(--primary)] bg-[var(--primary)]/20 text-[var(--primary)]'
                        : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {provider.name}
                  </button>
                );
              })}
            </div>

            {otherProviders.length > 0 && (showAllProviders || hiddenCount > 0) ? (
              <div className="pt-1">
                <button
                  type="button"
                  aria-expanded={showAllProviders}
                  onClick={() => setShowAllProviders((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-1.5 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--primary)]/60"
                >
                  {showAllProviders ? (
                    <>
                      <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Ver menos</span>
                    </>
                  ) : (
                    <>
                      <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Ver mais (+{hiddenCount})</span>
                    </>
                  )}
                </button>
              </div>
            ) : null}
          </Card>
        );
      })() : null}

      {/* Notifications */}
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bell className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
            <div>
              <h2 className="text-lg font-bold text-[var(--text)]">Notificações</h2>
              <p className="text-xs text-[var(--text-muted)]">
                Nenhuma categoria opcional é ativada sem sua escolha (padrão desligado).
              </p>
            </div>
          </div>
          <Button
            variant="secondary"
            disabled={savingNotifications}
            onClick={() => void handleSaveNotifications()}
          >
            {savingNotifications ? 'Salvando...' : 'Salvar notificações'}
          </Button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {notifications.map((pref) => (
            <div
              key={pref.category}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5"
            >
              <div className="flex items-center gap-3">
                <Switch
                  checked={pref.enabled}
                  size="sm"
                  ariaLabel={`Ativar ${NOTIFICATION_LABELS[pref.category]}`}
                  onChange={(checked) =>
                    setNotifications((prev) =>
                      prev.map((row) =>
                        row.category === pref.category ? { ...row, enabled: checked } : row,
                      ),
                    )
                  }
                />
                <div className="space-y-0.5">
                  <span className="block text-sm font-medium text-[var(--text)]">
                    {NOTIFICATION_LABELS[pref.category]}
                  </span>
                  <StatusIndicator
                    active={pref.enabled}
                    activeLabel="Ativa"
                    inactiveLabel="Desativada"
                  />
                </div>
              </div>

              <select
                aria-label={`Frequência de ${NOTIFICATION_LABELS[pref.category]}`}
                value={pref.frequency}
                disabled={!pref.enabled}
                onChange={(event) =>
                  setNotifications((prev) =>
                    prev.map((row) =>
                      row.category === pref.category
                        ? { ...row, frequency: event.target.value as NotificationFrequency }
                        : row,
                    ),
                  )
                }
                className="rounded-lg border border-[var(--border)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--text)] disabled:opacity-50"
              >
                <option value="INSTANT">Imediata</option>
                <option value="DAILY">Diária</option>
                <option value="WEEKLY">Semanal</option>
                <option value="OFF">Desativada</option>
              </select>
            </div>
          ))}
        </div>
      </Card>

      {/* Blocked Entities */}
      <Card className="space-y-4">
        <h2 className="text-lg font-bold text-[var(--text)]">Itens bloqueados</h2>
        {blocks.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)]">
            Você não possui conteúdos, pessoas ou franquias bloqueados.
          </p>
        ) : (
          <ul className="space-y-2">
            {blocks.map((block) => (
              <li
                key={block.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5"
              >
                <div className="flex items-center gap-2.5">
                  <Badge>{block.target}</Badge>
                  <span className="text-sm font-medium text-[var(--text)]">
                    {getBlockLabel(block)}
                  </span>
                </div>
                <Button
                  variant="ghost"
                  onClick={() => void handleUnblock(block.id)}
                  className="px-2.5 py-1 text-xs text-[var(--danger-text)]"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Desbloquear
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* LGPD Account Deletion */}
      <Card className="space-y-4 border-rose-500/40">
        <div className="flex items-center gap-2 text-[var(--danger-text)]">
          <ShieldAlert className="h-5 w-5" aria-hidden="true" />
          <h2 className="text-lg font-bold">Privacidade e exclusão de conta (LGPD)</h2>
        </div>
        <p className="text-sm text-[var(--text-muted)]">
          Você pode excluir permanentemente sua conta e todos os seus dados pessoais (listas,
          avaliações, sessões, histórico, configurações e tokens), preservando apenas o catálogo
          global compartilhado.
        </p>
        <div>
          <Button
            variant="secondary"
            onClick={() => {
              setDeleteConfirmText('');
              setDeleteModalOpen(true);
            }}
            className="border-rose-500/50 text-[var(--danger-text)] hover:bg-[var(--danger-bg)]"
          >
            Excluir minha conta permanentemente
          </Button>
        </div>
      </Card>

      <Modal
        open={deleteModalOpen}
        onClose={() => setDeleteModalOpen(false)}
        title="Confirmar exclusão permanente da conta"
        description="Esta ação é irreversível e removerá todos os seus dados individuais (LGPD)."
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--text-muted)]">
            Para confirmar, digite <strong className="text-[var(--text)]">EXCLUIR</strong> abaixo:
          </p>
          <Input
            label="Confirmação"
            name="deleteConfirm"
            value={deleteConfirmText}
            onChange={(event) => setDeleteConfirmText(event.target.value)}
            placeholder="EXCLUIR"
          />
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              onClick={() => setDeleteModalOpen(false)}
              disabled={deletingAccount}
            >
              Cancelar
            </Button>
            <Button
              variant="primary"
              disabled={deletingAccount || deleteConfirmText.trim().toUpperCase() !== 'EXCLUIR'}
              onClick={() => void handleConfirmDeleteAccount()}
            >
              {deletingAccount ? 'Excluindo...' : 'Confirmar exclusão'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
