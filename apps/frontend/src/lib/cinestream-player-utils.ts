import { isPtBrLanguage, normalizeStreamingLanguageCode } from '@cinematch/shared';
import type { CinestreamSource } from './cinestream-api';

export interface InternalAudioTrackOption {
  id: string;
  index: number;
  engine: 'hls' | 'dash' | 'native';
  code: string;
  label: string;
  isDubbed: boolean;
}

export interface AlternativeAudioSourceOption {
  sourceIndex: number;
  label: string;
  code: string;
  isDubbed: boolean;
}

const SRT_TIMECODE_PATTERN =
  /^(\d{1,2}:\d{2}:\d{2}),(\d{3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}),(\d{3})(.*)$/;

/**
 * Converte legendas SubRip (.srt) para WebVTT (.vtt) utilizável em `<track>` HTML5.
 * Remove BOM UTF-8, normaliza quebras de linha e converte vírgulas de milissegundos em pontos.
 */
export function convertSrtToVtt(srtContent: string): string {
  const withoutBom = srtContent.replace(/^\uFEFF/, '');
  const normalized = withoutBom.replace(/\r\n?/g, '\n').trim();
  if (!normalized) {
    return 'WEBVTT\n\n';
  }

  const lines = normalized.split('\n');
  const outLines: string[] = [];

  for (const line of lines) {
    const match = line.match(SRT_TIMECODE_PATTERN);
    if (match) {
      const startHms = match[1].padStart(8, '0');
      const startMs = match[2];
      const endHms = match[3].padStart(8, '0');
      const endMs = match[4];
      const settings = match[5] ?? '';
      outLines.push(`${startHms}.${startMs} --> ${endHms}.${endMs}${settings}`);
    } else {
      outLines.push(line);
    }
  }

  return `WEBVTT\n\n${outLines.join('\n')}\n`;
}

function getSourceAudioSignature(source: CinestreamSource): string {
  if (!source.audioTracks.length) {
    return 'default:orig';
  }
  return source.audioTracks
    .map((a) => `${normalizeStreamingLanguageCode(a.code, a.label)}:${a.isDubbed ? 'dub' : 'orig'}`)
    .sort()
    .join('|');
}

/**
 * Identifica outras fontes do mesmo título que oferecem perfil de áudio distinto
 * (ex.: fonte dublada PT-BR vs fonte original em inglês) para troca funcional de áudio.
 */
export function getAlternativeAudioSources(
  sources: CinestreamSource[],
  activeSourceIndex: number,
): AlternativeAudioSourceOption[] {
  const activeSource = sources[activeSourceIndex];
  if (!activeSource) return [];
  const activeSignature = getSourceAudioSignature(activeSource);

  const seenKeys = new Set<string>();
  const results: AlternativeAudioSourceOption[] = [];

  sources.forEach((src, index) => {
    if (index === activeSourceIndex) return;
    const signature = getSourceAudioSignature(src);
    if (signature === activeSignature || seenKeys.has(signature)) {
      return;
    }
    seenKeys.add(signature);

    const primaryTrack =
      src.audioTracks.find((a) => isPtBrLanguage(a.code, a.label) && a.isDubbed) ??
      src.audioTracks.find((a) => a.isDefault) ??
      src.audioTracks[0];

    const code = primaryTrack
      ? normalizeStreamingLanguageCode(primaryTrack.code, primaryTrack.label) || primaryTrack.code
      : 'orig';
    const isDubbed = Boolean(primaryTrack?.isDubbed);
    const trackText = primaryTrack
      ? `${primaryTrack.label} ${isDubbed ? '(Dublado)' : '(Original)'}`
      : 'Áudio alternativo';

    results.push({
      sourceIndex: index,
      code,
      isDubbed,
      label: `${trackText} — ${src.providerName} · ${src.format}${src.quality ? ` (${src.quality})` : ''}`,
    });
  });

  return results;
}

/**
 * Seleciona a próxima fonte ainda não marcada como falha para evitar loops no fallback.
 */
export function findNextAvailableSourceIndex(
  totalSources: number,
  currentIndex: number,
  failedIndices: ReadonlySet<number>,
): number | null {
  if (totalSources <= 1) return null;

  for (let i = currentIndex + 1; i < totalSources; i += 1) {
    if (!failedIndices.has(i)) return i;
  }
  for (let i = 0; i < currentIndex; i += 1) {
    if (!failedIndices.has(i)) return i;
  }
  return null;
}
