'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Compass,
  Database,
  Download,
  Eye,
  Film,
  Flame,
  Ghost,
  Globe,
  Heart,
  HelpCircle,
  ImagePlus,
  Info,
  Loader2,
  Mail,
  Moon,
  Palette,
  RefreshCw,
  Rocket,
  RotateCcw,
  Search,
  ShieldAlert,
  Smile,
  Sparkles,
  Trash2,
  Tv,
  Upload,
  User,
  Wand2,
  X,
} from 'lucide-react';
import {
  APP_VERSION,
  BR_AGE_SCALE,
  formatBrAgeLabel,
  formatEpisodeCode,
  type EpisodeNumberFormat,
} from '@claquet/shared';
import { LIBRARY_UPDATED_EVENT } from '@/components/layout/AppShell';
import { ImportHistoryModal } from '@/components/library/ImportHistoryModal';
import { AvatarPickerModal } from '@/components/profile/AvatarPickerModal';
import { CoverPickerModal, type CoverPickerSavePayload } from '@/components/profile/CoverPickerModal';
import { LinkedAccountsSection } from '@/components/settings/LinkedAccountsSection';
import { SmartModeControl } from '@/components/smart/SmartModeControl';
import {
  TVUpdateModal,
  checkAndroidAppUpdate,
  type AppUpdateInfo,
} from '@/components/tv/TVUpdateModal';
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
import {
  applyPureBlackToDom,
  DEFAULT_HOME_SECTIONS_ORDER,
  DEFAULT_MOBILE_DOCK_ROUTES,
  DEFAULT_UI_PREFS,
  extractUiPrefsFromSettings,
  MAX_MOBILE_DOCK_ROUTES,
  mergeUiPrefsIntoLayout,
  MIN_MOBILE_DOCK_ROUTES,
  MOBILE_DOCK_OPTIONS,
  type ClaquetUiPrefs,
  type LibraryLayoutOption,
  type MobileDockRoute,
  type PlaybackIndicatorOption,
  type ReminderLeadTimeOption,
  type StartRouteOption,
} from '@/lib/preferences';
import { partitionStreamingProviders } from '@/lib/streaming-providers';
import {
  clearApiResponseCache,
  ApiError,
  createUserExport,
  deleteBlock,
  disconnectTrakt,
  downloadUserExportBlob,
  getGenres,
  getProviderLogoUrl,
  getProviders,
  getSettings,
  getTraktConnectUrl,
  getTraktStatus,
  importTraktHistory,
  resetUserData,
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
  ResetUserDataScope,
  StreamingProviderDto,
  ThemeMode,
  TraktConnectionStatusDto,
  UserSettingsDto,
  ViewMode,
} from '@/lib/types';

type SettingsCategoryId =
  | 'conta'
  | 'aparencia'
  | 'acompanhamento'
  | 'conteudo'
  | 'notificacoes'
  | 'dados'
  | 'sobre';

const NOTIFICATION_LABELS: Record<NotificationCategory, string> = {
  NEW_EPISODE: 'Novos episódios',
  NEW_SEASON: 'Novas temporadas',
  RECOMMENDATION: 'Novas recomendações',
  UPCOMING_RELEASE: 'Próximos lançamentos',
  COOP: 'Claquet Match',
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

const REMINDER_CATEGORIES: NotificationCategory[] = [
  'NEW_EPISODE',
  'NEW_SEASON',
  'UPCOMING_RELEASE',
  'RECOMMENDATION',
];

const HOME_SECTION_LABELS: Record<string, string> = {
  continueWatching: 'Continuar assistindo',
  forYou: 'Para você (Recomendações)',
  recentGenres: 'Gêneros recentes',
  trending: 'Tendências e em alta',
  releases: 'Lançamentos próximos',
};

const EPISODE_FORMAT_OPTIONS: Array<{ value: EpisodeNumberFormat; label: string }> = [
  { value: 'S01 | E1', label: 'S04 | E1' },
  { value: 'S01E01', label: 'S04E01' },
  { value: '1x01', label: '4x01' },
];

const RESET_SCOPE_COPY: Record<
  ResetUserDataScope,
  { title: string; description: string; buttonLabel: string }
> = {
  HISTORY: {
    title: 'Excluir histórico de assistidos',
    description:
      'Remove filmes marcados como vistos, episódios assistidos, sessões e notas de exibição.',
    buttonLabel: 'Excluir histórico de assistidos',
  },
  WISHLIST: {
    title: 'Excluir itens salvos (Watchlist)',
    description: 'Remove todos os títulos da sua lista de interesse (Watchlist).',
    buttonLabel: 'Excluir itens salvos (Watchlist)',
  },
  COLLECTIONS: {
    title: 'Excluir listas pessoais',
    description: 'Apaga todas as suas coleções manuais e coleções inteligentes personalizadas.',
    buttonLabel: 'Excluir listas pessoais',
  },
  ALL: {
    title: 'Excluir todos os dados da biblioteca',
    description:
      'Limpa histórico, avaliações, watchlist, listas pessoais, diário e alertas mantendo sua conta ativa.',
    buttonLabel: 'Excluir todos os dados',
  },
};

const FAQ_ITEMS: Array<{ id: string; question: string; answer: string }> = [
  {
    id: 'ratings',
    question: 'Como funciona a avaliação em 6 baldes de pipoca?',
    answer:
      'Notas de 1 a 3 baldes indicam que você não gostou, enquanto notas de 4 a 6 baldes indicam que você gostou. Isso alimenta automaticamente seu Perfil de Gosto e suas recomendações personalizadas.',
  },
  {
    id: 'realities',
    question: 'Por que realities e talk shows não aparecem nas buscas?',
    answer:
      'O catálogo do Claquet prioriza obras narrativas, documentários e animações, removendo talk shows e reality shows para manter foco editorial e recomendações consistentes.',
  },
  {
    id: 'backup',
    question: 'Posso exportar ou restaurar meus dados a qualquer momento?',
    answer:
      'Sim. Na seção Dados & Importação você pode gerar backups em JSON, exportar seu histórico em CSV e importar listas de Letterboxd, IMDb, Trakt, TV Time e Netflix.',
  },
  {
    id: 'player-features',
    question: 'Como funcionam o Claquet X-Ray, o Zoom e o Sleep Timer no player?',
    answer:
      'Durante a reprodução você pode abrir o X-Ray para ver elenco e ficha técnica sem sair do vídeo, alternar o modo de Zoom para preencher a tela e configurar o Sleep Timer para pausar automaticamente após o tempo escolhido.',
  },
  {
    id: 'tv-updates',
    question: 'Como parear Smart TVs e manter o app Android atualizado?',
    answer:
      'O Claquet TV+ funciona em Android TV, Samsung Tizen e LG webOS com pareamento rápido via código na aba TV. No Android, use o botão "Verificar atualizações" acima para baixar e instalar novas versões diretamente.',
  },
];

function getGenreIcon(name: string) {
  const lower = name.toLowerCase();
  if (lower.includes('ação') || lower.includes('acao') || lower.includes('guerra')) return Flame;
  if (lower.includes('coméd') || lower.includes('comed')) return Smile;
  if (lower.includes('ficção') || lower.includes('ficcao') || lower.includes('sci')) return Rocket;
  if (lower.includes('terror') || lower.includes('horror')) return Ghost;
  if (lower.includes('romance')) return Heart;
  if (lower.includes('anima') || lower.includes('família') || lower.includes('familia')) {
    return Sparkles;
  }
  if (lower.includes('fantas')) return Wand2;
  if (lower.includes('aventur')) return Compass;
  if (lower.includes('mistér') || lower.includes('mister') || lower.includes('suspense')) {
    return Search;
  }
  if (lower.includes('crime')) return ShieldAlert;
  if (lower.includes('doc')) return Film;
  return Clapperboard;
}

function getBlockLabel(block: BlockedEntityDto): string {
  if (block.target === 'CONTENT') {
    return block.content?.title || block.content?.originalTitle || `Conteúdo #${block.contentId}`;
  }
  if (block.target === 'PERSON') {
    return block.person?.name || `Pessoa #${block.personId}`;
  }
  return block.franchise?.name || `Franquia #${block.franchiseId}`;
}

function triggerTextDownload(filename: string, content: string, mimeType: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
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
  const [autoSaveStatus, setAutoSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>(
    'idle',
  );

  const settingsTimerRef = useRef<number | null>(null);
  const latestFormRef = useRef<UserSettingsDto | null>(null);
  const profileTimerRef = useRef<number | null>(null);
  const genresTimerRef = useRef<number | null>(null);
  const providersTimerRef = useRef<number | null>(null);
  const notificationsTimerRef = useRef<number | null>(null);
  const statusClearTimerRef = useRef<number | null>(null);
  const isMountedRef = useRef(true);
  const pendingSettingsFlushRef = useRef<(() => void) | null>(null);
  const pendingProfileFlushRef = useRef<(() => void) | null>(null);
  const pendingGenresFlushRef = useRef<(() => void) | null>(null);
  const pendingProvidersFlushRef = useRef<(() => void) | null>(null);
  const pendingNotificationsFlushRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (settingsTimerRef.current) {
        window.clearTimeout(settingsTimerRef.current);
        pendingSettingsFlushRef.current?.();
      }
      if (profileTimerRef.current) {
        window.clearTimeout(profileTimerRef.current);
        pendingProfileFlushRef.current?.();
      }
      if (genresTimerRef.current) {
        window.clearTimeout(genresTimerRef.current);
        pendingGenresFlushRef.current?.();
      }
      if (providersTimerRef.current) {
        window.clearTimeout(providersTimerRef.current);
        pendingProvidersFlushRef.current?.();
      }
      if (notificationsTimerRef.current) {
        window.clearTimeout(notificationsTimerRef.current);
        pendingNotificationsFlushRef.current?.();
      }
      if (statusClearTimerRef.current) window.clearTimeout(statusClearTimerRef.current);
    };
  }, []);

  function markAutoSaving() {
    if (statusClearTimerRef.current) window.clearTimeout(statusClearTimerRef.current);
    if (!isMountedRef.current) return;
    setAutoSaveStatus('saving');
    setError(null);
  }

  function markAutoSaved() {
    if (!isMountedRef.current) return;
    setAutoSaveStatus('saved');
    if (statusClearTimerRef.current) window.clearTimeout(statusClearTimerRef.current);
    statusClearTimerRef.current = window.setTimeout(() => {
      if (isMountedRef.current) setAutoSaveStatus('idle');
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

  // Settings & v1.0.2 UI prefs state
  const [form, setForm] = useState<UserSettingsDto | null>(null);
  latestFormRef.current = form;
  const [abandonDaysInput, setAbandonDaysInput] = useState('');
  useEffect(() => {
    setAbandonDaysInput(form?.abandonAfterDays != null ? String(form.abandonAfterDays) : '');
  }, [form?.abandonAfterDays]);
  const [uiPrefs, setUiPrefs] = useState<ClaquetUiPrefs>(DEFAULT_UI_PREFS);

  // Genres & Providers & Notifications & Blocks
  const [genres, setGenres] = useState<GenreDto[]>([]);
  const [providers, setProviders] = useState<StreamingProviderDto[]>([]);
  const [providerSearch, setProviderSearch] = useState('');
  const [genreModes, setGenreModes] = useState<Record<number, GenrePreferenceMode | 'NEUTRAL'>>({});
  const [selectedProviderIds, setSelectedProviderIds] = useState<number[]>([]);
  const [notifications, setNotifications] = useState<NotificationPreferenceDto[]>([]);
  const [blocks, setBlocks] = useState<BlockedEntityDto[]>([]);
  const [traktStatus, setTraktStatus] = useState<TraktConnectionStatusDto | null>(null);
  const [traktBusy, setTraktBusy] = useState(false);

  const [showAllProviders, setShowAllProviders] = useState(false);
  const [activeCategory, setActiveCategory] = useState<SettingsCategoryId>('conta');

  // Import / Export / Reset / FAQ state
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importModalMode, setImportModalMode] = useState<'DATA' | 'BACKUP'>('DATA');
  const [exportBusy, setExportBusy] = useState<'JSON' | 'CSV' | null>(null);
  const [resetScope, setResetScope] = useState<ResetUserDataScope | null>(null);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [openFaqId, setOpenFaqId] = useState<string | null>(null);
  const [faqSectionOpen, setFaqSectionOpen] = useState(false);

  // Native Android version & update checker state
  const [nativeVersionLabel, setNativeVersionLabel] = useState<string | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateStatusMessage, setUpdateStatusMessage] = useState<string | null>(null);
  const [updateModalInfo, setUpdateModalInfo] = useState<AppUpdateInfo | null>(null);

  useEffect(() => {
    let active = true;
    async function loadNativeVersion() {
      if (typeof window === 'undefined') return;
      try {
        const capPlugin = window.Capacitor?.Plugins?.ClaquetUpdater;
        if (capPlugin?.getAppInfo) {
          const info = await capPlugin.getAppInfo();
          if (active && info?.versionName) {
            setNativeVersionLabel(`v${String(info.versionName).replace(/^v/i, '')}`);
            return;
          }
        }
      } catch {
        // fallback to JsBridge
      }

      try {
        const jsBridge = window.ClaquetNativeUpdater;
        if (jsBridge?.getAppInfo) {
          const raw = jsBridge.getAppInfo();
          const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
          if (active && parsed?.versionName) {
            setNativeVersionLabel(`v${String(parsed.versionName).replace(/^v/i, '')}`);
          }
        }
      } catch {
        // ignore non-native environments
      }
    }
    void loadNativeVersion();
    return () => {
      active = false;
    };
  }, []);

  async function handleCheckForUpdates() {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    setUpdateStatusMessage(null);
    try {
      const androidUpdate = await checkAndroidAppUpdate('mobile', true);
      if (!isMountedRef.current) return;
      if (androidUpdate) {
        setUpdateModalInfo(androidUpdate);
        setUpdateStatusMessage(
          `Nova atualização disponível: v${androidUpdate.version.replace(/^v/i, '')}.`,
        );
        return;
      }

      const res = await fetch(`/tv/version.json?t=${Date.now()}`, {
        method: 'GET',
        cache: 'no-store',
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as {
        version?: string;
        mobile?: { version?: string };
      };
      if (!isMountedRef.current) return;
      const latestRaw = data.mobile?.version || data.version || APP_VERSION;
      const latestVersion = String(latestRaw).replace(/^v/i, '');
      const currentVersion = String(APP_VERSION).replace(/^v/i, '');
      if (latestVersion !== currentVersion) {
        setUpdateStatusMessage(
          `Versão v${latestVersion} publicada (atual: v${currentVersion}).`,
        );
      } else {
        setUpdateStatusMessage(`Você já está na versão mais recente (v${latestVersion}).`);
      }
    } catch {
      if (!isMountedRef.current) return;
      setUpdateStatusMessage('Não foi possível verificar atualizações no momento.');
    } finally {
      if (isMountedRef.current) {
        setCheckingUpdate(false);
      }
    }
  }

  // LGPD delete account modal
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  const { featured: featuredProviders, others: otherProviders } = useMemo(
    () => partitionStreamingProviders(providers),
    [providers],
  );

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
      const extracted = extractUiPrefsFromSettings(loadedSettings);
      setUiPrefs(extracted);
      applyPureBlackToDom(Boolean(extracted.pureBlack));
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
    if (user && !pendingProfileFlushRef.current) {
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
      if (!isMountedRef.current) return;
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
    const flush = () => {
      pendingProfileFlushRef.current = null;
      void commitProfile(nextDisplayName, nextUsername, nextTimeZone);
    };
    pendingProfileFlushRef.current = flush;
    profileTimerRef.current = window.setTimeout(flush, 550);
  }

  async function commitSettings(nextForm: UserSettingsDto) {
    markAutoSaving();
    try {
      const updated = await updateSettings({
        languageUi: nextForm.languageUi,
        languageContent: nextForm.languageContent,
        theme: nextForm.theme,
        listViewMode: nextForm.listViewMode,
        searchViewMode: nextForm.searchViewMode,
        collectionViewMode: nextForm.collectionViewMode,
        reducedMotion: Boolean(nextForm.reducedMotion),
        collectionDensity: nextForm.collectionDensity ?? 'COMFORTABLE',
        recommendationSectionLayout: nextForm.recommendationSectionLayout ?? null,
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
      if (!isMountedRef.current) return;
      setForm(merged);
      setSettingsState(merged);
      applyTheme(merged.theme);
      markAutoSaved();
    } catch (err) {
      if (!isMountedRef.current) return;
      setAutoSaveStatus('error');
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar preferências.');
    }
  }

  function updateFormImmediate(patch: Partial<UserSettingsDto>) {
    const baseForm = latestFormRef.current ?? form;
    if (!baseForm) return;
    if (settingsTimerRef.current) window.clearTimeout(settingsTimerRef.current);
    pendingSettingsFlushRef.current = null;
    const nextForm: UserSettingsDto = { ...baseForm, ...patch };
    latestFormRef.current = nextForm;
    setForm(nextForm);
    void commitSettings(nextForm);
  }

  function updateFormDebounced(patch: Partial<UserSettingsDto>) {
    const baseForm = latestFormRef.current ?? form;
    if (!baseForm) return;
    const nextForm: UserSettingsDto = { ...baseForm, ...patch };
    latestFormRef.current = nextForm;
    setForm(nextForm);
    if (settingsTimerRef.current) window.clearTimeout(settingsTimerRef.current);
    const flush = () => {
      pendingSettingsFlushRef.current = null;
      void commitSettings(nextForm);
    };
    pendingSettingsFlushRef.current = flush;
    settingsTimerRef.current = window.setTimeout(flush, 550);
  }

  function updateUiPrefs(patch: Partial<ClaquetUiPrefs>) {
    const currentForm = latestFormRef.current ?? form;
    const nextLayout = mergeUiPrefsIntoLayout(currentForm?.recommendationSectionLayout, patch);
    const nextPrefs: ClaquetUiPrefs = {
      ...uiPrefs,
      ...patch,
      socialNotifications: {
        ...uiPrefs.socialNotifications,
        ...(patch.socialNotifications ?? {}),
      },
    };
    setUiPrefs(nextPrefs);
    if (patch.pureBlack !== undefined) {
      applyPureBlackToDom(Boolean(patch.pureBlack));
    }
    if (currentForm) {
      updateFormImmediate({ recommendationSectionLayout: nextLayout });
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(LIBRARY_UPDATED_EVENT));
    }
  }

  function moveHomeSection(index: number, direction: -1 | 1) {
    const order = [...uiPrefs.homeSectionsOrder];
    const target = index + direction;
    if (target < 0 || target >= order.length) return;
    const [item] = order.splice(index, 1);
    order.splice(target, 0, item);
    updateUiPrefs({ homeSectionsOrder: order });
  }

  function toggleMobileDockRoute(route: MobileDockRoute) {
    const current = uiPrefs.mobileDockRoutes;
    if (current.includes(route)) {
      if (current.length <= MIN_MOBILE_DOCK_ROUTES) return;
      updateUiPrefs({ mobileDockRoutes: current.filter((item) => item !== route) });
      return;
    }
    if (current.length >= MAX_MOBILE_DOCK_ROUTES) return;
    updateUiPrefs({ mobileDockRoutes: [...current, route] });
  }

  function moveMobileDockRoute(index: number, direction: -1 | 1) {
    const order = [...uiPrefs.mobileDockRoutes];
    const target = index + direction;
    if (target < 0 || target >= order.length) return;
    const [item] = order.splice(index, 1);
    order.splice(target, 0, item);
    updateUiPrefs({ mobileDockRoutes: order });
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
      if (!isMountedRef.current) return;
      setAutoSaveStatus('error');
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar gêneros.');
    }
  }

  function handleGenreModeChange(genreId: number, mode: GenrePreferenceMode | 'NEUTRAL') {
    const nextModes = { ...genreModes, [genreId]: mode };
    setGenreModes(nextModes);
    if (genresTimerRef.current) window.clearTimeout(genresTimerRef.current);
    const flush = () => {
      pendingGenresFlushRef.current = null;
      void commitGenres(nextModes);
    };
    pendingGenresFlushRef.current = flush;
    genresTimerRef.current = window.setTimeout(flush, 250);
  }

  async function commitProviders(nextIds: number[]) {
    markAutoSaving();
    try {
      await updateStreamingProviders(nextIds);
      markAutoSaved();
    } catch (err) {
      if (!isMountedRef.current) return;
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
    const flush = () => {
      pendingProvidersFlushRef.current = null;
      void commitProviders(nextIds);
    };
    pendingProvidersFlushRef.current = flush;
    providersTimerRef.current = window.setTimeout(flush, 250);
  }

  function handleClearAllProviders() {
    setSelectedProviderIds([]);
    if (providersTimerRef.current) window.clearTimeout(providersTimerRef.current);
    pendingProvidersFlushRef.current = null;
    void commitProviders([]);
  }

  async function commitNotifications(nextList: NotificationPreferenceDto[]) {
    markAutoSaving();
    try {
      await updateNotificationPreferences(nextList);
      markAutoSaved();
    } catch (err) {
      if (!isMountedRef.current) return;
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
    const flush = () => {
      pendingNotificationsFlushRef.current = null;
      void commitNotifications(nextList);
    };
    pendingNotificationsFlushRef.current = flush;
    notificationsTimerRef.current = window.setTimeout(flush, 250);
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

  async function handleExportData(format: 'JSON' | 'CSV') {
    setExportBusy(format);
    setError(null);
    setFeedback(null);
    try {
      const kind = format === 'JSON' ? 'FULL_ACCOUNT' : 'HISTORY_DIARY';
      const created = await createUserExport(kind, format);
      const payload = await downloadUserExportBlob(created.id);
      const today = new Date().toISOString().slice(0, 10);
      const filename =
        format === 'JSON'
          ? `claquet-backup-${today}.json`
          : `claquet-historico-${today}.csv`;
      const mime = format === 'JSON' ? 'application/json;charset=utf-8' : 'text/csv;charset=utf-8';
      triggerTextDownload(filename, payload, mime);
      setFeedback(
        format === 'JSON'
          ? 'Backup JSON exportado com sucesso.'
          : 'Histórico exportado como CSV com sucesso.',
      );
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível gerar o arquivo de exportação.',
      );
    } finally {
      setExportBusy(null);
    }
  }

  async function handleConfirmResetData() {
    if (!resetScope || resetConfirmText.trim().toUpperCase() !== 'CONFIRMAR') return;
    setResetBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await resetUserData(resetScope);
      clearApiResponseCache();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('claquet:library-updated'));
      }
      setFeedback(`${RESET_SCOPE_COPY[resetScope].title}: operação concluída.`);
      setResetScope(null);
      setResetConfirmText('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível limpar os dados.');
    } finally {
      setResetBusy(false);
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
            className="touch-manipulation rounded-[6px] bg-[var(--primary)] px-5 py-2.5 text-sm font-semibold text-[var(--primary-foreground)]"
          >
            Entrar
          </Link>
        </div>
      </Card>
    );
  }

  const categoryLinks: Array<{
    id: SettingsCategoryId;
    label: string;
    anchor: string;
    icon: typeof User;
  }> = [
    { id: 'conta', label: 'Conta & Privacidade', anchor: 'cfg-conta', icon: User },
    { id: 'aparencia', label: 'Aparência', anchor: 'cfg-aparencia', icon: Palette },
    { id: 'acompanhamento', label: 'Acompanhamento', anchor: 'cfg-acompanhamento', icon: Eye },
    { id: 'conteudo', label: 'Conteúdo & Streamings', anchor: 'cfg-conteudo', icon: Tv },
    { id: 'notificacoes', label: 'Notificações', anchor: 'cfg-notificacoes', icon: Bell },
    { id: 'dados', label: 'Dados & Importação', anchor: 'cfg-dados', icon: Database },
    { id: 'sobre', label: 'Sobre & Suporte', anchor: 'cfg-sobre', icon: Info },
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
    if (settingsTimerRef.current) {
      window.clearTimeout(settingsTimerRef.current);
      settingsTimerRef.current = null;
    }
    const baseForm = latestFormRef.current ?? form;
    const prevTheme = baseForm.theme;
    const nextForm: UserSettingsDto = { ...baseForm, theme: nextTheme };
    latestFormRef.current = nextForm;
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
      latestFormRef.current = merged;
      setForm(merged);
      setSettingsState(merged);
      applyTheme(merged.theme);
    } catch (err) {
      const rolledBack: UserSettingsDto = { ...nextForm, theme: prevTheme };
      latestFormRef.current = rolledBack;
      setForm(rolledBack);
      setSettingsState(rolledBack);
      applyTheme(prevTheme);
      setAutoSaveStatus('error');
      setError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível salvar a aparência selecionada.',
      );
    }
  }

  function jumpToCategory(id: SettingsCategoryId, anchor: string) {
    setActiveCategory(id);
    const el = document.getElementById(anchor);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  const coopNotification =
    notifications.find((n) => n.category === 'COOP') ??
    ({ category: 'COOP', enabled: false, frequency: 'INSTANT' } as NotificationPreferenceDto);
  const reminderNotificationRows = notifications.filter((n) =>
    REMINDER_CATEGORIES.includes(n.category),
  );
  const systemNotification = notifications.find((n) => n.category === 'SYSTEM');

  return (
    <div className="space-y-8 pb-10">
      <PageHeader
        eyebrow="DO SEU JEITO"
        title="Configurações"
        subtitle="Personalize conta, aparência OLED, acompanhamento, catálogo, notificações e seus dados LGPD."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exportBusy !== null}
              onClick={() => void handleExportData('JSON')}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--text)] transition hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50"
            >
              {exportBusy === 'JSON' ? 'Exportando...' : 'Exportar JSON'}
            </button>
            <div aria-live="polite" className="inline-flex items-center gap-1.5 text-xs">
              {autoSaveStatus === 'saving' ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[var(--text-muted)]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--primary)]" aria-hidden="true" />
                  Salvando automaticamente...
                </span>
              ) : autoSaveStatus === 'saved' ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--success-border)] bg-[var(--success-bg)] px-3 py-1.5 font-medium text-[var(--success-text)]">
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  Salvo automaticamente
                </span>
              ) : autoSaveStatus === 'error' ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-1.5 font-medium text-[var(--danger-text)]">
                  Falha ao salvar alterações
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[var(--text-muted)]">
                  Salvamento automático ativo
                </span>
              )}
            </div>
          </div>
        }
      />

      {error ? <AlertBanner variant="error" message={error} /> : null}
      {feedback ? <AlertBanner variant="success" message={feedback} /> : null}

      {/* Barra de navegação rápida por abas/seções no topo */}
      <nav
        aria-label="Navegação rápida por seções"
        className="flex flex-wrap items-center gap-1.5 rounded-[12px] border border-[var(--border)] bg-[var(--bg-elevated)] p-2"
      >
        {categoryLinks.map((cat) => {
          const Icon = cat.icon;
          const selected = activeCategory === cat.id;
          return (
            <button
              key={`top-${cat.id}`}
              type="button"
              aria-pressed={selected}
              onClick={() => jumpToCategory(cat.id, cat.anchor)}
              className={`inline-flex h-9 items-center gap-2 rounded-[8px] px-3 text-xs font-semibold transition-colors ${
                selected
                  ? 'bg-[var(--primary-tint)] text-[var(--text)]'
                  : 'text-[var(--text-muted)] hover:bg-[var(--bg-muted)] hover:text-[var(--text)]'
              }`}
            >
              <Icon
                className={`h-3.5 w-3.5 shrink-0 ${
                  selected ? 'text-[var(--primary)]' : 'text-[var(--text-muted)]'
                }`}
                aria-hidden="true"
              />
              <span>{cat.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="grid gap-8 lg:grid-cols-[240px_1fr] lg:items-start">
        {/* Navegação lateral em desktop + barra rolável responsiva em mobile/tablet */}
        <nav
          aria-label="Categorias de configurações"
          className="flex min-w-0 gap-1.5 overflow-x-auto pb-1 scrollbar-none lg:sticky lg:top-[104px] lg:flex-col lg:overflow-visible lg:pb-0"
        >
          {categoryLinks.map((cat) => {
            const Icon = cat.icon;
            const selected = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => jumpToCategory(cat.id, cat.anchor)}
                className={`flex h-[42px] shrink-0 items-center gap-2.5 whitespace-nowrap rounded-[8px] px-3.5 text-left text-[12px] transition-colors ${
                  selected
                    ? 'bg-[var(--primary-tint)] font-bold text-[var(--text)]'
                    : 'text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text)]'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    selected ? 'text-[var(--primary)]' : 'text-[var(--text-muted)]'
                  }`}
                  aria-hidden="true"
                />
                <span>{cat.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="min-w-0 space-y-8">
          {/* ================================================================ */}
          {/* 1. CONTA & PRIVACIDADE                                           */}
          {/* ================================================================ */}
          <section id="cfg-conta" className="space-y-6 scroll-mt-28">
            <Card className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
                <div className="flex items-center gap-2.5">
                  <User className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
                  <h2 className="font-display text-[26px] font-medium text-[var(--text)]">
                    Perfil da conta
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="success">Conectado</Badge>
                  <Link
                    href="/perfil"
                    className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 text-xs font-semibold text-[var(--text)] transition-colors hover:border-[var(--primary)]/50 hover:text-[var(--primary)]"
                  >
                    Editar perfil
                  </Link>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] p-4">
                <div className="flex items-center gap-3.5">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--border)] bg-[var(--primary-tint)] text-xs font-bold text-[var(--primary)]">
                    {resolveAvatarUrl(user.avatarUrl) ? (
                      <img
                        src={resolveAvatarUrl(user.avatarUrl)!}
                        alt={user.displayName || user.email}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      (user.displayName || user.email).slice(0, 2).toUpperCase()
                    )}
                  </div>
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold text-[var(--text)]">
                      Avatar nativo & Capa dos favoritos
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Escolha entre avatares ilustrados ou selecione e reposicione a capa pelos seus favoritos.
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
                    <Camera className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
                    {savingMedia === 'avatar' ? 'Salvando...' : 'Foto de perfil'}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={savingMedia !== null}
                    onClick={() => setCoverModalOpen(true)}
                    className="h-9 px-3 text-xs"
                  >
                    <ImagePlus className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
                    {savingMedia === 'cover' ? 'Salvando...' : 'Capa dos favoritos'}
                  </Button>
                </div>
              </div>

              {/* Sequência preservada: 1. Nome -> 2. Username -> 3. E-mail -> 4. Fuso horário -> 5. E-mails transacionais -> 6. LinkedAccountsSection */}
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
                  placeholder="Seu nome no Claquet"
                />
                <Input
                  label="Username"
                  name="cfg-username"
                  value={username}
                  onChange={(event) => {
                    const nextVal = event.target.value
                      .replace(/^@+/, '')
                      .replace(/\s+/g, '')
                      .toLowerCase();
                    setUsername(nextVal);
                    scheduleProfileSave(displayName, nextVal, timeZone);
                  }}
                  placeholder="seu_username"
                  hint="Identificador único @username (salvo automaticamente)."
                />
                <Input label="E-mail" name="email" value={user.email} disabled readOnly />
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
                      <Mail className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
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
                        Conecte sua conta Trakt para importar títulos já assistidos sem sobrescrever suas avaliações.
                      </p>
                    </div>
                    <Badge variant={traktStatus?.connected ? 'success' : 'default'}>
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
                              setFeedback(
                                `Histórico Trakt importado (${res.importedCount} novos títulos).`,
                              );
                              const refreshed = await getTraktStatus().catch(() => null);
                              if (refreshed) setTraktStatus(refreshed);
                            } catch (err) {
                              setError(
                                err instanceof ApiError
                                  ? err.message
                                  : 'Falha ao importar histórico da Trakt.',
                              );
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
                            } catch (err) {
                              setError(
                                err instanceof ApiError
                                  ? err.message
                                  : 'Não foi possível desconectar a conta Trakt.',
                              );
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
                            setError(
                              err instanceof ApiError
                                ? err.message
                                : 'Não foi possível iniciar OAuth da Trakt.',
                            );
                            setTraktBusy(false);
                          }
                        })();
                      }}
                    >
                      Conectar conta Trakt via OAuth
                    </Button>
                  ) : (
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Sincronização via OAuth aguarda `TRAKT_CLIENT_SECRET` no servidor. Todas as tendências, listas e recomendações continuam funcionando normalmente.
                    </p>
                  )}
                </div>
              </div>
            </Card>

            {/* Itens ocultos / bloqueados */}
            <Card className="space-y-4">
              <div>
                <h2 className="font-display text-[24px] font-medium text-[var(--text)]">
                  Itens ocultos e bloqueados
                </h2>
                <p className="text-[12px] text-[var(--text-muted)]">
                  Títulos, pessoas ou franquias marcados como &ldquo;Não tenho interesse&rdquo; ficam ocultos das recomendações e buscas.
                </p>
              </div>
              {blocks.length === 0 ? (
                <p className="text-[13px] text-[var(--text-muted)]">
                  Você não possui conteúdos, pessoas ou franquias ocultos ou bloqueados.
                </p>
              ) : (
                <ul className="space-y-2">
                  {blocks.map((block) => (
                    <li
                      key={block.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] px-3.5 py-2.5"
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
                        Remover bloqueio
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            {/* Exclusão de conta LGPD */}
            <Card className="space-y-4 border-[var(--danger-border)] bg-[var(--danger-bg)]/40">
              <div className="flex items-center gap-2 text-[var(--danger-text)]">
                <ShieldAlert className="h-5 w-5" aria-hidden="true" />
                <h2 className="font-display text-[24px] font-medium">
                  Privacidade e exclusão de conta (LGPD)
                </h2>
              </div>
              <p className="text-[13px] text-[var(--text-muted)]">
                Você pode excluir permanentemente sua conta e todos os seus dados pessoais (listas,
                avaliações, sessões, histórico, configurações e tokens), preservando apenas o
                catálogo global compartilhado.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  variant="secondary"
                  onClick={() => {
                    setDeleteConfirmText('');
                    setDeleteModalOpen(true);
                  }}
                  className="border-[var(--danger-border)] text-[var(--danger-text)] hover:bg-[var(--danger-bg)]"
                >
                  Excluir minha conta permanentemente
                </Button>
                <Link
                  href="/privacidade"
                  className="text-xs font-semibold text-[var(--primary)] hover:underline"
                >
                  Ler Política de Privacidade →
                </Link>
              </div>
            </Card>
          </section>

          {/* ================================================================ */}
          {/* 2. APARÊNCIA                                                     */}
          {/* ================================================================ */}
          {form ? (
            <section id="cfg-aparencia" className="space-y-6 scroll-mt-28">
              <Card className="space-y-6 p-6 sm:p-7">
                <div className="space-y-1 border-b border-[var(--border)] pb-4">
                  <div className="flex items-center gap-2.5">
                    <Palette className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
                    <h2 className="font-display text-[26px] font-medium text-[var(--text)]">
                      Aparência
                    </h2>
                  </div>
                  <p className="text-[12px] text-[var(--text-muted)]">
                    Tema, modo OLED, densidade, visualização e organização da tela inicial.
                  </p>
                </div>

                {/* Tema (DARK / LIGHT / SYSTEM) */}
                <div className="space-y-3">
                  <p className="eyebrow">TEMA</p>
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
                          <div
                            className={`mb-3 flex h-[48px] items-center justify-between rounded-[8px] border border-[var(--border)]/60 px-2.5 ${card.swatchStyle}`}
                          >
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
                </div>

                {/* Preto puro OLED + Reduzir movimento + Densidade */}
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex items-center justify-between gap-3 rounded-[12px] border border-[var(--border)] bg-[var(--bg-muted)]/60 px-4 py-3">
                    <div className="space-y-0.5">
                      <p className="text-[13px] font-medium text-[var(--text)]">Preto puro (OLED)</p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Fundo #000000 absoluto no modo escuro para telas OLED.
                      </p>
                    </div>
                    <Switch
                      checked={Boolean(uiPrefs.pureBlack)}
                      ariaLabel="Preto puro (OLED)"
                      showStateLabel={false}
                      size="sm"
                      onChange={(checked) => updateUiPrefs({ pureBlack: checked })}
                    />
                  </div>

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
                      <p className="text-[13px] font-medium text-[var(--text)]">
                        Densidade da coleção
                      </p>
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

                  <div className="flex items-center justify-between gap-3 rounded-[12px] border border-[var(--border)] bg-[var(--bg-muted)]/60 px-4 py-3">
                    <div className="space-y-0.5">
                      <p className="text-[13px] font-medium text-[var(--text)]">
                        Visualização padrão
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Modo inicial na coleção e listas.
                      </p>
                    </div>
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
                            className={`rounded-[6px] px-2.5 py-1 text-[11px] font-semibold transition-colors ${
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
                </div>

                {/* Abrir em, Layout da biblioteca, Indicador de reprodução */}
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="cfg-start-route"
                      className="block text-[13px] font-medium text-[var(--text)]"
                    >
                      Abrir em (Rota inicial)
                    </label>
                    <select
                      id="cfg-start-route"
                      value={uiPrefs.startRoute}
                      onChange={(e) =>
                        updateUiPrefs({ startRoute: e.target.value as StartRouteOption })
                      }
                      className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-2 text-[13px] text-[var(--text)]"
                    >
                      <option value="/">Meu cinema (Início)</option>
                      <option value="/descoberta">Descoberta</option>
                      <option value="/biblioteca">Minha coleção</option>
                      <option value="/series">Séries</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="cfg-library-layout"
                      className="block text-[13px] font-medium text-[var(--text)]"
                    >
                      Layout da biblioteca
                    </label>
                    <select
                      id="cfg-library-layout"
                      value={uiPrefs.libraryLayout}
                      onChange={(e) =>
                        updateUiPrefs({ libraryLayout: e.target.value as LibraryLayoutOption })
                      }
                      className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-2 text-[13px] text-[var(--text)]"
                    >
                      <option value="MODERN">Moderno</option>
                      <option value="COMPACT">Compacto</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="cfg-playback-indicator"
                      className="block text-[13px] font-medium text-[var(--text)]"
                    >
                      Indicador de reprodução
                    </label>
                    <select
                      id="cfg-playback-indicator"
                      value={uiPrefs.playbackIndicator}
                      onChange={(e) =>
                        updateUiPrefs({
                          playbackIndicator: e.target.value as PlaybackIndicatorOption,
                        })
                      }
                      className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-2 text-[13px] text-[var(--text)]"
                    >
                      <option value="COMPACT">Compacto</option>
                      <option value="DETAILED">Detalhado</option>
                    </select>
                  </div>
                </div>

                {/* Personalizar pôsteres */}
                <div className="space-y-3 border-t border-[var(--border)] pt-5">
                  <p className="eyebrow">PERSONALIZAR PÔSTERES</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="flex items-center justify-between gap-3 rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)]/50 px-4 py-3">
                      <span className="text-[13px] font-medium text-[var(--text)]">
                        Exibir nota nos pôsteres
                      </span>
                      <Switch
                        checked={uiPrefs.posterShowRating}
                        ariaLabel="Exibir nota nos pôsteres"
                        size="sm"
                        showStateLabel={false}
                        onChange={(checked) => updateUiPrefs({ posterShowRating: checked })}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-3 rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)]/50 px-4 py-3">
                      <span className="text-[13px] font-medium text-[var(--text)]">
                        Exibir selo de assistido
                      </span>
                      <Switch
                        checked={uiPrefs.posterShowWatchedBadge}
                        ariaLabel="Exibir selo de assistido"
                        size="sm"
                        showStateLabel={false}
                        onChange={(checked) => updateUiPrefs({ posterShowWatchedBadge: checked })}
                      />
                    </div>
                  </div>
                </div>

                {/* Personalizar início */}
                <div className="space-y-3 border-t border-[var(--border)] pt-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="eyebrow">PERSONALIZAR INÍCIO</p>
                      <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                        Reordene as seções exibidas na sua página inicial.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        updateUiPrefs({ homeSectionsOrder: [...DEFAULT_HOME_SECTIONS_ORDER] })
                      }
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--primary)] hover:underline"
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      Restaurar padrão
                    </button>
                  </div>
                  <ol className="space-y-2">
                    {uiPrefs.homeSectionsOrder.map((secKey, idx) => (
                      <li
                        key={secKey}
                        className="flex items-center justify-between gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)]/50 px-3.5 py-2.5"
                      >
                        <div className="flex items-center gap-2.5">
                          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--primary-tint)] text-[11px] font-bold text-[var(--primary)]">
                            {idx + 1}
                          </span>
                          <span className="text-[13px] font-medium text-[var(--text)]">
                            {HOME_SECTION_LABELS[secKey] ?? secKey}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            aria-label={`Mover ${HOME_SECTION_LABELS[secKey] ?? secKey} para cima`}
                            onClick={() => moveHomeSection(idx, -1)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-35"
                          >
                            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === uiPrefs.homeSectionsOrder.length - 1}
                            aria-label={`Mover ${HOME_SECTION_LABELS[secKey] ?? secKey} para baixo`}
                            onClick={() => moveHomeSection(idx, 1)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-35"
                          >
                            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ol>
                </div>

                {/* Menu inferior mobile */}
                <div className="space-y-3 border-t border-[var(--border)] pt-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="eyebrow">MENU INFERIOR MOBILE</p>
                        <span className="rounded-full bg-[var(--primary-tint)] px-2 py-0.5 text-[10px] font-bold text-[var(--primary)]">
                          {uiPrefs.mobileDockRoutes.length}/{MAX_MOBILE_DOCK_ROUTES}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                        Escolha e ordene de {MIN_MOBILE_DOCK_ROUTES} a {MAX_MOBILE_DOCK_ROUTES} acessos rápidos exibidos no menu flutuante inferior no celular.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        updateUiPrefs({ mobileDockRoutes: [...DEFAULT_MOBILE_DOCK_ROUTES] })
                      }
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--primary)] hover:underline"
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      Restaurar padrão
                    </button>
                  </div>

                  <ol className="space-y-2" aria-label="Ordem dos acessos rápidos mobile">
                    {uiPrefs.mobileDockRoutes.map((route, idx) => {
                      const option = MOBILE_DOCK_OPTIONS.find((item) => item.href === route);
                      const label = option?.label ?? route;
                      const canRemove = uiPrefs.mobileDockRoutes.length > MIN_MOBILE_DOCK_ROUTES;
                      return (
                        <li
                          key={route}
                          className="flex items-center justify-between gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)]/50 px-3.5 py-2.5"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary-tint)] text-[11px] font-bold text-[var(--primary)]">
                              {idx + 1}
                            </span>
                            <span className="truncate text-[13px] font-medium text-[var(--text)]">
                              {label}
                            </span>
                            {option && option.shortLabel !== option.label ? (
                              <span className="hidden text-[11px] text-[var(--text-muted)] sm:inline">
                                ({option.shortLabel})
                              </span>
                            ) : null}
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={idx === 0}
                              aria-label={`Mover atalho ${label} para cima`}
                              onClick={() => moveMobileDockRoute(idx, -1)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-35"
                            >
                              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === uiPrefs.mobileDockRoutes.length - 1}
                              aria-label={`Mover atalho ${label} para baixo`}
                              onClick={() => moveMobileDockRoute(idx, 1)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-35"
                            >
                              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              disabled={!canRemove}
                              aria-label={`Remover atalho ${label} do menu mobile`}
                              onClick={() => toggleMobileDockRoute(route)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--danger-text)] disabled:opacity-35"
                            >
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ol>

                  <div className="space-y-1.5 pt-1">
                    <p className="text-[11px] font-medium text-[var(--text-muted)]">
                      Atalhos disponíveis
                    </p>
                    <div className="flex flex-wrap gap-2" role="group" aria-label="Atalhos disponíveis para menu mobile">
                      {MOBILE_DOCK_OPTIONS.map((option) => {
                        const selected = uiPrefs.mobileDockRoutes.includes(option.href);
                        const atMax = uiPrefs.mobileDockRoutes.length >= MAX_MOBILE_DOCK_ROUTES;
                        const atMin = uiPrefs.mobileDockRoutes.length <= MIN_MOBILE_DOCK_ROUTES;
                        const disabled = (!selected && atMax) || (selected && atMin);
                        return (
                          <button
                            key={option.href}
                            type="button"
                            aria-pressed={selected}
                            disabled={disabled}
                            onClick={() => toggleMobileDockRoute(option.href)}
                            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-medium transition-colors disabled:opacity-45 ${
                              selected
                                ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--text)]'
                                : 'border-[var(--border)] bg-[var(--bg-muted)]/40 text-[var(--text-muted)] hover:border-[var(--primary)]/50 hover:text-[var(--text)]'
                            }`}
                          >
                            {selected ? (
                              <Check className="h-3 w-3 text-[var(--primary)]" aria-hidden="true" />
                            ) : null}
                            <span>{option.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </Card>
            </section>
          ) : null}

          {/* ================================================================ */}
          {/* 3. ACOMPANHAMENTO                                                */}
          {/* ================================================================ */}
          {form ? (
            <section id="cfg-acompanhamento" className="space-y-6 scroll-mt-28">
              <Card className="space-y-5 p-6 sm:p-7">
                <div className="space-y-1 border-b border-[var(--border)] pb-4">
                  <div className="flex items-center gap-2.5">
                    <Activity className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
                    <h2 className="font-display text-[26px] font-medium text-[var(--text)]">
                      Acompanhamento
                    </h2>
                  </div>
                  <p className="text-[12px] text-[var(--text-muted)]">
                    Regras de registro, conclusão de séries, descoberta e reaparecimento de títulos.
                  </p>
                </div>

                <div className="divide-y divide-[var(--border)]/60">
                  <div className="flex items-center justify-between gap-4 py-3.5 first:pt-0">
                    <div>
                      <p className="text-[14px] font-semibold text-[var(--text)]">
                        Perguntar a data assistida
                      </p>
                      <p className="text-[12px] text-[var(--text-muted)]">
                        Permite informar quando você assistiu ao registrar um filme ou episódio.
                      </p>
                    </div>
                    <Switch
                      checked={uiPrefs.askWatchedDate}
                      ariaLabel="Perguntar a data assistida"
                      onChange={(checked) => updateUiPrefs({ askWatchedDate: checked })}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4 py-3.5">
                    <div>
                      <p className="text-[14px] font-semibold text-[var(--text)]">
                        Comemorar séries concluídas
                      </p>
                      <p className="text-[12px] text-[var(--text-muted)]">
                        Exibe destaque especial quando você completa todos os episódios lançados de uma série.
                      </p>
                    </div>
                    <Switch
                      checked={uiPrefs.celebrateCompletedSeries}
                      ariaLabel="Comemorar séries concluídas"
                      onChange={(checked) => updateUiPrefs({ celebrateCompletedSeries: checked })}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4 py-3.5">
                    <div>
                      <p className="text-[14px] font-semibold text-[var(--text)]">
                        Ocultar assistidos na descoberta
                      </p>
                      <p className="text-[12px] text-[var(--text-muted)]">
                        Evita sugerir novamente títulos que já constam como assistidos na sua biblioteca.
                      </p>
                    </div>
                    <Switch
                      checked={uiPrefs.hideWatchedInDiscovery}
                      ariaLabel="Ocultar assistidos na descoberta"
                      onChange={(checked) => updateUiPrefs({ hideWatchedInDiscovery: checked })}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4 py-3.5">
                    <div className="space-y-1">
                      <p className="text-[14px] font-semibold text-[var(--text)]">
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

                  <div className="flex items-center justify-between gap-4 py-3.5">
                    <div className="space-y-1">
                      <p className="text-[14px] font-semibold text-[var(--text)]">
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

                  <div className="flex flex-wrap items-center justify-between gap-3 py-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <label
                          htmlFor="cfg-abandon"
                          className="text-[14px] font-semibold text-[var(--text)]"
                        >
                          Controlar séries inativas
                        </label>
                        <StatusIndicator
                          active={form.abandonAfterDays !== null}
                          activeLabel="Monitoramento ativo"
                          inactiveLabel="Desativado"
                        />
                      </div>
                      <p className="text-[12px] text-[var(--text-muted)]">
                        Auto-abandono de séries após dias sem interação.
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <input
                        id="cfg-abandon"
                        type="number"
                        min={1}
                        aria-label="Dias para considerar série abandonada"
                        disabled={form.abandonAfterDays === null}
                        value={form.abandonAfterDays === null ? '' : abandonDaysInput}
                        placeholder="Desativado"
                        onChange={(event) => {
                          const raw = event.target.value;
                          setAbandonDaysInput(raw);
                          const parsed = Number(raw);
                          if (raw.trim() !== '' && Number.isFinite(parsed) && parsed >= 1) {
                            updateFormDebounced({ abandonAfterDays: Math.trunc(parsed) });
                          }
                        }}
                        onBlur={() => {
                          if (form.abandonAfterDays === null) return;
                          const parsed = Number(abandonDaysInput);
                          const normalized =
                            abandonDaysInput.trim() !== '' && Number.isFinite(parsed) && parsed >= 1
                              ? Math.trunc(parsed)
                              : 90;
                          setAbandonDaysInput(String(normalized));
                          if (normalized !== form.abandonAfterDays) {
                            updateFormDebounced({ abandonAfterDays: normalized });
                          }
                        }}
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

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-4">
                    <div>
                      <p className="text-[14px] font-semibold text-[var(--text)]">
                        Dias para reaparecimento de títulos pulados
                      </p>
                      <p className="text-[12px] text-[var(--text-muted)]">
                        Define quando títulos pulados na descoberta podem voltar a aparecer.
                      </p>
                    </div>
                    <div
                      role="group"
                      aria-label="Dias para reaparecimento de títulos pulados"
                      className="flex items-center gap-2.5"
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
                                : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:border-[var(--primary)]/60 hover:text-[var(--text)]'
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
              </Card>
            </section>
          ) : null}

          {/* ================================================================ */}
          {/* 4. CONTEÚDO, GÊNEROS & STREAMINGS                                */}
          {/* ================================================================ */}
          <section id="cfg-conteudo" className="space-y-6 scroll-mt-28">
            {form ? (
              <Card className="space-y-5 p-6 sm:p-7">
                <div className="space-y-1 border-b border-[var(--border)] pb-4">
                  <div className="flex items-center gap-2.5">
                    <Globe className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
                    <h2 className="font-display text-[26px] font-medium text-[var(--text)]">
                      Conteúdo, Idioma & Classificação
                    </h2>
                  </div>
                  <p className="text-[12px] text-[var(--text-muted)]">
                    Idiomas, região do catálogo, classificação indicativa BR e formato dos episódios.
                  </p>
                </div>

                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="cfg-lang-ui"
                      className="block text-[13px] font-medium text-[var(--text)]"
                    >
                      Idioma da interface
                    </label>
                    <select
                      id="cfg-lang-ui"
                      value={form.languageUi || 'pt-BR'}
                      onChange={(e) => updateFormImmediate({ languageUi: e.target.value })}
                      className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-2 text-[13px] text-[var(--text)]"
                    >
                      <option value="pt-BR">Português (Brasil)</option>
                      <option value="en-US">English (US)</option>
                      <option value="es-ES">Español</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="cfg-lang-content"
                      className="block text-[13px] font-medium text-[var(--text)]"
                    >
                      Idioma dos títulos
                    </label>
                    <select
                      id="cfg-lang-content"
                      value={form.languageContent || 'pt-BR'}
                      onChange={(e) => updateFormImmediate({ languageContent: e.target.value })}
                      className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-2 text-[13px] text-[var(--text)]"
                    >
                      <option value="pt-BR">Português (Brasil)</option>
                      <option value="en-US">Inglês</option>
                      <option value="es-ES">Espanhol</option>
                      <option value="original">Original</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="cfg-region"
                      className="block text-[13px] font-medium text-[var(--text)]"
                    >
                      Região
                    </label>
                    <select
                      id="cfg-region"
                      value={uiPrefs.region}
                      onChange={(e) => updateUiPrefs({ region: e.target.value })}
                      className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-2 text-[13px] text-[var(--text)]"
                    >
                      <option value="BR">Brasil</option>
                      <option value="PT">Portugal</option>
                      <option value="US">Estados Unidos</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="cfg-comment-lang"
                      className="block text-[13px] font-medium text-[var(--text)]"
                    >
                      Idioma dos comentários
                    </label>
                    <select
                      id="cfg-comment-lang"
                      value={uiPrefs.commentLanguages}
                      onChange={(e) => updateUiPrefs({ commentLanguages: e.target.value })}
                      className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-2 text-[13px] text-[var(--text)]"
                    >
                      <option value="ALL">Todos os idiomas</option>
                      <option value="pt">Português</option>
                      <option value="en">Inglês</option>
                      <option value="es">Espanhol</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="cfg-max-cert-movie"
                      className="block text-[13px] font-medium text-[var(--text)]"
                    >
                      Classificação máxima (BR) — Filmes
                    </label>
                    <select
                      id="cfg-max-cert-movie"
                      value={
                        form.maxCertificationMovie === null
                          ? 'NULL'
                          : String(form.maxCertificationMovie)
                      }
                      onChange={(event) => {
                        const val =
                          event.target.value === 'NULL' ? null : Number(event.target.value);
                        updateFormImmediate({ maxCertificationMovie: val });
                      }}
                      className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-2 text-[13px] text-[var(--text)]"
                    >
                      <option value="NULL">Sem limite</option>
                      {BR_AGE_SCALE.map((age) => (
                        <option key={age} value={String(age)}>
                          {formatBrAgeLabel(age)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="cfg-max-cert-series"
                      className="block text-[13px] font-medium text-[var(--text)]"
                    >
                      Classificação máxima (BR) — Séries
                    </label>
                    <select
                      id="cfg-max-cert-series"
                      value={
                        form.maxCertificationSeries === null
                          ? 'NULL'
                          : String(form.maxCertificationSeries)
                      }
                      onChange={(event) => {
                        const val =
                          event.target.value === 'NULL' ? null : Number(event.target.value);
                        updateFormImmediate({ maxCertificationSeries: val });
                      }}
                      className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-2 text-[13px] text-[var(--text)]"
                    >
                      <option value="NULL">Sem limite</option>
                      {BR_AGE_SCALE.map((age) => (
                        <option key={age} value={String(age)}>
                          {formatBrAgeLabel(age)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid gap-3 border-t border-[var(--border)]/60 pt-4 sm:grid-cols-2">
                  <div className="flex items-center justify-between gap-4 rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)]/50 px-4 py-3">
                    <div className="space-y-1">
                      <p className="text-[14px] font-semibold text-[var(--text)]">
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

                  <div className="flex items-center justify-between gap-4 rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)]/50 px-4 py-3">
                    <div className="space-y-0.5">
                      <p className="text-[14px] font-semibold text-[var(--text)]">Conteúdo adulto</p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Permite títulos +18 fora do filtro familiar padrão.
                      </p>
                    </div>
                    <Switch
                      checked={uiPrefs.adultContent}
                      ariaLabel="Conteúdo adulto"
                      onChange={(checked) => updateUiPrefs({ adultContent: checked })}
                    />
                  </div>
                </div>

                {/* Formato dos números de episódios */}
                <div className="space-y-2.5 border-t border-[var(--border)]/60 pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[14px] font-semibold text-[var(--text)]">
                        Formato dos números de episódios
                      </p>
                      <p className="text-[12px] text-[var(--text-muted)]">
                        Prévia ao vivo: <strong>{formatEpisodeCode(4, 1, uiPrefs.episodeNumberFormat)}</strong>
                      </p>
                    </div>
                    <div
                      role="group"
                      aria-label="Formato dos números de episódios"
                      className="inline-flex flex-wrap gap-1.5"
                    >
                      {EPISODE_FORMAT_OPTIONS.map((opt) => {
                        const active = uiPrefs.episodeNumberFormat === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            aria-pressed={active}
                            onClick={() => updateUiPrefs({ episodeNumberFormat: opt.value })}
                            className={`rounded-[8px] border px-3 py-1.5 text-xs font-semibold transition-colors ${
                              active
                                ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]'
                                : 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)] hover:text-[var(--text)]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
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
            ) : null}

            {/* Meus streamings */}
            {providers.length > 0
              ? (() => {
                  const selectedOthers = otherProviders.filter((p) =>
                    selectedProviderIds.includes(p.id),
                  );
                  const searchLower = providerSearch.trim().toLowerCase();
                  const visibleProviders = searchLower
                    ? [...featuredProviders, ...otherProviders].filter((p) =>
                        p.name.toLowerCase().includes(searchLower),
                      )
                    : showAllProviders
                      ? [...featuredProviders, ...otherProviders]
                      : [...featuredProviders, ...selectedOthers];
                  const hiddenCount = otherProviders.length - selectedOthers.length;

                  return (
                    <Card className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
                        <div className="flex items-center gap-2.5">
                          <Tv className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
                          <div>
                            <h2 className="font-display text-[26px] font-medium text-[var(--text)]">
                              Meus streamings
                            </h2>
                            <p className="text-[12px] text-[var(--text-muted)]">
                              Serviços mais populares primeiro — selecione os que você assina.
                            </p>
                          </div>
                        </div>

                        {selectedProviderIds.length > 0 ? (
                          <Button
                            type="button"
                            variant="ghost"
                            className="h-8 px-3 text-xs"
                            onClick={handleClearAllProviders}
                          >
                            Desmarcar tudo
                          </Button>
                        ) : null}
                      </div>

                      <div className="relative max-w-xs">
                        <Search
                          className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
                          aria-hidden="true"
                        />
                        <input
                          type="search"
                          value={providerSearch}
                          onChange={(e) => setProviderSearch(e.target.value)}
                          placeholder="Buscar serviço de streaming..."
                          aria-label="Buscar serviço de streaming"
                          className="h-9 w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] pr-3 pl-8 text-xs text-[var(--text)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none"
                        />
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
                                  loading="lazy"
                                  decoding="async"
                                  className="h-4 w-4 shrink-0 rounded-[3px] object-cover"
                                />
                              ) : null}
                              <span>{provider.name}</span>
                            </button>
                          );
                        })}
                      </div>

                      {!searchLower &&
                      otherProviders.length > 0 &&
                      (showAllProviders || hiddenCount > 0) ? (
                        <div className="pt-1">
                          <button
                            type="button"
                            aria-expanded={showAllProviders}
                            onClick={() => setShowAllProviders((prev) => !prev)}
                            className="inline-flex items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-1.5 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--primary)]/45"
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
                })()
              : null}

            {/* Gêneros favoritos (chips visuais com ícones + 3 estados) */}
            {genres.length > 0 ? (
              <Card className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
                  <div>
                    <h2 className="font-display text-[26px] font-medium text-[var(--text)]">
                      Gêneros favoritos
                    </h2>
                    <p className="text-[12px] text-[var(--text-muted)]">
                      Defina cada gênero como Explorar, Neutro ou Evitar — salvo automaticamente.
                    </p>
                  </div>
                  <Link
                    href="/onboarding?force=1"
                    className="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--primary)]/40 bg-[var(--primary-tint)] px-3.5 py-2 text-xs font-semibold text-[var(--text)] hover:border-[var(--primary)]"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
                    Refazer personalização inicial
                  </Link>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {genres.map((genre) => {
                    const mode = genreModes[genre.id] ?? 'NEUTRAL';
                    const GenreIcon = getGenreIcon(genre.name);
                    return (
                      <div
                        key={genre.id}
                        className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-2.5"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--bg-elevated)] text-[var(--primary)]">
                            <GenreIcon className="h-3.5 w-3.5" aria-hidden="true" />
                          </span>
                          <span className="truncate text-[13px] font-medium text-[var(--text)]">
                            {genre.name}
                          </span>
                        </div>
                        <div
                          role="group"
                          aria-label={`Preferência para ${genre.name}`}
                          className="inline-flex shrink-0 rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] p-0.5"
                        >
                          {(
                            [
                              { nextMode: 'EXPLORE' as const, label: 'Explorar' },
                              { nextMode: 'NEUTRAL' as const, label: 'Neutro' },
                              { nextMode: 'AVOID' as const, label: 'Evitar' },
                            ] as const
                          ).map((opt) => {
                            const isCurrent = mode === opt.nextMode;
                            return (
                              <button
                                key={opt.nextMode}
                                type="button"
                                aria-label={`${genre.name}: ${opt.label}`}
                                aria-pressed={isCurrent}
                                onClick={() => handleGenreModeChange(genre.id, opt.nextMode)}
                                className={`rounded-[5px] px-2 py-1 text-[10px] font-semibold transition-colors ${
                                  isCurrent
                                    ? opt.nextMode === 'AVOID'
                                      ? 'bg-[var(--danger-bg)] text-[var(--danger-text)]'
                                      : opt.nextMode === 'EXPLORE'
                                        ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                                        : 'bg-[var(--bg-muted)] text-[var(--text)]'
                                    : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                                }`}
                              >
                                {opt.label}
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
          </section>

          {/* ================================================================ */}
          {/* 5. NOTIFICAÇÕES                                                  */}
          {/* ================================================================ */}
          <section id="cfg-notificacoes" className="scroll-mt-28">
            <Card className="space-y-6 p-6 sm:p-7">
              <div className="flex items-center gap-2.5 border-b border-[var(--border)] pb-4">
                <Bell className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
                <div>
                  <h2 className="font-display text-[26px] font-medium text-[var(--text)]">
                    Notificações
                  </h2>
                  <p className="text-[12px] text-[var(--text-muted)]">
                    Controle lembretes, lançamentos, e-mails, alertas sociais e horário silencioso.
                  </p>
                </div>
              </div>

              {/* Subgrupo Lembretes & Lançamentos */}
              <div className="space-y-3">
                <p className="eyebrow">LEMBRETES & LANÇAMENTOS</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {reminderNotificationRows.map((pref) => (
                    <div
                      key={pref.category}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] p-3.5"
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
                        className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--text)] disabled:opacity-50"
                      >
                        <option value="INSTANT">Imediata</option>
                        <option value="DAILY">Diária</option>
                        <option value="WEEKLY">Semanal</option>
                        <option value="OFF">Desativada</option>
                      </select>
                    </div>
                  ))}
                </div>

                <div className="grid gap-3 pt-1 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="cfg-reminder-lead"
                      className="block text-[13px] font-medium text-[var(--text)]"
                    >
                      Notificar-me antes
                    </label>
                    <select
                      id="cfg-reminder-lead"
                      value={uiPrefs.reminderLeadTime}
                      onChange={(e) =>
                        updateUiPrefs({
                          reminderLeadTime: e.target.value as ReminderLeadTimeOption,
                        })
                      }
                      className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-2 text-[13px] text-[var(--text)]"
                    >
                      <option value="AT_RELEASE">No lançamento</option>
                      <option value="1H_BEFORE">1h antes</option>
                      <option value="1D_BEFORE">1 dia antes</option>
                      <option value="3D_BEFORE">3 dias antes</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="cfg-reminder-time"
                      className="block text-[13px] font-medium text-[var(--text)]"
                    >
                      Horário do lembrete
                    </label>
                    <input
                      id="cfg-reminder-time"
                      type="time"
                      value={uiPrefs.reminderTime}
                      onChange={(e) => updateUiPrefs({ reminderTime: e.target.value || '20:00' })}
                      className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-2 text-[13px] text-[var(--text)]"
                    />
                  </div>
                </div>
              </div>

              {/* Subgrupo E-mail */}
              <div className="space-y-3 border-t border-[var(--border)]/60 pt-5">
                <p className="eyebrow">E-MAIL</p>
                <div className="flex items-center justify-between gap-4 rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)]/60 px-4 py-3">
                  <div>
                    <p className="text-[13px] font-semibold text-[var(--text)]">
                      Atualizações por e-mail
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Resumo semanal, alertas de estreia e avisos da sua conta.
                    </p>
                  </div>
                  <Switch
                    checked={emailNotificationsEnabled}
                    ariaLabel="Atualizações por e-mail"
                    size="sm"
                    onChange={(checked) => void handleEmailNotificationsToggle(checked)}
                  />
                </div>
              </div>

              {/* Subgrupo Social & Coop */}
              <div className="space-y-3 border-t border-[var(--border)]/60 pt-5">
                <p className="eyebrow">SOCIAL & CLAQUET MATCH</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] p-3.5">
                    <div className="flex items-center gap-3">
                      <Switch
                        checked={coopNotification.enabled}
                        size="sm"
                        ariaLabel="Ativar Claquet Match"
                        onChange={(checked) =>
                          handleNotificationUpdate('COOP', { enabled: checked })
                        }
                      />
                      <span className="text-[13px] font-medium text-[var(--text)]">Claquet Match</span>
                    </div>
                    <select
                      aria-label="Frequência de Claquet Match"
                      value={coopNotification.frequency}
                      disabled={!coopNotification.enabled}
                      onChange={(event) =>
                        handleNotificationUpdate('COOP', {
                          frequency: event.target.value as NotificationFrequency,
                        })
                      }
                      className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--text)] disabled:opacity-50"
                    >
                      <option value="INSTANT">Imediata</option>
                      <option value="DAILY">Diária</option>
                      <option value="WEEKLY">Semanal</option>
                      <option value="OFF">Desativada</option>
                    </select>
                  </div>

                  {systemNotification ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] p-3.5">
                      <div className="flex items-center gap-3">
                        <Switch
                          checked={systemNotification.enabled}
                          size="sm"
                          ariaLabel="Ativar Avisos do sistema"
                          onChange={(checked) =>
                            handleNotificationUpdate('SYSTEM', { enabled: checked })
                          }
                        />
                        <span className="text-[13px] font-medium text-[var(--text)]">
                          Avisos do sistema
                        </span>
                      </div>
                      <select
                        aria-label="Frequência de Avisos do sistema"
                        value={systemNotification.frequency}
                        disabled={!systemNotification.enabled}
                        onChange={(event) =>
                          handleNotificationUpdate('SYSTEM', {
                            frequency: event.target.value as NotificationFrequency,
                          })
                        }
                        className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--text)] disabled:opacity-50"
                      >
                        <option value="INSTANT">Imediata</option>
                        <option value="DAILY">Diária</option>
                        <option value="WEEKLY">Semanal</option>
                        <option value="OFF">Desativada</option>
                      </select>
                    </div>
                  ) : null}
                </div>
              </div>

              {/* Subgrupo Horário silencioso */}
              <div className="space-y-3 border-t border-[var(--border)]/60 pt-5">
                <p className="eyebrow">HORÁRIO SILENCIOSO (22:00–08:00)</p>
                <div className="flex items-center justify-between gap-4 rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)]/60 px-4 py-3.5">
                  <div className="flex items-start gap-2.5">
                    <Moon className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary)]" aria-hidden="true" />
                    <div>
                      <p className="text-[13px] font-semibold text-[var(--text)]">
                        Ativar horário silencioso (22:00–08:00)
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        As notificações da noite chegam juntas de manhã.
                      </p>
                    </div>
                  </div>
                  <Switch
                    checked={uiPrefs.quietHoursEnabled}
                    ariaLabel="Horário silencioso (22:00–08:00)"
                    size="sm"
                    onChange={(checked) => updateUiPrefs({ quietHoursEnabled: checked })}
                  />
                </div>
              </div>
            </Card>
          </section>

          {/* ================================================================ */}
          {/* 6. DADOS & IMPORTAÇÃO                                            */}
          {/* ================================================================ */}
          <section id="cfg-dados" className="space-y-6 scroll-mt-28">
            <Card className="space-y-6 p-6 sm:p-7">
              <div className="flex items-center gap-2.5 border-b border-[var(--border)] pb-4">
                <Database className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
                <div>
                  <h2 className="font-display text-[26px] font-medium text-[var(--text)]">
                    Dados & Importação
                  </h2>
                  <p className="text-[12px] text-[var(--text-muted)]">
                    Traga históricos de outros aplicativos, crie backups e gerencie seus registros.
                  </p>
                </div>
              </div>

              {/* Importar dados */}
              <div className="space-y-3">
                <p className="eyebrow">IMPORTAR DADOS</p>
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)]/50 p-4">
                  <div className="space-y-0.5">
                    <p className="text-[13px] font-semibold text-[var(--text)]">
                      Letterboxd, IMDb, Trakt, TV Time e Netflix
                    </p>
                    <p className="text-[12px] text-[var(--text-muted)]">
                      Importe CSV ou JSON com prévia automática antes de salvar.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="primary"
                      className="h-9 px-3 text-xs"
                      onClick={() => {
                        setImportModalMode('DATA');
                        setImportModalOpen(true);
                      }}
                    >
                      <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      Importar dados
                    </Button>
                    <Link
                      href="/historico?import=1"
                      className="inline-flex h-8 items-center rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 text-xs font-semibold text-[var(--text)] hover:border-[var(--primary)]/50"
                    >
                      Abrir em Histórico →
                    </Link>
                  </div>
                </div>
              </div>

              {/* Backup & Exportação */}
              <div className="space-y-3 border-t border-[var(--border)]/60 pt-5">
                <p className="eyebrow">BACKUP & EXPORTAÇÃO</p>
                <div className="flex flex-wrap items-center gap-2.5">
                  <Button
                    type="button"
                    variant="secondary"
                    className="h-9 px-3 text-xs"
                    disabled={exportBusy !== null}
                    onClick={() => void handleExportData('JSON')}
                  >
                    {exportBusy === 'JSON' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    Criar backup (JSON)
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    className="h-9 px-3 text-xs"
                    disabled={exportBusy !== null}
                    onClick={() => void handleExportData('CSV')}
                  >
                    {exportBusy === 'CSV' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    Exportar como CSV
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-9 px-3 text-xs"
                    onClick={() => {
                      setImportModalMode('BACKUP');
                      setImportModalOpen(true);
                    }}
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    Restaurar backup
                  </Button>
                </div>
              </div>

              {/* Zona de perigo */}
              <div className="space-y-3 border-t border-[var(--danger-border)]/50 pt-5">
                <div className="flex items-center gap-2 text-[var(--danger-text)]">
                  <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                  <p className="text-xs font-bold uppercase tracking-wider">Zona de perigo</p>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-3">
                  {(['HISTORY', 'WISHLIST', 'COLLECTIONS'] as const).map((scope) => (
                    <button
                      key={scope}
                      type="button"
                      onClick={() => {
                        setResetScope(scope);
                        setResetConfirmText('');
                      }}
                      className="rounded-[10px] border border-[var(--danger-border)] bg-[var(--danger-bg)] p-3.5 text-left transition-colors hover:bg-[var(--danger-bg)]/80"
                    >
                      <p className="text-[12px] font-semibold text-[var(--danger-text)]">
                        {RESET_SCOPE_COPY[scope].buttonLabel}
                      </p>
                      <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                        {RESET_SCOPE_COPY[scope].description}
                      </p>
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--danger-border)] bg-[var(--danger-bg)] p-4">
                  <div>
                    <p className="text-[13px] font-bold text-[var(--danger-text)]">
                      {RESET_SCOPE_COPY.ALL.title}
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {RESET_SCOPE_COPY.ALL.description}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setResetScope('ALL');
                      setResetConfirmText('');
                    }}
                    className="h-9 border-[var(--danger-border)] px-3 text-xs text-[var(--danger-text)] hover:bg-[var(--danger-bg)]"
                  >
                    Excluir todos os dados
                  </Button>
                </div>
              </div>
            </Card>
          </section>

          {/* ================================================================ */}
          {/* 7. SOBRE & SUPORTE                                               */}
          {/* ================================================================ */}
          <section id="cfg-sobre" className="space-y-6 scroll-mt-28">
            <Card className="space-y-6 p-6 sm:p-7">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
                <div className="flex items-center gap-2.5">
                  <Info className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
                  <div>
                    <h2 className="font-display text-[26px] font-medium text-[var(--text)]">
                      Sobre & Suporte
                    </h2>
                    <p className="text-[12px] text-[var(--text-muted)]">
                      Versão do aplicativo, atribuições de catálogo e perguntas frequentes.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="primary">Claquet {nativeVersionLabel ?? `v${APP_VERSION}`}</Badge>
                  <Button
                    type="button"
                    variant="secondary"
                    className="h-8 px-3 text-xs"
                    disabled={checkingUpdate}
                    onClick={() => void handleCheckForUpdates()}
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    {checkingUpdate ? 'Verificando...' : 'Verificar atualizações'}
                  </Button>
                </div>
              </div>

              {updateStatusMessage ? (
                <p
                  role="status"
                  aria-live="polite"
                  className="rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)]/50 px-3.5 py-2.5 text-xs font-medium text-[var(--text)]"
                >
                  {updateStatusMessage}
                </p>
              ) : null}

              {/* Atribuição obrigatória TMDB + Watchmode + Trakt */}
              <div className="space-y-2 rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)]/60 p-4 text-xs text-[var(--text-muted)]">
                <p className="font-semibold text-[var(--text)]">
                  Atribuições de dados (TMDB API · CC BY-NC 4.0)
                </p>
                <p>
                  Este produto utiliza a API do TMDB (The Movie Database) sob licença{' '}
                  <strong className="text-[var(--text)]">CC BY-NC 4.0</strong>, mas não é endossado
                  nem certificado pelo TMDB.
                </p>
                <p>
                  Disponibilidade de streaming no Brasil fornecida por{' '}
                  <strong className="text-[var(--text)]">Watchmode</strong>. Tendências e
                  sincronização opcional de histórico fornecidas por{' '}
                  <strong className="text-[var(--text)]">Trakt</strong>.
                </p>
              </div>

              {/* Changelog resumido */}
              <div className="space-y-2.5">
                <p className="eyebrow">NOVIDADES & CHANGELOG</p>
                <div className="grid gap-2.5 sm:grid-cols-3">
                  <div className="rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)]/40 p-3.5">
                    <Badge variant="primary">v{APP_VERSION}</Badge>
                    <p className="mt-2 text-xs font-semibold text-[var(--text)]">
                      X-Ray, Zoom, Sleep Timer &amp; Sessões
                    </p>
                    <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                      Claquet X-Ray no player, modo Zoom, Sleep Timer, registro de sessões com episódio e plataforma, e verificador de atualizações.
                    </p>
                  </div>
                  <div className="rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)]/40 p-3.5">
                    <Badge>v1.10.33</Badge>
                    <p className="mt-2 text-xs font-semibold text-[var(--text)]">
                      DLNA &amp; Alto Contraste
                    </p>
                    <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                      Transmissão DLNA para Smart TVs, modo Alto Contraste aprimorado e melhorias de foco e estabilidade em Android TV, Tizen e webOS.
                    </p>
                  </div>
                  <div className="rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)]/40 p-3.5">
                    <Badge>v1.10.32</Badge>
                    <p className="mt-2 text-xs font-semibold text-[var(--text)]">
                      Mata-Mata &amp; Claquet Sofá
                    </p>
                    <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                      Torneio Mata-Mata para escolher o próximo filme, modo Claquet Sofá para decisões em grupo e pareamento aprimorado na TV.
                    </p>
                  </div>
                </div>
              </div>

              {/* FAQ rápido colapsável (recolhido por padrão) */}
              <div className="space-y-2">
                <button
                  type="button"
                  aria-expanded={faqSectionOpen}
                  onClick={() => setFaqSectionOpen((prev) => !prev)}
                  className="flex w-full items-center justify-between rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)]/30 px-4 py-3 text-left transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <span className="eyebrow">PERGUNTAS FREQUENTES</span>
                  {faqSectionOpen ? (
                    <ChevronUp className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
                  )}
                </button>
                {faqSectionOpen ? (
                  <div className="divide-y divide-[var(--border)] overflow-hidden rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)]/30">
                    {FAQ_ITEMS.map((item) => {
                      const isOpen = openFaqId === item.id;
                      return (
                        <div key={item.id}>
                          <button
                            type="button"
                            aria-expanded={isOpen}
                            onClick={() => setOpenFaqId((prev) => (prev === item.id ? null : item.id))}
                            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-xs font-semibold text-[var(--text)] hover:bg-[var(--bg-hover)]"
                          >
                            <span className="flex items-center gap-2">
                              <HelpCircle className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
                              <span>{item.question}</span>
                            </span>
                            {isOpen ? (
                              <ChevronUp className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                            )}
                          </button>
                          {isOpen ? (
                            <p className="border-t border-[var(--border-subtle)] px-4 py-3 text-xs leading-relaxed text-[var(--text-muted)]">
                              {item.answer}
                            </p>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>

              {/* Links legais */}
              <div className="flex flex-wrap items-center gap-4 border-t border-[var(--border)]/60 pt-4 text-xs font-semibold">
                <Link href="/privacidade" className="text-[var(--primary)] hover:underline">
                  Política de Privacidade
                </Link>
                <Link href="/termos" className="text-[var(--primary)] hover:underline">
                  Termos de Uso
                </Link>
              </div>
            </Card>
          </section>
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

      <ImportHistoryModal
        open={importModalOpen}
        defaultMode={importModalMode}
        onClose={() => setImportModalOpen(false)}
        onImported={() => {
          clearApiResponseCache();
          window.dispatchEvent(new Event('claquet:library-updated'));
          setFeedback('Importação concluída e adicionada à sua biblioteca.');
        }}
      />

      {/* Modal confirmar reset de dados */}
      <Modal
        open={Boolean(resetScope)}
        onClose={() => {
          setResetScope(null);
          setResetConfirmText('');
        }}
        title={resetScope ? RESET_SCOPE_COPY[resetScope].title : 'Confirmar limpeza'}
        description={resetScope ? RESET_SCOPE_COPY[resetScope].description : undefined}
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--text-muted)]">
            Esta ação não pode ser desfeita. Digite{' '}
            <strong className="text-[var(--text)]">CONFIRMAR</strong> abaixo para prosseguir:
          </p>
          <Input
            label="Confirmação"
            name="resetConfirm"
            value={resetConfirmText}
            onChange={(e) => setResetConfirmText(e.target.value)}
            placeholder="CONFIRMAR"
          />
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              disabled={resetBusy}
              onClick={() => {
                setResetScope(null);
                setResetConfirmText('');
              }}
            >
              Cancelar
            </Button>
            <Button
              variant="primary"
              disabled={resetBusy || resetConfirmText.trim().toUpperCase() !== 'CONFIRMAR'}
              onClick={() => void handleConfirmResetData()}
            >
              {resetBusy ? 'Processando...' : 'Confirmar limpeza'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal confirmar exclusão da conta */}
      <Modal
        open={deleteModalOpen}
        onClose={() => {
          setDeleteModalOpen(false);
          setDeleteConfirmText('');
        }}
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
      {updateModalInfo ? (
        <TVUpdateModal
          updateInfo={updateModalInfo}
          onClose={() => setUpdateModalInfo(null)}
        />
      ) : null}
    </div>
  );
}
