'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Flame,
  Info,
  Link2,
  Plus,
  Power,
  Puzzle,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Star,
  Store,
  Trash2,
} from 'lucide-react';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import {
  getAddonStoreCategories,
  getAddonStoreDetail,
  getAddonStoreRising,
  installStoreAddon,
  listAddonStoreAddons,
  removeCinestreamAddon,
  type CinestreamAddonView,
  type DirectoryAddonDetail,
  type DirectoryAddonSummary,
  type DirectoryCategory,
  type DirectoryPagination,
} from '@/lib/cinestream-addons-api';

interface AddonStoreSectionProps {
  installedAddons: CinestreamAddonView[];
  includeCatalogs?: boolean;
  mutatingAddonId?: string | null;
  onToggleInstalledAddon?: (addon: CinestreamAddonView) => void;
  onRefreshInstalled: () => Promise<void>;
  onOpenImportUrlModal: () => void;
  onGoToManageAddons: () => void;
}

function StoreAddonCard({
  addon,
  installedAddon,
  installingSlug,
  badgeLabel,
  onSelectDetail,
  onInstall,
}: {
  addon: DirectoryAddonSummary;
  installedAddon: CinestreamAddonView | undefined;
  installingSlug: string | null;
  badgeLabel?: string;
  onSelectDetail: (addon: DirectoryAddonSummary) => void;
  onInstall: (addon: DirectoryAddonSummary) => void;
}) {
  const isInstalled = Boolean(installedAddon);
  const isInstalling = installingSlug === addon.slug;

  return (
    <article className="flex flex-col justify-between gap-3 rounded-[10px] border border-white/10 bg-[#081022]/90 p-4 transition-colors hover:border-white/25">
      <div className="space-y-2.5">
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            {addon.logoUrl ? (
              <img
                src={addon.logoUrl}
                alt={`Ícone de ${addon.name}`}
                loading="lazy"
                decoding="async"
                className="h-10 w-10 shrink-0 rounded-[8px] bg-white/10 object-cover"
              />
            ) : (
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] bg-[#0064FF]/20 text-[#60a5fa]">
                <Puzzle className="h-5 w-5" aria-hidden="true" />
              </span>
            )}
            <div className="min-w-0">
              <h3 className="truncate text-sm font-bold text-white">{addon.name}</h3>
              <p className="truncate text-[11px] text-slate-400">
                v{addon.version}
                {addon.stars > 0 ? ` · ★ ${addon.stars}` : ''}
                {addon.recentStars ? ` (+${addon.recentStars} em alta)` : ''}
              </p>
            </div>
          </div>

          {badgeLabel ? (
            <span className="shrink-0 rounded-full border border-[#0064FF]/50 bg-[#0064FF]/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-sky-200">
              {badgeLabel}
            </span>
          ) : null}
        </div>

        {addon.description ? (
          <p className="line-clamp-2 text-xs leading-relaxed text-slate-300">{addon.description}</p>
        ) : (
          <p className="text-xs italic text-slate-500">Sem descrição resumida no diretório.</p>
        )}

        <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-300">
          {addon.categories.slice(0, 3).map((cat) => (
            <span key={cat.slug} className="rounded bg-white/10 px-1.5 py-0.5 capitalize">
              {cat.name}
            </span>
          ))}
          {addon.resources.slice(0, 2).map((res) => (
            <span key={res} className="rounded bg-white/5 px-1.5 py-0.5 uppercase text-slate-400">
              {res}
            </span>
          ))}
        </div>

        {addon.compatibilityNote ? (
          <p className="rounded-[6px] border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
            {addon.compatibilityNote}
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2.5">
        <button
          type="button"
          onClick={() => onSelectDetail(addon)}
          className="inline-flex touch-manipulation items-center gap-1 rounded-[5px] border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition-colors hover:border-white/40 hover:text-white"
        >
          <Info className="h-3.5 w-3.5" aria-hidden="true" />
          Detalhes
        </button>

        {isInstalled ? (
          <span className="inline-flex items-center gap-1.5 rounded-[5px] border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-bold text-emerald-200">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            Instalado
          </span>
        ) : !addon.compatible ? (
          <button
            type="button"
            disabled
            title={addon.compatibilityNote ?? 'Incompatível'}
            className="inline-flex items-center gap-1 rounded-[5px] border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-400 opacity-60"
          >
            Incompatível
          </button>
        ) : addon.requiresConfiguration ? (
          <button
            type="button"
            onClick={() => onSelectDetail(addon)}
            className="inline-flex touch-manipulation items-center gap-1.5 rounded-[5px] border border-[#0064FF]/50 bg-[#0064FF]/20 px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#0064FF]/35"
          >
            <Settings className="h-3.5 w-3.5" aria-hidden="true" />
            Configurar
          </button>
        ) : (
          <button
            type="button"
            disabled={isInstalling}
            onClick={() => onInstall(addon)}
            className="inline-flex touch-manipulation items-center gap-1.5 rounded-[5px] bg-[#0064FF] px-3 py-1.5 text-xs font-extrabold text-white transition-colors hover:bg-[#0052d4] disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            {isInstalling ? 'Instalando...' : 'Instalar'}
          </button>
        )}
      </div>
    </article>
  );
}

export function AddonStoreSection({
  installedAddons,
  includeCatalogs = false,
  mutatingAddonId = null,
  onToggleInstalledAddon,
  onRefreshInstalled,
  onOpenImportUrlModal,
  onGoToManageAddons,
}: AddonStoreSectionProps) {
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('');
  const [sortBy, setSortBy] = useState<'stars' | 'createdAt'>('stars');
  const [page, setPage] = useState(1);

  const [categories, setCategories] = useState<DirectoryCategory[]>([]);
  const [risingAddons, setRisingAddons] = useState<DirectoryAddonSummary[]>([]);
  const [addons, setAddons] = useState<DirectoryAddonSummary[]>([]);
  const [pagination, setPagination] = useState<DirectoryPagination | null>(null);
  const [attributionUrl, setAttributionUrl] = useState('https://stremio-addons.net');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null,
  );
  const [installingSlug, setInstallingSlug] = useState<string | null>(null);

  // Modal de detalhes
  const [detailTarget, setDetailTarget] = useState<DirectoryAddonSummary | null>(null);
  const [detailData, setDetailData] = useState<DirectoryAddonDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [customManifestInput, setCustomManifestInput] = useState('');
  const detailReqIdRef = useRef(0);

  const installedByManifestId = useMemo(() => {
    const map = new Map<string, CinestreamAddonView>();
    for (const item of installedAddons) {
      map.set(item.manifestId, item);
    }
    return map;
  }, [installedAddons]);

  const showInstalledOnly = selectedCategory === '__installed__';

  const filteredInstalledAddons = useMemo(() => {
    const q = appliedSearch.trim().toLowerCase();
    if (!q) return installedAddons;
    return installedAddons.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        a.manifestId.toLowerCase().includes(q) ||
        (a.description ?? '').toLowerCase().includes(q),
    );
  }, [installedAddons, appliedSearch]);

  const loadDirectoryStaticData = useCallback(async () => {
    try {
      const [catRes, risingRes] = await Promise.all([
        getAddonStoreCategories({ includeCatalogs }),
        getAddonStoreRising({ includeCatalogs }),
      ]);
      setCategories(catRes.categories ?? []);
      setRisingAddons(risingRes.addons ?? []);
      if (catRes.attributionUrl) setAttributionUrl(catRes.attributionUrl);
    } catch {
      // Falha em categorias/em alta é tratada junto com a listagem principal sem bloquear URL direta
    }
  }, [includeCatalogs]);

  const loadStoreList = useCallback(async () => {
    if (showInstalledOnly) {
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await listAddonStoreAddons({
        page,
        limit: 18,
        search: appliedSearch || undefined,
        category: selectedCategory || undefined,
        sortBy,
        order: 'desc',
        includeCatalogs,
      });
      setAddons(res.addons ?? []);
      setPagination(res.pagination ?? null);
      if (res.attributionUrl) setAttributionUrl(res.attributionUrl);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar a Loja de Addons. Você ainda pode adicionar add-ons por URL.',
      );
    } finally {
      setLoading(false);
    }
  }, [page, appliedSearch, selectedCategory, sortBy, includeCatalogs, showInstalledOnly]);

  useEffect(() => {
    void loadDirectoryStaticData();
  }, [loadDirectoryStaticData]);

  useEffect(() => {
    void loadStoreList();
  }, [loadStoreList]);

  const handleOpenDetail = async (summary: DirectoryAddonSummary) => {
    const reqId = ++detailReqIdRef.current;
    setDetailTarget(summary);
    setDetailData(null);
    setDetailError(null);
    setCustomManifestInput('');
    setDetailLoading(true);
    try {
      const res = await getAddonStoreDetail(summary.slug);
      if (detailReqIdRef.current !== reqId) return;
      setDetailData(res.addon);
    } catch (err) {
      if (detailReqIdRef.current !== reqId) return;
      setDetailError(
        err instanceof Error ? err.message : 'Não foi possível carregar detalhes do add-on.',
      );
    } finally {
      if (detailReqIdRef.current === reqId) {
        setDetailLoading(false);
      }
    }
  };

  const handleInstallAddon = async (
    addon: DirectoryAddonSummary,
    overrideManifestUrl?: string,
  ) => {
    setInstallingSlug(addon.slug);
    setFeedback(null);
    try {
      const res = await installStoreAddon({
        uuidOrSlug: addon.slug,
        manifestUrl: overrideManifestUrl?.trim() || undefined,
      });
      setFeedback({
        type: 'success',
        message: `Add-on "${res.addon.name}" instalado e ativado no Claquet TV+.`,
      });
      await onRefreshInstalled();
      if (detailTarget?.slug === addon.slug) {
        setCustomManifestInput('');
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : `Não foi possível instalar ${addon.name}.`;
      setFeedback({ type: 'error', message });
      if (detailTarget?.slug === addon.slug) {
        setDetailError(message);
      }
    } finally {
      setInstallingSlug(null);
    }
  };

  const handleUninstallAddon = async (installed: CinestreamAddonView) => {
    setInstallingSlug(installed.manifestId);
    setFeedback(null);
    try {
      await removeCinestreamAddon(installed.id);
      setFeedback({
        type: 'success',
        message: `Add-on "${installed.name}" removido do seu Claquet TV+.`,
      });
      await onRefreshInstalled();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : `Não foi possível remover ${installed.name}.`,
      });
    } finally {
      setInstallingSlug(null);
    }
  };

  const isDefaultHomeFeed =
    page === 1 && !appliedSearch.trim() && !selectedCategory && sortBy === 'stars';

  const featuredAddons = useMemo(() => {
    if (!isDefaultHomeFeed) return [];
    return addons.filter((a) => a.compatible && !a.requiresConfiguration).slice(0, 3);
  }, [addons, isDefaultHomeFeed]);

  const popularAddons = useMemo(() => {
    if (!isDefaultHomeFeed) return [];
    const featuredSlugs = new Set(featuredAddons.map((f) => f.slug));
    return addons.filter((a) => !featuredSlugs.has(a.slug)).slice(0, 6);
  }, [addons, featuredAddons, isDefaultHomeFeed]);

  const activeDetail = detailData ?? detailTarget;
  const activeDetailInstalled = activeDetail
    ? installedByManifestId.get(activeDetail.manifestId)
    : undefined;

  return (
    <div className="space-y-6">
      {/* Cabeçalho da Loja + Ação independente Adicionar por URL */}
      <section
        aria-label="Cabeçalho da Loja de Addons"
        className="flex flex-col gap-4 rounded-[12px] border border-white/10 bg-gradient-to-r from-[#07142e] via-[#050d1e] to-[#08152e] p-5 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Store className="h-5 w-5 text-[#3b82f6]" aria-hidden="true" />
            <h2 className="font-display text-xl font-extrabold tracking-tight text-white sm:text-2xl">
              Loja de Addons
            </h2>
          </div>
          <p className="max-w-2xl text-xs leading-relaxed text-slate-300">
            Descubra, pesquise e instale add-ons compatíveis com o protocolo Stremio diretamente no
            gerenciador do Claquet TV+.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="secondary" onClick={onGoToManageAddons}>
            Meus add-ons ({installedAddons.length})
          </Button>
          <Button type="button" variant="primary" onClick={onOpenImportUrlModal}>
            <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
            Adicionar addon por URL
          </Button>
        </div>
      </section>

      {feedback ? (
        <AlertBanner
          variant={feedback.type === 'success' ? 'success' : 'error'}
          message={feedback.message}
        />
      ) : null}

      {/* Barra de pesquisa, ordenação e categorias navegáveis */}
      <section aria-label="Filtros da Loja de Addons" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setPage(1);
              setAppliedSearch(searchInput.trim());
            }}
            className="flex flex-1 items-center gap-2 sm:max-w-md"
          >
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Pesquisar add-ons por nome ou descrição..."
                aria-label="Pesquisar na Loja de Addons"
                className="h-10 w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] pr-3 pl-9 text-xs text-[var(--text)] placeholder:text-[var(--text-muted)] focus:border-[#0064FF] focus:outline-none"
              />
            </div>
            <Button type="submit" variant="primary">
              Pesquisar
            </Button>
          </form>

          <div className="flex items-center gap-2">
            <label htmlFor="store-sort-select" className="text-xs font-semibold text-slate-300">
              Ordenar por:
            </label>
            <select
              id="store-sort-select"
              aria-label="Ordenar add-ons da loja"
              value={sortBy}
              onChange={(e) => {
                setPage(1);
                setSortBy(e.target.value as 'stars' | 'createdAt');
              }}
              className="h-9 rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 text-xs font-medium text-[var(--text)] focus:border-[#0064FF] focus:outline-none"
            >
              <option value="stars">Mais populares</option>
              <option value="createdAt">Mais recentes</option>
            </select>
          </div>
        </div>

        {/* Categorias + filtro Instalados */}
        <div
          role="list"
          aria-label="Categorias da Loja de Addons"
          className="scrollbar-none flex items-center gap-2 overflow-x-auto pb-1"
        >
          <button
            type="button"
            onClick={() => {
              setPage(1);
              setSelectedCategory('');
            }}
            className={`shrink-0 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
              selectedCategory === ''
                ? 'border-[#0064FF] bg-[#0064FF] text-white'
                : 'border-white/15 bg-white/5 text-slate-300 hover:border-white/40 hover:text-white'
            }`}
          >
            Todas
          </button>
          <button
            type="button"
            onClick={() => {
              setPage(1);
              setSelectedCategory(showInstalledOnly ? '' : '__installed__');
            }}
            className={`shrink-0 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
              showInstalledOnly
                ? 'border-[#0064FF] bg-[#0064FF] text-white'
                : 'border-white/15 bg-white/5 text-slate-300 hover:border-white/40 hover:text-white'
            }`}
          >
            Instalados ({installedAddons.length})
          </button>
          {categories
            .filter((c) =>
              includeCatalogs
                ? true
                : c.slug === 'movies' || c.slug === 'subtitles' || c.slug === 'tv+shows',
            )
            .map((cat) => {
              const active = selectedCategory === cat.slug;
              return (
                <button
                  key={cat.slug}
                  type="button"
                  onClick={() => {
                    setPage(1);
                    setSelectedCategory(active ? '' : cat.slug);
                  }}
                  className={`shrink-0 rounded-full border px-3 py-1 text-xs font-semibold capitalize transition-colors ${
                    active
                      ? 'border-[#0064FF] bg-[#0064FF] text-white'
                      : 'border-white/15 bg-white/5 text-slate-300 hover:border-white/40 hover:text-white'
                  }`}
                >
                  {cat.name}
                </button>
              );
            })}
        </div>
      </section>

      {/* Estado de erro da API externa (sem impedir Adicionar addon por URL) */}
      {error ? (
        <Card className="space-y-3 border-amber-500/30 bg-amber-500/10 p-5">
          <div className="flex items-start gap-2.5 text-sm text-amber-100">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-bold">Não foi possível consultar o catálogo externo agora</p>
              <p className="text-xs text-amber-200/90">{error}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                void loadDirectoryStaticData();
                void loadStoreList();
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Tentar novamente
            </Button>
            <Button type="button" variant="primary" onClick={onOpenImportUrlModal}>
              <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
              Adicionar addon por URL
            </Button>
          </div>
        </Card>
      ) : null}

      {/* Skeleton de carregamento */}
      {loading ? (
        <div
          aria-busy="true"
          aria-label="Carregando Loja de Addons"
          className="grid gap-3 md:grid-cols-2 lg:grid-cols-3"
        >
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-44 animate-pulse rounded-[10px] border border-white/10 bg-white/5"
            />
          ))}
        </div>
      ) : null}

      {/* Listagem filtrada por Instalados */}
      {showInstalledOnly ? (
        <section aria-label="Add-ons instalados" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-bold text-white sm:text-lg">
              Add-ons instalados ({filteredInstalledAddons.length})
            </h3>
            <button
              type="button"
              onClick={() => setSelectedCategory('')}
              className="rounded-[4px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-1 text-xs font-semibold text-[#0064FF] hover:border-[#0064FF]"
            >
              Mostrar todos da loja
            </button>
          </div>
          {filteredInstalledAddons.length === 0 ? (
            <Card className="p-8 text-center text-sm text-slate-300">
              Nenhum add-on instalado corresponde à busca.
            </Card>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {filteredInstalledAddons.map((addon) => {
                const isMutating = mutatingAddonId === addon.id || installingSlug === addon.manifestId;
                return (
                  <article
                    key={addon.id}
                    className="flex flex-col justify-between gap-3 rounded-[10px] border border-white/10 bg-[#081022]/90 p-4"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          {addon.logoUrl ? (
                            <img
                              src={addon.logoUrl}
                              alt=""
                              loading="lazy"
                              decoding="async"
                              className="h-9 w-9 shrink-0 rounded-[7px] bg-white/10 object-cover"
                            />
                          ) : (
                            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[7px] bg-[#0064FF]/20 text-[#60a5fa]">
                              <Puzzle className="h-4 w-4" aria-hidden="true" />
                            </span>
                          )}
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h4 className="truncate text-sm font-bold text-white">{addon.name}</h4>
                              {addon.isGlobalDefault ? (
                                <span className="rounded bg-[#0064FF]/25 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-sky-200">
                                  Padrão
                                </span>
                              ) : null}
                            </div>
                            <p className="truncate text-[11px] text-slate-400">
                              {addon.manifestId} · v{addon.version}
                            </p>
                          </div>
                        </div>
                      </div>
                      {addon.description ? (
                        <p className="line-clamp-2 text-xs text-slate-300">{addon.description}</p>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2.5">
                      {onToggleInstalledAddon ? (
                        <button
                          type="button"
                          aria-pressed={addon.enabledForUser}
                          disabled={isMutating}
                          onClick={() => onToggleInstalledAddon(addon)}
                          className={`inline-flex touch-manipulation items-center gap-1.5 rounded-[5px] border px-2.5 py-1 text-xs font-bold transition-colors ${
                            addon.enabledForUser
                              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                              : 'border-white/15 bg-white/5 text-slate-200'
                          }`}
                        >
                          <Power className="h-3 w-3" aria-hidden="true" />
                          {addon.enabledForUser ? 'Ativo' : 'Ativar'}
                        </button>
                      ) : null}
                      {addon.canUninstall ? (
                        <Button
                          type="button"
                          variant="secondary"
                          className="border-red-500/30 bg-red-500/10 px-2.5 py-1 text-xs text-red-200 hover:bg-red-500/20"
                          disabled={isMutating}
                          onClick={() => void handleUninstallAddon(addon)}
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                          Remover
                        </Button>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      {/* Seções iniciais: Em destaque, Em alta e Populares */}
      {!showInstalledOnly && !loading && !error && isDefaultHomeFeed ? (
        <>
          {featuredAddons.length > 0 ? (
            <section aria-label="Addons em destaque" className="space-y-3">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#3b82f6]" aria-hidden="true" />
                <h3 className="text-base font-bold text-white sm:text-lg">Addons em destaque</h3>
              </div>
              <div className="grid gap-3 md:grid-cols-3">
                {featuredAddons.map((addon) => (
                  <StoreAddonCard
                    key={`featured-${addon.uuid}`}
                    addon={addon}
                    badgeLabel="Destaque"
                    installedAddon={installedByManifestId.get(addon.manifestId)}
                    installingSlug={installingSlug}
                    onSelectDetail={(item) => void handleOpenDetail(item)}
                    onInstall={(item) => void handleInstallAddon(item)}
                  />
                ))}
              </div>
            </section>
          ) : null}

          {risingAddons.length > 0 ? (
            <section aria-label="Addons em alta" className="space-y-3">
              <div className="flex items-center gap-2">
                <Flame className="h-4 w-4 text-orange-400" aria-hidden="true" />
                <h3 className="text-base font-bold text-white sm:text-lg">Addons em alta</h3>
              </div>
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {risingAddons.slice(0, 6).map((addon) => (
                  <StoreAddonCard
                    key={`rising-${addon.uuid}`}
                    addon={addon}
                    badgeLabel="Em alta"
                    installedAddon={installedByManifestId.get(addon.manifestId)}
                    installingSlug={installingSlug}
                    onSelectDetail={(item) => void handleOpenDetail(item)}
                    onInstall={(item) => void handleInstallAddon(item)}
                  />
                ))}
              </div>
            </section>
          ) : null}

          {popularAddons.length > 0 ? (
            <section aria-label="Addons populares" className="space-y-3">
              <div className="flex items-center gap-2">
                <Star className="h-4 w-4 text-amber-400" aria-hidden="true" />
                <h3 className="text-base font-bold text-white sm:text-lg">Addons populares</h3>
              </div>
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {popularAddons.map((addon) => (
                  <StoreAddonCard
                    key={`popular-${addon.uuid}`}
                    addon={addon}
                    installedAddon={installedByManifestId.get(addon.manifestId)}
                    installingSlug={installingSlug}
                    onSelectDetail={(item) => void handleOpenDetail(item)}
                    onInstall={(item) => void handleInstallAddon(item)}
                  />
                ))}
              </div>
            </section>
          ) : null}
        </>
      ) : null}

      {/* Listagem completa (filtrada ou paginada) */}
      {!showInstalledOnly && !loading && !error ? (
        <section aria-label="Listagem completa da Loja de Addons" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-bold text-white sm:text-lg">
              {appliedSearch || selectedCategory
                ? 'Resultados na Loja de Addons'
                : 'Todos os add-ons'}
              {pagination ? ` (${pagination.total})` : ''}
            </h3>

            {appliedSearch || selectedCategory ? (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setAppliedSearch('');
                  setSelectedCategory('');
                  setPage(1);
                }}
                className="rounded-[4px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-1 text-xs font-semibold text-[#0064FF] hover:border-[#0064FF]"
              >
                Limpar filtros
              </button>
            ) : null}
          </div>

          {addons.length === 0 ? (
            <Card className="space-y-3 p-8 text-center">
              <p className="text-sm font-semibold text-white">
                Nenhum add-on encontrado para os filtros atuais.
              </p>
              <p className="text-xs text-slate-400">
                Tente outro termo de busca ou adicione diretamente pelo link manifest.json.
              </p>
              <div>
                <Button type="button" variant="primary" onClick={onOpenImportUrlModal}>
                  Adicionar addon por URL
                </Button>
              </div>
            </Card>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {addons.map((addon) => (
                <StoreAddonCard
                  key={`list-${addon.uuid}`}
                  addon={addon}
                  installedAddon={installedByManifestId.get(addon.manifestId)}
                  installingSlug={installingSlug}
                  onSelectDetail={(item) => void handleOpenDetail(item)}
                  onInstall={(item) => void handleInstallAddon(item)}
                />
              ))}
            </div>
          )}

          {/* Paginação */}
          {pagination && pagination.totalPages > 1 ? (
            <div
              aria-label="Paginação da Loja de Addons"
              className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4"
            >
              <span className="text-xs text-slate-300">
                Página {pagination.page} de {pagination.totalPages}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={!pagination.hasPreviousPage || page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  Anterior
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={!pagination.hasNextPage}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Próxima
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Atribuição exigida pelos termos da API stremio-addons.net */}
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-4 text-[11px] text-slate-400">
        <span>
          Catálogo público fornecido por{' '}
          <a
            href={attributionUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-[#60a5fa] underline hover:text-white"
          >
            stremio-addons.net
          </a>
          . Todos os manifestos são validados antes da instalação.
        </span>
      </footer>

      {/* Modal de Detalhes do Add-on */}
      <Modal
        open={Boolean(detailTarget)}
        onClose={() => {
          setDetailTarget(null);
          setDetailData(null);
          setDetailError(null);
        }}
        title={activeDetail?.name ?? 'Detalhes do add-on'}
        description={
          activeDetail ? `${activeDetail.manifestId} · v${activeDetail.version}` : undefined
        }
        maxWidthClass="max-w-2xl"
      >
        {detailLoading && !detailData ? (
          <div className="space-y-3 py-4">
            <div className="h-5 w-2/3 animate-pulse rounded bg-white/10" />
            <div className="h-24 animate-pulse rounded bg-white/5" />
          </div>
        ) : null}

        {detailError ? <AlertBanner variant="error" message={detailError} /> : null}

        {activeDetail ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
              {activeDetail.categories.map((cat) => (
                <span key={cat.slug} className="rounded bg-white/10 px-2 py-0.5 capitalize">
                  {cat.name}
                </span>
              ))}
              {activeDetail.stars > 0 ? (
                <span className="rounded bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-200">
                  ★ {activeDetail.stars}
                </span>
              ) : null}
            </div>

            {activeDetail.description ? (
              <p className="text-sm leading-relaxed text-slate-200">{activeDetail.description}</p>
            ) : null}

            <div className="grid gap-2 rounded-[8px] border border-white/10 bg-white/5 p-3 text-xs text-slate-300 sm:grid-cols-2">
              <div>
                <span className="font-bold text-white">Recursos: </span>
                {activeDetail.resources.length > 0 ? activeDetail.resources.join(', ') : 'Não informado'}
              </div>
              <div>
                <span className="font-bold text-white">Tipos: </span>
                {activeDetail.types.length > 0 ? activeDetail.types.join(', ') : 'Não informado'}
              </div>
              <div>
                <span className="font-bold text-white">Prefixos de ID: </span>
                {detailData?.idPrefixes && detailData.idPrefixes.length > 0
                  ? detailData.idPrefixes.join(', ')
                  : 'Padrão'}
              </div>
              <div>
                <span className="font-bold text-white">Protocolo: </span>
                Stremio
              </div>
            </div>

            {activeDetail.compatibilityNote ? (
              <div className="rounded-[8px] border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100">
                {activeDetail.compatibilityNote}
              </div>
            ) : null}

            {detailData?.documentation ? (
              <div className="space-y-1.5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Documentação
                </h4>
                <div className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-[8px] border border-white/10 bg-black/30 p-3 text-xs leading-relaxed text-slate-300">
                  {detailData.documentation}
                </div>
              </div>
            ) : null}

            {/* Fluxo de configuração quando houver configureUrl */}
            {activeDetail.configureUrl && /^https?:\/\//i.test(activeDetail.configureUrl) ? (
              <div className="space-y-2.5 rounded-[8px] border border-[#0064FF]/30 bg-[#0064FF]/10 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white">
                    Configuração externa disponível
                  </span>
                  <a
                    href={activeDetail.configureUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#60a5fa] underline hover:text-white"
                  >
                    Abrir configurador
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                </div>
                <label
                  htmlFor="store-custom-manifest-url"
                  className="block text-[11px] text-slate-300"
                >
                  Após configurar (opcional), cole abaixo a URL gerada do arquivo manifest.json:
                </label>
                <input
                  id="store-custom-manifest-url"
                  type="url"
                  value={customManifestInput}
                  onChange={(e) => setCustomManifestInput(e.target.value)}
                  placeholder="https://.../manifest.json"
                  className="h-9 w-full rounded-[6px] border border-white/15 bg-[#050c1b] px-3 text-xs text-white focus:border-[#0064FF] focus:outline-none"
                />
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
              {activeDetail.directoryUrl && /^https?:\/\//i.test(activeDetail.directoryUrl) ? (
                <a
                  href={activeDetail.directoryUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-slate-400 underline hover:text-white"
                >
                  Ver página no diretório
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              ) : (
                <span />
              )}

              <div className="flex flex-wrap items-center gap-2">
                {activeDetailInstalled ? (
                  <>
                    <Button type="button" variant="secondary" onClick={onGoToManageAddons}>
                      Gerenciar em Meus Add-ons
                    </Button>
                    {activeDetailInstalled.canUninstall ? (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={mutatingAddonId === activeDetailInstalled.id}
                        onClick={() => void handleUninstallAddon(activeDetailInstalled)}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Desinstalar
                      </Button>
                    ) : null}
                  </>
                ) : activeDetail.compatible ? (
                  <Button
                    type="button"
                    variant="primary"
                    disabled={
                      installingSlug === activeDetail.slug ||
                      (activeDetail.requiresConfiguration && !customManifestInput.trim())
                    }
                    onClick={() => void handleInstallAddon(activeDetail, customManifestInput)}
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    {installingSlug === activeDetail.slug
                      ? 'Instalando...'
                      : activeDetail.requiresConfiguration
                        ? 'Instalar manifesto configurado'
                        : 'Instalar no Claquet TV+'}
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
