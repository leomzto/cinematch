import type {
  AddonPlaybackFormat,
  StremioManifest,
  StremioStream,
} from '@cinematch/cinestream-addon-types';

export interface ParsedLanguageResult {
  code: string;
  label: string;
  confirmedPtBr: boolean;
}

const PT_BR_EXACT_REGEX =
  /\b(pt[-_ ]?br|por[-_ ]?br|pob|portugu[eê]s\s*(?:\(|-|\s)*(?:brasil|br)\)?|brazilian\s*portuguese|dublado\s*pt[-_ ]?br|leg(?:enda)?\.?\s*pt[-_ ]?br)\b/i;

const PT_PT_REGEX =
  /\b(pt[-_ ]?pt|portugu[eê]s\s*(?:\(|-|\s)*(?:portugal|europeu|pt-pt)\)?|european\s*portuguese)\b/i;

const PT_GENERIC_REGEX = /\b(pt|por|portuguese|portugu[eê]s)\b/i;

/**
 * Classificação rigorosa de idiomas para add-ons:
 * - Somente marcadores explícitos de português brasileiro retornam `pt-BR` e `confirmedPtBr: true`.
 * - `pt-PT` retorna `pt-PT` (`confirmedPtBr: false`).
 * - `pt`, `por` ou `português` genérico retornam `pt` (`confirmedPtBr: false`).
 */
export function parseStrictAddonLanguage(rawCode?: string | null, rawText?: string | null): ParsedLanguageResult {
  const combined = `${rawCode ?? ''} ${rawText ?? ''}`.trim();
  if (!combined) {
    return { code: 'und', label: 'Idioma não informado', confirmedPtBr: false };
  }

  if (combined.includes('🇧🇷') || PT_BR_EXACT_REGEX.test(combined)) {
    return { code: 'pt-BR', label: 'Português (Brasil)', confirmedPtBr: true };
  }
  if (combined.includes('🇵🇹') || PT_PT_REGEX.test(combined)) {
    return { code: 'pt-PT', label: 'Português (Portugal)', confirmedPtBr: false };
  }
  if (PT_GENERIC_REGEX.test(combined)) {
    return { code: 'pt', label: 'Português (região não especificada)', confirmedPtBr: false };
  }
  if (/\b(en|eng|en-us|en-gb|english|ingl[eê]s)\b/i.test(combined)) {
    return { code: 'en', label: 'Inglês', confirmedPtBr: false };
  }
  if (/\b(es|spa|es-la|lat|latino|spanish|espanhol|castellano)\b/i.test(combined)) {
    return { code: 'es', label: 'Espanhol', confirmedPtBr: false };
  }
  if (/\b(ja|jpn|japanese|japon[eê]s)\b/i.test(combined)) {
    return { code: 'ja', label: 'Japonês', confirmedPtBr: false };
  }
  if (/\b(ko|kor|korean|coreano)\b/i.test(combined)) {
    return { code: 'ko', label: 'Coreano', confirmedPtBr: false };
  }
  if (/\b(fr|fra|fre|french|franc[eê]s)\b/i.test(combined)) {
    return { code: 'fr', label: 'Francês', confirmedPtBr: false };
  }

  const normalized = (rawCode ?? combined).trim().toLowerCase().slice(0, 12) || 'und';
  return { code: normalized, label: (rawCode ?? combined).trim(), confirmedPtBr: false };
}

export function extractQualityBadge(text?: string | null): string | null {
  if (!text) return null;
  if (/\b(2160p|4k|uhd)\b/i.test(text)) return '4K';
  if (/\b1080p\b/i.test(text)) return '1080p';
  if (/\b720p\b/i.test(text)) return '720p';
  if (/\b480p\b/i.test(text)) return '480p';
  return null;
}

/**
 * Classifica o formato real de uma entrada de stream Stremio.
 * Nunca transforma torrents (infoHash/magnet) ou páginas HTML externas em stream direto.
 */
export function classifyStremioStream(stream: StremioStream): AddonPlaybackFormat {
  if (stream.infoHash) return 'UNSUPPORTED';
  const candidateUrl = stream.url?.trim();
  if (!candidateUrl) {
    return stream.externalUrl ? 'EXTERNAL_LINK' : 'UNSUPPORTED';
  }
  if (/^magnet:/i.test(candidateUrl)) return 'UNSUPPORTED';

  try {
    const parsed = new URL(candidateUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return 'UNSUPPORTED';
    }
    const lowerPath = parsed.pathname.toLowerCase();
    if (lowerPath.endsWith('.m3u8') || /\.m3u8(\?|$)/i.test(candidateUrl)) return 'HLS';
    if (lowerPath.endsWith('.mpd') || /\.mpd(\?|$)/i.test(candidateUrl)) return 'DASH';
    if (
      lowerPath.endsWith('.mp4') ||
      lowerPath.endsWith('.m4v') ||
      lowerPath.endsWith('.webm') ||
      /\.mp4(\?|$)/i.test(candidateUrl)
    ) {
      return 'MP4';
    }
    const hint = stream.behaviorHints?.proxyHeaders ? 'HLS' : null;
    if (hint) return hint;
    // Streams HTTPS/HTTP sem extensão no path: se marcado notWebReady (comum em links MP4/MKV de add-ons), usa MP4 direto em vez de descartar
    return stream.behaviorHints?.notWebReady ? 'MP4' : 'HLS';
  } catch {
    return 'UNSUPPORTED';
  }
}

export function normalizeStremioResourceSupport(
  manifest: StremioManifest,
  resourceName: string,
  contentType: string,
  externalId: string,
): boolean {
  const resources = Array.isArray(manifest.resources) ? manifest.resources : [];
  for (const res of resources) {
    if (typeof res === 'string') {
      if (res !== resourceName) continue;
      if (Array.isArray(manifest.types) && !manifest.types.includes(contentType)) continue;
      if (
        Array.isArray(manifest.idPrefixes) &&
        manifest.idPrefixes.length > 0 &&
        !manifest.idPrefixes.some((prefix) => externalId.startsWith(prefix))
      ) {
        continue;
      }
      return true;
    }

    if (res && typeof res === 'object' && res.name === resourceName) {
      const types = res.types ?? manifest.types ?? [];
      if (types.length > 0 && !types.includes(contentType)) continue;
      const prefixes = res.idPrefixes ?? manifest.idPrefixes ?? [];
      if (prefixes.length > 0 && !prefixes.some((prefix) => externalId.startsWith(prefix))) {
        continue;
      }
      return true;
    }
  }
  return false;
}

export function buildStremioExternalIds(params: {
  imdbId?: string | null;
  tmdbId?: number | null;
  type: 'MOVIE' | 'SERIES';
  seasonNumber?: number;
  episodeNumber?: number;
}): Array<{ baseId: string; requestId: string }> {
  const candidates: string[] = [];
  if (params.imdbId && /^tt\d+$/i.test(params.imdbId.trim())) {
    candidates.push(params.imdbId.trim());
  }
  if (typeof params.tmdbId === 'number' && Number.isInteger(params.tmdbId) && params.tmdbId > 0) {
    candidates.push(`tmdb:${params.tmdbId}`);
  }

  return candidates.map((baseId) => {
    if (
      params.type === 'SERIES' &&
      typeof params.seasonNumber === 'number' &&
      typeof params.episodeNumber === 'number'
    ) {
      return {
        baseId,
        requestId: `${baseId}:${params.seasonNumber}:${params.episodeNumber}`,
      };
    }
    return { baseId, requestId: baseId };
  });
}

export function maskSensitiveManifestUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const segments = parsed.pathname.split('/');
    const maskedSegments = segments.map((seg, idx) => {
      if (!seg || seg === 'manifest.json') return seg;
      if (idx > 0 && (segments[idx - 1] === 'u' || seg.length >= 16)) {
        return `${seg.slice(0, 3)}***${seg.slice(-2)}`;
      }
      return seg;
    });
    const hasQuery = parsed.search.length > 0;
    return `${parsed.origin}${maskedSegments.join('/')}${hasQuery ? '?***' : ''}`;
  } catch {
    return '[url-protegida]';
  }
}
