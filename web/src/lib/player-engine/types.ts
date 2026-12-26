export type PlayerEngineId = 'exoplayer' | 'libvlc' | 'avplay' | 'html5' | 'external';

export type PlayerPreferenceEngine = 'auto' | PlayerEngineId;

export type PlayerPlatform =
  | 'android-mobile'
  | 'android-tv'
  | 'tizen'
  | 'webos'
  | 'web';

export interface PlayerSubtitleSource {
  url: string;
  label: string;
  code?: string;
  language?: string;
  format?: string;
}

export interface PlayerSource {
  url: string;
  format?: 'MP4' | 'HLS' | 'DASH' | 'MKV' | 'IFRAME' | string;
  title?: string;
  subtitle?: string;
  headers?: Record<string, string>;
  subtitles?: PlayerSubtitleSource[];
}

export interface PlayerTrack {
  id: string;
  index: number;
  label: string;
  language: string;
  active?: boolean;
}

export interface PlayerCallbacks {
  onReady?: (durationMs: number) => void;
  onBuffering?: (buffering: boolean) => void;
  onBufferingStart?: () => void;
  onBufferingComplete?: () => void;
  onProgress?: (positionMs: number, durationMs: number) => void;
  onTimeUpdate?: (positionMs: number, durationMs: number) => void;
  onError?: (code: string, message: string, recoverable?: boolean) => void;
  onEnded?: () => void;
  onTracksChanged?: (audio: PlayerTrack[], subtitles: PlayerTrack[]) => void;
}

export interface PlayerEngineOption {
  id: PlayerEngineId;
  label: string;
  description: string;
  isNative: boolean;
}

export interface PlayerEngine {
  readonly id: PlayerEngineId;
  readonly label: string;
  load(source: PlayerSource, startPositionMs?: number): Promise<void>;
  play(): Promise<void> | void;
  pause(): void;
  seekTo(ms: number): void;
  getCurrentPosition(): number;
  getDuration(): number;
  getAudioTracks(): PlayerTrack[];
  setAudioTrack(trackId: string): void;
  getSubtitleTracks(): PlayerTrack[];
  setSubtitleTrack(trackId: string | null): void;
  destroy(): void;
}
