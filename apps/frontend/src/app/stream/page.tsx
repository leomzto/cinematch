'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  Captions,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Play,
  Plus,
  Power,
  Puzzle,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Store,
  Trash2,
  Tv,
  Volume2,
} from 'lucide-react';
import { AddonStoreSection } from '@/components/cinestream/AddonStoreSection';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { BrAgeBadge } from '@/components/ui/BrAgeBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { useAuth } from '@/context/AuthContext';
import { getTmdbBackdropUrl, getTmdbPosterUrl } from '@/lib/api';
import {
  getCinestreamAddonCatalog,
  importCinestreamAddon,
  listCinestreamAddons,
  removeCinestreamAddon,
  updateCinestreamAddonPreference,
  type CinestreamAddonCatalogItem,
  type CinestreamAddonCatalogResponse,
  type CinestreamAddonView,
} from '@/lib/cinestream-addons-api';
import {
  getCinestreamCatalog,
  loadContinueWatchingList,
  type CinestreamCatalogItem,
  type CinestreamCatalogResponse,
  type CinestreamContinueWatchingEntry,
} from '@/lib/cinestream-api';
import type { ContentType } from '@/lib/types';

type StreamModality = 'addons' | 'store' | 'providers';

function formatPublicProviderName(name: string): string {
  const cleaned = name.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned || name;
}

function buildTitleStreamHref(id: number, providerId?: string): string {
  if (!providerId) return `/stream/${id}`;
  return `/stream/${id}?providerId=${encodeURIComponent(providerId)}`;
}

function getAddonStatusBadge(addon: CinestreamAddonView): {
  label: string;
  className: string;
} {
  if (addon.isBlocked || addon.status === 'BLOCKED') {
    return {
      label: 'Bloqueado',
      className: 'border-red-500/40 bg-red-500/15 text-red-200',
    };
  }
  if (addon.status === 'PENDING_CONFIGURATION') {
    return {
      label: 'Aguardando configuração',
      className: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
    };
  }
  if (addon.status === 'UNAVAILABLE') {
    return {
      label: 'Indisponível',
      className: 'border-rose-500/40 bg-rose-500/15 text-rose-200',
    };
  }
  if (!addon.enabledForUser) {
    return {
      label: 'Desativado',
      className: 'border-white/15 bg-white/5 text-slate-300',
    };
  }
  return {
    label: 'Ativo',
    className: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200',
  };
}

function StreamPosterCard({
  item,
  providerId,
}: {
  item: CinestreamCatalogItem;
  providerId?: string;
}) {
  const ribbonText = item.hasPtBrAudio
    ? 'DUBLADO PT-BR'
    : item.hasDirectPlayback && item.hasPtBrSubtitles
      ? 'PT-BR'
      : item.hasDirectPlayback
        ? 'DISPONÍVEL'
        : null;

  return (
    <Link
      href={buildTitleStreamHref(item.id, providerId)}
      className="group relative flex w-[148px] shrink-0 snap-start flex-col sm:w-[184px]"
    >
      <div className="relative aspect-[2/3] w-full overflow-hidden rounded-[6px] bg-[#0a1222] transition-all duration-250 group-hover:scale-[1.03] group-hover:ring-2 group-hover:ring-white">
        <img
          src={getTmdbPosterUrl(item.posterPath, 'w342')}
          alt={`Pôster de ${item.title}`}
          loading="lazy"
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/15 opacity-60 transition-opacity group-hover:opacity-85" />

        {ribbonText ? (
          <span className="absolute top-0 left-0 rounded-br-[4px] bg-[#0064FF] px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-white shadow-sm">
            {ribbonText}
          </span>
        ) : null}

        {item.tmdbRating ? (
          <span className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-[4px] bg-black/70 px-1.5 py-0.5 text-[10px] font-bold text-white opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100">
            <Star className="h-2.5 w-2.5 fill-[var(--star)] text-[var(--star)]" aria-hidden="true" />
            {item.tmdbRating.toFixed(1)}
          </span>
        ) : null}
      </div>

      <div className="mt-2 space-y-0.5 px-0.5">
        <p className="line-clamp-1 text-[13px] font-medium text-[var(--text)] transition-colors group-hover:text-white">
          {item.title}
        </p>
        <p className="text-[11px] text-[var(--text-muted)]">
          {item.type === 'MOVIE' ? 'Filme' : 'Série'}
          {item.releaseYear ? ` · ${item.releaseYear}` : ''}
        </p>
      </div>
    </Link>
  );
}

function AddonPosterCard({ item }: { item: CinestreamAddonCatalogItem }) {
  const href = item.contentId
    ? `/stream/${item.contentId}`
    : `/descoberta?q=${encodeURIComponent(item.title)}`;

  return (
    <Link
      href={href}
      className="group relative flex w-[148px] shrink-0 snap-start flex-col sm:w-[184px]"
    >
      <div className="relative aspect-[2/3] w-full overflow-hidden rounded-[6px] bg-[#0a1222] transition-all duration-250 group-hover:scale-[1.03] group-hover:ring-2 group-hover:ring-white">
        {item.posterUrl ? (
          <img
            src={item.posterUrl}
            alt={`Pôster de ${item.title}`}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-b from-[#0d1c3c] to-[#050a18] p-3 text-center text-xs font-semibold text-slate-300">
            {item.title}
          </div>
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/15 opacity-60 transition-opacity group-hover:opacity-85" />

        <span className="absolute top-0 left-0 max-w-[85%] truncate rounded-br-[4px] bg-[#0064FF] px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-white shadow-sm">
          {item.addonName}
        </span>

        {item.tmdbRating ? (
          <span className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-[4px] bg-black/70 px-1.5 py-0.5 text-[10px] font-bold text-white opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100">
            <Star className="h-2.5 w-2.5 fill-[var(--star)] text-[var(--star)]" aria-hidden="true" />
            {item.tmdbRating.toFixed(1)}
          </span>
        ) : null}
      </div>

      <div className="mt-2 space-y-0.5 px-0.5">
        <p className="line-clamp-1 text-[13px] font-medium text-[var(--text)] transition-colors group-hover:text-white">
          {item.title}
        </p>
        <p className="text-[11px] text-[var(--text-muted)]">
          {item.type === 'MOVIE' ? 'Filme' : 'Série'}
          {item.releaseYear ? ` · ${item.releaseYear}` : ''}
        </p>
      </div>
    </Link>
  );
}

function StreamCarouselRow({
  ariaLabel,
  title,
  subtitle,
  rightSlot,
  children,
}: {
  ariaLabel: string;
  title: string;
  subtitle?: string;
  rightSlot?: ReactNode;
  children: ReactNode;
}) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  const scrollRow = (direction: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const distance = Math.max(320, Math.round(el.clientWidth * 0.78));
    el.scrollBy?.({ left: direction * distance, behavior: 'smooth' });
  };

  return (
    <section className="group/row relative space-y-3" aria-label={ariaLabel}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-bold tracking-tight text-[var(--text)] sm:text-lg">
            {title}
          </h2>
          {subtitle ? <p className="text-xs text-[var(--text-muted)]">{subtitle}</p> : null}
        </div>

        <div className="flex items-center gap-2">
          {rightSlot}
          <div className="hidden items-center gap-1.5 sm:inline-flex">
            <button
              type="button"
              onClick={() => scrollRow(-1)}
              aria-label={`Rolar ${title} para a esquerda`}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/50 text-white/80 transition-colors hover:border-white hover:text-white"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => scrollRow(1)}
              aria-label={`Rolar ${title} para a direita`}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/50 text-white/80 transition-colors hover:border-white hover:text-white"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      <div
        ref={scrollerRef}
        className="scrollbar-none flex gap-3.5 overflow-x-auto pb-2 pt-1 snap-x scroll-smooth"
      >
        {children}
      </div>
    </section>
  );
}

export default function CineStreamHomePage() {
  const { isLoading: authLoading, user } = useAuth();

  // Add-ons é a modalidade principal e selecionada por padrão.
  const [streamMode, setStreamMode] = useState<StreamModality>('addons');

  const [activeType, setActiveType] = useState<'ALL' | ContentType>('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [selectedGenreId, setSelectedGenreId] = useState<number | undefined>(undefined);
  const [selectedProviderId, setSelectedProviderId] = useState<string | undefined>(undefined);
  const [onlyPtBrSubtitles, setOnlyPtBrSubtitles] = useState(false);

  // Estado dos Provedores nativos
  const [catalog, setCatalog] = useState<CinestreamCatalogResponse | null>(null);
  const [providersLoading, setProvidersLoading] = useState(false);
  const [providersError, setProvidersError] = useState<string | null>(null);

  // Estado dos Add-ons (Stremio + padrão globais)
  const [addonsList, setAddonsList] = useState<CinestreamAddonView[]>([]);
  const [selectedAddonId, setSelectedAddonId] = useState<string | undefined>(undefined);
  const [addonCatalog, setAddonCatalog] = useState<CinestreamAddonCatalogResponse | null>(null);
  const [addonsLoading, setAddonsLoading] = useState(true);
  const [addonsError, setAddonsError] = useState<string | null>(null);
  const [mutatingAddonId, setMutatingAddonId] = useState<string | null>(null);

  // Modal de importação por URL de manifesto
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [manifestUrlInput, setManifestUrlInput] = useState('');
  const [importSubmitting, setImportSubmitting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  const [continueList, setContinueList] = useState<CinestreamContinueWatchingEntry[]>([]);
  const [activeHeroIndex, setActiveHeroIndex] = useState(0);

  useEffect(() => {
    if (authLoading) return;
    setContinueList(loadContinueWatchingList(user?.id ?? null));
  }, [authLoading, user?.id]);

  const refreshInstalledAddons = useCallback(async () => {
    if (authLoading) return;
    try {
      const listRes = await listCinestreamAddons();
      setAddonsList(listRes.items ?? []);
    } catch {
      // Erro principal tratado por fetchAddonsData
    }
  }, [authLoading]);

  const fetchAddonsData = useCallback(async () => {
    if (authLoading || streamMode !== 'addons') return;
    setAddonsLoading(true);
    setAddonsError(null);
    try {
      const [listRes, catalogRes] = await Promise.all([
        listCinestreamAddons(),
        getCinestreamAddonCatalog({
          type: activeType,
          q: appliedQuery || undefined,
          addonId: selectedAddonId,
        }),
      ]);
      setAddonsList(listRes.items ?? []);
      setAddonCatalog(catalogRes);
      setActiveHeroIndex(0);
    } catch (err) {
      setAddonsError(
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar os add-ons do CineStream.',
      );
    } finally {
      setAddonsLoading(false);
    }
  }, [authLoading, streamMode, activeType, appliedQuery, selectedAddonId]);

  const fetchProvidersCatalog = useCallback(async () => {
    if (authLoading || streamMode !== 'providers') return;
    setProvidersLoading(true);
    setProvidersError(null);
    try {
      const res = await getCinestreamCatalog({
        type: activeType,
        q: appliedQuery || undefined,
        genreId: selectedGenreId,
        providerId: selectedProviderId,
        onlyPtBrSubtitles,
      });
      setCatalog(res);
      setActiveHeroIndex(0);
    } catch (err) {
      setProvidersError(
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar o catálogo de provedores nativos.',
      );
    } finally {
      setProvidersLoading(false);
    }
  }, [
    authLoading,
    streamMode,
    activeType,
    appliedQuery,
    selectedGenreId,
    selectedProviderId,
    onlyPtBrSubtitles,
  ]);

  useEffect(() => {
    if (streamMode === 'addons') {
      void fetchAddonsData();
    } else if (streamMode === 'store') {
      void refreshInstalledAddons();
    } else {
      void fetchProvidersCatalog();
    }
  }, [streamMode, fetchAddonsData, refreshInstalledAddons, fetchProvidersCatalog]);

  const handleToggleAddon = async (addon: CinestreamAddonView) => {
    setMutatingAddonId(addon.id);
    setAddonsError(null);
    setActionFeedback(null);
    try {
      await updateCinestreamAddonPreference(addon.id, {
        enabled: !addon.enabledForUser,
      });
      setActionFeedback(
        `${addon.name} ${!addon.enabledForUser ? 'ativado' : 'desativado'} com sucesso.`,
      );
      await fetchAddonsData();
    } catch (err) {
      setAddonsError(
        err instanceof Error ? err.message : `Não foi possível atualizar ${addon.name}.`,
      );
    } finally {
      setMutatingAddonId(null);
    }
  };

  const handleRemoveAddon = async (addon: CinestreamAddonView) => {
    setMutatingAddonId(addon.id);
    setAddonsError(null);
    setActionFeedback(null);
    try {
      await removeCinestreamAddon(addon.id);
      if (selectedAddonId === addon.id) {
        setSelectedAddonId(undefined);
      }
      setActionFeedback(`Add-on "${addon.name}" removido.`);
      await fetchAddonsData();
    } catch (err) {
      setAddonsError(
        err instanceof Error ? err.message : `Não foi possível remover ${addon.name}.`,
      );
    } finally {
      setMutatingAddonId(null);
    }
  };

  const handleImportManifest = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = manifestUrlInput.trim();
    if (!trimmed) {
      setImportError('Informe a URL completa do manifesto Stremio (manifest.json).');
      return;
    }

    setImportSubmitting(true);
    setImportError(null);
    setActionFeedback(null);
    try {
      const res = await importCinestreamAddon(trimmed);
      setImportModalOpen(false);
      setManifestUrlInput('');
      setActionFeedback(`Add-on "${res.addon.name}" importado e pronto para uso.`);
      await Promise.all([refreshInstalledAddons(), fetchAddonsData()]);
    } catch (err) {
      setImportError(
        err instanceof Error
          ? err.message
          : 'Não foi possível importar este manifesto Stremio.',
      );
    } finally {
      setImportSubmitting(false);
    }
  };

  // --- Dados derivados para Provedores nativos ---
  const activeDirectProviders = useMemo(
    () => (catalog?.providers ?? []).filter((p) => p.kind === 'DIRECT_PLAYBACK' && p.configured),
    [catalog?.providers],
  );

  const effectiveProviderId =
    catalog?.selectedProviderId ?? selectedProviderId ?? activeDirectProviders[0]?.id;
  const linkProviderId = selectedProviderId ?? catalog?.selectedProviderId ?? undefined;

  const featuredProviderHeroes = useMemo(() => {
    const map = new Map<number, CinestreamCatalogItem>();
    if (catalog?.hero) {
      map.set(catalog.hero.id, catalog.hero);
    }
    for (const shelf of catalog?.shelves ?? []) {
      for (const item of shelf.items) {
        if (!map.has(item.id)) {
          map.set(item.id, item);
        }
        if (map.size >= 6) break;
      }
      if (map.size >= 6) break;
    }
    return [...map.values()];
  }, [catalog]);

  const activeProviderHero =
    featuredProviderHeroes[activeHeroIndex] ?? featuredProviderHeroes[0] ?? null;
  const providerHeroBackdrop = getTmdbBackdropUrl(
    activeProviderHero?.backdropPath ?? activeProviderHero?.posterPath,
    'w1280',
  );
  const hasAvailableProviderTitles =
    Boolean(activeProviderHero) || (catalog?.shelves?.length ?? 0) > 0;

  // --- Dados derivados para Add-ons ---
  const addonHeroItems = useMemo(() => {
    const seen = new Set<string>();
    const list: CinestreamAddonCatalogItem[] = [];
    for (const shelf of addonCatalog?.shelves ?? []) {
      for (const item of shelf.items) {
        const key = `${item.type}-${item.externalId}`;
        if (!seen.has(key) && (item.backdropUrl || item.posterUrl)) {
          seen.add(key);
          list.push(item);
        }
        if (list.length >= 6) break;
      }
      if (list.length >= 6) break;
    }
    return list;
  }, [addonCatalog]);

  const activeAddonHero = addonHeroItems[activeHeroIndex] ?? addonHeroItems[0] ?? null;
  const enabledAddonsCount = addonsList.filter(
    (a) => a.enabledForUser && a.status === 'ACTIVE',
  ).length;

  return (
    <div className="space-y-7">
      {/* Top Navigation Bar enxuta */}
      <nav
        aria-label="Navegação do CineStream"
        className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-3.5"
      >
        <div className="flex flex-wrap items-center gap-6">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#0064FF] text-white shadow-[0_0_18px_rgba(0,100,255,0.6)]">
              <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
            </span>
            <h1 className="font-display text-xl font-bold tracking-tight text-[var(--text)] sm:text-2xl">
              CineStream
            </h1>
          </div>

          <div
            role="tablist"
            aria-label="Tipo no CineStream"
            className="flex items-center gap-5"
          >
            {(
              [
                { value: 'ALL', label: 'Tudo' },
                { value: 'SERIES', label: 'Séries' },
                { value: 'MOVIE', label: 'Filmes' },
              ] as const
            ).map(({ value, label }) => {
              const active = activeType === value;
              return (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveType(value)}
                  className={`relative py-1.5 text-xs font-bold uppercase tracking-[0.1em] transition-colors ${
                    active
                      ? 'text-[var(--text)] after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-[#0064FF]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {streamMode === 'providers' && (catalog?.genres?.length ?? 0) > 0 ? (
            <select
              aria-label="Filtrar por gênero"
              value={selectedGenreId ?? ''}
              onChange={(e) =>
                setSelectedGenreId(e.target.value ? Number(e.target.value) : undefined)
              }
              className="h-9 rounded-[4px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 text-xs font-medium text-[var(--text)] focus:border-[#0064FF] focus:outline-none"
            >
              <option value="">Todos os gêneros</option>
              {catalog?.genres.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          ) : null}

          {streamMode === 'providers' ? (
            <button
              type="button"
              aria-pressed={onlyPtBrSubtitles}
              onClick={() => setOnlyPtBrSubtitles((prev) => !prev)}
              className={`inline-flex h-9 items-center gap-1.5 rounded-[4px] border px-3 text-xs font-bold transition-colors ${
                onlyPtBrSubtitles
                  ? 'border-[#0064FF] bg-[#0064FF]/20 text-[var(--text)]'
                  : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              <Captions className="h-3.5 w-3.5 text-[#0064FF]" aria-hidden="true" />
              Somente prontos com legenda PT-BR
            </button>
          ) : null}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              setAppliedQuery(searchInput);
            }}
            className="flex items-center gap-1.5"
          >
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Buscar no CineStream..."
                aria-label="Buscar filmes ou séries no CineStream"
                className="h-9 w-44 rounded-[4px] border border-[var(--border)] bg-[var(--bg-elevated)] pr-3 pl-8 text-xs text-[var(--text)] transition-all placeholder:text-[var(--text-muted)] focus:w-56 focus:border-[#0064FF] focus:outline-none sm:w-52"
              />
            </div>
            <button
              type="submit"
              className="h-9 rounded-[4px] bg-[#0064FF] px-3.5 text-xs font-extrabold uppercase tracking-wider text-white transition-colors hover:bg-[#0052d4]"
            >
              Buscar
            </button>
          </form>
        </div>
      </nav>

      {/* Seletor de Modalidade Independente (Add-ons primeiro por padrão | Provedores nativos segundo) */}
      <section
        aria-label="Seletor de modalidade do CineStream"
        className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-white/10 bg-gradient-to-r from-[#071126] via-[#050c1b] to-[#071126] px-4 py-3"
      >
        <div
          role="tablist"
          aria-label="Modalidade do CineStream"
          className="flex flex-wrap items-center gap-2"
        >
          <button
            type="button"
            role="tab"
            aria-selected={streamMode === 'addons'}
            onClick={() => {
              setStreamMode('addons');
              setActiveHeroIndex(0);
            }}
            className={`inline-flex items-center gap-2 rounded-[6px] border px-4 py-2 text-xs font-extrabold tracking-wide transition-all ${
              streamMode === 'addons'
                ? 'border-[#0064FF] bg-[#0064FF] text-white shadow-[0_6px_18px_-4px_rgba(0,100,255,0.7)]'
                : 'border-white/15 bg-white/5 text-slate-300 hover:border-white/40 hover:text-white'
            }`}
          >
            <Puzzle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add-ons</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={streamMode === 'store'}
            onClick={() => {
              setStreamMode('store');
              setActiveHeroIndex(0);
            }}
            className={`inline-flex items-center gap-2 rounded-[6px] border px-4 py-2 text-xs font-extrabold tracking-wide transition-all ${
              streamMode === 'store'
                ? 'border-[#0064FF] bg-[#0064FF] text-white shadow-[0_6px_18px_-4px_rgba(0,100,255,0.7)]'
                : 'border-white/15 bg-white/5 text-slate-300 hover:border-white/40 hover:text-white'
            }`}
          >
            <Store className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Loja de Addons</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={streamMode === 'providers'}
            onClick={() => {
              setStreamMode('providers');
              setActiveHeroIndex(0);
            }}
            className={`inline-flex items-center gap-2 rounded-[6px] border px-4 py-2 text-xs font-extrabold tracking-wide transition-all ${
              streamMode === 'providers'
                ? 'border-[#0064FF] bg-[#0064FF] text-white shadow-[0_6px_18px_-4px_rgba(0,100,255,0.7)]'
                : 'border-white/15 bg-white/5 text-slate-300 hover:border-white/40 hover:text-white'
            }`}
          >
            <Tv className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Provedores nativos</span>
          </button>
        </div>

        <p className="text-xs text-slate-300">
          {streamMode === 'addons'
            ? `${enabledAddonsCount} add-on(s) ativo(s) · compatível com protocolo Stremio`
            : streamMode === 'store'
              ? 'Descubra e instale add-ons compatíveis com Stremio'
              : 'Fontes nativas independentes (Vidora, StreamBetter e Pomfy)'}
        </p>
      </section>

      {/* =================================================================== */}
      {/* MODALIDADE 1 (PADRÃO): ADD-ONS                                      */}
      {/* =================================================================== */}
      {streamMode === 'addons' ? (
        <div className="space-y-7">
          {addonsError ? <AlertBanner variant="error" message={addonsError} /> : null}
          {actionFeedback ? <AlertBanner variant="success" message={actionFeedback} /> : null}

          {/* Faixa enxuta de gerenciamento dos Add-ons instalados */}
          <section
            aria-label="Add-ons disponíveis no CineStream"
            className="space-y-4 rounded-[12px] border border-white/10 bg-[#050c1b]/80 p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-white sm:text-lg">
                  Seus Add-ons do CineStream
                </h2>
                <p className="text-xs text-slate-300">
                  FenixFlix e BXStreams já vêm sincronizados para todos os usuários. Você pode
                  ativar, desativar ou importar manifestos Stremio compatíveis.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {selectedAddonId ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setSelectedAddonId(undefined)}
                  >
                    Mostrar todos
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void fetchAddonsData()}
                  disabled={addonsLoading}
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Atualizar
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setStreamMode('store')}
                >
                  <Store className="h-3.5 w-3.5" aria-hidden="true" />
                  Explorar loja
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  onClick={() => {
                    setImportError(null);
                    setImportModalOpen(true);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Adicionar add-on
                </Button>
              </div>
            </div>

            {addonsLoading && addonsList.length === 0 ? (
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 2 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-28 animate-pulse rounded-[10px] border border-white/10 bg-white/5"
                  />
                ))}
              </div>
            ) : (
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {addonsList.map((addon) => {
                  const statusBadge = getAddonStatusBadge(addon);
                  const isMutating = mutatingAddonId === addon.id;
                  const isFiltered = selectedAddonId === addon.id;

                  return (
                    <div
                      key={addon.id}
                      className={`flex flex-col justify-between gap-3 rounded-[10px] border p-4 transition-colors ${
                        isFiltered
                          ? 'border-[#0064FF] bg-[#071530]'
                          : 'border-white/10 bg-[#081022]/90 hover:border-white/25'
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2.5">
                            {addon.logoUrl ? (
                              <img
                                src={addon.logoUrl}
                                alt=""
                                className="h-8 w-8 shrink-0 rounded-[6px] bg-white/10 object-cover"
                              />
                            ) : (
                              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] bg-[#0064FF]/20 text-[#60a5fa]">
                                <Puzzle className="h-4 w-4" aria-hidden="true" />
                              </span>
                            )}
                            <div className="min-w-0">
                              <h3 className="truncate text-sm font-bold text-white">
                                {addon.name}
                              </h3>
                              <p className="truncate text-[11px] text-slate-400">
                                {addon.manifestId} · v{addon.version}
                              </p>
                            </div>
                          </div>

                          <span
                            className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${statusBadge.className}`}
                          >
                            {statusBadge.label}
                          </span>
                        </div>

                        {addon.description ? (
                          <p className="line-clamp-2 text-xs text-slate-300">
                            {addon.description}
                          </p>
                        ) : null}

                        {addon.lastError ? (
                          <p className="rounded-[6px] border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
                            {addon.lastError}
                          </p>
                        ) : null}

                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-300">
                          {addon.isGlobalDefault ? (
                            <span className="rounded bg-white/10 px-1.5 py-0.5 font-semibold text-white">
                              Padrão global
                            </span>
                          ) : null}
                          <span className="rounded bg-white/5 px-1.5 py-0.5">
                            {addon.protocol === 'CINESTREAM_NATIVE' ? 'Nativo' : 'Stremio'}
                          </span>
                          {addon.resources.slice(0, 4).map((resName) => (
                            <span
                              key={resName}
                              className="rounded bg-white/5 px-1.5 py-0.5 uppercase"
                            >
                              {resName}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2.5">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            aria-pressed={addon.enabledForUser}
                            disabled={isMutating || addon.isBlocked || addon.status === 'BLOCKED'}
                            onClick={() => void handleToggleAddon(addon)}
                            className={`inline-flex items-center gap-1.5 rounded-[5px] border px-2.5 py-1 text-xs font-bold transition-colors disabled:opacity-50 ${
                              addon.enabledForUser
                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                                : 'border-white/15 bg-white/5 text-slate-200 hover:border-white/40'
                            }`}
                          >
                            <Power className="h-3 w-3" aria-hidden="true" />
                            {addon.enabledForUser ? 'Ativo' : 'Ativar'}
                          </button>

                          {addon.catalogsCount > 0 ? (
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedAddonId((prev) =>
                                  prev === addon.id ? undefined : addon.id,
                                )
                              }
                              className={`rounded-[5px] border px-2.5 py-1 text-xs font-semibold transition-colors ${
                                isFiltered
                                  ? 'border-[#0064FF] bg-[#0064FF]/25 text-white'
                                  : 'border-white/15 bg-white/5 text-slate-300 hover:text-white'
                              }`}
                            >
                              {isFiltered ? 'Filtrando' : 'Ver catálogo'}
                            </button>
                          ) : null}
                        </div>

                        {addon.canUninstall ? (
                          <button
                            type="button"
                            aria-label={`Remover ${addon.name}`}
                            disabled={isMutating}
                            onClick={() => void handleRemoveAddon(addon)}
                            className="inline-flex items-center gap-1 rounded-[5px] border border-red-500/30 bg-red-500/10 px-2.5 py-1 text-xs font-semibold text-red-200 transition-colors hover:bg-red-500/20 disabled:opacity-50"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                            Remover
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Falhas isoladas de add-ons sem derrubar o restante */}
          {(addonCatalog?.errors?.length ?? 0) > 0 ? (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-[10px] border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-100"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-bold">Alguns add-ons não responderam nesta consulta:</p>
                <ul className="list-disc space-y-0.5 pl-4">
                  {addonCatalog?.errors.map((err) => (
                    <li key={err.addonId}>
                      <span className="font-semibold">{err.addonName}:</span> {err.message}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : null}

          {/* Hero Billboard vindo dos catálogos de Add-ons quando disponível */}
          {activeAddonHero ? (
            <section
              aria-label={`Destaque: ${activeAddonHero.title}`}
              className="relative overflow-hidden rounded-[12px] border border-white/10 bg-[#02060d] text-white shadow-[0_32px_80px_-24px_rgba(0,0,0,0.95)]"
            >
              {activeAddonHero.backdropUrl || activeAddonHero.posterUrl ? (
                <img
                  src={activeAddonHero.backdropUrl ?? activeAddonHero.posterUrl ?? undefined}
                  alt=""
                  aria-hidden="true"
                  className="absolute inset-0 h-full w-full object-cover object-center opacity-70"
                />
              ) : null}
              <div className="absolute inset-0 bg-gradient-to-r from-[#02060d] via-[#02060d]/85 to-transparent" />
              <div className="absolute inset-0 bg-gradient-to-t from-[#02060d] via-[#02060d]/25 to-black/35" />

              <div className="relative z-10 flex min-h-[380px] flex-col justify-end gap-6 p-6 sm:min-h-[440px] sm:p-10 lg:flex-row lg:items-end lg:justify-between">
                <div className="max-w-xl space-y-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                    {activeAddonHero.effectiveBrAge ? (
                      <BrAgeBadge age={activeAddonHero.effectiveBrAge} />
                    ) : null}
                    <span className="rounded bg-[#0064FF] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white">
                      {activeAddonHero.addonName}
                    </span>
                    <span className="font-semibold uppercase tracking-wider text-slate-200">
                      {activeAddonHero.type === 'MOVIE' ? 'Filme' : 'Série'}
                    </span>
                    {activeAddonHero.releaseYear ? <span>· {activeAddonHero.releaseYear}</span> : null}
                    {activeAddonHero.tmdbRating ? (
                      <span className="inline-flex items-center gap-1 font-bold text-white">
                        ·
                        <Star className="h-3.5 w-3.5 fill-[var(--star)] text-[var(--star)]" aria-hidden="true" />
                        {activeAddonHero.tmdbRating.toFixed(1)}
                      </span>
                    ) : null}
                  </div>

                  <h2 className="font-display text-3xl font-extrabold uppercase leading-[1.04] tracking-tight text-white sm:text-5xl">
                    {activeAddonHero.title}
                  </h2>

                  {activeAddonHero.overview ? (
                    <p className="line-clamp-3 text-sm leading-relaxed text-slate-200/90">
                      {activeAddonHero.overview}
                    </p>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <Link
                      href={
                        activeAddonHero.contentId
                          ? `/stream/${activeAddonHero.contentId}`
                          : `/descoberta?q=${encodeURIComponent(activeAddonHero.title)}`
                      }
                      className="inline-flex h-11 items-center gap-2 rounded-[4px] bg-[#0064FF] px-7 text-xs font-extrabold uppercase tracking-[0.12em] text-white shadow-[0_10px_28px_-6px_rgba(0,100,255,0.65)] transition-all hover:scale-[1.02] hover:bg-[#0052d4]"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      {activeAddonHero.contentId ? 'Assistir agora' : 'Encontrar no CineMatch'}
                    </Link>
                  </div>
                </div>

                {addonHeroItems.length > 1 ? (
                  <div
                    aria-label="Destaques dos add-ons"
                    className="scrollbar-none flex items-end gap-2.5 overflow-x-auto pt-2 pb-1 lg:max-w-[52%] lg:justify-end"
                  >
                    {addonHeroItems.map((item, idx) => {
                      const selected = item.externalId === activeAddonHero.externalId;
                      return (
                        <button
                          key={`${item.addonKey}-${item.externalId}`}
                          type="button"
                          onClick={() => setActiveHeroIndex(idx)}
                          aria-label={`Selecionar destaque ${item.title}`}
                          aria-pressed={selected}
                          className={`relative aspect-[2/3] w-[66px] shrink-0 overflow-hidden rounded-[6px] bg-[#0a1222] transition-all duration-200 sm:w-[82px] ${
                            selected
                              ? 'scale-[1.06] opacity-100 ring-2 ring-white shadow-[0_12px_28px_rgba(0,0,0,0.85)]'
                              : 'opacity-65 hover:opacity-100 hover:ring-1 hover:ring-white/70'
                          }`}
                        >
                          {item.posterUrl ? (
                            <img
                              src={item.posterUrl}
                              alt={item.title}
                              className="h-full w-full object-cover"
                            />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            </section>
          ) : null}

          {/* Continuar assistindo (preservado no CineMatch) */}
          {continueList.length > 0 ? (
            <StreamCarouselRow
              ariaLabel="Continuar assistindo"
              title="Continuar assistindo"
              rightSlot={
                <span className="text-[11px] font-medium text-[var(--text-muted)]">
                  Retome de onde parou
                </span>
              }
            >
              {continueList.map((entry) => {
                const pct =
                  entry.durationSeconds > 0
                    ? Math.min(100, Math.round((entry.positionSeconds / entry.durationSeconds) * 100))
                    : 0;
                const qs = new URLSearchParams();
                if (entry.type === 'SERIES' && entry.seasonNumber && entry.episodeNumber) {
                  qs.set('season', String(entry.seasonNumber));
                  qs.set('episode', String(entry.episodeNumber));
                }
                const suffix = qs.toString();
                const href = `/stream/${entry.contentId}${suffix ? `?${suffix}` : ''}`;

                return (
                  <Link
                    key={`${entry.contentId}-${entry.seasonNumber ?? 0}-${entry.episodeNumber ?? 0}`}
                    href={href}
                    className="group w-[240px] shrink-0 snap-start sm:w-[272px]"
                  >
                    <div className="relative aspect-video overflow-hidden rounded-[8px] bg-[#0a1222] transition-all duration-200 group-hover:scale-[1.02] group-hover:ring-2 group-hover:ring-white">
                      <img
                        src={
                          getTmdbBackdropUrl(entry.backdropPath, 'w780') ??
                          getTmdbPosterUrl(entry.posterPath, 'w342')
                        }
                        alt={entry.title}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/15" />
                      <div className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-200 group-hover:opacity-100">
                        <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#0064FF] text-white shadow-xl">
                          <Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden="true" />
                        </span>
                      </div>
                      {entry.completed ? (
                        <span className="absolute top-0 left-0 inline-flex items-center gap-1 rounded-br-[4px] bg-emerald-600 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-white">
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          Concluído
                        </span>
                      ) : null}
                      <div className="absolute inset-x-0 bottom-0 h-1 bg-white/25">
                        <div className="h-full bg-[#0064FF]" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                    <div className="mt-1.5 px-0.5">
                      <p className="truncate text-[13px] font-medium text-[var(--text)] transition-colors group-hover:text-white">
                        {entry.title}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {entry.type === 'SERIES' && entry.seasonNumber && entry.episodeNumber
                          ? `T${entry.seasonNumber} · E${entry.episodeNumber} · ${pct}%`
                          : `${pct}% assistido`}
                      </p>
                    </div>
                  </Link>
                );
              })}
            </StreamCarouselRow>
          ) : null}

          {/* Resultados da busca nos add-ons */}
          {appliedQuery.trim() ? (
            <section className="space-y-4" aria-label="Resultados da busca nos add-ons">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[var(--text)] sm:text-lg">
                  Resultados nos add-ons para &ldquo;{appliedQuery}&rdquo;
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setAppliedQuery('');
                  }}
                  className="rounded-[4px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-1 text-xs font-semibold text-[#0064FF] hover:border-[#0064FF]"
                >
                  Limpar busca
                </button>
              </div>
              {(addonCatalog?.searchResults?.length ?? 0) === 0 ? (
                <Card className="p-8 text-center text-sm text-[var(--text-muted)]">
                  Nenhum item retornado pelos catálogos dos add-ons ativos. Você também pode abrir
                  qualquer título pelo catálogo do CineMatch em{' '}
                  <Link href="/descoberta" className="font-semibold text-[#0064FF] underline">
                    Descoberta
                  </Link>
                  .
                </Card>
              ) : (
                <div className="flex flex-wrap gap-3.5">
                  {addonCatalog?.searchResults?.map((item) => (
                    <AddonPosterCard
                      key={`${item.addonKey}-${item.type}-${item.externalId}`}
                      item={item}
                    />
                  ))}
                </div>
              )}
            </section>
          ) : null}

          {/* Prateleiras dos catálogos agregados de Add-ons */}
          {(addonCatalog?.shelves ?? []).map((shelf) => (
            <StreamCarouselRow
              key={shelf.id}
              ariaLabel={shelf.title}
              title={shelf.title}
              subtitle={`Via ${shelf.addonName}`}
            >
              {shelf.items.map((item) => (
                <AddonPosterCard
                  key={`${shelf.id}-${item.externalId}`}
                  item={item}
                />
              ))}
            </StreamCarouselRow>
          ))}

          {/* Estado informativo elegante quando nenhum add-on expõe catálogo próprio */}
          {!addonsLoading &&
          (addonCatalog?.shelves?.length ?? 0) === 0 &&
          !appliedQuery.trim() ? (
            <section
              aria-label="Descoberta com add-ons no CineStream"
              className="relative overflow-hidden rounded-[12px] border border-white/10 bg-[#02060d] p-7 text-white sm:p-10"
            >
              <div className="relative z-10 max-w-2xl space-y-3.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-[0.14em] text-[#3b82f6]">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  Catálogo integrado CineMatch + Add-ons
                </span>
                <h2 className="font-display text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
                  Escolha qualquer filme ou série para reproduzir pelos seus add-ons
                </h2>
                <p className="text-sm leading-relaxed text-slate-300">
                  Os add-ons de stream e legendas ativos são consultados automaticamente ao abrir a
                  página de reprodução de qualquer título no CineMatch. Para exibir fileiras extras
                  aqui, importe também um add-on Stremio com catálogos públicos ou explore o catálogo
                  oficial.
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Link
                    href="/descoberta"
                    className="inline-flex h-10 items-center gap-2 rounded-[4px] bg-[#0064FF] px-5 text-xs font-extrabold uppercase tracking-[0.12em] text-white transition-colors hover:bg-[#0052d4]"
                  >
                    <Compass className="h-4 w-4" aria-hidden="true" />
                    Explorar catálogo CineMatch
                  </Link>
                  <button
                    type="button"
                    onClick={() => setStreamMode('providers')}
                    className="inline-flex h-10 items-center gap-2 rounded-[4px] border border-white/20 bg-white/5 px-5 text-xs font-bold uppercase tracking-[0.1em] text-white transition-colors hover:border-white/50"
                  >
                    Ver provedores nativos
                  </button>
                </div>
              </div>
            </section>
          ) : null}
        </div>
      ) : streamMode === 'store' ? (
        <AddonStoreSection
          installedAddons={addonsList}
          onRefreshInstalled={refreshInstalledAddons}
          onOpenImportUrlModal={() => {
            setImportError(null);
            setImportModalOpen(true);
          }}
          onGoToManageAddons={() => setStreamMode('addons')}
        />
      ) : (
        /* ================================================================= */
        /* MODALIDADE 2: PROVEDORES NATIVOS (PRESERVADA INTEGRALMENTE)       */
        /* ================================================================= */
        <div className="space-y-7">
          {activeDirectProviders.length > 0 ? (
            <section
              aria-label="Provedores disponíveis no CineStream"
              className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-white/10 bg-gradient-to-r from-[#071126] via-[#050c1b] to-[#071126] px-4 py-3"
            >
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] text-slate-300">
                <Tv className="h-3.5 w-3.5 text-[#0064FF]" aria-hidden="true" />
                <span>Provedor</span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {activeDirectProviders.map((provider) => {
                  const selected = effectiveProviderId === provider.id;
                  return (
                    <button
                      key={provider.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setSelectedProviderId(provider.id)}
                      className={`inline-flex items-center gap-2 rounded-[4px] border px-3.5 py-1.5 text-xs font-extrabold tracking-wide transition-all ${
                        selected
                          ? 'border-[#0064FF] bg-[#0064FF] text-white shadow-[0_6px_18px_-4px_rgba(0,100,255,0.7)]'
                          : 'border-white/15 bg-white/5 text-slate-300 hover:border-white/50 hover:text-white'
                      }`}
                    >
                      <span>{formatPublicProviderName(provider.name)}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          ) : null}

          {providersError ? <AlertBanner variant="error" message={providersError} /> : null}

          {!providersLoading && activeDirectProviders.length === 0 ? (
            <section
              aria-label="CineStream em preparação"
              className="relative overflow-hidden rounded-[12px] border border-white/10 bg-[#02060d] p-8 text-white shadow-[0_32px_80px_-24px_rgba(0,0,0,0.95)] sm:p-12"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-24 right-0 h-72 w-72 rounded-full bg-[#0064FF]/20 blur-3xl"
              />
              <div className="relative z-10 max-w-2xl space-y-4">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-[0.14em] text-[#3b82f6]">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  CineStream
                </span>
                <h2 className="font-display text-2xl font-extrabold uppercase tracking-tight text-white sm:text-4xl">
                  Nenhum provedor de streaming ativo no momento
                </h2>
                <p className="text-sm leading-relaxed text-slate-300">
                  Para exibir apenas fontes reais e disponíveis, o catálogo do CineStream é
                  atualizado automaticamente conforme os provedores licenciados estiverem habilitados.
                </p>
                <div className="pt-2">
                  <Link
                    href="/descoberta"
                    className="inline-flex h-11 items-center gap-2 rounded-[4px] bg-[#0064FF] px-6 text-xs font-extrabold uppercase tracking-[0.12em] text-white shadow-[0_10px_28px_-6px_rgba(0,100,255,0.65)] transition-colors hover:bg-[#0052d4]"
                  >
                    <Compass className="h-4 w-4" aria-hidden="true" />
                    Explorar catálogo CineMatch
                  </Link>
                </div>
              </div>
            </section>
          ) : null}

          {activeProviderHero ? (
            <section
              aria-label={`Destaque: ${activeProviderHero.title}`}
              className="relative overflow-hidden rounded-[12px] border border-white/10 bg-[#02060d] text-white shadow-[0_32px_80px_-24px_rgba(0,0,0,0.95)]"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-1/3 w-2/3 bg-[radial-gradient(circle_at_60%_35%,rgba(0,115,230,0.22),transparent_65%)]"
              />

              {providerHeroBackdrop ? (
                <img
                  src={providerHeroBackdrop}
                  alt=""
                  aria-hidden="true"
                  className="absolute inset-0 h-full w-full object-cover object-center opacity-70 transition-all duration-500"
                />
              ) : null}

              <div className="absolute inset-0 bg-gradient-to-r from-[#02060d] via-[#02060d]/80 to-transparent" />
              <div className="absolute inset-0 bg-gradient-to-t from-[#02060d] via-[#02060d]/25 to-black/35" />

              <div className="relative z-10 flex min-h-[430px] flex-col justify-end gap-6 p-6 sm:min-h-[500px] sm:p-10 lg:min-h-[540px] lg:flex-row lg:items-end lg:justify-between">
                <div className="max-w-xl space-y-3.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                    <BrAgeBadge age={activeProviderHero.effectiveBrAge} />
                    <span className="font-semibold uppercase tracking-wider text-slate-200">
                      {activeProviderHero.type === 'MOVIE' ? 'Filme' : 'Série'}
                    </span>
                    {activeProviderHero.releaseYear ? (
                      <span>· {activeProviderHero.releaseYear}</span>
                    ) : null}
                    {activeProviderHero.runtimeMinutes ? (
                      <span>· {activeProviderHero.runtimeMinutes} min</span>
                    ) : null}
                    {activeProviderHero.tmdbRating ? (
                      <span className="inline-flex items-center gap-1 font-bold text-white">
                        ·
                        <Star
                          className="h-3.5 w-3.5 fill-[var(--star)] text-[var(--star)]"
                          aria-hidden="true"
                        />
                        {activeProviderHero.tmdbRating.toFixed(1)}
                      </span>
                    ) : null}
                  </div>

                  <h2 className="font-display text-3xl font-extrabold uppercase leading-[1.02] tracking-tight text-white sm:text-5xl lg:text-6xl">
                    {activeProviderHero.title}
                  </h2>

                  <div className="flex flex-wrap items-center gap-3">
                    <p className="text-xs font-extrabold uppercase tracking-[0.14em] text-emerald-400">
                      {activeProviderHero.hasPtBrSubtitles
                        ? 'Legenda PT-BR confirmada'
                        : activeProviderHero.hasPtBrAudio
                          ? 'Dublado em PT-BR disponível'
                          : 'Disponível para reprodução'}
                    </p>
                    {activeProviderHero.hasPtBrAudio && activeProviderHero.hasPtBrSubtitles ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-sky-300">
                        <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Dublado PT-BR
                      </span>
                    ) : null}
                  </div>

                  {activeProviderHero.overview ? (
                    <p className="line-clamp-3 text-sm leading-relaxed text-slate-200/90">
                      {activeProviderHero.overview}
                    </p>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    <Link
                      href={buildTitleStreamHref(activeProviderHero.id, linkProviderId)}
                      className="inline-flex h-11 items-center gap-2 rounded-[4px] bg-[#0064FF] px-7 text-xs font-extrabold uppercase tracking-[0.12em] text-white shadow-[0_10px_28px_-6px_rgba(0,100,255,0.65)] transition-all hover:scale-[1.02] hover:bg-[#0052d4]"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      Assistir agora
                    </Link>
                    <Link
                      href={`/conteudo/${activeProviderHero.id}`}
                      aria-label={`Ficha de ${activeProviderHero.title} no CineMatch`}
                      title="Ver ficha completa no CineMatch"
                      className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/40 bg-black/45 text-white backdrop-blur-sm transition-colors hover:border-white hover:bg-white/15"
                    >
                      <Plus className="h-5 w-5" aria-hidden="true" />
                    </Link>
                  </div>
                </div>

                {featuredProviderHeroes.length > 1 ? (
                  <div
                    aria-label="Destaques em cartaz"
                    className="scrollbar-none flex items-end gap-2.5 overflow-x-auto pt-2 pb-1 lg:max-w-[52%] lg:justify-end"
                  >
                    {featuredProviderHeroes.map((item, idx) => {
                      const selected = item.id === activeProviderHero.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setActiveHeroIndex(idx)}
                          aria-label={`Selecionar destaque ${item.title}`}
                          aria-pressed={selected}
                          className={`group relative aspect-[2/3] w-[66px] shrink-0 overflow-hidden rounded-[6px] bg-[#0a1222] transition-all duration-200 sm:w-[82px] ${
                            selected
                              ? 'scale-[1.06] opacity-100 ring-2 ring-white shadow-[0_12px_28px_rgba(0,0,0,0.85)]'
                              : 'opacity-65 hover:opacity-100 hover:ring-1 hover:ring-white/70'
                          }`}
                        >
                          <img
                            src={getTmdbPosterUrl(item.posterPath, 'w342')}
                            alt={item.title}
                            className="h-full w-full object-cover"
                          />
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            </section>
          ) : null}

          {activeDirectProviders.length > 0 ? (
            <section aria-label="Atalhos rápidos do catálogo" className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {(
                [
                  {
                    label: 'CineStream',
                    sub: 'Tudo disponível',
                    active:
                      activeType === 'ALL' &&
                      !onlyPtBrSubtitles &&
                      !selectedGenreId &&
                      !appliedQuery,
                    onClick: () => {
                      setActiveType('ALL');
                      setOnlyPtBrSubtitles(false);
                      setSelectedGenreId(undefined);
                      setSearchInput('');
                      setAppliedQuery('');
                    },
                  },
                  {
                    label: 'Filmes',
                    sub: 'Longas em cartaz',
                    active: activeType === 'MOVIE',
                    onClick: () => setActiveType('MOVIE'),
                  },
                  {
                    label: 'Séries',
                    sub: 'Temporadas disponíveis',
                    active: activeType === 'SERIES',
                    onClick: () => setActiveType('SERIES'),
                  },
                  {
                    label: 'PT-BR',
                    sub: 'Legendas confirmadas',
                    active: onlyPtBrSubtitles,
                    onClick: () => setOnlyPtBrSubtitles((prev) => !prev),
                  },
                  {
                    label: 'Catálogo',
                    sub: 'Limpar filtros',
                    active: false,
                    onClick: () => {
                      setSelectedGenreId(undefined);
                      setSearchInput('');
                      setAppliedQuery('');
                      setOnlyPtBrSubtitles(false);
                    },
                  },
                ] as const
              ).map((hub) => (
                <button
                  key={hub.label}
                  type="button"
                  onClick={hub.onClick}
                  className={`group relative overflow-hidden rounded-[10px] border bg-gradient-to-b from-[#13295e] via-[#0c1c42] to-[#060f24] px-4 py-4 text-center shadow-lg transition-all duration-200 hover:-translate-y-0.5 hover:border-white/70 hover:shadow-[0_12px_30px_-10px_rgba(0,100,255,0.55)] ${
                    hub.active ? 'border-white ring-1 ring-white/70' : 'border-white/15'
                  }`}
                >
                  <span className="block font-display text-base font-extrabold tracking-wide text-white sm:text-lg">
                    {hub.label}
                  </span>
                  <span className="mt-0.5 block text-[10px] font-medium uppercase tracking-wider text-slate-300/80">
                    {hub.sub}
                  </span>
                </button>
              ))}
            </section>
          ) : null}

          {continueList.length > 0 && activeDirectProviders.length > 0 ? (
            <StreamCarouselRow
              ariaLabel="Continuar assistindo"
              title="Continuar assistindo"
              rightSlot={
                <span className="text-[11px] font-medium text-[var(--text-muted)]">
                  Retome de onde parou
                </span>
              }
            >
              {continueList.map((entry) => {
                const pct =
                  entry.durationSeconds > 0
                    ? Math.min(100, Math.round((entry.positionSeconds / entry.durationSeconds) * 100))
                    : 0;
                const qs = new URLSearchParams();
                if (entry.type === 'SERIES' && entry.seasonNumber && entry.episodeNumber) {
                  qs.set('season', String(entry.seasonNumber));
                  qs.set('episode', String(entry.episodeNumber));
                }
                if (linkProviderId) {
                  qs.set('providerId', linkProviderId);
                }
                const suffix = qs.toString();
                const href = `/stream/${entry.contentId}${suffix ? `?${suffix}` : ''}`;

                return (
                  <Link
                    key={`${entry.contentId}-${entry.seasonNumber ?? 0}-${entry.episodeNumber ?? 0}`}
                    href={href}
                    className="group w-[240px] shrink-0 snap-start sm:w-[272px]"
                  >
                    <div className="relative aspect-video overflow-hidden rounded-[8px] bg-[#0a1222] transition-all duration-200 group-hover:scale-[1.02] group-hover:ring-2 group-hover:ring-white">
                      <img
                        src={
                          getTmdbBackdropUrl(entry.backdropPath, 'w780') ??
                          getTmdbPosterUrl(entry.posterPath, 'w342')
                        }
                        alt={entry.title}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/15" />
                      <div className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-200 group-hover:opacity-100">
                        <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#0064FF] text-white shadow-xl">
                          <Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden="true" />
                        </span>
                      </div>
                      {entry.completed ? (
                        <span className="absolute top-0 left-0 inline-flex items-center gap-1 rounded-br-[4px] bg-emerald-600 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-white">
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          Concluído
                        </span>
                      ) : null}
                      <div className="absolute inset-x-0 bottom-0 h-1 bg-white/25">
                        <div className="h-full bg-[#0064FF]" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                    <div className="mt-1.5 px-0.5">
                      <p className="truncate text-[13px] font-medium text-[var(--text)] transition-colors group-hover:text-white">
                        {entry.title}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {entry.type === 'SERIES' && entry.seasonNumber && entry.episodeNumber
                          ? `T${entry.seasonNumber} · E${entry.episodeNumber} · ${pct}%`
                          : `${pct}% assistido`}
                      </p>
                    </div>
                  </Link>
                );
              })}
            </StreamCarouselRow>
          ) : null}

          {appliedQuery.trim() && activeDirectProviders.length > 0 ? (
            <section className="space-y-4" aria-label="Resultados da busca">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[var(--text)] sm:text-lg">
                  Resultados para &ldquo;{appliedQuery}&rdquo;
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setAppliedQuery('');
                  }}
                  className="rounded-[4px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-1 text-xs font-semibold text-[#0064FF] hover:border-[#0064FF]"
                >
                  Limpar busca
                </button>
              </div>
              {(catalog?.searchResults?.length ?? 0) === 0 ? (
                <Card className="p-8 text-center text-sm text-[var(--text-muted)]">
                  Nenhum título disponível neste provedor para os filtros atuais.
                </Card>
              ) : (
                <div className="flex flex-wrap gap-3.5">
                  {catalog?.searchResults?.map((item) => (
                    <StreamPosterCard key={item.id} item={item} providerId={linkProviderId} />
                  ))}
                </div>
              )}
            </section>
          ) : null}

          {!providersLoading &&
          activeDirectProviders.length > 0 &&
          !hasAvailableProviderTitles &&
          !appliedQuery.trim() ? (
            <Card className="space-y-3 p-8 text-center">
              <p className="text-sm font-semibold text-[var(--text)]">
                Nenhum título disponível neste provedor para os filtros selecionados.
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                Tente limpar os filtros ou selecionar outro provedor habilitado acima.
              </p>
              {onlyPtBrSubtitles || selectedGenreId !== undefined || activeType !== 'ALL' ? (
                <div>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveType('ALL');
                      setSelectedGenreId(undefined);
                      setOnlyPtBrSubtitles(false);
                    }}
                    className="rounded-[4px] bg-[#0064FF] px-4 py-2 text-xs font-extrabold uppercase tracking-wider text-white hover:bg-[#0052d4]"
                  >
                    Limpar filtros
                  </button>
                </div>
              ) : null}
            </Card>
          ) : null}

          {providersLoading && !catalog ? (
            <div className="space-y-6" aria-busy="true" aria-label="Carregando catálogo do CineStream">
              <div className="h-[420px] animate-pulse rounded-[12px] border border-white/10 bg-[#081020]" />
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                {Array.from({ length: 5 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-16 animate-pulse rounded-[10px] border border-white/10 bg-[#0c1c42]/60"
                  />
                ))}
              </div>
              <div className="flex gap-3.5 overflow-hidden">
                {Array.from({ length: 7 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="aspect-[2/3] w-[148px] shrink-0 animate-pulse rounded-[6px] bg-[var(--bg-muted)] sm:w-[184px]"
                  />
                ))}
              </div>
            </div>
          ) : null}

          {(catalog?.shelves ?? []).map((shelf) => (
            <StreamCarouselRow
              key={shelf.id}
              ariaLabel={shelf.title}
              title={shelf.title}
              subtitle={shelf.subtitle}
            >
              {shelf.items.map((item) => (
                <StreamPosterCard
                  key={`${shelf.id}-${item.id}`}
                  item={item}
                  providerId={linkProviderId}
                />
              ))}
            </StreamCarouselRow>
          ))}
        </div>
      )}

      {/* Modal de importação por URL de manifesto Stremio */}
      <Modal
        open={importModalOpen}
        onClose={() => {
          if (!importSubmitting) {
            setImportModalOpen(false);
          }
        }}
        title="Importar add-on Stremio"
        description="Cole a URL completa do arquivo manifest.json (HTTPS público). O CineStream valida SSRF, esquema e recursos suportados antes de ativar."
      >
        <form onSubmit={(e) => void handleImportManifest(e)} className="space-y-4">
          {importError ? <AlertBanner variant="error" message={importError} /> : null}

          <div className="space-y-1.5">
            <label
              htmlFor="addon-manifest-url"
              className="block text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]"
            >
              URL do manifesto Stremio
            </label>
            <input
              id="addon-manifest-url"
              type="url"
              required
              value={manifestUrlInput}
              onChange={(e) => setManifestUrlInput(e.target.value)}
              placeholder="https://exemplo.com/manifest.json"
              className="h-10 w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 text-sm text-[var(--text)] focus:border-[#0064FF] focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              disabled={importSubmitting}
              onClick={() => setImportModalOpen(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={importSubmitting}>
              {importSubmitting ? 'Validando manifesto...' : 'Importar add-on'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
