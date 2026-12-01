import type { CoopRoundEndReason } from '@cinematch/database';
import { createHash, randomInt } from 'node:crypto';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(length = 8): string {
  let code = '';
  for (let i = 0; i < length; i += 1) {
    code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

/**
 * RF157: requiredVotes = ceil(0.75 * n) = floor((3n + 3) / 4)
 */
export function computeRequiredVotes(participantCount: number): number {
  if (!Number.isInteger(participantCount) || participantCount < 2) {
    throw new Error('Uma rodada Coop requer pelo menos 2 participantes.');
  }
  return Math.floor((3 * participantCount + 3) / 4);
}

/**
 * N7: Computes the tightest (minimum) BR age limit across non-null limits.
 */
export function computeTightestBrAge(ages: Array<number | null | undefined>): number | null {
  const valid = ages.filter((a): a is number => typeof a === 'number' && Number.isFinite(a));
  if (valid.length === 0) {
    return null;
  }
  return Math.min(...valid);
}

export interface RoundEndEvaluationInput {
  matchCount: number;
  targetMatches: number;
  roomStatus: 'OPEN' | 'CLOSED';
  activeParticipantIds: string[];
  requiredVotes: number;
  unmatchedContents: Array<{
    contentId: number;
    likeCount: number;
    votedParticipantIds: Iterable<string>;
  }>;
}

/**
 * Rev 6.2 Canonical End-Reason Priority:
 * TARGET_REACHED -> ROOM_CLOSED -> INSUFFICIENT_PARTICIPANTS -> viability -> CATALOG_EXHAUSTED / QUORUM_UNREACHABLE
 */
export function evaluateRoundEndReason(
  input: RoundEndEvaluationInput,
): CoopRoundEndReason | null {
  if (input.matchCount >= input.targetMatches) {
    return 'TARGET_REACHED';
  }
  if (input.roomStatus === 'CLOSED') {
    return 'ROOM_CLOSED';
  }

  const activeIds = new Set(input.activeParticipantIds);
  if (activeIds.size < 2) {
    return 'INSUFFICIENT_PARTICIPANTS';
  }

  let totalActiveUnvotedPairs = 0;
  let hasViableContent = false;

  for (const content of input.unmatchedContents) {
    const votedSet =
      content.votedParticipantIds instanceof Set
        ? content.votedParticipantIds
        : new Set(content.votedParticipantIds);

    let activeUnvoted = 0;
    for (const participantId of activeIds) {
      if (!votedSet.has(participantId)) {
        activeUnvoted += 1;
      }
    }

    totalActiveUnvotedPairs += activeUnvoted;
    if (content.likeCount + activeUnvoted >= input.requiredVotes) {
      hasViableContent = true;
    }
  }

  if (hasViableContent) {
    return null;
  }

  return totalActiveUnvotedPairs === 0 ? 'CATALOG_EXHAUSTED' : 'QUORUM_UNREACHABLE';
}

/**
 * RF154 / RF166: Deterministic per-participant deck ordering seeded by (roundId, participantId, contentId).
 */
export function orderDeckForParticipant<T extends { contentId: number; position: number }>(
  roundId: string,
  participantId: string,
  items: T[],
): T[] {
  return [...items]
    .map((item) => ({
      item,
      hashKey: createHash('sha256')
        .update(`${roundId}:${participantId}:${item.contentId}`)
        .digest('hex'),
    }))
    .sort((a, b) => a.hashKey.localeCompare(b.hashKey) || a.item.position - b.item.position)
    .map((entry) => entry.item);
}
