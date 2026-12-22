import { createHmac, timingSafeEqual } from 'crypto';

function getTvTokenSecret(): string | null {
  const key = process.env.CLERK_SECRET_KEY?.trim();
  if (key) return key;
  if (process.env.NODE_ENV === 'production') return null;
  return 'claquet-tv-fallback-secret';
}

export function signTvSessionToken(userId: string): string {
  const secret = getTvTokenSecret();
  if (!secret) {
    throw new Error('CLERK_SECRET_KEY é obrigatória em produção para assinar tokens de TV.');
  }
  const exp = Math.floor(Date.now() / 1000) + 30 * 24 * 3600;
  const payload = Buffer.from(JSON.stringify({ sub: userId, exp }), 'utf8').toString('base64url');
  const sig = createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyTvSessionToken(token: string | undefined): string | null {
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
      exp?: number;
    };
    if (!parsed.sub || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed.sub;
  } catch {
    return null;
  }
}
