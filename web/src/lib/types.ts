import type {
  AggregatedRatingsResponse,
  ApiErrorResponse,
  AuthResponseDto,
  ContentCardDto,
  ExternalRatingItem,
  RatingProvider,
  UserProfileDto,
  UserSocialLinksDto,
} from '@claquet/shared';

export type {
  AggregatedRatingsResponse,
  ApiErrorResponse,
  AuthResponseDto,
  ContentCardDto,
  ExternalRatingItem,
  RatingProvider,
  UserProfileDto,
  UserSocialLinksDto,
};

export type ContentType = 'MOVIE' | 'SERIES';
export type SwipeAction = 'WATCHED_LIKED' | 'WATCHED_DISLIKED' | 'WISHLIST' | 'SKIP';
export type SessionStatus = 'OPEN' | 'FINISHED';
export type ThemeMode = 'LIGHT' | 'DARK' | 'SYSTEM';
export type ViewMode = 'GRID' | 'LIST';
export type OnboardingStatus = 'PENDING' | 'COMPLETED' | 'SKIPPED';
export type Level3 = 'LOW' | 'MEDIUM' | 'HIGH';
export type ContentMix = 'BALANCED' | 'PRIORITIZE_MOVIES' | 'PRIORITIZE_SERIES';
export type PopularityPreference = 'POPULAR' | 'BALANCED' | 'OBSCURE';
export type EraPreference = 'RECENT' | 'BALANCED' | 'CLASSIC';
export type GenrePreferenceMode = 'EXPLORE' | 'AVOID';
export type ProviderKind = 'SUBSCRIPTION' | 'FREE' | 'ADS' | 'RENT' | 'BUY';
export type BlockTarget = 'CONTENT' | 'PERSON' | 'FRANCHISE';
export type NotificationCategory =
  | 'NEW_EPISODE'
  | 'NEW_SEASON'
  | 'RECOMMENDATION'
  | 'UPCOMING_RELEASE'
  | 'COOP'
  | 'SYSTEM';
export type NotificationFrequency = 'INSTANT' | 'DAILY' | 'WEEKLY' | 'OFF';

export interface GenreDto {
  id: number;
  name: string;
}

export interface StreamingProviderDto {
  id: number;
  name: string;
  logoPath: string | null;
  sourceType?: string | null;
  regions?: string[];
}

export interface GenrePreferenceDto {
  genreId: number;
  mode: GenrePreferenceMode;
  genre?: GenreDto;
}

export interface NotificationPreferenceDto {
  category: NotificationCategory;
  enabled: boolean;
  frequency: NotificationFrequency;
}

export interface BlockedEntityDto {
  id: string;
  target: BlockTarget;
  contentId: number | null;
  personId: number | null;
  franchiseId: number | null;
  createdAt: string;
  content?: { id: number; title?: string; originalTitle: string; type: ContentType } | null;
  person?: { id: number; name: string } | null;
  franchise?: { id: number; name: string } | null;
}

export interface UserSettingsDto {
  userId?: string;
  languageUi: string;
  languageContent: string;
  theme: ThemeMode;
  preferredCountries: string[];
  preferredLanguages: string[];
  smartEnabled: boolean;
  learningEnabled: boolean;
  personalizationLevel: Level3;
  skipReappearDays: number;
  promptRatingAfterWatched: boolean;
  smartCollectionsAutomation: boolean;
  abandonAfterDays: number | null;
  maxCertificationMovie: number | null;
  maxCertificationSeries: number | null;
  strictSpoilerProtection: boolean;
  contentMix: ContentMix;
  moviePopularity: PopularityPreference;
  seriesPopularity: PopularityPreference;
  eraPreference: EraPreference;
  boldness: Level3;
  externalRatingInfluence: Level3;
  externalRatingSources: string[];
  minExternalRating: number | null;
  listViewMode: ViewMode;
  searchViewMode: ViewMode;
  collectionViewMode: ViewMode;
  reducedMotion?: boolean;
  collectionDensity?: 'COMFORTABLE' | 'COMPACT';
  recommendationSectionLayout?: Record<string, unknown> | null;
  onboardingStatus?: OnboardingStatus;
  onboardingCompletedAt?: string | null;
  genrePreferences?: GenrePreferenceDto[];
  streamingProviders?: Array<{ providerId: number; provider?: StreamingProviderDto }>;
  notificationPreferences?: NotificationPreferenceDto[];
  blockedEntities?: BlockedEntityDto[];
}

export interface DiscoveryItemDto extends ContentCardDto {
  tagline?: string | null;
  tmdbPopularity?: number | null;
  /** Porcentagem privada estimada (D2/T4). Exibida apenas com rótulo explícito de estimativa. */
  compatibilityScore?: number | null;
  compatibilityPercent?: number | null;
  isEstimatedCompatibility?: boolean;
}

export interface DiscoveryResponseDto {
  items: DiscoveryItemDto[];
  total?: number;
  canUndo?: boolean;
  isPublicPreview?: boolean;
  suggestions?: string[];
}

export interface DiscoveryQueryParams {
  type?: ContentType;
  genreIds?: number[];
  providerIds?: number[];
  yearFrom?: number;
  yearTo?: number;
  minRating?: number;
  maxAge?: number | 'OFF';
  smart?: boolean;
  limit?: number;
}

export interface SwipeRequestDto {
  contentId: number;
  action: SwipeAction;
}

export interface SwipeResponseDto {
  swipe?: {
    id: string;
    contentId: number;
    action: SwipeAction;
    createdAt: string;
  };
  userContent?: ContentCardDto['userState'];
  promptRating?: boolean;
  swipeId?: string;
  action?: SwipeAction;
  contentId?: number;
  canUndo?: boolean;
  userState?: ContentCardDto['userState'];
}

export interface UndoSwipeResponseDto {
  ok?: boolean;
  undone?: boolean;
  undoneSwipeId?: string;
  swipeId?: string;
  contentId?: number;
  restoredUserContent?: ContentCardDto['userState'];
  item?: DiscoveryItemDto | null;
}

export type LibraryTab = 'watched' | 'wishlist' | 'favorites' | 'rated';
export type LibrarySortBy = 'addedAt' | 'title' | 'rating' | 'popularity' | 'releaseDate' | 'runtime';
export type SortOrder = 'asc' | 'desc';

export interface LibrarySummaryDto {
  counts: {
    watched: number;
    wishlist: number;
    favorites: number;
    rated: number;
    collections: number;
    abandonedSeries: number;
    releaseAlerts: number;
    blocked: number;
  };
  recentSeries: ContentCardDto[];
  recentMovies: ContentCardDto[];
}

export interface LibraryImportRequest {
  source?: 'AUTO' | 'LETTERBOXD' | 'IMDB' | 'TRAKT' | 'TVTIME' | 'NETFLIX' | 'CINEMATCH_BACKUP';
  format?: 'CSV' | 'JSON';
  content: string;
  dryRun?: boolean;
}

export interface LibraryImportPreviewItem {
  title: string;
  year: number | null;
  type: ContentType | null;
  rating: number | null;
  watchedAt: string | null;
  matchedContentId: number | null;
  status: 'matched' | 'unmatched';
}

export interface LibraryImportResponse {
  detectedSource: string;
  parsedCount: number;
  matchedCount: number;
  importedCount: number;
  skippedCount: number;
  dryRun: boolean;
  preview: LibraryImportPreviewItem[];
}

export interface WatchSessionDto {
  id: string;
  contentId: number;
  status: SessionStatus;
  watchedAt: string;
  hasTime: boolean;
  startedAt: string | null;
  endedAt: string | null;
  rating: number | null;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LibraryUserStateDto {
  isWatched: boolean;
  watchedAddedAt: string | null;
  inWishlist: boolean;
  wishlistAddedAt: string | null;
  isFavorite: boolean;
  favoriteAddedAt: string | null;
  liked: boolean | null;
  rating: number | null;
  effectiveRating: number | null;
  sessionAverageRating: number | null;
  note: string | null;
  sessionsCount?: number;
}

export interface LibraryItemDto {
  content: ContentCardDto;
  isWatched: boolean;
  watchedAddedAt: string | null;
  inWishlist: boolean;
  wishlistAddedAt: string | null;
  isFavorite: boolean;
  favoriteAddedAt: string | null;
  liked: boolean | null;
  rating: number | null;
  effectiveRating: number | null;
  sessionAverageRating: number | null;
  note: string | null;
  sessionsCount?: number;
}

export interface LibraryResponseDto {
  items: LibraryItemDto[];
  total: number;
}

export interface ContentCertificationDto {
  country: string;
  certification: string;
  brEquivalentAge: number | null;
}

export interface ContentVideoDto {
  id?: number;
  site: string;
  key: string;
  name: string | null;
  kind: string | null;
  language: string | null;
}

export interface ContentCreditDto {
  id?: number;
  personId: number;
  tmdbId?: number;
  name: string;
  profilePath: string | null;
  role: 'ACTOR' | 'DIRECTOR' | 'CREATOR' | 'WRITER' | 'PRODUCER' | 'OTHER';
  character: string | null;
  castOrder: number | null;
}

export interface ContentProviderAvailabilityDto {
  providerId: number;
  providerName: string;
  logoPath: string | null;
  country: string;
  kind: ProviderKind;
  webUrl?: string | null;
  format?: string | null;
  price?: number | null;
  checkedAt: string;
}

export interface ContentExtendedMetaDto {
  budget: number | null;
  revenue: number | null;
  seriesType: string | null;
  episodeRunTime: number | null;
  totalDurationMinutes: number | null;
  studios: Array<{ id: number; name: string }>;
  networks: Array<{ id: number; name: string }>;
  collection: { id: number; name: string; posterPath: string | null } | null;
  releases: Array<{
    country: string;
    date: string | null;
    type: string;
    certification?: string | null;
  }>;
  mediaSummary: {
    postersCount: number;
    backdropsCount: number;
    samplePosters: string[];
    sampleBackdrops: string[];
  };
  seasonRatings: Record<number, number>;
}

export interface ContentDetailDto extends ContentCardDto {
  imdbId?: string | null;
  traktId?: number | null;
  traktSlug?: string | null;
  traktRating?: number | null;
  traktVotes?: number | null;
  traktWatchers?: number | null;
  originalLanguage?: string | null;
  originCountries?: string[];
  tagline?: string | null;
  tmdbPopularity?: number | null;
  imdbVoteCount?: number | null;
  certifications: ContentCertificationDto[];
  videos: ContentVideoDto[];
  credits: ContentCreditDto[];
  availability: ContentProviderAvailabilityDto[];
  keywords?: Array<{ id: number; name: string }>;
  series?: {
    numberOfSeasons: number | null;
    numberOfEpisodes: number | null;
    inProduction: boolean | null;
    lastAirDate: string | null;
    nextEpisodeAirDate: string | null;
  } | null;
  extendedMeta?: ContentExtendedMetaDto | null;
  sessions: WatchSessionDto[];
  sessionAverageRating: number | null;
  effectiveRating: number | null;
  releaseAlertActive?: boolean;
  userNote?: string | null;
  userState: LibraryUserStateDto | null;
}

// =====================================================================
// Phase 2 — Module 4: Search
// =====================================================================

export type SearchType = 'ALL' | 'MOVIE' | 'SERIES';
export type SearchSort = 'relevance' | 'popularity' | 'rating' | 'releaseDate' | 'title';
export type SeriesTypeFilter =
  | 'SCRIPTED'
  | 'MINISERIES'
  | 'DOCUMENTARY'
  | 'NEWS'
  | 'TALK_SHOW'
  | 'VIDEO';
export type SearchWatchedStateFilter = 'ALL' | 'WATCHED' | 'UNWATCHED';

export interface SearchQueryParams {
  q?: string;
  type?: SearchType;
  genreIds?: number[];
  yearFrom?: number;
  yearTo?: number;
  releaseDateFrom?: string;
  releaseDateTo?: string;
  country?: string;
  language?: string;
  minTmdbRating?: number;
  maxTmdbRating?: number;
  minImdbRating?: number;
  minRuntime?: number;
  maxRuntime?: number;
  studioId?: number;
  networkId?: number;
  seriesType?: SeriesTypeFilter;
  watchedState?: SearchWatchedStateFilter;
  maxBrAge?: number;
  providerIds?: number[];
  availabilityKinds?: ProviderKind[];
  status?: string;
  sort?: SearchSort;
  sortDir?: SortOrder;
  page?: number;
  limit?: number;
  saveHistory?: boolean;
}

export interface SearchPersonSummaryDto {
  id: number;
  tmdbId: number;
  name: string;
  profilePath: string | null;
}

export interface SearchFranchiseSummaryDto {
  id: number;
  tmdbCollectionId: number | null;
  name: string;
}

export interface SearchResponseDto {
  items: ContentCardDto[];
  people: SearchPersonSummaryDto[];
  franchises: SearchFranchiseSummaryDto[];
  total: number;
  page: number;
  limit: number;
}

export interface SearchSuggestionsDto {
  contents: Array<{
    id: number;
    type: ContentType;
    title: string;
    releaseYear: number | null;
    posterPath: string | null;
  }>;
  people: Array<{
    id: number;
    name: string;
    profilePath: string | null;
  }>;
  franchises: Array<{
    id: number;
    name: string;
  }>;
}

export interface SearchHistoryItemDto {
  id: string;
  query: string;
  filters?: Record<string, unknown> | null;
  searchedAt: string;
}

export interface SavedSearchDto {
  id: string;
  name: string;
  query?: string | null;
  filters?: Record<string, unknown> | null;
  createdAt?: string;
}

export interface FavoriteCoverOptionDto {
  contentId: number;
  title: string;
  type: ContentType;
  releaseYear: number | null;
  backdropPath: string | null;
  posterPath: string | null;
  imageUrl: string;
}

export interface PersonCreditDto extends ContentCardDto {
  role?: string;
  character?: string | null;
}

export interface PersonFilmographyEntryDto {
  id: number | null;
  tmdbId: number;
  type: ContentType;
  title: string;
  releaseYear: number | null;
  posterPath: string | null;
  backdropPath?: string | null;
  tmdbRating: number | null;
  tmdbPopularity?: number | null;
  role: string;
  character?: string | null;
  job?: string | null;
  userState: ContentCardDto['userState'];
}

export interface PersonDetailDto {
  id: number;
  tmdbId: number;
  name: string;
  profilePath: string | null;
  biography?: string | null;
  birthday?: string | null;
  placeOfBirth?: string | null;
  knownForDepartment?: string | null;
  credits?: PersonCreditDto[];
  filmography?: ContentCardDto[];
  movies?: PersonFilmographyEntryDto[];
  series?: PersonFilmographyEntryDto[];
}

export interface FranchiseContentEntryDto {
  releaseOrder: number | null;
  chronologicalOrder: number | null;
  kind: string | null;
  content: ContentCardDto;
}

export interface FranchiseDetailDto {
  id: number;
  tmdbCollectionId: number | null;
  name: string;
  contents: Array<FranchiseContentEntryDto | ContentCardDto>;
}

// =====================================================================
// Phase 2 — Module 6: Series, Seasons & Episodes
// =====================================================================

export type SeriesStatus = 'WANT_TO_WATCH' | 'WATCHING' | 'PAUSED' | 'COMPLETED' | 'ABANDONED';
export type SeriesStatusFilter = 'ALL' | SeriesStatus;

export interface SeriesNextEpisodeDto {
  id: number;
  seasonNumber: number;
  episodeNumber: number;
  name: string | null;
  airDate: string | null;
}

export interface SeriesListItemDto {
  content: ContentCardDto;
  status: SeriesStatus;
  statusSource: 'USER' | 'SYSTEM';
  notifyNewEpisodes?: boolean | null;
  lastInteractionAt: string;
  completedAt: string | null;
  abandonedAt: string | null;
  watchedEpisodesCount: number;
  totalAiredEpisodes: number;
  completionPercent: number;
  nextEpisode: SeriesNextEpisodeDto | null;
}

export interface SeriesListResponseDto {
  items: SeriesListItemDto[];
  counts: Record<SeriesStatus, number>;
}

export interface SeriesEpisodeProgressDto {
  id: number;
  episodeNumber: number;
  name: string | null;
  overview: string | null;
  airDate: string | null;
  isAired: boolean;
  runtimeMinutes: number | null;
  stillPath: string | null;
  tmdbRating: number | null;
  spoilerHidden: boolean;
  watched: boolean;
  watchedAt: string | null;
  rating: number | null;
  comment: string | null;
}

export interface SeriesSeasonProgressDto {
  id: number;
  seasonNumber: number;
  name: string | null;
  airDate: string | null;
  episodeCount: number | null;
  posterPath: string | null;
  watchedCount: number;
  totalAiredCount: number;
  userRating: number | null;
  effectiveRating: number | null;
  episodes: SeriesEpisodeProgressDto[];
}

export interface SeriesProgressDto {
  contentId: number;
  title: string;
  userStatus: SeriesStatus | null;
  statusSource: 'USER' | 'SYSTEM' | null;
  notifyNewEpisodes?: boolean | null;
  lastInteractionAt: string | null;
  completedAt: string | null;
  abandonedAt: string | null;
  watchedEpisodesCount: number;
  totalAiredEpisodes: number;
  completionPercent: number;
  nextEpisode: SeriesNextEpisodeDto | null;
  seriesRating: number | null;
  effectiveSeriesRating: number | null;
  strictSpoilerProtection: boolean;
  seasons: SeriesSeasonProgressDto[];
}

// =====================================================================
// Phase 2 — Module 7: Timeline & Diary
// =====================================================================

export type TimelineActivityType =
  | 'MOVIE_WATCHED'
  | 'MOVIE_SESSION'
  | 'EPISODE_WATCHED'
  | 'SEASON_WATCHED'
  | 'SERIES_STATUS_CHANGED'
  | 'RATING_CHANGED'
  | 'WISHLIST_ADDED'
  | 'WISHLIST_REMOVED'
  | 'FAVORITE_ADDED'
  | 'FAVORITE_REMOVED'
  | 'WATCHED_REMOVED'
  | 'COLLECTION_CHANGED'
  | 'COOP_CHOICE'
  | 'OTHER';

export interface TimelineItemDto {
  id: string;
  type: TimelineActivityType | string;
  occurredAt: string;
  hasTime: boolean;
  rating: number | null;
  note: string | null;
  metadata: Record<string, unknown> | null;
  deletedAt: string | null;
  content: ContentCardDto | null;
  episode: {
    id: number;
    episodeNumber: number;
    seasonNumber: number;
    name: string | null;
  } | null;
  sessionId: string | null;
}

export interface TimelineQueryParams {
  q?: string;
  order?: 'desc' | 'asc';
  type?: string;
  contentId?: number;
  dateFrom?: string;
  dateTo?: string;
  includeDeleted?: boolean;
  page?: number;
  limit?: number;
}

export interface TimelineResponseDto {
  items: TimelineItemDto[];
  total: number;
  page: number;
  limit: number;
}

export interface DiaryEntryDto {
  id: string;
  entryDate: string;
  body: string;
  contentId: number | null;
  sessionId: string | null;
  activityId: string | null;
  content: ContentCardDto | null;
  createdAt: string;
  updatedAt: string;
}

export interface DiaryQueryParams {
  q?: string;
  contentId?: number;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
}

export interface DiaryResponseDto {
  items: DiaryEntryDto[];
  total: number;
  page: number;
  limit: number;
}

// =====================================================================
// Phase 3 — Module 5: Collections & Smart Suggestions
// =====================================================================

export type CollectionKind = 'MANUAL' | 'SMART';
export type CollectionCoverMode = 'AUTO' | 'POSTER' | 'CUSTOM';
export type CollectionItemState = 'INCLUDED' | 'EXCLUDED';
export type CollectionItemSource = 'USER' | 'SYSTEM';
export type SmartCollectionInList = 'WATCHED' | 'WISHLIST' | 'FAVORITES' | 'ANY';
export type SmartSuggestionStatus = 'PENDING' | 'ACCEPTED' | 'DISMISSED';

export interface SmartCollectionCriteria {
  type?: ContentType;
  genreIds?: number[];
  minTmdbRating?: number;
  minUserRating?: number;
  yearFrom?: number;
  yearTo?: number;
  inList?: SmartCollectionInList;
  maxBrAge?: number;
  maxRuntimeMinutes?: number;
  onlyMyProviders?: boolean;
  excludeWatched?: boolean;
  [key: string]: unknown;
}

export interface CollectionSummaryDto {
  id: string;
  name: string;
  description: string | null;
  kind: CollectionKind;
  smartCriteria: SmartCollectionCriteria | null;
  coverMode: CollectionCoverMode;
  coverContentId: number | null;
  coverUrl: string | null;
  pinned: boolean;
  sortOrder: number;
  shareToken: string | null;
  itemCount: number;
  previewPosters: string[];
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CollectionItemDto {
  contentId: number;
  state: CollectionItemState;
  source: CollectionItemSource;
  position: number | null;
  addedAt: string;
  content: ContentCardDto;
}

export interface CollectionDetailDto extends CollectionSummaryDto {
  items: CollectionItemDto[];
}

export type PublicContentCardDto = Omit<ContentCardDto, 'userState'>;

export interface SharedCollectionItemDto {
  position: number | null;
  addedAt: string;
  content: PublicContentCardDto;
}

export interface SharedCollectionDto {
  id: string;
  name: string;
  description: string | null;
  kind: CollectionKind;
  coverMode: CollectionCoverMode;
  coverUrl: string | null;
  itemCount: number;
  items: SharedCollectionItemDto[];
}

export interface SmartCollectionSuggestionDto {
  id: string;
  collectionId: string | null;
  name: string;
  criteria: SmartCollectionCriteria;
  preview?: {
    matchedCount?: number;
    added?: Array<{ contentId?: number; id?: number; title?: string; posterPath?: string | null }>;
    removed?: Array<{ contentId?: number; id?: number; title?: string }>;
    itemCount?: number;
    items?: ContentCardDto[];
    posters?: string[];
    description?: string | null;
    [key: string]: unknown;
  } | null;
  status: SmartSuggestionStatus | string;
  createdAt: string;
}

// =====================================================================
// Phase 3 — Module 8: Taste Profile & Recommendations
// =====================================================================

export type TasteProfileKind = 'GENERAL' | 'CLUSTER';
export type RecommendationLevel = 'HIGH' | 'MEDIUM' | 'LOW';
export type RecommendationFeedbackValue = 'RELEVANT' | 'IRRELEVANT';

export interface TasteWeightDto {
  profileId: string;
  dimension: string;
  refKey: string;
  label: string;
  learnedWeight: number;
  manualWeight: number | null;
  effectiveWeight: number;
  updatedAt: string;
}

export interface TasteSnapshotWeightEntry {
  dimension: string;
  refKey: string;
  label?: string;
  learnedWeight?: number;
  manualWeight?: number | null;
  effectiveWeight: number;
}

export interface TasteSnapshotDto {
  id: string;
  takenAt: string;
  weights:
    | TasteSnapshotWeightEntry[]
    | { reason?: string; entries?: TasteSnapshotWeightEntry[]; [key: string]: unknown }
    | Record<string, unknown>;
}

export interface TasteProfileSummaryDto {
  id: string;
  kind: TasteProfileKind;
  name: string;
  isActive: boolean;
  learningSince: string | null;
}

export interface TasteProfileDetailDto extends TasteProfileSummaryDto {
  weights: TasteWeightDto[];
  snapshots: TasteSnapshotDto[];
}

export interface TasteProfilesResponseDto {
  learningEnabled: boolean;
  profiles: TasteProfileSummaryDto[];
  activeProfile: TasteProfileDetailDto | null;
}

export interface RecommendationFactorDetailDto {
  dimension: string;
  label: string;
  impact: number;
  reason: string;
}

export interface RecommendationItemDto {
  id: string;
  section: string;
  rank: number;
  score: number;
  level: RecommendationLevel;
  factors: {
    simple: string;
    detailed: RecommendationFactorDetailDto[];
  };
  flags?: Record<string, unknown> | null;
  feedback?: RecommendationFeedbackValue | null;
  content: ContentCardDto;
}

export interface RecommendationSectionDto {
  key: string;
  title: string;
  items: RecommendationItemDto[];
}

export interface RecommendationsResponseDto {
  batchId: string | null;
  createdAt: string | null;
  smartEnabled: boolean;
  profileUsed: {
    id: string;
    kind: TasteProfileKind;
    name: string;
  } | null;
  sections: RecommendationSectionDto[];
  totalItems: number;
  emptyMessage?: string | null;
}

export interface RecommendationHistoryItemDto {
  batchId: string;
  createdAt: string;
  count: number;
}

// =====================================================================
// Phase 4 — Module 9: Stats, Retrospective & Exports
// =====================================================================

export interface StatsRatingBucketDto {
  rating: number;
  count: number;
}

export interface StatsGenreItemDto {
  genreId: number;
  name: string;
  count: number;
}

export interface StatsDecadeItemDto {
  decade: string;
  count: number;
}

export interface StatsCountryItemDto {
  country: string;
  count: number;
}

export interface StatsPersonItemDto {
  personId: number;
  name: string;
  role: string;
  count: number;
}

export interface StatsMonthlyActivityDto {
  month: string;
  movies: number;
  episodes: number;
  sessions: number;
}

export interface StatsOverviewDto {
  year: number | null;
  availableYears: number[];
  totals: {
    watchedMovies: number;
    watchedSeries: number;
    watchedEpisodes: number;
    wishlistCount: number;
    favoritesCount: number;
    totalSessions: number;
    totalDiaryEntries: number;
    totalWatchMinutes: number;
    completedSeries: number;
  };
  yearTotals: {
    watchedMovies: number;
    watchedSeries: number;
    watchedEpisodes: number;
    totalSessions: number;
    totalWatchMinutes: number;
  };
  ratings: {
    averageEffectiveRating: number | null;
    ratedCount: number;
    distribution: StatsRatingBucketDto[];
  };
  topGenres: StatsGenreItemDto[];
  byDecade: StatsDecadeItemDto[];
  topCountries: StatsCountryItemDto[];
  topPeople: StatsPersonItemDto[];
  monthlyActivity: StatsMonthlyActivityDto[];
  streakDays: { current: number; longest: number };
  seriesCompletionRate: number;
}

// =====================================================================
// Phase 4 — Module 10: Modo Coop Realtime
// =====================================================================

export type CoopRoomStatus = 'OPEN' | 'CLOSED';
export type CoopRoundStatus = 'ACTIVE' | 'FINISHED';
export type CoopChoiceMethod = 'RANDOM' | 'MANUAL';

export interface CoopRoundFiltersDto {
  type?: 'ALL' | 'MOVIE' | 'SERIES';
  genreIds?: number[];
  yearFrom?: number;
  yearTo?: number;
  maxBrAge?: number;
  excludeWatched?: boolean;
  limit?: number;
}

export interface CoopParticipantDto {
  id: string;
  userId: string;
  alias: string | null;
  displayName: string | null;
  joinedAt: string;
  leftAt: string | null;
  isOwner: boolean;
}

export interface CoopDeckItemDto {
  contentId?: number;
  position: number;
  voted?: boolean | null;
  likeCount?: number;
  matchedAt: string | null;
  content: ContentCardDto;
}

export interface CoopMatchDto {
  contentId: number;
  likeCount: number;
  matchedAt: string;
  content: ContentCardDto;
}

export interface CoopRoundDto {
  id: string;
  number: number;
  status: CoopRoundStatus;
  endReason: string | null;
  participantCount: number;
  requiredVotes: number;
  targetMatches: number;
  matchCount: number;
  filters?: CoopRoundFiltersDto | null;
  chosenContentId: number | null;
  chosenContent?: ContentCardDto | null;
  chosenMethod: CoopChoiceMethod | null;
  chosenAt: string | null;
  startedAt: string;
  endedAt: string | null;
  deck?: CoopDeckItemDto[];
  matches: CoopMatchDto[];
  myVotesCount?: number;
}

export interface CoopRoomSummaryDto {
  id: string;
  code: string;
  status: CoopRoomStatus;
  ownerId: string | null;
  inviteExpiresAt: string | null;
  createdAt: string;
  closedAt: string | null;
  participantCount?: number;
  activeParticipantsCount?: number;
  activeRoundNumber?: number | null;
  activeRound?: {
    id: string;
    number: number;
    matchCount: number;
    targetMatches: number;
  } | null;
  isOwner?: boolean;
}

export interface CoopRoomDetailDto {
  id: string;
  code: string;
  status: CoopRoomStatus;
  ownerId: string;
  inviteExpiresAt: string | null;
  createdAt: string;
  closedAt: string | null;
  myParticipantId: string | null;
  participants: CoopParticipantDto[];
  activeRound: CoopRoundDto | null;
  recentRounds: CoopRoundDto[];
}

export interface CoopVoteResponseDto {
  vote: { contentId: number; liked: boolean } | unknown;
  matchCreated: boolean;
  roundStatus: CoopRoundStatus;
  endReason: string | null;
  matchCount: number;
}

// =====================================================================
// Phase 4 — Module 11: Notifications & Release Alerts
// =====================================================================

export interface NotificationDto {
  id: string;
  category: NotificationCategory;
  title: string;
  body: string;
  contentId: number | null;
  link: string | null;
  dedupeKey: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationsListResponseDto {
  items: NotificationDto[];
  unreadCount: number;
  total: number;
  page: number;
  limit: number;
}

export interface ReleaseAlertItemDto {
  contentId: number;
  createdAt: string;
  content: ContentCardDto;
}

// =====================================================================
// Phase 4 — Module 12: Wishlist Draw
// =====================================================================

export interface WishlistDrawQueryParams {
  type?: 'ALL' | ContentType;
  genreIds?: number[];
  providerIds?: number[];
  maxBrAge?: number;
  maxRuntimeMinutes?: number;
}

export interface WishlistDrawResponseDto {
  item: ContentCardDto | null;
  totalCandidates: number;
}

// =====================================================================
// Trends, Release Calendar & Trakt Integration
// =====================================================================

export type TrendSource = 'TMDB' | 'TRAKT';
export type TrendsCategory =
  | 'ALL'
  | 'TRENDING'
  | 'POPULAR'
  | 'ANTICIPATED'
  | 'NOW_PLAYING'
  | 'COMMUNITY_LISTS';

export interface TrendContentItemDto extends ContentCardDto {
  sources: TrendSource[];
  traktWatchers: number | null;
  traktListCount: number | null;
  traktRating: number | null;
  traktVotes: number | null;
  tmdbPopularity: number | null;
  releaseDate: string | null;
}

export interface TrendsSectionDto {
  title: string;
  description: string;
  items: TrendContentItemDto[];
}

export interface CommunityListDto {
  traktListId: number;
  slug: string;
  name: string;
  description: string | null;
  likes: number;
  itemCount: number;
  username: string | null;
  sampleItems: ContentCardDto[];
}

export interface TrendsResponseDto {
  cachedAt: string;
  sourcesStatus: {
    tmdb: boolean;
    trakt: boolean;
  };
  sections: {
    trending: TrendsSectionDto;
    popular: TrendsSectionDto;
    anticipated: TrendsSectionDto;
    nowPlaying: TrendsSectionDto;
  };
  communityLists: CommunityListDto[];
}

export type CalendarPeriod = 'WEEK' | 'MONTH' | 'QUARTER' | 'RECENT' | 'UPCOMING' | 'ALL';
export type CalendarEntryKind =
  | 'MOVIE_RELEASE'
  | 'SERIES_PREMIERE'
  | 'SEASON_RETURN'
  | 'EPISODE_AIR';

export interface CalendarEntryDto {
  key: string;
  contentId: number;
  type: ContentType;
  title: string;
  posterPath: string | null;
  backdropPath: string | null;
  effectiveBrAge: number | null;
  entryKind: CalendarEntryKind;
  releaseDate: string | null;
  dateConfirmed: boolean;
  daysUntil: number | null;
  isImminent: boolean;
  isTracked: boolean;
  releaseAlertActive: boolean;
  episodeInfo: string | null;
  traktListCount: number | null;
  tmdbPopularity: number | null;
  hasBrStreaming: boolean;
  streamingNote: string;
}

export interface CalendarResponseDto {
  cachedAt: string;
  period: CalendarPeriod;
  items: CalendarEntryDto[];
  tbaItems: CalendarEntryDto[];
  trackingSummary: {
    trackedCount: number;
    globalMovieReleasesEnabled: boolean;
    globalSeriesReleasesEnabled: boolean;
    compatibilityApplied?: boolean;
    hasProfilePreferences?: boolean;
  };
  streamingDisclaimer: string;
}

export interface UpcomingEpisodeDto {
  episodeId: number;
  seriesId: number;
  seriesTitle: string;
  posterPath: string | null;
  backdropPath: string | null;
  seasonNumber: number;
  episodeNumber: number;
  episodeName: string | null;
  overview: string | null;
  airDate: string;
  daysUntil: number;
  watched: boolean;
}

export interface PublicSeriesSeasonsDto {
  contentId: number;
  seasons: Array<{
    id: number;
    seasonNumber: number;
    name: string | null;
    airDate: string | null;
    episodeCount: number | null;
    posterPath: string | null;
    episodes: Array<{
      id: number;
      episodeNumber: number;
      name: string | null;
      overview: string | null;
      airDate: string | null;
      isAired: boolean;
      runtimeMinutes: number | null;
      stillPath: string | null;
      tmdbRating: number | null;
      watched: boolean;
    }>;
  }>;
}

export type ResetUserDataScope = 'HISTORY' | 'WISHLIST' | 'COLLECTIONS' | 'ALL';

export interface UserExportItemDto {
  id: string;
  kind: 'MY_LIST' | 'HISTORY_DIARY' | 'FULL_ACCOUNT' | 'RETROSPECTIVE';
  format: 'CSV' | 'JSON' | 'PDF' | 'PNG';
  status: string;
  createdAt: string;
  completedAt: string | null;
}

export interface TraktConnectionStatusDto {
  apiConfigured: boolean;
  oauthConfigured: boolean;
  redirectUri: string | null;
  connected: boolean;
  traktUsername: string | null;
  traktSlug: string | null;
  lastSyncedAt: string | null;
}
