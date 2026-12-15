'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Pause, Play, Volume2, VolumeX, X } from 'lucide-react';

interface TVTrailerModalProps {
  videoKey: string;
  fallbackKeys?: string[];
  title: string;
  language?: string | null;
  returnFocusEl?: HTMLElement | null;
  onClose: () => void;
}

export function TVTrailerModal({
  videoKey,
  fallbackKeys = [],
  title,
  language,
  returnFocusEl,
  onClose,
}: TVTrailerModalProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [focusedIdx, setFocusedIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);

  const allKeys = Array.from(new Set([videoKey, ...fallbackKeys].filter(Boolean)));
  const [keyIdx, setKeyIdx] = useState(0);
  const [unavailable, setUnavailable] = useState(false);
  const activeKey = allKeys[keyIdx] ?? videoKey;
  const embedOrigin =
    typeof window !== 'undefined' && window.location.origin.startsWith('http')
      ? window.location.origin
      : 'https://cinematch-azure.vercel.app';

  useEffect(() => {
    setKeyIdx(0);
    setUnavailable(false);
  }, [videoKey]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (typeof e.data !== 'string') return;
      try {
        const payload = JSON.parse(e.data) as { event?: string; info?: number };
        if (
          payload.event === 'onError' ||
          (typeof payload.info === 'number' && [2, 5, 100, 101, 150, 153].includes(payload.info))
        ) {
          if (keyIdx + 1 < allKeys.length) {
            setKeyIdx((i) => i + 1);
          } else {
            setUnavailable(true);
          }
        }
      } catch {
        // ignore
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [keyIdx, allKeys.length]);

  const postYtCommand = useCallback((func: string) => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    try {
      win.postMessage(JSON.stringify({ event: 'command', func, args: [] }), '*');
    } catch {
      // ignore
    }
  }, []);

  const handleClose = useCallback(() => {
    onClose();
    if (returnFocusEl && document.body.contains(returnFocusEl)) {
      setTimeout(() => returnFocusEl.focus(), 30);
    }
  }, [onClose, returnFocusEl]);

  useEffect(() => {
    btnRefs.current[0]?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const k = e.key;
      const kc = e.keyCode;
      if (k === 'Escape' || k === 'Backspace' || kc === 10009 || kc === 461) {
        e.preventDefault();
        e.stopPropagation();
        handleClose();
        return;
      }
      if (k === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        const next = (focusedIdx - 1 + 3) % 3;
        setFocusedIdx(next);
        btnRefs.current[next]?.focus();
      } else if (k === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        const next = (focusedIdx + 1) % 3;
        setFocusedIdx(next);
        btnRefs.current[next]?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [focusedIdx, handleClose]);

  const togglePlay = () => {
    if (paused) {
      postYtCommand('playVideo');
      setPaused(false);
    } else {
      postYtCommand('pauseVideo');
      setPaused(true);
    }
  };

  const toggleMute = () => {
    if (muted) {
      postYtCommand('unMute');
      setMuted(false);
    } else {
      postYtCommand('mute');
      setMuted(true);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Trailer de ${title}`}
      className="fixed inset-0 z-[70] flex flex-col bg-black text-white select-none"
    >
      {/* Top Bar */}
      <div className="relative z-10 flex items-center justify-between gap-4 bg-gradient-to-b from-black/90 to-transparent px-6 py-5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleClose}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-white/25 bg-white/10 hover:bg-white/20 focus:outline-none focus:ring-2 focus:ring-white"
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
          onClick={handleClose}
          className="rounded-full bg-white/10 p-2 hover:bg-white/20"
          aria-label="Fechar trailer"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Video Iframe */}
      <div className="relative flex-1 bg-black">
        {unavailable ? (
          <div className="flex h-full w-full flex-col items-center justify-center p-8 text-center">
            <p className="text-lg font-extrabold">{title}</p>
            <p className="mt-2 max-w-md text-sm text-slate-300">
              Este trailer possui restrição de reprodução em TVs pelo estúdio.
            </p>
          </div>
        ) : (
          <iframe
            ref={iframeRef}
            key={activeKey}
            src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(
              activeKey,
            )}?autoplay=1&enablejsapi=1&rel=0&modestbranding=1&controls=1&playsinline=1&origin=${encodeURIComponent(
              embedOrigin,
            )}`}
            title={`Trailer de ${title}`}
            allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
            allowFullScreen
            onError={() => {
              if (keyIdx + 1 < allKeys.length) {
                setKeyIdx((i) => i + 1);
              } else {
                setUnavailable(true);
              }
            }}
            className="h-full w-full border-0"
          />
        )}
      </div>

      {/* Bottom 10-Foot Controls */}
      <div className="relative z-10 flex flex-wrap items-center justify-center gap-3 bg-gradient-to-t from-black/95 to-transparent px-6 py-5">
        <button
          ref={(el) => {
            btnRefs.current[0] = el;
          }}
          type="button"
          onFocus={() => setFocusedIdx(0)}
          onClick={togglePlay}
          className="inline-flex items-center gap-2 rounded-xl border-2 border-white bg-[#0064FF] px-5 py-2.5 text-sm font-bold text-white shadow-[0_0_20px_rgba(0,100,255,0.6)] focus:outline-none focus:ring-2 focus:ring-white"
        >
          {paused ? <Play className="h-4 w-4 fill-white" /> : <Pause className="h-4 w-4" />}
          {paused ? 'Reproduzir' : 'Pausar'}
        </button>

        <button
          ref={(el) => {
            btnRefs.current[1] = el;
          }}
          type="button"
          onFocus={() => setFocusedIdx(1)}
          onClick={toggleMute}
          className="inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-5 py-2.5 text-sm font-bold text-white focus:outline-none focus:ring-2 focus:ring-white"
        >
          {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          {muted ? 'Ativar Som' : 'Silenciar'}
        </button>

        <button
          ref={(el) => {
            btnRefs.current[2] = el;
          }}
          type="button"
          onFocus={() => setFocusedIdx(2)}
          onClick={handleClose}
          className="inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-5 py-2.5 text-sm font-bold text-white focus:outline-none focus:ring-2 focus:ring-white"
        >
          <X className="h-4 w-4" />
          Fechar / Voltar
        </button>
      </div>
    </div>
  );
}
