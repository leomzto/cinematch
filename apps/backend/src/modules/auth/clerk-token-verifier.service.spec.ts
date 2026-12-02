import { UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import jwt from 'jsonwebtoken';
import { generateKeyPairSync } from 'node:crypto';
import type { AppEnv } from '../../config/env.schema';
import { ClerkTokenVerifierService } from './clerk-token-verifier.service';

describe('ClerkTokenVerifierService (RS256 local jwtKey & claims validation)', () => {
  let privatePem: string;
  let roguePrivatePem: string;
  let publicPem: string;

  const issuer = 'https://cute-firefly-6254.clerk.accounts.dev';
  const authorizedParty = 'http://cinematch.localhost:3000';
  const kid = 'clerk-test-key-1';
  const sessionHeader = { alg: 'RS256', kid, cat: 'cl_B7d4PD111AAA' };

  beforeAll(() => {
    const pair = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    privatePem = pair.privateKey;
    publicPem = pair.publicKey;

    const rogue = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    roguePrivatePem = rogue.privateKey;
  });

  function createMockConfig(
    overrides: Partial<Record<string, unknown>> = {},
  ): ConfigService<AppEnv, true> {
    const values: Record<string, unknown> = {
      CLERK_JWT_KEY: publicPem,
      CLERK_ISSUER: issuer,
      CLERK_AUTHORIZED_PARTIES: 'http://cinematch.localhost:3000,http://localhost:3000',
      CLERK_PUBLISHABLE_KEY: 'pk_test_Y3V0ZS1maXJlZmx5LTYyNTQuY2xlcmsuYWNjb3VudHMuZGV2JA',
      ...overrides,
    };
    return {
      get: (key: string) => values[key],
    } as unknown as ConfigService<AppEnv, true>;
  }

  it('valida token Clerk RS256 legítimo e extrai sub, sid, azp e claims', async () => {
    const service = new ClerkTokenVerifierService(createMockConfig());

    const token = jwt.sign(
      {
        sub: 'user_clerk_123',
        iss: issuer,
        sid: 'sess_123',
        azp: authorizedParty,
        email: 'Marina@CineMatch.dev',
        email_verified: true,
        username: 'marina',
        name: 'Marina Silva',
      },
      privatePem,
      { algorithm: 'RS256', expiresIn: '10m', header: sessionHeader },
    );

    const claims = await service.verifySessionToken(token);
    expect(claims.sub).toBe('user_clerk_123');
    expect(claims.sid).toBe('sess_123');
    expect(claims.azp).toBe(authorizedParty);
    expect(claims.email).toBe('marina@cinematch.dev');
    expect(claims.emailVerified).toBe(true);
    expect(claims.username).toBe('marina');
  });

  it('rejeita token expirado, assinatura adulterada, HS256, issuer inválido e azp não autorizado', async () => {
    const service = new ClerkTokenVerifierService(createMockConfig());
    const nowSec = Math.floor(Date.now() / 1000);

    const expired = jwt.sign(
      {
        sub: 'user_clerk_123',
        iss: issuer,
        azp: authorizedParty,
        iat: nowSec - 3600,
        exp: nowSec - 60,
      },
      privatePem,
      { algorithm: 'RS256', noTimestamp: true, header: sessionHeader },
    );
    await expect(service.verifySessionToken(expired)).rejects.toThrow(UnauthorizedException);

    const rogueSigned = jwt.sign(
      { sub: 'user_clerk_123', iss: issuer, azp: authorizedParty },
      roguePrivatePem,
      { algorithm: 'RS256', expiresIn: '10m', header: sessionHeader },
    );
    await expect(service.verifySessionToken(rogueSigned)).rejects.toThrow(UnauthorizedException);

    const hs256 = jwt.sign(
      { sub: 'user_clerk_123', iss: issuer, azp: authorizedParty },
      'super-secret-at-least-32-characters-long',
      { algorithm: 'HS256', expiresIn: '10m' },
    );
    await expect(service.verifySessionToken(hs256)).rejects.toThrow(UnauthorizedException);

    const wrongIssuer = jwt.sign(
      { sub: 'user_clerk_123', iss: 'https://evil.clerk.accounts.dev', azp: authorizedParty },
      privatePem,
      { algorithm: 'RS256', expiresIn: '10m', header: sessionHeader },
    );
    await expect(service.verifySessionToken(wrongIssuer)).rejects.toThrow(UnauthorizedException);

    const wrongAzp = jwt.sign(
      { sub: 'user_clerk_123', iss: issuer, azp: 'https://attacker.example.com' },
      privatePem,
      { algorithm: 'RS256', expiresIn: '10m', header: sessionHeader },
    );
    await expect(service.verifySessionToken(wrongAzp)).rejects.toThrow(UnauthorizedException);
  });

  it('rejeita token com sessão revogada (sts=revoked)', async () => {
    const service = new ClerkTokenVerifierService(createMockConfig());
    const revoked = jwt.sign(
      {
        sub: 'user_clerk_123',
        iss: issuer,
        azp: authorizedParty,
        sts: 'revoked',
      },
      privatePem,
      { algorithm: 'RS256', expiresIn: '10m', header: sessionHeader },
    );

    await expect(service.verifySessionToken(revoked)).rejects.toThrow(UnauthorizedException);
  });

  it('aceita azp ngrok HTTPS apenas em development e rejeita em production', async () => {
    const devService = new ClerkTokenVerifierService(
      createMockConfig({ NODE_ENV: 'development' }),
    );
    const prodService = new ClerkTokenVerifierService(
      createMockConfig({ NODE_ENV: 'production' }),
    );

    const ngrokToken = jwt.sign(
      {
        sub: 'user_clerk_123',
        iss: issuer,
        sid: 'sess_ngrok',
        azp: 'https://demo-abc.ngrok-free.app',
      },
      privatePem,
      { algorithm: 'RS256', expiresIn: '10m', header: sessionHeader },
    );

    const devClaims = await devService.verifySessionToken(ngrokToken);
    expect(devClaims.azp).toBe('https://demo-abc.ngrok-free.app');

    await expect(prodService.verifySessionToken(ngrokToken)).rejects.toThrow(
      UnauthorizedException,
    );
  });
});
