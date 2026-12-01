import type {
  ApiErrorResponse,
  AuthResponseDto,
  BlockTarget,
  CollectionCoverMode,
  CollectionDetailDto,
  CollectionKind,
  CollectionSummaryDto,
  CompareContentsResponseDto,
  ContentCardDto,
  ContentDetailDto,
  ContentType,
  CoopChoiceMethod,
  CoopRoomDetailDto,
  CoopRoomSummaryDto,
  CoopRoundFiltersDto,
  CoopVoteResponseDto,
  DataExportDto,
  DataExportFormat,
  DataExportKind,
  DiaryEntryDto,
  DiaryQueryParams,
  DiaryResponseDto,
  DiscoveryQueryParams,
  DiscoveryResponseDto,
  FavoriteCoverOptionDto,
  FranchiseDetailDto,
  GenreDto,
  GenrePreferenceMode,
  LibraryItemDto,
  LibraryResponseDto,
  LibrarySortBy,
  LibraryTab,
  NotificationCategory,
  NotificationFrequency,
  NotificationsListResponseDto,
  PersonDetailDto,
  RecommendationFeedbackValue,
  RecommendationHistoryItemDto,
  RecommendationsResponseDto,
  ReleaseAlertItemDto,
  RetrospectiveDto,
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
  SharedRetrospectiveDto,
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
  UndoSwipeResponseDto,
  UserProfileDto,
  UserSettingsDto,
  WatchSessionDto,
  WishlistDrawQueryParams,
  WishlistDrawResponseDto,
} from './types';

export const ACCESS_TOKEN_KEY = 'cinematch_access_token';
export const REFRESH_TOKEN_KEY = 'cinematch_refresh_token';

const DEFAULT_API_BASE_URL = 'http://localhost:3001/api/v1';
const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p';

export const POSTER_PLACEHOLDER_SVG = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 480" fill="none">
    <rect width="320" height="480" rx="16" fill="#141821"/>
    <rect x="20" y="20" width="280" height="440" rx="12" stroke="#2a3244" stroke-width="2" stroke-dasharray="6 6"/>
    <circle cx="160" cy="205" r="36" fill="#1c2230" stroke="#f59e0b" stroke-opacity="0.55" stroke-width="2"/>
    <path d="M148 190L178 205L148 220V190Z" fill="#f59e0b"/>
    <text x="160" y="275" text-anchor="middle" fill="#9aa6bd" font-family="system-ui, sans-serif" font-size="14" font-weight="600">CineMatch</text>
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
  try {
    const parsed = new URL(configured);
    if (typeof window !== 'undefined') {
      const browserHost = window.location.hostname;
      if (browserHost && !isLocalHostname(browserHost) && isLocalHostname(parsed.hostname)) {
        const portPart = parsed.port ? `:${parsed.port}` : '';
        return `${parsed.protocol}//${browserHost}${portPart}`;
      }
    }
    return parsed.origin;
  } catch {
    if (typeof window !== 'undefined' && window.location.hostname) {
      return `${window.location.protocol}//${window.location.hostname}:3001`;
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

export function getStoredTokens(): { accessToken: string | null; refreshToken: string | null } {
  if (typeof window === 'undefined') {
    return { accessToken: null, refreshToken: null };
  }
  return {
    accessToken: window.localStorage.getItem(ACCESS_TOKEN_KEY),
    refreshToken: window.localStorage.getItem(REFRESH_TOKEN_KEY),
  };
}

export function setStoredTokens(accessToken: string, refreshToken: string): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
  window.localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
}

export function clearStoredTokens(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(ACCESS_TOKEN_KEY);
  window.localStorage.removeItem(REFRESH_TOKEN_KEY);
}

type SessionListener = () => void;
const sessionExpiredListeners = new Set<SessionListener>();

export function onSessionExpired(listener: SessionListener): () => void {
  sessionExpiredListeners.add(listener);
  return () => {
    sessionExpiredListeners.delete(listener);
  };
}

function notifySessionExpired(): void {
  for (const listener of sessionExpiredListeners) {
    listener();
  }
}

/**
 * Mutex compartilhado para evitar múltiplos POST /auth/refresh simultâneos
 * quando várias requisições retornam 401 ao mesmo tempo.
 */
let activeRefreshPromise: Promise<AuthResponseDto | null> | null = null;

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
  return new ApiError({
    statusCode: response.status,
    error: response.statusText || 'Erro HTTP',
    message: text || `Falha na requisição (HTTP ${response.status}).`,
  });
}

async function performRefreshToken(): Promise<AuthResponseDto | null> {
  if (activeRefreshPromise) {
    return activeRefreshPromise;
  }

  const { refreshToken } = getStoredTokens();
  if (!refreshToken) {
    return null;
  }

  activeRefreshPromise = (async () => {
    try {
      const response = await fetch(`${getApiBaseUrl()}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });

      if (!response.ok) {
        clearStoredTokens();
        notifySessionExpired();
        return null;
      }

      const data = (await response.json()) as AuthResponseDto;
      setStoredTokens(data.accessToken, data.refreshToken);
      return data;
    } catch {
      return null;
    } finally {
      activeRefreshPromise = null;
    }
  })();

  return activeRefreshPromise;
}

export interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  skipAuth?: boolean;
  skipRefresh?: boolean;
  responseType?: 'json' | 'text' | 'void';
}

const AUTH_NO_REFRESH_PATHS = ['/auth/login', '/auth/register', '/auth/refresh', '/auth/forgot-password', '/auth/reset-password'];

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { body, skipAuth = false, skipRefresh = false, responseType = 'json', headers, ...rest } = options;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = `${getApiBaseUrl()}${normalizedPath}`;
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
  const serializedBody: BodyInit | undefined =
    body === undefined ? undefined : isFormData ? (body as FormData) : JSON.stringify(body);

  const makeHeaders = (tokenOverride?: string | null): Headers => {
    const h = new Headers(headers);
    if (body !== undefined && !isFormData && !h.has('Content-Type')) {
      h.set('Content-Type', 'application/json');
    }
    if (!skipAuth) {
      const token = tokenOverride ?? getStoredTokens().accessToken;
      if (token) {
        h.set('Authorization', `Bearer ${token}`);
      }
    }
    return h;
  };

  let response: Response;
  try {
    response = await fetch(url, {
      ...rest,
      headers: makeHeaders(),
      body: serializedBody,
    });
  } catch {
    throw new ApiError({
      statusCode: 0,
      error: 'NetworkError',
      message: 'Não foi possível conectar ao servidor do CineMatch. Verifique se a API está ativa.',
    });
  }

  const canAttemptRefresh =
    response.status === 401 &&
    !skipAuth &&
    !skipRefresh &&
    !AUTH_NO_REFRESH_PATHS.some((p) => normalizedPath.startsWith(p));

  if (canAttemptRefresh) {
    const refreshed = await performRefreshToken();
    if (refreshed?.accessToken) {
      response = await fetch(url, {
        ...rest,
        headers: makeHeaders(refreshed.accessToken),
        body: serializedBody,
      });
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
}

// =====================================================================
// Auth
// =====================================================================

export async function registerUser(payload: {
  email: string;
  username: string;
  password: string;
  displayName?: string;
  timeZone?: string;
}): Promise<AuthResponseDto> {
  const res = await apiRequest<AuthResponseDto>('/auth/register', {
    method: 'POST',
    body: payload,
    skipAuth: true,
  });
  setStoredTokens(res.accessToken, res.refreshToken);
  return res;
}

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

export async function loginUser(payload: { email: string; password: string }): Promise<AuthResponseDto> {
  const res = await apiRequest<AuthResponseDto>('/auth/login', {
    method: 'POST',
    body: payload,
    skipAuth: true,
  });
  setStoredTokens(res.accessToken, res.refreshToken);
  return res;
}

export async function refreshAuthSession(): Promise<AuthResponseDto | null> {
  return performRefreshToken();
}

export async function logoutUser(): Promise<void> {
  const { refreshToken } = getStoredTokens();
  try {
    if (refreshToken) {
      await apiRequest<void>('/auth/logout', {
        method: 'POST',
        body: { refreshToken },
        skipRefresh: true,
        responseType: 'void',
      });
    }
  } finally {
    clearStoredTokens();
  }
}

export async function forgotPassword(email: string): Promise<{ message?: string }> {
  return apiRequest<{ message?: string }>('/auth/forgot-password', {
    method: 'POST',
    body: { email },
    skipAuth: true,
  });
}

export async function resetPassword(payload: { token: string; newPassword: string }): Promise<{ message?: string }> {
  return apiRequest<{ message?: string }>('/auth/reset-password', {
    method: 'POST',
    body: payload,
    skipAuth: true,
  });
}

export async function changePassword(payload: {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<{ ok: true }> {
  const { refreshToken } = getStoredTokens();
  return apiRequest<{ ok: true }>('/auth/change-password', {
    method: 'POST',
    body: {
      ...payload,
      ...(refreshToken ? { refreshToken } : {}),
    },
  });
}

export async function getMe(): Promise<UserProfileDto> {
  return apiRequest<UserProfileDto>('/auth/me');
}

export async function updateMe(payload: {
  username?: string;
  displayName?: string | null;
  timeZone?: string;
  avatarUrl?: string | null;
  coverUrl?: string | null;
  coverPositionX?: number;
  coverPositionY?: number;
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
  clearStoredTokens();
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

export async function getGenres(): Promise<GenreDto[]> {
  const data = await apiRequest<GenreDto[] | { items: GenreDto[] }>('/contents/genres');
  return Array.isArray(data) ? data : (data?.items ?? []);
}

export async function getProviders(): Promise<StreamingProviderDto[]> {
  const data = await apiRequest<StreamingProviderDto[] | { items: StreamingProviderDto[] }>('/contents/providers');
  return Array.isArray(data) ? data : (data?.items ?? []);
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

export async function getDiscovery(params: DiscoveryQueryParams = {}): Promise<DiscoveryResponseDto> {
  const query = new URLSearchParams();
  if (params.type) query.set('type', params.type);
  if (params.genreIds && params.genreIds.length > 0) {
    query.set('genreIds', params.genreIds.join(','));
  }
  if (params.yearFrom !== undefined) query.set('yearFrom', String(params.yearFrom));
  if (params.yearTo !== undefined) query.set('yearTo', String(params.yearTo));
  if (params.minRating !== undefined && params.minRating > 0) {
    query.set('minTmdbRating', String(params.minRating));
  }
  if (typeof params.maxAge === 'number') {
    query.set('maxBrAge', String(params.maxAge));
  }
  if (params.smart !== undefined) query.set('smart', String(params.smart));
  if (params.limit !== undefined) query.set('limit', String(params.limit));

  const qs = query.toString();
  const data = await apiRequest<
    | (DiscoveryResponseDto & { totalAvailable?: number })
    | DiscoveryResponseDto['items']
  >(`/discovery${qs ? `?${qs}` : ''}`);
  if (Array.isArray(data)) {
    return { items: data };
  }
  return {
    items: data?.items ?? [],
    total: data?.total ?? data?.totalAvailable,
    canUndo: data?.canUndo,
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

export async function getLibrary(params: {
  tab?: LibraryTab;
  type?: ContentType;
  sortBy?: LibrarySortBy;
  order?: SortOrder;
  page?: number;
  limit?: number;
} = {}): Promise<LibraryResponseDto> {
  const query = new URLSearchParams();
  if (params.tab) query.set('tab', params.tab);
  if (params.type) query.set('type', params.type);
  if (params.sortBy) query.set('sort', params.sortBy);
  if (params.order) query.set('order', params.order);
  if (params.page !== undefined) query.set('page', String(params.page));
  if (params.limit !== undefined) query.set('limit', String(params.limit));

  const qs = query.toString();
  const data = await apiRequest<
    | { items: Array<LibraryItemDto | FlatBackendLibraryItem>; total?: number }
    | Array<LibraryItemDto | FlatBackendLibraryItem>
  >(`/library${qs ? `?${qs}` : ''}`);
  if (Array.isArray(data)) {
    const items = data.map(normalizeLibraryItem);
    return { items, total: items.length };
  }
  const items = (data?.items ?? []).map(normalizeLibraryItem);
  return {
    items,
    total: data?.total ?? items.length,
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

export async function drawWishlist(type?: ContentType): Promise<LibraryItemDto | ContentCardDto | null> {
  const qs = type ? `?type=${type}` : '';
  const data = await apiRequest<LibraryItemDto | ContentCardDto | { item: LibraryItemDto | null } | null>(
    `/library/draw${qs}`,
  );
  if (!data) return null;
  if (typeof data === 'object' && 'item' in data) {
    return data.item ?? null;
  }
  return data;
}

export async function exportLibrary(format: 'csv' | 'json'): Promise<{ content: string; filename: string; mimeType: string }> {
  const content = await apiRequest<string>(`/library/export?format=${format}`, {
    responseType: 'text',
  });
  return {
    content,
    filename: `cinematch-biblioteca.${format}`,
    mimeType: format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8',
  };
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
  if (params.country && params.country.trim()) query.set('country', params.country.trim());
  if (params.language && params.language.trim()) query.set('language', params.language.trim());
  if (params.minTmdbRating !== undefined) query.set('minTmdbRating', String(params.minTmdbRating));
  if (params.minImdbRating !== undefined) query.set('minImdbRating', String(params.minImdbRating));
  if (params.maxBrAge !== undefined) query.set('maxBrAge', String(params.maxBrAge));
  if (params.providerIds && params.providerIds.length > 0) {
    query.set('providerIds', params.providerIds.join(','));
  }
  if (params.status && params.status.trim()) query.set('status', params.status.trim());
  if (params.sort) query.set('sort', params.sort);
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

export async function getTimeline(params: TimelineQueryParams = {}): Promise<TimelineResponseDto> {
  const query = new URLSearchParams();
  if (params.type && params.type.trim()) query.set('type', params.type.trim());
  if (params.contentId !== undefined) query.set('contentId', String(params.contentId));
  if (params.dateFrom) query.set('dateFrom', params.dateFrom);
  if (params.dateTo) query.set('dateTo', params.dateTo);
  if (params.includeDeleted !== undefined) query.set('includeDeleted', String(params.includeDeleted));
  if (params.page !== undefined) query.set('page', String(params.page));
  if (params.limit !== undefined) query.set('limit', String(params.limit));

  const qs = query.toString();
  const res = await apiRequest<TimelineResponseDto>(`/timeline${qs ? `?${qs}` : ''}`);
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
// Authenticated Binary Blob Helpers (Phase 4)
// =====================================================================

function resolveAuthenticatedAssetUrl(pathOrUrl: string): string {
  if (pathOrUrl.startsWith('http://') || pathOrUrl.startsWith('https://')) {
    return pathOrUrl;
  }
  const normalized = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  if (normalized.startsWith('/api/')) {
    const origin = getApiOrigin();
    return origin ? `${origin}${normalized}` : normalized;
  }
  return `${getApiBaseUrl()}${normalized}`;
}

function parseContentDispositionFilename(header: string | null): string | null {
  if (!header) return null;
  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      return utf8Match[1].trim();
    }
  }
  const basicMatch = /filename="?([^";]+)"?/i.exec(header);
  return basicMatch?.[1]?.trim() ?? null;
}

export async function fetchAuthenticatedBlob(
  pathOrUrl: string,
  options: Omit<RequestInit, 'headers'> & { headers?: HeadersInit; skipAuth?: boolean } = {},
): Promise<{ blob: Blob; filename: string | null; contentType: string | null }> {
  const { headers, skipAuth = false, ...rest } = options;
  const url = resolveAuthenticatedAssetUrl(pathOrUrl);

  const makeHeaders = (tokenOverride?: string | null): Headers => {
    const h = new Headers(headers);
    if (!skipAuth) {
      const token = tokenOverride ?? getStoredTokens().accessToken;
      if (token) {
        h.set('Authorization', `Bearer ${token}`);
      }
    }
    return h;
  };

  let response: Response;
  try {
    response = await fetch(url, {
      ...rest,
      headers: makeHeaders(),
    });
  } catch {
    throw new ApiError({
      statusCode: 0,
      error: 'NetworkError',
      message: 'Não foi possível baixar o arquivo do CineMatch. Verifique se a API está ativa.',
    });
  }

  if (response.status === 401 && !skipAuth) {
    const refreshed = await performRefreshToken();
    if (refreshed?.accessToken) {
      response = await fetch(url, {
        ...rest,
        headers: makeHeaders(refreshed.accessToken),
      });
    }
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  const blob = await response.blob();
  return {
    blob,
    filename: parseContentDispositionFilename(response.headers.get('content-disposition')),
    contentType: response.headers.get('content-type'),
  };
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}

// =====================================================================
// Phase 4 — Stats, Retrospective & Exports
// =====================================================================

export async function getStatsOverview(year?: number): Promise<StatsOverviewDto> {
  const qs = year !== undefined ? `?year=${encodeURIComponent(String(year))}` : '';
  return apiRequest<StatsOverviewDto>(`/stats/overview${qs}`);
}

export async function getRetrospective(year: number): Promise<RetrospectiveDto> {
  return apiRequest<RetrospectiveDto>(`/retrospective/${encodeURIComponent(String(year))}`);
}

export async function generateRetrospective(year: number): Promise<RetrospectiveDto> {
  return apiRequest<RetrospectiveDto>(`/retrospective/${encodeURIComponent(String(year))}/generate`, {
    method: 'POST',
  });
}

export async function getRetrospectiveImageBlob(
  year: number,
): Promise<{ blob: Blob; filename: string | null; contentType: string | null }> {
  return fetchAuthenticatedBlob(`/retrospective/${encodeURIComponent(String(year))}/image`);
}

export async function getRetrospectivePdfBlob(
  year: number,
): Promise<{ blob: Blob; filename: string | null; contentType: string | null }> {
  return fetchAuthenticatedBlob(`/retrospective/${encodeURIComponent(String(year))}/pdf`);
}

export async function shareRetrospective(
  year: number,
): Promise<{ shareToken: string; sharePath: string }> {
  return apiRequest<{ shareToken: string; sharePath: string }>(
    `/retrospective/${encodeURIComponent(String(year))}/share`,
    { method: 'POST' },
  );
}

export async function revokeRetrospectiveShare(year: number): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>(
    `/retrospective/${encodeURIComponent(String(year))}/share`,
    { method: 'DELETE' },
  );
}

export async function getSharedRetrospective(token: string): Promise<SharedRetrospectiveDto> {
  return apiRequest<SharedRetrospectiveDto>(
    `/retrospective/shared/${encodeURIComponent(token)}`,
    { skipAuth: true, skipRefresh: true },
  );
}

export async function getExports(): Promise<DataExportDto[]> {
  const res = await apiRequest<{ items: DataExportDto[] } | DataExportDto[]>('/exports');
  return Array.isArray(res) ? res : (res?.items ?? []);
}

export async function createExport(payload: {
  kind: DataExportKind;
  format: DataExportFormat;
  year?: number;
}): Promise<DataExportDto> {
  return apiRequest<DataExportDto>('/exports', {
    method: 'POST',
    body: payload,
  });
}

export async function downloadExportBlob(
  idOrUrl: string,
): Promise<{ blob: Blob; filename: string | null; contentType: string | null }> {
  const target =
    idOrUrl.startsWith('/') || idOrUrl.startsWith('http://') || idOrUrl.startsWith('https://')
      ? idOrUrl
      : `/exports/${encodeURIComponent(idOrUrl)}/download`;
  return fetchAuthenticatedBlob(target);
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
// Phase 4 — Compare & Wishlist Draw
// =====================================================================

export async function compareContents(ids: number[]): Promise<CompareContentsResponseDto> {
  const cleanIds = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))].slice(0, 4);
  if (cleanIds.length === 0) {
    return { items: [] };
  }
  const res = await apiRequest<CompareContentsResponseDto>(
    `/contents/compare?ids=${cleanIds.join(',')}`,
  );
  return { items: res?.items ?? [] };
}

export async function drawWishlistWithFilters(
  params: WishlistDrawQueryParams = {},
): Promise<WishlistDrawResponseDto> {
  const query = new URLSearchParams();
  if (params.type) query.set('type', params.type);
  if (params.genreIds && params.genreIds.length > 0) {
    query.set('genreIds', params.genreIds.join(','));
  }
  if (params.maxBrAge !== undefined) query.set('maxBrAge', String(params.maxBrAge));
  if (params.maxRuntimeMinutes !== undefined) {
    query.set('maxRuntimeMinutes', String(params.maxRuntimeMinutes));
  }
  const qs = query.toString();
  const res = await apiRequest<WishlistDrawResponseDto>(`/library/draw${qs ? `?${qs}` : ''}`);
  return {
    item: res?.item ?? null,
    totalCandidates: res?.totalCandidates ?? (res?.item ? 1 : 0),
  };
}
