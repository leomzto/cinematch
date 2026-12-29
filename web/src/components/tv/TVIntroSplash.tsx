'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { CLAQUET_APP_VERSION } from './tv-types';

const INTRO_SESSION_KEY = 'claquet:tv-intro-shown:v1';

interface TVIntroSplashProps {
  enabled: boolean;
  onFinish?: () => void;
  version?: string;
  variant?: 'tv' | 'mobile';
}

function playSynthesizedClaquetCue(): void {
  if (typeof window === 'undefined') return;
  try {
    const Win = window as Window & {
      webkitAudioContext?: typeof AudioContext;
    };
    const Ctx = window.AudioContext ?? Win.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;

    // 1. Estalo curto da claquete fechando (~0.38s)
    const clickTime = now + 0.36;
    const clickOsc = ctx.createOscillator();
    const clickGain = ctx.createGain();
    clickOsc.type = 'triangle';
    clickOsc.frequency.setValueAtTime(1100, clickTime);
    clickOsc.frequency.exponentialRampToValueAtTime(140, clickTime + 0.08);
    clickGain.gain.setValueAtTime(0.001, clickTime);
    clickGain.gain.linearRampToValueAtTime(0.24, clickTime + 0.008);
    clickGain.gain.exponentialRampToValueAtTime(0.0001, clickTime + 0.11);
    clickOsc.connect(clickGain);
    clickGain.connect(ctx.destination);
    clickOsc.start(clickTime);
    clickOsc.stop(clickTime + 0.12);

    // 2. Acorde cinematográfico quente (C2 + G2 + C3) sincronizado com a luz do projetor
    const chordFreqs = [65.41, 98.0, 130.81];
    for (const freq of chordFreqs) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, clickTime);
      gain.gain.setValueAtTime(0.0001, clickTime);
      gain.gain.linearRampToValueAtTime(0.085, clickTime + 0.18);
      gain.gain.exponentialRampToValueAtTime(0.0001, clickTime + 2.0);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(clickTime);
      osc.stop(clickTime + 2.05);
    }

    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 2600);
  } catch {
    // Fallback silencioso caso o navegador bloqueie Web Audio sem gesto prévio
  }
}

function hideNativeCapacitorSplash(): void {
  if (typeof window === 'undefined') return;
  try {
    const win = window as Window & {
      Capacitor?: { Plugins?: { SplashScreen?: { hide?: () => Promise<void> | void } } };
      ClaquetNativeApp?: { hideSplash?: () => void };
    };
    win.ClaquetNativeApp?.hideSplash?.();
    const result = win.Capacitor?.Plugins?.SplashScreen?.hide?.();
    if (result && typeof (result as Promise<void>).catch === 'function') {
      void (result as Promise<void>).catch(() => {});
    }
  } catch {
    // ignore
  }
}

export function TVIntroSplash({
  enabled,
  onFinish,
  version = CLAQUET_APP_VERSION,
  variant = 'tv',
}: TVIntroSplashProps) {
  const [visible, setVisible] = useState(false);
  const [skipping, setSkipping] = useState(false);
  const finishedRef = useRef(false);
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const timersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);

  const stopIntroMedia = useCallback(() => {
    for (const t of timersRef.current) {
      clearTimeout(t);
    }
    timersRef.current = [];
    if (audioElRef.current) {
      try {
        audioElRef.current.pause();
        audioElRef.current.currentTime = 0;
      } catch {
        // ignore
      }
      audioElRef.current = null;
    }
  }, []);

  const complete = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    stopIntroMedia();
    setVisible(false);
    onFinishRef.current?.();
  }, [stopIntroMedia]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      complete();
      return undefined;
    }
    let alreadyShown = false;
    try {
      alreadyShown = window.sessionStorage.getItem(INTRO_SESSION_KEY) === '1';
    } catch {
      alreadyShown = false;
    }

    if (!enabled || alreadyShown) {
      hideNativeCapacitorSplash();
      complete();
      return undefined;
    }

    try {
      window.sessionStorage.setItem(INTRO_SESSION_KEY, '1');
    } catch {
      // Ignore storage errors
    }

    setVisible(true);

    // Oculta a splash nativa do Capacitor apenas no 1o frame montado da intro + fallback 1500ms
    const rafId = window.requestAnimationFrame(() => {
      hideNativeCapacitorSplash();
    });
    const splashFallbackTimer = setTimeout(() => {
      hideNativeCapacitorSplash();
    }, 1500);

    // Tenta tocar /sounds/claquet-intro.mp3 com fallback para Web Audio API
    try {
      const audioEl = new Audio(
        typeof window !== 'undefined' && window.location.protocol === 'file:'
          ? './sounds/claquet-intro.mp3'
          : '/sounds/claquet-intro.mp3',
      );
      audioEl.volume = 0.75;
      audioElRef.current = audioEl;
      const playPromise = audioEl.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          const cueTimer = setTimeout(() => playSynthesizedClaquetCue(), 40);
          timersRef.current.push(cueTimer);
        });
      }
    } catch {
      const cueTimer = setTimeout(() => playSynthesizedClaquetCue(), 40);
      timersRef.current.push(cueTimer);
    }

    const doneTimer = setTimeout(() => {
      complete();
    }, 2850);
    timersRef.current.push(doneTimer);

    return () => {
      window.cancelAnimationFrame(rafId);
      clearTimeout(splashFallbackTimer);
      stopIntroMedia();
    };
  }, [enabled, complete, stopIntroMedia]);

  useEffect(() => {
    if (!visible) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      const code = e.keyCode || e.which;
      if (
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowDown' ||
        code === 37 ||
        code === 38 ||
        code === 39 ||
        code === 40
      ) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (
        e.key === 'Enter' ||
        e.key === 'DPadCenter' ||
        e.key === 'Escape' ||
        e.key === 'Backspace' ||
        code === 13 ||
        code === 23 ||
        code === 27 ||
        code === 4 ||
        code === 10009 ||
        code === 461
      ) {
        e.preventDefault();
        e.stopPropagation();
        setSkipping(true);
        const skipTimer = setTimeout(() => complete(), 200);
        timersRef.current.push(skipTimer);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [visible, complete]);

  if (!visible) return null;

  return (
    <div
      role="presentation"
      onClick={() => {
        setSkipping(true);
        setTimeout(() => complete(), 200);
      }}
      className={`fixed inset-0 z-[100] flex items-center justify-center overflow-hidden bg-[#09090B] transition-opacity duration-200 ${
        skipping ? 'opacity-0' : 'opacity-100'
      }`}
    >
      <style>{`
        @keyframes claquetIntroLogo {
          0% { opacity: 0; transform: scale(0.92); }
          28% { opacity: 1; transform: scale(1); }
          75% { opacity: 1; transform: scale(1); }
          100% { opacity: 0; transform: scale(1.06); }
        }
        @keyframes claquetIntroArm {
          0% { transform: rotate(-28deg); }
          15% { transform: rotate(0deg); }
          22% { transform: rotate(-11deg); }
          100% { transform: rotate(-11deg); }
        }
        @keyframes claquetIntroBeam {
          0% { opacity: 0; transform: scale(0.8); }
          30% { opacity: 0.72; transform: scale(1.02); }
          55% { opacity: 0.9; transform: scale(1.06); }
          78% { opacity: 0.68; transform: scale(1); }
          100% { opacity: 0; transform: scale(1.15); }
        }
        .claquet-intro-stage {
          animation: claquetIntroLogo 2.8s cubic-bezier(0.22, 1, 0.36, 1) forwards;
          will-change: transform, opacity;
        }
        .claquet-intro-arm {
          transform-origin: 14px 19px;
          animation: claquetIntroArm 2.8s cubic-bezier(0.22, 1, 0.36, 1) forwards;
          will-change: transform;
        }
        .claquet-intro-beam {
          animation: claquetIntroBeam 2.8s ease-out forwards;
          will-change: transform, opacity;
        }
      `}</style>

      <div className="pointer-events-none absolute inset-x-0 bottom-7 flex justify-center">
        <span className="text-xs font-semibold tracking-[0.18em] text-white/45">{version}</span>
      </div>

      {/* Luz sutil de projetor de cinema */}
      <div
        aria-hidden="true"
        className="claquet-intro-beam pointer-events-none absolute h-[420px] w-[420px] rounded-full bg-[radial-gradient(circle,rgba(0,100,255,0.34)_0%,rgba(104,123,255,0.14)_38%,rgba(9,9,11,0)_72%)]"
      />

      <div className="claquet-intro-stage relative flex flex-col items-center space-y-5 px-6 text-center">
        <svg
          width="112"
          height="112"
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
          className="drop-shadow-[0_18px_42px_rgba(0,100,255,0.45)]"
        >
          <defs>
            <linearGradient id="clqIntroMain" x1="8" y1="52" x2="58" y2="14" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#9BA8FF" />
              <stop offset="52%" stopColor="#687BFF" />
              <stop offset="100%" stopColor="#4A5BE3" />
            </linearGradient>
            <linearGradient id="clqIntroTop" x1="10" y1="20" x2="54" y2="8" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#9BA8FF" />
              <stop offset="100%" stopColor="#5B6EFF" />
            </linearGradient>
          </defs>
          <g transform="translate(2 6) scale(0.94)">
            <g className="claquet-intro-arm">
              <rect x="10" y="9" width="44" height="9" rx="3" fill="url(#clqIntroTop)" />
              <path d="M18 9L14 18H20L24 9H18Z" fill="#0B101B" fillOpacity="0.72" />
              <path d="M30 9L26 18H32L36 9H30Z" fill="#0B101B" fillOpacity="0.72" />
              <path d="M42 9L38 18H44L48 9H42Z" fill="#0B101B" fillOpacity="0.72" />
            </g>
            <rect x="10" y="20" width="44" height="25" rx="6" fill="url(#clqIntroMain)" />
            <circle cx="15" cy="18.5" r="2.2" fill="#E6EAFF" />
            <path
              d="M28 26.5L39 32.5L28 38.5V26.5Z"
              fill="#0B101B"
              fillOpacity="0.88"
              stroke="#0B101B"
              strokeOpacity="0.88"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
          </g>
        </svg>

        <div className="flex items-center">
          <span className="mr-2.5 last:mr-0 text-3xl sm:text-4xl font-black tracking-tight text-white">
            Claquet
          </span>
          {variant === 'tv' && (
            <span className="rounded-none bg-[#0064FF] px-2.5 py-0.5 text-lg sm:text-xl font-black tracking-wider text-white shadow-lg shadow-[#0064FF]/40">
              TV+
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
