import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { createCorsOriginValidator } from '../../common/cors.util';
import type { AppEnv } from '../../config/env.schema';
import type { PrismaService } from '../../prisma/prisma.service';
import type { MailService } from '../mail/mail.service';
import { updateProfileSchema } from './auth.dto';
import { AuthService } from './auth.service';
import type {
  ClerkTokenVerifierService,
  VerifiedClerkClaims,
} from './clerk-token-verifier.service';

function createMockConfig(): ConfigService<AppEnv, true> {
  const values: Record<string, unknown> = {
    NODE_ENV: 'test',
    CORS_ORIGIN: 'http://localhost:3000',
  };
  return {
    get: (key: string) => values[key],
  } as unknown as ConfigService<AppEnv, true>;
}

describe('AuthService & CORS', () => {
  describe('createCorsOriginValidator', () => {
    it('aceita origens explícitas e LAN em desenvolvimento, rejeita externas', () => {
      const validate = createCorsOriginValidator('https://app.cinematch.dev', false);

      const check = (origin: string | undefined) =>
        new Promise<boolean | undefined>((resolve, reject) => {
          validate(origin, (err, allow) => {
            if (err) reject(err);
            else resolve(allow);
          });
        });

      return Promise.all([
        expect(check(undefined)).resolves.toBe(true),
        expect(check('https://app.cinematch.dev')).resolves.toBe(true),
        expect(check('http://localhost:3000')).resolves.toBe(true),
        expect(check('http://127.0.0.1:3005')).resolves.toBe(true),
        expect(check('http://192.168.1.42:3000')).resolves.toBe(true),
        expect(check('http://10.0.0.15:3000')).resolves.toBe(true),
        expect(check('http://172.16.4.20:3000')).resolves.toBe(true),
        expect(check('http://172.31.255.1:3000')).resolves.toBe(true),
        expect(check('http://macbook.local:3000')).resolves.toBe(true),
        expect(check('http://cinematch.localhost:3000')).resolves.toBe(true),
        expect(check('http://172.32.0.1:3000')).resolves.toBe(false),
        expect(check('https://evil.example.com')).resolves.toBe(false),
      ]);
    });

    it('em produção aceita apenas origens listadas em CORS_ORIGIN', async () => {
      const validate = createCorsOriginValidator('https://cinematch.app', true);

      const check = (origin: string | undefined) =>
        new Promise<boolean | undefined>((resolve, reject) => {
          validate(origin, (err, allow) => {
            if (err) reject(err);
            else resolve(allow);
          });
        });

      await expect(check('https://cinematch.app')).resolves.toBe(true);
      await expect(check('https://cinematch-azure.vercel.app')).resolves.toBe(true);
      await expect(check('https://cinematch-git-main.vercel.app')).resolves.toBe(false);
      await expect(check('https://claquet-evil.vercel.app')).resolves.toBe(false);
      await expect(check('http://192.168.1.42:3000')).resolves.toBe(false);
      await expect(check('http://cinematch.localhost:3000')).resolves.toBe(false);
      await expect(check('http://localhost:3000')).resolves.toBe(false);
    });
  });

  describe('updateProfileSchema & updateMe (e-mail imutável + whitelist estrita)', () => {
    it('rejeita tentativa de enviar email em updateProfileSchema', () => {
      const parsed = updateProfileSchema.safeParse({
        displayName: 'Novo Nome',
        email: 'outro@exemplo.com',
      });
      expect(parsed.success).toBe(false);
    });

    it('rejeita email diretamente em AuthService.updateMe', async () => {
      const prisma = {
        user: { update: jest.fn() },
      } as unknown as PrismaService;
      const service = new AuthService(prisma, createMockConfig());

      await expect(
        service.updateMe('user-1', {
          displayName: 'Nome',
          email: 'hack@exemplo.com',
        } as unknown as { displayName: string }),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('rejeita coverUrl fora do domínio TMDB mesmo que termine com path favoritado (.endsWith bypass)', async () => {
      expect(
        updateProfileSchema.safeParse({
          coverUrl: 'https://evil.com/evil/fav-backdrop.jpg',
        }).success,
      ).toBe(false);

      expect(
        updateProfileSchema.safeParse({
          avatarUrl: 'https://evil.com/avatar.png',
        }).success,
      ).toBe(false);

      expect(
        updateProfileSchema.safeParse({
          avatarUrl: 'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
        }).success,
      ).toBe(false);

      expect(
        updateProfileSchema.safeParse({
          avatarUrl: 'https://api.dicebear.com/9.x/notionists/svg?seed=Cine',
          emailNotificationsEnabled: false,
        }).success,
      ).toBe(true);

      const service = new AuthService(
        {
          user: { update: jest.fn(), findFirst: jest.fn() },
          userContent: {
            findMany: jest.fn().mockResolvedValue([
              { content: { backdropPath: '/fav-backdrop.jpg', posterPath: '/fav-poster.jpg' } },
            ]),
          },
        } as unknown as PrismaService,
        createMockConfig(),
      );

      await expect(
        service.updateMe('user-1', {
          coverUrl: 'https://evil.com/attack/fav-backdrop.jpg',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('aceita avatarUrl DiceBear, normaliza avatar legado, persiste coverPositionX/Y e emailNotificationsEnabled', async () => {
      expect(
        updateProfileSchema.safeParse({
          avatarUrl: 'data:image/png;base64,AAAA',
          coverUrl: 'https://image.tmdb.org/t/p/w1280/fav-backdrop.jpg',
          coverPositionX: 20,
          coverPositionY: 85,
        }).success,
      ).toBe(true);

      expect(
        updateProfileSchema.safeParse({
          avatarUrl: '/avatars/croodles-cinefilo.svg',
          username: '@Cine_Tester',
        }).success,
      ).toBe(true);

      expect(
        updateProfileSchema.safeParse({
          coverPositionX: 120,
        }).success,
      ).toBe(false);

      expect(
        updateProfileSchema.safeParse({
          avatarUrl: 'javascript:alert(1)',
        }).success,
      ).toBe(false);

      expect(
        updateProfileSchema.safeParse({
          coverUrl: 'data:image/jpeg;base64,NOTALLOWED',
        }).success,
      ).toBe(false);

      const updateMock = jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'user-1',
        email: 'user@cinematch.dev',
        username: (data.username as string) ?? 'user',
        clerkUserId: 'user_u1',
        emailVerified: true,
        emailNotificationsEnabled:
          (data.emailNotificationsEnabled as boolean | undefined) ?? true,
        displayName: 'Marina',
        avatarUrl: (data.avatarUrl as string | null) ?? null,
        coverUrl: (data.coverUrl as string | null) ?? null,
        coverPositionX: (data.coverPositionX as number | undefined) ?? 50,
        coverPositionY: (data.coverPositionY as number | undefined) ?? 50,
        timeZone: 'America/Sao_Paulo',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      }));
      const findManyFavoritesMock = jest.fn(async () => [
        {
          content: {
            backdropPath: '/fav-backdrop.jpg',
            posterPath: '/fav-poster.jpg',
          },
        },
      ]);
      const findFirstUserMock = jest.fn(async () => null);
      const service = new AuthService(
        {
          user: { update: updateMock, findFirst: findFirstUserMock },
          userContent: { findMany: findManyFavoritesMock },
        } as unknown as PrismaService,
        createMockConfig(),
      );

      const updated = await service.updateMe('user-1', {
        username: 'cine_marina',
        avatarUrl: '/avatars/croodles-cinefilo.svg',
        coverUrl: 'https://image.tmdb.org/t/p/w1280/fav-backdrop.jpg',
        coverPositionX: 25,
        coverPositionY: 75,
        emailNotificationsEnabled: false,
      });
      expect(updated.username).toBe('cine_marina');
      expect(updated.avatarUrl).toBe('/avatars/croodles-cinefilo.svg');
      expect(updated.coverUrl).toBe('https://image.tmdb.org/t/p/w1280/fav-backdrop.jpg');
      expect(updated.coverPositionX).toBe(25);
      expect(updated.coverPositionY).toBe(75);
      expect(updated.emailNotificationsEnabled).toBe(false);

      const legacyNormalized = await service.updateMe('user-1', {
        avatarUrl: '/avatars/clapperboard.svg',
      });
      expect(legacyNormalized.avatarUrl).toBe('/avatars/notionists-noir.svg');

      await expect(
        service.updateMe('user-1', {
          coverUrl: 'https://image.tmdb.org/t/p/w1280/not-a-favorite.jpg',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('valida e persiste bio, links sociais, privacidade e contagens de seguidores em updateMe/getMe', async () => {
      expect(updateProfileSchema.safeParse({ bio: 'a'.repeat(161) }).success).toBe(false);
      expect(
        updateProfileSchema.safeParse({
          socialLinks: { website: 'javascript:alert(1)' },
        }).success,
      ).toBe(false);
      expect(
        updateProfileSchema.safeParse({
          bio: 'Amante de ficção científica',
          socialLinks: { instagram: '@marina', website: 'https://marina.dev' },
          isPrivateProfile: true,
          shareActivity: false,
        }).success,
      ).toBe(true);

      const userRow = {
        id: 'user-1',
        email: 'user@cinematch.dev',
        username: 'marina',
        clerkUserId: 'user_u1',
        emailVerified: true,
        emailNotificationsEnabled: true,
        displayName: 'Marina',
        bio: 'Amante de ficção científica',
        socialLinks: { instagram: '@marina', website: 'https://marina.dev' },
        isPrivateProfile: true,
        shareActivity: false,
        avatarUrl: null,
        coverUrl: null,
        coverPositionX: 50,
        coverPositionY: 50,
        timeZone: 'America/Sao_Paulo',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      };

      const service = new AuthService(
        {
          user: {
            findUnique: jest.fn().mockResolvedValue(userRow),
            findFirst: jest.fn().mockResolvedValue(null),
            update: jest.fn().mockResolvedValue(userRow),
          },
          userFollow: {
            count: jest.fn().mockResolvedValueOnce(12).mockResolvedValueOnce(5),
          },
        } as unknown as PrismaService,
        createMockConfig(),
      );

      const me = await service.getMe('user-1');
      expect(me.bio).toBe('Amante de ficção científica');
      expect(me.socialLinks).toEqual({
        instagram: '@marina',
        website: 'https://marina.dev',
      });
      expect(me.isPrivateProfile).toBe(true);
      expect(me.shareActivity).toBe(false);
      expect(me.followersCount).toBe(12);
      expect(me.followingCount).toBe(5);
    });

    it('rejeita @username duplicado (case-insensitive) em updateMe', async () => {
      const findFirstDuplicate = jest.fn().mockResolvedValue({ id: 'other-user' });
      const service = new AuthService(
        {
          user: {
            findUnique: jest.fn().mockResolvedValue(null),
            findFirst: findFirstDuplicate,
            update: jest.fn(),
          },
        } as unknown as PrismaService,
        createMockConfig(),
      );

      await expect(
        service.updateMe('user-1', { username: 'CineFilo' }),
      ).rejects.toThrow('Este @username já está em uso.');
    });
  });

  describe('deleteMe & cancelDeletion (LGPD + alerta de segurança)', () => {
    it('solicita exclusão com deletionRequestedAt e envia DELETION_REQUESTED; cancelDeletion limpa e envia DELETION_CANCELLED', async () => {
      let currentDeletionRequestedAt: Date | null = null;
      const prisma = {
        user: {
          findUnique: jest.fn(async () => ({
            id: 'u-del',
            email: 'del@cinematch.dev',
            displayName: 'Usuário',
            deletionRequestedAt: currentDeletionRequestedAt,
          })),
          update: jest.fn(async ({ data }: { data: { deletionRequestedAt: Date | null } }) => {
            currentDeletionRequestedAt = data.deletionRequestedAt;
            return {};
          }),
        },
      } as unknown as PrismaService;

      const mailService = {
        sendSecurityAlertEmail: jest.fn().mockResolvedValue({ status: 'SENT', skipped: false }),
      } as unknown as MailService;

      const service = new AuthService(prisma, createMockConfig(), undefined, mailService);

      const delRes = await service.deleteMe('u-del');
      expect(delRes.ok).toBe(true);
      expect(delRes.deleted).toBe(false);
      expect(currentDeletionRequestedAt).toBeInstanceOf(Date);
      expect(mailService.sendSecurityAlertEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'u-del',
          eventType: 'DELETION_REQUESTED',
        }),
      );

      const cancelRes = await service.cancelDeletion('u-del');
      expect(cancelRes).toEqual({ ok: true, cancelled: true });
      expect(currentDeletionRequestedAt).toBeNull();
      expect(mailService.sendSecurityAlertEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'u-del',
          eventType: 'DELETION_CANCELLED',
        }),
      );
    });
  });

  describe('resolveOrProvisionUserFromClerkClaims & Clerk Webhooks (preservação + anti-takeover)', () => {
    function makeClerkClaims(overrides: Partial<VerifiedClerkClaims> = {}): VerifiedClerkClaims {
      return {
        sub: 'user_clerk_abc',
        sid: 'sess_clerk_1',
        exp: Math.floor(Date.now() / 1000) + 600,
        iat: Math.floor(Date.now() / 1000),
        azp: 'http://cinematch.localhost:3000',
        iss: 'https://cute-firefly-6254.clerk.accounts.dev',
        email: 'clara@cinematch.dev',
        emailVerified: true,
        username: 'clara_cine',
        name: 'Clara Oliveira',
        scopes: [],
        permissions: [],
        raw: {},
        ...overrides,
      };
    }

    it('provisiona novo usuário Clerk normalizando @username (nunca usando user_...) e envia welcome e-mail via Resend', async () => {
      const createdUser = {
        id: '01a20000-0000-7000-8000-000000000001',
        email: 'clara@cinematch.dev',
        username: 'clara_cine',
        clerkUserId: 'user_clerk_abc',
        externalAuthUnlinkedAt: null,
        emailVerified: true,
        emailNotificationsEnabled: true,
        emailUnsubscribeToken: 'unsub-clerk-1',
        welcomeEmailSentAt: null,
        deletionRequestedAt: null,
        displayName: 'Clara Oliveira',
        avatarUrl: null,
        coverUrl: null,
        coverPositionX: 50,
        coverPositionY: 50,
        timeZone: 'America/Sao_Paulo',
        createdAt: new Date('2026-12-01T00:00:00.000Z'),
      };

      const txMock = {
        user: { create: jest.fn().mockResolvedValue(createdUser) },
        userAuthIdentity: { upsert: jest.fn().mockResolvedValue({}) },
        userSettings: { create: jest.fn().mockResolvedValue({}) },
        tasteProfile: { create: jest.fn().mockResolvedValue({}) },
        notificationPreference: { createMany: jest.fn().mockResolvedValue({ count: 6 }) },
      };

      const prisma = {
        user: {
          findUnique: jest.fn().mockResolvedValue(null),
          findFirst: jest.fn().mockResolvedValue(null),
        },
        userAuthIdentity: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
        $transaction: jest.fn(async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock)),
      } as unknown as PrismaService;

      const mailService = {
        sendWelcomeEmail: jest.fn().mockResolvedValue({ status: 'SENT' }),
        sendSecurityAlertEmail: jest.fn(),
      } as unknown as MailService;

      const clerkVerifier = {
        fetchClerkUserProfile: jest.fn().mockResolvedValue(null),
        setClerkExternalId: jest.fn().mockResolvedValue(undefined),
      } as unknown as ClerkTokenVerifierService;

      const service = new AuthService(
        prisma,
        createMockConfig(),
        undefined,
        mailService,
        clerkVerifier,
      );

      const res = await service.resolveOrProvisionUserFromClerkClaims(
        makeClerkClaims({ username: '@Clara_Cine' }),
      );

      expect(res.id).toBe(createdUser.id);
      expect(res.username).toBe('clara_cine');
      expect(clerkVerifier.setClerkExternalId).toHaveBeenCalledWith(
        'user_clerk_abc',
        createdUser.id,
      );
      expect(mailService.sendWelcomeEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          id: createdUser.id,
          username: 'clara_cine',
          email: 'clara@cinematch.dev',
        }),
      );
    });

    it('vincula conta existente de forma segura via externalId preservando User.id e histórico', async () => {
      const existingInternal = {
        id: '01a22e43-c878-70c0-a27a-3994a2f83182',
        email: 'leopmanzato@gmail.com',
        username: 'manzato',
        clerkUserId: null,
        externalAuthUnlinkedAt: null,
        emailVerified: true,
        emailNotificationsEnabled: true,
        emailUnsubscribeToken: 'unsub-manzato',
        welcomeEmailSentAt: new Date(),
        deletionRequestedAt: null,
        displayName: 'Leonardo Manzato',
        avatarUrl: null,
        coverUrl: null,
        coverPositionX: 50,
        coverPositionY: 50,
        timeZone: 'America/Sao_Paulo',
        createdAt: new Date('2025-01-01T00:00:00.000Z'),
      };

      const prisma = {
        user: {
          findUnique: jest.fn(async ({ where }: { where: { id?: string; clerkUserId?: string } }) => {
            if (where.id === existingInternal.id) return existingInternal;
            return null;
          }),
          update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
            ...existingInternal,
            ...data,
          })),
        },
        userAuthIdentity: {
          findFirst: jest.fn().mockResolvedValue(null),
          upsert: jest.fn().mockResolvedValue({}),
        },
      } as unknown as PrismaService;

      const mailService = {
        sendSecurityAlertEmail: jest.fn().mockResolvedValue({ status: 'SENT' }),
      } as unknown as MailService;

      const service = new AuthService(prisma, createMockConfig(), undefined, mailService);
      const res = await service.resolveOrProvisionUserFromClerkClaims(
        makeClerkClaims({
          sub: 'user_clerk_manzato',
          externalId: existingInternal.id,
          email: 'leopmanzato@gmail.com',
          username: 'manzato',
        }),
      );

      expect(res.id).toBe(existingInternal.id);
      expect(res.username).toBe('manzato');
      expect(res.clerkUserId).toBe('user_clerk_manzato');
      expect(mailService.sendSecurityAlertEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: existingInternal.id,
          eventType: 'ACCOUNT_LINKED',
        }),
      );
    });

    it('rejeita associação automática apenas por coincidência de e-mail sem externalId/clerkUserId', async () => {
      const unlinkedByEmail = {
        id: '01a22e43-c878-70c0-a27a-3994a2f83182',
        email: 'leopmanzato@gmail.com',
        username: 'manzato',
        clerkUserId: null,
        externalAuthUnlinkedAt: null,
      };

      const prisma = {
        user: {
          findUnique: jest.fn().mockResolvedValue(null),
          findFirst: jest.fn().mockResolvedValue(unlinkedByEmail),
          update: jest.fn(),
        },
        userAuthIdentity: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
      } as unknown as PrismaService;

      const service = new AuthService(prisma, createMockConfig());
      await expect(
        service.resolveOrProvisionUserFromClerkClaims(
          makeClerkClaims({
            sub: 'user_attacker_same_email',
            externalId: undefined,
            email: 'leopmanzato@gmail.com',
          }),
        ),
      ).rejects.toThrow(ConflictException);
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('permite recriar conta com mesmo e-mail quando usuário anterior foi desvinculado por exclusão no Clerk', async () => {
      const archivedOldUser = {
        id: '01a233df-2902-7441-a59e-df2330ea88cc',
        email: 'leonardo.manzato@ufv.br',
        username: 'padovani',
        clerkUserId: null,
        externalAuthUnlinkedAt: new Date('2026-12-02T10:51:23.213Z'),
      };
      const recreatedUser = {
        id: '01a29999-1111-7000-8000-000000000002',
        email: 'leonardo.manzato@ufv.br',
        username: 'padovani',
        clerkUserId: 'user_clerk_recreated_1',
        externalAuthUnlinkedAt: null,
        emailVerified: true,
        emailNotificationsEnabled: true,
        emailUnsubscribeToken: 'unsub-recreated',
        welcomeEmailSentAt: null,
        deletionRequestedAt: null,
        displayName: 'Leonardo Manzato',
        avatarUrl: null,
        coverUrl: null,
        coverPositionX: 50,
        coverPositionY: 50,
        timeZone: 'America/Sao_Paulo',
        createdAt: new Date(),
      };

      const txMock = {
        user: { create: jest.fn().mockResolvedValue(recreatedUser) },
        userAuthIdentity: { upsert: jest.fn().mockResolvedValue({}) },
        userSettings: { create: jest.fn().mockResolvedValue({}) },
        tasteProfile: { create: jest.fn().mockResolvedValue({}) },
        notificationPreference: { createMany: jest.fn().mockResolvedValue({ count: 6 }) },
      };

      const userUpdateMock = jest.fn().mockResolvedValue({});
      const prisma = {
        user: {
          findUnique: jest.fn().mockResolvedValue(null),
          findFirst: jest
            .fn()
            .mockResolvedValueOnce(archivedOldUser) // existingByEmail
            .mockResolvedValueOnce(null), // generateUniqueClerkUsername
          update: userUpdateMock,
        },
        userAuthIdentity: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
        $transaction: jest.fn(async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock)),
      } as unknown as PrismaService;

      const service = new AuthService(prisma, createMockConfig());
      const res = await service.resolveOrProvisionUserFromClerkClaims(
        makeClerkClaims({
          sub: 'user_clerk_recreated_1',
          externalId: undefined,
          email: 'leonardo.manzato@ufv.br',
          username: 'padovani',
          name: 'Leonardo Manzato',
        }),
      );

      expect(userUpdateMock).toHaveBeenCalledWith({
        where: { id: archivedOldUser.id },
        data: {
          email: expect.stringMatching(/^deleted\+.*@unlinked\.cinematch\.local$/),
          username: expect.stringMatching(/^del_/),
        },
      });
      expect(res.id).toBe(recreatedUser.id);
      expect(res.email).toBe('leonardo.manzato@ufv.br');
      expect(res.username).toBe('padovani');
    });

    it('trata Apple com e-mail oculto gerando e-mail sintético determinístico sem welcome spam', async () => {
      let capturedCreateData: Record<string, unknown> | undefined;
      const txMock = {
        user: {
          create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
            capturedCreateData = data;
            return {
              id: '01a29999-0000-7000-8000-000000000001',
              email: data.email,
              username: data.username,
              clerkUserId: data.clerkUserId,
              emailVerified: data.emailVerified,
              emailNotificationsEnabled: data.emailNotificationsEnabled,
              displayName: data.displayName,
              timeZone: 'America/Sao_Paulo',
              createdAt: new Date(),
            };
          }),
        },
        userAuthIdentity: { upsert: jest.fn().mockResolvedValue({}) },
        userSettings: { create: jest.fn().mockResolvedValue({}) },
        tasteProfile: { create: jest.fn().mockResolvedValue({}) },
        notificationPreference: { createMany: jest.fn().mockResolvedValue({ count: 6 }) },
      };

      const prisma = {
        user: {
          findUnique: jest.fn().mockResolvedValue(null),
          findFirst: jest.fn().mockResolvedValue(null),
        },
        userAuthIdentity: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
        $transaction: jest.fn(async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock)),
      } as unknown as PrismaService;

      const mailService = {
        sendWelcomeEmail: jest.fn(),
      } as unknown as MailService;

      const service = new AuthService(prisma, createMockConfig(), undefined, mailService);
      const res = await service.resolveOrProvisionClerkIdentity(
        {
          clerkUserId: 'user_apple_hidden_1',
          email: null,
          username: null,
          displayNameCandidate: null,
          externalAccounts: [
            { id: 'ext_1', provider: 'oauth_apple', isPrivateRelay: true },
          ],
        },
        { allowClerkApiLookup: false },
      );

      expect(String(capturedCreateData?.email)).toMatch(/^apple-[a-f0-9]{16}@private\.cinematch\.local$/);
      expect(capturedCreateData?.emailNotificationsEnabled).toBe(false);
      expect(res.username).not.toContain('user_apple');
      expect(mailService.sendWelcomeEmail).not.toHaveBeenCalled();
    });

    it('unlinkClerkUserFromWebhook remove apenas vínculo externo, libera credenciais e preserva dados do usuário', async () => {
      const txMock = {
        user: { update: jest.fn().mockResolvedValue({}) },
        userAuthIdentity: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
      };
      const prisma = {
        user: {
          findUnique: jest.fn().mockResolvedValue({ id: 'internal-uuid-keep' }),
          delete: jest.fn(),
        },
        $transaction: jest.fn(async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock)),
      } as unknown as PrismaService;

      const service = new AuthService(prisma, createMockConfig());
      const result = await service.unlinkClerkUserFromWebhook('user_clerk_del_1');

      expect(result).toEqual({ unlinked: true, userId: 'internal-uuid-keep' });
      expect(prisma.user.delete).not.toHaveBeenCalled();
      expect(txMock.user.update).toHaveBeenCalledWith({
        where: { id: 'internal-uuid-keep' },
        data: {
          clerkUserId: null,
          externalAuthUnlinkedAt: expect.any(Date),
          email: expect.stringMatching(/^deleted\+.*@unlinked\.cinematch\.local$/),
          username: expect.stringMatching(/^del_/),
        },
      });
    });
  });

  describe('permanentlyDeleteUser cleanup paths (Vercel Serverless safe)', () => {
    it('remove arquivos temporários usando os.tmpdir()/claquet-uploads em vez de process.cwd()/uploads', async () => {
      const os = await import('node:os');
      const path = await import('node:path');
      const fs = await import('node:fs/promises');
      const unlinkSpy = jest.spyOn(fs.default, 'unlink').mockResolvedValue(undefined);

      const coverKey = '11111111-1111-4111-8111-111111111111.png';
      const retroImgKey = '22222222-2222-4222-8222-222222222222.webp';
      const retroPdfKey = '33333333-3333-4333-8333-333333333333.pdf';
      const exportKey = '44444444-4444-4444-8444-444444444444.json';

      const txMock = {
        $queryRaw: jest.fn().mockResolvedValue([]),
        user: { delete: jest.fn().mockResolvedValue({}) },
      };
      const prisma = {
        collection: {
          findMany: jest.fn().mockResolvedValue([{ coverImageKey: coverKey }]),
        },
        yearlyRetrospective: {
          findMany: jest
            .fn()
            .mockResolvedValue([{ imageKey: retroImgKey, pdfKey: retroPdfKey }]),
        },
        dataExport: {
          findMany: jest.fn().mockResolvedValue([{ objectKey: exportKey }]),
        },
        $transaction: jest.fn(async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock)),
      } as unknown as PrismaService;

      const service = new AuthService(prisma, createMockConfig());
      await service.permanentlyDeleteUser('00000000-0000-4000-8000-000000000001');

      const expectedBase = path.default.join(os.default.tmpdir(), 'claquet-uploads');
      expect(unlinkSpy).toHaveBeenCalledWith(path.default.join(expectedBase, 'covers', coverKey));
      expect(unlinkSpy).toHaveBeenCalledWith(
        path.default.join(expectedBase, 'retrospectives', retroImgKey),
      );
      expect(unlinkSpy).toHaveBeenCalledWith(
        path.default.join(expectedBase, 'retrospectives', retroPdfKey),
      );
      expect(unlinkSpy).toHaveBeenCalledWith(path.default.join(expectedBase, 'exports', exportKey));

      unlinkSpy.mockRestore();
    });
  });
});
