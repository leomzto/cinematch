import jwt from 'jsonwebtoken';
import { createHmac, generateKeyPairSync } from 'node:crypto';

export const E2E_CLERK_ISSUER = 'https://cute-firefly-6254.clerk.accounts.dev';
export const E2E_CLERK_AZP = 'http://cinematch.localhost:3000';
export const E2E_CLERK_WEBHOOK_SECRET = 'whsec_ZTJlLWNpbmVtYXRjaC1jbGVyay13ZWJob29rLXNlY3JldA==';
const CLERK_SESSION_CATEGORY = 'cl_B7d4PD111AAA';

export interface ClerkE2EHarness {
  publicKeyPem: string;
  webhookSigningSecret: string;
  signSessionToken: (params: {
    sub: string;
    sid?: string;
    email?: string;
    emailVerified?: boolean;
    username?: string;
    name?: string;
    externalId?: string;
    azp?: string;
    iss?: string;
    sts?: string;
    expiresIn?: string;
    issuedAtSec?: number;
    expSec?: number;
  }) => Promise<string>;
  signInvalidHs256Token: (sub: string) => Promise<string>;
  signWebhook: (
    svixId: string,
    payload: Record<string, unknown>,
  ) => {
    body: string;
    headers: {
      'svix-id': string;
      'svix-timestamp': string;
      'svix-signature': string;
    };
  };
  close: () => Promise<void>;
}

export async function createClerkE2EHarness(): Promise<ClerkE2EHarness> {
  const { publicKey: publicKeyPem, privateKey: privateKeyPem } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const kid = 'e2e-clerk-rsa-key-1';

  process.env.CLERK_JWT_KEY = publicKeyPem;
  process.env.CLERK_ISSUER = E2E_CLERK_ISSUER;
  process.env.CLERK_AUTHORIZED_PARTIES = `${E2E_CLERK_AZP},http://localhost:3000`;
  process.env.CLERK_WEBHOOK_SIGNING_SECRET = E2E_CLERK_WEBHOOK_SECRET;

  return {
    publicKeyPem,
    webhookSigningSecret: E2E_CLERK_WEBHOOK_SECRET,
    async signSessionToken(params) {
      const nowSec = Math.floor(Date.now() / 1000);
      const payload: Record<string, unknown> = {
        sub: params.sub,
        iss: params.iss ?? E2E_CLERK_ISSUER,
        sid: params.sid ?? `sess_${params.sub}`,
        azp: params.azp ?? E2E_CLERK_AZP,
        iat: params.issuedAtSec ?? nowSec,
        ...(params.expSec !== undefined ? { exp: params.expSec } : {}),
        ...(params.email !== undefined ? { email: params.email } : {}),
        ...(params.emailVerified !== undefined
          ? { email_verified: params.emailVerified }
          : {}),
        ...(params.username !== undefined ? { username: params.username } : {}),
        ...(params.name !== undefined ? { name: params.name } : {}),
        ...(params.externalId !== undefined ? { external_id: params.externalId } : {}),
        ...(params.sts !== undefined ? { sts: params.sts } : {}),
      };

      const options: jwt.SignOptions = {
        algorithm: 'RS256',
        header: { alg: 'RS256', kid, cat: CLERK_SESSION_CATEGORY } as unknown as jwt.JwtHeader,
        noTimestamp: true,
      };
      if (params.expSec === undefined) {
        options.expiresIn = (params.expiresIn ?? '15m') as jwt.SignOptions['expiresIn'];
      }

      return jwt.sign(payload, privateKeyPem, options);
    },
    async signInvalidHs256Token(sub: string) {
      return jwt.sign(
        { sub, iss: E2E_CLERK_ISSUER, azp: E2E_CLERK_AZP },
        'invalid-hs256-secret-key-at-least-32-chars',
        { algorithm: 'HS256', expiresIn: '15m' },
      );
    },
    signWebhook(svixId: string, payload: Record<string, unknown>) {
      const body = JSON.stringify(payload);
      const ts = String(Math.floor(Date.now() / 1000));
      const rawSecret = Buffer.from(E2E_CLERK_WEBHOOK_SECRET.replace(/^whsec_/, ''), 'base64');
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
    },
    async close() {
      // No external HTTP server to tear down
    },
  };
}
