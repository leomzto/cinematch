import type {
  AggregatedRatingsResponse,
  ApiErrorResponse,
  BlockTarget,
  CalendarPeriod,
  CalendarResponseDto,
  CollectionCoverMode,
  CollectionDetailDto,
  CollectionKind,
  CollectionSummaryDto,
  ContentCardDto,
  ContentDetailDto,
  ContentType,
  CoopChoiceMethod,
  CoopRoomDetailDto,
  CoopRoomSummaryDto,
  CoopRoundFiltersDto,
  CoopVoteResponseDto,
  DiaryEntryDto,
  DiaryQueryParams,
  DiaryResponseDto,
  DiscoveryQueryParams,
  DiscoveryResponseDto,
  FavoriteCoverOptionDto,
  FranchiseDetailDto,
  GenreDto,
  GenrePreferenceMode,
  LibraryImportRequest,
  LibraryImportResponse,
  LibraryItemDto,
  LibraryResponseDto,
  LibrarySortBy,
  LibrarySummaryDto,
  LibraryTab,
  NotificationCategory,
  NotificationFrequency,
  NotificationsListResponseDto,
  PersonDetailDto,
  PublicSeriesSeasonsDto,
  RecommendationFeedbackValue,
  RecommendationHistoryItemDto,
  RecommendationsResponseDto,
  ReleaseAlertItemDto,
  ResetUserDataScope,
  SavedSearchDto,
  SearchHistoryItemDto,
  SearchQueryParams,
  SearchResponseDto,
  SearchSuggestionsDto,
  SeriesListResponseDto,
  SeriesProgressDto,
  SeriesStatus,
  SeriesStatusFilter,
  SessionStatus,
  SharedCollectionDto,
  SmartCollectionCriteria,
  SmartCollectionSuggestionDto,
  SortOrder,
  StatsOverviewDto,
  StreamingProviderDto,
  SwipeRequestDto,
  SwipeResponseDto,
  TasteProfileDetailDto,
  TasteProfileKind,
  TasteProfilesResponseDto,
  TimelineQueryParams,
  TimelineResponseDto,
  TraktConnectionStatusDto,
  TrendsCategory,
  TrendsResponseDto,
  UndoSwipeResponseDto,
  UpcomingEpisodeDto,
  UserExportItemDto,
  UserProfileDto,
  UserSocialLinksDto,
  UserSettingsDto,
  WatchSessionDto,
  WishlistDrawQueryParams,
  WishlistDrawResponseDto,
} from './types';

const DEFAULT_API_BASE_URL = 'http://localhost:3001/api/v1';
const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p';

export const POSTER_PLACEHOLDER_SVG = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 480" fill="none">
    <rect width="320" height="480" rx="16" fill="#141821"/>
    <rect x="20" y="20" width="280" height="440" rx="12" stroke="#2a3244" stroke-width="2" stroke-dasharray="6 6"/>
    <circle cx="160" cy="205" r="36" fill="#1c2230" stroke="#687bff" stroke-opacity="0.55" stroke-width="2"/>
    <path d="M148 190L178 205L148 220V190Z" fill="#687bff"/>
    <text x="160" y="275" text-anchor="middle" fill="#9aa6bd" font-family="system-ui, sans-serif" font-size="14" font-weight="600">Claquet</text>
    <text x="160" y="298" text-anchor="middle" fill="#64748b" font-family="system-ui, sans-serif" font-size="12">Sem pôster disponível</text>
  </svg>`,
)}`;

function getConfiguredApiBaseUrl(): string {
  const configured =
    process.env.NEXT_PUBLIC_API_BASE_URL?.trim() || process.env.NEXT_PUBLIC_API_URL?.trim();
  return (configured && configured.length > 0 ? configured : DEFAULT_API_BASE_URL).replace(/\/+$/, '');
}

function isLocalHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return (
    normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '[::1]'
  );
}

export function getApiBaseUrl(): string {
  if (typeof window !== 'undefined') {
    const proto = window.location.protocol;
    if (process.env.NEXT_PUBLIC_TV_PACKAGED === '1' || proto === 'file:' || proto === 'capacitor:') {
      return 'https://cinematch-azure.vercel.app/api/v1';
    }
  }
  const configured = getConfiguredApiBaseUrl();
  if (typeof window !== 'undefined') {
    const browserHost = window.location.hostname;
    if (browserHost && !isLocalHostname(browserHost)) {
      try {
        const parsed = new URL(configured);
        if (isLocalHostname(parsed.hostname)) {
          return '/api/v1';
        }
      } catch {
        // Keep relative configured path as-is
      }
    }
  }
  return configured;
}

export function getApiOrigin(): string {
  const configured = getConfiguredApiBaseUrl();
  if (configured.startsWith('/')) {
    return typeof window !== 'undefined' ? window.location.origin : '';
  }
  try {
    const parsed = new URL(configured);
    if (typeof window !== 'undefined') {
      const browserHost = window.location.hostname;
      if (browserHost && !isLocalHostname(browserHost) && isLocalHostname(parsed.hostname)) {
        // Quando acessado via tunel HTTPS (ex.: ngrok), reutiliza o proxy da mesma origem
        if (window.location.protocol === 'https:') {
          return window.location.origin;
        }
        const portPart = parsed.port ? `:${parsed.port}` : '';
        return `${parsed.protocol}//${browserHost}${portPart}`;
      }
    }
    return parsed.origin;
  } catch {
    if (typeof window !== 'undefined' && window.location.hostname) {
      return window.location.origin;
    }
    return '';
  }
}

export function getApiAssetUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (
    path.startsWith('http://') ||
    path.startsWith('https://') ||
    path.startsWith('data:') ||
    path.startsWith('blob:')
  ) {
    return path;
  }
  const normalized = path.startsWith('/') ? path : `/${path}`;
  if (normalized.startsWith('/api/')) {
    const origin = getApiOrigin();
    return origin ? `${origin}${normalized}` : normalized;
  }
  return `${getApiBaseUrl()}${normalized}`;
}

export function resolveCollectionCoverUrl(
  coverUrl: string | null | undefined,
  fallbackPosterPath?: string | null,
): string | null {
  if (!coverUrl) {
    return fallbackPosterPath ? getTmdbPosterUrl(fallbackPosterPath) : null;
  }
  if (
    coverUrl.startsWith('http://') ||
    coverUrl.startsWith('https://') ||
    coverUrl.startsWith('data:') ||
    coverUrl.startsWith('blob:')
  ) {
    return coverUrl;
  }
  if (
    coverUrl.startsWith('/api/') ||
    coverUrl.startsWith('/collections/') ||
    coverUrl.startsWith('/uploads/')
  ) {
    return getApiAssetUrl(coverUrl);
  }
  return getTmdbPosterUrl(coverUrl);
}

function normalizeTmdbPath(path: string): string {
  return path.startsWith('/') ? path : `/${path}`;
}

export function getTmdbPosterUrl(path: string | null | undefined, size: 'w342' | 'w500' | 'w780' = 'w500'): string {
  if (!path) return POSTER_PLACEHOLDER_SVG;
  if (path.startsWith('http://') || path.startsWith('https://') || path.startsWith('data:')) {
    return path;
  }
  return `${TMDB_IMAGE_BASE}/${size}${normalizeTmdbPath(path)}`;
}

export function getTmdbBackdropUrl(
  path: string | null | undefined,
  size: 'w780' | 'w1280' | 'original' = 'w1280',
): string | null {
  if (!path) return null;
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  return `${TMDB_IMAGE_BASE}/${size}${normalizeTmdbPath(path)}`;
}

export function getTmdbProfileUrl(path: string | null | undefined, size: 'w185' | 'h632' = 'w185'): string | null {
  if (!path) return null;
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  return `${TMDB_IMAGE_BASE}/${size}${normalizeTmdbPath(path)}`;
}

export function getTmdbLogoUrl(path: string | null | undefined, size: 'w92' | 'w154' = 'w92'): string | null {
  if (!path) return null;
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  return `${TMDB_IMAGE_BASE}/${size}${normalizeTmdbPath(path)}`;
}

export function getProviderLogoUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  const trimmed = path.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed;
  }
  return getTmdbLogoUrl(trimmed, 'w92');
}

export function getTmdbStillUrl(path: string | null | undefined, size: 'w300' | 'w780' = 'w300'): string | null {
  if (!path) return null;
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  return `${TMDB_IMAGE_BASE}/${size}${normalizeTmdbPath(path)}`;
}

export class ApiError extends Error {
  readonly statusCode: number;
  readonly error: string;
  readonly messages: string[];
  readonly path?: string;
  readonly requestId?: string;

  constructor(params: {
    statusCode: number;
    error: string;
    message: string | string[];
    path?: string;
    requestId?: string;
  }) {
    const messages = Array.isArray(params.message) ? params.message : [params.message];
    super(messages.join(' '));
    this.name = 'ApiError';
    this.statusCode = params.statusCode;
    this.error = params.error;
    this.messages = messages;
    this.path = params.path;
    this.requestId = params.requestId;
  }
}

export { ApiError as ApiRequestError };

const TOKEN_EXPIRY_SKEW_MS = 30_000;
const FALLBACK_TOKEN_CACHE_TTL_MS = 55_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;

export type AccessTokenProvider = (forceRefresh?: boolean) => Promise<string | null>;

let cachedAccessToken: string | null = null;
let cachedAccessTokenExpiresAtMs = 0;
let inFlightTokenPromise: Promise<string | null> | null = null;
let registeredTokenProvider: AccessTokenProvider | null = null;

async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
): Promise<Response> {
  if (init.signal || typeof AbortController === 'undefined') {
    return fetch(input, init);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function withTokenTimeout<T>(promise: Promise<T>, timeoutMs = 20_000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Tempo limite ao obter token de sessão.')), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function decodeJwtExpMs(token: string): number | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const json =
      typeof atob === 'function'
        ? atob(padded)
        : Buffer.from(padded, 'base64').toString('utf-8');
    const payload = JSON.parse(json) as { exp?: unknown };
    return typeof payload.exp === 'number' && Number.isFinite(payload.exp)
      ? payload.exp * 1000
      : null;
  } catch {
    return null;
  }
}

export function setAccessTokenProvider(provider: AccessTokenProvider | null): void {
  registeredTokenProvider = provider;
  if (!provider) {
    clearAccessTokenCache();
  }
}

export function clearAccessTokenCache(): void {
  cachedAccessToken = null;
  cachedAccessTokenExpiresAtMs = 0;
  inFlightTokenPromise = null;
  inFlightGetRequests.clear();
  clearApiResponseCache();
}

const TV_SESSION_TOKEN_KEY = 'claquet_tv_token';
let inMemoryTvToken: string | null = null;

export function getTvSessionToken(): string | null {
  if (inMemoryTvToken) {
    return inMemoryTvToken;
  }
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const fromLocal = window.localStorage.getItem(TV_SESSION_TOKEN_KEY);
    if (fromLocal && fromLocal.trim()) {
      inMemoryTvToken = fromLocal.trim();
      return inMemoryTvToken;
    }
  } catch {
    // ignore localStorage errors (e.g. file:// on webOS)
  }
  try {
    const fromSession = window.sessionStorage.getItem(TV_SESSION_TOKEN_KEY);
    if (fromSession && fromSession.trim()) {
      inMemoryTvToken = fromSession.trim();
      return inMemoryTvToken;
    }
  } catch {
    // ignore sessionStorage errors
  }
  try {
    const match = document.cookie.match(/(?:^|;\s*)claquet_tv_token=([^;]+)/);
    if (match?.[1]) {
      const decoded = decodeURIComponent(match[1]).trim();
      if (decoded) {
        inMemoryTvToken = decoded;
        return inMemoryTvToken;
      }
    }
  } catch {
    // ignore cookie errors
  }
  return null;
}

export function setTvSessionToken(token: string | null): void {
  const normalized = token && token.trim() ? token.trim() : null;
  if (inMemoryTvToken !== normalized) {
    getResponseCache.clear();
    inFlightGetRequests.clear();
  }
  inMemoryTvToken = normalized;
  if (typeof window === 'undefined') {
    return;
  }
  try {
    if (normalized) {
      window.localStorage.setItem(TV_SESSION_TOKEN_KEY, normalized);
    } else {
      window.localStorage.removeItem(TV_SESSION_TOKEN_KEY);
    }
  } catch {
    // ignore localStorage errors
  }
  try {
    if (normalized) {
      window.sessionStorage.setItem(TV_SESSION_TOKEN_KEY, normalized);
    } else {
      window.sessionStorage.removeItem(TV_SESSION_TOKEN_KEY);
    }
  } catch {
    // ignore sessionStorage errors
  }
  try {
    if (normalized) {
      document.cookie = `${TV_SESSION_TOKEN_KEY}=${encodeURIComponent(normalized)}; path=/; max-age=2592000; SameSite=Lax`;
    } else {
      document.cookie = `${TV_SESSION_TOKEN_KEY}=; path=/; max-age=0; SameSite=Lax`;
    }
  } catch {
    // ignore cookie errors
  }
}

export async function getClientAccessToken(forceRefresh = false): Promise<string | null> {
  if (typeof window === 'undefined' || !registeredTokenProvider) {
    return null;
  }

  const now = Date.now();
  if (
    !forceRefresh &&
    cachedAccessToken &&
    now < cachedAccessTokenExpiresAtMs - TOKEN_EXPIRY_SKEW_MS
  ) {
    return cachedAccessToken;
  }

  if (inFlightTokenPromise) {
    return inFlightTokenPromise;
  }

  if (forceRefresh) {
    cachedAccessToken = null;
    cachedAccessTokenExpiresAtMs = 0;
  }

  const provider = registeredTokenProvider;
  inFlightTokenPromise = (async () => {
    try {
      const token = await withTokenTimeout(provider(forceRefresh));
      if (!token) {
        cachedAccessToken = null;
        cachedAccessTokenExpiresAtMs = 0;
        return null;
      }

      const expFromJwt = decodeJwtExpMs(token);
      cachedAccessToken = token;
      cachedAccessTokenExpiresAtMs = expFromJwt ?? Date.now() + FALLBACK_TOKEN_CACHE_TTL_MS;
      return token;
    } catch {
      cachedAccessToken = null;
      cachedAccessTokenExpiresAtMs = 0;
      return null;
    } finally {
      inFlightTokenPromise = null;
    }
  })();

  return inFlightTokenPromise;
}

export async function getSocketAccessToken(): Promise<string | null> {
  return getClientAccessToken(false);
}

async function parseErrorResponse(response: Response): Promise<ApiError> {
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    try {
      const payload = (await response.json()) as Partial<ApiErrorResponse>;
      return new ApiError({
        statusCode: payload.statusCode ?? response.status,
        error: payload.error ?? response.statusText ?? 'Erro na requisição',
        message: payload.message ?? 'Não foi possível concluir a operação.',
        path: payload.path,
        requestId: payload.requestId,
      });
    } catch {
      // Fallback below when JSON is malformed
    }
  }
  const text = await response.text().catch(() => '');
  const looksLikeHtml =
    contentType.includes('text/html') || /^\s*(?:<!doctype|<html)\b/i.test(text);
  const safeMessage = looksLikeHtml
    ? `Erro interno do servidor (HTTP ${response.status}). Tente novamente em instantes.`
    : text || `Falha na requisição (HTTP ${response.status}).`;
  return new ApiError({
    statusCode: response.status,
    error: response.statusText || 'Erro HTTP',
    message: safeMessage,
  });
}

export interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  skipAuth?: boolean;
  skipRefresh?: boolean;
  responseType?: 'json' | 'text' | 'void';
}

const inFlightGetRequests = new Map<string, Promise<unknown>>();
const GET_CACHE_TTL_MS = 15_000;
const MAX_GET_CACHE_ENTRIES = 80;
const NON_CACHEABLE_GET_PREFIXES = [
  '/coop',
  '/discovery',
  '/auth',
  '/health',
  '/notifications',
  '/cinestream/progress',
  '/timeline',
  '/library/draw',
  '/integrations/trakt/connect',
  '/exports',
];
const getResponseCache = new Map<string, { value: unknown; expiresAt: number }>();

let visibilityListenerRegistered = false;
if (typeof document !== 'undefined' && !visibilityListenerRegistered) {
  visibilityListenerRegistered = true;
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      getResponseCache.clear();
    }
  });
}

export function clearApiResponseCache(): void {
  getResponseCache.clear();
}

function isCacheableGetRequest(
  path: string,
  options: RequestOptions,
): boolean {
  if (typeof window === 'undefined' || process.env.NODE_ENV === 'test') {
    return false;
  }
  if (options.cache === 'no-store') {
    return false;
  }
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return !NON_CACHEABLE_GET_PREFIXES.some((prefix) => normalizedPath.startsWith(prefix));
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = (options.method ?? 'GET').toUpperCase();
  if (method !== 'GET') {
    getResponseCache.clear();
  }

  const dedupeKey =
    method === 'GET' && options.body === undefined
      ? `${options.skipAuth ? 'pub' : 'auth'}:${path}:${options.responseType ?? 'json'}`
      : null;

  const canCache = Boolean(dedupeKey && isCacheableGetRequest(path, options));
  if (canCache && dedupeKey) {
    const cached = getResponseCache.get(dedupeKey);
    if (cached) {
      if (cached.expiresAt > Date.now()) {
        return cached.value as T;
      }
      getResponseCache.delete(dedupeKey);
    }
  }

  if (dedupeKey && !options.signal) {
    const existing = inFlightGetRequests.get(dedupeKey);
    if (existing) {
      return existing as Promise<T>;
    }
  }

  const run = async (): Promise<T> => {
    const { body, skipAuth = false, skipRefresh = false, responseType = 'json', headers, ...rest } = options;
    const normalizedPath = path.startsWith('/') ? path : `/${path}`;
    const url = `${getApiBaseUrl()}${normalizedPath}`;
    const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
    const serializedBody: BodyInit | undefined =
      body === undefined ? undefined : isFormData ? (body as FormData) : JSON.stringify(body);

    const makeHeaders = (token: string | null): Record<string, string> => {
      const h: Record<string, string> = {};
      if (headers) {
        if (typeof Headers !== 'undefined' && headers instanceof Headers) {
          headers.forEach((value, key) => {
            h[key] = value;
          });
        } else if (Array.isArray(headers)) {
          for (const [key, value] of headers) {
            h[key] = value;
          }
        } else {
          for (const [key, value] of Object.entries(headers as Record<string, string>)) {
            if (value !== undefined) {
              h[key] = String(value);
            }
          }
        }
      }
      const hasContentType = Object.keys(h).some((k) => k.toLowerCase() === 'content-type');
      if (body !== undefined && !isFormData && !hasContentType) {
        h['Content-Type'] = 'application/json';
      }
      if (!skipAuth && token) {
        h['Authorization'] = `Bearer ${token}`;
      }
      if (!skipAuth && typeof window !== 'undefined') {
        const tvToken = getTvSessionToken();
        if (tvToken) {
          h['X-Claquet-Tv-Token'] = tvToken;
        }
        try {
          const activeProfileId = window.localStorage.getItem('claquet:active-profile-id');
          if (activeProfileId) {
            h['X-Claquet-Profile-Id'] = activeProfileId;
          }
        } catch {
          // ignore storage access errors
        }
      }
      return h;
    };

    const initialToken = skipAuth ? null : await getClientAccessToken(false);

    let response: Response;
    try {
      response = await fetchWithTimeout(url, {
        ...rest,
        headers: makeHeaders(initialToken),
        body: serializedBody,
      });
    } catch (err) {
      if (rest.signal?.aborted) {
        throw err;
      }
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      throw new ApiError({
        statusCode: 0,
        error: isTimeout ? 'TimeoutError' : 'NetworkError',
        message: isTimeout
          ? 'A conexão com o servidor do Claquet excedeu o tempo limite. Tente novamente.'
          : 'Não foi possível conectar ao servidor do Claquet. Verifique se a API está ativa.',
      });
    }

    const canAttemptRefresh =
      response.status === 401 &&
      !skipAuth &&
      !skipRefresh &&
      Boolean(initialToken);

    if (canAttemptRefresh && initialToken) {
      const hasNewerCachedToken =
        Boolean(cachedAccessToken) &&
        cachedAccessToken !== initialToken &&
        Date.now() < cachedAccessTokenExpiresAtMs - TOKEN_EXPIRY_SKEW_MS;

      const refreshedToken = hasNewerCachedToken
        ? cachedAccessToken
        : await getClientAccessToken(true);

      if (refreshedToken) {
        response = await fetchWithTimeout(url, {
          ...rest,
          headers: makeHeaders(refreshedToken),
          body: serializedBody,
        });
      }

      if (response.status === 401) {
        clearAccessTokenCache();
      }
    }

    if (!response.ok) {
      throw await parseErrorResponse(response);
    }

    if (responseType === 'void' || response.status === 204) {
      return undefined as T;
    }
    if (responseType === 'text') {
      return (await response.text()) as T;
    }

    const text = await response.text();
    if (!text) {
      return undefined as T;
    }
    return JSON.parse(text) as T;
  };

  if (!dedupeKey || options.signal) {
    return run();
  }

  const promise = run()
    .then((result) => {
      if (canCache && result !== undefined) {
        if (getResponseCache.size >= MAX_GET_CACHE_ENTRIES) {
          const oldestKey = getResponseCache.keys().next().value;
          if (oldestKey !== undefined) {
            getResponseCache.delete(oldestKey);
          }
        }
        getResponseCache.set(dedupeKey, {
          value: result,
          expiresAt: Date.now() + GET_CACHE_TTL_MS,
        });
      }
      return result;
    })
    .finally(() => {
      inFlightGetRequests.delete(dedupeKey);
    });
  inFlightGetRequests.set(dedupeKey, promise);
  return promise;
}

// =====================================================================
// Auth & Profile
// =====================================================================

export async function checkUsernameAvailability(username: string): Promise<{
  username: string;
  available: boolean;
  own: boolean;
}> {
  const clean = username.replace(/^@+/, '').trim().toLowerCase();
  return apiRequest<{ username: string; available: boolean; own: boolean }>(
    `/auth/username-availability?username=${encodeURIComponent(clean)}`,
  );
}

export async function getFavoriteCovers(): Promise<FavoriteCoverOptionDto[]> {
  const res = await apiRequest<{ items?: FavoriteCoverOptionDto[] }>('/auth/me/favorite-covers');
  return res?.items ?? [];
}

export async function getMe(): Promise<UserProfileDto> {
  return apiRequest<UserProfileDto>('/auth/me');
}

export async function updateMe(payload: {
  username?: string;
  displayName?: string | null;
  bio?: string | null;
  socialLinks?: UserSocialLinksDto | null;
  isPrivateProfile?: boolean;
  shareActivity?: boolean;
  timeZone?: string;
  avatarUrl?: string | null;
  coverUrl?: string | null;
  coverPositionX?: number;
  coverPositionY?: number;
  emailNotificationsEnabled?: boolean;
}): Promise<UserProfileDto> {
  return apiRequest<UserProfileDto>('/auth/me', {
    method: 'PATCH',
    body: payload,
  });
}

export async function deleteMe(): Promise<void> {
  await apiRequest<void>('/auth/me', {
    method: 'DELETE',
    responseType: 'void',
  });
  clearAccessTokenCache();
}

// =====================================================================
// Settings
// =====================================================================

interface SettingsEnvelopeDto {
  settings: UserSettingsDto;
  genrePreferences?: UserSettingsDto['genrePreferences'];
  streamingProviders?: UserSettingsDto['streamingProviders'];
  notificationPreferences?: UserSettingsDto['notificationPreferences'];
  blockedEntities?: UserSettingsDto['blockedEntities'];
}

function normalizeSettingsResponse(
  raw: UserSettingsDto | SettingsEnvelopeDto,
): UserSettingsDto {
  if (raw && typeof raw === 'object' && 'settings' in raw && raw.settings && typeof raw.settings === 'object') {
    return {
      ...raw.settings,
      onboardingStatus: raw.settings.onboardingStatus ?? 'PENDING',
      onboardingCompletedAt: raw.settings.onboardingCompletedAt ?? null,
      genrePreferences: raw.genrePreferences ?? raw.settings.genrePreferences ?? [],
      streamingProviders: raw.streamingProviders ?? raw.settings.streamingProviders ?? [],
      notificationPreferences:
        raw.notificationPreferences ?? raw.settings.notificationPreferences ?? [],
      blockedEntities: raw.blockedEntities ?? raw.settings.blockedEntities ?? [],
    };
  }
  const flat = raw as UserSettingsDto;
  return {
    ...flat,
    onboardingStatus: flat.onboardingStatus ?? 'PENDING',
    onboardingCompletedAt: flat.onboardingCompletedAt ?? null,
  };
}

export async function getSettings(): Promise<UserSettingsDto> {
  const raw = await apiRequest<UserSettingsDto | SettingsEnvelopeDto>('/settings');
  return normalizeSettingsResponse(raw);
}

export async function updateSettings(payload: Partial<UserSettingsDto>): Promise<UserSettingsDto> {
  const raw = await apiRequest<UserSettingsDto | SettingsEnvelopeDto>('/settings', {
    method: 'PATCH',
    body: payload,
  });
  return normalizeSettingsResponse(raw);
}

export async function updateGenrePreferences(
  preferences: Array<{ genreId: number; mode: GenrePreferenceMode }>,
): Promise<unknown> {
  return apiRequest('/settings/genres', {
    method: 'PUT',
    body: { items: preferences },
  });
}

export async function updateStreamingProviders(providerIds: number[]): Promise<unknown> {
  return apiRequest('/settings/providers', {
    method: 'PUT',
    body: { providerIds },
  });
}

export async function updateNotificationPreferences(
  preferences: Array<{
    category: NotificationCategory;
    enabled: boolean;
    frequency: NotificationFrequency;
  }>,
): Promise<unknown> {
  return apiRequest('/settings/notifications', {
    method: 'PUT',
    body: { preferences },
  });
}

export async function createBlock(payload: {
  target: BlockTarget;
  contentId?: number;
  personId?: number;
  franchiseId?: number;
}): Promise<unknown> {
  return apiRequest('/settings/blocks', {
    method: 'POST',
    body: payload,
  });
}

export async function deleteBlock(blockId: string): Promise<void> {
  await apiRequest<void>(`/settings/blocks/${encodeURIComponent(blockId)}`, {
    method: 'DELETE',
    responseType: 'void',
  });
}

// =====================================================================
// Contents
// =====================================================================

let genresMemoryCache: { expiresAt: number; data: GenreDto[] } | null = null;
let providersMemoryCache: { expiresAt: number; data: StreamingProviderDto[] } | null = null;
const STATIC_CATALOG_CACHE_TTL_MS = 5 * 60 * 1000;

export async function getGenres(): Promise<GenreDto[]> {
  if (genresMemoryCache && genresMemoryCache.expiresAt > Date.now()) {
    return genresMemoryCache.data;
  }
  const data = await apiRequest<GenreDto[] | { items: GenreDto[] }>('/contents/genres', {
    skipAuth: true,
    skipRefresh: true,
  });
  const list = Array.isArray(data) ? data : (data?.items ?? []);
  if (list.length > 0) {
    genresMemoryCache = { expiresAt: Date.now() + STATIC_CATALOG_CACHE_TTL_MS, data: list };
  }
  return list;
}

export async function getProviders(): Promise<StreamingProviderDto[]> {
  if (providersMemoryCache && providersMemoryCache.expiresAt > Date.now()) {
    return providersMemoryCache.data;
  }
  const data = await apiRequest<StreamingProviderDto[] | { items: StreamingProviderDto[] }>(
    '/contents/providers',
    { skipAuth: true, skipRefresh: true },
  );
  const list = Array.isArray(data) ? data : (data?.items ?? []);
  if (list.length > 0) {
    providersMemoryCache = { expiresAt: Date.now() + STATIC_CATALOG_CACHE_TTL_MS, data: list };
  }
  return list;
}

export async function getAggregatedRatings(
  mediaType: 'movie' | 'series',
  id: string | number,
): Promise<AggregatedRatingsResponse> {
  return apiRequest<AggregatedRatingsResponse>(
    `/ratings/${mediaType}/${encodeURIComponent(String(id))}`,
    { skipAuth: true, skipRefresh: true },
  );
}

export async function getContentDetail(id: number | string): Promise<ContentDetailDto> {
  return apiRequest<ContentDetailDto>(`/contents/${id}`);
}

export async function getRelatedContents(id: number | string): Promise<ContentCardDto[]> {
  const data = await apiRequest<ContentCardDto[] | { items: ContentCardDto[] }>(`/contents/${id}/related`);
  return Array.isArray(data) ? data : (data?.items ?? []);
}

export interface PopularContentsQueryParams {
  type?: 'ALL' | ContentType;
  limit?: number;
  excludeInteracted?: boolean;
}

export async function getPopularContents(
  params: PopularContentsQueryParams = {},
): Promise<{ items: ContentCardDto[]; total: number }> {
  const query = new URLSearchParams();
  if (params.type) query.set('type', params.type);
  if (params.limit !== undefined) query.set('limit', String(params.limit));
  if (params.excludeInteracted !== undefined) {
    query.set('excludeInteracted', String(params.excludeInteracted));
  }
  const qs = query.toString();
  const data = await apiRequest<ContentCardDto[] | { items?: ContentCardDto[]; total?: number }>(
    `/contents/popular${qs ? `?${qs}` : ''}`,
  );
  if (Array.isArray(data)) {
    return { items: data, total: data.length };
  }
  const items = data?.items ?? [];
  return { items, total: data?.total ?? items.length };
}

export async function syncTmdbContent(type: ContentType, tmdbId: number): Promise<ContentDetailDto> {
  return apiRequest<ContentDetailDto>(`/contents/sync/tmdb/${type}/${tmdbId}`, {
    method: 'POST',
  });
}

// =====================================================================
// Discovery
// =====================================================================

export async function getDiscovery(
  params: DiscoveryQueryParams & { maxRuntime?: number } = {},
): Promise<DiscoveryResponseDto> {
  const query = new URLSearchParams();
  if (params.type) query.set('type', params.type);
  if (params.genreIds && params.genreIds.length > 0) {
    query.set('genreIds', params.genreIds.join(','));
  }
  if (params.providerIds && params.providerIds.length > 0) {
    query.set('providerIds', params.providerIds.join(','));
  }
  if (params.yearFrom !== undefined) query.set('yearFrom', String(params.yearFrom));
  if (params.yearTo !== undefined) query.set('yearTo', String(params.yearTo));
  if (params.minRating !== undefined && params.minRating > 0) {
    query.set('minTmdbRating', String(params.minRating));
  }
  if (typeof params.maxAge === 'number') {
    query.set('maxBrAge', String(params.maxAge));
  }
  if (params.maxRuntime !== undefined) query.set('maxRuntime', String(params.maxRuntime));
  if (params.smart !== undefined) query.set('smart', String(params.smart));
  if (params.limit !== undefined) query.set('limit', String(params.limit));

  const qs = query.toString();
  const data = await apiRequest<
    | (DiscoveryResponseDto & { totalAvailable?: number })
    | DiscoveryResponseDto['items']
  >(`/discovery${qs ? `?${qs}` : ''}`, { cache: 'no-store' });
  if (Array.isArray(data)) {
    return { items: data };
  }
  return {
    items: data?.items ?? [],
    total: data?.total ?? data?.totalAvailable,
    canUndo: data?.canUndo,
    isPublicPreview: data?.isPublicPreview,
    suggestions: data?.suggestions,
  };
}

export async function swipeDiscovery(payload: SwipeRequestDto): Promise<SwipeResponseDto> {
  return apiRequest<SwipeResponseDto>('/discovery/swipe', {
    method: 'POST',
    body: payload,
  });
}

export async function undoDiscovery(): Promise<UndoSwipeResponseDto> {
  return apiRequest<UndoSwipeResponseDto>('/discovery/undo', {
    method: 'POST',
  });
}

// =====================================================================
// Library & Watch Sessions
// =====================================================================

type FlatBackendLibraryItem = ContentCardDto & {
  libraryState: {
    isWatched: boolean;
    watchedAddedAt: string | null;
    inWishlist: boolean;
    wishlistAddedAt: string | null;
    isFavorite: boolean;
    favoriteAddedAt: string | null;
    liked: boolean | null;
    rating: number | null;
    ratedAt: string | null;
    note: string | null;
    effectiveRating: number | null;
    sessionAverageRating: number | null;
    sessionCount?: number;
  };
};

function normalizeLibraryItem(
  raw: LibraryItemDto | FlatBackendLibraryItem,
): LibraryItemDto {
  if ('content' in raw && raw.content) {
    return raw;
  }
  const { libraryState, ...card } = raw as FlatBackendLibraryItem;
  return {
    content: card,
    isWatched: libraryState?.isWatched ?? false,
    watchedAddedAt: libraryState?.watchedAddedAt ?? null,
    inWishlist: libraryState?.inWishlist ?? false,
    wishlistAddedAt: libraryState?.wishlistAddedAt ?? null,
    isFavorite: libraryState?.isFavorite ?? false,
    favoriteAddedAt: libraryState?.favoriteAddedAt ?? null,
    liked: libraryState?.liked ?? null,
    rating: libraryState?.rating ?? null,
    effectiveRating: libraryState?.effectiveRating ?? null,
    sessionAverageRating: libraryState?.sessionAverageRating ?? null,
    note: libraryState?.note ?? null,
  };
}

export type LibraryCountsDto = {
  all: number;
  movie: number;
  series: number;
};

export async function getLibrary(params: {
  tab?: LibraryTab;
  type?: ContentType;
  sortBy?: LibrarySortBy;
  order?: SortOrder;
  page?: number;
  limit?: number;
  providerIds?: number[];
  q?: string;
  liked?: boolean;
  minRating?: number;
  signal?: AbortSignal;
} = {}): Promise<LibraryResponseDto & { counts?: LibraryCountsDto }> {
  const query = new URLSearchParams();
  if (params.tab) query.set('tab', params.tab);
  if (params.type) query.set('type', params.type);
  if (params.sortBy) query.set('sort', params.sortBy);
  if (params.order) query.set('order', params.order);
  if (params.page !== undefined) query.set('page', String(params.page));
  if (params.limit !== undefined) query.set('limit', String(params.limit));
  if (params.providerIds && params.providerIds.length > 0) {
    query.set('providerIds', params.providerIds.join(','));
  }
  if (params.q && params.q.trim()) query.set('q', params.q.trim());
  if (params.liked !== undefined) query.set('liked', String(params.liked));
  if (params.minRating !== undefined) query.set('minRating', String(params.minRating));

  const qs = query.toString();
  const data = await apiRequest<
    | {
        items: Array<LibraryItemDto | FlatBackendLibraryItem>;
        total?: number;
        counts?: LibraryCountsDto;
      }
    | Array<LibraryItemDto | FlatBackendLibraryItem>
  >(`/library${qs ? `?${qs}` : ''}`, params.signal ? { signal: params.signal } : undefined);
  if (Array.isArray(data)) {
    const items = data.map(normalizeLibraryItem);
    return { items, total: items.length };
  }
  const items = (data?.items ?? []).map(normalizeLibraryItem);
  return {
    items,
    total: data?.total ?? items.length,
    counts: data?.counts,
  };
}

export async function updateLibraryItem(
  contentId: number,
  payload: {
    isWatched?: boolean;
    inWishlist?: boolean;
    isFavorite?: boolean;
    liked?: boolean | null;
    rating?: number | null;
    note?: string | null;
  },
): Promise<unknown> {
  return apiRequest(`/library/${contentId}`, {
    method: 'PUT',
    body: payload,
  });
}

export async function removeWatchedFromLibrary(
  contentId: number,
  options?: { removeFromFavorites?: boolean },
): Promise<unknown> {
  const qs = options?.removeFromFavorites ? '?removeFavorite=true' : '';
  return apiRequest(`/library/${contentId}/watched${qs}`, {
    method: 'DELETE',
  });
}

export async function getSessions(contentId: number): Promise<WatchSessionDto[]> {
  const data = await apiRequest<WatchSessionDto[] | { items: WatchSessionDto[] }>(`/library/${contentId}/sessions`);
  return Array.isArray(data) ? data : (data?.items ?? []);
}

export async function createSession(
  contentId: number,
  payload: {
    status?: SessionStatus;
    watchedAt?: string;
    hasTime?: boolean;
    startedAt?: string | null;
    endedAt?: string | null;
    rating?: number | null;
    note?: string | null;
  },
): Promise<WatchSessionDto> {
  const data = await apiRequest<WatchSessionDto | { session: WatchSessionDto }>(
    `/library/${contentId}/sessions`,
    {
      method: 'POST',
      body: payload,
    },
  );
  return 'session' in data && data.session ? data.session : (data as WatchSessionDto);
}

export async function updateSession(
  sessionId: string,
  payload: {
    status?: SessionStatus;
    watchedAt?: string;
    hasTime?: boolean;
    startedAt?: string | null;
    endedAt?: string | null;
    rating?: number | null;
    note?: string | null;
  },
): Promise<WatchSessionDto> {
  const data = await apiRequest<WatchSessionDto | { session: WatchSessionDto }>(
    `/library/sessions/${encodeURIComponent(sessionId)}`,
    {
      method: 'PATCH',
      body: payload,
    },
  );
  return 'session' in data && data.session ? data.session : (data as WatchSessionDto);
}

export async function deleteSession(sessionId: string): Promise<void> {
  await apiRequest<void>(`/library/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
    responseType: 'void',
  });
}

// =====================================================================
// Phase 2 — Search (/api/v1/search/**)
// =====================================================================

export async function searchCatalog(params: SearchQueryParams = {}): Promise<SearchResponseDto> {
  const query = new URLSearchParams();
  if (params.q && params.q.trim()) query.set('q', params.q.trim());
  if (params.type) query.set('type', params.type);
  if (params.genreIds && params.genreIds.length > 0) query.set('genreIds', params.genreIds.join(','));
  if (params.yearFrom !== undefined) query.set('yearFrom', String(params.yearFrom));
  if (params.yearTo !== undefined) query.set('yearTo', String(params.yearTo));
  if (params.releaseDateFrom) query.set('releaseDateFrom', params.releaseDateFrom);
  if (params.releaseDateTo) query.set('releaseDateTo', params.releaseDateTo);
  if (params.country && params.country.trim()) query.set('country', params.country.trim());
  if (params.language && params.language.trim()) query.set('language', params.language.trim());
  if (params.minTmdbRating !== undefined) query.set('minTmdbRating', String(params.minTmdbRating));
  if (params.maxTmdbRating !== undefined) query.set('maxTmdbRating', String(params.maxTmdbRating));
  if (params.minImdbRating !== undefined) query.set('minImdbRating', String(params.minImdbRating));
  if (params.minRuntime !== undefined) query.set('minRuntime', String(params.minRuntime));
  if (params.maxRuntime !== undefined) query.set('maxRuntime', String(params.maxRuntime));
  if (params.studioId !== undefined) query.set('studioId', String(params.studioId));
  if (params.networkId !== undefined) query.set('networkId', String(params.networkId));
  if (params.seriesType) query.set('seriesType', params.seriesType);
  if (params.watchedState && params.watchedState !== 'ALL') query.set('watchedState', params.watchedState);
  if (params.maxBrAge !== undefined) query.set('maxBrAge', String(params.maxBrAge));
  if (params.providerIds && params.providerIds.length > 0) {
    query.set('providerIds', params.providerIds.join(','));
  }
  if (params.availabilityKinds && params.availabilityKinds.length > 0) {
    query.set('availabilityKinds', params.availabilityKinds.join(','));
  }
  if (params.status && params.status.trim()) query.set('status', params.status.trim());
  if (params.sort) query.set('sort', params.sort);
  if (params.sortDir) query.set('sortDir', params.sortDir);
  if (params.page !== undefined) query.set('page', String(params.page));
  if (params.limit !== undefined) query.set('limit', String(params.limit));
  if (params.saveHistory !== undefined) query.set('saveHistory', String(params.saveHistory));

  const qs = query.toString();
  const res = await apiRequest<SearchResponseDto>(`/search${qs ? `?${qs}` : ''}`);
  return {
    items: res?.items ?? [],
    people: res?.people ?? [],
    franchises: res?.franchises ?? [],
    total: res?.total ?? 0,
    page: res?.page ?? params.page ?? 1,
    limit: res?.limit ?? params.limit ?? 20,
  };
}

export async function getSearchSuggestions(
  q: string,
  maxBrAge?: number,
): Promise<SearchSuggestionsDto> {
  const query = new URLSearchParams({ q: q.trim() });
  if (maxBrAge !== undefined) query.set('maxBrAge', String(maxBrAge));
  const res = await apiRequest<SearchSuggestionsDto>(`/search/suggestions?${query.toString()}`);
  return {
    contents: res?.contents ?? [],
    people: res?.people ?? [],
    franchises: res?.franchises ?? [],
  };
}

export async function getSearchHistory(): Promise<SearchHistoryItemDto[]> {
  const res = await apiRequest<{ items: SearchHistoryItemDto[] } | SearchHistoryItemDto[]>('/search/history');
  return Array.isArray(res) ? res : (res?.items ?? []);
}

export async function deleteSearchHistoryItem(id: string): Promise<void> {
  await apiRequest<void>(`/search/history/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    responseType: 'void',
  });
}

export async function clearSearchHistory(): Promise<void> {
  await apiRequest<void>('/search/history', {
    method: 'DELETE',
    responseType: 'void',
  });
}

export async function getSavedSearches(): Promise<SavedSearchDto[]> {
  const res = await apiRequest<{ items: SavedSearchDto[] } | SavedSearchDto[]>('/search/saved');
  return Array.isArray(res) ? res : (res?.items ?? []);
}

export async function createSavedSearch(payload: {
  name: string;
  query?: string;
  filters?: Record<string, unknown>;
}): Promise<SavedSearchDto> {
  return apiRequest<SavedSearchDto>('/search/saved', {
    method: 'POST',
    body: payload,
  });
}

export async function deleteSavedSearch(id: string): Promise<void> {
  await apiRequest<void>(`/search/saved/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    responseType: 'void',
  });
}

export async function getSearchPerson(id: number): Promise<PersonDetailDto> {
  return apiRequest<PersonDetailDto>(`/search/people/${id}`);
}

export async function getSearchFranchise(id: number): Promise<FranchiseDetailDto> {
  return apiRequest<FranchiseDetailDto>(`/search/franchises/${id}`);
}

// =====================================================================
// Phase 2 — Series & Episodes (/api/v1/series/**)
// =====================================================================

export async function getSeriesList(status: SeriesStatusFilter = 'ALL'): Promise<SeriesListResponseDto> {
  const qs = status ? `?status=${encodeURIComponent(status)}` : '';
  const res = await apiRequest<SeriesListResponseDto>(`/series${qs}`);
  return {
    items: res?.items ?? [],
    counts: res?.counts ?? {
      WANT_TO_WATCH: 0,
      WATCHING: 0,
      PAUSED: 0,
      COMPLETED: 0,
      ABANDONED: 0,
    },
  };
}

export async function getSeriesProgress(contentId: number): Promise<SeriesProgressDto> {
  return apiRequest<SeriesProgressDto>(`/series/${contentId}/progress`);
}

export async function updateSeriesStatus(
  contentId: number,
  payload: { status: SeriesStatus; notifyNewEpisodes?: boolean | null },
): Promise<unknown> {
  return apiRequest(`/series/${contentId}/status`, {
    method: 'PATCH',
    body: payload,
  });
}

export async function rateSeriesSeason(
  contentId: number,
  seasonNumber: number,
  rating: number | null,
): Promise<unknown> {
  return apiRequest(`/series/${contentId}/seasons/${seasonNumber}/rating`, {
    method: 'PUT',
    body: { rating },
  });
}

export async function updateEpisodeProgress(
  contentId: number,
  episodeId: number,
  payload: {
    watched?: boolean;
    rating?: number | null;
    comment?: string | null;
    watchedAt?: string;
  },
): Promise<unknown> {
  return apiRequest(`/series/${contentId}/episodes/${episodeId}`, {
    method: 'PUT',
    body: payload,
  });
}

export async function markSeasonWatched(contentId: number, seasonNumber: number): Promise<unknown> {
  return apiRequest(`/series/${contentId}/seasons/${seasonNumber}/mark-watched`, {
    method: 'POST',
  });
}

export async function unmarkSeasonWatched(contentId: number, seasonNumber: number): Promise<unknown> {
  return apiRequest(`/series/${contentId}/seasons/${seasonNumber}/mark-watched`, {
    method: 'DELETE',
  });
}

export async function markUpToEpisode(contentId: number, episodeId: number): Promise<unknown> {
  return apiRequest(`/series/${contentId}/episodes/${episodeId}/mark-up-to`, {
    method: 'POST',
  });
}

// =====================================================================
// Phase 2 — Timeline & Diary (/api/v1/timeline, /api/v1/diary)
// =====================================================================

export async function getTimeline(
  params: TimelineQueryParams & { platform?: string } = {},
  options?: { signal?: AbortSignal },
): Promise<TimelineResponseDto> {
  const query = new URLSearchParams();
  if (params.q && params.q.trim()) query.set('q', params.q.trim());
  if (params.order) query.set('order', params.order);
  if (params.type && params.type.trim()) query.set('type', params.type.trim());
  if (params.platform && params.platform.trim()) query.set('platform', params.platform.trim());
  if (params.contentId !== undefined) query.set('contentId', String(params.contentId));
  if (params.dateFrom) query.set('dateFrom', params.dateFrom);
  if (params.dateTo) query.set('dateTo', params.dateTo);
  if (params.includeDeleted !== undefined) query.set('includeDeleted', String(params.includeDeleted));
  if (params.page !== undefined) query.set('page', String(params.page));
  if (params.limit !== undefined) query.set('limit', String(params.limit));

  const qs = query.toString();
  const res = await apiRequest<TimelineResponseDto>(`/timeline${qs ? `?${qs}` : ''}`, {
    signal: options?.signal,
  });
  return {
    items: res?.items ?? [],
    total: res?.total ?? 0,
    page: res?.page ?? params.page ?? 1,
    limit: res?.limit ?? params.limit ?? 20,
  };
}

export async function deleteTimelineActivity(activityId: string): Promise<void> {
  await apiRequest<void>(`/timeline/${encodeURIComponent(activityId)}`, {
    method: 'DELETE',
    responseType: 'void',
  });
}

export async function restoreTimelineActivity(activityId: string): Promise<unknown> {
  return apiRequest(`/timeline/${encodeURIComponent(activityId)}/restore`, {
    method: 'POST',
  });
}

export async function getDiaryEntries(params: DiaryQueryParams = {}): Promise<DiaryResponseDto> {
  const query = new URLSearchParams();
  if (params.q && params.q.trim()) query.set('q', params.q.trim());
  if (params.contentId !== undefined) query.set('contentId', String(params.contentId));
  if (params.dateFrom) query.set('dateFrom', params.dateFrom);
  if (params.dateTo) query.set('dateTo', params.dateTo);
  if (params.page !== undefined) query.set('page', String(params.page));
  if (params.limit !== undefined) query.set('limit', String(params.limit));

  const qs = query.toString();
  const res = await apiRequest<DiaryResponseDto>(`/diary${qs ? `?${qs}` : ''}`);
  return {
    items: res?.items ?? [],
    total: res?.total ?? 0,
    page: res?.page ?? params.page ?? 1,
    limit: res?.limit ?? params.limit ?? 20,
  };
}

export async function createDiaryEntry(payload: {
  body: string;
  entryDate?: string;
  contentId?: number;
  sessionId?: string;
  activityId?: string;
}): Promise<DiaryEntryDto> {
  return apiRequest<DiaryEntryDto>('/diary', {
    method: 'POST',
    body: payload,
  });
}

export async function updateDiaryEntry(
  id: string,
  payload: { body?: string; entryDate?: string; contentId?: number | null },
): Promise<DiaryEntryDto> {
  return apiRequest<DiaryEntryDto>(`/diary/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: payload,
  });
}

export async function deleteDiaryEntry(id: string): Promise<void> {
  await apiRequest<void>(`/diary/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    responseType: 'void',
  });
}

// =====================================================================
// Phase 3 — Collections (/api/v1/collections/**)
// =====================================================================

export async function getCollections(params: {
  includeDeleted?: boolean;
  kind?: CollectionKind;
} = {}): Promise<CollectionSummaryDto[]> {
  const query = new URLSearchParams();
  if (params.includeDeleted !== undefined) {
    query.set('includeDeleted', String(params.includeDeleted));
  }
  if (params.kind) {
    query.set('kind', params.kind);
  }
  const qs = query.toString();
  const res = await apiRequest<{ items: CollectionSummaryDto[] } | CollectionSummaryDto[]>(
    `/collections${qs ? `?${qs}` : ''}`,
  );
  return Array.isArray(res) ? res : (res?.items ?? []);
}

export async function createCollection(payload: {
  name: string;
  description?: string;
  kind?: CollectionKind;
  smartCriteria?: SmartCollectionCriteria;
  pinned?: boolean;
  sortOrder?: number;
  initialContentIds?: number[];
}): Promise<CollectionDetailDto> {
  return apiRequest<CollectionDetailDto>('/collections', {
    method: 'POST',
    body: payload,
  });
}

export async function getCollectionDetail(
  id: string,
  options?: { includeExcluded?: boolean },
): Promise<CollectionDetailDto> {
  const qs = options?.includeExcluded ? '?includeExcluded=true' : '';
  return apiRequest<CollectionDetailDto>(`/collections/${encodeURIComponent(id)}${qs}`);
}

export async function duplicateCollection(
  id: string,
  name?: string,
): Promise<CollectionDetailDto> {
  return apiRequest<CollectionDetailDto>(`/collections/${encodeURIComponent(id)}/duplicate`, {
    method: 'POST',
    body: name?.trim() ? { name: name.trim() } : {},
  });
}

export async function updateCollection(
  id: string,
  payload: {
    name?: string;
    description?: string | null;
    smartCriteria?: SmartCollectionCriteria;
    coverMode?: CollectionCoverMode;
    coverContentId?: number | null;
    pinned?: boolean;
    sortOrder?: number;
  },
): Promise<CollectionDetailDto> {
  return apiRequest<CollectionDetailDto>(`/collections/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: payload,
  });
}

export async function deleteCollection(
  id: string,
  options?: { permanent?: boolean },
): Promise<{ ok: boolean; id: string }> {
  const qs = options?.permanent ? '?permanent=true' : '';
  return apiRequest<{ ok: boolean; id: string }>(
    `/collections/${encodeURIComponent(id)}${qs}`,
    { method: 'DELETE' },
  );
}

export async function restoreCollection(id: string): Promise<CollectionDetailDto> {
  return apiRequest<CollectionDetailDto>(`/collections/${encodeURIComponent(id)}/restore`, {
    method: 'POST',
  });
}

export async function addCollectionItem(id: string, contentId: number): Promise<CollectionDetailDto> {
  return apiRequest<CollectionDetailDto>(`/collections/${encodeURIComponent(id)}/items`, {
    method: 'POST',
    body: { contentId },
  });
}

export async function removeCollectionItem(
  id: string,
  contentId: number,
): Promise<CollectionDetailDto> {
  return apiRequest<CollectionDetailDto>(
    `/collections/${encodeURIComponent(id)}/items/${contentId}`,
    { method: 'DELETE' },
  );
}

export async function reorderCollectionItems(
  id: string,
  orderedContentIds: number[],
): Promise<CollectionDetailDto> {
  return apiRequest<CollectionDetailDto>(`/collections/${encodeURIComponent(id)}/items/reorder`, {
    method: 'PUT',
    body: { orderedContentIds },
  });
}

export async function recalculateCollection(id: string): Promise<CollectionDetailDto> {
  return apiRequest<CollectionDetailDto>(`/collections/${encodeURIComponent(id)}/recalculate`, {
    method: 'POST',
  });
}

export async function uploadCollectionCover(id: string, file: File): Promise<CollectionDetailDto> {
  const formData = new FormData();
  formData.append('file', file);
  return apiRequest<CollectionDetailDto>(`/collections/${encodeURIComponent(id)}/cover`, {
    method: 'POST',
    body: formData,
  });
}

export async function shareCollection(
  id: string,
): Promise<{ shareToken: string; sharePath: string }> {
  return apiRequest<{ shareToken: string; sharePath: string }>(
    `/collections/${encodeURIComponent(id)}/share`,
    { method: 'POST' },
  );
}

export async function revokeCollectionShare(id: string): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>(`/collections/${encodeURIComponent(id)}/share`, {
    method: 'DELETE',
  });
}

export async function getSharedCollection(token: string): Promise<SharedCollectionDto> {
  return apiRequest<SharedCollectionDto>(
    `/collections/shared/${encodeURIComponent(token)}`,
    { skipAuth: true, skipRefresh: true },
  );
}

export async function getSmartCollectionSuggestions(): Promise<SmartCollectionSuggestionDto[]> {
  const res = await apiRequest<
    { items: SmartCollectionSuggestionDto[] } | SmartCollectionSuggestionDto[]
  >('/collections/suggestions/smart');
  return Array.isArray(res) ? res : (res?.items ?? []);
}

export async function generateSmartCollectionSuggestions(): Promise<SmartCollectionSuggestionDto[]> {
  const res = await apiRequest<
    { items: SmartCollectionSuggestionDto[] } | SmartCollectionSuggestionDto[]
  >('/collections/suggestions/smart/generate', {
    method: 'POST',
  });
  return Array.isArray(res) ? res : (res?.items ?? []);
}

export async function acceptSmartCollectionSuggestion(
  suggestionId: string,
): Promise<{ suggestion: SmartCollectionSuggestionDto; collection: CollectionDetailDto }> {
  return apiRequest<{ suggestion: SmartCollectionSuggestionDto; collection: CollectionDetailDto }>(
    `/collections/suggestions/${encodeURIComponent(suggestionId)}/accept`,
    { method: 'POST' },
  );
}

export async function dismissSmartCollectionSuggestion(
  suggestionId: string,
): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>(
    `/collections/suggestions/${encodeURIComponent(suggestionId)}/dismiss`,
    { method: 'POST' },
  );
}

// =====================================================================
// Phase 3 — Taste Profile & Recommendations (/api/v1/taste, /api/v1/recommendations)
// =====================================================================

export async function getTasteProfiles(): Promise<TasteProfilesResponseDto> {
  const res = await apiRequest<TasteProfilesResponseDto>('/taste/profiles');
  return {
    learningEnabled: res?.learningEnabled ?? true,
    profiles: res?.profiles ?? [],
    activeProfile: res?.activeProfile ?? null,
  };
}

export async function createTasteProfile(payload: {
  kind?: TasteProfileKind;
  name: string;
  activate?: boolean;
}): Promise<TasteProfileDetailDto> {
  return apiRequest<TasteProfileDetailDto>('/taste/profiles', {
    method: 'POST',
    body: payload,
  });
}

export async function updateTasteProfile(
  id: string,
  payload: { name?: string; isActive?: boolean },
): Promise<TasteProfileDetailDto> {
  return apiRequest<TasteProfileDetailDto>(`/taste/profiles/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: payload,
  });
}

export async function deleteTasteProfile(id: string): Promise<void> {
  await apiRequest<void>(`/taste/profiles/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    responseType: 'void',
  });
}

export async function updateTasteProfileWeights(
  id: string,
  weights: Array<{ dimension: string; refKey: string; manualWeight: number | null }>,
): Promise<TasteProfileDetailDto> {
  return apiRequest<TasteProfileDetailDto>(
    `/taste/profiles/${encodeURIComponent(id)}/weights`,
    {
      method: 'PUT',
      body: { weights },
    },
  );
}

export async function resetTasteProfile(id: string): Promise<TasteProfileDetailDto> {
  return apiRequest<TasteProfileDetailDto>(
    `/taste/profiles/${encodeURIComponent(id)}/reset`,
    { method: 'POST' },
  );
}

export async function setTasteLearningEnabled(
  learningEnabled: boolean,
): Promise<{ learningEnabled: boolean }> {
  return apiRequest<{ learningEnabled: boolean }>('/taste/learning', {
    method: 'PATCH',
    body: { learningEnabled },
  });
}

export async function recomputeTasteProfile(id: string): Promise<TasteProfileDetailDto> {
  return apiRequest<TasteProfileDetailDto>(
    `/taste/profiles/${encodeURIComponent(id)}/recompute`,
    { method: 'POST' },
  );
}

export async function getRecommendations(): Promise<RecommendationsResponseDto> {
  const res = await apiRequest<RecommendationsResponseDto>('/recommendations');
  return {
    batchId: res?.batchId ?? null,
    createdAt: res?.createdAt ?? null,
    smartEnabled: res?.smartEnabled ?? true,
    profileUsed: res?.profileUsed ?? null,
    sections: res?.sections ?? [],
    totalItems: res?.totalItems ?? 0,
    emptyMessage: res?.emptyMessage,
  };
}

export async function generateRecommendations(payload: {
  profileId?: string;
  type?: ContentType;
  limit?: number;
} = {}): Promise<RecommendationsResponseDto> {
  const res = await apiRequest<RecommendationsResponseDto>('/recommendations/generate', {
    method: 'POST',
    body: payload,
  });
  return {
    batchId: res?.batchId ?? null,
    createdAt: res?.createdAt ?? null,
    smartEnabled: res?.smartEnabled ?? true,
    profileUsed: res?.profileUsed ?? null,
    sections: res?.sections ?? [],
    totalItems: res?.totalItems ?? 0,
    emptyMessage: res?.emptyMessage,
  };
}

export async function sendRecommendationFeedback(payload: {
  contentId: number;
  recommendationId?: string;
  value: RecommendationFeedbackValue;
}): Promise<{ ok?: boolean; cooldownDays?: number }> {
  return apiRequest<{ ok?: boolean; cooldownDays?: number }>('/recommendations/feedback', {
    method: 'POST',
    body: payload,
  });
}

export async function deleteRecommendationFeedback(contentId: number): Promise<void> {
  await apiRequest<void>(`/recommendations/feedback/${contentId}`, {
    method: 'DELETE',
    responseType: 'void',
  });
}

export async function getRecommendationsHistory(): Promise<RecommendationHistoryItemDto[]> {
  const res = await apiRequest<
    { items: RecommendationHistoryItemDto[] } | RecommendationHistoryItemDto[]
  >('/recommendations/history');
  return Array.isArray(res) ? res : (res?.items ?? []);
}

export async function deleteRecommendationBatch(batchId: string): Promise<void> {
  await apiRequest<void>(`/recommendations/history/${encodeURIComponent(batchId)}`, {
    method: 'DELETE',
    responseType: 'void',
  });
}

export async function clearRecommendationsHistory(): Promise<void> {
  await apiRequest<void>('/recommendations/history', {
    method: 'DELETE',
    responseType: 'void',
  });
}

// =====================================================================
// Phase 4 — Stats
// =====================================================================

export async function getStatsOverview(year?: number): Promise<StatsOverviewDto> {
  const qs = year !== undefined ? `?year=${encodeURIComponent(String(year))}` : '';
  return apiRequest<StatsOverviewDto>(`/stats/overview${qs}`);
}

// =====================================================================
// Phase 4 — Modo Coop Realtime (/api/v1/coop/**)
// =====================================================================

export async function getCoopRooms(): Promise<CoopRoomSummaryDto[]> {
  const res = await apiRequest<{ items: CoopRoomSummaryDto[] } | CoopRoomSummaryDto[]>('/coop/rooms');
  return Array.isArray(res) ? res : (res?.items ?? []);
}

export async function createCoopRoom(): Promise<CoopRoomDetailDto> {
  return apiRequest<CoopRoomDetailDto>('/coop/rooms', {
    method: 'POST',
    body: {},
  });
}

export async function joinCoopRoom(payload: {
  code: string;
  alias?: string;
}): Promise<CoopRoomDetailDto> {
  return apiRequest<CoopRoomDetailDto>('/coop/rooms/join', {
    method: 'POST',
    body: payload,
  });
}

export async function getCoopRoom(code: string): Promise<CoopRoomDetailDto> {
  return apiRequest<CoopRoomDetailDto>(`/coop/rooms/${encodeURIComponent(code)}`);
}

export async function leaveCoopRoom(code: string): Promise<unknown> {
  return apiRequest(`/coop/rooms/${encodeURIComponent(code)}/leave`, {
    method: 'POST',
  });
}

export async function kickCoopParticipant(code: string, participantId: string): Promise<unknown> {
  return apiRequest(
    `/coop/rooms/${encodeURIComponent(code)}/kick/${encodeURIComponent(participantId)}`,
    { method: 'POST' },
  );
}

export async function transferCoopOwner(code: string, participantId: string): Promise<unknown> {
  return apiRequest(
    `/coop/rooms/${encodeURIComponent(code)}/transfer-owner/${encodeURIComponent(participantId)}`,
    { method: 'POST' },
  );
}

export async function closeCoopRoom(code: string): Promise<unknown> {
  return apiRequest(`/coop/rooms/${encodeURIComponent(code)}/close`, {
    method: 'POST',
  });
}

export async function startCoopRound(
  code: string,
  payload: { targetMatches?: number; filters?: CoopRoundFiltersDto } = {},
): Promise<CoopRoomDetailDto> {
  return apiRequest<CoopRoomDetailDto>(`/coop/rooms/${encodeURIComponent(code)}/rounds`, {
    method: 'POST',
    body: payload,
  });
}

export async function voteCoopRound(
  code: string,
  roundId: string,
  payload: { contentId: number; liked: boolean },
): Promise<CoopVoteResponseDto> {
  return apiRequest<CoopVoteResponseDto>(
    `/coop/rooms/${encodeURIComponent(code)}/rounds/${encodeURIComponent(roundId)}/vote`,
    {
      method: 'POST',
      body: payload,
    },
  );
}

export async function endCoopRound(code: string, roundId: string): Promise<unknown> {
  return apiRequest(
    `/coop/rooms/${encodeURIComponent(code)}/rounds/${encodeURIComponent(roundId)}/end`,
    { method: 'POST' },
  );
}

export async function chooseCoopRound(
  code: string,
  roundId: string,
  payload: { method: CoopChoiceMethod; contentId?: number },
): Promise<unknown> {
  return apiRequest(
    `/coop/rooms/${encodeURIComponent(code)}/rounds/${encodeURIComponent(roundId)}/choose`,
    {
      method: 'POST',
      body: payload,
    },
  );
}

// =====================================================================
// Phase 4 — Notifications & Release Alerts (/api/v1/notifications/**)
// =====================================================================

export async function getNotifications(
  params: {
    unreadOnly?: boolean;
    category?: NotificationCategory;
    page?: number;
    limit?: number;
  } = {},
): Promise<NotificationsListResponseDto> {
  const query = new URLSearchParams();
  if (params.unreadOnly !== undefined) query.set('unreadOnly', String(params.unreadOnly));
  if (params.category) query.set('category', params.category);
  if (params.page !== undefined) query.set('page', String(params.page));
  if (params.limit !== undefined) query.set('limit', String(params.limit));
  const qs = query.toString();
  const res = await apiRequest<NotificationsListResponseDto>(`/notifications${qs ? `?${qs}` : ''}`);
  return {
    items: res?.items ?? [],
    unreadCount: res?.unreadCount ?? 0,
    total: res?.total ?? 0,
    page: res?.page ?? params.page ?? 1,
    limit: res?.limit ?? params.limit ?? 20,
  };
}

export async function getUnreadNotificationsCount(): Promise<{ unreadCount: number }> {
  const res = await apiRequest<{ unreadCount: number }>('/notifications/unread-count');
  return { unreadCount: res?.unreadCount ?? 0 };
}

export async function markNotificationRead(id: string): Promise<unknown> {
  return apiRequest(`/notifications/${encodeURIComponent(id)}/read`, {
    method: 'PATCH',
  });
}

export async function markAllNotificationsRead(): Promise<unknown> {
  return apiRequest('/notifications/read-all', {
    method: 'POST',
  });
}

export async function deleteNotification(id: string): Promise<void> {
  await apiRequest<void>(`/notifications/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    responseType: 'void',
  });
}

export async function evaluateNotifications(): Promise<unknown> {
  return apiRequest('/notifications/evaluate', {
    method: 'POST',
  });
}

export async function getReleaseAlerts(): Promise<ReleaseAlertItemDto[]> {
  const res = await apiRequest<{ items: ReleaseAlertItemDto[] } | ReleaseAlertItemDto[]>(
    '/notifications/release-alerts',
  );
  return Array.isArray(res) ? res : (res?.items ?? []);
}

export async function activateReleaseAlert(
  contentId: number,
): Promise<{ active: boolean; contentId: number }> {
  return apiRequest<{ active: boolean; contentId: number }>(
    `/notifications/release-alerts/${contentId}`,
    { method: 'POST' },
  );
}

export async function deactivateReleaseAlert(
  contentId: number,
): Promise<{ active: boolean; contentId: number }> {
  return apiRequest<{ active: boolean; contentId: number }>(
    `/notifications/release-alerts/${contentId}`,
    { method: 'DELETE' },
  );
}

// =====================================================================
// Phase 4 — Wishlist Draw
// =====================================================================

export async function drawWishlistWithFilters(
  params: WishlistDrawQueryParams & { excludeContentIds?: number[] } = {},
): Promise<WishlistDrawResponseDto> {
  const query = new URLSearchParams();
  if (params.type) query.set('type', params.type);
  if (params.genreIds && params.genreIds.length > 0) {
    query.set('genreIds', params.genreIds.join(','));
  }
  if (params.providerIds && params.providerIds.length > 0) {
    query.set('providerIds', params.providerIds.join(','));
  }
  if (params.maxBrAge !== undefined) query.set('maxBrAge', String(params.maxBrAge));
  if (params.maxRuntimeMinutes !== undefined) {
    query.set('maxRuntimeMinutes', String(params.maxRuntimeMinutes));
  }
  if (params.excludeContentIds && params.excludeContentIds.length > 0) {
    query.set('excludeContentIds', params.excludeContentIds.join(','));
  }
  const qs = query.toString();
  const res = await apiRequest<WishlistDrawResponseDto>(`/library/draw${qs ? `?${qs}` : ''}`);
  return {
    item: res?.item ?? null,
    totalCandidates: res?.totalCandidates ?? (res?.item ? 1 : 0),
  };
}

export async function drawSmartRecommendation(
  params: WishlistDrawQueryParams & { excludeContentIds?: number[] } = {},
): Promise<WishlistDrawResponseDto> {
  const res = await apiRequest<WishlistDrawResponseDto>('/recommendations/draw', {
    method: 'POST',
    body: {
      type: params.type ?? 'ALL',
      genreIds: params.genreIds,
      maxBrAge: params.maxBrAge,
      maxRuntimeMinutes: params.maxRuntimeMinutes,
      excludeContentIds: params.excludeContentIds,
    },
  });
  return {
    item: res?.item ?? null,
    totalCandidates: res?.totalCandidates ?? (res?.item ? 1 : 0),
  };
}

export interface LinkedAuthAccountsDto {
  clerkUserId: string | null;
  username: string;
  email: string;
  hasPassword: boolean;
  canUnlinkExternal: boolean;
  externalAccounts: Array<{
    id: string;
    provider: string;
    emailAddress?: string;
    isPrivateRelay: boolean;
  }>;
}

export async function getLinkedAccounts(): Promise<LinkedAuthAccountsDto> {
  return apiRequest<LinkedAuthAccountsDto>('/auth/linked-accounts');
}

// =====================================================================
// Trends, Release Calendar & Trakt Integration
// =====================================================================

export async function getTrends(
  params: { type?: 'ALL' | ContentType; category?: TrendsCategory; limit?: number } = {},
): Promise<TrendsResponseDto> {
  const query = new URLSearchParams();
  if (params.type) query.set('type', params.type);
  if (params.category) query.set('category', params.category);
  if (params.limit !== undefined) query.set('limit', String(params.limit));
  const qs = query.toString();
  return apiRequest<TrendsResponseDto>(`/trends${qs ? `?${qs}` : ''}`);
}

export async function getCalendar(
  params: {
    type?: 'ALL' | ContentType;
    period?: CalendarPeriod;
    onlyTracked?: boolean;
    onlyCompatible?: boolean;
    limit?: number;
  } = {},
): Promise<CalendarResponseDto> {
  const query = new URLSearchParams();
  if (params.type) query.set('type', params.type);
  if (params.period) query.set('period', params.period);
  if (params.onlyTracked) query.set('onlyTracked', 'true');
  if (params.onlyCompatible) query.set('onlyCompatible', 'true');
  if (params.limit !== undefined) query.set('limit', String(params.limit));
  const qs = query.toString();
  return apiRequest<CalendarResponseDto>(`/calendar${qs ? `?${qs}` : ''}`);
}

export async function getTraktStatus(): Promise<TraktConnectionStatusDto> {
  return apiRequest<TraktConnectionStatusDto>('/integrations/trakt/status');
}

export async function getTraktConnectUrl(): Promise<{ authorizeUrl: string }> {
  return apiRequest<{ authorizeUrl: string }>('/integrations/trakt/connect');
}

export async function importTraktHistory(): Promise<{
  importedCount: number;
  lastSyncedAt: string;
}> {
  return apiRequest<{ importedCount: number; lastSyncedAt: string }>(
    '/integrations/trakt/import',
    { method: 'POST' },
  );
}

export async function disconnectTrakt(): Promise<{ disconnected: boolean }> {
  return apiRequest<{ disconnected: boolean }>('/integrations/trakt/disconnect', {
    method: 'DELETE',
  });
}

// =====================================================================
// v1.0.2 — Library Summary, File Import, Series Upcoming, Reset & Exports
// =====================================================================

export async function getLibrarySummary(): Promise<LibrarySummaryDto> {
  return apiRequest<LibrarySummaryDto>('/library/summary');
}

export async function importLibraryFile(
  payload: LibraryImportRequest,
): Promise<LibraryImportResponse> {
  return apiRequest<LibraryImportResponse>('/library/import', {
    method: 'POST',
    body: payload,
  });
}

export async function getUpcomingSeriesEpisodes(
  days = 60,
): Promise<{ items: UpcomingEpisodeDto[]; total: number }> {
  const res = await apiRequest<{ items?: UpcomingEpisodeDto[]; total?: number }>(
    `/series/upcoming?days=${encodeURIComponent(String(days))}`,
  );
  return {
    items: res?.items ?? [],
    total: res?.total ?? res?.items?.length ?? 0,
  };
}

export async function markAllSeriesWatched(contentId: number): Promise<SeriesProgressDto> {
  return apiRequest<SeriesProgressDto>(`/series/${contentId}/mark-all-watched`, {
    method: 'POST',
  });
}

export async function getPublicContentSeasons(
  contentId: number,
): Promise<PublicSeriesSeasonsDto> {
  return apiRequest<PublicSeriesSeasonsDto>(`/contents/${contentId}/seasons`);
}

export async function resetUserData(
  scope: ResetUserDataScope,
): Promise<{ scope: ResetUserDataScope; cleared: boolean; timestamp: string }> {
  return apiRequest<{ scope: ResetUserDataScope; cleared: boolean; timestamp: string }>(
    '/settings/data/reset',
    {
      method: 'POST',
      body: { scope, confirm: 'CONFIRMAR' },
    },
  );
}

export async function listUserExports(): Promise<UserExportItemDto[]> {
  const res = await apiRequest<{ items?: UserExportItemDto[] } | UserExportItemDto[]>('/exports');
  return Array.isArray(res) ? res : (res?.items ?? []);
}

export async function createUserExport(
  kind: 'MY_LIST' | 'HISTORY_DIARY' | 'FULL_ACCOUNT',
  format: 'CSV' | 'JSON',
): Promise<UserExportItemDto> {
  return apiRequest<UserExportItemDto>('/exports', {
    method: 'POST',
    body: { kind, format },
  });
}

export async function downloadUserExportBlob(exportId: string): Promise<string> {
  return apiRequest<string>(`/exports/${encodeURIComponent(exportId)}/download`, {
    responseType: 'text',
  });
}
