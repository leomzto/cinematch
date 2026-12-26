/**
 * Escala numérica brasileira de classificação indicativa (N7 / S3).
 * 0 = Livre; null (ausente) representa classificação desconhecida ou sem equivalência confiável.
 */
export const BR_AGE_SCALE = [0, 10, 12, 14, 16, 18] as const;

export type BrAgeRating = (typeof BR_AGE_SCALE)[number];

export const BR_AGE_LABELS: Record<BrAgeRating, string> = {
  0: 'Livre',
  10: '10 anos',
  12: '12 anos',
  14: '14 anos',
  16: '16 anos',
  18: '18 anos',
};

export function isValidBrAge(value: number | null | undefined): value is BrAgeRating {
  return value === 0 || value === 10 || value === 12 || value === 14 || value === 16 || value === 18;
}

export function formatBrAgeLabel(age: number | null | undefined): string {
  if (age === null || age === undefined) {
    return 'Classificação desconhecida';
  }
  return isValidBrAge(age) ? BR_AGE_LABELS[age] : `${age} anos`;
}

/**
 * Converte certificações internacionais relevantes para a escala numérica BR (0,10,12,14,16,18).
 * Retorna null quando não há equivalência confiável (N7).
 */
export function normalizeCertificationToBrAge(
  country: string,
  certification: string | null | undefined,
): BrAgeRating | null {
  if (!certification) return null;
  const cc = country.trim().toUpperCase();
  const cert = certification.trim().toUpperCase();
  if (!cert || cert === 'NR' || cert === 'UNRATED' || cert === 'NOT RATED' || cert === 'UNKNOWN') {
    return null;
  }

  if (cc === 'BR') {
    if (cert === 'L' || cert === 'LIVRE' || cert === '0' || cert === 'AL') return 0;
    if (cert === '10') return 10;
    if (cert === '12') return 12;
    if (cert === '14') return 14;
    if (cert === '16') return 16;
    if (cert === '18') return 18;
    return null;
  }

  if (cc === 'US') {
    if (cert === 'G' || cert === 'TV-Y' || cert === 'TV-G') return 0;
    if (cert === 'PG' || cert === 'TV-Y7' || cert === 'TV-Y7-FV' || cert === 'TV-PG') return 10;
    if (cert === 'PG-13' || cert === 'TV-14') return 14;
    if (cert === 'R') return 16;
    if (cert === 'NC-17' || cert === 'TV-MA' || cert === 'X') return 18;
    return null;
  }

  if (cc === 'GB' || cc === 'UK') {
    if (cert === 'U' || cert === 'UC') return 0;
    if (cert === 'PG') return 10;
    if (cert === '12' || cert === '12A') return 12;
    if (cert === '15') return 16;
    if (cert === '18' || cert === 'R18') return 18;
    return null;
  }

  if (cc === 'DE') {
    if (cert === '0') return 0;
    if (cert === '6') return 10;
    if (cert === '12') return 12;
    if (cert === '16') return 16;
    if (cert === '18') return 18;
    return null;
  }

  if (cc === 'CA') {
    if (cert === 'G' || cert === 'C') return 0;
    if (cert === 'PG' || cert === 'C8') return 10;
    if (cert === '14A' || cert === '14+') return 14;
    if (cert === '18A' || cert === '18+' || cert === 'R') return 18;
    return null;
  }

  if (cc === 'AU') {
    if (cert === 'G' || cert === 'C' || cert === 'P') return 0;
    if (cert === 'PG') return 10;
    if (cert === 'M') return 12;
    if (cert === 'MA15+' || cert === 'MA 15+') return 16;
    if (cert === 'R18+' || cert === 'R 18+' || cert === 'X18+') return 18;
    return null;
  }

  if (cc === 'FR') {
    if (cert === 'U' || cert === 'TP') return 0;
    if (cert === '10') return 10;
    if (cert === '12') return 12;
    if (cert === '16') return 16;
    if (cert === '18') return 18;
    return null;
  }

  if (cc === 'ES') {
    if (cert === 'APTA' || cert === 'TP' || cert === 'T') return 0;
    if (cert === '7') return 10;
    if (cert === '12') return 12;
    if (cert === '16') return 16;
    if (cert === '18' || cert === 'X') return 18;
    return null;
  }

  // Fallback genérico somente para números inequívocos da escala comum
  if (cert === 'L' || cert === 'LIVRE') return 0;
  if (cert === '10') return 10;
  if (cert === '12') return 12;
  if (cert === '14') return 14;
  if (cert === '16') return 16;
  if (cert === '18') return 18;

  return null;
}

export const MAX_RATING_BUCKETS = 6;

/**
 * Classifica uma nota na escala 1..6 baldes como positiva (`true` para 4..6)
 * ou negativa (`false` para 1..3).
 */
export function classifyRatingBucket(rating: number): boolean {
  return rating >= 4;
}

/**
 * Regra N2: UserContent.rating tem prioridade; quando nula, utiliza a média das
 * WatchSession avaliadas. Sem nenhuma das duas, retorna null.
 */
export function computeEffectiveRating(
  mainRating: number | null | undefined,
  sessionRatings: Array<number | null | undefined>,
): { effectiveRating: number | null; sessionAverageRating: number | null } {
  const validSessions = sessionRatings.filter(
    (r): r is number =>
      typeof r === 'number' && Number.isFinite(r) && r >= 1 && r <= MAX_RATING_BUCKETS,
  );
  const sessionAverageRating =
    validSessions.length > 0
      ? Number((validSessions.reduce((acc, r) => acc + r, 0) / validSessions.length).toFixed(2))
      : null;

  if (typeof mainRating === 'number' && mainRating >= 1 && mainRating <= MAX_RATING_BUCKETS) {
    return { effectiveRating: mainRating, sessionAverageRating };
  }
  return { effectiveRating: sessionAverageRating, sessionAverageRating };
}

/**
 * Limites iniciais de rate limiting definidos na decisão D5.
 */
export const RATE_LIMIT_POLICIES = {
  default: { ttlMs: 60_000, limit: 120 },
  search: { ttlMs: 60_000, limit: 60 },
  swipe: { ttlMs: 60_000, limit: 120 },
  login: { ttlMs: 15 * 60_000, limit: 10 },
} as const;

export interface ApiErrorResponse {
  statusCode: number;
  error: string;
  message: string | string[];
  path: string;
  timestamp: string;
  requestId?: string;
}

export interface HealthResponse {
  status: 'ok';
  service: 'cinematch-backend';
  env: string;
  timestamp: string;
}

export const APP_VERSION = '1.10.41';

export type RatingProvider =
  | 'imdb'
  | 'tmdb'
  | 'trakt'
  | 'rottentomatoes'
  | 'metacritic'
  | 'letterboxd';

export interface ExternalRatingItem {
  provider: RatingProvider;
  score: number | string;
  normalizedScore10: number;
  votes?: number;
}

export interface AggregatedRatingsResponse {
  imdbId: string;
  mediaType: 'movie' | 'series';
  source: 'mdblist' | 'cinemeta' | 'cache';
  stale?: boolean;
  updatedAt: string;
  ratings: ExternalRatingItem[];
}

export type EpisodeNumberFormat = 'S01 | E1' | 'S01E01' | '1x01';

export function formatRuntimeHoursMinutes(minutes: number | null | undefined): string {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes <= 0) {
    return '';
  }
  const total = Math.round(minutes);
  const hours = Math.floor(total / 60);
  const mins = total % 60;
  if (hours <= 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

export function formatEpisodeCode(
  season: number,
  episode: number,
  format: EpisodeNumberFormat = 'S01 | E1',
): string {
  const s = Math.max(0, Math.floor(season));
  const e = Math.max(0, Math.floor(episode));
  const ss = String(s).padStart(2, '0');
  const ee = String(e).padStart(2, '0');
  if (format === 'S01E01') {
    return `S${ss}E${ee}`;
  }
  if (format === '1x01') {
    return `${s}x${ee}`;
  }
  return `S${ss} | E${e}`;
}

export function localizeProductionStatus(status: string | null | undefined): string {
  switch ((status ?? '').toUpperCase()) {
    case 'RELEASED':
      return 'Lançado';
    case 'ENDED':
      return 'Encerrada';
    case 'RETURNING':
      return 'Em exibição';
    case 'IN_PRODUCTION':
      return 'Em produção';
    case 'POST_PRODUCTION':
      return 'Pós-produção';
    case 'PLANNED':
      return 'Planejado';
    case 'CANCELED':
      return 'Cancelada';
    case 'RUMORED':
      return 'Rumor';
    case 'PILOT':
      return 'Piloto';
    default:
      return 'Desconhecido';
  }
}

export interface UserSocialLinksDto {
  instagram?: string;
  x?: string;
  tiktok?: string;
  letterboxd?: string;
  website?: string;
}

export interface UserProfileDto {
  id: string;
  email: string;
  username: string;
  clerkUserId?: string | null;
  emailVerified?: boolean;
  emailNotificationsEnabled?: boolean;
  displayName: string | null;
  bio?: string | null;
  socialLinks?: UserSocialLinksDto | null;
  isPrivateProfile?: boolean;
  shareActivity?: boolean;
  followersCount?: number;
  followingCount?: number;
  avatarUrl?: string | null;
  coverUrl?: string | null;
  coverPositionX?: number;
  coverPositionY?: number;
  timeZone: string;
  createdAt: string;
}

export interface AuthResponseDto {
  accessToken: string;
  refreshToken: string;
  user: UserProfileDto;
}

export interface ContentCardDto {
  id: number;
  type: 'MOVIE' | 'SERIES';
  tmdbId: number;
  title: string;
  originalTitle: string;
  overview: string | null;
  releaseYear: number | null;
  releaseDate: string | null;
  status: string;
  runtimeMinutes: number | null;
  posterPath: string | null;
  backdropPath: string | null;
  tmdbRating: number | null;
  tmdbVoteCount: number | null;
  imdbRating: number | null;
  effectiveBrAge: number | null;
  genres: Array<{ id: number; name: string }>;
  userState?: {
    isWatched: boolean;
    inWishlist: boolean;
    isFavorite: boolean;
    liked: boolean | null;
    rating: number | null;
    effectiveRating: number | null;
  } | null;
}

/**
 * Neutralizes spreadsheet formula injection (=, +, -, @, TAB, CR, LF, leading spaces before triggers)
 * and quotes RFC-4180 CSV cells.
 */
export function escapeCsvField(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  let str = String(value);
  if (/^(?:[\t\r\n]|[ ]*[=+\-@])/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

const PT_BR_CODE_PATTERN = /^(pt[-_]br|por[-_]br)$/i;
const PT_PT_CODE_PATTERN = /^(pt[-_]pt|por[-_]pt)$/i;
const PT_BR_LABEL_PATTERN = /(portugu[eê]s.*brasil|pt[-_\s]?br|dublado.*br|brasileir)/i;

const ISO_639_2_TO_1: Record<string, string> = {
  por: 'pt',
  eng: 'en',
  spa: 'es',
  fra: 'fr',
  fre: 'fr',
  jpn: 'ja',
  kor: 'ko',
};

/**
 * Normaliza códigos de idioma (ISO-639-1/2 e BCP-47) para comparação consistente
 * entre backend e frontend (ex.: `pt_br`, `por-BR` -> `pt-BR`; `eng` -> `en`).
 * Não promove código genérico `pt` ou `pt-PT` para `pt-BR` sem evidência explícita no rótulo.
 */
export function normalizeStreamingLanguageCode(
  code?: string | null,
  label?: string | null,
): string {
  const rawCode = (code ?? '').trim();
  const rawLabel = (label ?? '').trim();

  if (rawCode) {
    if (PT_BR_CODE_PATTERN.test(rawCode)) {
      return 'pt-BR';
    }
    if (PT_PT_CODE_PATTERN.test(rawCode)) {
      return 'pt-PT';
    }

    const parts = rawCode.split(/[-_]/).filter(Boolean);
    if (parts.length > 0) {
      const baseLower = parts[0].toLowerCase();
      const base = ISO_639_2_TO_1[baseLower] ?? baseLower;
      if (parts.length === 1) {
        if (base === 'pt' && rawLabel && PT_BR_LABEL_PATTERN.test(rawLabel)) {
          return 'pt-BR';
        }
        return base;
      }
      const rest = parts.slice(1).map((segment, index) => {
        if (index === 0 && /^[a-zA-Z]{2}$/.test(segment)) {
          return segment.toUpperCase();
        }
        if (/^[a-zA-Z]{4}$/.test(segment)) {
          return `${segment[0].toUpperCase()}${segment.slice(1).toLowerCase()}`;
        }
        return segment;
      });
      const joined = `${base}-${rest.join('-')}`;
      if (PT_BR_CODE_PATTERN.test(joined)) {
        return 'pt-BR';
      }
      if (PT_PT_CODE_PATTERN.test(joined)) {
        return 'pt-PT';
      }
      return joined;
    }
  }

  if (rawLabel && PT_BR_LABEL_PATTERN.test(rawLabel)) {
    return 'pt-BR';
  }
  return '';
}

/**
 * Confirma rigorosamente se a faixa pertence ao Português Brasileiro (`pt-BR`).
 * Não assume que código genérico `pt` ou `pt-PT` seja `pt-BR`.
 */
export function isPtBrLanguage(code?: string | null, label?: string | null): boolean {
  const normalizedCode = normalizeStreamingLanguageCode(code, label);
  if (normalizedCode === 'pt-BR') {
    return true;
  }
  if (normalizedCode === 'pt-PT') {
    return false;
  }
  const normalizedLabel = (label ?? '').trim();
  return Boolean(normalizedLabel && PT_BR_LABEL_PATTERN.test(normalizedLabel));
}
