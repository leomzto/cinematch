'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Loader2,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Store,
  Sun,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  importCinestreamAddon,
  installStoreAddon,
  listAddonStoreAddons,
  listCinestreamAddons,
  removeCinestreamAddon,
  updateCinestreamAddonPreference,
  type CinestreamAddonView,
  type DirectoryAddonSummary,
} from '@/lib/cinestream-addons-api';
import {
  detectPlayerPlatform,
  getAvailableEnginesForPlatform,
  getEngineDisplayLabel,
  type PlayerPreferenceEngine,
} from '@/lib/player-engine';
import { checkAndroidAppUpdate } from './TVUpdateModal';
import {
  CLAQUET_APP_VERSION,
  getTVDiagnosticErrors,
  type TVDiagnosticErrorEntry,
  type TVPreferences,
} from './tv-types';

interface TVSettingsViewProps {
  preferences: TVPreferences;
  onUpdatePreferences: (next: TVPreferences) => void;
  onClearLocalCache: () => void;
  onUpdateAvailable?: (info: {
    version: string;
    versionCode?: number;
    notes?: string;
    apkUrl?: string;
    mandatory?: boolean;
    sha256?: string;
  }) => void;
  platformLabel?: string;
}

interface AddonLatencyInfo {
  name: string;
  status: 'online' | 'offline' | 'checking';
  latencyMs: number | null;
}

interface DlnaDiagnosticsInfo {
  lastDeviceName?: string | null;
  lastStatus?: string;
  lastError?: string | null;
  lastUpnpCode?: number;
  lastLanIp?: string | null;
  lastUsedProxy?: boolean;
}

export function TVSettingsView({
  preferences,
  onUpdatePreferences,
  onClearLocalCache,
  onUpdateAvailable,
  platformLabel = 'Claquet TV+ Web / TV',
}: TVSettingsViewProps) {
  const [addons, setAddons] = useState<CinestreamAddonView[]>([]);
  const [loadingAddons, setLoadingAddons] = useState(true);
  const [manifestInput, setManifestInput] = useState('');
  const [imeUnlocked, setImeUnlocked] = useState<{ manifest: boolean; store: boolean }>({
    manifest: false,
    store: false,
  });
  const [importing, setImporting] = useState(false);
  const [addonFeedback, setAddonFeedback] = useState<string | null>(null);

  const [storeOpen, setStoreOpen] = useState(false);
  const [storeSearch, setStoreSearch] = useState('');
  const [storeAddons, setStoreAddons] = useState<DirectoryAddonSummary[]>([]);
  const [loadingStore, setLoadingStore] = useState(false);
  const [installingSlug, setInstallingSlug] = useState<string | null>(null);
  const [cacheClearedMsg, setCacheClearedMsg] = useState(false);

  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateFeedback, setUpdateFeedback] = useState<string | null>(null);
  const [lastUpdateCheck, setLastUpdateCheck] = useState<string | null>(null);
  const [addonLatencies, setAddonLatencies] = useState<AddonLatencyInfo[]>([
    { name: 'FenixFlix', status: 'checking', latencyMs: null },
    { name: 'SubDL', status: 'checking', latencyMs: null },
    { name: 'Streailer', status: 'checking', latencyMs: null },
    { name: 'King Cine', status: 'checking', latencyMs: null },
  ]);
  const [dlnaDiag, setDlnaDiag] = useState<DlnaDiagnosticsInfo | null>(null);
  const [recentErrors, setRecentErrors] = useState<TVDiagnosticErrorEntry[]>([]);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [highContrast, setHighContrast] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem('claquet_tv_high_contrast') === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.tvHighContrast = highContrast ? 'true' : 'false';
    }
  }, [highContrast]);

  const toggleHighContrast = useCallback(() => {
    setHighContrast((prev) => {
      const next = !prev;
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem('claquet_tv_high_contrast', next ? 'true' : 'false');
        } catch {
          // ignore
        }
      }
      if (typeof document !== 'undefined') {
        document.documentElement.dataset.tvHighContrast = next ? 'true' : 'false';
      }
      return next;
    });
  }, []);

  const isLight = preferences.theme === 'light';
  const playerPlatform = useMemo(() => detectPlayerPlatform(), []);
  const isAndroidPlatform =
    playerPlatform === 'android-tv' || playerPlatform === 'android-mobile';
  const playerEngineCycle = useMemo<PlayerPreferenceEngine[]>(() => {
    const available = getAvailableEnginesForPlatform(playerPlatform).map((opt) => opt.id);
    return ['auto', ...available];
  }, [playerPlatform]);
  const currentPreferredEngine: PlayerPreferenceEngine =
    preferences.preferredPlayerEngine && playerEngineCycle.includes(preferences.preferredPlayerEngine)
      ? preferences.preferredPlayerEngine
      : 'auto';
  const autoFallbackEnabled = preferences.autoFallbackPlayer !== false;
  const externalPlayerMode = preferences.externalPlayerMode ?? 'off';

  const loadDiagnostics = useCallback(async (loadedAddons?: CinestreamAddonView[]) => {
    setRecentErrors(getTVDiagnosticErrors());
    if (typeof window !== 'undefined') {
      try {
        setLastUpdateCheck(window.localStorage.getItem('claquet:tv-last-update-check'));
      } catch {
        // ignore
      }
      const cap = (window as unknown as {
        Capacitor?: {
          Plugins?: {
            ClaquetDlna?: {
              getDiagnostics?: () => Promise<DlnaDiagnosticsInfo>;
            };
          };
        };
      }).Capacitor;
      if (cap?.Plugins?.ClaquetDlna?.getDiagnostics) {
        try {
          const diag = await cap.Plugins.ClaquetDlna.getDiagnostics();
          setDlnaDiag(diag);
        } catch {
          // ignore
        }
      }
    }

    const sourceList = loadedAddons ?? addons;
    const baseTargets = ['FenixFlix', 'SubDL', 'Streailer', 'King Cine'];
    const extraTargets = sourceList
      .map((a) => a.name)
      .filter((name) => !baseTargets.some((b) => name.toLowerCase().includes(b.toLowerCase())));
    const targets = [...baseTargets, ...extraTargets];
    const results = await Promise.all(
      targets.map(async (targetName): Promise<AddonLatencyInfo> => {
        const match = sourceList.find((a) =>
          a.name.toLowerCase().includes(targetName.toLowerCase()),
        );
        const manifestUrl = (match as { manifestUrl?: string } | undefined)?.manifestUrl;
        if (!manifestUrl) {
          return {
            name: targetName,
            status: match?.enabledForUser ? 'online' : 'offline',
            latencyMs: null,
          };
        }
        const started = performance.now();
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timeoutId = controller ? setTimeout(() => controller.abort(), 4000) : null;
        try {
          const resp = await fetch(manifestUrl, {
            method: 'GET',
            cache: 'no-store',
            ...(controller ? { signal: controller.signal } : {}),
          });
          const elapsed = Math.round(performance.now() - started);
          return {
            name: targetName,
            status: resp.ok ? 'online' : 'offline',
            latencyMs: elapsed,
          };
        } catch {
          return {
            name: targetName,
            status: match?.enabledForUser ? 'online' : 'offline',
            latencyMs: null,
          };
        } finally {
          if (timeoutId) clearTimeout(timeoutId);
        }
      }),
    );
    setAddonLatencies(results);
  }, [addons]);

  const handleCheckUpdates = async () => {
    setCheckingUpdate(true);
    setUpdateFeedback(null);
    try {
      const tvPlatform =
        typeof document !== 'undefined' ? document.documentElement.dataset.tvPlatform : undefined;
      if (
        tvPlatform === 'tizen' ||
        tvPlatform === 'webos' ||
        playerPlatform === 'tizen' ||
        playerPlatform === 'webos'
      ) {
        const smartPlatform =
          tvPlatform === 'tizen' || playerPlatform === 'tizen' ? 'tizen' : 'webos';
        const pkgExt = smartPlatform === 'tizen' ? '.wgt' : '.ipk';
        const nowIso = new Date().toISOString();
        if (typeof window !== 'undefined') {
          try {
            window.localStorage.setItem('claquet:tv-last-update-check', nowIso);
          } catch {
            // ignore
          }
        }
        setLastUpdateCheck(nowIso);

        try {
          const resp = await fetch(`/api/app-version?platform=${smartPlatform}`, {
            cache: 'no-store',
          });
          if (!resp.ok) {
            throw new Error(`HTTP ${resp.status}`);
          }
          const data = (await resp.json()) as { version?: string };
          const normalizeVer = (v?: string) => (v ?? '').replace(/^v/i, '').trim();
          const parseParts = (v: string) =>
            v.split('.').map((n) => Number.parseInt(n, 10) || 0);
          const remoteVer = normalizeVer(data.version);
          const currentVer = normalizeVer(CLAQUET_APP_VERSION);
          const rParts = parseParts(remoteVer);
          const cParts = parseParts(currentVer);
          const isNewer =
            Boolean(remoteVer) &&
            (rParts[0] > cParts[0] ||
              (rParts[0] === cParts[0] && rParts[1] > cParts[1]) ||
              (rParts[0] === cParts[0] &&
                rParts[1] === cParts[1] &&
                rParts[2] > cParts[2]));

          if (isNewer) {
            setUpdateFeedback(
              `Nova versão v${remoteVer} disponível! Baixe o pacote ${pkgExt} atualizado no GitHub Releases e instale via ${smartPlatform === 'tizen' ? 'Tizen Studio / USB' : 'webOS Dev Manager / USB'}.`,
            );
          } else {
            setUpdateFeedback(`Você já está na última versão (${CLAQUET_APP_VERSION}).`);
          }
        } catch {
          setUpdateFeedback(
            `Não foi possível consultar atualizações agora. Smart TVs Tizen/webOS são atualizadas via pacote ${pkgExt}.`,
          );
        }
        return;
      }

      const update = await checkAndroidAppUpdate('tv', true);
      const nowIso = new Date().toISOString();
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem('claquet:tv-last-update-check', nowIso);
        } catch {
          // ignore
        }
      }
      setLastUpdateCheck(nowIso);

      if (update && onUpdateAvailable) {
        onUpdateAvailable({
          version: update.version,
          versionCode: update.versionCode,
          notes: update.changelog,
          apkUrl: update.apkUrl,
          mandatory: update.mandatory,
          sha256: update.sha256,
        });
        setUpdateFeedback(`Nova versão ${update.version} disponível.`);
      } else {
        setUpdateFeedback('App já está na versão mais recente.');
      }
    } catch {
      setUpdateFeedback('Não foi possível verificar atualizações agora. Tente novamente.');
    } finally {
      setCheckingUpdate(false);
    }
  };

  const loadAddons = useCallback(async () => {
    setLoadingAddons(true);
    try {
      const res = await listCinestreamAddons();
      const items = res.items ?? [];
      setAddons(items);
      void loadDiagnostics(items);
    } catch {
      // ignore
    } finally {
      setLoadingAddons(false);
    }
  }, []);

  useEffect(() => {
    void loadAddons();
  }, [loadAddons]);

  const loadStore = useCallback(async (q?: string) => {
    setLoadingStore(true);
    try {
      const res = await listAddonStoreAddons({
        limit: 18,
        search: q?.trim() || undefined,
        includeCatalogs: true,
      });
      setStoreAddons(res.addons ?? []);
    } catch {
      setStoreAddons([]);
    } finally {
      setLoadingStore(false);
    }
  }, []);

  useEffect(() => {
    if (!storeOpen) return;
    const delay = storeSearch.trim() ? 300 : 0;
    const timer = window.setTimeout(() => {
      void loadStore(storeSearch);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [storeOpen, storeSearch, loadStore]);

  const handleImportManifest = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = manifestInput.trim();
    if (!url) return;
    setImporting(true);
    setAddonFeedback(null);
    try {
      const res = await importCinestreamAddon(url);
      setManifestInput('');
      setAddonFeedback(`Add-on "${res.addon.name}" instalado e sincronizado.`);
      await loadAddons();
    } catch (err) {
      setAddonFeedback(err instanceof Error ? err.message : 'Falha ao importar manifesto.');
    } finally {
      setImporting(false);
    }
  };

  const handleToggleAddon = async (addon: CinestreamAddonView) => {
    setAddonFeedback(null);
    try {
      await updateCinestreamAddonPreference(addon.id, {
        enabled: !addon.enabledForUser,
      });
      await loadAddons();
    } catch (err) {
      setAddonFeedback(err instanceof Error ? err.message : 'Erro ao atualizar add-on.');
    }
  };

  const handleRemoveAddon = async (addon: CinestreamAddonView) => {
    setAddonFeedback(null);
    try {
      await removeCinestreamAddon(addon.id);
      await loadAddons();
    } catch (err) {
      setAddonFeedback(err instanceof Error ? err.message : 'Erro ao remover add-on.');
    }
  };

  const handleInstallFromStore = async (item: DirectoryAddonSummary) => {
    setInstallingSlug(item.slug);
    setAddonFeedback(null);
    try {
      const res = await installStoreAddon({
        uuidOrSlug: item.slug,
        manifestUrl: item.manifestUrl ?? undefined,
      });
      setAddonFeedback(`Add-on "${res.addon.name}" instalado da Loja.`);
      await loadAddons();
    } catch (err) {
      setAddonFeedback(err instanceof Error ? err.message : 'Erro ao instalar da Loja.');
    } finally {
      setInstallingSlug(null);
    }
  };

  const cardSurface = isLight
    ? 'border-slate-200 bg-white text-slate-900'
    : 'border-white/10 bg-white/5 text-white';

  return (
    <div className="space-y-6 pb-10">
      <div>
        <h1 className="text-2xl sm:text-3xl font-black tracking-tight">Configurações</h1>
        <p className="text-xs sm:text-sm opacity-65">
          Add-ons Stremio, reprodução, aparência e sincronização com o Claquet
        </p>
      </div>

      {/* 1. Add-ons & Loja de Addons */}
      <section className={`rounded-3xl border p-5 sm:p-6 space-y-5 ${cardSurface}`}>
        <div className="flex flex-wrap items-center justify-between">
          <div className="mr-3 mb-2">
            <h2 className="text-lg font-extrabold">Add-ons & Fontes de Streaming</h2>
            <p className="text-xs opacity-65">
              Todas as fontes instaladas são consultadas juntas e sincronizadas com sua conta
            </p>
          </div>
          <div data-tv-nav-row="settings-header" className="mb-2 flex items-center">
            <button
              type="button"
              aria-pressed={storeOpen}
              onClick={() => setStoreOpen((v) => !v)}
              className="mr-2 inline-flex touch-manipulation items-center rounded-xl bg-[#0064FF] px-4 py-2.5 text-sm font-bold text-white focus:outline-none focus:ring-2 focus:ring-[#0064FF]"
            >
              <Store className="mr-2 h-4 w-4" />
              {storeOpen ? 'Fechar Loja' : 'Abrir Loja de Addons'}
            </button>
            <button
              type="button"
              onClick={() => void loadAddons()}
              className={`touch-manipulation rounded-xl border p-2.5 focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                isLight
                  ? 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200'
                  : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
              }`}
              aria-label="Atualizar add-ons"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Instalar por URL de Manifesto */}
        <form data-tv-nav-row="settings-import" onSubmit={(e) => void handleImportManifest(e)} className="flex flex-col sm:flex-row">
          <input
            type="url"
            aria-label="URL do manifesto do add-on"
            readOnly={!imeUnlocked.manifest}
            value={manifestInput}
            onChange={(e) => setManifestInput(e.target.value)}
            onClick={() => setImeUnlocked((p) => ({ ...p, manifest: true }))}
            onKeyDown={(e) => {
              const code = e.keyCode || e.which;
              if ((e.key === 'Enter' || code === 13 || code === 23) && !imeUnlocked.manifest) {
                e.preventDefault();
                setImeUnlocked((p) => ({ ...p, manifest: true }));
              }
            }}
            onBlur={() => setImeUnlocked((p) => ({ ...p, manifest: false }))}
            placeholder="https://.../manifest.json (OK para editar)"
            className={`mb-2 sm:mb-0 sm:mr-2 flex-1 rounded-xl border px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#0064FF] ${
              isLight
                ? 'border-slate-300 bg-slate-50 text-slate-900'
                : 'border-white/15 bg-black/30 text-white'
            }`}
          />
          <button
            type="submit"
            disabled={importing}
            className="inline-flex touch-manipulation items-center justify-center rounded-xl bg-[#0064FF] px-4 py-2.5 text-sm font-bold text-white focus:outline-none focus:ring-2 focus:ring-[#0064FF] disabled:opacity-60"
          >
            {importing ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Plus className="mr-1.5 h-4 w-4" />}
            Instalar Manifesto
          </button>
        </form>

        {addonFeedback && (
          <p className="rounded-xl border border-[#0064FF]/40 bg-[#0064FF]/15 px-3.5 py-2 text-xs font-semibold">
            {addonFeedback}
          </p>
        )}

        {/* Loja de Addons integrada na TV/Web */}
        {storeOpen && (
          <div
            className={`space-y-3 rounded-2xl border p-4 ${
              isLight ? 'border-slate-200 bg-slate-50' : 'border-white/15 bg-black/25'
            }`}
          >
            <div data-tv-nav-row="settings-store-search" className="flex items-center">
              <Search className="mr-2 h-4 w-4 shrink-0 opacity-60" />
              <input
                type="text"
                aria-label="Buscar add-ons na loja"
                readOnly={!imeUnlocked.store}
                value={storeSearch}
                onChange={(e) => setStoreSearch(e.target.value)}
                onClick={() => setImeUnlocked((p) => ({ ...p, store: true }))}
                onKeyDown={(e) => {
                  const code = e.keyCode || e.which;
                  if ((e.key === 'Enter' || code === 13 || code === 23) && !imeUnlocked.store) {
                    e.preventDefault();
                    setImeUnlocked((p) => ({ ...p, store: true }));
                  }
                }}
                onBlur={() => setImeUnlocked((p) => ({ ...p, store: false }))}
                placeholder="Buscar na Loja de Addons (OK para editar)..."
                className="w-full bg-transparent text-sm outline-none"
              />
            </div>

            {loadingStore ? (
              <div className="flex items-center py-4 text-xs opacity-70">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Carregando catálogo da Loja...
              </div>
            ) : (
              <div data-tv-nav-row="settings-store-grid" data-tv-nav-wrap="true" className="flex flex-wrap -mx-1.5">
                {storeAddons.map((st) => (
                  <div
                    key={st.uuid}
                    className={`w-full sm:w-[calc(50%-12px)] lg:w-[calc(33.333%-12px)] mx-1.5 mb-2.5 flex flex-col justify-between rounded-xl border p-3 ${
                      isLight ? 'border-slate-200 bg-white' : 'border-white/10 bg-white/5'
                    }`}
                  >
                    <div className="mb-3">
                      <p className="truncate text-sm font-bold">{st.name}</p>
                      {st.description && (
                        <p className="mt-1 line-clamp-2 text-[11px] opacity-65">{st.description}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={installingSlug === st.slug}
                      onClick={() => void handleInstallFromStore(st)}
                      className="touch-manipulation rounded-lg bg-[#0064FF] px-3 py-2 text-sm font-bold text-white focus:outline-none focus:ring-2 focus:ring-[#0064FF] disabled:opacity-50"
                    >
                      {installingSlug === st.slug ? 'Instalando...' : 'Instalar'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Add-ons Instalados */}
        {loadingAddons ? (
          <div className="flex items-center text-xs opacity-70">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Carregando seus add-ons...
          </div>
        ) : (
          <div data-tv-nav-row="settings-addons" data-tv-nav-wrap="true" className="flex flex-wrap -mx-1.5">
            {addons.map((addon) => (
              <div
                key={addon.id}
                className={`w-full sm:w-[calc(50%-12px)] mx-1.5 mb-3 flex items-center justify-between rounded-2xl border p-3.5 ${
                  isLight ? 'border-slate-200 bg-slate-50' : 'border-white/10 bg-black/25'
                }`}
              >
                <div className="mr-3 min-w-0">
                  <div className="flex items-center">
                    <p className="mr-2 truncate text-sm font-bold">{addon.name}</p>
                    {addon.isGlobalDefault && (
                      <span
                        className={`rounded bg-[#0064FF]/20 px-1.5 py-0.5 text-[10px] font-bold ${
                          isLight ? 'text-[#0050cc]' : 'text-[#3b82f6]'
                        }`}
                      >
                        Padrão
                      </span>
                    )}
                  </div>
                  <p className="truncate text-[11px] opacity-65">
                    v{addon.version} • {addon.resources.join(', ') || 'stream'}
                  </p>
                </div>

                <div className="flex shrink-0 items-center">
                  <button
                    type="button"
                    aria-pressed={addon.enabledForUser}
                    onClick={() => void handleToggleAddon(addon)}
                    className={`touch-manipulation rounded-lg border px-3 py-1.5 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                      addon.canUninstall ? 'mr-2 ' : ''
                    }${
                      addon.enabledForUser
                        ? isLight
                          ? 'border-emerald-600/50 bg-emerald-500/15 text-emerald-800'
                          : 'border-emerald-500/40 bg-emerald-500/20 text-emerald-400'
                        : isLight
                          ? 'border-slate-300 bg-slate-200 text-slate-700'
                          : 'border-white/30 bg-[#111827] text-white'
                    }`}
                  >
                    {addon.enabledForUser ? 'Ativo' : 'Desativado'}
                  </button>
                  {addon.canUninstall && (
                    <button
                      type="button"
                      aria-label={`Remover addon ${addon.name}`}
                      onClick={() => void handleRemoveAddon(addon)}
                      className={`touch-manipulation rounded-lg bg-rose-500/15 p-1.5 hover:bg-rose-500/25 focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                        isLight ? 'text-rose-700' : 'text-rose-400'
                      }`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 2. Reprodução */}
      <section className={`rounded-3xl border p-5 sm:p-6 space-y-4 ${cardSurface}`}>
        <h2 className="text-lg font-extrabold">Reprodução (Player)</h2>
        <div data-tv-nav-row="settings-playback-selects" data-tv-nav-wrap="true" className="flex flex-wrap -mx-2">
          <div className="w-full sm:w-[calc(50%-16px)] lg:w-[calc(33.333%-16px)] mx-2 mb-4 space-y-1.5 text-xs font-semibold">
            <span className="opacity-70 block">Qualidade Preferida</span>
            <button
              type="button"
              onClick={() => {
                const order: Array<TVPreferences['defaultQuality']> = ['4K', '1080p', '720p'];
                const next = order[(order.indexOf(preferences.defaultQuality) + 1) % order.length];
                onUpdatePreferences({ ...preferences, defaultQuality: next });
              }}
              className={`flex w-full touch-manipulation items-center justify-between rounded-xl border p-2.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                isLight ? 'border-slate-300 bg-white' : 'border-white/30 bg-[#111827] text-white'
              }`}
            >
              <span>
                {preferences.defaultQuality === '4K'
                  ? '4K Ultra HD'
                  : preferences.defaultQuality === '1080p'
                    ? '1080p Full HD'
                    : '720p HD'}
              </span>
              <span className="text-[11px] opacity-60">OK alternar</span>
            </button>
          </div>

          <div className="w-full sm:w-[calc(50%-16px)] lg:w-[calc(33.333%-16px)] mx-2 mb-4 space-y-1.5 text-xs font-semibold">
            <span className="opacity-70 block">Áudio Preferido</span>
            <button
              type="button"
              onClick={() => {
                const cur = preferences.preferredAudioMode ?? (preferences.preferredAudio === 'en' ? 'legendado' : 'dublado');
                const mode = cur === 'dublado' ? 'legendado' : 'dublado';
                onUpdatePreferences({
                  ...preferences,
                  preferredAudioMode: mode,
                  preferredAudio: mode === 'legendado' ? 'en' : 'pt-BR',
                });
              }}
              className={`flex w-full touch-manipulation items-center justify-between rounded-xl border p-2.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                isLight ? 'border-slate-300 bg-white' : 'border-white/30 bg-[#111827] text-white'
              }`}
            >
              <span>
                {(preferences.preferredAudioMode ?? (preferences.preferredAudio === 'en' ? 'legendado' : 'dublado')) === 'dublado'
                  ? 'Dublado (PT-BR)'
                  : 'Legendado (Original)'}
              </span>
              <span className="text-[11px] opacity-60">OK alternar</span>
            </button>
          </div>

          <div className="w-full sm:w-[calc(50%-16px)] lg:w-[calc(33.333%-16px)] mx-2 mb-4 space-y-1.5 text-xs font-semibold">
            <span className="opacity-70 block">Legendas Padrão</span>
            <button
              type="button"
              onClick={() => {
                const order: Array<TVPreferences['subtitleLanguage']> = ['pt-BR', 'en', 'off'];
                const next = order[(order.indexOf(preferences.subtitleLanguage) + 1) % order.length];
                onUpdatePreferences({ ...preferences, subtitleLanguage: next });
              }}
              className={`flex w-full touch-manipulation items-center justify-between rounded-xl border p-2.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                isLight ? 'border-slate-300 bg-white' : 'border-white/30 bg-[#111827] text-white'
              }`}
            >
              <span>
                {preferences.subtitleLanguage === 'pt-BR'
                  ? 'Português (Brasil)'
                  : preferences.subtitleLanguage === 'en'
                    ? 'Inglês'
                    : 'Desativadas'}
              </span>
              <span className="text-[11px] opacity-60">OK alternar</span>
            </button>
          </div>

          <div className="w-full sm:w-[calc(50%-16px)] lg:w-[calc(33.333%-16px)] mx-2 mb-4 space-y-1.5 text-xs font-semibold">
            <span className="opacity-70 block">Tamanho da Legenda</span>
            <button
              type="button"
              onClick={() => {
                const order: Array<'sm' | 'md' | 'lg'> = ['sm', 'md', 'lg'];
                const cur = preferences.subtitleSize ?? 'md';
                const next = order[(order.indexOf(cur) + 1) % order.length];
                onUpdatePreferences({ ...preferences, subtitleSize: next });
              }}
              className={`flex w-full touch-manipulation items-center justify-between rounded-xl border p-2.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                isLight ? 'border-slate-300 bg-white' : 'border-white/30 bg-[#111827] text-white'
              }`}
            >
              <span>
                {(preferences.subtitleSize ?? 'md') === 'sm'
                  ? 'Pequena'
                  : (preferences.subtitleSize ?? 'md') === 'lg'
                    ? 'Grande'
                    : 'Média'}
              </span>
              <span className="text-[11px] opacity-60">OK alternar</span>
            </button>
          </div>

          <div className="w-full sm:w-[calc(50%-16px)] lg:w-[calc(33.333%-16px)] mx-2 mb-4 space-y-1.5 text-xs font-semibold">
            <span className="opacity-70 block">Sincronia de Legenda</span>
            <div className="flex items-center">
              <button
                type="button"
                aria-label="Diminuir atraso de legenda em 0,5 segundo"
                onClick={() =>
                  onUpdatePreferences({
                    ...preferences,
                    subtitleOffsetSec: Math.max(-2, Number(((preferences.subtitleOffsetSec ?? 0) - 0.5).toFixed(1))),
                  })
                }
                className={`mr-2 touch-manipulation rounded-xl border px-3.5 py-2 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                  isLight
                    ? 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200'
                    : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                }`}
              >
                -0.5s
              </button>
              <span className="mr-2 min-w-[56px] text-center text-sm font-extrabold">
                {(preferences.subtitleOffsetSec ?? 0) > 0
                  ? `+${(preferences.subtitleOffsetSec ?? 0).toFixed(1)}s`
                  : `${(preferences.subtitleOffsetSec ?? 0).toFixed(1)}s`}
              </span>
              <button
                type="button"
                aria-label="Aumentar atraso de legenda em 0,5 segundo"
                onClick={() =>
                  onUpdatePreferences({
                    ...preferences,
                    subtitleOffsetSec: Math.min(2, Number(((preferences.subtitleOffsetSec ?? 0) + 0.5).toFixed(1))),
                  })
                }
                className={`touch-manipulation rounded-xl border px-3.5 py-2 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                  isLight
                    ? 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200'
                    : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
                }`}
              >
                +0.5s
              </button>
            </div>
          </div>
        </div>

        <div data-tv-nav-row="settings-autoplay" data-tv-nav-wrap="true" className="flex flex-wrap items-center pt-2">
          <button
            type="button"
            aria-pressed={preferences.autoplayNextEpisode}
            onClick={() =>
              onUpdatePreferences({
                ...preferences,
                autoplayNextEpisode: !preferences.autoplayNextEpisode,
              })
            }
            className={`mr-3 mb-2 inline-flex touch-manipulation items-center rounded-xl border px-4 py-2.5 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
              preferences.autoplayNextEpisode
                ? isLight
                  ? 'border-[#0064FF] bg-[#0064FF]/15 text-[#0050cc]'
                  : 'border-[#0064FF] bg-[#0064FF]/20 text-[#3b82f6]'
                : isLight
                  ? 'border-slate-300 bg-slate-100 text-slate-700'
                  : 'border-white/30 bg-[#111827] text-white'
            }`}
          >
            {preferences.autoplayNextEpisode && <Check className="mr-2 h-3.5 w-3.5" />}
            Autoplay Próximo Episódio
          </button>
        </div>
      </section>

      {/* 3. Aparência & Conta */}
      <section className={`rounded-3xl border p-5 sm:p-6 space-y-4 ${cardSurface}`}>
        <h2 className="text-lg font-extrabold">Aparência e Conta</h2>
        <div data-tv-nav-row="settings-theme" data-tv-nav-wrap="true" className="flex flex-wrap items-center">
          <button
            type="button"
            aria-pressed={isLight}
            onClick={() =>
              onUpdatePreferences({
                ...preferences,
                theme: preferences.theme === 'dark' ? 'light' : 'dark',
              })
            }
            className={`mr-3 mb-2 inline-flex touch-manipulation items-center rounded-xl border px-4 py-2.5 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
              isLight
                ? 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200'
                : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
            }`}
          >
            {isLight ? <Moon className="mr-2 h-4 w-4" /> : <Sun className="mr-2 h-4 w-4" />}
            Tema: {isLight ? 'Light Mode' : 'Dark Mode'}
          </button>

          <button
            type="button"
            onClick={() =>
              onUpdatePreferences({
                ...preferences,
                cardDensity: preferences.cardDensity === 'comfortable' ? 'compact' : 'comfortable',
              })
            }
            className={`mr-3 mb-2 inline-flex touch-manipulation items-center rounded-xl border px-4 py-2.5 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
              isLight
                ? 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200'
                : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
            }`}
          >
            Densidade: {preferences.cardDensity === 'comfortable' ? 'Confortável' : 'Compacta'}
          </button>

          <button
            type="button"
            aria-pressed={highContrast}
            onClick={toggleHighContrast}
            className={`mr-3 mb-2 inline-flex touch-manipulation items-center rounded-xl border px-4 py-2.5 text-sm font-bold transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
              highContrast
                ? isLight
                  ? 'border-[#0064FF] bg-[#0064FF]/15 text-[#0050cc]'
                  : 'border-[#ffd60a] bg-[#ffd60a]/15 text-[#ffd60a]'
                : isLight
                  ? 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200'
                  : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
            }`}
          >
            Alto Contraste 10-Foot: {highContrast ? 'Ativado' : 'Desativado'}
          </button>

          <button
            type="button"
            aria-pressed={preferences.introSplashEnabled}
            onClick={() =>
              onUpdatePreferences({
                ...preferences,
                introSplashEnabled: !preferences.introSplashEnabled,
              })
            }
            className={`mr-3 mb-2 inline-flex touch-manipulation items-center rounded-xl border px-4 py-2.5 text-sm font-bold transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
              preferences.introSplashEnabled
                ? isLight
                  ? 'border-[#0064FF] bg-[#0064FF]/15 text-[#0050cc]'
                  : 'border-[#0064FF] bg-[#0064FF]/20 text-[#3b82f6]'
                : isLight
                  ? 'border-slate-300 bg-slate-100 text-slate-700'
                  : 'border-white/30 bg-[#111827] text-white'
            }`}
          >
            <Volume2 className="mr-2 h-4 w-4" />
            Som e animação na abertura: {preferences.introSplashEnabled ? 'Ativado' : 'Desativado'}
          </button>

          <button
            type="button"
            disabled={checkingUpdate}
            onClick={() => void handleCheckUpdates()}
            className={`mr-3 mb-2 inline-flex touch-manipulation items-center rounded-xl border border-[#0064FF]/50 px-4 py-2.5 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] disabled:opacity-60 ${
              isLight ? 'bg-[#0064FF]/15 text-[#0050cc]' : 'bg-[#0064FF]/20 text-[#3b82f6]'
            }`}
          >
            {checkingUpdate ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
            Verificar Atualizações
          </button>

          <button
            type="button"
            onClick={() => {
              onClearLocalCache();
              setCacheClearedMsg(true);
              setTimeout(() => setCacheClearedMsg(false), 3000);
            }}
            className={`mr-3 mb-2 last:mr-0 inline-flex touch-manipulation items-center rounded-xl border px-4 py-2.5 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
              isLight
                ? 'border-amber-600/50 bg-amber-500/15 text-amber-800'
                : 'border-amber-500/40 bg-amber-500/15 text-amber-400'
            }`}
          >
            <RefreshCw className="mr-2 h-4 w-4" />
            Limpar cache local
          </button>
        </div>
        {updateFeedback && (
          <p className={`text-xs font-semibold ${isLight ? 'text-[#0050cc]' : 'text-[#3b82f6]'}`}>{updateFeedback}</p>
        )}
        {cacheClearedMsg && (
          <p className={`text-xs font-semibold ${isLight ? 'text-emerald-700' : 'text-emerald-400'}`}>
            Cache local limpo com sucesso!
          </p>
        )}
        <p className="text-xs opacity-55">
          Plataforma: {platformLabel} • Versão Claquet TV+ {CLAQUET_APP_VERSION}
        </p>
        <div
          className={`rounded-2xl border px-4 py-3 text-xs ${
            isLight ? 'border-slate-200 bg-slate-50 text-slate-700' : 'border-white/10 bg-black/25 text-slate-300'
          }`}
        >
          <p className="mb-1.5 font-bold uppercase tracking-wider opacity-70">
            Atalhos do Controle Remoto
          </p>
          <div className="flex flex-wrap text-[11px]">
            <span
              className={`mr-2 mb-2 rounded bg-rose-500/20 px-2 py-0.5 font-semibold ${
                isLight ? 'text-rose-700' : 'text-rose-300'
              }`}
            >
              Vermelho: Início
            </span>
            <span
              className={`mr-2 mb-2 rounded bg-emerald-500/20 px-2 py-0.5 font-semibold ${
                isLight ? 'text-emerald-700' : 'text-emerald-300'
              }`}
            >
              Verde: Minha Lista
            </span>
            <span
              className={`mr-2 mb-2 rounded bg-amber-500/20 px-2 py-0.5 font-semibold ${
                isLight ? 'text-amber-800' : 'text-amber-300'
              }`}
            >
              Amarelo: Buscar
            </span>
            <span
              className={`mr-2 mb-2 rounded bg-sky-500/20 px-2 py-0.5 font-semibold ${
                isLight ? 'text-sky-700' : 'text-sky-300'
              }`}
            >
              Azul / Info: Perfil
            </span>
            <span className={`mr-2 mb-2 rounded px-2 py-0.5 font-semibold ${isLight ? 'bg-slate-200 text-slate-800' : 'bg-white/10'}`}>CH+/CH-: Pular 3 linhas</span>
            <span className={`mr-2 mb-2 rounded px-2 py-0.5 font-semibold ${isLight ? 'bg-slate-200 text-slate-800' : 'bg-white/10'}`}>[ / ]: Delay legenda</span>
            <span className={`mr-2 mb-2 rounded px-2 py-0.5 font-semibold ${isLight ? 'bg-slate-200 text-slate-800' : 'bg-white/10'}`}>Captions: Legendas</span>
            <span className={`mr-2 mb-2 rounded px-2 py-0.5 font-semibold ${isLight ? 'bg-slate-200 text-slate-800' : 'bg-white/10'}`}>Audio: Áudio/Fontes</span>
            <span className={`mr-2 mb-2 rounded px-2 py-0.5 font-semibold ${isLight ? 'bg-slate-200 text-slate-800' : 'bg-white/10'}`}>Stop: Sair do Player</span>
          </div>
        </div>
      </section>

      {/* 4. Avançado (Recolhível) */}
      <section className={`rounded-3xl border p-5 sm:p-6 space-y-4 ${cardSurface}`}>
        <div data-tv-nav-row="settings-advanced-toggle" className="flex items-center justify-between">
          <button
            type="button"
            data-testid="tv-settings-advanced-toggle"
            aria-expanded={advancedOpen}
            onClick={() => setAdvancedOpen((prev) => !prev)}
            className={`flex w-full touch-manipulation items-center justify-between rounded-xl border px-4 py-3 text-left text-base font-extrabold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
              isLight
                ? 'border-slate-300 bg-slate-50 text-slate-900 hover:bg-slate-100'
                : 'border-white/20 bg-[#111827] text-white hover:bg-[#1e293b]'
            }`}
          >
            <span>Avançado</span>
            <span className="inline-flex items-center text-xs font-semibold opacity-75">
              <span className="mr-1.5">{advancedOpen ? 'Recolher' : 'Expandir'}</span>
              {advancedOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </span>
          </button>
        </div>

        {advancedOpen && (
          <div className="space-y-5 pt-2">
            <div data-tv-nav-row="settings-advanced-player" data-tv-nav-wrap="true" className="flex flex-wrap -mx-2">
              <div className="w-full sm:w-[calc(50%-16px)] lg:w-[calc(33.333%-16px)] mx-2 mb-4 space-y-1.5 text-xs font-semibold">
                <span className="opacity-70 block">Player Padrão</span>
                <button
                  type="button"
                  data-testid="tv-settings-player-engine"
                  onClick={() => {
                    const idx = playerEngineCycle.indexOf(currentPreferredEngine);
                    const next = playerEngineCycle[(idx + 1) % playerEngineCycle.length] ?? 'auto';
                    onUpdatePreferences({ ...preferences, preferredPlayerEngine: next });
                  }}
                  className={`flex w-full touch-manipulation items-center justify-between rounded-xl border p-2.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                    isLight ? 'border-slate-300 bg-white' : 'border-white/30 bg-[#111827] text-white'
                  }`}
                >
                  <span>
                    {currentPreferredEngine === 'auto'
                      ? 'Automático'
                      : getEngineDisplayLabel(currentPreferredEngine)}
                  </span>
                  <span className="text-[11px] opacity-60">OK alternar</span>
                </button>
              </div>

              {isAndroidPlatform && (
                <div className="w-full sm:w-[calc(50%-16px)] lg:w-[calc(33.333%-16px)] mx-2 mb-4 space-y-1.5 text-xs font-semibold">
                  <span className="opacity-70 block">Player Externo (VLC/MX/MPV)</span>
                  <button
                    type="button"
                    data-testid="tv-settings-external-player"
                    onClick={() => {
                      const order: Array<'off' | 'ask' | 'always'> = ['off', 'ask', 'always'];
                      const next = order[(order.indexOf(externalPlayerMode) + 1) % order.length];
                      onUpdatePreferences({ ...preferences, externalPlayerMode: next });
                    }}
                    className={`flex w-full touch-manipulation items-center justify-between rounded-xl border p-2.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                      isLight ? 'border-slate-300 bg-white' : 'border-white/30 bg-[#111827] text-white'
                    }`}
                  >
                    <span>
                      {externalPlayerMode === 'always'
                        ? 'Usar player externo'
                        : externalPlayerMode === 'ask'
                          ? 'Sempre perguntar'
                          : 'Desligado'}
                    </span>
                    <span className="text-[11px] opacity-60">OK alternar</span>
                  </button>
                </div>
              )}

              <div className="w-full sm:w-[calc(50%-16px)] lg:w-[calc(33.333%-16px)] mx-2 mb-4 flex items-end">
                <button
                  type="button"
                  data-testid="tv-settings-auto-fallback"
                  aria-pressed={autoFallbackEnabled}
                  onClick={() =>
                    onUpdatePreferences({
                      ...preferences,
                      autoFallbackPlayer: !autoFallbackEnabled,
                    })
                  }
                  className={`inline-flex w-full touch-manipulation items-center justify-center rounded-xl border px-4 py-2.5 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
                    autoFallbackEnabled
                      ? isLight
                        ? 'border-[#0064FF] bg-[#0064FF]/15 text-[#0050cc]'
                        : 'border-[#0064FF] bg-[#0064FF]/20 text-[#3b82f6]'
                      : isLight
                        ? 'border-slate-300 bg-slate-100 text-slate-700'
                        : 'border-white/30 bg-[#111827] text-white'
                  }`}
                >
                  {autoFallbackEnabled && <Check className="mr-2 h-3.5 w-3.5" />}
                  Fallback Automático em Erro
                </button>
              </div>
            </div>

            <div className="space-y-3 border-t border-white/10 pt-4">
              <div data-tv-nav-row="settings-diag" className="flex items-center justify-between">
          <div className="mr-2">
            <h2 className="text-base font-extrabold">Diagnóstico Técnico</h2>
            <p className="text-[11px] opacity-60">
              Versão {CLAQUET_APP_VERSION} • Add-ons padrão, Cast DLNA e erros recentes
            </p>
          </div>
          <button
            type="button"
            aria-label="Atualizar diagnóstico técnico"
            onClick={() => void loadDiagnostics()}
            className={`touch-manipulation rounded-lg border px-3.5 py-2 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
              isLight
                ? 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200'
                : 'border-white/30 bg-[#111827] text-white hover:bg-[#1e293b]'
            }`}
          >
            Atualizar
          </button>
        </div>

        <div className="flex flex-wrap -mx-1.5">
          {addonLatencies.map((item) => (
            <div
              key={item.name}
              className={`w-full sm:w-[calc(33.333%-12px)] mx-1.5 mb-2.5 rounded-xl border px-3 py-2 text-xs ${
                isLight ? 'border-slate-200 bg-slate-50' : 'border-white/10 bg-black/25'
              }`}
            >
              <div className="flex items-center justify-between font-bold">
                <span>{item.name}</span>
                <span
                  className={
                    item.status === 'online'
                      ? isLight
                        ? 'text-emerald-700'
                        : 'text-emerald-400'
                      : item.status === 'checking'
                        ? isLight
                          ? 'text-amber-700'
                          : 'text-amber-400'
                        : isLight
                          ? 'text-rose-700'
                          : 'text-rose-400'
                  }
                >
                  {item.status === 'online'
                    ? item.latencyMs !== null
                      ? `${item.latencyMs}ms`
                      : 'Ativo'
                    : item.status === 'checking'
                      ? '...'
                      : 'Offline'}
                </span>
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap -mx-1 text-[11px] opacity-75">
          <div className="w-full sm:w-[calc(50%-8px)] mx-1 mb-2">
            <span className="font-bold">Cast DLNA:</span>{' '}
            {dlnaDiag
              ? `${dlnaDiag.lastStatus || 'idle'}${dlnaDiag.lastDeviceName ? ` (${dlnaDiag.lastDeviceName})` : ''}${dlnaDiag.lastError ? ` — ${dlnaDiag.lastError}` : ''}`
              : 'Sem sessão DLNA recente'}
          </div>
          <div className="w-full sm:w-[calc(50%-8px)] mx-1 mb-2">
            <span className="font-bold">Última checagem de update:</span>{' '}
            {lastUpdateCheck ? new Date(lastUpdateCheck).toLocaleString('pt-BR') : 'Não realizada'}
          </div>
        </div>

        {recentErrors.length > 0 ? (
          <div
            aria-live="polite"
            className={`space-y-1 rounded-xl border p-3 text-[11px] ${
              isLight
                ? 'border-rose-500/35 bg-rose-500/10 text-rose-900'
                : 'border-rose-500/25 bg-rose-500/10'
            }`}
          >
            <p className={`font-bold ${isLight ? 'text-rose-700' : 'text-rose-300'}`}>
              Últimos erros recentes ({recentErrors.length}):
            </p>
            {recentErrors.slice(0, 4).map((err) => (
              <p key={err.id} className="truncate opacity-85">
                [{err.source}] {err.message}
              </p>
            ))}
          </div>
        ) : (
          <p className="text-[11px] opacity-55">Nenhum erro recente registrado.</p>
        )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
