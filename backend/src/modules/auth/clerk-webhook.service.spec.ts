import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { createHmac } from 'node:crypto';
import type { AppEnv } from '../../config/env.schema';
import type { PrismaService } from '../../prisma/prisma.service';
import type { AuthService } from './auth.service';
import { ClerkWebhookService } from './clerk-webhook.service';

const TEST_SIGNING_SECRET = 'whsec_dGVzdC1jaW5lbWF0Y2gtd2ViaG9vay1zZWNyZXQ=';

function signSvixPayload(secret: string, svixId: string, payload: unknown) {
  const body = JSON.stringify(payload);
  const ts = String(Math.floor(Date.now() / 1000));
  const rawSecret = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const sig = createHmac('sha256', rawSecret)
    .update(`${svixId}.${ts}.${body}`)
    .digest('base64');
  return {
    body,
    headers: {
      'svix-id': svixId,
      'svix-timestamp': ts,
      'svix-signature': `v1,${sig}`,
    },
  };
}

describe('ClerkWebhookService (Svix signature, idempotency & data preservation)', () => {
  function makeConfig(secret?: string): ConfigService<AppEnv, true> {
    return {
      get: (key: string) =>
        key === 'CLERK_WEBHOOK_SIGNING_SECRET' ? secret : undefined,
    } as unknown as ConfigService<AppEnv, true>;
  }

  it('falha com 503 se CLERK_WEBHOOK_SIGNING_SECRET não estiver configurado', async () => {
    const service = new ClerkWebhookService(
      makeConfig(undefined),
      {} as PrismaService,
      {} as AuthService,
    );

    await expect(
      service.processWebhook('{}', {
        'svix-id': 'msg_1',
        'svix-timestamp': '1700000000',
        'svix-signature': 'v1,abc',
      }),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('rejeita assinatura Svix inválida ou cabeçalhos ausentes', async () => {
    const service = new ClerkWebhookService(
      makeConfig(TEST_SIGNING_SECRET),
      {} as PrismaService,
      {} as AuthService,
    );

    await expect(
      service.processWebhook('{"type":"user.created"}', {
        'svix-id': 'msg_bad',
        'svix-timestamp': String(Math.floor(Date.now() / 1000)),
        'svix-signature': 'v1,invalid_sig',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.processWebhook('{"type":"user.created"}', {}),
    ).rejects.toThrow(BadRequestException);
  });

  it('processa evento assinado user.created uma única vez e ignora duplicata (idempotência)', async () => {
    const processedEvents = new Map<string, { id: string; status: string }>();
    const prisma = {
      clerkWebhookEvent: {
        findUnique: jest.fn(async ({ where }: { where: { id: string } }) =>
          processedEvents.get(where.id) ?? null,
        ),
        upsert: jest.fn(async ({ where, create }: { where: { id: string }; create: { id: string; status: string } }) => {
          processedEvents.set(where.id, { id: create.id, status: create.status });
          return processedEvents.get(where.id);
        }),
      },
    } as unknown as PrismaService;

    const authService = {
      resolveOrProvisionClerkIdentity: jest.fn().mockResolvedValue({
        id: 'internal-uuid-99',
        username: 'marina',
      }),
      syncUserFromClerkWebhook: jest.fn(),
      unlinkClerkUserFromWebhook: jest.fn(),
    } as unknown as AuthService;

    const service = new ClerkWebhookService(
      makeConfig(TEST_SIGNING_SECRET),
      prisma,
      authService,
    );

    const payload = {
      type: 'user.created',
      object: 'event',
      data: {
        id: 'user_clerk_99',
        external_id: null,
        username: 'marina',
        first_name: 'Marina',
        last_name: 'Silva',
        has_image: false,
        image_url: '',
        password_enabled: true,
        primary_email_address_id: 'email_1',
        email_addresses: [
          {
            id: 'email_1',
            email_address: 'marina@cinematch.dev',
            verification: { status: 'verified' },
          },
        ],
        external_accounts: [],
      },
    };

    const signed = signSvixPayload(TEST_SIGNING_SECRET, 'msg_idem_1', payload);

    const first = await service.processWebhook(signed.body, signed.headers);
    expect(first.ok).toBe(true);
    expect(first.duplicate).toBeUndefined();
    expect(authService.resolveOrProvisionClerkIdentity).toHaveBeenCalledTimes(1);

    const duplicate = await service.processWebhook(signed.body, signed.headers);
    expect(duplicate).toEqual({
      ok: true,
      duplicate: true,
      eventType: 'user.created',
      action: 'skipped_duplicate',
    });
    expect(authService.resolveOrProvisionClerkIdentity).toHaveBeenCalledTimes(1);
  });

  it('ao receber user.deleted chama apenas unlinkClerkUserFromWebhook preservando histórico interno', async () => {
    const prisma = {
      clerkWebhookEvent: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({}),
      },
    } as unknown as PrismaService;

    const authService = {
      resolveOrProvisionClerkIdentity: jest.fn(),
      syncUserFromClerkWebhook: jest.fn(),
      unlinkClerkUserFromWebhook: jest.fn().mockResolvedValue({
        unlinked: true,
        userId: 'internal-uuid-1',
      }),
    } as unknown as AuthService;

    const service = new ClerkWebhookService(
      makeConfig(TEST_SIGNING_SECRET),
      prisma,
      authService,
    );

    const signed = signSvixPayload(TEST_SIGNING_SECRET, 'msg_del_1', {
      type: 'user.deleted',
      object: 'event',
      data: { id: 'user_clerk_1', deleted: true },
    });

    const result = await service.processWebhook(signed.body, signed.headers);
    expect(result.action).toBe('unlinked_preserving_data:internal-uuid-1');
    expect(authService.unlinkClerkUserFromWebhook).toHaveBeenCalledWith('user_clerk_1');
  });
});
