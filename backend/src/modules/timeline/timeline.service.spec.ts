import type { PrismaService } from '../../prisma/prisma.service';
import { TimelineService } from './timeline.service';
import { timelineQuerySchema } from './timeline.dto';

describe('TimelineService', () => {
  it('filters Activity.metadata by platform when platform query param is provided', async () => {
    const countSpy = jest.fn().mockResolvedValue(1);
    const findManySpy = jest.fn().mockResolvedValue([
      {
        id: 'act-tv-1',
        type: 'EPISODE_WATCHED',
        occurredAt: new Date('2026-12-20T20:00:00.000Z'),
        hasTime: true,
        rating: null,
        note: null,
        metadata: { platform: 'Android TV' },
        deletedAt: null,
        contentId: null,
        episode: null,
        sessionId: 'sess-1',
      },
    ]);

    const prismaMock = {
      activity: {
        count: countSpy,
        findMany: findManySpy,
      },
      userSettings: {
        findUnique: jest.fn().mockResolvedValue({ languageContent: 'pt-BR' }),
      },
      content: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    } as unknown as PrismaService;

    const service = new TimelineService(prismaMock);
    const parsedQuery = timelineQuerySchema.parse({ platform: 'Android TV' });
    const result = await service.listTimeline('user-1', parsedQuery);

    expect(countSpy).toHaveBeenCalledWith({
      where: expect.objectContaining({
        userId: 'user-1',
        deletedAt: null,
        metadata: {
          path: ['platform'],
          equals: 'Android TV',
        },
      }),
    });
    expect(findManySpy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          metadata: {
            path: ['platform'],
            equals: 'Android TV',
          },
        }),
      }),
    );
    expect(result.items).toHaveLength(1);
    expect(result.items[0].metadata).toEqual({ platform: 'Android TV' });
  });
});
