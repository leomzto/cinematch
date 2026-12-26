import type {
  PlayerEngineId,
  PlayerEngineOption,
  PlayerPlatform,
  PlayerPreferenceEngine,
} from './types';

interface PlayerRuntimeWindow {
  tizen?: unknown;
  webapis?: {
    avplay?: unknown;
  };
  webOS?: unknown;
  webOSSystem?: unknown;
  Capacitor?: {
    getPlatform?: () => string;
    Plugins?: {
      ClaquetPlayer?: unknown;
    };
  };
  ClaquetNativePlayer?: unknown;
  ClaquetNativeApp?: {
    getFlavor?: () => string;
    isTv?: () => boolean;
  };
}

function getRuntimeWindow(): PlayerRuntimeWindow | null {
  if (typeof window === 'undefined') return null;
  return window as unknown as PlayerRuntimeWindow;
}

export function hasAndroidNativePlayerBridge(): boolean {
  const w = getRuntimeWindow();
  if (!w) return false;
  return Boolean(w.Capacitor?.Plugins?.ClaquetPlayer || w.ClaquetNativePlayer);
}

export function hasTizenAvPlay(): boolean {
  const w = getRuntimeWindow();
  if (!w) return false;
  return Boolean(w.webapis?.avplay);
}

export function detectPlayerPlatform(): PlayerPlatform {
  const w = getRuntimeWindow();
  if (!w) return 'web';

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';

  if (w.tizen || w.webapis?.avplay || /Tizen/i.test(ua)) {
    return 'tizen';
  }

  if (w.webOS || w.webOSSystem || /Web0S|webOS/i.test(ua)) {
    return 'webos';
  }

  const nativeFlavor = w.ClaquetNativeApp?.getFlavor?.();
  const isNativeTv =
    w.ClaquetNativeApp?.isTv?.() === true ||
    nativeFlavor === 'tv' ||
    (typeof document !== 'undefined' &&
      document.documentElement?.dataset?.tvPlatform === 'androidtv');

  if (isNativeTv) {
    return 'android-tv';
  }

  const isAndroidUa = /Android/i.test(ua);
  const isAndroidTvUa =
    isAndroidUa &&
    /AndroidTV|Android TV|GoogleTV|BRAVIA|AFT[A-Z0-9]|SHIELD|MiTV|SmartTV|Leanback|\bTV\b/i.test(
      ua,
    );

  if (isAndroidTvUa) {
    return 'android-tv';
  }

  if (
    w.Capacitor?.getPlatform?.() === 'android' ||
    hasAndroidNativePlayerBridge() ||
    Boolean(w.ClaquetNativeApp) ||
    isAndroidUa
  ) {
    return 'android-mobile';
  }

  return 'web';
}

const ENGINE_METADATA: Record<PlayerEngineId, PlayerEngineOption> = {
  exoplayer: {
    id: 'exoplayer',
    label: 'ExoPlayer (Media3)',
    description: 'Player nativo Android com decodificação de hardware, HLS/DASH e HDR.',
    isNative: true,
  },
  libvlc: {
    id: 'libvlc',
    label: 'libVLC',
    description: 'Player nativo com ampla compatibilidade para MKV, DTS, AC3 e legendas ASS.',
    isNative: true,
  },
  avplay: {
    id: 'avplay',
    label: 'Samsung AVPlay',
    description: 'Player nativo Samsung Tizen com decodificação direta por hardware.',
    isNative: true,
  },
  html5: {
    id: 'html5',
    label: 'HTML5',
    description: 'Player integrado do navegador com suporte a HLS.js, dash.js e vídeo nativo.',
    isNative: false,
  },
  external: {
    id: 'external',
    label: 'Player Externo',
    description: 'Abre o stream diretamente em um player instalado no dispositivo.',
    isNative: true,
  },
};

export function getEngineDisplayLabel(id: PlayerEngineId): string {
  return ENGINE_METADATA[id]?.label ?? id;
}

export function getAvailableEnginesForPlatform(
  platform?: PlayerPlatform,
): PlayerEngineOption[] {
  const resolved = platform ?? detectPlayerPlatform();

  switch (resolved) {
    case 'android-mobile':
    case 'android-tv':
      return [
        ENGINE_METADATA.exoplayer,
        ENGINE_METADATA.libvlc,
        ENGINE_METADATA.html5,
        ENGINE_METADATA.external,
      ];
    case 'tizen':
      return [ENGINE_METADATA.avplay, ENGINE_METADATA.html5];
    case 'webos':
      return [
        {
          ...ENGINE_METADATA.html5,
          description: 'Player nativo HTML5 com aceleração de hardware da LG webOS.',
        },
      ];
    case 'web':
    default:
      return [ENGINE_METADATA.html5];
  }
}

export function resolveEffectiveEngine(
  preferred: PlayerPreferenceEngine | undefined,
  platform?: PlayerPlatform,
): PlayerEngineId {
  const resolvedPlatform = platform ?? detectPlayerPlatform();
  const available = getAvailableEnginesForPlatform(resolvedPlatform);

  if (preferred && preferred !== 'auto') {
    const match = available.find((entry) => entry.id === preferred);
    if (match) {
      return match.id;
    }
  }

  switch (resolvedPlatform) {
    case 'android-mobile':
    case 'android-tv':
      return 'exoplayer';
    case 'tizen':
      return 'avplay';
    case 'webos':
    case 'web':
    default:
      return 'html5';
  }
}

export function getFallbackEngine(
  failedEngine: PlayerEngineId,
  platform?: PlayerPlatform,
): PlayerEngineId | null {
  const resolvedPlatform = platform ?? detectPlayerPlatform();
  const availableIds = new Set(
    getAvailableEnginesForPlatform(resolvedPlatform).map((entry) => entry.id),
  );

  if (failedEngine === 'exoplayer') {
    if (availableIds.has('libvlc')) return 'libvlc';
    return availableIds.has('html5') ? 'html5' : null;
  }

  if (failedEngine === 'libvlc') {
    return availableIds.has('html5') ? 'html5' : null;
  }

  if (failedEngine === 'avplay') {
    return availableIds.has('html5') ? 'html5' : null;
  }

  if (failedEngine === 'external') {
    return availableIds.has('html5') ? 'html5' : null;
  }

  return null;
}

export function buildExternalWebPlayerUrl(
  app: 'vlc' | 'mpv' | 'iina',
  streamUrl: string,
): string {
  const trimmed = streamUrl.trim();
  if (!trimmed) return '';

  switch (app) {
    case 'vlc':
      return `vlc://${trimmed}`;
    case 'mpv':
      return `mpv://${trimmed}`;
    case 'iina':
      return `iina://weblink?url=${encodeURIComponent(trimmed)}`;
  }
}
