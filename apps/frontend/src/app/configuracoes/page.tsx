'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bell, Camera, Check, ChevronDown, ChevronUp, Clapperboard, ImagePlus, Loader2, Mail, ShieldAlert, Sliders, Sparkles, Trash2, Tv, User } from 'lucide-react';
import { BR_AGE_SCALE, formatBrAgeLabel } from '@cinematch/shared';
import { AvatarPickerModal } from '@/components/profile/AvatarPickerModal';
import { CoverPickerModal, type CoverPickerSavePayload } from '@/components/profile/CoverPickerModal';
import { LinkedAccountsSection } from '@/components/settings/LinkedAccountsSection';
import { SmartModeControl } from '@/components/smart/SmartModeControl';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusIndicator } from '@/components/ui/StatusIndicator';
import { Switch } from '@/components/ui/Switch';
import { TimezoneSelect } from '@/components/ui/TimezoneSelect';
import { useAuth } from '@/context/AuthContext';
import { resolveAvatarUrl } from '@/lib/native-avatars';
import { partitionStreamingProviders } from '@/lib/streaming-providers';
import {
  ApiError,
  deleteBlock,
  disconnectTrakt,
  getGenres,
  getProviderLogoUrl,
  getProviders,
  getSettings,
  getTraktConnectUrl,
  getTraktStatus,
  importTraktHistory,
  updateGenrePreferences,
  updateNotificationPreferences,
  updateSettings,
  updateStreamingProviders,
} from '@/lib/api';
import type {
  BlockedEntityDto,
  GenreDto,
  GenrePreferenceMode,
  NotificationCategory,
  NotificationFrequency,
  NotificationPreferenceDto,
  StreamingProviderDto,
  ThemeMode,
  TraktConnectionStatusDto,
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
  const [autoSaveStatus, setAutoSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  const settingsTimerRef = useRef<number | null>(null);
  const profileTimerRef = useRef<number | null>(null);
  const genresTimerRef = useRef<number | null>(null);
  const providersTimerRef = useRef<number | null>(null);
  const notificationsTimerRef = useRef<number | null>(null);
  const statusClearTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (settingsTimerRef.current) window.clearTimeout(settingsTimerRef.current);
      if (profileTimerRef.current) window.clearTimeout(profileTimerRef.current);
      if (genresTimerRef.current) window.clearTimeout(genresTimerRef.current);
      if (providersTimerRef.current) window.clearTimeout(providersTimerRef.current);
      if (notificationsTimerRef.current) window.clearTimeout(notificationsTimerRef.current);
      if (statusClearTimerRef.current) window.clearTimeout(statusClearTimerRef.current);
    };
  }, []);

  function markAutoSaving() {
    if (statusClearTimerRef.current) window.clearTimeout(statusClearTimerRef.current);
    setAutoSaveStatus('saving');
    setError(null);
  }

  function markAutoSaved() {
    setAutoSaveStatus('saved');
    if (statusClearTimerRef.current) window.clearTimeout(statusClearTimerRef.current);
    statusClearTimerRef.current = window.setTimeout(() => {
      setAutoSaveStatus('idle');
    }, 2500);
  }

  // Profile form & pickers
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [timeZone, setTimeZone] = useState('America/Sao_Paulo');
  const [emailNotificationsEnabled, setEmailNotificationsEnabled] = useState(true);
  const [savingMedia, setSavingMedia] = useState<'avatar' | 'cover' | null>(null);
  const [avatarModalOpen, setAvatarModalOpen] = useState(false);
  const [coverModalOpen, setCoverModalOpen] = useState(false);

  async function handleSelectAvatar(avatarUrl: string | null) {
    setError(null);
    setFeedback(null);
    setSavingMedia('avatar');
    markAutoSaving();
    try {
      await updateProfile({ avatarUrl });
      setFeedback(avatarUrl ? 'Foto de perfil atualizada.' : 'Foto de perfil removida.');
      markAutoSaved();
    } catch (err) {
      setAutoSaveStatus('error');
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível atualizar a foto de perfil.',
      );
      throw err;
    } finally {
      setSavingMedia(null);
    }
  }

  async function handleSelectCover(payload: CoverPickerSavePayload) {
    setError(null);
    setFeedback(null);
    setSavingMedia('cover');
    markAutoSaving();
    try {
      await updateProfile({
        coverUrl: payload.coverUrl,
        coverPositionX: payload.coverPositionX,
        coverPositionY: payload.coverPositionY,
      });
      setFeedback(
        payload.coverUrl ? 'Capa e enquadramento atualizados.' : 'Capa do perfil removida.',
      );
      markAutoSaved();
    } catch (err) {
      setAutoSaveStatus('error');
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível atualizar a capa do perfil.',
      );
      throw err;
    } finally {
      setSavingMedia(null);
    }
  }

  // Settings state
  const [form, setForm] = useState<UserSettingsDto | null>(null);

  // Genres & Providers & Notifications & Blocks
  const [genres, setGenres] = useState<GenreDto[]>([]);
  const [providers, setProviders] = useState<StreamingProviderDto[]>([]);
  const [genreModes, setGenreModes] = useState<Record<number, GenrePreferenceMode | 'NEUTRAL'>>({});
  const [selectedProviderIds, setSelectedProviderIds] = useState<number[]>([]);
  const [notifications, setNotifications] = useState<NotificationPreferenceDto[]>([]);
  const [blocks, setBlocks] = useState<BlockedEntityDto[]>([]);
  const [traktStatus, setTraktStatus] = useState<TraktConnectionStatusDto | null>(null);
  const [traktBusy, setTraktBusy] = useState(false);

  const [showAllProviders, setShowAllProviders] = useState(false);
  const [activeCategory, setActiveCategory] = useState<
    'geral' | 'conta' | 'privacidade' | 'notificacoes' | 'cinema'
  >('geral');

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
      const [loadedSettings, genreList, providerList, loadedTrakt] = await Promise.all([
        getSettings(),
        getGenres().catch(() => []),
        getProviders().catch(() => []),
        typeof getTraktStatus === 'function' ? getTraktStatus().catch(() => null) : Promise.resolve(null),
      ]);

      setForm(loadedSettings);
      setSettingsState(loadedSettings);
      setGenres(genreList);
      setProviders(providerList);
      setTraktStatus(loadedTrakt);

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
      setUsername(user.username ?? '');
      setTimeZone(user.timeZone || 'America/Sao_Paulo');
      setEmailNotificationsEnabled(user.emailNotificationsEnabled ?? true);
    }
  }, [user]);

  async function handleEmailNotificationsToggle(checked: boolean) {
    const previous = emailNotificationsEnabled;
    setEmailNotificationsEnabled(checked);
    markAutoSaving();
    try {
      await updateProfile({ emailNotificationsEnabled: checked });
      markAutoSaved();
    } catch (err) {
      setEmailNotificationsEnabled(previous);
      setAutoSaveStatus('error');
      setError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível atualizar a preferência de e-mails.',
      );
    }
  }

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

  async function commitProfile(
    nextDisplayName: string,
    nextUsername: string,
    nextTimeZone: string,
  ) {
    const cleanUsername = nextUsername.replace(/^@+/, '').trim().toLowerCase();
    if (cleanUsername && !/^[a-z0-9_]{3,24}$/.test(cleanUsername)) {
      setAutoSaveStatus('error');
      setError('O @username deve ter entre 3 e 24 caracteres (letras, números e underline).');
      return;
    }
    markAutoSaving();
    try {
      await updateProfile({
        ...(cleanUsername ? { username: cleanUsername } : {}),
        displayName: nextDisplayName.trim() || null,
        timeZone: nextTimeZone.trim() || 'America/Sao_Paulo',
      });
      markAutoSaved();
    } catch (err) {
      setAutoSaveStatus('error');
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar perfil.');
    }
  }

  function scheduleProfileSave(
    nextDisplayName: string,
    nextUsername: string,
    nextTimeZone: string,
  ) {
    if (profileTimerRef.current) window.clearTimeout(profileTimerRef.current);
    profileTimerRef.current = window.setTimeout(() => {
      void commitProfile(nextDisplayName, nextUsername, nextTimeZone);
    }, 550);
  }

  async function commitSettings(nextForm: UserSettingsDto) {
    markAutoSaving();
    try {
      const updated = await updateSettings({
        theme: nextForm.theme,
        listViewMode: nextForm.listViewMode,
        searchViewMode: nextForm.searchViewMode,
        collectionViewMode: nextForm.collectionViewMode,
        smartEnabled: nextForm.smartEnabled,
        learningEnabled: nextForm.learningEnabled,
        personalizationLevel: nextForm.personalizationLevel,
        promptRatingAfterWatched: nextForm.promptRatingAfterWatched,
        smartCollectionsAutomation: nextForm.smartCollectionsAutomation,
        strictSpoilerProtection: nextForm.strictSpoilerProtection,
        skipReappearDays: Math.max(1, Number(nextForm.skipReappearDays) || 7),
        abandonAfterDays:
          nextForm.abandonAfterDays === null
            ? null
            : Math.max(1, Number(nextForm.abandonAfterDays) || 90),
        maxCertificationMovie: nextForm.maxCertificationMovie,
        maxCertificationSeries: nextForm.maxCertificationSeries,
        contentMix: nextForm.contentMix,
        moviePopularity: nextForm.moviePopularity,
        seriesPopularity: nextForm.seriesPopularity,
        eraPreference: nextForm.eraPreference,
        boldness: nextForm.boldness,
        externalRatingInfluence: nextForm.externalRatingInfluence,
      });
      const merged: UserSettingsDto = {
        ...nextForm,
        ...updated,
        genrePreferences: updated.genrePreferences ?? nextForm.genrePreferences,
        streamingProviders: updated.streamingProviders ?? nextForm.streamingProviders,
        notificationPreferences: updated.notificationPreferences ?? nextForm.notificationPreferences,
        blockedEntities: updated.blockedEntities ?? nextForm.blockedEntities,
      };
      setForm(merged);
      setSettingsState(merged);
      applyTheme(merged.theme);
      markAutoSaved();
    } catch (err) {
      setAutoSaveStatus('error');
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar preferências.');
    }
  }

  function updateFormImmediate(patch: Partial<UserSettingsDto>) {
    if (!form) return;
    if (settingsTimerRef.current) window.clearTimeout(settingsTimerRef.current);
    const nextForm: UserSettingsDto = { ...form, ...patch };
    setForm(nextForm);
    void commitSettings(nextForm);
  }

  function updateFormDebounced(patch: Partial<UserSettingsDto>) {
    if (!form) return;
    const nextForm: UserSettingsDto = { ...form, ...patch };
    setForm(nextForm);
    if (settingsTimerRef.current) window.clearTimeout(settingsTimerRef.current);
    settingsTimerRef.current = window.setTimeout(() => {
      void commitSettings(nextForm);
    }, 550);
  }

  async function commitGenres(nextModes: Record<number, GenrePreferenceMode | 'NEUTRAL'>) {
    markAutoSaving();
    try {
      const preferences = Object.entries(nextModes)
        .filter(([, mode]) => mode === 'EXPLORE' || mode === 'AVOID')
        .map(([genreId, mode]) => ({
          genreId: Number(genreId),
          mode: mode as GenrePreferenceMode,
        }));
      await updateGenrePreferences(preferences);
      markAutoSaved();
    } catch (err) {
      setAutoSaveStatus('error');
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar gêneros.');
    }
  }

  function handleGenreModeChange(genreId: number, mode: GenrePreferenceMode | 'NEUTRAL') {
    const nextModes = { ...genreModes, [genreId]: mode };
    setGenreModes(nextModes);
    if (genresTimerRef.current) window.clearTimeout(genresTimerRef.current);
    genresTimerRef.current = window.setTimeout(() => {
      void commitGenres(nextModes);
    }, 250);
  }

  async function commitProviders(nextIds: number[]) {
    markAutoSaving();
    try {
      await updateStreamingProviders(nextIds);
      markAutoSaved();
    } catch (err) {
      setAutoSaveStatus('error');
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar provedores.');
    }
  }

  function handleProviderToggle(providerId: number) {
    const checked = selectedProviderIds.includes(providerId);
    const nextIds = checked
      ? selectedProviderIds.filter((id) => id !== providerId)
      : [...selectedProviderIds, providerId];
    setSelectedProviderIds(nextIds);
    if (providersTimerRef.current) window.clearTimeout(providersTimerRef.current);
    providersTimerRef.current = window.setTimeout(() => {
      void commitProviders(nextIds);
    }, 250);
  }

  async function commitNotifications(nextList: NotificationPreferenceDto[]) {
    markAutoSaving();
    try {
      await updateNotificationPreferences(nextList);
      markAutoSaved();
    } catch (err) {
      setAutoSaveStatus('error');
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar notificações.');
    }
  }

  function handleNotificationUpdate(
    category: NotificationCategory,
    patch: Partial<NotificationPreferenceDto>,
  ) {
    const nextList = notifications.map((row) =>
      row.category === category ? { ...row, ...patch } : row,
    );
    setNotifications(nextList);
    if (notificationsTimerRef.current) window.clearTimeout(notificationsTimerRef.current);
    notificationsTimerRef.current = window.setTimeout(() => {
      void commitNotifications(nextList);
    }, 250);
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
          <a
            href="/auth/login"
            className="rounded-[6px] bg-[var(--primary)] px-5 py-2.5 text-sm font-semibold text-[var(--primary-foreground)]"
          >
            Entrar
          </a>
        </div>
      </Card>
    );
  }

  const categoryLinks = [
    { id: 'geral' as const, label: 'Geral', anchor: 'cfg-geral' },
    { id: 'cinema' as const, label: 'Preferências', anchor: 'cfg-cinema' },
    { id: 'conta' as const, label: 'Conta e segurança', anchor: 'cfg-conta' },
    { id: 'notificacoes' as const, label: 'Notificações', anchor: 'cfg-notificacoes' },
    { id: 'privacidade' as const, label: 'Privacidade', anchor: 'cfg-privacidade' },
  ];

  const themeCards: Array<{
    mode: ThemeMode;
    title: string;
    subtitle: string;
    swatchStyle: string;
  }> = [
    {
      mode: 'DARK',
      title: 'Cinema',
      subtitle: 'Escuro e imersivo',
      swatchStyle: 'bg-[#0b101b]',
    },
    {
      mode: 'LIGHT',
      title: 'Luz baixa',
      subtitle: 'Contraste claro suave',
      swatchStyle: 'bg-[#f4f6fa]',
    },
    {
      mode: 'SYSTEM',
      title: 'Sistema',
      subtitle: 'Acompanha o dispositivo',
      swatchStyle: 'bg-gradient-to-r from-[#0b101b] via-[#1b2638] to-[#f4f6fa]',
    },
  ];

  async function handleSelectAppearanceCard(nextTheme: ThemeMode) {
    applyTheme(nextTheme);
    if (!form) return;
    const prevTheme = form.theme;
    const nextForm: UserSettingsDto = { ...form, theme: nextTheme };
    setForm(nextForm);
    setSettingsState(nextForm);
    try {
      const updated = await updateSettings({ theme: nextTheme });
      const merged: UserSettingsDto = {
        ...nextForm,
        ...updated,
        genrePreferences: updated.genrePreferences ?? nextForm.genrePreferences,
        streamingProviders: updated.streamingProviders ?? nextForm.streamingProviders,
        notificationPreferences: updated.notificationPreferences ?? nextForm.notificationPreferences,
        blockedEntities: updated.blockedEntities ?? nextForm.blockedEntities,
      };
      setForm(merged);
      setSettingsState(merged);
      applyTheme(merged.theme);
    } catch {
      const rolledBack: UserSettingsDto = { ...nextForm, theme: prevTheme };
      setForm(rolledBack);
      setSettingsState(rolledBack);
      applyTheme(prevTheme);
    }
  }

  function jumpToCategory(
    id: 'geral' | 'conta' | 'privacidade' | 'notificacoes' | 'cinema',
    anchor: string,
  ) {
    setActiveCategory(id);
    const el = document.getElementById(anchor);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="DO SEU JEITO"
        title="Configurações"
        subtitle="Um espaço que respeita as suas escolhas. Todas as preferências são salvas automaticamente."
        actions={
          <div aria-live="polite" className="inline-flex items-center gap-1.5 text-xs">
            {autoSaveStatus === 'saving' ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[var(--text-muted)]">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--gold)]" aria-hidden="true" />
                Salvando automaticamente...
              </span>
            ) : autoSaveStatus === 'saved' ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 font-medium text-emerald-300">
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                Salvo automaticamente
              </span>
            ) : autoSaveStatus === 'error' ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--danger-text)]/35 bg-[var(--danger-bg)] px-3 py-1.5 font-medium text-[var(--danger-text)]">
                Falha ao salvar alterações
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[var(--text-muted)]">
                Salvamento automático ativo
              </span>
            )}
          </div>
        }
      />

      {error ? <AlertBanner variant="error" message={error} /> : null}
      {feedback ? <AlertBanner variant="success" message={feedback} /> : null}

      <div className="grid gap-8 lg:grid-cols-[232px_1fr] lg:items-start">
        {/* Lateral de categorias (Figma 10) */}
        <nav
          aria-label="Categorias de configurações"
          className="flex gap-1.5 overflow-x-auto pb-1 lg:sticky lg:top-[112px] lg:flex-col lg:overflow-visible lg:pb-0"
        >
          {categoryLinks.map((cat) => {
            const selected = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => jumpToCategory(cat.id, cat.anchor)}
                className={`flex h-[42px] shrink-0 items-center rounded-[6px] px-4 text-left text-[12px] transition-colors ${
                  selected
                    ? 'bg-[var(--primary-tint)] font-bold text-[var(--text)]'
                    : 'text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text)]'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </nav>

        <div className="space-y-6">
          {/* Geral & Aparência (Figma 10) */}
          {form ? (
            <div id="cfg-geral" className="space-y-6 scroll-mt-28">
              <Card className="space-y-6 p-6 sm:p-7">
                <div className="space-y-1.5 border-b border-[var(--border)] pb-5">
                  <h2 className="font-display text-[29px] font-medium leading-tight text-[var(--text)] sm:text-[31px]">
                    Um espaço com a sua identidade.
                  </h2>
                  <p className="text-[12px] text-[var(--text-muted)]">
                    As alterações são aplicadas e salvas automaticamente no CineMatch.
                  </p>
                </div>

                {/* Aparência visual 3 cards Figma + Reduzir movimento + Densidade */}
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="eyebrow">APARÊNCIA</p>
                  </div>
                  <div className="grid gap-3.5 sm:grid-cols-3">
                    {themeCards.map((card) => {
                      const active = form.theme === card.mode;
                      return (
                        <button
                          key={card.mode}
                          type="button"
                          aria-pressed={active}
                          onClick={() => void handleSelectAppearanceCard(card.mode)}
                          className={`rounded-[12px] border bg-[var(--bg-muted)] p-3 text-left transition-all ${
                            active
                              ? 'border-[var(--primary)] ring-2 ring-[var(--primary)]/25'
                              : 'border-[var(--border)] hover:border-[var(--primary)]/45'
                          }`}
                        >
                          <div className={`mb-3 flex h-[48px] items-center justify-between rounded-[8px] border border-[var(--border)]/60 px-2.5 ${card.swatchStyle}`}>
                            <div className="flex items-center gap-1.5">
                              <span className="h-5 w-4 rounded-[3px] bg-[var(--primary)]/35" />
                              <span className="h-5 w-9 rounded-[3px] bg-[var(--primary)]" />
                            </div>
                            <span
                              className={`h-3 w-3 rounded-full border-2 ${
                                active
                                  ? 'border-[var(--primary)] bg-[var(--primary)]'
                                  : 'border-[var(--border)] bg-transparent'
                              }`}
                            />
                          </div>
                          <p className="text-[13px] font-semibold text-[var(--text)]">{card.title}</p>
                          <p className="text-[11px] text-[var(--text-muted)]">{card.subtitle}</p>
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="flex items-center justify-between gap-3 rounded-[12px] border border-[var(--border)] bg-[var(--bg-muted)]/60 px-4 py-3">
                      <div className="space-y-0.5">
                        <p className="text-[13px] font-medium text-[var(--text)]">Reduzir movimento</p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          Suaviza animações e transições da interface.
                        </p>
                      </div>
                      <Switch
                        checked={Boolean(form.reducedMotion)}
                        ariaLabel="Reduzir movimento"
                        showStateLabel={false}
                        size="sm"
                        onChange={(checked) => updateFormImmediate({ reducedMotion: checked })}
                      />
                    </div>

                    <div className="flex items-center justify-between gap-3 rounded-[12px] border border-[var(--border)] bg-[var(--bg-muted)]/60 px-4 py-3">
                      <div className="space-y-0.5">
                        <p className="text-[13px] font-medium text-[var(--text)]">Densidade da coleção</p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          Espaçamento entre cards nas grades.
                        </p>
                      </div>
                      <div className="inline-flex rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] p-0.5">
                        {(['COMFORTABLE', 'COMPACT'] as const).map((density) => {
                          const selected = (form.collectionDensity ?? 'COMFORTABLE') === density;
                          return (
                            <button
                              key={density}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => updateFormImmediate({ collectionDensity: density })}
                              className={`rounded-[6px] px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                                selected
                                  ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                              }`}
                            >
                              {density === 'COMFORTABLE' ? 'Confortável' : 'Compacta'}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {/* Switch Grade / Lista */}
                  <div className="space-y-2 rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)]/60 p-3.5">
                    <p className="text-[13px] font-medium text-[var(--text)]">
                      Visualização padrão da coleção
                    </p>
                    <div
                      role="group"
                      aria-label="Visualização padrão da coleção"
                      className="inline-flex rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] p-0.5"
                    >
                      {(
                        [
                          { value: 'GRID' as ViewMode, label: 'Grade' },
                          { value: 'LIST' as ViewMode, label: 'Lista' },
                        ] as const
                      ).map((opt) => {
                        const active = (form.collectionViewMode ?? form.listViewMode) === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            aria-pressed={active}
                            onClick={() =>
                              updateFormImmediate({
                                collectionViewMode: opt.value,
                                listViewMode: opt.value,
                              })
                            }
                            className={`rounded-[6px] px-3 py-1.5 text-[12px] font-semibold transition-colors ${
                              active
                                ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                                : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Classificação máxima (BR) unificada */}
                  <div className="space-y-1.5">
                    <label htmlFor="cfg-max-cert" className="block text-[13px] font-medium text-[var(--text)]">
                      Classificação máxima (BR)
                    </label>
                    <select
                      id="cfg-max-cert"
                      aria-label="Classificação máxima (BR)"
                      value={
                        form.maxCertificationMovie === null
                          ? 'NULL'
                          : String(form.maxCertificationMovie)
                      }
                      onChange={(event) => {
                        const val =
                          event.target.value === 'NULL' ? null : Number(event.target.value);
                        updateFormImmediate({
                          maxCertificationMovie: val,
                          maxCertificationSeries: val,
                        });
                      }}
                      className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-3.5 py-2.5 text-[13px] text-[var(--text)]"
                    >
                      <option value="NULL">Sem limite</option>
                      {BR_AGE_SCALE.map((age) => (
                        <option key={age} value={String(age)}>
                          {formatBrAgeLabel(age)}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Dias para reaparecimento de títulos pulados: 3 bolinhas (3, 5, 7) */}
                  <div className="space-y-2 rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)]/60 p-3.5">
                    <p className="text-[13px] font-medium text-[var(--text)]">
                      Dias para reaparecimento de títulos pulados
                    </p>
                    <div
                      role="group"
                      aria-label="Dias para reaparecimento de títulos pulados"
                      className="flex items-center gap-3"
                    >
                      {([3, 5, 7] as const).map((days) => {
                        const selected = form.skipReappearDays === days;
                        return (
                          <button
                            key={days}
                            type="button"
                            aria-pressed={selected}
                            aria-label={`${days} dias`}
                            onClick={() => updateFormImmediate({ skipReappearDays: days })}
                            className={`flex h-10 w-10 items-center justify-center rounded-full border text-[13px] font-bold transition-all ${
                              selected
                                ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)] shadow-sm'
                                : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:border-[var(--gold)]/60 hover:text-[var(--text)]'
                            }`}
                          >
                            {days}
                          </button>
                        );
                      })}
                      <span className="text-[11px] text-[var(--text-muted)]">dias</span>
                    </div>
                  </div>
                </div>

                <div className="space-y-4 border-t border-[var(--border)] pt-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <label htmlFor="cfg-abandon" className="text-[15px] font-semibold text-[var(--text)]">
                          Controlar séries inativas
                        </label>
                        <StatusIndicator
                          active={form.abandonAfterDays !== null}
                          activeLabel="Monitoramento ativo"
                          inactiveLabel="Desativado"
                        />
                      </div>
                      <p className="text-[12px] text-[var(--text-muted)]">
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
                          updateFormDebounced({
                            abandonAfterDays: Math.max(1, Number(event.target.value) || 90),
                          })
                        }
                        className="w-24 rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-2 text-[13px] text-[var(--text)] disabled:opacity-50"
                      />
                      <Switch
                        checked={form.abandonAfterDays !== null}
                        ariaLabel="Controlar séries inativas"
                        onChange={(checked) =>
                          updateFormImmediate({
                            abandonAfterDays: checked ? 90 : null,
                          })
                        }
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4 border-t border-[var(--border)]/60 pt-4">
                    <div className="space-y-1">
                      <p className="text-[15px] font-semibold text-[var(--text)]">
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
                        updateFormImmediate({ promptRatingAfterWatched: checked })
                      }
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4 border-t border-[var(--border)]/60 pt-4">
                    <div className="space-y-1">
                      <p className="text-[15px] font-semibold text-[var(--text)]">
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
                        updateFormImmediate({ strictSpoilerProtection: checked })
                      }
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4 border-t border-[var(--border)]/60 pt-4">
                    <div className="space-y-1">
                      <p className="text-[15px] font-semibold text-[var(--text)]">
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
                        updateFormImmediate({ smartCollectionsAutomation: checked })
                      }
                    />
                  </div>
                </div>

                <SmartModeControl
                  enabled={form.smartEnabled}
                  onToggle={(next) => updateFormImmediate({ smartEnabled: next })}
                  settings={form}
                  onUpdateSmartSettings={(patch) => updateFormImmediate(patch)}
                  showFooterLinks={false}
                />
              </Card>
            </div>
          ) : null}

          {/* Conta e segurança */}
          <div id="cfg-conta" className="space-y-6 scroll-mt-28">
            <Card className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-4">
                <div className="flex items-center gap-2.5">
                  <User className="h-5 w-5 text-[var(--gold)]" aria-hidden="true" />
                  <h2 className="font-display text-[26px] font-medium text-[var(--text)]">
                    Perfil da conta
                  </h2>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] p-4">
                <div className="flex items-center gap-3.5">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--border)] bg-[var(--primary-tint)] text-xs font-bold text-[var(--gold)]">
                    {resolveAvatarUrl(user.avatarUrl) ? (
                      <img src={resolveAvatarUrl(user.avatarUrl)!} alt={user.displayName || user.email} className="h-full w-full object-cover" />
                    ) : (
                      (user.displayName || user.email).slice(0, 2).toUpperCase()
                    )}
                  </div>
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold text-[var(--text)]">Avatar nativo & Capa dos favoritos</p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Escolha entre avatares ilustrados (DiceBear) ou selecione e reposicione a capa pelos seus favoritos.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={savingMedia !== null}
                    onClick={() => setAvatarModalOpen(true)}
                    className="h-9 px-3 text-xs"
                  >
                    <Camera className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
                    {savingMedia === 'avatar' ? 'Salvando...' : 'Foto de perfil'}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={savingMedia !== null}
                    onClick={() => setCoverModalOpen(true)}
                    className="h-9 px-3 text-xs"
                  >
                    <ImagePlus className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
                    {savingMedia === 'cover' ? 'Salvando...' : 'Capa dos favoritos'}
                  </Button>
                </div>
              </div>

              {/* Sequência: 1. Nome de exibição -> 2. Username -> 3. E-mail -> 4. Fuso horário -> 5. E-mails transacionais -> 6. Vinculação de contas Clerk */}
              <div className="space-y-4">
                <Input
                  label="Nome de exibição"
                  name="displayName"
                  value={displayName}
                  onChange={(event) => {
                    const nextName = event.target.value;
                    setDisplayName(nextName);
                    scheduleProfileSave(nextName, username, timeZone);
                  }}
                  placeholder="Seu nome no CineMatch"
                />
                <Input
                  label="Username"
                  name="cfg-username"
                  value={username}
                  onChange={(event) => {
                    const nextVal = event.target.value.replace(/^@+/, '').replace(/\s+/g, '').toLowerCase();
                    setUsername(nextVal);
                    scheduleProfileSave(displayName, nextVal, timeZone);
                  }}
                  placeholder="seu_username"
                  hint="Identificador único @username (salvo automaticamente)."
                />
                <Input
                  label="E-mail"
                  name="email"
                  value={user.email}
                  disabled
                  readOnly
                />
                <TimezoneSelect
                  label="Fuso horário"
                  value={timeZone}
                  onChange={(nextTz) => {
                    setTimeZone(nextTz);
                    if (profileTimerRef.current) window.clearTimeout(profileTimerRef.current);
                    void commitProfile(displayName, username, nextTz);
                  }}
                />
                <div className="flex items-center justify-between gap-4 border-t border-[var(--border)]/60 pt-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Mail className="h-4 w-4 text-[var(--gold)]" aria-hidden="true" />
                      <p className="text-[14px] font-semibold text-[var(--text)]">
                        Receber e-mails transacionais e alertas de lançamento
                      </p>
                    </div>
                    <StatusIndicator
                      active={emailNotificationsEnabled}
                      activeLabel="E-mails ativados"
                      inactiveLabel="E-mails desativados"
                    />
                  </div>
                  <Switch
                    checked={emailNotificationsEnabled}
                    ariaLabel="Receber e-mails transacionais e alertas de lançamento"
                    onChange={(checked) => void handleEmailNotificationsToggle(checked)}
                  />
                </div>
                <LinkedAccountsSection />

                {/* Integração Opcional Trakt */}
                <div className="space-y-3 border-t border-[var(--border)]/60 pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[14px] font-semibold text-[var(--text)]">
                        Integração com Trakt (opcional)
                      </p>
                      <p className="text-[12px] text-[var(--text-muted)]">
                        Conecte sua conta Trakt apenas se desejar importar títulos já assistidos sem sobrescrever suas avaliações do CineMatch.
                      </p>
                    </div>
                    <Badge>
                      {traktStatus?.connected
                        ? `Conectado${traktStatus.traktUsername ? ` · @${traktStatus.traktUsername}` : ''}`
                        : traktStatus?.apiConfigured
                          ? 'Descoberta pública ativa'
                          : 'Desconectado'}
                    </Badge>
                  </div>

                  {traktStatus?.connected ? (
                    <div className="flex flex-wrap items-center gap-2.5">
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={traktBusy}
                        onClick={() => {
                          void (async () => {
                            setTraktBusy(true);
                            setError(null);
                            try {
                              const res = await importTraktHistory();
                              setFeedback(`Histórico Trakt importado (${res.importedCount} novos títulos).`);
                              const refreshed = await getTraktStatus().catch(() => null);
                              if (refreshed) setTraktStatus(refreshed);
                            } catch (err) {
                              setError(err instanceof ApiError ? err.message : 'Falha ao importar histórico da Trakt.');
                            } finally {
                              setTraktBusy(false);
                            }
                          })();
                        }}
                      >
                        Importar histórico assistido
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={traktBusy}
                        onClick={() => {
                          void (async () => {
                            setTraktBusy(true);
                            try {
                              await disconnectTrakt();
                              const refreshed = await getTraktStatus().catch(() => null);
                              if (refreshed) setTraktStatus(refreshed);
                              setFeedback('Conta Trakt desconectada.');
                            } finally {
                              setTraktBusy(false);
                            }
                          })();
                        }}
                      >
                        Desconectar Trakt
                      </Button>
                    </div>
                  ) : traktStatus?.oauthConfigured ? (
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={traktBusy}
                      onClick={() => {
                        void (async () => {
                          setTraktBusy(true);
                          setError(null);
                          try {
                            const { authorizeUrl } = await getTraktConnectUrl();
                            window.location.href = authorizeUrl;
                          } catch (err) {
                            setError(err instanceof ApiError ? err.message : 'Não foi possível iniciar OAuth da Trakt.');
                            setTraktBusy(false);
                          }
                        })();
                      }}
                    >
                      Conectar conta Trakt via OAuth
                    </Button>
                  ) : (
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Sincronização de conta via OAuth aguarda `TRAKT_CLIENT_SECRET` no servidor. Todas as tendências, listas e recomendações continuam funcionando normalmente sem conectar uma conta.
                    </p>
                  )}
                </div>
              </div>
            </Card>
          </div>

          {/* Preferências: Meus streamings, Gêneros (3 claquetes) e Refazer personalização */}
          <div id="cfg-cinema" className="space-y-6 scroll-mt-28">
            <Card className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-[24px] font-medium text-[var(--text)]">
                  Personalização inicial
                </h2>
                <p className="text-[12px] text-[var(--text-muted)]">
                  Refaça o questionário inicial para recalibrar seus gostos, streamings e recomendações.
                </p>
              </div>
              <Link
                href="/onboarding?force=1"
                className="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--primary)]/50 bg-[var(--primary-tint)] px-4 py-2 text-[12px] font-semibold text-[var(--text)] transition-colors hover:border-[var(--primary)]"
              >
                <Sparkles className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
                Refazer personalização inicial
              </Link>
            </Card>

            {genres.length > 0 ? (
              <Card className="space-y-4">
                <div className="border-b border-[var(--border)] pb-4">
                  <h2 className="font-display text-[26px] font-medium text-[var(--text)]">
                    Preferências de gêneros
                  </h2>
                  <p className="text-[12px] text-[var(--text-muted)]">
                    Use as 3 claquetes de cinema: 1 = Evitar, 2 = Neutro, 3 = Explorar — salvo automaticamente.
                  </p>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {genres.map((genre) => {
                    const mode = genreModes[genre.id] ?? 'NEUTRAL';
                    const activeLevel = mode === 'AVOID' ? 1 : mode === 'EXPLORE' ? 3 : 2;
                    const modeLabel =
                      mode === 'AVOID' ? 'Evitar' : mode === 'EXPLORE' ? 'Explorar' : 'Neutro';
                    return (
                      <div
                        key={genre.id}
                        className="flex items-center justify-between gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-2"
                      >
                        <div className="min-w-0">
                          <span className="block truncate text-[13px] font-medium text-[var(--text)]">
                            {genre.name}
                          </span>
                          <span className="text-[10px] text-[var(--text-muted)]">{modeLabel}</span>
                        </div>
                        <div
                          role="group"
                          aria-label={`Preferência para ${genre.name}`}
                          className="flex shrink-0 items-center gap-1"
                        >
                          {(
                            [
                              { level: 1, nextMode: 'AVOID' as const, label: 'Evitar' },
                              { level: 2, nextMode: 'NEUTRAL' as const, label: 'Neutro' },
                              { level: 3, nextMode: 'EXPLORE' as const, label: 'Explorar' },
                            ] as const
                          ).map((opt) => {
                            const lit = opt.level <= activeLevel;
                            const isCurrent = mode === opt.nextMode;
                            return (
                              <button
                                key={opt.level}
                                type="button"
                                aria-label={`${genre.name}: ${opt.label}`}
                                aria-pressed={isCurrent}
                                title={`${opt.level} claquete${opt.level > 1 ? 's' : ''} — ${opt.label}`}
                                onClick={() => handleGenreModeChange(genre.id, opt.nextMode)}
                                className={`inline-flex h-7 w-7 items-center justify-center rounded-[5px] border transition-colors ${
                                  lit
                                    ? mode === 'AVOID'
                                      ? 'border-[var(--danger-text)]/50 bg-[var(--danger-bg)] text-[var(--danger-text)]'
                                      : mode === 'EXPLORE'
                                        ? 'border-[var(--gold)]/60 bg-[var(--primary-tint)] text-[var(--gold)]'
                                        : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text)]'
                                    : 'border-transparent bg-transparent text-[var(--text-muted)]/40 hover:text-[var(--text-muted)]'
                                }`}
                              >
                                <Clapperboard className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Card>
            ) : null}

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
                  <div className="flex items-center gap-2.5 border-b border-[var(--border)] pb-4">
                    <Tv className="h-5 w-5 text-[var(--gold)]" aria-hidden="true" />
                    <div>
                      <h2 className="font-display text-[26px] font-medium text-[var(--text)]">
                        Meus streamings
                      </h2>
                      <p className="text-[12px] text-[var(--text-muted)]">
                        Selecione os serviços que você assina para priorizar títulos disponíveis.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {visibleProviders.map((provider) => {
                      const checked = selectedProviderIds.includes(provider.id);
                      const logoUrl = getProviderLogoUrl(provider.logoPath);
                      return (
                        <button
                          key={provider.id}
                          type="button"
                          aria-pressed={checked}
                          onClick={() => handleProviderToggle(provider.id)}
                          className={`inline-flex items-center gap-2 rounded-[6px] border px-3 py-2 text-[12px] font-medium transition-colors ${
                            checked
                              ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--text)]'
                              : 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)] hover:text-[var(--text)]'
                          }`}
                        >
                          {logoUrl ? (
                            <img
                              src={logoUrl}
                              alt=""
                              className="h-4 w-4 shrink-0 rounded-[3px] object-cover"
                            />
                          ) : null}
                          <span>{provider.name}</span>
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
                        className="inline-flex items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-1.5 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--gold)]/45"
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
          </div>

          {/* Notificações */}
          <div id="cfg-notificacoes" className="scroll-mt-28">
            <Card className="space-y-4">
              <div className="flex items-center gap-2.5 border-b border-[var(--border)] pb-4">
                <Bell className="h-5 w-5 text-[var(--gold)]" aria-hidden="true" />
                <div>
                  <h2 className="font-display text-[26px] font-medium text-[var(--text)]">
                    Notificações
                  </h2>
                  <p className="text-[12px] text-[var(--text-muted)]">
                    Nenhuma categoria opcional é ativada sem sua escolha — alterações salvas automaticamente.
                  </p>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {notifications.map((pref) => (
                  <div
                    key={pref.category}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] p-3.5"
                  >
                    <div className="flex items-center gap-3">
                      <Switch
                        checked={pref.enabled}
                        size="sm"
                        ariaLabel={`Ativar ${NOTIFICATION_LABELS[pref.category]}`}
                        onChange={(checked) =>
                          handleNotificationUpdate(pref.category, { enabled: checked })
                        }
                      />
                      <div className="space-y-0.5">
                        <span className="block text-[13px] font-medium text-[var(--text)]">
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
                        handleNotificationUpdate(pref.category, {
                          frequency: event.target.value as NotificationFrequency,
                        })
                      }
                      className="rounded-[5px] border border-[var(--border)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--text)] disabled:opacity-50"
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
          </div>

          {/* Privacidade & Bloqueios & Exclusão LGPD */}
          <div id="cfg-privacidade" className="space-y-6 scroll-mt-28">
            <Card className="space-y-4">
              <h2 className="font-display text-[26px] font-medium text-[var(--text)]">
                Itens bloqueados
              </h2>
              {blocks.length === 0 ? (
                <p className="text-[13px] text-[var(--text-muted)]">
                  Você não possui conteúdos, pessoas ou franquias bloqueados.
                </p>
              ) : (
                <ul className="space-y-2">
                  {blocks.map((block) => (
                    <li
                      key={block.id}
                      className="flex items-center justify-between gap-3 rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-3.5 py-2.5"
                    >
                      <div className="flex items-center gap-2.5">
                        <Badge>{block.target}</Badge>
                        <span className="text-[13px] font-medium text-[var(--text)]">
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

            <Card className="space-y-4 border-[var(--primary)]/40">
              <div className="flex items-center gap-2 text-[var(--danger-text)]">
                <ShieldAlert className="h-5 w-5" aria-hidden="true" />
                <h2 className="font-display text-[26px] font-medium">
                  Privacidade e exclusão de conta (LGPD)
                </h2>
              </div>
              <p className="text-[13px] text-[var(--text-muted)]">
                Você pode excluir permanentemente sua conta e todos os seus dados pessoais (listas,
                avaliações, sessões, histórico, configurações e tokens), preservando apenas o
                catálogo global compartilhado.
              </p>
              <div>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setDeleteConfirmText('');
                    setDeleteModalOpen(true);
                  }}
                  className="border-[var(--primary)]/50 text-[var(--danger-text)] hover:bg-[var(--danger-bg)]"
                >
                  Excluir minha conta permanentemente
                </Button>
              </div>
            </Card>
          </div>
        </div>
      </div>

      <AvatarPickerModal
        open={avatarModalOpen}
        currentAvatarUrl={user.avatarUrl ?? null}
        saving={savingMedia === 'avatar'}
        onSelectAvatar={handleSelectAvatar}
        onClose={() => setAvatarModalOpen(false)}
      />

      <CoverPickerModal
        open={coverModalOpen}
        currentCoverUrl={user.coverUrl ?? null}
        currentPositionX={user.coverPositionX ?? 50}
        currentPositionY={user.coverPositionY ?? 50}
        saving={savingMedia === 'cover'}
        onSaveCover={handleSelectCover}
        onClose={() => setCoverModalOpen(false)}
      />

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
