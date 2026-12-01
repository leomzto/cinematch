import {
  computeRequiredVotes,
  computeTightestBrAge,
  evaluateRoundEndReason,
  generateRoomCode,
  orderDeckForParticipant,
} from './coop.rules';

describe('Coop rules (Module 10 - Rev 6.2)', () => {
  it('computes requiredVotes as ceil(0.75 * n) = floor((3n + 3) / 4)', () => {
    expect(computeRequiredVotes(2)).toBe(2);
    expect(computeRequiredVotes(3)).toBe(3);
    expect(computeRequiredVotes(4)).toBe(3);
    expect(computeRequiredVotes(5)).toBe(4);
    expect(computeRequiredVotes(6)).toBe(5);
    expect(() => computeRequiredVotes(1)).toThrow();
  });

  it('enforces exact end-reason priority: TARGET_REACHED > ROOM_CLOSED > INSUFFICIENT_PARTICIPANTS > viability', () => {
    // TARGET_REACHED wins even when room is CLOSED and < 2 participants
    expect(
      evaluateRoundEndReason({
        matchCount: 3,
        targetMatches: 3,
        roomStatus: 'CLOSED',
        activeParticipantIds: ['p1'],
        requiredVotes: 2,
        unmatchedContents: [],
      }),
    ).toBe('TARGET_REACHED');

    // ROOM_CLOSED wins over INSUFFICIENT_PARTICIPANTS when matchCount < targetMatches
    expect(
      evaluateRoundEndReason({
        matchCount: 1,
        targetMatches: 3,
        roomStatus: 'CLOSED',
        activeParticipantIds: ['p1'],
        requiredVotes: 2,
        unmatchedContents: [],
      }),
    ).toBe('ROOM_CLOSED');

    // INSUFFICIENT_PARTICIPANTS when < 2 active participants
    expect(
      evaluateRoundEndReason({
        matchCount: 0,
        targetMatches: 3,
        roomStatus: 'OPEN',
        activeParticipantIds: ['p1'],
        requiredVotes: 2,
        unmatchedContents: [
          { contentId: 10, likeCount: 1, votedParticipantIds: ['p1'] },
        ],
      }),
    ).toBe('INSUFFICIENT_PARTICIPANTS');

    // Viable content keeps round ACTIVE (null)
    expect(
      evaluateRoundEndReason({
        matchCount: 0,
        targetMatches: 3,
        roomStatus: 'OPEN',
        activeParticipantIds: ['p1', 'p2', 'p3'],
        requiredVotes: 3,
        unmatchedContents: [
          { contentId: 10, likeCount: 1, votedParticipantIds: ['p1'] }, // 1 + 2 = 3 >= 3
        ],
      }),
    ).toBeNull();

    // Unviable content WITH unvoted pairs -> QUORUM_UNREACHABLE
    expect(
      evaluateRoundEndReason({
        matchCount: 0,
        targetMatches: 3,
        roomStatus: 'OPEN',
        activeParticipantIds: ['p1', 'p2', 'p3'],
        requiredVotes: 3,
        unmatchedContents: [
          // p1 voted false, p2/p3 haven't voted: likeCount 0 + activeUnvoted 2 = 2 < 3
          { contentId: 10, likeCount: 0, votedParticipantIds: ['p1'] },
        ],
      }),
    ).toBe('QUORUM_UNREACHABLE');

    // Unviable content with ZERO unvoted pairs -> CATALOG_EXHAUSTED
    expect(
      evaluateRoundEndReason({
        matchCount: 0,
        targetMatches: 3,
        roomStatus: 'OPEN',
        activeParticipantIds: ['p1', 'p2'],
        requiredVotes: 2,
        unmatchedContents: [
          { contentId: 10, likeCount: 1, votedParticipantIds: ['p1', 'p2'] },
        ],
      }),
    ).toBe('CATALOG_EXHAUSTED');
  });

  it('orders deck deterministically per (roundId, participantId) and preserves all items', () => {
    const items = [
      { contentId: 101, position: 0 },
      { contentId: 102, position: 1 },
      { contentId: 103, position: 2 },
      { contentId: 104, position: 3 },
      { contentId: 105, position: 4 },
    ];

    const orderA1 = orderDeckForParticipant('round-1', 'part-a', items);
    const orderA2 = orderDeckForParticipant('round-1', 'part-a', items);
    const orderB = orderDeckForParticipant('round-1', 'part-b', items);

    expect(orderA1).toEqual(orderA2);
    expect(orderA1.map((i) => i.contentId).sort()).toEqual([101, 102, 103, 104, 105]);
    expect(orderB.map((i) => i.contentId).sort()).toEqual([101, 102, 103, 104, 105]);
  });

  it('computes tightest conservative BR age limit and valid 8-char room codes', () => {
    expect(computeTightestBrAge([null, undefined])).toBeNull();
    expect(computeTightestBrAge([16, null, 12, 18])).toBe(12);
    expect(computeTightestBrAge([14, 0])).toBe(0);

    const code = generateRoomCode();
    expect(code).toMatch(/^[A-Z0-9]{8}$/);
  });
});
