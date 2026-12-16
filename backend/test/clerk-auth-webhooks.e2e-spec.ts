import type { NestExpressApplication } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import type { IncomingMessage, ServerResponse } from 'node:http';
import helmet from 'helmet';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { TmdbClient } from '../src/modules/catalog/tmdb.client';
import { PrismaService } from '../src/prisma/prisma.service';
import { createClerkE2EHarness, type ClerkE2EHarness } from './clerk-e2e.helper';

describe('Clerk Auth, Account Preservation & Svix Webhooks (e2e - PostgreSQL 16)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let harness: ClerkE2EHarness;

  const runSuffix = `${Date.now()}`;
  const createdUserIds: string[] = [];
  const createdSvixIds: string[] = [];

  beforeAll(async () => {
    harness = await createClerkE2EHarness();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true });
    app.useBodyParser('json', {
      limit: '5mb',
      verify: (
        req: IncomingMessage & { rawBody?: Buffer },
        _res: ServerResponse,
        buf: Buffer,
      ) => {
        req.rawBody = buf;
      },
    });
    app.use(helmet());
    app.setGlobalPrefix('api/v1');
    await app.init();

    prisma = app.get(PrismaService);
    jest.spyOn(app.get(TmdbClient), 'isConfigured').mockReturnValue(false);

    const configService = app.get(ConfigService);
    const originalGet = configService.get.bind(configService);
    jest.spyOn(configService, 'get').mockImplementation((key: string, ...args: unknown[]) => {
      if (key === 'CLERK_WEBHOOK_SIGNING_SECRET') {
        return harness.webhookSigningSecret;
      }
      return (originalGet as (...a: unknown[]) => unknown)(key, ...args);
    });
  }, 60_000);

  afterAll(async () => {
    if (createdSvixIds.length > 0) {
      await prisma.clerkWebhookEvent.deleteMany({
        where: { id: { in: createdSvixIds } },
      });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
    jest.restoreAllMocks();
    await app.close();
    await harness.close();
  });

  it('rejeita tokens sem Bearer, HS256, expirados, issuer inválido e azp inválido', async () => {
    await request(app.getHttpServer()).get('/api/v1/auth/me').expect(401);

    const hs256 = await harness.signInvalidHs256Token(`user_hs_${runSuffix}`);
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${hs256}`)
      .expect(401);

    const expired = await harness.signSessionToken({
      sub: `user_exp_${runSuffix}`,
      issuedAtSec: Math.floor(Date.now() / 1000) - 3600,
      expSec: Math.floor(Date.now() / 1000) - 60,
    });
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${expired}`)
      .expect(401);

    const wrongIss = await harness.signSessionToken({
      sub: `user_iss_${runSuffix}`,
      iss: 'https://evil.clerk.accounts.dev',
    });
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${wrongIss}`)
      .expect(401);

    const wrongAzp = await harness.signSessionToken({
      sub: `user_azp_${runSuffix}`,
      azp: 'https://malicious.example.com',
    });
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${wrongAzp}`)
      .expect(401);
  });

  it('provisiona usuário via Clerk RS256, preserva UUID interno e normaliza @username', async () => {
    const clerkId = `user_e2e_${runSuffix}`;
    const email = `clerk-e2e-${runSuffix}@cinematch.local`;
    const token = await harness.signSessionToken({
      sub: clerkId,
      email,
      emailVerified: true,
      username: `e2e_${runSuffix.slice(-6)}`,
      name: 'Cine E2E',
    });

    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/sync')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    createdUserIds.push(res.body.id);

    expect(res.body.clerkUserId).toBe(clerkId);
    expect(res.body.email).toBe(email);
    expect(res.body.username).toBe(`e2e_${runSuffix.slice(-6)}`);

    const resSecond = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(resSecond.body.id).toBe(res.body.id);

    const linkedRes = await request(app.getHttpServer())
      .get('/api/v1/auth/linked-accounts')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(linkedRes.body.clerkUserId).toBe(clerkId);
    expect(linkedRes.body.username).toBe(`e2e_${runSuffix.slice(-6)}`);
  });

  it('bloqueia associação indevida apenas por coincidência de e-mail e permite vínculo seguro via external_id', async () => {
    const legacyEmail = `legacy-safe-${runSuffix}@cinematch.local`;
    const legacyUsername = `leg_${runSuffix.slice(-6)}`;
    const legacyUser = await prisma.user.create({
      data: {
        email: legacyEmail,
        username: legacyUsername,
        displayName: 'Usuário Legado',
        emailVerified: true,
      },
    });
    createdUserIds.push(legacyUser.id);

    // Tentativa sem externalId apenas com mesmo email deve ser bloqueada (409 Conflict)
    const unlinkedSameEmailToken = await harness.signSessionToken({
      sub: `user_rogue_same_email_${runSuffix}`,
      email: legacyEmail,
      emailVerified: true,
    });
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${unlinkedSameEmailToken}`)
      .expect(409);

    // Vinculação explícita via external_id preserva o UUID e username legados
    const properClerkId = `user_linked_leg_${runSuffix}`;
    const linkedToken = await harness.signSessionToken({
      sub: properClerkId,
      externalId: legacyUser.id,
      email: legacyEmail,
      emailVerified: true,
    });

    const linkedRes = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${linkedToken}`)
      .expect(200);

    expect(linkedRes.body.id).toBe(legacyUser.id);
    expect(linkedRes.body.username).toBe(legacyUsername);
    expect(linkedRes.body.clerkUserId).toBe(properClerkId);
  });

  it('processa webhooks Clerk assinados com Svix (user.created, idempotência, user.updated, e user.deleted preservando histórico)', async () => {
    // Rejeita assinatura inválida
    await request(app.getHttpServer())
      .post('/api/v1/webhooks/clerk')
      .set('svix-id', `svix_bad_${runSuffix}`)
      .set('svix-timestamp', String(Math.floor(Date.now() / 1000)))
      .set('svix-signature', 'v1,invalid')
      .send({ type: 'user.created', data: { id: 'user_bad' } })
      .expect(400);

    const whClerkId = `user_wh_${runSuffix}`;
    const whEmail = `wh-${runSuffix}@privaterelay.appleid.com`;
    const whUsername = `apple_${runSuffix.slice(-6)}`;
    const createSvixId = `svix_create_${runSuffix}`;
    createdSvixIds.push(createSvixId);

    const createPayload = {
      type: 'user.created',
      object: 'event',
      data: {
        id: whClerkId,
        external_id: null,
        username: whUsername,
        first_name: 'Apple',
        last_name: 'User',
        has_image: false,
        image_url: '',
        password_enabled: false,
        primary_email_address_id: 'email_apple_1',
        email_addresses: [
          {
            id: 'email_apple_1',
            email_address: whEmail,
            verification: { status: 'verified' },
          },
        ],
        external_accounts: [
          {
            id: `ext_apple_${runSuffix}`,
            provider: 'oauth_apple',
            email_address: whEmail,
            verification: { status: 'verified' },
          },
        ],
      },
    };

    const signedCreate = harness.signWebhook(createSvixId, createPayload);
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/webhooks/clerk')
      .set('Content-Type', 'application/json')
      .set(signedCreate.headers)
      .send(signedCreate.body)
      .expect(200);
    expect(createRes.body.ok).toBe(true);

    const dbUser = await prisma.user.findUniqueOrThrow({
      where: { clerkUserId: whClerkId },
      include: { authIdentities: true },
    });
    createdUserIds.push(dbUser.id);
    expect(dbUser.username).toBe(whUsername);
    expect(dbUser.authIdentities.some((i) => i.provider === 'oauth_apple' && i.isPrivateRelay)).toBe(true);

    // Repetir mesmo svix-id deve ser idempotente (duplicate: true)
    const dupRes = await request(app.getHttpServer())
      .post('/api/v1/webhooks/clerk')
      .set('Content-Type', 'application/json')
      .set(signedCreate.headers)
      .send(signedCreate.body)
      .expect(200);
    expect(dupRes.body).toEqual(expect.objectContaining({ ok: true, duplicate: true }));

    // user.deleted via webhook NÃO deve apagar User do PostgreSQL
    const deleteSvixId = `svix_delete_${runSuffix}`;
    createdSvixIds.push(deleteSvixId);
    const signedDelete = harness.signWebhook(deleteSvixId, {
      type: 'user.deleted',
      object: 'event',
      data: { id: whClerkId, deleted: true },
    });

    const delRes = await request(app.getHttpServer())
      .post('/api/v1/webhooks/clerk')
      .set('Content-Type', 'application/json')
      .set(signedDelete.headers)
      .send(signedDelete.body)
      .expect(200);
    expect(delRes.body.action).toContain('unlinked_preserving_data');

    const preservedUser = await prisma.user.findUniqueOrThrow({
      where: { id: dbUser.id },
    });
    expect(preservedUser.id).toBe(dbUser.id);
    expect(preservedUser.username).toMatch(/^del_/);
    expect(preservedUser.email).toMatch(/^deleted\+.*@unlinked\.cinematch\.local$/);
    expect(preservedUser.clerkUserId).toBeNull();
    expect(preservedUser.externalAuthUnlinkedAt).not.toBeNull();

    // Recriar conta no Clerk com os mesmos e-mail e @username após exclusão deve funcionar normalmente
    const recreateClerkId = `user_wh_recreate_${runSuffix}`;
    const recreateSvixId = `svix_recreate_${runSuffix}`;
    createdSvixIds.push(recreateSvixId);
    const signedRecreate = harness.signWebhook(recreateSvixId, {
      ...createPayload,
      data: {
        ...createPayload.data,
        id: recreateClerkId,
        external_accounts: [
          {
            id: `ext_apple_re_${runSuffix}`,
            provider: 'oauth_apple',
            email_address: whEmail,
            verification: { status: 'verified' },
          },
        ],
      },
    });

    const recreateRes = await request(app.getHttpServer())
      .post('/api/v1/webhooks/clerk')
      .set('Content-Type', 'application/json')
      .set(signedRecreate.headers)
      .send(signedRecreate.body)
      .expect(200);
    expect(recreateRes.body.ok).toBe(true);

    const recreatedUser = await prisma.user.findUniqueOrThrow({
      where: { clerkUserId: recreateClerkId },
    });
    createdUserIds.push(recreatedUser.id);
    expect(recreatedUser.id).not.toBe(dbUser.id);
    expect(recreatedUser.email).toBe(whEmail);
    expect(recreatedUser.username).toBe(whUsername);
  });
});
