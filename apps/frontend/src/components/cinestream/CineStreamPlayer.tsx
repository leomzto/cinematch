'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Captions,
  Languages,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type { CinestreamSource } from '@/lib/cinestream-api';

export interface CineStreamPlayerProps {
  title: string;
  subtitle?: string;
  sources: CinestreamSource[];
  audioNotice?: string;
  initialPositionSeconds?: number;
  onProgress?: (positionSeconds: number, durationSeconds: number) => void;
  onPlaybackComplete?: (durationSeconds: number) => void;
  onNextEpisode?: () => void;
  hasNextEpisode?: boolean;
}

function formatClock(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '0:00';
  const rounded = Math.floor(totalSeconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function isPtBr(code: string, label: string): boolean {
  const c = code.toLowerCase();
  const l = label.toLowerCase();
  return c === 'pt-br' || c === 'pt_br' || l.includes('brasil') || l.includes('pt-br');
}

export function CineStreamPlayer({
  title,
  subtitle,
  sources,
  audioNotice,
  initialPositionSeconds = 0,
  onProgress,
  onPlaybackComplete,
  onNextEpisode,
  hasNextEpisode = false,
}: CineStreamPlayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const completedEmittedRef = useRef(false);
  const resumedOnceRef = useRef(false);

  const [activeSourceIndex, setActiveSourceIndex] = useState(0);
  const [selectedAudioKey, setSelectedAudioKey] = useState<string>('');
  const [selectedSubtitleKey, setSelectedSubtitleKey] = useState<string>('off');
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [currentTime, setCurrentTime] = useState(initialPositionSeconds);
  const [duration, setDuration] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [playerError, setPlayerError] = useState<string | null>(null);

  const activeSource = sources[activeSourceIndex] ?? null;

  // Reset source index when source list changes (e.g. episode change)
  useEffect(() => {
    setActiveSourceIndex(0);
    setPlayerError(null);
    completedEmittedRef.current = false;
    resumedOnceRef.current = false;
  }, [sources]);

  // Default audio & subtitle selection (prefer PT-BR dubbed audio if confirmed, and PT-BR subtitles)
  useEffect(() => {
    if (!activeSource) {
      setSelectedAudioKey('');
      setSelectedSubtitleKey('off');
      return;
    }

    const ptAudio =
      activeSource.audioTracks.find((a) => isPtBr(a.code, a.label) && a.isDubbed) ??
      activeSource.audioTracks.find((a) => isPtBr(a.code, a.label)) ??
      activeSource.audioTracks.find((a) => a.isDefault) ??
      activeSource.audioTracks[0];
    setSelectedAudioKey(ptAudio ? `${ptAudio.code}:${ptAudio.isDubbed ? 'dub' : 'orig'}` : '');

    const ptSub =
      activeSource.subtitleTracks.find((s) => isPtBr(s.code, s.label)) ??
      activeSource.subtitleTracks.find((s) => s.isDefault) ??
      activeSource.subtitleTracks[0];
    setSelectedSubtitleKey(ptSub ? `${ptSub.code}:${ptSub.format}` : 'off');
  }, [activeSource]);

  const activeAudio = useMemo(() => {
    if (!activeSource) return null;
    return (
      activeSource.audioTracks.find(
        (a) => `${a.code}:${a.isDubbed ? 'dub' : 'orig'}` === selectedAudioKey,
      ) ?? null
    );
  }, [activeSource, selectedAudioKey]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play().catch(() => {
        setPlayerError('Não foi possível iniciar a reprodução nesta fonte.');
      });
    } else {
      video.pause();
    }
  }, []);

  const seekBy = useCallback((deltaSeconds: number) => {
    const video = videoRef.current;
    if (!video) return;
    const maxTime = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : Infinity;
    const next = Math.max(0, Math.min(maxTime, video.currentTime + deltaSeconds));
    video.currentTime = next;
    setCurrentTime(next);
  }, []);

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    const next = !video.muted;
    video.muted = next;
    setMuted(next);
  }, []);

  const handleVolumeChange = useCallback((nextVolume: number) => {
    const video = videoRef.current;
    if (!video) return;
    const clamped = Math.max(0, Math.min(1, nextVolume));
    video.volume = clamped;
    video.muted = clamped === 0;
    setVolume(clamped);
    setMuted(clamped === 0);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const el = containerRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) {
        await el.requestFullscreen?.();
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen?.();
        setIsFullscreen(false);
      }
    } catch {
      // Ignore fullscreen denial in restricted iframes/browsers
    }
  }, []);

  const tryFallbackSource = useCallback(
    (reason: string) => {
      if (activeSourceIndex + 1 < sources.length) {
        setPlayerError(`${reason} Tentando fonte alternativa...`);
        setActiveSourceIndex((prev) => prev + 1);
      } else {
        setPlayerError(`${reason} Nenhuma outra fonte direta compatível disponível.`);
      }
    },
    [activeSourceIndex, sources.length],
  );

  // Sync WebVTT <track> visibility inside the video element
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !video.textTracks) return;
    for (let i = 0; i < video.textTracks.length; i += 1) {
      const track = video.textTracks[i];
      const trackKey = `${track.language}:vtt`;
      const altKey = `${track.language}:srt`;
      if (
        selectedSubtitleKey !== 'off' &&
        (selectedSubtitleKey === trackKey ||
          selectedSubtitleKey === altKey ||
          selectedSubtitleKey.startsWith(`${track.language}:`))
      ) {
        track.mode = 'showing';
      } else {
        track.mode = 'disabled';
      }
    }
  }, [selectedSubtitleKey, activeSource]);

  const handleMarkComplete = useCallback(() => {
    if (completedEmittedRef.current) return;
    completedEmittedRef.current = true;
    onPlaybackComplete?.(duration || currentTime);
  }, [onPlaybackComplete, duration, currentTime]);

  if (!activeSource) {
    return (
      <div className="rounded-[14px] border border-[var(--border)] bg-[var(--bg-elevated)] p-6 text-center space-y-3">
        <AlertTriangle className="mx-auto h-8 w-8 text-[var(--gold)]" aria-hidden="true" />
        <p className="text-sm font-semibold text-[var(--text)]">
          Nenhuma fonte de reprodução direta configurada para este título
        </p>
        <p className="mx-auto max-w-xl text-xs text-[var(--text-muted)]">
          {audioNotice ??
            'Utilize os links oficiais abaixo para assistir nas plataformas licenciadas ou configure um adaptador de mídia autorizada.'}
        </p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="overflow-hidden rounded-[14px] border border-[var(--border)] bg-[#06090f] text-[#f4f6fc] shadow-2xl"
    >
      {/* Top title & selector bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#0b101b]/95 px-4 py-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-white">{title}</p>
          {subtitle ? <p className="truncate text-xs text-slate-400">{subtitle}</p> : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Seletor de fonte / provedor / qualidade */}
          {sources.length > 0 ? (
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-300">
              <span className="sr-only">Fonte de reprodução</span>
              <select
                aria-label="Selecionar fonte de reprodução"
                value={activeSourceIndex}
                onChange={(e) => {
                  setPlayerError(null);
                  setActiveSourceIndex(Number(e.target.value));
                }}
                className="rounded-[6px] border border-white/15 bg-[#121928] px-2.5 py-1.5 text-xs text-white"
              >
                {sources.map((src, idx) => (
                  <option key={`${src.providerId}-${src.format}-${idx}`} value={idx}>
                    {src.providerName} · {src.format}
                    {src.quality ? ` (${src.quality})` : ''}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          {/* Seletor de áudio (separado da legenda) */}
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-300">
            <Languages className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
            <select
              aria-label="Selecionar idioma de áudio"
              value={selectedAudioKey}
              onChange={(e) => setSelectedAudioKey(e.target.value)}
              className="rounded-[6px] border border-white/15 bg-[#121928] px-2.5 py-1.5 text-xs text-white"
            >
              {activeSource.audioTracks.length === 0 ? (
                <option value="">Áudio original (padrão)</option>
              ) : (
                activeSource.audioTracks.map((audio, idx) => (
                  <option
                    key={`${audio.code}-${audio.isDubbed ? 'dub' : 'orig'}-${idx}`}
                    value={`${audio.code}:${audio.isDubbed ? 'dub' : 'orig'}`}
                  >
                    {audio.label} {audio.isDubbed ? '(Dublado)' : '(Original)'}
                  </option>
                ))
              )}
            </select>
          </label>

          {/* Seletor de legendas WebVTT */}
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-300">
            <Captions className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
            <select
              aria-label="Selecionar legenda"
              value={selectedSubtitleKey}
              onChange={(e) => setSelectedSubtitleKey(e.target.value)}
              className="rounded-[6px] border border-white/15 bg-[#121928] px-2.5 py-1.5 text-xs text-white"
            >
              <option value="off">Legendas: Desativadas</option>
              {activeSource.subtitleTracks.map((sub, idx) => (
                <option
                  key={`${sub.code}-${sub.format}-${idx}`}
                  value={`${sub.code}:${sub.format}`}
                >
                  Legenda: {sub.label} ({sub.format.toUpperCase()})
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/* Audio confirmation notice (PT-BR) */}
      {audioNotice ? (
        <div
          role="status"
          className="border-b border-white/10 bg-[#101726] px-4 py-1.5 text-[11px] text-slate-300 flex flex-wrap items-center justify-between gap-2"
        >
          <span>{audioNotice}</span>
          {activeAudio ? (
            <span className="font-semibold text-[var(--gold)]">
              Faixa selecionada: {activeAudio.label}
            </span>
          ) : null}
        </div>
      ) : null}

      {playerError ? (
        <div
          role="alert"
          className="bg-red-950/70 border-b border-red-500/30 px-4 py-2 text-xs text-red-200 flex items-center justify-between gap-2"
        >
          <span>{playerError}</span>
          {activeSourceIndex + 1 < sources.length ? (
            <Button
              variant="secondary"
              className="px-3 py-1.5 text-xs"
              onClick={() => {
                setPlayerError(null);
                setActiveSourceIndex((prev) => prev + 1);
              }}
            >
              Próxima fonte
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* Viewport */}
      {activeSource.format === 'IFRAME' ? (
        <div className="space-y-2 bg-black">
          <div className="aspect-video w-full">
            <iframe
              src={activeSource.url}
              title={`Player de ${title}`}
              className="h-full w-full border-0"
              allowFullScreen
              allow="autoplay; encrypted-media; picture-in-picture"
              onError={() => tryFallbackSource('Falha ao carregar embed do provedor.')}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-3 text-xs text-slate-300">
            <span>Reproduzindo via embed autorizado ({activeSource.providerName}).</span>
            <div className="flex items-center gap-2">
              <Button variant="primary" className="px-3 py-1.5 text-xs" onClick={handleMarkComplete}>
                Concluir reprodução
              </Button>
              {hasNextEpisode && onNextEpisode ? (
                <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={onNextEpisode}>
                  Próximo episódio
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      ) : (
        <div className="relative bg-black">
          <video
            ref={videoRef}
            src={activeSource.url}
            playsInline
            preload="metadata"
            crossOrigin="anonymous"
            className="aspect-video w-full bg-black"
            onLoadedMetadata={(e) => {
              const video = e.currentTarget;
              const dur = Number.isFinite(video.duration) ? video.duration : 0;
              setDuration(dur);
              if (
                !resumedOnceRef.current &&
                initialPositionSeconds > 0 &&
                (dur === 0 || initialPositionSeconds < dur - 5)
              ) {
                resumedOnceRef.current = true;
                video.currentTime = initialPositionSeconds;
                setCurrentTime(initialPositionSeconds);
              }
            }}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onTimeUpdate={(e) => {
              const video = e.currentTarget;
              const pos = video.currentTime;
              const dur = Number.isFinite(video.duration) ? video.duration : 0;
              setCurrentTime(pos);
              setDuration(dur);
              onProgress?.(pos, dur);
              if (dur > 0 && pos / dur >= 0.9) {
                handleMarkComplete();
              }
            }}
            onEnded={() => {
              setPlaying(false);
              handleMarkComplete();
            }}
            onError={() =>
              tryFallbackSource(`Não foi possível reproduzir ${activeSource.format} nesta fonte.`)
            }
          >
            {activeSource.subtitleTracks
              .filter((sub) => Boolean(sub.url))
              .map((sub, idx) => (
                <track
                  key={`${sub.code}-${idx}`}
                  kind="subtitles"
                  srcLang={sub.code}
                  label={sub.label}
                  src={sub.url}
                  default={isPtBr(sub.code, sub.label)}
                />
              ))}
          </video>

          {/* Responsive custom control bar */}
          <div className="space-y-2 border-t border-white/10 bg-[#0b101b]/95 px-4 py-3">
            <div className="flex items-center gap-3">
              <span className="w-12 text-right font-mono text-[11px] text-slate-300">
                {formatClock(currentTime)}
              </span>
              <input
                type="range"
                aria-label="Progresso da reprodução"
                min={0}
                max={duration > 0 ? duration : 100}
                step={1}
                value={duration > 0 ? Math.min(currentTime, duration) : 0}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  if (videoRef.current) {
                    videoRef.current.currentTime = next;
                  }
                  setCurrentTime(next);
                }}
                className="h-1.5 flex-1 cursor-pointer accent-[var(--primary)]"
              />
              <span className="w-12 font-mono text-[11px] text-slate-400">
                {formatClock(duration)}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={playing ? 'Pausar' : 'Reproduzir'}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-[7px] bg-[var(--primary)] text-[var(--primary-foreground)] hover:bg-[var(--primary-hover)]"
                >
                  {playing ? (
                    <Pause className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => seekBy(-10)}
                  aria-label="Retroceder 10 segundos"
                  className="inline-flex h-9 items-center gap-1 rounded-[7px] border border-white/15 bg-white/5 px-2.5 text-xs hover:bg-white/10"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  -10s
                </button>
                <button
                  type="button"
                  onClick={() => seekBy(10)}
                  aria-label="Avançar 10 segundos"
                  className="inline-flex h-9 items-center gap-1 rounded-[7px] border border-white/15 bg-white/5 px-2.5 text-xs hover:bg-white/10"
                >
                  +10s
                  <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={muted ? 'Ativar som' : 'Silenciar'}
                  className="ml-1 inline-flex h-9 w-9 items-center justify-center rounded-[7px] border border-white/15 bg-white/5 hover:bg-white/10"
                >
                  {muted || volume === 0 ? (
                    <VolumeX className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Volume2 className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
                <input
                  type="range"
                  aria-label="Volume"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  onChange={(e) => handleVolumeChange(Number(e.target.value))}
                  className="hidden w-20 cursor-pointer accent-[var(--gold)] sm:block"
                />
              </div>

              <div className="flex items-center gap-2">
                <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={handleMarkComplete}>
                  Concluir e registrar sessão
                </Button>
                {hasNextEpisode && onNextEpisode ? (
                  <Button variant="primary" className="px-3 py-1.5 text-xs" onClick={onNextEpisode}>
                    Próximo episódio
                  </Button>
                ) : null}
                <button
                  type="button"
                  onClick={() => void toggleFullscreen()}
                  aria-label={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-[7px] border border-white/15 bg-white/5 hover:bg-white/10"
                >
                  {isFullscreen ? (
                    <Minimize className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Maximize className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
