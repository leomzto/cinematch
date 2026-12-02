import type { PrismaService } from '../../prisma/prisma.service';
import { updateSettingsSchema } from './settings.dto';
import { SettingsService } from './settings.service';

describe('SettingsService & DTO (onboarding)', () => {
  it('aceita onboardingStatus válido em updateSettingsSchema e rejeita inválido', () => {
    expect(updateSettingsSchema.safeParse({ onboardingStatus: 'COMPLETED' }).success).toBe(true);
    expect(updateSettingsSchema.safeParse({ onboardingStatus: 'SKIPPED' }).success).toBe(true);
    expect(updateSettingsSchema.safeParse({ onboardingStatus: 'PENDING' }).success).toBe(true);
    expect(updateSettingsSchema.safeParse({ onboardingStatus: 'UNKNOWN' }).success).toBe(false);
  });

  it('expõe onboardingStatus e onboardingCompletedAt em getSettings', async () => {
    const completedAt = new Date('2026-01-10T12:00:00.000Z');
    const prisma = {
      userSettings: {
        upsert: jest.fn().mockResolvedValue({
          userId: 'u1',
          onboardingStatus: 'COMPLETED',
          onboardingCompletedAt: completedAt,
        }),
      },
      userGenrePreference: { findMany: jest.fn().mockResolvedValue([]) },
      userStreamingProvider: { findMany: jest.fn().mockResolvedValue([]) },
      notificationPreference: { findMany: jest.fn().mockResolvedValue([]) },
      blockedEntity: { findMany: jest.fn().mockResolvedValue([]) },
    } as unknown as PrismaService;

    const service = new SettingsService(prisma);
    const result = await service.getSettings('u1');

    expect(result.settings.onboardingStatus).toBe('COMPLETED');
    expect(result.settings.onboardingCompletedAt).toEqual(completedAt);
  });

  it('grava onboardingCompletedAt ao atualizar onboardingStatus para COMPLETED ou SKIPPED', async () => {
    const upsert = jest.fn().mockImplementation(async ({ update }) => ({
      userId: 'u1',
      ...update,
    }));
    const prisma = {
      userSettings: { upsert },
    } as unknown as PrismaService;

    const service = new SettingsService(prisma);

    const completed = await service.updateSettings('u1', { onboardingStatus: 'COMPLETED' });
    expect(completed.onboardingStatus).toBe('COMPLETED');
    expect(completed.onboardingCompletedAt).toBeInstanceOf(Date);

    const skipped = await service.updateSettings('u1', { onboardingStatus: 'SKIPPED' });
    expect(skipped.onboardingStatus).toBe('SKIPPED');
    expect(skipped.onboardingCompletedAt).toBeInstanceOf(Date);

    const resetPending = await service.updateSettings('u1', { onboardingStatus: 'PENDING' });
    expect(resetPending.onboardingStatus).toBe('PENDING');
    expect(resetPending.onboardingCompletedAt).toBeNull();
  });

  it('valida e persiste reducedMotion e collectionDensity em updateSettings', async () => {
    expect(
      updateSettingsSchema.safeParse({
        reducedMotion: true,
        collectionDensity: 'COMPACT',
      }).success,
    ).toBe(true);
    expect(
      updateSettingsSchema.safeParse({
        collectionDensity: 'GIANT',
      }).success,
    ).toBe(false);

    const upsert = jest.fn().mockImplementation(async ({ update }) => ({
      userId: 'u1',
      ...update,
    }));
    const service = new SettingsService({
      userSettings: { upsert },
    } as unknown as PrismaService);

    const updated = await service.updateSettings('u1', {
      reducedMotion: true,
      collectionDensity: 'COMPACT',
    });
    expect(updated.reducedMotion).toBe(true);
    expect(updated.collectionDensity).toBe('COMPACT');
  });
});
