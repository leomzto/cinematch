'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Pause, Play, Volume2, VolumeX, X } from 'lucide-react';

interface TVTrailerModalProps {
  videoKey: string;
  fallbackKeys?: string[];
  title: string;
  language?: string | null;
  returnFocusEl?: HTMLElement | null;
  onPlay?: () => void;
  onClose: () => void;
}

export function TVTrailerModal({
  videoKey,
  fallbackKeys = [],
  title,
  language,
  returnFocusEl,
  onPlay,
  onClose,
}: TVTrailerModalProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const controlsBarRef = useRef<HTMLDivElement | null>(null);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [trailerIdx, setTrailerIdx] = useState(0);

  const allKeys = Array.from(new Set([videoKey, ...fallbackKeys].filter(Boolean)));
  const activeKey = allKeys[trailerIdx % Math.max(1, allKeys.length)] ?? videoKey;
  const isPackagedOrigin =
    process.env.NEXT_PUBLIC_TV_PACKAGED === '1' ||
    (typeof window !== 'undefined' &&
      (!window.location.origin.startsWith('http') || window.location.hostname === 'localhost'));
  const trailerBase = isPackagedOrigin ? 'https://cinematch-azure.vercel.app' : '';
  const trailerOrigin =
    trailerBase || (typeof window !== 'undefined' ? window.location.origin : 'https://cinematch-azure.vercel.app');
  // Wrapper hospedado (HTML ES5 + YT.Player) com fallback entre chaves: funciona em Web, Android TV, Tizen e webOS.
  const embedSrc = `${trailerBase}/tv/trailer?v=${encodeURIComponent(activeKey)}&keys=${encodeURIComponent(
    allKeys.join(','),
  )}&title=${encodeURIComponent(title)}`;

  const postYtCommand = useCallback((func: string) => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    try {
      win.postMessage(JSON.stringify({ event: 'command', func, args: [] }), trailerOrigin);
    } catch {
      // ignore
    }
  }, [trailerOrigin]);

  const handleClose = useCallback(() => {
    onClose();
    if (returnFocusEl && document.body.contains(returnFocusEl)) {
      setTimeout(() => returnFocusEl.focus(), 30);
    }
  }, [onClose, returnFocusEl]);

  useEffect(() => {
    setPaused(false);
    setMuted(false);
  }, [activeKey]);

  useEffect(() => {
    const firstBtn = controlsBarRef.current?.querySelector<HTMLButtonElement>('button');
    firstBtn?.focus();
  }, []);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (typeof e.data !== 'string') return;
      const origin = e.origin || '';
      const allowedOrigin =
        origin === window.location.origin ||
        origin === 'https://cinematch-azure.vercel.app' ||
        origin === 'https://localhost' ||
        origin === 'http://localhost' ||
        origin === 'capacitor://localhost' ||
        origin === 'null';
      if (!allowedOrigin) return;
      if (iframeRef.current?.contentWindow && e.source !== iframeRef.current.contentWindow) return;
      try {
        const parsed = JSON.parse(e.data) as { event?: string };
        if (parsed?.event === 'claquet_trailer_back') {
          handleClose();
        }
      } catch {
        // ignore non-JSON messages
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [handleClose]);

  const togglePlay = useCallback(() => {
    setPaused((prev) => {
      if (prev) {
        postYtCommand('playVideo');
        return false;
      }
      postYtCommand('pauseVideo');
      return true;
    });
  }, [postYtCommand]);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      if (prev) {
        postYtCommand('unMute');
        return false;
      }
      postYtCommand('mute');
      return true;
    });
  }, [postYtCommand]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const k = e.key;
      const kc = e.keyCode;
      if (k === 'Escape' || k === 'Backspace' || kc === 10009 || kc === 461 || k === 'MediaStop' || kc === 413) {
        e.preventDefault();
        e.stopPropagation();
        handleClose();
        return;
      }
      if (k === 'MediaPlayPause' || kc === 10252 || k === ' ') {
        e.preventDefault();
        e.stopPropagation();
        togglePlay();
        return;
      }
      if (k === 'MediaPlay' || kc === 415) {
        e.preventDefault();
        e.stopPropagation();
        postYtCommand('playVideo');
        setPaused(false);
        return;
      }
      if (k === 'MediaPause' || kc === 19) {
        e.preventDefault();
        e.stopPropagation();
        postYtCommand('pauseVideo');
        setPaused(true);
        return;
      }
      if (k === 'm' || k === 'M') {
        e.preventDefault();
        e.stopPropagation();
        toggleMute();
        return;
      }
      if ((k === 'MediaTrackNext' || kc === 417 || kc === 176 || kc === 10233) && allKeys.length > 1) {
        e.preventDefault();
        e.stopPropagation();
        setTrailerIdx((prev) => (prev + 1) % allKeys.length);
        return;
      }
      if (kc === 23) {
        const activeBtn =
          document.activeElement instanceof HTMLButtonElement &&
          controlsBarRef.current?.contains(document.activeElement)
            ? document.activeElement
            : controlsBarRef.current?.querySelector<HTMLButtonElement>('button');
        if (activeBtn) {
          e.preventDefault();
          e.stopPropagation();
          activeBtn.click();
        }
        return;
      }
      const isLeft = k === 'ArrowLeft' || k === 'Left' || kc === 37;
      const isUp = k === 'ArrowUp' || k === 'Up' || kc === 38;
      const isRight = k === 'ArrowRight' || k === 'Right' || kc === 39;
      const isDown = k === 'ArrowDown' || k === 'Down' || kc === 40;
      if (isLeft || isUp || isRight || isDown) {
        const buttons = Array.from(
          controlsBarRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? [],
        );
        if (buttons.length === 0) return;
        e.preventDefault();
        e.stopPropagation();
        const curIdx = buttons.findIndex((b) => b === document.activeElement);
        const baseIdx = curIdx >= 0 ? curIdx : 0;
        const delta = isLeft || isUp ? -1 : 1;
        const nextIdx = (baseIdx + delta + buttons.length) % buttons.length;
        buttons[nextIdx]?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [allKeys.length, handleClose, postYtCommand, toggleMute, togglePlay]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Trailer de ${title}`}
      className="fixed inset-0 z-[70] flex flex-col bg-black text-white select-none"
    >
      {/* Top Bar */}
      <div className="relative z-10 flex items-center justify-between bg-gradient-to-b from-black/90 to-transparent px-6 py-5">
        <div className="flex items-center">
          <button
            type="button"
            tabIndex={-1}
            onClick={handleClose}
            className="mr-3 flex h-10 w-10 touch-manipulation items-center justify-center rounded-full border border-white/25 bg-white/10 hover:bg-white/20 focus:outline-none focus:ring-2 focus:ring-white"
            aria-label="Voltar"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#3b82f6]">
              Trailer Oficial {language ? `• ${language.toUpperCase()}` : ''}
            </p>
            <h2 className="text-lg sm:text-xl font-extrabold">{title}</h2>
          </div>
        </div>

        <button
          type="button"
          tabIndex={-1}
          onClick={handleClose}
          className="touch-manipulation rounded-full bg-white/10 p-2 hover:bg-white/20"
          aria-label="Fechar trailer"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Video Iframe */}
      <div className="relative flex-1 bg-black">
        {!videoKey ? (
          <div className="flex h-full w-full flex-col items-center justify-center p-8 text-center">
            <p className="text-lg font-extrabold">{title}</p>
            <p className="mt-2 max-w-md text-sm text-slate-300">
              Este trailer possui restrição de reprodução em TVs pelo estúdio.
            </p>
          </div>
        ) : (
          <iframe
            ref={iframeRef}
            key={embedSrc}
            src={embedSrc}
            tabIndex={-1}
            title={`Trailer de ${title}`}
            referrerPolicy="strict-origin-when-cross-origin"
            allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
            allowFullScreen
            className="h-full w-full border-0"
          />
        )}
      </div>

      {/* Bottom 10-Foot Controls */}
      <div
        ref={controlsBarRef}
        className="relative z-10 flex flex-wrap items-center justify-center bg-gradient-to-t from-black/95 to-transparent px-6 py-5"
      >
        <button
          type="button"
          aria-pressed={!paused}
          onClick={togglePlay}
          className="mr-3 mb-2 inline-flex touch-manipulation items-center rounded-xl border-2 border-white bg-[#0064FF] px-5 py-2.5 text-sm font-bold text-white shadow-[0_0_20px_rgba(0,100,255,0.6)] focus:outline-none focus:ring-2 focus:ring-white"
        >
          {paused ? <Play className="mr-2 h-4 w-4 fill-white" /> : <Pause className="mr-2 h-4 w-4" />}
          {paused ? 'Reproduzir' : 'Pausar'}
        </button>

        <button
          type="button"
          aria-pressed={muted}
          onClick={toggleMute}
          className="mr-3 mb-2 inline-flex touch-manipulation items-center rounded-xl border border-white/25 bg-white/10 px-5 py-2.5 text-sm font-bold text-white last:mr-0 focus:outline-none focus:ring-2 focus:ring-white"
        >
          {muted ? <VolumeX className="mr-2 h-4 w-4" /> : <Volume2 className="mr-2 h-4 w-4" />}
          {muted ? 'Ativar Som' : 'Silenciar'}
        </button>

        {onPlay && (
          <button
            type="button"
            onClick={() => {
              onClose();
              onPlay();
            }}
            className="mr-3 mb-2 inline-flex touch-manipulation items-center rounded-xl border border-emerald-400/50 bg-emerald-500/20 px-5 py-2.5 text-sm font-bold text-emerald-200 focus:outline-none focus:ring-2 focus:ring-white"
          >
            <Play className="mr-2 h-4 w-4 fill-current" />
            Assistir Agora
          </button>
        )}

        {allKeys.length > 1 && (
          <button
            type="button"
            onClick={() => setTrailerIdx((prev) => (prev + 1) % allKeys.length)}
            className="mr-3 mb-2 inline-flex touch-manipulation items-center rounded-xl border border-white/25 bg-white/10 px-5 py-2.5 text-sm font-bold text-white focus:outline-none focus:ring-2 focus:ring-white"
          >
            Trocar Trailer ({(trailerIdx % allKeys.length) + 1}/{allKeys.length})
          </button>
        )}

        <button
          type="button"
          onClick={handleClose}
          className="mr-3 mb-2 inline-flex touch-manipulation items-center rounded-xl border border-white/25 bg-white/10 px-5 py-2.5 text-sm font-bold text-white last:mr-0 focus:outline-none focus:ring-2 focus:ring-white"
        >
          <X className="mr-2 h-4 w-4" />
          Fechar / Voltar
        </button>
      </div>
    </div>
  );
}
