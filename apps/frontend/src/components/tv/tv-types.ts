import type { CinestreamCatalogItem } from '@/lib/cinestream-api';

export const CLAQUET_APP_VERSION = 'v1.6.0';

export type TVSection = 'home' | 'movies' | 'series' | 'watchlist' | 'search' | 'profile' | 'settings';

export interface TVPreferences {
  theme: 'dark' | 'light';
  defaultQuality: '4K' | '1080p' | '720p';
  preferredAudio: 'pt-BR' | 'en';
  preferredAudioMode?: 'dublado' | 'legendado';
  subtitleLanguage: 'pt-BR' | 'en' | 'off';
  subtitleSize?: 'sm' | 'md' | 'lg';
  subtitleOffsetSec?: number;
  autoplayNextEpisode: boolean;
  skipIntroSeconds: number;
  cardDensity: 'comfortable' | 'compact';
  animations: boolean;
  introSplashEnabled: boolean;
}

export const DEFAULT_TV_PREFERENCES: TVPreferences = {
  theme: 'dark',
  defaultQuality: '1080p',
  preferredAudio: 'pt-BR',
  preferredAudioMode: 'dublado',
  subtitleLanguage: 'pt-BR',
  subtitleSize: 'md',
  subtitleOffsetSec: 0,
  autoplayNextEpisode: true,
  skipIntroSeconds: 85,
  cardDensity: 'comfortable',
  animations: true,
  introSplashEnabled: true,
};

const TV_PREFS_KEY = 'claquet:tv-preferences-v1';

export function loadTVPreferences(): TVPreferences {
  if (typeof window === 'undefined') return DEFAULT_TV_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(TV_PREFS_KEY);
    if (!raw) return DEFAULT_TV_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<TVPreferences>;
    return { ...DEFAULT_TV_PREFERENCES, ...parsed };
  } catch {
    return DEFAULT_TV_PREFERENCES;
  }
}

export function saveTVPreferences(prefs: TVPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TV_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

export const TV_STREAMING_SERVICES = [
  {
    catalogId: 'streaming.nfx',
    name: 'Netflix',
    logoUrl: 'https://image.tmdb.org/t/p/w92/pbpMk2JmcoNnQwx5JGpXngfoWtp.jpg',
  },
  {
    catalogId: 'streaming.amp',
    name: 'Prime Video',
    logoUrl: 'https://image.tmdb.org/t/p/w92/pvske1MyAoymrs5bguRfVqYiM9a.jpg',
  },
  {
    catalogId: 'streaming.dnp',
    name: 'Disney+',
    logoUrl: 'https://image.tmdb.org/t/p/w92/97yvRBw1GzX7fXprcF80er19ot.jpg',
  },
  {
    catalogId: 'streaming.hbm',
    name: 'HBO Max',
    logoUrl: 'https://image.tmdb.org/t/p/w92/jbe4gVSfRlbPTdESXhEKpornsfu.jpg',
  },
  {
    catalogId: 'streaming.atp',
    name: 'Apple TV+',
    logoUrl: 'https://image.tmdb.org/t/p/w92/2E03IAZsX4ZaUqM7tXlctEPMGWS.jpg',
  },
  {
    catalogId: 'streaming.pmp',
    name: 'Paramount+',
    logoUrl: 'https://image.tmdb.org/t/p/w92/h5DcR0J2EESLitnhR8xLG1QymTE.jpg',
  },
  {
    catalogId: 'streaming.gop',
    name: 'Globoplay',
    logoUrl: 'https://image.tmdb.org/t/p/w92/7rwgEs15tFwyR9NPQ5vpzxTj19Q.jpg',
  },
  {
    catalogId: 'streaming.cru',
    name: 'Crunchyroll',
    logoUrl: 'https://image.tmdb.org/t/p/w92/fzN5Jok5Ig1eJ7gyNGoMhnLSCfh.jpg',
  },
] as const;

export function tmdbImageUrl(path: string | null | undefined, size = 'w500'): string | null {
  if (!path) return null;
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  return `https://image.tmdb.org/t/p/${size}${path.startsWith('/') ? path : `/${path}`}`;
}

export interface TVUserTitleBadge {
  isWatched?: boolean;
  inWishlist?: boolean;
  liked?: boolean | null;
  rating?: number | null;
  seriesStatus?: 'IN_PROGRESS' | 'COMPLETED' | null;
}

export type TVUserBadgesMap = Record<string, TVUserTitleBadge>;

export function resolveUserBadge(
  map: TVUserBadgesMap | undefined,
  item: { id: number; tmdbId?: number | null; type: 'MOVIE' | 'SERIES' },
): TVUserTitleBadge | undefined {
  if (!map) return undefined;
  const byId = map[String(item.id)];
  if (byId) return byId;
  if (item.tmdbId) {
    return map[`tmdb:${item.type}:${item.tmdbId}`];
  }
  return undefined;
}

export function getUpcomingReleaseYear(item: {
  releaseDate?: string | null;
  releaseYear?: number | null;
}): number | null {
  if (item.releaseDate) {
    const parsed = Date.parse(item.releaseDate);
    if (!Number.isNaN(parsed) && parsed > Date.now()) {
      return new Date(parsed).getUTCFullYear();
    }
    return null;
  }
  if (typeof item.releaseYear === 'number' && item.releaseYear > new Date().getFullYear()) {
    return item.releaseYear;
  }
  return null;
}

export type TVCatalogRailItem = CinestreamCatalogItem & {
  progressSeconds?: number;
  durationSeconds?: number;
  seasonNumber?: number;
  episodeNumber?: number;
  rankNumber?: number;
  inWatchlist?: boolean;
};

export interface TVDiagnosticErrorEntry {
  id: string;
  source: string;
  message: string;
  timestamp: string;
}

const TV_DIAG_ERRORS_KEY = 'claquet:tv-diagnostic-errors:v1';
const MAX_DIAG_ERRORS = 12;
let memoryDiagErrors: TVDiagnosticErrorEntry[] = [];

export function getTVDiagnosticErrors(): TVDiagnosticErrorEntry[] {
  if (typeof window === 'undefined') return memoryDiagErrors;
  try {
    const raw = window.localStorage.getItem(TV_DIAG_ERRORS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as TVDiagnosticErrorEntry[];
      if (Array.isArray(parsed)) {
        memoryDiagErrors = parsed.slice(0, MAX_DIAG_ERRORS);
      }
    }
  } catch {
    // ignore storage errors
  }
  return memoryDiagErrors;
}

export function recordTVDiagnosticError(source: string, message: string): void {
  const entry: TVDiagnosticErrorEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    source: source.trim() || 'player',
    message: message.trim() || 'Erro desconhecido',
    timestamp: new Date().toISOString(),
  };
  const current = getTVDiagnosticErrors();
  const next = [entry, ...current].slice(0, MAX_DIAG_ERRORS);
  memoryDiagErrors = next;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(TV_DIAG_ERRORS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
}

export function formatTVDurationHms(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
