import crypto from 'node:crypto';
import dns from 'node:dns';
import https from 'node:https';
import net from 'node:net';
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import { maskSensitiveManifestUrl } from '@claquet/tv-addon-utils';

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024; // 2 MB
const FETCH_TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 3;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_OPS = 30;

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 169 && b === 254) return true; // Link-local / Cloud metadata (169.254.169.254)
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 192 && b === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true; // Multicast / Reserved
  return false;
}

function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  if (!normalized) return true;
  if (net.isIPv4(normalized)) return isPrivateOrReservedIpv4(normalized);
  if (net.isIPv6(normalized)) {
    if (normalized === '::1' || normalized === '::' || normalized === '::7f00:1') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA fc00::/7
    if (/^fe[89ab]/.test(normalized)) return true; // Link-local fe80::/10
    if (normalized.startsWith('64:ff9b:')) return true; // NAT64 64:ff9b::/96
    if (normalized.startsWith('2002:')) return true; // 6to4 2002::/16
    if (normalized.startsWith('ff')) return true; // Multicast ff00::/8
    if (normalized.startsWith('::ffff:')) {
      return isPrivateOrReservedIp(normalized.slice('::ffff:'.length));
    }
    return false;
  }
  return true;
}

@Injectable()
export class AddonSecurityService {
  private readonly logger = new Logger(AddonSecurityService.name);
  private readonly rateBuckets = new Map<string, { count: number; resetAt: number }>();

  private getEncryptionKey(): Buffer | null {
    const raw = process.env.CINESTREAM_ADDON_ENCRYPTION_KEY?.trim();
    if (raw) {
      if (/^[0-9a-fA-F]{64}$/.test(raw)) {
        return Buffer.from(raw, 'hex');
      }
      return crypto.createHash('sha256').update(raw).digest();
    }
    if (process.env.NODE_ENV === 'production') {
      return null;
    }
    const fallbackSecret =
      process.env.JWT_ACCESS_SECRET?.trim() ||
      process.env.CLERK_SECRET_KEY?.trim() ||
      process.env.DATABASE_URL?.trim();
    if (!fallbackSecret) return null;
    return crypto
      .createHash('sha256')
      .update(`claquet-addon-enc-v1:${fallbackSecret}`)
      .digest();
  }

  encryptSecret(plaintext: string): string {
    const key = this.getEncryptionKey();
    if (!key) {
      if (process.env.NODE_ENV === 'production') {
        throw new Error('CINESTREAM_ADDON_ENCRYPTION_KEY é obrigatória em produção.');
      }
      // Sem chave AES explícita em dev/test: codifica em formato identificável sem gravar token em texto puro nas UIs/logs.
      return `plain-b64:${Buffer.from(plaintext, 'utf8').toString('base64')}`;
    }
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `aes256:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
  }

  decryptSecret(stored: string): string {
    if (!stored) return '';
    if (stored.startsWith('plain-b64:')) {
      return Buffer.from(stored.slice('plain-b64:'.length), 'base64').toString('utf8');
    }
    if (stored.startsWith('aes256:')) {
      const key = this.getEncryptionKey();
      if (!key) {
        throw new Error('CINESTREAM_ADDON_ENCRYPTION_KEY não configurada para decifrar credenciais.');
      }
      const parts = stored.split(':');
      if (parts.length !== 4) {
        throw new BadRequestException('Credencial cifrada do add-on malformada.');
      }
      const [, ivB64, tagB64, dataB64] = parts;
      try {
        const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
        decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
        const decrypted = Buffer.concat([
          decipher.update(Buffer.from(dataB64, 'base64')),
          decipher.final(),
        ]);
        return decrypted.toString('utf8');
      } catch {
        throw new BadRequestException('Não foi possível decifrar a credencial do add-on.');
      }
    }
    return stored;
  }

  maskUrl(rawUrl: string): string {
    return maskSensitiveManifestUrl(rawUrl);
  }

  enforceRateLimit(userKey: string, action = 'addon-op'): void {
    const key = `${action}:${userKey}`;
    const now = Date.now();
    if (this.rateBuckets.size > 500) {
      for (const [bucketKey, bucket] of this.rateBuckets.entries()) {
        if (bucket.resetAt <= now) {
          this.rateBuckets.delete(bucketKey);
        }
      }
    }
    const current = this.rateBuckets.get(key);
    if (!current || current.resetAt <= now) {
      this.rateBuckets.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
      return;
    }
    if (current.count >= RATE_LIMIT_MAX_OPS) {
      throw new HttpException(
        'Muitas operações em add-ons no momento. Aguarde um instante e tente novamente.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    current.count += 1;
  }

  assertAdmin(userId?: string | null, clerkUserId?: string | null): void {
    const raw = process.env.CINESTREAM_ADMIN_USER_IDS?.trim() ?? '';
    const allowed = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (allowed.length === 0) {
      throw new ForbiddenException(
        'Permissão administrativa não configurada (CINESTREAM_ADMIN_USER_IDS).',
      );
    }
    const isAllowed =
      (Boolean(userId) && allowed.includes(userId!)) ||
      (Boolean(clerkUserId) && allowed.includes(clerkUserId!));
    if (!isAllowed) {
      throw new ForbiddenException('Acesso administrativo necessário para esta ação.');
    }
  }

  private async validateAndPinExternalUrl(
    rawUrl: string,
  ): Promise<{ url: URL; pinnedAddress: string; pinnedFamily: number }> {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl.trim());
    } catch {
      throw new BadRequestException('URL do add-on inválida.');
    }

    if (parsed.protocol !== 'https:') {
      throw new BadRequestException('Somente URLs HTTPS são permitidas para add-ons externos.');
    }

    if (parsed.username || parsed.password) {
      throw new BadRequestException('Credenciais embutidas no usuário da URL não são permitidas.');
    }

    const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !hostname ||
      hostname === 'localhost' ||
      hostname.endsWith('.localhost') ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal') ||
      hostname === 'metadata.google.internal'
    ) {
      throw new BadRequestException('Destino local ou privado não permitido (SSRF).');
    }

    const ipFamily = net.isIP(hostname);
    if (ipFamily) {
      if (isPrivateOrReservedIp(hostname)) {
        throw new BadRequestException('Endereço IP privado ou reservado não permitido (SSRF).');
      }
      return { url: parsed, pinnedAddress: hostname, pinnedFamily: ipFamily };
    }

    let resolved: dns.LookupAddress[];
    try {
      resolved = await dns.promises.lookup(hostname, { all: true, verbatim: true });
    } catch {
      throw new BadRequestException('Não foi possível resolver o domínio do add-on.');
    }
    if (!resolved.length || resolved.some((entry) => isPrivateOrReservedIp(entry.address))) {
      throw new BadRequestException(
        'Domínio resolve para endereço privado/reservado e foi bloqueado (SSRF).',
      );
    }

    return {
      url: parsed,
      pinnedAddress: resolved[0].address,
      pinnedFamily: resolved[0].family || (net.isIPv6(resolved[0].address) ? 6 : 4),
    };
  }

  async validateExternalUrl(rawUrl: string): Promise<URL> {
    const { url } = await this.validateAndPinExternalUrl(rawUrl);
    return url;
  }

  private requestHttpsPinned(
    targetUrl: URL,
    pinnedAddress: string,
    pinnedFamily: number,
    accept: string,
    timeoutMs: number,
    extraHeaders?: Record<string, string>,
  ): Promise<{ statusCode: number; location?: string; body: Buffer }> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const safeTimeout = Math.max(100, timeoutMs);
      const finish = (err: Error | null, res?: { statusCode: number; location?: string; body: Buffer }) => {
        if (settled) return;
        settled = true;
        clearTimeout(wallTimer);
        if (err) reject(err);
        else resolve(res!);
      };

      const req = https.request(
        targetUrl,
        {
          method: 'GET',
          headers: {
            Accept: accept,
            'User-Agent': 'Claquet-TVPlus/1.2',
            ...extraHeaders,
          },
          timeout: safeTimeout,
          // Pin validated IP to mitigate DNS Rebinding (TOCTOU) between lookup and TCP connect.
          lookup: ((_hostname: string, opts: unknown, cb?: unknown) => {
            const callback = (typeof opts === 'function' ? opts : cb) as (
              err: NodeJS.ErrnoException | null,
              address: string | dns.LookupAddress[],
              family?: number,
            ) => void;
            if (typeof opts === 'object' && opts !== null && (opts as { all?: boolean }).all) {
              callback(null, [{ address: pinnedAddress, family: pinnedFamily }]);
              return;
            }
            callback(null, pinnedAddress, pinnedFamily);
          }) as never,
        },
        (res) => {
          const statusCode = res.statusCode ?? 0;
          const locationHeader = res.headers.location;
          const location = Array.isArray(locationHeader) ? locationHeader[0] : locationHeader;

          if (statusCode >= 300 && statusCode < 400) {
            res.resume();
            finish(null, { statusCode, location, body: Buffer.alloc(0) });
            return;
          }

          const contentLength = Number(res.headers['content-length'] ?? '0');
          if (Number.isFinite(contentLength) && contentLength > MAX_RESPONSE_BYTES) {
            res.destroy();
            finish(
              new BadRequestException('Resposta do add-on excede o limite máximo permitido.'),
            );
            return;
          }

          const chunks: Buffer[] = [];
          let totalBytes = 0;

          res.on('data', (chunk: Buffer) => {
            totalBytes += chunk.byteLength;
            if (totalBytes > MAX_RESPONSE_BYTES) {
              res.destroy();
              finish(new BadRequestException('Resposta do add-on excede o limite de 2 MB.'));
              return;
            }
            chunks.push(chunk);
          });

          res.on('end', () => {
            finish(null, {
              statusCode,
              location,
              body: Buffer.concat(chunks, totalBytes),
            });
          });

          res.on('error', (err) => finish(err));
        },
      );

      const wallTimer = setTimeout(() => {
        const timeoutErr = new BadRequestException('Tempo limite excedido ao consultar o add-on.');
        req.destroy(timeoutErr);
        finish(timeoutErr);
      }, safeTimeout);

      req.on('timeout', () => {
        const timeoutErr = new BadRequestException('Tempo limite excedido ao consultar o add-on.');
        req.destroy(timeoutErr);
        finish(timeoutErr);
      });
      req.on('error', (err) => finish(err));
      req.end();
    });
  }

  async fetchTextSafely(
    rawUrl: string,
    accept = '*/*',
    timeoutMs = FETCH_TIMEOUT_MS,
    extraHeaders?: Record<string, string>,
  ): Promise<string> {
    const deadlineAt = Date.now() + timeoutMs;
    let target = await this.validateAndPinExternalUrl(rawUrl);

    for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount += 1) {
      const remainingMs = deadlineAt - Date.now();
      if (remainingMs <= 0) {
        throw new BadRequestException('Tempo limite excedido ao consultar o add-on.');
      }
      const response = await this.requestHttpsPinned(
        target.url,
        target.pinnedAddress,
        target.pinnedFamily,
        accept,
        remainingMs,
        extraHeaders,
      );

      if (response.statusCode >= 300 && response.statusCode < 400) {
        if (!response.location || redirectCount === MAX_REDIRECTS) {
          throw new BadRequestException('Redirecionamento excessivo ou inválido no add-on.');
        }
        const nextUrl = new URL(response.location, target.url);
        target = await this.validateAndPinExternalUrl(nextUrl.toString());
        continue;
      }

      if (response.statusCode < 200 || response.statusCode >= 300) {
        throw new BadRequestException(`Add-on respondeu HTTP ${response.statusCode}.`);
      }

      try {
        return new TextDecoder('utf-8', { fatal: true }).decode(response.body);
      } catch {
        return new TextDecoder('windows-1252').decode(response.body);
      }
    }

    throw new BadRequestException('Falha ao consultar add-on externo.');
  }

  async fetchJsonSafely<T>(
    rawUrl: string,
    timeoutMs = FETCH_TIMEOUT_MS,
    extraHeaders?: Record<string, string>,
  ): Promise<T> {
    const rawText = await this.fetchTextSafely(rawUrl, 'application/json', timeoutMs, extraHeaders);
    try {
      return JSON.parse(rawText) as T;
    } catch {
      this.logger.warn(`JSON inválido recebido de ${this.maskUrl(rawUrl)}`);
      throw new BadRequestException('O add-on não retornou um JSON válido.');
    }
  }
}
