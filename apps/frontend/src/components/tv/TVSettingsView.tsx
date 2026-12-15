'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Check,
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
import type { TVPreferences } from './tv-types';

interface TVSettingsViewProps {
  preferences: TVPreferences;
  onUpdatePreferences: (next: TVPreferences) => void;
  onClearLocalCache: () => void;
  platformLabel?: string;
}

export function TVSettingsView({
  preferences,
  onUpdatePreferences,
  onClearLocalCache,
  platformLabel = 'Claquet TV+ Web / TV',
}: TVSettingsViewProps) {
  const [addons, setAddons] = useState<CinestreamAddonView[]>([]);
  const [loadingAddons, setLoadingAddons] = useState(true);
  const [manifestInput, setManifestInput] = useState('');
  const [importing, setImporting] = useState(false);
  const [addonFeedback, setAddonFeedback] = useState<string | null>(null);

  const [storeOpen, setStoreOpen] = useState(false);
  const [storeSearch, setStoreSearch] = useState('');
  const [storeAddons, setStoreAddons] = useState<DirectoryAddonSummary[]>([]);
  const [loadingStore, setLoadingStore] = useState(false);
  const [installingSlug, setInstallingSlug] = useState<string | null>(null);
  const [cacheClearedMsg, setCacheClearedMsg] = useState(false);

  const isLight = preferences.theme === 'light';

  const loadAddons = useCallback(async () => {
    setLoadingAddons(true);
    try {
      const res = await listCinestreamAddons();
      setAddons(res.items ?? []);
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
    if (storeOpen) {
      void loadStore(storeSearch);
    }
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
    try {
      await updateCinestreamAddonPreference(addon.id, {
        enabled: !addon.enabledForUser,
      });
      await loadAddons();
    } catch {
      // ignore
    }
  };

  const handleRemoveAddon = async (addon: CinestreamAddonView) => {
    try {
      await removeCinestreamAddon(addon.id);
      await loadAddons();
    } catch {
      // ignore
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
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold">Add-ons & Fontes de Streaming</h2>
            <p className="text-xs opacity-65">
              Todas as fontes instaladas são consultadas juntas e sincronizadas com sua conta
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setStoreOpen((v) => !v)}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0064FF] px-4 py-2 text-xs font-bold text-white focus:outline-none focus:ring-2 focus:ring-white"
            >
              <Store className="h-4 w-4" />
              {storeOpen ? 'Fechar Loja' : 'Abrir Loja de Addons'}
            </button>
            <button
              type="button"
              onClick={() => void loadAddons()}
              className="rounded-xl border border-white/15 bg-white/10 p-2"
              aria-label="Atualizar add-ons"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Instalar por URL de Manifesto */}
        <form data-tv-nav-row="settings-import" onSubmit={(e) => void handleImportManifest(e)} className="flex flex-col sm:flex-row gap-2">
          <input
            type="url"
            value={manifestInput}
            onChange={(e) => setManifestInput(e.target.value)}
            placeholder="https://.../manifest.json"
            className={`flex-1 rounded-xl border px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#0064FF] ${
              isLight
                ? 'border-slate-300 bg-slate-50 text-slate-900'
                : 'border-white/15 bg-black/30 text-white'
            }`}
          />
          <button
            type="submit"
            disabled={importing}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0064FF] px-4 py-2.5 text-xs font-bold text-white disabled:opacity-60"
          >
            {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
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
          <div className="space-y-3 rounded-2xl border border-white/15 bg-black/25 p-4">
            <div className="flex items-center gap-2">
              <Search className="h-4 w-4 opacity-60" />
              <input
                type="text"
                value={storeSearch}
                onChange={(e) => setStoreSearch(e.target.value)}
                placeholder="Buscar na Loja de Addons (ex: Torrentio, Comet, Brazuca...)"
                className="w-full bg-transparent text-sm outline-none"
              />
            </div>

            {loadingStore ? (
              <div className="flex items-center gap-2 py-4 text-xs opacity-70">
                <Loader2 className="h-4 w-4 animate-spin" /> Carregando catálogo da Loja...
              </div>
            ) : (
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {storeAddons.map((st) => (
                  <div
                    key={st.uuid}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-white/10 bg-white/5 p-3"
                  >
                    <div>
                      <p className="truncate text-sm font-bold">{st.name}</p>
                      {st.description && (
                        <p className="mt-1 line-clamp-2 text-[11px] opacity-65">{st.description}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={installingSlug === st.slug}
                      onClick={() => void handleInstallFromStore(st)}
                      className="rounded-lg bg-[#0064FF] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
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
          <div className="flex items-center gap-2 text-xs opacity-70">
            <Loader2 className="h-4 w-4 animate-spin" /> Carregando seus add-ons...
          </div>
        ) : (
          <div data-tv-nav-row="settings-addons" data-tv-nav-wrap="true" className="grid gap-3 sm:grid-cols-2">
            {addons.map((addon) => (
              <div
                key={addon.id}
                className={`flex items-center justify-between gap-3 rounded-2xl border p-3.5 ${
                  isLight ? 'border-slate-200 bg-slate-50' : 'border-white/10 bg-black/25'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-bold">{addon.name}</p>
                    {addon.isGlobalDefault && (
                      <span className="rounded bg-[#0064FF]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#3b82f6]">
                        Padrão
                      </span>
                    )}
                  </div>
                  <p className="truncate text-[11px] opacity-65">
                    v{addon.version} • {addon.resources.join(', ') || 'stream'}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleToggleAddon(addon)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                      addon.enabledForUser
                        ? 'bg-emerald-500/20 text-emerald-400'
                        : 'bg-white/10 text-slate-400'
                    }`}
                  >
                    {addon.enabledForUser ? 'Ativo' : 'Desativado'}
                  </button>
                  {addon.canUninstall && (
                    <button
                      type="button"
                      aria-label={`Remover ${addon.name}`}
                      onClick={() => void handleRemoveAddon(addon)}
                      className="rounded-lg bg-rose-500/15 p-1.5 text-rose-400 hover:bg-rose-500/25"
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
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="space-y-1.5 text-xs font-semibold">
            <span className="opacity-70">Qualidade Preferida</span>
            <select
              value={preferences.defaultQuality}
              onChange={(e) =>
                onUpdatePreferences({
                  ...preferences,
                  defaultQuality: e.target.value as TVPreferences['defaultQuality'],
                })
              }
              className={`w-full rounded-xl border p-2.5 text-sm font-semibold ${
                isLight ? 'border-slate-300 bg-white' : 'border-white/15 bg-[#0d1424]'
              }`}
            >
              <option value="4K">4K Ultra HD</option>
              <option value="1080p">1080p Full HD</option>
              <option value="720p">720p HD</option>
            </select>
          </label>

          <label className="space-y-1.5 text-xs font-semibold">
            <span className="opacity-70">Áudio Preferido</span>
            <select
              value={preferences.preferredAudio}
              onChange={(e) =>
                onUpdatePreferences({
                  ...preferences,
                  preferredAudio: e.target.value as TVPreferences['preferredAudio'],
                })
              }
              className={`w-full rounded-xl border p-2.5 text-sm font-semibold ${
                isLight ? 'border-slate-300 bg-white' : 'border-white/15 bg-[#0d1424]'
              }`}
            >
              <option value="pt-BR">Português (PT-BR) Prioritário</option>
              <option value="en">Inglês / Original</option>
            </select>
          </label>

          <label className="space-y-1.5 text-xs font-semibold">
            <span className="opacity-70">Legendas Padrão</span>
            <select
              value={preferences.subtitleLanguage}
              onChange={(e) =>
                onUpdatePreferences({
                  ...preferences,
                  subtitleLanguage: e.target.value as TVPreferences['subtitleLanguage'],
                })
              }
              className={`w-full rounded-xl border p-2.5 text-sm font-semibold ${
                isLight ? 'border-slate-300 bg-white' : 'border-white/15 bg-[#0d1424]'
              }`}
            >
              <option value="pt-BR">Português (Brasil)</option>
              <option value="en">Inglês</option>
              <option value="off">Desativadas</option>
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-4 pt-2">
          <button
            type="button"
            onClick={() =>
              onUpdatePreferences({
                ...preferences,
                autoplayNextEpisode: !preferences.autoplayNextEpisode,
              })
            }
            className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold ${
              preferences.autoplayNextEpisode
                ? 'border-[#0064FF] bg-[#0064FF]/20 text-[#3b82f6]'
                : 'border-white/15 bg-white/5 opacity-70'
            }`}
          >
            {preferences.autoplayNextEpisode && <Check className="h-3.5 w-3.5" />}
            Autoplay Próximo Episódio
          </button>
        </div>
      </section>

      {/* 3. Aparência & Conta */}
      <section className={`rounded-3xl border p-5 sm:p-6 space-y-4 ${cardSurface}`}>
        <h2 className="text-lg font-extrabold">Aparência e Conta</h2>
        <div data-tv-nav-row="settings-theme" className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() =>
              onUpdatePreferences({
                ...preferences,
                theme: preferences.theme === 'dark' ? 'light' : 'dark',
              })
            }
            className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 py-2.5 text-xs font-bold"
          >
            {isLight ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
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
            className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 py-2.5 text-xs font-bold"
          >
            Densidade: {preferences.cardDensity === 'comfortable' ? 'Confortável' : 'Compacta'}
          </button>

          <button
            type="button"
            onClick={() =>
              onUpdatePreferences({
                ...preferences,
                introSplashEnabled: !preferences.introSplashEnabled,
              })
            }
            className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-bold transition focus:outline-none focus:ring-2 focus:ring-[#0064FF] ${
              preferences.introSplashEnabled
                ? 'border-[#0064FF] bg-[#0064FF]/20 text-[#3b82f6]'
                : 'border-white/15 bg-white/10 opacity-75'
            }`}
          >
            <Volume2 className="h-4 w-4" />
            Som e animação na abertura: {preferences.introSplashEnabled ? 'Ativado' : 'Desativado'}
          </button>

          <button
            type="button"
            onClick={() => {
              onClearLocalCache();
              setCacheClearedMsg(true);
              setTimeout(() => setCacheClearedMsg(false), 3000);
            }}
            className="inline-flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 py-2.5 text-xs font-bold text-amber-400"
          >
            <RefreshCw className="h-4 w-4" />
            Limpar cache local
          </button>
        </div>
        {cacheClearedMsg && (
          <p className="text-xs font-semibold text-emerald-400">
            Cache local limpo com sucesso!
          </p>
        )}
        <p className="text-xs opacity-55">
          Plataforma: {platformLabel} • Versão Claquet TV+ 1.5.0
        </p>
      </section>
    </div>
  );
}
