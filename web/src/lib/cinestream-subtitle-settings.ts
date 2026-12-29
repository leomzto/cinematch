import type { CinestreamSource } from './cinestream-api';

export type SubtitleFontSize = 'sm' | 'md' | 'lg' | 'xl';
export type SubtitleFontFamily = 'sans' | 'serif' | 'mono' | 'casual';
export type SubtitleBackground = 'none' | 'semi' | 'dark' | 'solid';
export type SubtitleEdgeStyle = 'shadow' | 'outline' | 'none';
export type SubtitlePosition = 'bottom' | 'lower-mid' | 'top';

export interface SubtitleSettings {
  size: SubtitleFontSize;
  color: string;
  fontFamily: SubtitleFontFamily;
  background: SubtitleBackground;
  edgeStyle: SubtitleEdgeStyle;
  delaySeconds: number;
  position: SubtitlePosition;
  whatDidTheySayEnabled: boolean;
  secondarySubtitleLanguage: string;
}

export interface SubtitleCue {
  start: number;
  end: number;
  text: string;
}

export const DEFAULT_SUBTITLE_SETTINGS: SubtitleSettings = {
  size: 'md',
  color: '#ffffff',
  fontFamily: 'sans',
  background: 'semi',
  edgeStyle: 'shadow',
  delaySeconds: 0,
  position: 'bottom',
  whatDidTheySayEnabled: false,
  secondarySubtitleLanguage: 'off',
};

const STORAGE_KEY = 'claquet:subtitle-settings:v1';

export function loadSubtitleSettings(): SubtitleSettings {
  if (typeof window === 'undefined') return DEFAULT_SUBTITLE_SETTINGS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SUBTITLE_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<SubtitleSettings>;
    return {
      size:
        parsed.size === 'sm' || parsed.size === 'md' || parsed.size === 'lg' || parsed.size === 'xl'
          ? parsed.size
          : DEFAULT_SUBTITLE_SETTINGS.size,
      color:
        typeof parsed.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(parsed.color)
          ? parsed.color
          : DEFAULT_SUBTITLE_SETTINGS.color,
      fontFamily:
        parsed.fontFamily === 'sans' ||
        parsed.fontFamily === 'serif' ||
        parsed.fontFamily === 'mono' ||
        parsed.fontFamily === 'casual'
          ? parsed.fontFamily
          : DEFAULT_SUBTITLE_SETTINGS.fontFamily,
      background:
        parsed.background === 'none' ||
        parsed.background === 'semi' ||
        parsed.background === 'dark' ||
        parsed.background === 'solid'
          ? parsed.background
          : DEFAULT_SUBTITLE_SETTINGS.background,
      edgeStyle:
        parsed.edgeStyle === 'shadow' ||
        parsed.edgeStyle === 'outline' ||
        parsed.edgeStyle === 'none'
          ? parsed.edgeStyle
          : DEFAULT_SUBTITLE_SETTINGS.edgeStyle,
      delaySeconds:
        typeof parsed.delaySeconds === 'number' &&
        Number.isFinite(parsed.delaySeconds) &&
        parsed.delaySeconds >= -30 &&
        parsed.delaySeconds <= 30
          ? Math.round(parsed.delaySeconds * 100) / 100
          : DEFAULT_SUBTITLE_SETTINGS.delaySeconds,
      position:
        parsed.position === 'bottom' ||
        parsed.position === 'lower-mid' ||
        parsed.position === 'top'
          ? parsed.position
          : DEFAULT_SUBTITLE_SETTINGS.position,
      whatDidTheySayEnabled:
        typeof parsed.whatDidTheySayEnabled === 'boolean'
          ? parsed.whatDidTheySayEnabled
          : DEFAULT_SUBTITLE_SETTINGS.whatDidTheySayEnabled,
      secondarySubtitleLanguage:
        typeof parsed.secondarySubtitleLanguage === 'string' &&
        parsed.secondarySubtitleLanguage.trim().length > 0
          ? parsed.secondarySubtitleLanguage
          : DEFAULT_SUBTITLE_SETTINGS.secondarySubtitleLanguage,
    };
  } catch {
    return DEFAULT_SUBTITLE_SETTINGS;
  }
}

export function saveSubtitleSettings(settings: SubtitleSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

function parseVttTimestamp(raw: string): number {
  const cleaned = raw.trim().replace(',', '.');
  const parts = cleaned.split(':');
  if (parts.length === 3) {
    const h = Number(parts[0]);
    const m = Number(parts[1]);
    const s = Number(parts[2]);
    if (Number.isFinite(h) && Number.isFinite(m) && Number.isFinite(s)) {
      return h * 3600 + m * 60 + s;
    }
  } else if (parts.length === 2) {
    const m = Number(parts[0]);
    const s = Number(parts[1]);
    if (Number.isFinite(m) && Number.isFinite(s)) {
      return m * 60 + s;
    }
  }
  return NaN;
}

function cleanCueText(raw: string): string {
  return raw
    .replace(/\{\\[^}]*\}/g, '') // ASS/SSA override tags
    .replace(/<\/?(?:i|b|u|font|c|v|lang|ruby|rt)[^>]*>/gi, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .trim();
}

export function parseVttCues(vttContent: string): SubtitleCue[] {
  const normalized = vttContent.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const blocks = normalized.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l) => l.length > 0);
    if (lines.length === 0) continue;

    const timingIdx = lines.findIndex((l) => l.includes('-->'));
    if (timingIdx < 0) continue;

    const timingLine = lines[timingIdx];
    const [startRaw, endAndSettings] = timingLine.split('-->');
    if (!startRaw || !endAndSettings) continue;

    const endRaw = endAndSettings.trim().split(/\s+/)[0] ?? '';
    const start = parseVttTimestamp(startRaw);
    const end = parseVttTimestamp(endRaw);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;

    const text = cleanCueText(lines.slice(timingIdx + 1).join('\n'));
    if (!text) continue;

    cues.push({ start, end, text });
  }

  return cues;
}

export function getActiveSubtitleCues(
  cues: SubtitleCue[],
  currentTimeSeconds: number,
  delaySeconds: number,
): string[] {
  if (!cues.length || !Number.isFinite(currentTimeSeconds)) return [];
  // Positive delay = subtitle appears later (so we look up an earlier cue time)
  const effectiveTime = currentTimeSeconds - delaySeconds;
  const active: string[] = [];
  const seen = new Set<string>();

  for (const cue of cues) {
    if (effectiveTime >= cue.start && effectiveTime <= cue.end) {
      if (!seen.has(cue.text)) {
        seen.add(cue.text);
        active.push(cue.text);
      }
    }
  }
  return active;
}

/**
 * Resolve uma URL de legenda (relativa ao backend ou absoluta) para fetch seguro
 * em Web, Mobile Capacitor e Smart TVs empacotadas (file:// / capacitor://).
 */
export function resolveSubtitleFetchUrl(rawUrl: string, apiBaseUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (/^(?:https?:|blob:|data:)/i.test(trimmed)) {
    return trimmed;
  }
  const normalizedBase = apiBaseUrl.trim().replace(/\/+$/, '');
  if (/^\/api\/v1(?:\/|$)/i.test(trimmed)) {
    return `${normalizedBase}${trimmed.replace(/^\/api\/v1/i, '')}`;
  }
  if (trimmed.startsWith('/')) {
    const originBase = normalizedBase.replace(/\/api\/v1\/?$/i, '');
    return `${originBase}${trimmed}`;
  }
  return trimmed;
}

/**
 * Monta URL de fallback via proxy de legendas do Claquet (CORS + SRT->VTT)
 * quando o fetch direto falha por CORS ou restrição de origem em WebViews de TV/Mobile.
 */
export function buildSubtitleProxyFallbackUrl(
  rawUrl: string,
  apiBaseUrl: string,
): string | null {
  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  if (trimmed.includes('/cinestream/addons/subtitles/proxy')) return null;
  const normalizedBase = apiBaseUrl.trim().replace(/\/+$/, '');
  return `${normalizedBase}/cinestream/addons/subtitles/proxy?url=${encodeURIComponent(trimmed)}`;
}

export type SourceProbeStatus = 'ok' | 'broken' | 'unknown';

/**
 * Testa rapidamente se uma fonte de stream está acessível e reproduzível no navegador.
 * - IFRAME: considerado 'ok' (não pode ser inspecionado via CORS).
 * - HLS / DASH: testa via fetch (mesmo requisito CORS de hls.js/dash.js) validando HTTP 2xx e conteúdo não-HTML.
 * - MP4: testa via elemento <video preload="metadata"> desanexado (sem bloqueio de CORS).
 */
export async function probeStreamSource(
  source: CinestreamSource,
  signal?: AbortSignal,
  timeoutMs = 4500,
): Promise<SourceProbeStatus> {
  if (signal?.aborted) return 'unknown';
  if (source.format === 'IFRAME') return 'ok';
  if (!source.url || !/^https?:\/\/|^\//i.test(source.url)) return 'broken';

  // Evita falsos positivos em ambiente de testes unitários (jsdom)
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) {
    return 'unknown';
  }

  if (source.format === 'HLS' || source.format === 'DASH') {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = setTimeout(() => controller?.abort(), timeoutMs);
    const onAbort = () => controller?.abort();
    signal?.addEventListener('abort', onAbort, { once: true });

    try {
      const res = await fetch(source.url, {
        method: 'GET',
        signal: controller?.signal ?? signal,
      });
      if (!res.ok) return 'broken';
      const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
      if (contentType.includes('text/html')) {
        void res.body?.cancel().catch(() => {});
        return 'broken';
      }
      let headText = '';
      if (res.body && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        while (headText.length < 512) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value) {
            headText += decoder.decode(value, { stream: true });
          }
        }
        void reader.cancel().catch(() => {});
        headText = headText.slice(0, 512);
      } else {
        headText = (await res.text()).slice(0, 512);
      }
      if (/^\s*<!doctype html|^\s*<html/i.test(headText)) return 'broken';
      if (source.format === 'HLS' && !headText.includes('#EXTM3U')) return 'broken';
      if (source.format === 'DASH' && !/<MPD/i.test(headText)) return 'broken';
      return 'ok';
    } catch {
      return signal?.aborted || controller?.signal.aborted ? 'unknown' : 'broken';
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  // MP4: testa com elemento <video> desanexado para validar status HTTP + codec sem bloqueio CORS
  if (typeof document === 'undefined') return 'unknown';

  return new Promise<SourceProbeStatus>((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    let settled = false;
    const finish = (status: SourceProbeStatus) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      video.onloadedmetadata = null;
      video.onerror = null;
      try {
        video.removeAttribute('src');
        video.load();
      } catch {
        // Ignore cleanup errors
      }
      resolve(status);
    };

    const onAbort = () => finish('unknown');
    const timer = setTimeout(() => finish('unknown'), timeoutMs);

    signal?.addEventListener('abort', onAbort, { once: true });
    video.onloadedmetadata = () => finish('ok');
    video.onerror = () => finish('broken');
    video.src = source.url;
  });
}
