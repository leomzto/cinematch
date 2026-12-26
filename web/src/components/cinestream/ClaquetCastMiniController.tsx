'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Cast,
  ChevronUp,
  ListVideo,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipForward,
  Square,
  Unplug,
  X,
} from 'lucide-react';
import { findNextCastEpisode, useClaquetCast } from '@/context/ClaquetCastContext';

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
  const {
    session,
    play,
    pause,
    seek,
    playNextEpisode,
    playEpisode,
    setAutoplayNextEpisode,
    disconnect,
  } = useClaquetCast();
  const [minimized, setMinimized] = useState(false);
  const [confirmDisconnectOpen, setConfirmDisconnectOpen] = useState(false);
  const [confirmStopArmed, setConfirmStopArmed] = useState(false);
  const confirmStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [episodesOpen, setEpisodesOpen] = useState(false);
  const [selectedSeasonNumber, setSelectedSeasonNumber] = useState<number>(1);
  const [scrubValue, setScrubValue] = useState<number | null>(null);
  const scrubTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const seasons = useMemo(() => session.media?.seasons ?? [], [session.media?.seasons]);
  const nextEpisode = useMemo(() => findNextCastEpisode(session.media), [session.media]);
  const isSeries = session.media?.mediaType === 'SERIES' && seasons.length > 0;

  // Reset local UI states when session becomes idle or changes device
  useEffect(() => {
    if (session.status === 'idle') {
      setMinimized(false);
      setConfirmDisconnectOpen(false);
      setConfirmStopArmed(false);
      setEpisodesOpen(false);
      setScrubValue(null);
    }
  }, [session.status]);

  useEffect(() => {
    if (typeof session.media?.seasonNumber === 'number') {
      setSelectedSeasonNumber(session.media.seasonNumber);
    } else if (seasons[0]) {
      setSelectedSeasonNumber(seasons[0].seasonNumber);
    }
  }, [session.media?.seasonNumber, seasons]);

  useEffect(() => {
    return () => {
      if (scrubTimerRef.current) clearTimeout(scrubTimerRef.current);
      if (confirmStopTimerRef.current) clearTimeout(confirmStopTimerRef.current);
    };
  }, []);

  if (session.status === 'idle' || !session.device) {
    return null;
  }

  const displayedPosition = scrubValue !== null ? scrubValue : session.positionSeconds;

  const handleScrubChange = (nextSeconds: number) => {
    setScrubValue(nextSeconds);
    if (scrubTimerRef.current) clearTimeout(scrubTimerRef.current);
    scrubTimerRef.current = setTimeout(() => {
      void seek(nextSeconds);
    }, 220);
  };

  const handleScrubCommit = (nextSeconds: number) => {
    if (scrubTimerRef.current) {
      clearTimeout(scrubTimerRef.current);
      scrubTimerRef.current = null;
    }
    setScrubValue(null);
    void seek(nextSeconds);
  };

  const isPlaying = session.playbackState === 'PLAYING';
  const isBusy = session.status === 'connecting' || session.status === 'reconnecting';
  const protocolLabel = session.protocol === 'google_cast' ? 'Google Cast' : 'DLNA';
  const statusLabel =
    session.status === 'connecting'
      ? 'Conectando...'
      : session.status === 'reconnecting'
        ? 'Reconectando...'
        : 'Conectado';

  if (minimized) {
    return (
      <button
        type="button"
        onClick={() => setMinimized(false)}
        aria-label="Abrir controlador de transmissão Claquet Cast"
        className="fixed right-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-40 inline-flex touch-manipulation items-center gap-2 rounded-full border border-[var(--primary)]/50 bg-[#070d1c]/95 px-3.5 py-2 text-xs font-semibold text-white shadow-[0_14px_36px_-10px_rgba(0,0,0,0.9)] backdrop-blur-md transition-transform hover:scale-105 md:bottom-4"
      >
        <Cast className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
        <span className="max-w-[160px] truncate">{session.device.friendlyName}</span>
        <ChevronUp className="h-3.5 w-3.5 text-slate-300" aria-hidden="true" />
      </button>
    );
  }

  return (
    <aside
      aria-label="Controlador de transmissão Claquet Cast"
      className="fixed right-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-3 z-40 mx-auto max-w-2xl rounded-[12px] border border-[var(--primary)]/40 bg-[#070d1c]/95 p-3 text-white shadow-[0_18px_48px_-12px_rgba(0,0,0,0.9)] backdrop-blur-md md:bottom-4 md:left-[252px]"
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
            onClick={() => void seek(Math.max(0, displayedPosition - 10))}
            aria-label="Retroceder 10 segundos na TV"
            className="inline-flex h-9 w-9 touch-manipulation items-center justify-center rounded-full border border-white/15 bg-white/5 text-slate-100 hover:bg-white/15"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => void (isPlaying ? pause() : play())}
            aria-label={isPlaying ? 'Pausar na TV' : 'Reproduzir na TV'}
            className="inline-flex h-9 w-9 touch-manipulation items-center justify-center rounded-full bg-[var(--primary)] text-white shadow-md hover:bg-[var(--primary-hover)]"
          >
            {isPlaying ? (
              <Pause className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() =>
              void seek(
                Math.min(
                  session.durationSeconds > 0 ? session.durationSeconds : Infinity,
                  displayedPosition + 10,
                ),
              )
            }
            aria-label="Avançar 10 segundos na TV"
            className="inline-flex h-9 w-9 touch-manipulation items-center justify-center rounded-full border border-white/15 bg-white/5 text-slate-100 hover:bg-white/15"
          >
            <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() =>
              void seek(
                Math.min(
                  session.durationSeconds > 0 ? session.durationSeconds : Infinity,
                  displayedPosition + 30,
                ),
              )
            }
            aria-label="Avançar 30 segundos na TV"
            title="+30s"
            className="hidden h-8 touch-manipulation items-center justify-center rounded-full border border-white/15 bg-white/5 px-2 text-[10px] font-bold text-slate-100 hover:bg-white/15 sm:inline-flex"
          >
            +30s
          </button>

          {isSeries && nextEpisode ? (
            <button
              type="button"
              onClick={() => void playNextEpisode()}
              disabled={session.loadingEpisode}
              aria-label="Próximo episódio na TV"
              title={`Próximo: T${nextEpisode.seasonNumber}E${nextEpisode.episodeNumber}`}
              className="inline-flex h-8 touch-manipulation items-center gap-1 rounded-[7px] border border-[var(--primary)]/40 bg-[var(--primary)]/15 px-2 text-[11px] font-semibold text-[#c5d0ff] hover:bg-[var(--primary)]/30 disabled:opacity-50"
            >
              {session.loadingEpisode ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">Próx. Ep</span>
            </button>
          ) : null}

          {isSeries ? (
            <button
              type="button"
              onClick={() => setEpisodesOpen((prev) => !prev)}
              aria-label="Episódios da série"
              aria-expanded={episodesOpen}
              title="Episódios"
              className={`inline-flex h-8 touch-manipulation items-center gap-1 rounded-[7px] border px-2 text-[11px] font-semibold transition-colors ${
                episodesOpen
                  ? 'border-[var(--primary)] bg-[var(--primary)] text-white'
                  : 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/15'
              }`}
            >
              <ListVideo className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden md:inline">Episódios</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => {
              if (!confirmStopArmed) {
                setConfirmStopArmed(true);
                if (confirmStopTimerRef.current) clearTimeout(confirmStopTimerRef.current);
                confirmStopTimerRef.current = setTimeout(() => setConfirmStopArmed(false), 4000);
                return;
              }
              setConfirmStopArmed(false);
              if (confirmStopTimerRef.current) {
                clearTimeout(confirmStopTimerRef.current);
                confirmStopTimerRef.current = null;
              }
              void disconnect(true);
            }}
            aria-label={confirmStopArmed ? 'Confirmar parar reprodução na TV' : 'Parar reprodução na TV'}
            title={confirmStopArmed ? 'Toque novamente para parar na TV' : 'Parar reprodução na TV'}
            className={`inline-flex h-8 touch-manipulation items-center justify-center gap-1 rounded-full border px-2 text-[11px] font-semibold transition-colors ${
              confirmStopArmed
                ? 'border-amber-400/70 bg-amber-500/25 text-amber-100 hover:bg-amber-500/35'
                : 'w-8 border-white/15 bg-white/5 text-slate-200 hover:bg-white/15'
            }`}
          >
            <Square className="h-3.5 w-3.5" aria-hidden="true" />
            {confirmStopArmed ? <span>Confirmar?</span> : null}
          </button>

          <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-white/15" />

          <button
            type="button"
            onClick={() => {
              setConfirmStopArmed(false);
              setConfirmDisconnectOpen((prev) => !prev);
            }}
            aria-label="Desconectar controle da TV"
            title="Desconectar da TV"
            className="inline-flex h-8 touch-manipulation items-center gap-1 rounded-[7px] border border-red-500/35 bg-red-500/10 px-2.5 text-[11px] font-semibold text-red-200 hover:bg-red-500/20"
          >
            <Unplug className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Desconectar</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setConfirmDisconnectOpen(false);
              setConfirmStopArmed(false);
              setMinimized(true);
            }}
            aria-label="Fechar menu de controle"
            title="Ocultar menu (mantém conectado)"
            className="inline-flex h-8 w-8 touch-manipulation items-center justify-center rounded-[7px] border border-white/10 bg-white/5 text-slate-300 hover:bg-white/15 hover:text-white"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Confirmação ao clicar em Desconectar: manter ou parar na TV */}
      {confirmDisconnectOpen ? (
        <div
          role="alertdialog"
          aria-label="Confirmar desconexão da TV"
          className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs"
        >
          <span className="text-slate-200">
            Deseja manter a mídia reproduzindo na TV ao desconectar?
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setConfirmDisconnectOpen(false);
                void disconnect(false);
              }}
              className="rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25"
            >
              Manter na TV
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmDisconnectOpen(false);
                void disconnect(true);
              }}
              className="rounded-md border border-red-500/40 bg-red-500/15 px-2.5 py-1 text-[11px] font-semibold text-red-200 hover:bg-red-500/25"
            >
              Parar na TV
            </button>
            <button
              type="button"
              onClick={() => setConfirmDisconnectOpen(false)}
              className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-slate-300 hover:bg-white/15"
            >
              Cancelar
            </button>
          </div>
        </div>
      ) : null}

      {episodesOpen && isSeries ? (
        <div
          aria-label="Selecionar episódio para transmitir na TV"
          className="mt-2.5 space-y-2 rounded-lg border border-white/15 bg-[#0b1326] p-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              {seasons.map((s) => (
                <button
                  key={s.seasonNumber}
                  type="button"
                  onClick={() => setSelectedSeasonNumber(s.seasonNumber)}
                  className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                    selectedSeasonNumber === s.seasonNumber
                      ? 'bg-[var(--primary)] text-white'
                      : 'bg-white/5 text-slate-300 hover:bg-white/15'
                  }`}
                >
                  T{s.seasonNumber}
                </button>
              ))}
            </div>
            <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300">
              <input
                type="checkbox"
                checked={session.autoplayNextEpisode}
                onChange={(e) => setAutoplayNextEpisode(e.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--primary)]"
              />
              Autoplay próximo episódio
            </label>
          </div>
          <div className="max-h-36 space-y-1 overflow-y-auto pr-1">
            {(seasons.find((s) => s.seasonNumber === selectedSeasonNumber)?.episodes ?? []).map(
              (ep) => {
                const isCurrent =
                  session.media?.seasonNumber === ep.seasonNumber &&
                  session.media?.episodeNumber === ep.episodeNumber;
                return (
                  <button
                    key={`${ep.seasonNumber}:${ep.episodeNumber}`}
                    type="button"
                    disabled={session.loadingEpisode}
                    onClick={() => {
                      setEpisodesOpen(false);
                      void playEpisode(ep.seasonNumber, ep.episodeNumber);
                    }}
                    className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                      isCurrent
                        ? 'bg-[var(--primary)]/25 font-semibold text-white'
                        : 'bg-white/[0.03] text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    <span className="truncate">
                      E{ep.episodeNumber} · {ep.name}
                    </span>
                    {isCurrent ? (
                      <span className="ml-2 shrink-0 text-[10px] text-[#9fb2ff]">Na TV</span>
                    ) : null}
                  </button>
                );
              },
            )}
          </div>
        </div>
      ) : null}

      {session.loadingEpisode ? (
        <p className="mt-2 flex items-center gap-1.5 rounded-md border border-[var(--primary)]/35 bg-[var(--primary)]/10 px-2.5 py-1 text-[11px] text-[#c5d0ff]">
          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
          Carregando próximo episódio para a TV...
        </p>
      ) : null}

      {session.error ? (
        <p className="mt-2 rounded-md border border-amber-500/30 bg-amber-950/50 px-2.5 py-1 text-[11px] text-amber-200">
          {session.error}
        </p>
      ) : null}

      {session.durationSeconds > 0 ? (
        <div className="mt-2 flex items-center gap-2">
          <span className="w-10 text-right font-mono text-[10px] text-slate-300">
            {formatClock(displayedPosition)}
          </span>
          <input
            type="range"
            aria-label="Progresso na TV"
            min={0}
            max={session.durationSeconds}
            value={Math.min(displayedPosition, session.durationSeconds)}
            onChange={(e) => handleScrubChange(Number(e.target.value))}
            onMouseUp={(e) => handleScrubCommit(Number(e.currentTarget.value))}
            onTouchEnd={(e) => handleScrubCommit(Number(e.currentTarget.value))}
            onKeyUp={(e) => handleScrubCommit(Number(e.currentTarget.value))}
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
