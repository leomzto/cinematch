import { apiRequest } from '@/lib/api';
import type {
  CoopDeckItemDto,
  CoopRoomDetailDto,
  CoopRoomSummaryDto,
  CoopRoundStatus,
} from '@/lib/types';

export interface CoopRoomAutoCloseFields {
  autoCloseAt?: string | null;
  serverNow?: string;
}

export type CoopRoomSummaryWithAutoClose = CoopRoomSummaryDto & CoopRoomAutoCloseFields;
export type CoopRoomDetailWithAutoClose = CoopRoomDetailDto & CoopRoomAutoCloseFields;

export interface CoopSkipResponseDto {
  vote: {
    roundId: string;
    participantId: string;
    contentId: number;
    liked: boolean;
    action: 'LIKE' | 'DISLIKE' | 'SKIP';
    votedAt: string;
  };
  alreadyVoted: boolean;
  replacement: CoopDeckItemDto | null;
  matchCreated: boolean;
  roundStatus: CoopRoundStatus;
  endReason: string | null;
  matchCount: number;
}

export async function skipCoopRound(
  code: string,
  roundId: string,
  payload: { contentId: number },
): Promise<CoopSkipResponseDto> {
  return apiRequest<CoopSkipResponseDto>(
    `/coop/rooms/${encodeURIComponent(code)}/rounds/${encodeURIComponent(roundId)}/skip`,
    {
      method: 'POST',
      body: payload,
    },
  );
}

/**
 * Formats remaining time until autoCloseAt as MM:SS, compensating for server clock offset.
 */
export function computeRemainingAutoCloseMs(
  autoCloseAt: string | null | undefined,
  serverClockOffsetMs = 0,
  nowMs = Date.now(),
): number | null {
  if (!autoCloseAt) return null;
  const targetMs = Date.parse(autoCloseAt);
  if (!Number.isFinite(targetMs)) return null;
  return Math.max(0, targetMs - (nowMs + serverClockOffsetMs));
}

export function formatCountdownMmSs(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}
