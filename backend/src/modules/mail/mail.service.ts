import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend, type CreateEmailOptions, type CreateEmailResponse } from 'resend';
import type { AppEnv } from '../../config/env.schema';
import { PrismaService } from '../../prisma/prisma.service';
import {
  buildUnsubscribeUrl,
  renderCoopInviteEmail,
  renderReleaseAlertEmail,
  renderSecurityAlertEmail,
  renderWelcomeEmail,
  sanitizeHttpUrl,
  sanitizeSubject,
  type RenderedEmail,
  type SecurityAlertEventType,
} from './mail.templates';

export type MailSendStatus =
  | 'SENT'
  | 'SKIPPED_NOT_CONFIGURED'
  | 'SKIPPED_DUPLICATE'
  | 'SKIPPED_UNSUBSCRIBED'
  | 'FAILED';

export interface MailSendResult {
  status: MailSendStatus;
  skipped: boolean;
  providerMessageId?: string | null;
  error?: string;
}

export interface ResendClientLike {
  emails: {
    send(payload: CreateEmailOptions): Promise<CreateEmailResponse>;
  };
}

export interface MailServiceOptions {
  client?: ResendClientLike;
  retryDelayMs?: number;
  maxRetries?: number;
}

export const MAIL_MODULE_OPTIONS = 'MAIL_MODULE_OPTIONS';

const DEFAULT_EMAIL_FROM = 'Claquet <onboarding@resend.dev>';
const DEFAULT_APP_URL = 'http://localhost:3000';
const PLACEHOLDER_RESEND_KEYS = new Set(['re_your_resend_api_key', 'your_resend_api_key']);
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_RETRY_DELAY_MS = 200;

interface ClassifiedError {
  message: string;
  transient: boolean;
}

/**
 * Remove segredos, tokens e HTML bruto de mensagens de erro antes de logar ou gravar em banco.
 */
export function sanitizeErrorMessage(raw: unknown): string {
  let message = 'Erro desconhecido ao enviar e-mail.';
  if (typeof raw === 'string' && raw.trim()) {
    message = raw;
  } else if (raw instanceof Error && raw.message) {
    message = raw.message;
  } else if (raw && typeof raw === 'object' && 'message' in raw) {
    const candidate = (raw as { message?: unknown }).message;
    if (typeof candidate === 'string' && candidate.trim()) {
      message = candidate;
    }
  }

  return message
    .replace(/re_[A-Za-z0-9_-]{6,}/g, 're_[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/([?&]token=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500);
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private cachedClient: ResendClientLike | null = null;
  private cachedApiKey: string | null = null;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() @Inject(ConfigService) private readonly config?: ConfigService<AppEnv, true>,
    @Optional() @Inject(MAIL_MODULE_OPTIONS) private readonly options?: MailServiceOptions,
  ) {}

  private getConfigValue(key: string): string | undefined {
    try {
      const fromConfig = this.config?.get(key as never);
      if (typeof fromConfig === 'string' && fromConfig.trim().length > 0) {
        return fromConfig.trim();
      }
    } catch {
      // ConfigService tipado pode não declarar chaves opcionais fora do schema
    }
    const fromEnv = process.env[key];
    return typeof fromEnv === 'string' && fromEnv.trim().length > 0 ? fromEnv.trim() : undefined;
  }

  private getResendApiKey(): string | undefined {
    const key = this.getConfigValue('RESEND_API_KEY');
    if (!key || PLACEHOLDER_RESEND_KEYS.has(key)) {
      return undefined;
    }
    return key;
  }

  private getEmailFrom(): string {
    return this.getConfigValue('EMAIL_FROM') ?? DEFAULT_EMAIL_FROM;
  }

  private getAppUrl(): string {
    const raw = this.getConfigValue('APP_URL') ?? this.getConfigValue('APP_BASE_URL');
    return sanitizeHttpUrl(raw, DEFAULT_APP_URL);
  }

  private getMaxRetries(): number {
    const configured = this.options?.maxRetries;
    if (typeof configured === 'number' && Number.isInteger(configured) && configured >= 0) {
      return configured;
    }
    return DEFAULT_MAX_RETRIES;
  }

  private getRetryDelayMs(): number {
    const configured = this.options?.retryDelayMs;
    if (typeof configured === 'number' && Number.isFinite(configured) && configured >= 0) {
      return configured;
    }
    return DEFAULT_RETRY_DELAY_MS;
  }

  /**
   * Retorna true apenas quando RESEND_API_KEY existe, não está vazia e não é placeholder.
   */
  isConfigured(): boolean {
    return Boolean(this.getResendApiKey());
  }

  /**
   * Fábrica protegida para permitir inicialização lazy e substituição em testes se necessário.
   */
  protected createResendClient(apiKey: string): ResendClientLike {
    return new Resend(apiKey);
  }

  protected sleep(ms: number): Promise<void> {
    if (ms <= 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private getClient(): ResendClientLike | null {
    if (this.options?.client) {
      return this.options.client;
    }
    const apiKey = this.getResendApiKey();
    if (!apiKey) {
      return null;
    }
    if (!this.cachedClient || this.cachedApiKey !== apiKey) {
      this.cachedClient = this.createResendClient(apiKey);
      this.cachedApiKey = apiKey;
    }
    return this.cachedClient;
  }

  private classifyResendError(error: {
    message?: unknown;
    statusCode?: number | null;
    name?: unknown;
  }): ClassifiedError {
    const statusCode = typeof error.statusCode === 'number' ? error.statusCode : null;
    const name = typeof error.name === 'string' ? error.name : '';
    const message = sanitizeErrorMessage(error);

    if (statusCode !== null) {
      const transient = statusCode === 429 || statusCode >= 500;
      return { message, transient };
    }

    if (name === 'missing_required_field' || name === 'invalid_parameter' || name === 'validation_error') {
      return { message, transient: false };
    }

    return { message, transient: true };
  }

  private classifyThrownError(err: unknown): ClassifiedError {
    const candidate = err as { statusCode?: unknown; status?: unknown; response?: { status?: unknown } } | null;
    const rawStatus = candidate?.statusCode ?? candidate?.status ?? candidate?.response?.status;
    const statusCode = typeof rawStatus === 'number' ? rawStatus : null;
    const message = sanitizeErrorMessage(err);

    if (statusCode !== null) {
      return {
        message,
        transient: statusCode === 429 || statusCode >= 500,
      };
    }

    return { message, transient: true };
  }

  private async findExistingLogByDedupeKey(dedupeKey?: string) {
    if (!dedupeKey) {
      return null;
    }
    return this.prisma.emailLog.findUnique({
      where: { dedupeKey },
      select: { id: true, status: true },
    });
  }

  private async persistEmailLog(params: {
    existingLogId?: string | null;
    userId?: string | null;
    recipientEmail: string;
    template: string;
    subject: string;
    dedupeKey?: string;
    status: Exclude<MailSendStatus, 'SKIPPED_DUPLICATE'>;
    providerMessageId?: string | null;
    errorMessage?: string | null;
    metadata?: Record<string, string | number | boolean | null>;
  }): Promise<void> {
    const data = {
      userId: params.userId ?? null,
      recipientEmail: params.recipientEmail,
      template: params.template,
      subject: sanitizeSubject(params.subject, 200),
      dedupeKey: params.dedupeKey ?? null,
      status: params.status,
      providerMessageId: params.providerMessageId ?? null,
      errorMessage: params.errorMessage ? sanitizeErrorMessage(params.errorMessage) : null,
      metadata: params.metadata ?? undefined,
    };

    if (params.existingLogId && typeof this.prisma.emailLog.update === 'function') {
      await this.prisma.emailLog.update({
        where: { id: params.existingLogId },
        data,
      });
      return;
    }

    await this.prisma.emailLog.create({ data });
  }

  private async resolveUserNotificationState(
    userId?: string | null,
    knownEnabled?: boolean,
    knownToken?: string | null,
  ): Promise<{ enabled: boolean; unsubscribeToken: string | null }> {
    const shouldQueryEnabled = knownEnabled === undefined;
    const shouldQueryToken = knownToken === undefined;

    if (!userId || (!shouldQueryEnabled && !shouldQueryToken) || typeof this.prisma.user?.findUnique !== 'function') {
      return {
        enabled: knownEnabled ?? true,
        unsubscribeToken: knownToken ?? null,
      };
    }

    const record = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { emailNotificationsEnabled: true, emailUnsubscribeToken: true },
    });

    return {
      enabled: knownEnabled ?? record?.emailNotificationsEnabled ?? true,
      unsubscribeToken: knownToken !== undefined ? knownToken : (record?.emailUnsubscribeToken ?? null),
    };
  }

  private async dispatchEmail(params: {
    template: 'WELCOME' | 'SECURITY_ALERT' | 'RELEASE_ALERT' | 'COOP_INVITE';
    recipientEmail: string;
    userId?: string | null;
    dedupeKey?: string;
    respectOptOut: boolean;
    emailNotificationsEnabled?: boolean;
    render: () => RenderedEmail;
    metadata?: Record<string, string | number | boolean | null>;
  }): Promise<MailSendResult> {
    const recipientEmail = params.recipientEmail.trim();
    const existingLog = await this.findExistingLogByDedupeKey(params.dedupeKey);

    if (existingLog?.status === 'SENT') {
      return {
        status: 'SKIPPED_DUPLICATE',
        skipped: true,
      };
    }

    const rendered = params.render();

    if (params.respectOptOut && params.emailNotificationsEnabled === false) {
      await this.persistEmailLog({
        existingLogId: existingLog?.id,
        userId: params.userId,
        recipientEmail,
        template: params.template,
        subject: rendered.subject,
        dedupeKey: params.dedupeKey,
        status: 'SKIPPED_UNSUBSCRIBED',
        metadata: params.metadata,
      });

      return {
        status: 'SKIPPED_UNSUBSCRIBED',
        skipped: true,
      };
    }

    if (!this.isConfigured()) {
      this.logger.warn(`Envio ignorado (${params.template}): RESEND_API_KEY não configurada.`);
      await this.persistEmailLog({
        existingLogId: existingLog?.id,
        userId: params.userId,
        recipientEmail,
        template: params.template,
        subject: rendered.subject,
        dedupeKey: params.dedupeKey,
        status: 'SKIPPED_NOT_CONFIGURED',
        errorMessage: 'RESEND_API_KEY não configurada.',
        metadata: params.metadata,
      });

      return {
        status: 'SKIPPED_NOT_CONFIGURED',
        skipped: true,
      };
    }

    if (!recipientEmail) {
      const errorMessage = 'Endereço de e-mail do destinatário ausente.';
      await this.persistEmailLog({
        existingLogId: existingLog?.id,
        userId: params.userId,
        recipientEmail: '',
        template: params.template,
        subject: rendered.subject,
        dedupeKey: params.dedupeKey,
        status: 'FAILED',
        errorMessage,
        metadata: params.metadata,
      });

      return {
        status: 'FAILED',
        skipped: false,
        error: errorMessage,
      };
    }

    const client = this.getClient();
    if (!client) {
      const errorMessage = 'Cliente Resend indisponível.';
      await this.persistEmailLog({
        existingLogId: existingLog?.id,
        userId: params.userId,
        recipientEmail,
        template: params.template,
        subject: rendered.subject,
        dedupeKey: params.dedupeKey,
        status: 'SKIPPED_NOT_CONFIGURED',
        errorMessage,
        metadata: params.metadata,
      });
      return {
        status: 'SKIPPED_NOT_CONFIGURED',
        skipped: true,
      };
    }

    const maxRetries = this.getMaxRetries();
    const baseDelayMs = this.getRetryDelayMs();
    const payload: CreateEmailOptions = {
      from: this.getEmailFrom(),
      to: recipientEmail,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    };

    let lastError = 'Falha desconhecida ao enviar e-mail.';

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        const response = await client.emails.send(payload);

        if (!response.error && response.data?.id) {
          await this.persistEmailLog({
            existingLogId: existingLog?.id,
            userId: params.userId,
            recipientEmail,
            template: params.template,
            subject: rendered.subject,
            dedupeKey: params.dedupeKey,
            status: 'SENT',
            providerMessageId: response.data.id,
            metadata: params.metadata,
          });

          return {
            status: 'SENT',
            skipped: false,
            providerMessageId: response.data.id,
          };
        }

        const classified = response.error
          ? this.classifyResendError(response.error)
          : { message: 'Resposta inválida da API Resend sem identificador.', transient: true };

        lastError = classified.message;
        if (!classified.transient || attempt >= maxRetries) {
          break;
        }
      } catch (err) {
        const classified = this.classifyThrownError(err);
        lastError = classified.message;
        if (!classified.transient || attempt >= maxRetries) {
          break;
        }
      }

      await this.sleep(baseDelayMs * Math.pow(2, attempt));
    }

    this.logger.error(`Falha ao enviar e-mail (${params.template}): ${lastError}`);
    await this.persistEmailLog({
      existingLogId: existingLog?.id,
      userId: params.userId,
      recipientEmail,
      template: params.template,
      subject: rendered.subject,
      dedupeKey: params.dedupeKey,
      status: 'FAILED',
      errorMessage: lastError,
      metadata: params.metadata,
    });

    return {
      status: 'FAILED',
      skipped: false,
      error: lastError,
    };
  }

  async sendWelcomeEmail(user: {
    id: string;
    email: string;
    displayName?: string | null;
    username?: string | null;
    emailUnsubscribeToken?: string | null;
    emailNotificationsEnabled?: boolean;
  }): Promise<MailSendResult> {
    const state = await this.resolveUserNotificationState(
      user.id,
      user.emailNotificationsEnabled,
      user.emailUnsubscribeToken,
    );
    const appUrl = this.getAppUrl();
    const unsubscribeUrl = buildUnsubscribeUrl(appUrl, state.unsubscribeToken);
    const recipientName = user.displayName?.trim() || user.username?.trim() || 'cinéfilo';

    const result = await this.dispatchEmail({
      template: 'WELCOME',
      recipientEmail: user.email,
      userId: user.id,
      dedupeKey: `welcome:${user.id}`,
      respectOptOut: true,
      emailNotificationsEnabled: state.enabled,
      render: () =>
        renderWelcomeEmail({
          recipientName,
          appUrl,
          unsubscribeUrl,
        }),
    });

    if (result.status === 'SENT' && typeof this.prisma.user?.update === 'function') {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { welcomeEmailSentAt: new Date() },
      });
    }

    return result;
  }

  async sendSecurityAlertEmail(params: {
    userId: string;
    email: string;
    displayName?: string | null;
    eventType: SecurityAlertEventType;
    details?: string;
    dedupeKey?: string;
  }): Promise<MailSendResult> {
    const appUrl = this.getAppUrl();
    const recipientName = params.displayName?.trim() || 'usuário';

    return this.dispatchEmail({
      template: 'SECURITY_ALERT',
      recipientEmail: params.email,
      userId: params.userId,
      dedupeKey: params.dedupeKey,
      respectOptOut: false,
      metadata: { eventType: params.eventType },
      render: () =>
        renderSecurityAlertEmail({
          recipientName,
          eventType: params.eventType,
          details: params.details,
          appUrl,
        }),
    });
  }

  async sendReleaseAlertEmail(params: {
    userId: string;
    email: string;
    displayName?: string | null;
    title: string;
    contentType: 'MOVIE' | 'SERIES';
    tmdbId?: number;
    contentId?: number;
    releaseDate?: string | null;
    episodeLabel?: string | null;
    emailUnsubscribeToken?: string | null;
    emailNotificationsEnabled?: boolean;
    dedupeKey: string;
  }): Promise<MailSendResult> {
    const state = await this.resolveUserNotificationState(
      params.userId,
      params.emailNotificationsEnabled,
      params.emailUnsubscribeToken,
    );
    const appUrl = this.getAppUrl();
    const unsubscribeUrl = buildUnsubscribeUrl(appUrl, state.unsubscribeToken);
    const recipientName = params.displayName?.trim() || 'cinéfilo';

    return this.dispatchEmail({
      template: 'RELEASE_ALERT',
      recipientEmail: params.email,
      userId: params.userId,
      dedupeKey: params.dedupeKey,
      respectOptOut: true,
      emailNotificationsEnabled: state.enabled,
      metadata: {
        contentType: params.contentType,
        tmdbId: params.tmdbId ?? null,
        contentId: params.contentId ?? null,
      },
      render: () =>
        renderReleaseAlertEmail({
          recipientName,
          title: params.title,
          contentType: params.contentType,
          contentId: params.contentId,
          releaseDate: params.releaseDate,
          episodeLabel: params.episodeLabel,
          appUrl,
          unsubscribeUrl,
        }),
    });
  }

  async sendCoopInviteEmail(params: {
    inviterName: string;
    recipientEmail: string;
    roomCode: string;
    roomTitle?: string | null;
    userId?: string | null;
    dedupeKey?: string;
  }): Promise<MailSendResult> {
    const normalizedEmail = params.recipientEmail.trim().toLowerCase();
    const recipient = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: {
        id: true,
        emailNotificationsEnabled: true,
        emailUnsubscribeToken: true,
      },
    });
    const state = await this.resolveUserNotificationState(
      recipient?.id ?? null,
      recipient?.emailNotificationsEnabled,
      recipient?.emailUnsubscribeToken,
    );
    const appUrl = this.getAppUrl();
    const unsubscribeUrl = buildUnsubscribeUrl(appUrl, state.unsubscribeToken);

    return this.dispatchEmail({
      template: 'COOP_INVITE',
      recipientEmail: params.recipientEmail,
      userId: recipient?.id ?? null,
      dedupeKey: params.dedupeKey,
      respectOptOut: Boolean(recipient),
      emailNotificationsEnabled: state.enabled,
      metadata: {
        roomCode: params.roomCode,
      },
      render: () =>
        renderCoopInviteEmail({
          inviterName: params.inviterName,
          roomCode: params.roomCode,
          roomTitle: params.roomTitle,
          appUrl,
          unsubscribeUrl,
        }),
    });
  }

  async unsubscribeByToken(token: string): Promise<{ success: boolean; alreadyUnsubscribed: boolean }> {
    const normalizedToken = typeof token === 'string' ? token.trim() : '';
    if (!normalizedToken) {
      throw new BadRequestException('Token de descadastro ausente ou inválido.');
    }

    const user = await this.prisma.user.findUnique({
      where: { emailUnsubscribeToken: normalizedToken },
      select: { id: true, emailNotificationsEnabled: true },
    });

    if (!user) {
      throw new NotFoundException('Token de descadastro não encontrado.');
    }

    if (!user.emailNotificationsEnabled) {
      return { success: true, alreadyUnsubscribed: true };
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { emailNotificationsEnabled: false },
    });

    return { success: true, alreadyUnsubscribed: false };
  }
}
