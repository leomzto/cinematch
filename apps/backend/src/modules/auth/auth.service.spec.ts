import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import bcrypt from 'bcryptjs';
import { createCorsOriginValidator } from '../../common/cors.util';
import type { AppEnv } from '../../config/env.schema';
import type { PrismaService } from '../../prisma/prisma.service';
import { changePasswordSchema, updateProfileSchema } from './auth.dto';
import { AuthService } from './auth.service';

function createMockConfig(): ConfigService<AppEnv, true> {
  const values: Record<string, unknown> = {
    NODE_ENV: 'test',
    JWT_ACCESS_SECRET: 'test-access-secret-with-at-least-32-chars',
    JWT_REFRESH_SECRET: 'test-refresh-secret-with-at-least-32-chars',
    JWT_ACCESS_EXPIRES_IN: '15m',
    JWT_REFRESH_EXPIRES_IN: '7d',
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
      await expect(check('http://192.168.1.42:3000')).resolves.toBe(false);
      await expect(check('http://localhost:3000')).resolves.toBe(false);
    });
  });

  describe('updateProfileSchema & updateMe (e-mail imutável)', () => {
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

    it('aceita avatarUrl DiceBear, normaliza avatar legado, persiste coverPositionX/Y (0..100) e valida capa favoritada', async () => {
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
      });
      expect(updated.username).toBe('cine_marina');
      expect(updated.avatarUrl).toBe('/avatars/croodles-cinefilo.svg');
      expect(updated.coverUrl).toBe('https://image.tmdb.org/t/p/w1280/fav-backdrop.jpg');
      expect(updated.coverPositionX).toBe(25);
      expect(updated.coverPositionY).toBe(75);

      // Avatar legado salvo anteriormente recebe fallback válido para DiceBear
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

    it('rejeita @username duplicado (case-insensitive) em register e updateMe', async () => {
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
        service.register({
          email: 'novo@cinematch.dev',
          username: 'CineFilo',
          password: 'Password123!',
          timeZone: 'America/Sao_Paulo',
        }),
      ).rejects.toThrow('Este @username já está em uso.');

      await expect(
        service.updateMe('user-1', { username: 'CineFilo' }),
      ).rejects.toThrow('Este @username já está em uso.');
    });
  });

  describe('changePassword', () => {
    it('valida schema de troca de senha', () => {
      expect(
        changePasswordSchema.safeParse({
          currentPassword: 'oldPassword1',
          newPassword: 'newPassword123',
          confirmPassword: 'differentPassword',
        }).success,
      ).toBe(false);

      expect(
        changePasswordSchema.safeParse({
          currentPassword: 'oldPassword1',
          newPassword: 'short',
          confirmPassword: 'short',
        }).success,
      ).toBe(false);

      expect(
        changePasswordSchema.safeParse({
          currentPassword: 'oldPassword1',
          newPassword: 'newPassword123',
          confirmPassword: 'newPassword123',
        }).success,
      ).toBe(true);
    });

    it('rejeita quando usuário não existe ou não possui senha local', async () => {
      const findUnique = jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({
        id: 'user-oauth',
        passwordHash: null,
      });
      const prisma = { user: { findUnique } } as unknown as PrismaService;
      const service = new AuthService(prisma, createMockConfig());

      await expect(
        service.changePassword('missing', {
          currentPassword: 'abc',
          newPassword: 'newPassword123',
          confirmPassword: 'newPassword123',
        }),
      ).rejects.toThrow(NotFoundException);

      await expect(
        service.changePassword('user-oauth', {
          currentPassword: 'abc',
          newPassword: 'newPassword123',
          confirmPassword: 'newPassword123',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejeita quando senha atual está incorreta', async () => {
      const currentHash = await bcrypt.hash('SenhaCorreta123', 4);
      const prisma = {
        user: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'user-1',
            passwordHash: currentHash,
          }),
        },
      } as unknown as PrismaService;
      const service = new AuthService(prisma, createMockConfig());

      await expect(
        service.changePassword('user-1', {
          currentPassword: 'SenhaErrada',
          newPassword: 'NovaSenha123',
          confirmPassword: 'NovaSenha123',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('atualiza passwordHash e revoga refresh tokens ativos', async () => {
      const currentHash = await bcrypt.hash('SenhaCorreta123', 4);
      const userUpdate = jest.fn().mockResolvedValue({});
      const refreshUpdateMany = jest.fn().mockResolvedValue({ count: 2 });

      const prisma = {
        user: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'user-1',
            passwordHash: currentHash,
          }),
        },
        $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) =>
          cb({
            user: { update: userUpdate },
            refreshToken: { updateMany: refreshUpdateMany },
          }),
        ),
      } as unknown as PrismaService;

      const service = new AuthService(prisma, createMockConfig());
      const res = await service.changePassword('user-1', {
        currentPassword: 'SenhaCorreta123',
        newPassword: 'NovaSenhaForte123',
        confirmPassword: 'NovaSenhaForte123',
      });

      expect(res).toEqual({ ok: true });
      expect(userUpdate).toHaveBeenCalledTimes(1);
      const updateCall = userUpdate.mock.calls[0][0] as { data: { passwordHash: string } };
      await expect(
        bcrypt.compare('NovaSenhaForte123', updateCall.data.passwordHash),
      ).resolves.toBe(true);
      expect(refreshUpdateMany).toHaveBeenCalledWith({
        where: {
          userId: 'user-1',
          revokedAt: null,
        },
        data: {
          revokedAt: expect.any(Date),
        },
      });
    });
  });
});
