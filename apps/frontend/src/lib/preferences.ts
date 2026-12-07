'use client';

import type { EpisodeNumberFormat } from '@cinematch/shared';
import type { UserSettingsDto } from './types';

export type StartRouteOption = '/' | '/descoberta' | '/biblioteca' | '/series';
export type LibraryLayoutOption = 'MODERN' | 'COMPACT';
export type PlaybackIndicatorOption = 'COMPACT' | 'DETAILED';
export type ReminderLeadTimeOption = 'AT_RELEASE' | '1H_BEFORE' | '1D_BEFORE' | '3D_BEFORE';

export type MobileDockRoute =
  | '/'
  | '/descoberta'
  | '/biblioteca'
  | '/watchlist'
  | '/recomendacoes'
  | '/coop'
  | '/stream'
  | '/series'
  | '/busca'
  | '/tendencias'
  | '/calendario'
  | '/colecoes'
  | '/historico'
  | '/sorteio'
  | '/perfil';

export const MIN_MOBILE_DOCK_ROUTES = 3;
export const MAX_MOBILE_DOCK_ROUTES = 5;

export const MOBILE_DOCK_OPTIONS: ReadonlyArray<{
  href: MobileDockRoute;
  label: string;
  shortLabel: string;
}> = [
  { href: '/', label: 'Início', shortLabel: 'Início' },
  { href: '/descoberta', label: 'Descoberta', shortLabel: 'Descobrir' },
  { href: '/biblioteca', label: 'Minha coleção', shortLabel: 'Coleção' },
  { href: '/watchlist', label: 'Watchlist', shortLabel: 'Watchlist' },
  { href: '/recomendacoes', label: 'Recomendações', shortLabel: 'Para você' },
  { href: '/coop', label: 'Coop', shortLabel: 'Coop' },
  { href: '/stream', label: 'CineStream', shortLabel: 'Stream' },
  { href: '/series', label: 'Séries', shortLabel: 'Séries' },
  { href: '/busca', label: 'Busca', shortLabel: 'Busca' },
  { href: '/tendencias', label: 'Tendências', shortLabel: 'Em alta' },
  { href: '/calendario', label: 'Calendário', shortLabel: 'Estreias' },
  { href: '/colecoes', label: 'Coleções', shortLabel: 'Listas' },
  { href: '/historico', label: 'Histórico', shortLabel: 'Histórico' },
  { href: '/sorteio', label: 'Sorteio', shortLabel: 'Sorteio' },
  { href: '/perfil', label: 'Perfil', shortLabel: 'Perfil' },
];

export const DEFAULT_MOBILE_DOCK_ROUTES: MobileDockRoute[] = [
  '/',
  '/descoberta',
  '/biblioteca',
  '/recomendacoes',
  '/coop',
];

const VALID_MOBILE_DOCK_ROUTE_SET = new Set<string>(MOBILE_DOCK_OPTIONS.map((opt) => opt.href));

export function sanitizeMobileDockRoutes(input: unknown): MobileDockRoute[] {
  if (!Array.isArray(input)) {
    return [...DEFAULT_MOBILE_DOCK_ROUTES];
  }
  const unique: MobileDockRoute[] = [];
  for (const item of input) {
    if (
      typeof item === 'string' &&
      VALID_MOBILE_DOCK_ROUTE_SET.has(item) &&
      !unique.includes(item as MobileDockRoute)
    ) {
      unique.push(item as MobileDockRoute);
      if (unique.length >= MAX_MOBILE_DOCK_ROUTES) {
        break;
      }
    }
  }
  if (unique.length < MIN_MOBILE_DOCK_ROUTES) {
    return [...DEFAULT_MOBILE_DOCK_ROUTES];
  }
  return unique;
}

export interface CineMatchUiPrefs {
  pureBlack: boolean;
  episodeNumberFormat: EpisodeNumberFormat;
  startRoute: StartRouteOption;
  libraryLayout: LibraryLayoutOption;
  playbackIndicator: PlaybackIndicatorOption;
  posterShowRating: boolean;
  posterShowWatchedBadge: boolean;
  askWatchedDate: boolean;
  celebrateCompletedSeries: boolean;
  hideWatchedInDiscovery: boolean;
  adultContent: boolean;
  region: string;
  commentLanguages: string;
  reminderLeadTime: ReminderLeadTimeOption;
  reminderTime: string;
  quietHoursEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
  socialNotifications: {
    activity: boolean;
    comments: boolean;
    mentions: boolean;
    likes: boolean;
    newFollowers: boolean;
  };
  homeSectionsOrder: string[];
  mobileDockRoutes: MobileDockRoute[];
}

export const DEFAULT_HOME_SECTIONS_ORDER = [
  'continueWatching',
  'forYou',
  'recentGenres',
  'trending',
  'releases',
];

export const DEFAULT_UI_PREFS: CineMatchUiPrefs = {
  pureBlack: false,
  episodeNumberFormat: 'S01 | E1',
  startRoute: '/',
  libraryLayout: 'MODERN',
  playbackIndicator: 'COMPACT',
  posterShowRating: true,
  posterShowWatchedBadge: true,
  askWatchedDate: false,
  celebrateCompletedSeries: true,
  hideWatchedInDiscovery: false,
  adultContent: false,
  region: 'BR',
  commentLanguages: 'ALL',
  reminderLeadTime: 'AT_RELEASE',
  reminderTime: '20:00',
  quietHoursEnabled: false,
  quietHoursStart: '22:00',
  quietHoursEnd: '08:00',
  socialNotifications: {
    activity: false,
    comments: false,
    mentions: false,
    likes: false,
    newFollowers: false,
  },
  homeSectionsOrder: DEFAULT_HOME_SECTIONS_ORDER,
  mobileDockRoutes: DEFAULT_MOBILE_DOCK_ROUTES,
};

const UI_PREFS_STORAGE_KEY = 'cinematch:ui-prefs';
export const UI_PREFS_UPDATED_EVENT = 'cinematch:ui-prefs-updated';

export function mergeWithDefaultUiPrefs(partial?: Partial<CineMatchUiPrefs> | null): CineMatchUiPrefs {
  if (!partial || typeof partial !== 'object') {
    return {
      ...DEFAULT_UI_PREFS,
      socialNotifications: { ...DEFAULT_UI_PREFS.socialNotifications },
      mobileDockRoutes: [...DEFAULT_MOBILE_DOCK_ROUTES],
    };
  }
  return {
    ...DEFAULT_UI_PREFS,
    ...partial,
    socialNotifications: {
      ...DEFAULT_UI_PREFS.socialNotifications,
      ...(partial.socialNotifications && typeof partial.socialNotifications === 'object'
        ? partial.socialNotifications
        : {}),
    },
    homeSectionsOrder:
      Array.isArray(partial.homeSectionsOrder) && partial.homeSectionsOrder.length > 0
        ? partial.homeSectionsOrder.filter((s): s is string => typeof s === 'string')
        : DEFAULT_HOME_SECTIONS_ORDER,
    mobileDockRoutes: sanitizeMobileDockRoutes(partial.mobileDockRoutes),
  };
}

export function extractUiPrefsFromSettings(settings: UserSettingsDto | null | undefined): CineMatchUiPrefs {
  const layout = settings?.recommendationSectionLayout;
  const raw =
    layout && typeof layout === 'object' && !Array.isArray(layout)
      ? (layout.v102Prefs as Partial<CineMatchUiPrefs> | undefined)
      : undefined;
  if (raw) {
    return mergeWithDefaultUiPrefs(raw);
  }
  return loadLocalUiPrefs();
}

export function mergeUiPrefsIntoLayout(
  existingLayout: Record<string, unknown> | null | undefined,
  nextPrefs: Partial<CineMatchUiPrefs>,
): Record<string, unknown> {
  const base =
    existingLayout && typeof existingLayout === 'object' && !Array.isArray(existingLayout)
      ? { ...existingLayout }
      : {};
  const current = mergeWithDefaultUiPrefs(
    (base.v102Prefs as Partial<CineMatchUiPrefs> | undefined) ?? loadLocalUiPrefs(),
  );
  const merged = mergeWithDefaultUiPrefs({
    ...current,
    ...nextPrefs,
    socialNotifications: {
      ...current.socialNotifications,
      ...(nextPrefs.socialNotifications ?? {}),
    },
  });
  saveLocalUiPrefs(merged);
  return {
    ...base,
    v102Prefs: merged,
  };
}

export function loadLocalUiPrefs(): CineMatchUiPrefs {
  if (typeof window === 'undefined') {
    return mergeWithDefaultUiPrefs(null);
  }
  try {
    const raw = window.localStorage.getItem(UI_PREFS_STORAGE_KEY);
    if (!raw) return mergeWithDefaultUiPrefs(null);
    return mergeWithDefaultUiPrefs(JSON.parse(raw) as Partial<CineMatchUiPrefs>);
  } catch {
    return mergeWithDefaultUiPrefs(null);
  }
}

export function saveLocalUiPrefs(prefs: CineMatchUiPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(UI_PREFS_STORAGE_KEY, JSON.stringify(prefs));
    window.dispatchEvent(new CustomEvent(UI_PREFS_UPDATED_EVENT, { detail: prefs }));
  } catch {
    // Ignore storage quota errors
  }
}

export function applyPureBlackToDom(enabled: boolean): void {
  if (typeof document === 'undefined') return;
  if (enabled) {
    document.documentElement.setAttribute('data-pure-black', 'true');
  } else {
    document.documentElement.removeAttribute('data-pure-black');
  }
}
