import type { PlayerEngineId, PlayerSubtitleSource } from './types';

export interface AndroidNativePlayerLaunchOptions {
  url: string;
  title?: string;
  subtitle?: string;
  format?: string;
  headers?: Record<string, string>;
  subtitles?: PlayerSubtitleSource[];
  startPositionMs?: number;
  engine?: 'exoplayer' | 'libvlc' | 'auto';
  autoFallback?: boolean;
}

export interface AndroidNativePlayerResult {
  positionMs: number;
  durationMs: number;
  completed: boolean;
  engineUsed: PlayerEngineId;
  returnedProgress: boolean;
  launched?: boolean;
  error?: string;
}

interface RawNativePlayerResult {
  positionMs?: number;
  durationMs?: number;
  completed?: boolean;
  engineUsed?: string;
  returnedProgress?: boolean;
  launched?: boolean;
  error?: string;
}

interface CapacitorClaquetPlayerPlugin {
  playNative?: (
    options: AndroidNativePlayerLaunchOptions,
  ) => Promise<RawNativePlayerResult>;
  play?: (
    options: AndroidNativePlayerLaunchOptions,
  ) => Promise<RawNativePlayerResult>;
  openExternal?: (
    options: Omit<AndroidNativePlayerLaunchOptions, 'engine'>,
  ) => Promise<RawNativePlayerResult>;
}

interface JsBridgeClaquetNativePlayer {
  play?: (payloadJson: string) => Promise<string | RawNativePlayerResult> | string | RawNativePlayerResult;
  openExternal?: (
    payloadJson: string,
  ) => Promise<string | RawNativePlayerResult> | string | RawNativePlayerResult;
}

interface AndroidBridgeWindow {
  Capacitor?: {
    Plugins?: {
      ClaquetPlayer?: CapacitorClaquetPlayerPlugin;
    };
  };
  ClaquetNativePlayer?: JsBridgeClaquetNativePlayer;
}

function getAndroidBridgeWindow(): AndroidBridgeWindow | null {
  if (typeof window === 'undefined') return null;
  return window as unknown as AndroidBridgeWindow;
}

function normalizeEngineUsed(
  raw: string | undefined,
  fallback: PlayerEngineId,
): PlayerEngineId {
  if (
    raw === 'exoplayer' ||
    raw === 'libvlc' ||
    raw === 'avplay' ||
    raw === 'html5' ||
    raw === 'external'
  ) {
    return raw;
  }
  return fallback;
}

function normalizeNativeResult(
  raw: string | RawNativePlayerResult | undefined | null,
  fallbackEngine: PlayerEngineId,
  fallbackStartMs = 0,
): AndroidNativePlayerResult {
  let parsed: RawNativePlayerResult | null = null;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw) as RawNativePlayerResult;
    } catch {
      parsed = null;
    }
  } else if (raw && typeof raw === 'object') {
    parsed = raw;
  }

  if (!parsed) {
    return {
      positionMs: Math.max(0, Math.round(fallbackStartMs)),
      durationMs: 0,
      completed: false,
      engineUsed: fallbackEngine,
      returnedProgress: false,
    };
  }

  const positionMs =
    typeof parsed.positionMs === 'number' && Number.isFinite(parsed.positionMs)
      ? Math.max(0, Math.round(parsed.positionMs))
      : Math.max(0, Math.round(fallbackStartMs));
  const durationMs =
    typeof parsed.durationMs === 'number' && Number.isFinite(parsed.durationMs)
      ? Math.max(0, Math.round(parsed.durationMs))
      : 0;

  return {
    positionMs,
    durationMs,
    completed: Boolean(parsed.completed),
    engineUsed: normalizeEngineUsed(parsed.engineUsed, fallbackEngine),
    returnedProgress:
      typeof parsed.returnedProgress === 'boolean'
        ? parsed.returnedProgress
        : typeof parsed.positionMs === 'number' && parsed.positionMs >= 0,
    launched: typeof parsed.launched === 'boolean' ? parsed.launched : !parsed.error,
    ...(parsed.error ? { error: parsed.error } : {}),
  };
}

export async function launchAndroidNativePlayer(
  options: AndroidNativePlayerLaunchOptions,
): Promise<AndroidNativePlayerResult> {
  const fallbackEngine: PlayerEngineId =
    options.engine === 'libvlc' ? 'libvlc' : 'exoplayer';
  const fallbackStartMs = options.startPositionMs ?? 0;

  const w = getAndroidBridgeWindow();
  const capPlugin = w?.Capacitor?.Plugins?.ClaquetPlayer;
  const jsBridge = w?.ClaquetNativePlayer;

  const playFn = capPlugin?.playNative ?? capPlugin?.play;
  if (capPlugin && typeof playFn === 'function') {
    try {
      const raw = await playFn.call(capPlugin, options);
      return normalizeNativeResult(raw, fallbackEngine, fallbackStartMs);
    } catch (err) {
      return {
        positionMs: Math.max(0, Math.round(fallbackStartMs)),
        durationMs: 0,
        completed: false,
        engineUsed: fallbackEngine,
        returnedProgress: false,
        error:
          err instanceof Error
            ? err.message
            : 'Falha ao iniciar o player nativo Android.',
      };
    }
  }

  if (jsBridge && typeof jsBridge.play === 'function') {
    try {
      const raw = await Promise.resolve(jsBridge.play(JSON.stringify(options)));
      return normalizeNativeResult(raw, fallbackEngine, fallbackStartMs);
    } catch (err) {
      return {
        positionMs: Math.max(0, Math.round(fallbackStartMs)),
        durationMs: 0,
        completed: false,
        engineUsed: fallbackEngine,
        returnedProgress: false,
        error:
          err instanceof Error
            ? err.message
            : 'Falha ao iniciar o player nativo Android via JsBridge.',
      };
    }
  }

  return {
    positionMs: Math.max(0, Math.round(fallbackStartMs)),
    durationMs: 0,
    completed: false,
    engineUsed: fallbackEngine,
    returnedProgress: false,
    error: 'Bridge nativo ClaquetPlayer indisponível neste dispositivo.',
  };
}

export async function launchAndroidExternalPlayer(
  options: Omit<AndroidNativePlayerLaunchOptions, 'engine'>,
): Promise<AndroidNativePlayerResult> {
  const fallbackStartMs = options.startPositionMs ?? 0;
  const w = getAndroidBridgeWindow();
  const capPlugin = w?.Capacitor?.Plugins?.ClaquetPlayer;
  const jsBridge = w?.ClaquetNativePlayer;

  if (capPlugin && typeof capPlugin.openExternal === 'function') {
    try {
      const raw = await capPlugin.openExternal(options);
      return normalizeNativeResult(raw, 'external', fallbackStartMs);
    } catch (err) {
      return {
        positionMs: Math.max(0, Math.round(fallbackStartMs)),
        durationMs: 0,
        completed: false,
        engineUsed: 'external',
        returnedProgress: false,
        error:
          err instanceof Error
            ? err.message
            : 'Falha ao abrir player externo no Android.',
      };
    }
  }

  if (jsBridge && typeof jsBridge.openExternal === 'function') {
    try {
      const raw = await Promise.resolve(
        jsBridge.openExternal(JSON.stringify(options)),
      );
      return normalizeNativeResult(raw, 'external', fallbackStartMs);
    } catch (err) {
      return {
        positionMs: Math.max(0, Math.round(fallbackStartMs)),
        durationMs: 0,
        completed: false,
        engineUsed: 'external',
        returnedProgress: false,
        error:
          err instanceof Error
            ? err.message
            : 'Falha ao abrir player externo via JsBridge.',
      };
    }
  }

  return {
    positionMs: Math.max(0, Math.round(fallbackStartMs)),
    durationMs: 0,
    completed: false,
    engineUsed: 'external',
    returnedProgress: false,
    error: 'Bridge de player externo indisponível neste dispositivo.',
  };
}
