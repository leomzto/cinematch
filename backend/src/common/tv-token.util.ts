import { createHmac, randomUUID, timingSafeEqual } from 'crypto';

export interface TvSessionPayload {
  sub: string;
  jti: string;
  exp: number;
}

const revokedTvJtis = new Map<string, number>();

function pruneRevokedJtis(nowSec: number): void {
  if (revokedTvJtis.size < 100) return;
  for (const [jti, exp] of revokedTvJtis.entries()) {
    if (exp <= nowSec) revokedTvJtis.delete(jti);
  }
}

export function revokeTvSessionJti(jti: string, exp?: number): void {
  if (!jti) return;
  const nowSec = Math.floor(Date.now() / 1000);
  pruneRevokedJtis(nowSec);
  revokedTvJtis.set(jti, exp ?? nowSec + 30 * 24 * 3600);
}

export function isTvSessionJtiRevoked(jti: string): boolean {
  const exp = revokedTvJtis.get(jti);
  if (exp === undefined) return false;
  if (exp <= Math.floor(Date.now() / 1000)) {
    revokedTvJtis.delete(jti);
    return false;
  }
  return true;
}

function getTvTokenSecret(): string | null {
  const tvSecret = process.env.TV_SESSION_SECRET?.trim();
  if (tvSecret) return tvSecret;
  if (process.env.NODE_ENV === 'production') return null;
  return process.env.CLERK_SECRET_KEY?.trim() || 'claquet-tv-fallback-secret';
}

export function signTvSessionToken(userId: string): string {
  const secret = getTvTokenSecret();
  if (!secret) {
    throw new Error('TV_SESSION_SECRET é obrigatória em produção para assinar tokens de TV.');
  }
  const exp = Math.floor(Date.now() / 1000) + 30 * 24 * 3600;
  const jti = randomUUID();
  const payload = Buffer.from(JSON.stringify({ sub: userId, jti, exp }), 'utf8').toString(
    'base64url',
  );
  const sig = createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyTvSessionTokenPayload(token: string | undefined): TvSessionPayload | null {
  if (!token) return null;
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const secret = getTvTokenSecret();
  if (!secret) return null;
  const expected = createHmac('sha256', secret).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sub?: string;
      jti?: string;
      exp?: number;
    };
    const nowSec = Math.floor(Date.now() / 1000);
    if (!parsed.sub || !parsed.jti || !parsed.exp || parsed.exp < nowSec) return null;
    if (isTvSessionJtiRevoked(parsed.jti)) return null;
    return { sub: parsed.sub, jti: parsed.jti, exp: parsed.exp };
  } catch {
    return null;
  }
}

export function verifyTvSessionToken(token: string | undefined): string | null {
  return verifyTvSessionTokenPayload(token)?.sub ?? null;
}
