'use client';

import { Cast, Loader2, Pause, Play, RotateCcw, RotateCw, Square, Unplug } from 'lucide-react';
import { useClaquetCast } from '@/context/ClaquetCastContext';

function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function ClaquetCastMiniController() {
  const { session, play, pause, seek, disconnect } = useClaquetCast();

  if (session.status === 'idle' || !session.device) {
    return null;
  }

  const isPlaying = session.playbackState === 'PLAYING';
  const isBusy = session.status === 'connecting' || session.status === 'reconnecting';
  const protocolLabel = session.protocol === 'google_cast' ? 'Google Cast' : 'DLNA';
  const statusLabel =
    session.status === 'connecting'
      ? 'Conectando...'
      : session.status === 'reconnecting'
        ? 'Reconectando...'
        : 'Conectado';

  return (
    <aside
      aria-label="Controlador de transmissão Claquet Cast"
      className="fixed right-3 bottom-20 left-3 z-40 mx-auto max-w-2xl rounded-[12px] border border-[var(--primary)]/40 bg-[#070d1c]/95 p-3 text-white shadow-[0_18px_48px_-12px_rgba(0,0,0,0.9)] backdrop-blur-md md:bottom-4 md:left-[252px]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-[var(--primary)]/20 text-[var(--primary)]">
            {isBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Cast className="h-4 w-4" aria-hidden="true" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="truncate text-xs font-bold text-white">
                {session.media?.title || 'Reprodução na TV'}
              </p>
              <span className="rounded bg-[var(--primary)]/25 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-[#b7c2ff]">
                {protocolLabel}
              </span>
              <span
                className={`rounded px-1.5 py-0.5 text-[9px] font-semibold ${
                  session.status === 'reconnecting'
                    ? 'bg-amber-500/20 text-amber-200'
                    : 'bg-emerald-500/20 text-emerald-300'
                }`}
              >
                {statusLabel}
              </span>
            </div>
            <p className="truncate text-[11px] text-slate-300">
              TV: {session.device.friendlyName}
              {session.media?.subtitle ? ` · ${session.media.subtitle}` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void seek(Math.max(0, session.positionSeconds - 10))}
            aria-label="Retroceder 10 segundos na TV"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-white/5 text-slate-100 hover:bg-white/15"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => void (isPlaying ? pause() : play())}
            aria-label={isPlaying ? 'Pausar na TV' : 'Reproduzir na TV'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[var(--primary)] text-white shadow-md hover:bg-[var(--primary-hover)]"
          >
            {isPlaying ? (
              <Pause className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() => void seek(session.positionSeconds + 10)}
            aria-label="Avançar 10 segundos na TV"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-white/5 text-slate-100 hover:bg-white/15"
          >
            <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => void disconnect(true)}
            aria-label="Parar reprodução na TV"
            title="Parar reprodução na TV"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-white/5 text-slate-200 hover:bg-white/15"
          >
            <Square className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => void disconnect(false)}
            aria-label="Desconectar controle da TV"
            title="Desconectar controle (mantém a TV reproduzindo)"
            className="inline-flex h-8 items-center gap-1 rounded-[7px] border border-red-500/35 bg-red-500/10 px-2.5 text-[11px] font-semibold text-red-200 hover:bg-red-500/20"
          >
            <Unplug className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Desconectar</span>
          </button>
        </div>
      </div>

      {session.durationSeconds > 0 ? (
        <div className="mt-2 flex items-center gap-2">
          <span className="w-10 text-right font-mono text-[10px] text-slate-300">
            {formatClock(session.positionSeconds)}
          </span>
          <input
            type="range"
            aria-label="Progresso na TV"
            min={0}
            max={session.durationSeconds}
            value={Math.min(session.positionSeconds, session.durationSeconds)}
            onChange={(e) => void seek(Number(e.target.value))}
            className="h-1 flex-1 cursor-pointer rounded-full accent-[var(--primary)]"
          />
          <span className="w-10 font-mono text-[10px] text-slate-400">
            {formatClock(session.durationSeconds)}
          </span>
        </div>
      ) : null}
    </aside>
  );
}
