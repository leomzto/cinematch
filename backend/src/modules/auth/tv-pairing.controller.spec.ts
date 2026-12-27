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

  it('valida deviceSecret statelessly via TvPairSession.signInToken sem Redis nem Map em memória (Serverless)', async () => {
    const dbStore = new Map<
      string,
      {
        code: string;
        status: string;
        signInToken: string | null;
        userId: string | null;
        displayName: string | null;
        email: string | null;
        expiresAt: Date;
      }
    >();

    const tvPairSession = {
      findUnique: jest.fn().mockImplementation(async ({ where }: { where: { code: string } }) => {
        return dbStore.get(where.code) ?? null;
      }),
      create: jest.fn().mockImplementation(async ({ data }: { data: { code: string; status: string; signInToken?: string | null; expiresAt: Date } }) => {
        const row = {
          code: data.code,
          status: data.status,
          signInToken: data.signInToken ?? null,
          userId: null,
          displayName: null,
          email: null,
          expiresAt: data.expiresAt,
        };
        dbStore.set(data.code, row);
        return row;
      }),
      update: jest.fn().mockImplementation(async ({ where, data }: { where: { code: string }; data: Record<string, unknown> }) => {
        const prev = dbStore.get(where.code);
        if (!prev) throw new Error('not found');
        const next = { ...prev, ...data };
        dbStore.set(where.code, next);
        return next;
      }),
      updateMany: jest.fn().mockImplementation(async ({ where, data }: { where: { code: string; status?: string; expiresAt?: { gt: Date } }; data: Record<string, unknown> }) => {
        const prev = dbStore.get(where.code);
        if (!prev) return { count: 0 };
        if (where.status && prev.status !== where.status) return { count: 0 };
        if (where.expiresAt?.gt && prev.expiresAt <= where.expiresAt.gt) return { count: 0 };
        const next = { ...prev, ...data };
        dbStore.set(where.code, next);
        return { count: 1 };
      }),
      deleteMany: jest.fn().mockImplementation(async ({ where }: { where: { code?: string } }) => {
        if (where?.code) {
          dbStore.delete(where.code);
        }
        return { count: 1 };
      }),
      findFirst: jest.fn().mockImplementation(async ({ where }: { where: { code: string } }) => {
        const row = dbStore.get(where.code);
        if (!row || row.expiresAt <= new Date()) return null;
        return row;
      }),
    };

    const prismaMock = {
      tvPairSession,
      user: {
        findUnique: jest.fn().mockResolvedValue({
          clerkUserId: 'user_clerk_1',
          displayName: 'Leo',
          email: 'leo@claquet.app',
        }),
      },
    } as unknown as PrismaService;

    const prevClerkSecret = process.env.CLERK_SECRET_KEY;
    process.env.CLERK_SECRET_KEY = 'sk_test_mock';
    const prevFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ token: 'clerk_real_sign_in_token_123' }),
    }) as unknown as typeof fetch;

    try {
      // Instância 1 inicia pareamento
      const instance1 = new TvPairingController(prismaMock);
      const started = await instance1.startPairing();
      const savedPending = dbStore.get(started.code);
      expect(savedPending?.signInToken).toMatch(/^secret:[0-9a-f]{64}$/);

      // Instância 2 (cold start sem Map nem Redis) aprova
      const instance2 = new TvPairingController(prismaMock);
      await instance2.approvePairing(
        { id: 'u-1', email: 'leo@claquet.app' } as never,
        { code: started.code },
      );

      // Instância 3 (cold start sem Map nem Redis) consulta status
      const instance3 = new TvPairingController(prismaMock);
      await expect(instance3.getStatus(started.code, 'wrong-secret')).rejects.toThrow(
        UnauthorizedException,
      );
      const approved = await instance3.getStatus(started.code, started.deviceSecret);
      expect(approved).toMatchObject({
        status: 'approved',
        signInToken: 'clerk_real_sign_in_token_123',
        user: { id: 'u-1', displayName: 'Leo', email: 'leo@claquet.app' },
      });
    } finally {
      process.env.CLERK_SECRET_KEY = prevClerkSecret;
      global.fetch = prevFetch;
    }
  });
});
