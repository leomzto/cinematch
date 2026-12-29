import { BadRequestException, NotFoundException } from '@nestjs/common';
import { SocialService } from './social.service';

function createPrismaMock() {
  return {
    user: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
    },
    householdProfile: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      delete: jest.fn(),
    },
    userFollow: {
      upsert: jest.fn(),
      deleteMany: jest.fn(),
      findMany: jest.fn(),
    },
    titleReview: {
      findMany: jest.fn(),
      upsert: jest.fn(),
    },
    activity: {
      findMany: jest.fn(),
    },
    userContent: {
      findUnique: jest.fn(),
    },
    watchSession: {
      findFirst: jest.fn(),
    },
    content: {
      findUnique: jest.fn(),
    },
    cinePartySession: {
      create: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
  };
}

describe('SocialService', () => {
  it('auto-creates 1 default household profile when user has none', async () => {
    const prisma = createPrismaMock();
    const now = new Date();
    prisma.householdProfile.findMany.mockResolvedValueOnce([]);
    prisma.user.findUnique.mockResolvedValueOnce({
      displayName: 'Ana',
      username: 'ana',
    });
    prisma.householdProfile.create.mockResolvedValueOnce({
      id: 'prof-1',
      userId: 'user-1',
      name: 'Ana',
      avatarKey: 'classic',
      isKids: false,
      maxBrAge: null,
      pinHash: null,
      isDefault: true,
      createdAt: now,
      updatedAt: now,
    });

    const service = new SocialService(prisma as never);
    const profiles = await service.listProfiles('user-1');

    expect(profiles).toHaveLength(1);
    expect(profiles[0]).toMatchObject({
      id: 'prof-1',
      name: 'Ana',
      isDefault: true,
      hasPin: false,
    });
    expect(prisma.householdProfile.create).toHaveBeenCalledTimes(1);
  });

  it('enforces max 4 profiles and prevents deleting the last profile', async () => {
    const prisma = createPrismaMock();
    prisma.householdProfile.count.mockResolvedValueOnce(4);

    const service = new SocialService(prisma as never);
    await expect(
      service.createProfile('user-1', { name: 'Quinto' }),
    ).rejects.toThrow(BadRequestException);

    prisma.householdProfile.findMany.mockResolvedValueOnce([
      { id: 'prof-1', userId: 'user-1', isDefault: true },
    ]);
    await expect(
      service.deleteProfile('user-1', 'prof-1'),
    ).rejects.toThrow(BadRequestException);
  });

  it('hashes and verifies 4-digit PIN using scrypt + timingSafeEqual', async () => {
    const prisma = createPrismaMock();
    const now = new Date();
    let storedPinHash: string | null = null;

    prisma.householdProfile.count.mockResolvedValueOnce(1);
    prisma.householdProfile.create.mockImplementationOnce(async ({ data }) => {
      storedPinHash = data.pinHash;
      return {
        id: 'prof-kids',
        userId: 'user-1',
        name: data.name,
        avatarKey: data.avatarKey,
        isKids: data.isKids,
        maxBrAge: data.maxBrAge,
        pinHash: data.pinHash,
        isDefault: false,
        createdAt: now,
        updatedAt: now,
      };
    });

    const service = new SocialService(prisma as never);
    const created = await service.createProfile('user-1', {
      name: 'Kids',
      isKids: true,
      maxBrAge: 10,
      pin: '1234',
    });

    expect(created.hasPin).toBe(true);
    expect(storedPinHash).toContain(':');

    prisma.householdProfile.findFirst.mockResolvedValue({
      id: 'prof-kids',
      userId: 'user-1',
      pinHash: storedPinHash,
    });

    await expect(
      service.verifyProfilePin('user-1', 'prof-kids', '1234'),
    ).resolves.toEqual({ valid: true, ok: true });
    await expect(
      service.verifyProfilePin('user-1', 'prof-kids', '9999'),
    ).resolves.toEqual({ valid: false, ok: false });
  });

  it('returns title reviews summary and viewerHasWatched for anti-spoiler gating', async () => {
    const prisma = createPrismaMock();
    const now = new Date();
    prisma.titleReview.findMany.mockResolvedValueOnce([
      {
        id: 'rev-1',
        userId: 'u2',
        contentId: 42,
        rating: 5,
        body: 'Final surpreendente!',
        hasSpoiler: true,
        createdAt: now,
        updatedAt: now,
        user: { id: 'u2', username: 'leo', displayName: 'Leo', avatarUrl: null },
      },
      {
        id: 'rev-2',
        userId: 'u3',
        contentId: 42,
        rating: 4,
        body: 'Muito bom.',
        hasSpoiler: false,
        createdAt: now,
        updatedAt: now,
        user: { id: 'u3', username: 'bia', displayName: 'Bia', avatarUrl: null },
      },
    ]);
    prisma.userContent.findUnique.mockResolvedValueOnce({ isWatched: false });
    prisma.watchSession.findFirst.mockResolvedValueOnce(null);

    const service = new SocialService(prisma as never);
    const res = await service.getTitleReviews(42, 'u1');

    expect(res.summary).toEqual({ count: 2, averageRating: 4.5 });
    expect(res.viewerHasWatched).toBe(false);
    expect(res.items[0]?.hasSpoiler).toBe(true);
  });

  it('creates, reads, updates, and rejects expired CineParty sessions', async () => {
    const prisma = createPrismaMock();
    const now = new Date();
    const future = new Date(Date.now() + 60_000);
    const past = new Date(Date.now() - 60_000);

    prisma.content.findUnique.mockResolvedValueOnce({ id: 99 });
    prisma.cinePartySession.create.mockImplementationOnce(async ({ data }) => ({
      ...data,
      lastReaction: null,
      updatedAt: now,
    }));

    const service = new SocialService(prisma as never);
    const created = await service.createCineParty('u1', { contentId: 99 });
    expect(created.code).toHaveLength(8);
    expect(created.contentId).toBe(99);

    prisma.cinePartySession.findUnique.mockResolvedValueOnce({
      code: created.code,
      hostUserId: 'u1',
      contentId: 99,
      seasonNumber: null,
      episodeNumber: null,
      isPlaying: false,
      positionSeconds: 0,
      lastReaction: null,
      updatedAt: now,
      expiresAt: future,
    });
    prisma.cinePartySession.update.mockResolvedValueOnce({
      code: created.code,
      hostUserId: 'u1',
      contentId: 99,
      seasonNumber: null,
      episodeNumber: null,
      isPlaying: true,
      positionSeconds: 120.5,
      lastReaction: '🔥',
      updatedAt: now,
      expiresAt: future,
    });

    const updated = await service.updateCinePartyState('u1', created.code, {
      isPlaying: true,
      positionSeconds: 120.5,
      lastReaction: '🔥',
    });
    expect(updated.isPlaying).toBe(true);
    expect(updated.positionSeconds).toBe(120.5);
    expect(updated.lastReaction).toBe('🔥');

    prisma.cinePartySession.findUnique.mockResolvedValueOnce({
      code: 'EXPIRED1',
      expiresAt: past,
    });
    await expect(service.getCineParty('EXPIRED1')).rejects.toThrow(
      NotFoundException,
    );
  });
});
