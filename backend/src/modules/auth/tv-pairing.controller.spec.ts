import { UnauthorizedException } from '@nestjs/common';
import type { PrismaService } from '../../prisma/prisma.service';
import { TvPairingController } from './tv-pairing.controller';

describe('TvPairingController (RFC 8628 deviceSecret)', () => {
  it('exige deviceSecret válido em GET /auth/tv-pair/status (401 quando ausente/inválido, 200 quando válido)', async () => {
    const tvPairSession = {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({}),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      findFirst: jest.fn().mockImplementation(async ({ where }: { where: { code: string } }) => ({
        code: where.code,
        status: 'pending',
        signInToken: null,
        userId: null,
        displayName: null,
        email: null,
        expiresAt: new Date(Date.now() + 60_000),
      })),
    };

    const prismaMock = { tvPairSession } as unknown as PrismaService;
    const controller = new TvPairingController(prismaMock);

    const started = await controller.startPairing();
    expect(started.code).toMatch(/^\d{6}$/);
    expect(started.deviceSecret).toBeTruthy();

    await expect(controller.getStatus(started.code, undefined)).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(controller.getStatus(started.code, 'wrong-secret')).rejects.toThrow(
      UnauthorizedException,
    );

    const validRes = await controller.getStatus(started.code, started.deviceSecret);
    expect(validRes).toEqual({ status: 'pending' });
  });
});
