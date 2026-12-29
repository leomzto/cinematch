import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { AddonSecurityService } from '../addons/addon-security.service';
import type { PrepareCastMediaDto } from './dlna.dto';

const MAX_PROBE_BODY_BYTES = 2 * 1024 * 1024; // 2 MB

function isPrivateOrReservedStreamIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  if (!normalized) return true;
  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && (b === 168 || b === 0)) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    return a >= 224;
  }
  if (net.isIPv6(normalized)) {
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
    if (/^fe[89ab]/.test(normalized)) return true;
    if (normalized.startsWith('64:ff9b:') || normalized.startsWith('2002:') || normalized.startsWith('ff')) {
      return true;
    }
    if (normalized.startsWith('::ffff:')) {
      return isPrivateOrReservedStreamIp(normalized.slice('::ffff:'.length));
    }
    if (normalized === '::7f00:1') return true;
    return false;
  }
  return true;
}

export interface PreparedCastMediaDto {
  compatible: boolean;
  reason?: string;
  resolvedUrl: string;
  mimeType: string;
  supportsRange: boolean;
  contentLength: number | null;
  signedUrlWarning: boolean;
  requiresProxy: boolean;
  redirected: boolean;
}

const SIGNED_QUERY_KEYS = [
  'token',
  'expires',
  'expire',
  'exp',
  'sig',
  'signature',
  'x-amz-expires',
  'x-amz-signature',
  'hdnts',
  'auth',
  'key',
];

function inferMimeFromFormatOrUrl(url: string, format?: string): string {
  const f = (format ?? '').toUpperCase();
  if (f === 'HLS' || /\.m3u8(\?|$)/i.test(url)) {
    return 'application/vnd.apple.mpegurl';
  }
  if (f === 'DASH' || /\.mpd(\?|$)/i.test(url)) {
    return 'application/dash+xml';
  }
  if (/\.mkv(\?|$)/i.test(url)) {
    return 'video/x-matroska';
  }
  if (/\.webm(\?|$)/i.test(url)) {
    return 'video/webm';
  }
  return 'video/mp4';
}

function sanitizeCustomHeaders(headers?: Record<string, string>): Record<string, string> {
  if (!headers) return {};
  const allowedKeys = ['referer', 'origin', 'user-agent', 'authorization', 'cookie'];
  const sanitized: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    const lower = k.trim().toLowerCase();
    if (allowedKeys.includes(lower) && typeof v === 'string' && v.trim()) {
      sanitized[lower] = v.trim();
    }
  }
  return sanitized;
}

function hasRestrictedHeaders(headers: Record<string, string>): boolean {
  return Boolean(headers.referer || headers.origin || headers.authorization || headers.cookie);
}

function detectSignedUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    for (const key of u.searchParams.keys()) {
      if (SIGNED_QUERY_KEYS.includes(key.toLowerCase())) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

@Injectable()
export class CastMediaService {
  constructor(@Optional() private readonly security?: AddonSecurityService) {}

  private async validateAndPinStreamUrl(
    rawUrl: string,
  ): Promise<{ url: URL; pinnedAddress: string; pinnedFamily: number }> {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl.trim());
    } catch {
      throw new BadRequestException('URL de mídia inválida.');
    }

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new BadRequestException('Somente URLs http(s) são permitidas para cast.');
    }
    if (parsed.username || parsed.password) {
      throw new BadRequestException('Credenciais embutidas na URL não são permitidas.');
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
      if (isPrivateOrReservedStreamIp(hostname)) {
        throw new BadRequestException('Endereço IP privado ou reservado não permitido (SSRF).');
      }
      return { url: parsed, pinnedAddress: hostname, pinnedFamily: ipFamily };
    }

    let resolved: dns.LookupAddress[];
    try {
      resolved = await dns.promises.lookup(hostname, { all: true, verbatim: true });
    } catch {
      throw new BadRequestException('Não foi possível resolver o host da mídia.');
    }
    if (!resolved.length || resolved.some((entry) => isPrivateOrReservedStreamIp(entry.address))) {
      throw new BadRequestException('Host resolve para endereço privado/reservado (SSRF).');
    }

    return {
      url: parsed,
      pinnedAddress: resolved[0].address,
      pinnedFamily: resolved[0].family || (net.isIPv6(resolved[0].address) ? 6 : 4),
    };
  }

  private pinnedProbeRequest(
    target: { url: URL; pinnedAddress: string; pinnedFamily: number },
    method: 'HEAD' | 'GET',
    headers: Record<string, string>,
    timeoutMs: number,
  ): Promise<{
    statusCode: number;
    location?: string;
    contentType: string | null;
    acceptRanges: string;
    contentLength: number | null;
  }> {
    return new Promise((resolve, reject) => {
      const transport = target.url.protocol === 'https:' ? https : http;
      const req = transport.request(
        target.url,
        {
          method,
          headers,
          timeout: timeoutMs,
          lookup: ((_hostname: string, opts: unknown, cb?: unknown) => {
            const callback = (typeof opts === 'function' ? opts : cb) as (
              err: NodeJS.ErrnoException | null,
              address: string | dns.LookupAddress[],
              family?: number,
            ) => void;
            if (typeof opts === 'object' && opts !== null && (opts as { all?: boolean }).all) {
              callback(null, [{ address: target.pinnedAddress, family: target.pinnedFamily }]);
              return;
            }
            callback(null, target.pinnedAddress, target.pinnedFamily);
          }) as never,
        },
        (res) => {
          const statusCode = res.statusCode ?? 0;
          const locationHeader = res.headers.location;
          const location = Array.isArray(locationHeader) ? locationHeader[0] : locationHeader;
          const contentType =
            res.headers['content-type']?.split(';')[0]?.trim().toLowerCase() || null;
          const acceptRanges = (res.headers['accept-ranges'] || '').toLowerCase();
          const rawLen = res.headers['content-length'];
          const contentLength =
            typeof rawLen === 'string' && /^\d+$/.test(rawLen) ? Number(rawLen) : null;

          if (method === 'GET' && contentLength !== null && contentLength > MAX_PROBE_BODY_BYTES && statusCode !== 206) {
            res.destroy();
          } else {
            let received = 0;
            res.on('data', (chunk: Buffer) => {
              received += chunk.byteLength;
              if (received > MAX_PROBE_BODY_BYTES) {
                res.destroy();
              }
            });
            res.resume();
          }

          resolve({ statusCode, location, contentType, acceptRanges, contentLength });
        },
      );
      req.on('timeout', () => {
        req.destroy(new Error('Probe timeout'));
      });
      req.on('error', (err) => reject(err));
      req.end();
    });
  }

  private async resolveDirectStreamMetadata(
    initialUrl: string,
    headers: Record<string, string>,
  ): Promise<{
    finalUrl: string;
    redirected: boolean;
    contentType: string | null;
    supportsRange: boolean;
    contentLength: number | null;
  }> {
    let currentUrl = initialUrl;
    let redirected = false;
    const deadline = Date.now() + 8000;

    for (let hop = 0; hop <= 5; hop += 1) {
      const target = await this.validateAndPinStreamUrl(currentUrl);
      const remainingMs = Math.max(500, Math.min(3500, deadline - Date.now()));
      const defaultUserAgent =
        headers['user-agent'] ||
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
      const baseHeaders: Record<string, string> = {
        'User-Agent': defaultUserAgent,
        ...(headers.referer ? { Referer: headers.referer } : {}),
        ...(headers.origin ? { Origin: headers.origin } : {}),
      };

      let res = await this.pinnedProbeRequest(target, 'HEAD', baseHeaders, remainingMs);

      if (res.statusCode >= 300 && res.statusCode < 400) {
        if (!res.location) break;
        currentUrl = new URL(res.location, target.url).toString();
        redirected = true;
        continue;
      }

      if (res.statusCode === 403 || res.statusCode === 405 || res.statusCode === 501) {
        res = await this.pinnedProbeRequest(
          target,
          'GET',
          { ...baseHeaders, Range: 'bytes=0-0' },
          remainingMs,
        );
        if (res.statusCode >= 300 && res.statusCode < 400) {
          if (!res.location) break;
          currentUrl = new URL(res.location, target.url).toString();
          redirected = true;
          continue;
        }
      }

      if (res.statusCode < 200 || res.statusCode >= 300) {
        return {
          finalUrl: currentUrl,
          redirected,
          contentType: null,
          supportsRange: false,
          contentLength: null,
        };
      }

      return {
        finalUrl: currentUrl,
        redirected,
        contentType: res.contentType,
        supportsRange: res.statusCode === 206 || res.acceptRanges.includes('bytes'),
        contentLength: res.contentLength,
      };
    }

    return {
      finalUrl: currentUrl,
      redirected,
      contentType: null,
      supportsRange: false,
      contentLength: null,
    };
  }

  async prepareMedia(
    dto: PrepareCastMediaDto,
    deviceSupportedProtocols?: string[],
  ): Promise<PreparedCastMediaDto> {
    if (dto.format === 'IFRAME') {
      return {
        compatible: false,
        reason:
          'Esta fonte usa player embutido (IFRAME) e não expõe um fluxo de vídeo direto para a TV. Escolha outra fonte MP4 ou HLS.',
        resolvedUrl: dto.streamUrl,
        mimeType: 'text/html',
        supportsRange: false,
        contentLength: null,
        signedUrlWarning: false,
        requiresProxy: false,
        redirected: false,
      };
    }

    await this.validateAndPinStreamUrl(dto.streamUrl);

    const sanitizedHeaders = sanitizeCustomHeaders(dto.requestHeaders);
    const requiresProxy = hasRestrictedHeaders(sanitizedHeaders);

    let probe = {
      finalUrl: dto.streamUrl,
      redirected: false,
      contentType: null as string | null,
      supportsRange: false,
      contentLength: null as number | null,
    };

    try {
      probe = await this.resolveDirectStreamMetadata(dto.streamUrl, sanitizedHeaders);
    } catch {
      // Se o CDN bloquear probe do servidor (ex.: IP/TLS estrito), ainda preserva a URL para a TV buscar direto
    }

    const fallbackMime = inferMimeFromFormatOrUrl(probe.finalUrl, dto.format);
    const mimeType =
      probe.contentType &&
      probe.contentType !== 'application/octet-stream' &&
      probe.contentType !== 'binary/octet-stream'
        ? probe.contentType
        : fallbackMime;

    const signedUrlWarning = detectSignedUrl(probe.finalUrl) || detectSignedUrl(dto.streamUrl);

    if (mimeType.includes('text/html')) {
      return {
        compatible: false,
        reason: 'A URL retornou uma página HTML em vez de um arquivo ou stream de mídia direto.',
        resolvedUrl: probe.finalUrl,
        mimeType,
        supportsRange: probe.supportsRange,
        contentLength: probe.contentLength,
        signedUrlWarning,
        requiresProxy,
        redirected: probe.redirected,
      };
    }

    if (
      dto.targetProtocol === 'dlna' &&
      deviceSupportedProtocols &&
      deviceSupportedProtocols.length > 0
    ) {
      const normalized = deviceSupportedProtocols.map((p) => p.toLowerCase());
      const isHls =
        mimeType.includes('mpegurl') || /\.m3u8(\?|$)/i.test(probe.finalUrl);
      const isDash =
        mimeType.includes('dash+xml') || /\.mpd(\?|$)/i.test(probe.finalUrl);
      const isMkv = mimeType.includes('matroska') || /\.mkv(\?|$)/i.test(probe.finalUrl);

      if (
        isDash &&
        !normalized.some((p) => p.includes('dash'))
      ) {
        return {
          compatible: false,
          reason:
            'A TV DLNA selecionada não anunciou suporte a MPEG-DASH. Selecione uma fonte MP4/HLS ou use Google Cast.',
          resolvedUrl: probe.finalUrl,
          mimeType,
          supportsRange: probe.supportsRange,
          contentLength: probe.contentLength,
          signedUrlWarning,
          requiresProxy,
          redirected: probe.redirected,
        };
      }

      if (
        isHls &&
        !normalized.some((p) => p.includes('mpegurl') || p.includes('hls') || p === '*')
      ) {
        return {
          compatible: false,
          reason:
            'Esta TV DLNA não listou suporte nativo a HLS (.m3u8) em ConnectionManager. Prefira uma fonte MP4, use Google Cast ou Web Video Caster.',
          resolvedUrl: probe.finalUrl,
          mimeType,
          supportsRange: probe.supportsRange,
          contentLength: probe.contentLength,
          signedUrlWarning,
          requiresProxy,
          redirected: probe.redirected,
        };
      }

      if (isMkv && !normalized.some((p) => p.includes('matroska') || p.includes('mkv') || p === '*')) {
        return {
          compatible: false,
          reason:
            'Esta TV DLNA não listou suporte a container MKV. Escolha outra fonte MP4 para máxima compatibilidade.',
          resolvedUrl: probe.finalUrl,
          mimeType,
          supportsRange: probe.supportsRange,
          contentLength: probe.contentLength,
          signedUrlWarning,
          requiresProxy,
          redirected: probe.redirected,
        };
      }
    }

    return {
      compatible: true,
      resolvedUrl: probe.finalUrl,
      mimeType,
      supportsRange: probe.supportsRange,
      contentLength: probe.contentLength,
      signedUrlWarning,
      requiresProxy,
      redirected: probe.redirected,
      ...(requiresProxy
        ? {
            reason:
              'Esta fonte exige headers especiais (Referer/Cookie/Auth); se a TV recusar acesso direto, alterne para outra fonte pública ou use um app intermediário.',
          }
        : undefined),
    };
  }
}
