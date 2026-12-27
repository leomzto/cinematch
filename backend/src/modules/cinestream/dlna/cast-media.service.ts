import { Injectable, Optional } from '@nestjs/common';
import { AddonSecurityService } from '../addons/addon-security.service';
import type { PrepareCastMediaDto } from './dlna.dto';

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

    for (let hop = 0; hop <= 5; hop += 1) {
      if (this.security && currentUrl.toLowerCase().startsWith('https://')) {
        await this.security.validateExternalUrl(currentUrl);
      } else if (this.security && currentUrl.toLowerCase().startsWith('http://')) {
        await this.security.validateExternalUrl(`https://${currentUrl.slice('http://'.length)}`);
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      try {
        const defaultUserAgent =
          headers['user-agent'] ||
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

        let res = await fetch(currentUrl, {
          method: 'HEAD',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent': defaultUserAgent,
            ...(headers.referer ? { Referer: headers.referer } : {}),
            ...(headers.origin ? { Origin: headers.origin } : {}),
          },
        });

        if (res.status >= 300 && res.status < 400) {
          await res.body?.cancel().catch(() => undefined);
          const loc = res.headers.get('location');
          if (!loc) break;
          currentUrl = new URL(loc, currentUrl).toString();
          redirected = true;
          continue;
        }

        // Fallback para Range GET 0-0 se o CDN recusar HEAD (403 / 405 / 501)
        if (res.status === 403 || res.status === 405 || res.status === 501) {
          await res.body?.cancel().catch(() => undefined);
          res = await fetch(currentUrl, {
            method: 'GET',
            redirect: 'manual',
            signal: controller.signal,
            headers: {
              Range: 'bytes=0-0',
              'User-Agent': defaultUserAgent,
              ...(headers.referer ? { Referer: headers.referer } : {}),
              ...(headers.origin ? { Origin: headers.origin } : {}),
            },
          });
          if (res.status >= 300 && res.status < 400) {
            await res.body?.cancel().catch(() => undefined);
            const loc = res.headers.get('location');
            if (!loc) break;
            currentUrl = new URL(loc, currentUrl).toString();
            redirected = true;
            continue;
          }
        }

        await res.body?.cancel().catch(() => undefined);

        // Só confia no Content-Type se o servidor respondeu 2xx; páginas 403/503 de proteção anti-bot
        // ao IP do servidor não significam que a URL é HTML na rede do usuário.
        if (!res.ok) {
          return {
            finalUrl: currentUrl,
            redirected,
            contentType: null,
            supportsRange: false,
            contentLength: null,
          };
        }

        const contentTypeHeader = res.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() || null;
        const acceptRanges = (res.headers.get('accept-ranges') || '').toLowerCase();
        const rawLen = res.headers.get('content-length');
        const contentLength = rawLen && /^\d+$/.test(rawLen) ? Number(rawLen) : null;

        return {
          finalUrl: currentUrl,
          redirected,
          contentType: contentTypeHeader,
          supportsRange: res.status === 206 || acceptRanges.includes('bytes'),
          contentLength,
        };
      } finally {
        clearTimeout(timer);
      }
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

    if (this.security) {
      await this.security.validateExternalUrl(dto.streamUrl);
    }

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
