import { createClerkClient, verifyToken, type ClerkClient, type User } from '@clerk/backend';
import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isNgrokTunnelHost, isVercelHost } from '../../common/cors.util';
import type { AppEnv } from '../../config/env.schema';

export interface ClerkExternalIdentitySummary {
  id: string;
  provider: string;
  emailAddress?: string;
  isPrivateRelay: boolean;
}

export interface ClerkUserProfileSnapshot {
  clerkUserId: string;
  externalId: string | null;
  username: string | null;
  email: string | null;
  emailVerified: boolean;
  firstName: string | null;
  lastName: string | null;
  fullName: string | null;
  imageUrl: string | null;
  passwordEnabled: boolean;
  externalAccounts: ClerkExternalIdentitySummary[];
}

export interface VerifiedClerkClaims {
  sub: string;
  sid?: string;
  exp: number;
  iat?: number;
  azp?: string;
  iss: string;
  aud?: string | string[];
  email?: string;
  emailVerified?: boolean;
  username?: string;
  name?: string;
  firstName?: string;
  lastName?: string;
  picture?: string;
  externalId?: string;
  scopes: string[];
  permissions: string[];
  raw: Record<string, unknown>;
}

const USER_PROFILE_CACHE_TTL_MS = 30_000;
const USER_PROFILE_CACHE_MAX_ENTRIES = 1000;

interface CachedClerkUserEntry {
  profile: ClerkUserProfileSnapshot;
  expiresAtMs: number;
}

function decodeJwtPart(segment: string): Record<string, unknown> {
  const json = Buffer.from(segment, 'base64url').toString('utf8');
  const parsed: unknown = JSON.parse(json);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Segmento JWT inválido.');
  }
  return parsed as Record<string, unknown>;
}

function readOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

export function isApplePrivateRelayEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return email.trim().toLowerCase().endsWith('@privaterelay.appleid.com');
}

function isNgrokDevOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin.trim());
    return parsed.protocol === 'https:' && isNgrokTunnelHost(parsed.hostname);
  } catch {
    return false;
  }
}

function isVercelPreviewOrigin(origin: string): boolean {
  if (process.env.VERCEL_ENV === 'production') {
    return false;
  }
  try {
    const parsed = new URL(origin.trim());
    const host = parsed.hostname.toLowerCase();
    return (
      parsed.protocol === 'https:' &&
      isVercelHost(host) &&
      /^(?:cinematch|claquet)(?:-|\.)/.test(host)
    );
  } catch {
    return false;
  }
}

@Injectable()
export class ClerkTokenVerifierService {
  private readonly logger = new Logger(ClerkTokenVerifierService.name);
  private readonly secretKey?: string;
  private readonly jwtKey?: string;
  private readonly expectedIssuer?: string;
  private readonly audience?: string;
  private readonly authorizedParties: string[];
  private readonly allowDevTunnelOrigins: boolean;
  private readonly clerkClient: ClerkClient | null;
  private readonly userCache = new Map<string, CachedClerkUserEntry>();

  constructor(private readonly config: ConfigService<AppEnv, true>) {
    this.secretKey = this.config.get('CLERK_SECRET_KEY', { infer: true });
    this.jwtKey = this.config.get('CLERK_JWT_KEY', { infer: true });
    this.expectedIssuer = this.config.get('CLERK_ISSUER', { infer: true });
    this.audience = this.config.get('CLERK_AUDIENCE', { infer: true });
    this.allowDevTunnelOrigins = this.config.get('NODE_ENV', { infer: true }) === 'development';

    const partiesRaw = this.config.get('CLERK_AUTHORIZED_PARTIES', { infer: true });
    this.authorizedParties = partiesRaw
      ? partiesRaw
          .split(',')
          .map((item) => item.trim().replace(/\/+$/, ''))
          .filter(Boolean)
      : [];

    this.clerkClient = this.secretKey
      ? createClerkClient({
          secretKey: this.secretKey,
          ...(this.config.get('CLERK_PUBLISHABLE_KEY', { infer: true })
            ? { publishableKey: this.config.get('CLERK_PUBLISHABLE_KEY', { infer: true }) }
            : {}),
        })
      : null;
  }

  private validateTokenEnvelope(token: string): Record<string, unknown> {
    const parts = token.split('.');
    if (parts.length !== 3 || parts.some((part) => !part)) {
      throw new UnauthorizedException('Formato de token Bearer inválido.');
    }

    let header: Record<string, unknown>;
    let payload: Record<string, unknown>;
    try {
      header = decodeJwtPart(parts[0]);
      payload = decodeJwtPart(parts[1]);
    } catch {
      throw new UnauthorizedException('Token Clerk malformado.');
    }

    const alg = typeof header.alg === 'string' ? header.alg : '';
    if (alg !== 'RS256') {
      throw new UnauthorizedException(
        'Algoritmo de assinatura inválido. Apenas RS256 é aceito.',
      );
    }

    if (typeof payload.sub !== 'string' || payload.sub.trim().length === 0) {
      throw new UnauthorizedException('Token Clerk sem claim "sub" válida.');
    }

    if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) {
      throw new UnauthorizedException('Token Clerk sem claim "exp" válida.');
    }

    if (Date.now() / 1000 >= payload.exp) {
      throw new UnauthorizedException('Sessão Clerk expirada.');
    }

    if (payload.sts === 'revoked' || payload.sts === 'ended' || payload.sts === 'removed') {
      throw new UnauthorizedException('Sessão Clerk revogada.');
    }

    if (this.expectedIssuer) {
      const tokenIss = typeof payload.iss === 'string' ? payload.iss.replace(/\/+$/, '') : '';
      const expected = this.expectedIssuer.replace(/\/+$/, '');
      if (!tokenIss || tokenIss !== expected) {
        throw new UnauthorizedException('Emissor (iss) do token Clerk inválido.');
      }
    }

    if (this.audience) {
      const aud = payload.aud;
      const matches =
        typeof aud === 'string'
          ? aud === this.audience
          : Array.isArray(aud) && aud.includes(this.audience);
      if (!matches) {
        throw new UnauthorizedException('Audiência (aud) do token Clerk inválida.');
      }
    }

    if (typeof payload.azp === 'string' && payload.azp.trim().length > 0 && this.authorizedParties.length > 0) {
      const normalizedAzp = payload.azp.trim().replace(/\/+$/, '');
      const allowedByTunnel = this.allowDevTunnelOrigins && isNgrokDevOrigin(normalizedAzp);
      const allowedByVercel =
        this.config.get('VERCEL', { infer: true }) === '1' &&
        process.env.VERCEL_ENV !== 'production' &&
        isVercelPreviewOrigin(normalizedAzp);
      if (!this.authorizedParties.includes(normalizedAzp) && !allowedByTunnel && !allowedByVercel) {
        throw new UnauthorizedException('Origem autorizada (azp) do token Clerk inválida.');
      }
    }

    return payload;
  }

  async verifySessionToken(token: string): Promise<VerifiedClerkClaims> {
    if (!this.jwtKey && !this.secretKey) {
      throw new UnauthorizedException('Autenticação Clerk não configurada no servidor.');
    }

    const envelopePayload = this.validateTokenEnvelope(token);
    const normalizedAzp =
      typeof envelopePayload.azp === 'string'
        ? envelopePayload.azp.trim().replace(/\/+$/, '')
        : '';
    const isVercelEnv =
      this.config.get('VERCEL', { infer: true }) === '1' &&
      process.env.VERCEL_ENV !== 'production';
    const allowDynamicOrigin =
      Boolean(normalizedAzp) &&
      ((this.allowDevTunnelOrigins && isNgrokDevOrigin(normalizedAzp)) ||
        (isVercelEnv && isVercelPreviewOrigin(normalizedAzp)));
    const effectiveAuthorizedParties =
      allowDynamicOrigin && !this.authorizedParties.includes(normalizedAzp)
        ? [...this.authorizedParties, normalizedAzp]
        : this.authorizedParties;

    let verifiedPayload: Record<string, unknown>;
    try {
      const verified = await verifyToken(token, {
        ...(this.jwtKey ? { jwtKey: this.jwtKey } : {}),
        ...(this.secretKey ? { secretKey: this.secretKey } : {}),
        ...(this.audience ? { audience: this.audience } : {}),
        ...(effectiveAuthorizedParties.length > 0
          ? { authorizedParties: effectiveAuthorizedParties }
          : {}),
      });
      verifiedPayload = verified as unknown as Record<string, unknown>;
    } catch (err) {
      if (err instanceof UnauthorizedException) {
        throw err;
      }
      const message = err instanceof Error ? err.message : 'Token Clerk inválido ou expirado.';
      this.logger.debug(`Token Clerk rejeitado: ${message}`);
      throw new UnauthorizedException(message);
    }

    const sub = readOptionalString(verifiedPayload.sub);
    const exp = typeof verifiedPayload.exp === 'number' ? verifiedPayload.exp : NaN;
    if (!sub || !Number.isFinite(exp)) {
      throw new UnauthorizedException('Claims obrigatórias ausentes no token Clerk.');
    }

    if (
      verifiedPayload.sts === 'revoked' ||
      verifiedPayload.sts === 'ended' ||
      verifiedPayload.sts === 'removed'
    ) {
      throw new UnauthorizedException('Sessão Clerk revogada.');
    }

    if (this.expectedIssuer) {
      const tokenIss = readOptionalString(verifiedPayload.iss)?.replace(/\/+$/, '') ?? '';
      if (!tokenIss || tokenIss !== this.expectedIssuer.replace(/\/+$/, '')) {
        throw new UnauthorizedException('Emissor (iss) do token Clerk inválido.');
      }
    }

    const scopes =
      typeof verifiedPayload.scope === 'string'
        ? verifiedPayload.scope
            .split(/\s+/)
            .map((item) => item.trim())
            .filter(Boolean)
        : [];

    const permissions = Array.isArray(verifiedPayload.org_permissions)
      ? verifiedPayload.org_permissions.filter(
          (item): item is string => typeof item === 'string' && item.trim().length > 0,
        )
      : [];

    const rawEmailVerified =
      typeof verifiedPayload.email_verified === 'boolean'
        ? verifiedPayload.email_verified
        : undefined;

    return {
      sub,
      sid: readOptionalString(verifiedPayload.sid),
      exp,
      iat: typeof verifiedPayload.iat === 'number' ? verifiedPayload.iat : undefined,
      azp: readOptionalString(verifiedPayload.azp),
      iss: readOptionalString(verifiedPayload.iss) ?? '',
      aud:
        typeof verifiedPayload.aud === 'string' || Array.isArray(verifiedPayload.aud)
          ? (verifiedPayload.aud as string | string[])
          : undefined,
      email: readOptionalString(verifiedPayload.email)?.toLowerCase(),
      emailVerified: rawEmailVerified,
      username: readOptionalString(verifiedPayload.username),
      name: readOptionalString(verifiedPayload.name),
      firstName: readOptionalString(verifiedPayload.first_name),
      lastName: readOptionalString(verifiedPayload.last_name),
      picture: readOptionalString(verifiedPayload.picture ?? verifiedPayload.image_url),
      externalId: readOptionalString(verifiedPayload.external_id),
      scopes,
      permissions,
      raw: verifiedPayload,
    };
  }

  private mapBackendUserToSnapshot(user: User): ClerkUserProfileSnapshot {
    const primaryEmail =
      user.emailAddresses.find((item) => item.id === user.primaryEmailAddressId) ??
      user.emailAddresses[0];
    const emailValue = primaryEmail?.emailAddress?.trim().toLowerCase() ?? null;
    const emailVerified = primaryEmail?.verification?.status === 'verified';
    const fullName =
      [user.firstName, user.lastName].filter(Boolean).join(' ').trim() || null;

    const externalAccounts: ClerkExternalIdentitySummary[] = user.externalAccounts
      .filter((acc) => acc.verification?.status === 'verified')
      .map((acc) => ({
        id: acc.id,
        provider: acc.provider,
        emailAddress: acc.emailAddress?.trim().toLowerCase(),
        isPrivateRelay: isApplePrivateRelayEmail(acc.emailAddress),
      }));

    return {
      clerkUserId: user.id,
      externalId: user.externalId ?? null,
      username: user.username ?? null,
      email: emailValue,
      emailVerified,
      firstName: user.firstName ?? null,
      lastName: user.lastName ?? null,
      fullName,
      imageUrl: user.hasImage ? user.imageUrl : null,
      passwordEnabled: user.passwordEnabled,
      externalAccounts,
    };
  }

  async fetchClerkUserProfile(clerkUserId: string): Promise<ClerkUserProfileSnapshot | null> {
    if (!this.clerkClient) {
      return null;
    }

    const cached = this.userCache.get(clerkUserId);
    if (cached && Date.now() < cached.expiresAtMs) {
      return cached.profile;
    }

    try {
      const user = await this.clerkClient.users.getUser(clerkUserId);
      const snapshot = this.mapBackendUserToSnapshot(user);

      if (this.userCache.size >= USER_PROFILE_CACHE_MAX_ENTRIES) {
        this.userCache.clear();
      }
      this.userCache.set(clerkUserId, {
        profile: snapshot,
        expiresAtMs: Date.now() + USER_PROFILE_CACHE_TTL_MS,
      });
      return snapshot;
    } catch (err) {
      this.logger.warn(
        `Não foi possível consultar perfil Clerk ${clerkUserId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      return null;
    }
  }

  async setClerkExternalId(clerkUserId: string, internalUserId: string): Promise<void> {
    if (!this.clerkClient) {
      return;
    }
    try {
      await this.clerkClient.users.updateUser(clerkUserId, {
        externalId: internalUserId,
      });
      this.userCache.delete(clerkUserId);
    } catch (err) {
      this.logger.warn(
        `Falha ao sincronizar externalId (${internalUserId}) no usuário Clerk ${clerkUserId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  async syncUsernameToClerk(clerkUserId: string, username: string): Promise<void> {
    if (!this.clerkClient) {
      return;
    }
    try {
      await this.clerkClient.users.updateUser(clerkUserId, { username });
      this.userCache.delete(clerkUserId);
    } catch (err) {
      this.logger.warn(
        `Falha ao sincronizar username "${username}" para usuário Clerk ${clerkUserId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  invalidateUserCache(clerkUserId: string): void {
    this.userCache.delete(clerkUserId);
  }
}
