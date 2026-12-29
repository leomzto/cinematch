import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import type { CreateEmailOptions, CreateEmailResponse } from 'resend';
import type { AppEnv } from '../../config/env.schema';
import { PrismaService } from '../../prisma/prisma.service';
import { MailController } from './mail.controller';
import { MailModule } from './mail.module';
import { MailService, sanitizeErrorMessage, type ResendClientLike } from './mail.service';
import { sanitizeHttpUrl } from './mail.templates';

function createMockConfig(overrides: Record<string, string | undefined> = {}): ConfigService<AppEnv, true> {
  const values: Record<string, string | undefined> = {
    RESEND_API_KEY: 're_test_valid_key_123',
    EMAIL_FROM: 'Claquet <noreply@claquet.test>',
    APP_URL: 'https://cinematch.example.com',
    ...overrides,
  };

  return {
    get: jest.fn((key: string) => values[key]),
  } as unknown as ConfigService<AppEnv, true>;
}

function createMockPrisma() {
  return {
    emailLog: {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'log-1' }),
      update: jest.fn().mockResolvedValue({ id: 'log-1' }),
    },
    user: {
      findUnique: jest.fn().mockResolvedValue(null),
      update: jest.fn().mockResolvedValue({ id: 'user-1' }),
    },
  };
}

interface MockResendClient extends ResendClientLike {
  emails: {
    send: jest.Mock<Promise<CreateEmailResponse>, [CreateEmailOptions]>;
  };
}

function createMockResend(): MockResendClient {
  return {
    emails: {
      send: jest.fn<Promise<CreateEmailResponse>, [CreateEmailOptions]>().mockResolvedValue({
        data: { id: 're_msg_001' },
        error: null,
        headers: null,
      }),
    },
  };
}

describe('MailModule / MailService', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_FROM;
    delete process.env.APP_URL;
    delete process.env.APP_BASE_URL;
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  describe('isConfigured', () => {
    it('retorna false quando RESEND_API_KEY está ausente, vazia ou é placeholder', () => {
      const prisma = createMockPrisma();

      const missing = new MailService(
        prisma as unknown as PrismaService,
        createMockConfig({ RESEND_API_KEY: undefined }),
      );
      expect(missing.isConfigured()).toBe(false);

      const empty = new MailService(
        prisma as unknown as PrismaService,
        createMockConfig({ RESEND_API_KEY: '   ' }),
      );
      expect(empty.isConfigured()).toBe(false);

      const placeholder = new MailService(
        prisma as unknown as PrismaService,
        createMockConfig({ RESEND_API_KEY: 're_your_resend_api_key' }),
      );
      expect(placeholder.isConfigured()).toBe(false);
    });

    it('retorna true quando RESEND_API_KEY válida está configurada', () => {
      const prisma = createMockPrisma();
      const service = new MailService(
        prisma as unknown as PrismaService,
        createMockConfig({ RESEND_API_KEY: 're_live_example_123' }),
      );
      expect(service.isConfigured()).toBe(true);
    });
  });

  describe('sendWelcomeEmail e idempotência', () => {
    it('envia e-mail de boas-vindas, grava EmailLog e atualiza welcomeEmailSentAt', async () => {
      const prisma = createMockPrisma();
      const resend = createMockResend();
      const service = new MailService(prisma as unknown as PrismaService, createMockConfig(), {
        client: resend,
        retryDelayMs: 0,
      });

      const result = await service.sendWelcomeEmail({
        id: 'user-1',
        email: 'cine@cinematch.test',
        displayName: 'Ana Silva',
        emailUnsubscribeToken: 'unsub_token_123456',
        emailNotificationsEnabled: true,
      });

      expect(result).toEqual({
        status: 'SENT',
        skipped: false,
        providerMessageId: 're_msg_001',
      });
      expect(resend.emails.send).toHaveBeenCalledTimes(1);
      const sentPayload = resend.emails.send.mock.calls[0][0];
      expect(sentPayload.to).toBe('cine@cinematch.test');
      expect(sentPayload.from).toBe('Claquet <noreply@claquet.test>');
      expect(sentPayload.html).toContain('#0f1214');
      expect(sentPayload.html).toContain('#f5b727');
      expect(sentPayload.html).toContain('/api/v1/mail/unsubscribe?token=unsub_token_123456');
      expect(sentPayload.text).toContain('Ana Silva');

      expect(prisma.emailLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: 'user-1',
          recipientEmail: 'cine@cinematch.test',
          template: 'WELCOME',
          dedupeKey: 'welcome:user-1',
          status: 'SENT',
          providerMessageId: 're_msg_001',
        }),
      });
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { welcomeEmailSentAt: expect.any(Date) },
      });
    });

    it('retorna SKIPPED_DUPLICATE na segunda chamada com mesmo dedupeKey sem chamar Resend', async () => {
      const prisma = createMockPrisma();
      prisma.emailLog.findUnique.mockResolvedValueOnce({ id: 'log-existing', status: 'SENT' });
      const resend = createMockResend();
      const service = new MailService(prisma as unknown as PrismaService, createMockConfig(), {
        client: resend,
        retryDelayMs: 0,
      });

      const result = await service.sendWelcomeEmail({
        id: 'user-1',
        email: 'cine@cinematch.test',
        displayName: 'Ana Silva',
        emailNotificationsEnabled: true,
      });

      expect(result).toEqual({
        status: 'SKIPPED_DUPLICATE',
        skipped: true,
      });
      expect(resend.emails.send).not.toHaveBeenCalled();
      expect(prisma.emailLog.create).not.toHaveBeenCalled();
      expect(prisma.user.update).not.toHaveBeenCalled();
    });
  });

  describe('segurança e escape HTML', () => {
    it('escapa tags <script> e payloads XSS em displayName e título de conteúdo', async () => {
      const prisma = createMockPrisma();
      const resend = createMockResend();
      const service = new MailService(prisma as unknown as PrismaService, createMockConfig(), {
        client: resend,
        retryDelayMs: 0,
      });

      await service.sendReleaseAlertEmail({
        userId: 'user-xss',
        email: 'xss@cinematch.test',
        displayName: '<script>alert("name")</script>',
        title: '<img src=x onerror="alert(1)">O Poderoso Chefão',
        contentType: 'MOVIE',
        contentId: 42,
        emailNotificationsEnabled: true,
        emailUnsubscribeToken: 'token_abc_123456',
        dedupeKey: 'release:user-xss:42',
      });

      const sentPayload = resend.emails.send.mock.calls[0][0];
      expect(sentPayload.html).not.toContain('<script>');
      expect(sentPayload.html).not.toContain('<img src=x');
      expect(sentPayload.html).toContain('&lt;script&gt;alert(&quot;name&quot;)&lt;/script&gt;');
      expect(sentPayload.html).toContain('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;O Poderoso Chefão');
    });

    it('rejeita URLs não-HTTP (javascript:) e sanitiza segredos de mensagens de erro', () => {
      expect(sanitizeHttpUrl('javascript:alert(1)')).toBe('http://localhost:3000');
      expect(sanitizeErrorMessage('Falha com chave re_secret_123456789 e <b>html</b>')).toBe(
        'Falha com chave re_[REDACTED] e html',
      );
    });
  });

  describe('comportamento sem RESEND_API_KEY e retries', () => {
    it('retorna SKIPPED_NOT_CONFIGURED e registra EmailLog quando RESEND_API_KEY está ausente', async () => {
      const prisma = createMockPrisma();
      const resend = createMockResend();
      const service = new MailService(
        prisma as unknown as PrismaService,
        createMockConfig({ RESEND_API_KEY: undefined }),
        { client: resend, retryDelayMs: 0 },
      );

      const result = await service.sendWelcomeEmail({
        id: 'user-no-key',
        email: 'semchave@cinematch.test',
        emailNotificationsEnabled: true,
      });

      expect(result).toEqual({
        status: 'SKIPPED_NOT_CONFIGURED',
        skipped: true,
      });
      expect(resend.emails.send).not.toHaveBeenCalled();
      expect(prisma.emailLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          status: 'SKIPPED_NOT_CONFIGURED',
          dedupeKey: 'welcome:user-no-key',
        }),
      });
    });

    it('realiza retry em falhas transitórias (500 e 429) e conclui com SENT na 3ª tentativa', async () => {
      const prisma = createMockPrisma();
      const resend = createMockResend();
      resend.emails.send
        .mockResolvedValueOnce({
          data: null,
          error: { message: 'Internal Server Error', statusCode: 500, name: 'internal_server_error' },
          headers: null,
        })
        .mockResolvedValueOnce({
          data: null,
          error: { message: 'Too Many Requests', statusCode: 429, name: 'rate_limit_exceeded' },
          headers: null,
        })
        .mockResolvedValueOnce({
          data: { id: 're_msg_retry_ok' },
          error: null,
          headers: null,
        });

      const service = new MailService(prisma as unknown as PrismaService, createMockConfig(), {
        client: resend,
        retryDelayMs: 0,
      });

      const result = await service.sendSecurityAlertEmail({
        userId: 'user-retry',
        email: 'retry@cinematch.test',
        displayName: 'Lucas',
        eventType: 'NEW_DEVICE_LOGIN',
      });

      expect(resend.emails.send).toHaveBeenCalledTimes(3);
      expect(result).toEqual({
        status: 'SENT',
        skipped: false,
        providerMessageId: 're_msg_retry_ok',
      });
    });

    it('falha imediatamente em erro 400 sem realizar retry', async () => {
      const prisma = createMockPrisma();
      const resend = createMockResend();
      resend.emails.send.mockResolvedValueOnce({
        data: null,
        error: { message: 'Invalid recipient email', statusCode: 400, name: 'validation_error' },
        headers: null,
      });

      const service = new MailService(prisma as unknown as PrismaService, createMockConfig(), {
        client: resend,
        retryDelayMs: 0,
      });

      const result = await service.sendSecurityAlertEmail({
        userId: 'user-400',
        email: 'invalido',
        eventType: 'ACCOUNT_LINKED',
      });

      expect(resend.emails.send).toHaveBeenCalledTimes(1);
      expect(result.status).toBe('FAILED');
      expect(result.skipped).toBe(false);
      expect(prisma.emailLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          status: 'FAILED',
          errorMessage: 'Invalid recipient email',
        }),
      });
    });
  });

  describe('opt-out e e-mails críticos de segurança', () => {
    it('respeita emailNotificationsEnabled = false em sendReleaseAlertEmail e sendCoopInviteEmail', async () => {
      const prisma = createMockPrisma();
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-optout',
        emailNotificationsEnabled: false,
        emailUnsubscribeToken: 'tok_coop_123456',
      });
      const resend = createMockResend();
      const service = new MailService(prisma as unknown as PrismaService, createMockConfig(), {
        client: resend,
        retryDelayMs: 0,
      });

      const releaseResult = await service.sendReleaseAlertEmail({
        userId: 'user-optout',
        email: 'optout@cinematch.test',
        title: 'Interestelar',
        contentType: 'MOVIE',
        emailNotificationsEnabled: false,
        dedupeKey: 'release:user-optout:1',
      });

      expect(releaseResult).toEqual({
        status: 'SKIPPED_UNSUBSCRIBED',
        skipped: true,
      });

      const coopResult = await service.sendCoopInviteEmail({
        inviterName: 'Carlos',
        recipientEmail: 'optout@cinematch.test',
        roomCode: 'AB12CD',
        userId: 'user-optout',
        dedupeKey: 'coop:user-optout:AB12CD',
      });

      expect(coopResult).toEqual({
        status: 'SKIPPED_UNSUBSCRIBED',
        skipped: true,
      });
      expect(resend.emails.send).not.toHaveBeenCalled();
    });

    it('envia sendSecurityAlertEmail mesmo quando usuário desativou notificações', async () => {
      const prisma = createMockPrisma();
      prisma.user.findUnique.mockResolvedValue({
        emailNotificationsEnabled: false,
        emailUnsubscribeToken: 'tok_sec_123456',
      });
      const resend = createMockResend();
      const service = new MailService(prisma as unknown as PrismaService, createMockConfig(), {
        client: resend,
        retryDelayMs: 0,
      });

      const result = await service.sendSecurityAlertEmail({
        userId: 'user-optout',
        email: 'optout@cinematch.test',
        eventType: 'DELETION_REQUESTED',
        details: 'Solicitação iniciada via configurações.',
      });

      expect(result.status).toBe('SENT');
      expect(resend.emails.send).toHaveBeenCalledTimes(1);
    });
  });

  describe('unsubscribeByToken e MailController', () => {
    it('desativa emailNotificationsEnabled quando token é válido e trata repetição idempotente', async () => {
      const prisma = createMockPrisma();
      prisma.user.findUnique
        .mockResolvedValueOnce({ id: 'user-unsub', emailNotificationsEnabled: true })
        .mockResolvedValueOnce({ id: 'user-unsub', emailNotificationsEnabled: false });

      const service = new MailService(prisma as unknown as PrismaService, createMockConfig());
      const controller = new MailController(service);

      const first = await controller.unsubscribe('valid_unsub_token_123');
      expect(first).toEqual({
        success: true,
        alreadyUnsubscribed: false,
        message: 'Inscrição em notificações por e-mail cancelada com sucesso.',
      });
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-unsub' },
        data: { emailNotificationsEnabled: false },
      });

      const second = await controller.unsubscribe('valid_unsub_token_123');
      expect(second).toEqual({
        success: true,
        alreadyUnsubscribed: true,
        message: 'Você já havia cancelado o recebimento de notificações por e-mail.',
      });
      expect(prisma.user.update).toHaveBeenCalledTimes(1);
    });

    it('lança NotFoundException para token inexistente e BadRequestException para ausente/inválido', async () => {
      const prisma = createMockPrisma();
      prisma.user.findUnique.mockResolvedValue(null);
      const service = new MailService(prisma as unknown as PrismaService, createMockConfig());
      const controller = new MailController(service);

      await expect(service.unsubscribeByToken('')).rejects.toThrow(BadRequestException);
      await expect(service.unsubscribeByToken('unknown_token_1234')).rejects.toThrow(NotFoundException);

      await expect(controller.unsubscribe(undefined)).rejects.toThrow(BadRequestException);
      await expect(controller.unsubscribe('abc')).rejects.toThrow(BadRequestException);
      await expect(controller.unsubscribe('<script>alert(1)</script>')).rejects.toThrow(BadRequestException);
    });
  });

  describe('NestJS DI e Coop / erro de rede', () => {
    it('instancia MailModule via TestingModule sem ConfigService ou RESEND_API_KEY sem lançar erro', async () => {
      const prisma = createMockPrisma();
      const moduleRef = await Test.createTestingModule({
        imports: [MailModule],
      })
        .useMocker((token) => {
          if (token === PrismaService) {
            return prisma;
          }
          return undefined;
        })
        .compile();

      const service = moduleRef.get(MailService);
      const controller = moduleRef.get(MailController);

      expect(service).toBeDefined();
      expect(controller).toBeDefined();
      expect(service.isConfigured()).toBe(false);
    });

    it('envia convite Coop com escape HTML e faz retry quando ocorre exceção de rede', async () => {
      const prisma = createMockPrisma();
      prisma.user.findUnique.mockResolvedValueOnce({
        emailNotificationsEnabled: true,
        emailUnsubscribeToken: 'coop_unsub_123456',
      });
      const resend = createMockResend();
      resend.emails.send
        .mockRejectedValueOnce(new Error('ECONNRESET'))
        .mockResolvedValueOnce({
          data: { id: 're_msg_coop_ok' },
          error: null,
          headers: null,
        });

      const service = new MailService(prisma as unknown as PrismaService, createMockConfig(), {
        client: resend,
        retryDelayMs: 0,
      });

      const result = await service.sendCoopInviteEmail({
        inviterName: '<b>João</b>',
        recipientEmail: 'amigo@cinematch.test',
        roomCode: 'CINE99',
        roomTitle: 'Maratona <script>bad()</script>',
        userId: 'user-coop-1',
        dedupeKey: 'coop:user-coop-1:CINE99',
      });

      expect(resend.emails.send).toHaveBeenCalledTimes(2);
      expect(result).toEqual({
        status: 'SENT',
        skipped: false,
        providerMessageId: 're_msg_coop_ok',
      });

      const payload = resend.emails.send.mock.calls[0][0];
      expect(payload.html).not.toContain('<script>');
      expect(payload.html).toContain('&lt;b&gt;João&lt;/b&gt;');
      expect(payload.html).toContain('Maratona &lt;script&gt;bad()&lt;/script&gt;');
      expect(payload.html).toContain('/coop/CINE99');
      expect(payload.html).toContain('/api/v1/mail/unsubscribe?token=coop_unsub_123456');
    });
  });
});
