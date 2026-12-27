import { convertSrtToVtt } from '@/lib/cinestream-player-utils';
import {
  buildSubtitleProxyFallbackUrl,
  parseVttCues,
  resolveSubtitleFetchUrl,
  type SubtitleCue,
} from '@/lib/cinestream-subtitle-settings';

export interface LoadedSubtitleResult {
  vttText: string;
  blobUrl: string | null;
  cues: SubtitleCue[];
}

/**
 * Fetches an external or proxied subtitle file (with automatic proxy fallback on failure),
 * converts SRT to WebVTT when needed, parses VTT cues, and creates a local Blob URL.
 */
export async function loadSubtitleTrack(
  rawUrl: string,
  apiBaseUrl: string,
  signal?: AbortSignal,
  options?: { fallbackProxyOnError?: boolean },
): Promise<LoadedSubtitleResult> {
  const primaryUrl = resolveSubtitleFetchUrl(rawUrl, apiBaseUrl);
  if (!primaryUrl) {
    throw new Error('Invalid subtitle URL');
  }

  const fetchSubtitleResponse = async (targetUrl: string): Promise<string> => {
    const res = await fetch(targetUrl, signal ? { signal } : undefined);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return res.text();
  };

  let rawText: string;
  try {
    let res = await fetch(primaryUrl, signal ? { signal } : undefined);
    if (!res.ok && options?.fallbackProxyOnError) {
      const proxyUrl = buildSubtitleProxyFallbackUrl(primaryUrl, apiBaseUrl);
      if (proxyUrl) {
        res = await fetch(proxyUrl, signal ? { signal } : undefined);
      }
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    rawText = await res.text();
  } catch (primaryErr) {
    if (primaryErr instanceof DOMException && primaryErr.name === 'AbortError') {
      throw primaryErr;
    }
    if (!options?.fallbackProxyOnError) {
      throw primaryErr;
    }
    const proxyUrl = buildSubtitleProxyFallbackUrl(primaryUrl, apiBaseUrl);
    if (!proxyUrl) throw primaryErr;
    rawText = await fetchSubtitleResponse(proxyUrl);
  }

  const clean = rawText.replace(/^\uFEFF/, '').trim();
  const vttText = /^WEBVTT\b/i.test(clean) ? `${clean}\n` : convertSrtToVtt(rawText);
  const cues = parseVttCues(vttText);
  const blobUrl =
    typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL(new Blob([vttText], { type: 'text/vtt;charset=utf-8' }))
      : null;

  return { vttText, blobUrl, cues };
}
