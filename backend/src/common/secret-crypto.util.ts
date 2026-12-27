import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const PREFIX = 'aes256:';

function resolveKey(): Buffer | null {
  const raw =
    process.env.CINESTREAM_ADDON_ENCRYPTION_KEY?.trim() ||
    (process.env.NODE_ENV !== 'production' ? process.env.TV_SESSION_SECRET?.trim() : '');
  if (!raw) {
    return null;
  }
  return createHash('sha256').update(raw, 'utf8').digest();
}

export function encryptSecretToken(plaintext: string): string {
  if (!plaintext || plaintext.startsWith(PREFIX)) {
    return plaintext;
  }
  const key = resolveKey();
  if (!key) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('CINESTREAM_ADDON_ENCRYPTION_KEY é obrigatória em produção.');
    }
    return plaintext;
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSecretToken(stored: string): string {
  if (!stored || !stored.startsWith(PREFIX)) {
    return stored;
  }
  const parts = stored.slice(PREFIX.length).split(':');
  if (parts.length !== 3) {
    return stored;
  }
  const key = resolveKey();
  if (!key) {
    throw new Error('CINESTREAM_ADDON_ENCRYPTION_KEY não configurada para decifrar token.');
  }
  const iv = Buffer.from(parts[0], 'base64');
  const tag = Buffer.from(parts[1], 'base64');
  const encrypted = Buffer.from(parts[2], 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}
