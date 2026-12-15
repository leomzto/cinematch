'use client';

import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';

function TVTrailerWrapperInner() {
  const searchParams = useSearchParams();
  const primaryKey = searchParams.get('v') ?? '';
  const keysCsv = searchParams.get('keys') ?? '';
  const title = searchParams.get('title') ?? 'Trailer Oficial';

  const allKeys = useMemo(() => {
    const raw = [primaryKey, ...keysCsv.split(',')]
      .map((k) => k.trim())
      .filter((k) => /^[a-zA-Z0-9_-]{6,32}$/.test(k));
    return Array.from(new Set(raw));
  }, [primaryKey, keysCsv]);

  const [keyIdx, setKeyIdx] = useState(0);
  const [unavailable, setUnavailable] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const currentKey = allKeys[keyIdx] ?? '';

  useEffect(() => {
    setKeyIdx(0);
    setUnavailable(allKeys.length === 0);
  }, [allKeys]);

  // Repassa comandos playVideo/pauseVideo/mute/unMute do app pai (Tizen/webOS) e trata erros YouTube
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (typeof e.data !== 'string') return;
      try {
        const payload = JSON.parse(e.data) as {
          event?: string;
          info?: number;
          func?: string;
        };
        if (payload.event === 'command' && payload.func) {
          iframeRef.current?.contentWindow?.postMessage(
            JSON.stringify({ event: 'command', func: payload.func, args: [] }),
            '*',
          );
          return;
        }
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
        // ignore non-JSON postMessage
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [keyIdx, allKeys.length]);

  if (unavailable || !currentKey) {
    return (
      <div className="fixed inset-0 flex flex-col items-center justify-center bg-black p-8 text-center text-white">
        <p className="text-lg font-extrabold">{title}</p>
        <p className="mt-2 max-w-md text-sm text-slate-300">
          Este trailer possui restrição de reprodução em TVs pelo estúdio.
        </p>
      </div>
    );
  }

  const embedUrl = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(
    currentKey,
  )}?autoplay=1&rel=0&modestbranding=1&playsinline=1&enablejsapi=1&origin=https://cinematch-azure.vercel.app`;

  return (
    <div className="fixed inset-0 bg-black">
      <iframe
        ref={iframeRef}
        key={currentKey}
        src={embedUrl}
        title={title}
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
    </div>
  );
}

export default function TVTrailerPage() {
  return (
    <Suspense fallback={<div className="fixed inset-0 bg-black" />}>
      <TVTrailerWrapperInner />
    </Suspense>
  );
}
