import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { UserJSON, WebhookEvent } from '@clerk/backend';
import { verifyWebhook } from '@clerk/backend/webhooks';
import type { AppEnv } from '../../config/env.schema';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthService } from './auth.service';
import {
  isApplePrivateRelayEmail,
  type ClerkExternalIdentitySummary,
} from './clerk-token-verifier.service';

export interface ClerkWebhookHeaders {
  'svix-id'?: string;
  'svix-timestamp'?: string;
  'svix-signature'?: string;
}

@Injectable()
export class ClerkWebhookService {
  private readonly logger = new Logger(ClerkWebhookService.name);

  constructor(
    private readonly config: ConfigService<AppEnv, true>,
    private readonly prisma: PrismaService,
    private readonly authService: AuthService,
  ) {}

  async verifyAndParseEvent(
    rawPayload: Buffer | string,
    headers: ClerkWebhookHeaders,
  ): Promise<WebhookEvent> {
    const signingSecret = this.config.get('CLERK_WEBHOOK_SIGNING_SECRET', { infer: true });
    if (!signingSecret) {
      throw new ServiceUnavailableException(
        'CLERK_WEBHOOK_SIGNING_SECRET não configurado no servidor.',
      );
    }

    const svixId = headers['svix-id']?.trim();
    const svixTimestamp = headers['svix-timestamp']?.trim();
    const svixSignature = headers['svix-signature']?.trim();
    if (!svixId || !svixTimestamp || !svixSignature) {
      throw new BadRequestException('Cabeçalhos Svix ausentes na requisição do webhook Clerk.');
    }

    const payloadString = Buffer.isBuffer(rawPayload) ? rawPayload.toString('utf8') : rawPayload;
    if (!payloadString || payloadString.trim().length === 0) {
      throw new BadRequestException('Corpo do webhook Clerk vazio.');
    }

    try {
      const request = new Request('https://cinematch.internal/api/v1/webhooks/clerk', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'svix-id': svixId,
          'svix-timestamp': svixTimestamp,
          'svix-signature': svixSignature,
        },
        body: payloadString,
      });
      return await verifyWebhook(request, { signingSecret });
    } catch (err) {
      this.logger.warn(
        `Assinatura Svix inválida no webhook Clerk (${svixId}): ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      throw new BadRequestException('Assinatura do webhook Clerk inválida.');
    }
  }

  private mapWebhookUserInput(userJson: UserJSON) {
    const emails = userJson.email_addresses ?? [];
    const primaryEmail =
      emails.find((item) => item.id === userJson.primary_email_address_id) ?? emails[0];
    const email = primaryEmail?.email_address?.trim().toLowerCase() ?? null;
    const emailVerified = primaryEmail?.verification?.status === 'verified';

    const externalAccounts: ClerkExternalIdentitySummary[] = (userJson.external_accounts ?? [])
      .filter((acc) => acc.verification?.status === 'verified')
      .map((acc) => ({
        id: acc.id,
        provider: acc.provider,
        emailAddress: acc.email_address?.trim().toLowerCase(),
        isPrivateRelay: isApplePrivateRelayEmail(acc.email_address),
      }));

    const fullName = [userJson.first_name, userJson.last_name]
      .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
      .join(' ')
      .trim();

    return {
      clerkUserId: userJson.id,
      externalId: userJson.external_id ?? null,
      email,
      emailVerified,
      username: userJson.username ?? null,
      displayNameCandidate: fullName || null,
      picture: userJson.has_image ? userJson.image_url : null,
      passwordEnabled: userJson.password_enabled,
      externalAccounts,
    };
  }

  async processWebhook(
    rawPayload: Buffer | string,
    headers: ClerkWebhookHeaders,
  ): Promise<{ ok: true; duplicate?: boolean; eventType: string; action: string }> {
    const event = await this.verifyAndParseEvent(rawPayload, headers);
    const svixId = headers['svix-id']!.trim();
    const clerkUserId =
      typeof (event.data as { id?: unknown })?.id === 'string'
        ? (event.data as { id: string }).id
        : null;

    if (this.prisma.clerkWebhookEvent?.findUnique) {
      const alreadyProcessed = await this.prisma.clerkWebhookEvent.findUnique({
        where: { id: svixId },
        select: { id: true, status: true },
      });
      if (alreadyProcessed && alreadyProcessed.status === 'PROCESSED') {
        return {
          ok: true,
          duplicate: true,
          eventType: event.type,
          action: 'skipped_duplicate',
        };
      }
    }

    let action = 'ignored';
    try {
      if (event.type === 'user.created') {
        const input = this.mapWebhookUserInput(event.data as UserJSON);
        const user = await this.authService.resolveOrProvisionClerkIdentity(input, {
          allowClerkApiLookup: false,
        });
        action = `provisioned_or_linked:${user.id}`;
      } else if (event.type === 'user.updated') {
        const input = this.mapWebhookUserInput(event.data as UserJSON);
        const user = await this.authService.syncUserFromClerkWebhook(input);
        action = `synced:${user.id}`;
      } else if (event.type === 'user.deleted') {
        if (clerkUserId) {
          const result = await this.authService.unlinkClerkUserFromWebhook(clerkUserId);
          action = result.unlinked ? `unlinked_preserving_data:${result.userId}` : 'already_unlinked';
        }
      }

      if (this.prisma.clerkWebhookEvent?.upsert) {
        await this.prisma.clerkWebhookEvent.upsert({
          where: { id: svixId },
          create: {
            id: svixId,
            eventType: event.type,
            clerkUserId,
            status: 'PROCESSED',
          },
          update: {
            eventType: event.type,
            clerkUserId,
            status: 'PROCESSED',
            error: null,
            processedAt: new Date(),
          },
        });
      }

      return { ok: true, eventType: event.type, action };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`Erro ao processar webhook Clerk ${event.type} (${svixId}): ${message}`);
      if (this.prisma.clerkWebhookEvent?.upsert) {
        await this.prisma.clerkWebhookEvent
          .upsert({
            where: { id: svixId },
            create: {
              id: svixId,
              eventType: event.type,
              clerkUserId,
              status: 'FAILED',
              error: message.slice(0, 500),
            },
            update: {
              status: 'FAILED',
              error: message.slice(0, 500),
              processedAt: new Date(),
            },
          })
          .catch(() => undefined);
      }
      throw err;
    }
  }
}
