import { apiRequest } from './api';

export const ACTIVE_PROFILE_STORAGE_KEY = 'claquet:active-profile-id';

export interface HouseholdProfileDto {
  id: string;
  name: string;
  avatarKey?: string;
  isKids: boolean;
  maxBrAge: number | null;
  hasPin: boolean;
  isDefault: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface SocialUserSummaryDto {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
}

export interface TitleReviewDto {
  id: string;
  userId?: string;
  contentId?: number;
  username?: string;
  rating: number | null;
  body: string;
  hasSpoiler: boolean;
  createdAt: string;
  updatedAt?: string;
  user?: SocialUserSummaryDto;
}

export interface TitleReviewsResponse {
  summary: {
    count: number;
    averageRating: number | null;
  };
  viewerHasWatched: boolean;
  items: TitleReviewDto[];
}

export interface SocialFeedItemDto {
  id: string;
  kind: 'review' | 'activity';
  activityType: string;
  createdAt: string;
  user: SocialUserSummaryDto;
  content: {
    id: number;
    type: string;
    title: string;
    posterPath: string | null;
    releaseYear: number | null;
  } | null;
  rating: number | null;
  text: string | null;
  hasSpoiler: boolean;
}

export interface CinePartyStateDto {
  code: string;
  hostUserId?: string;
  contentId?: number;
  seasonNumber?: number | null;
  episodeNumber?: number | null;
  isPlaying: boolean;
  positionSeconds: number;
  lastReaction: string | null;
  updatedAt: string;
  expiresAt?: string;
}

export function getActiveHouseholdProfileId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(ACTIVE_PROFILE_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setActiveHouseholdProfileId(profileId: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (profileId) {
      window.localStorage.setItem(ACTIVE_PROFILE_STORAGE_KEY, profileId);
    } else {
      window.localStorage.removeItem(ACTIVE_PROFILE_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export async function listHouseholdProfiles(): Promise<HouseholdProfileDto[]> {
  return apiRequest<HouseholdProfileDto[]>('/social/profiles');
}

export async function createHouseholdProfile(payload: {
  name: string;
  avatarKey?: string;
  isKids?: boolean;
  maxBrAge?: number | null;
  pin?: string | null;
}): Promise<HouseholdProfileDto> {
  return apiRequest<HouseholdProfileDto>('/social/profiles', {
    method: 'POST',
    body: payload,
  });
}

export async function updateHouseholdProfile(
  profileId: string,
  payload: {
    name?: string;
    avatarKey?: string;
    isKids?: boolean;
    maxBrAge?: number | null;
    pin?: string | null;
    isDefault?: boolean;
  },
): Promise<HouseholdProfileDto> {
  return apiRequest<HouseholdProfileDto>(`/social/profiles/${encodeURIComponent(profileId)}`, {
    method: 'PATCH',
    body: payload,
  });
}

export async function deleteHouseholdProfile(
  profileId: string,
): Promise<{ deleted: boolean; id: string }> {
  return apiRequest<{ deleted: boolean; id: string }>(
    `/social/profiles/${encodeURIComponent(profileId)}`,
    { method: 'DELETE' },
  );
}

export async function verifyHouseholdProfilePin(
  profileId: string,
  pin: string,
): Promise<{ valid?: boolean; ok?: boolean }> {
  return apiRequest<{ valid?: boolean; ok?: boolean }>(
    `/social/profiles/${encodeURIComponent(profileId)}/verify-pin`,
    {
      method: 'POST',
      body: { pin },
    },
  );
}

export async function followUserByUsername(
  username: string,
): Promise<{ following: boolean; username: string }> {
  return apiRequest<{ following: boolean; username: string }>(
    `/social/follow/${encodeURIComponent(username)}`,
    { method: 'POST' },
  );
}

export async function unfollowUserByUsername(
  username: string,
): Promise<{ following: boolean; username: string }> {
  return apiRequest<{ following: boolean; username: string }>(
    `/social/follow/${encodeURIComponent(username)}`,
    { method: 'DELETE' },
  );
}

export async function getSocialFeed(
  limit = 20,
): Promise<{ items: SocialFeedItemDto[] }> {
  return apiRequest<{ items: SocialFeedItemDto[] }>(
    `/social/feed?limit=${encodeURIComponent(String(limit))}`,
  );
}

export async function getTitleReviews(
  contentId: number,
): Promise<TitleReviewsResponse> {
  return apiRequest<TitleReviewsResponse>(`/social/reviews/${contentId}`);
}

export async function upsertTitleReview(
  contentId: number,
  payload: { rating?: number | null; body: string; hasSpoiler?: boolean },
): Promise<TitleReviewDto> {
  return apiRequest<TitleReviewDto>(`/social/reviews/${contentId}`, {
    method: 'POST',
    body: payload,
  });
}

export async function createCinePartySession(payload: {
  contentId: number;
  seasonNumber?: number | null;
  episodeNumber?: number | null;
}): Promise<CinePartyStateDto> {
  return apiRequest<CinePartyStateDto>('/social/cineparty', {
    method: 'POST',
    body: payload,
  });
}

export async function getCinePartyState(
  code: string,
): Promise<CinePartyStateDto> {
  return apiRequest<CinePartyStateDto>(
    `/social/cineparty/${encodeURIComponent(code)}`,
  );
}

export async function updateCinePartyState(
  code: string,
  payload: {
    isPlaying?: boolean;
    positionSeconds?: number;
    lastReaction?: string | null;
  },
): Promise<CinePartyStateDto> {
  return apiRequest<CinePartyStateDto>(
    `/social/cineparty/${encodeURIComponent(code)}/state`,
    {
      method: 'PATCH',
      body: payload,
    },
  );
}
