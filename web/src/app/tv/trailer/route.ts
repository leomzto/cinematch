import type { NextRequest } from 'next/server';

export const dynamic = 'force-dynamic';

const KEY_RE = /^[a-zA-Z0-9_-]{6,32}$/;

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const primary = sp.get('v') ?? '';
  const keysCsv = sp.get('keys') ?? '';
  const title = escapeHtml((sp.get('title') ?? 'Trailer Oficial').slice(0, 120));
  const keys = Array.from(
    new Set([primary, ...keysCsv.split(',')].map((k) => k.trim()).filter((k) => KEY_RE.test(k))),
  );

  // HTML ES5 puro: sem bundle React/Next para funcionar em Tizen/webOS antigos.
  const html = `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta name="referrer" content="strict-origin-when-cross-origin" />
<title>${title}</title>
<style>
html,body{margin:0;padding:0;width:100%;height:100%;background:#000;overflow:hidden;font-family:Arial,Helvetica,sans-serif;color:#fff}
#player,#player iframe{position:absolute;top:0;left:0;width:100%;height:100%;border:0}
#msg{position:absolute;top:0;left:0;right:0;bottom:0;display:-webkit-flex;display:flex;-webkit-align-items:center;align-items:center;-webkit-justify-content:center;justify-content:center;text-align:center;padding:32px;font-size:20px;color:#cbd5e1}
#msg.err{font-size:22px}
</style></head><body>
<div id="player"></div>
<div id="msg">Carregando trailer...</div>
<script>
(function () {
  var keys = ${JSON.stringify(keys)};
  var idx = 0, player = null, started = false, timer = null, apiReady = false;
  var msg = document.getElementById('msg');
  function fail() {
    msg.className = 'err';
    msg.style.display = 'flex';
    msg.innerHTML = 'Este trailer possui restri\\u00e7\\u00e3o de reprodu\\u00e7\\u00e3o em TVs pelo est\\u00fadio.';
  }
  function next() {
    if (timer) { clearTimeout(timer); timer = null; }
    idx++;
    if (idx >= keys.length) { fail(); return; }
    load();
  }
  function load() {
    started = false;
    msg.className = '';
    msg.style.display = 'flex';
    msg.innerHTML = 'Carregando trailer...';
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () { if (!started) next(); }, 9000);
    if (player && player.loadVideoById) { player.loadVideoById(keys[idx]); return; }
    player = new YT.Player('player', {
      videoId: keys[idx],
      host: 'https://www.youtube-nocookie.com',
      playerVars: {
        autoplay: 1,
        playsinline: 1,
        rel: 0,
        modestbranding: 1,
        controls: 1,
        origin: (window.location.origin && window.location.origin !== 'null') ? window.location.origin : 'https://cinematch-azure.vercel.app'
      },
      events: {
        onReady: function (e) {
          try { var f = player.getIframe(); f.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin'); } catch (x) {}
          try { e.target.playVideo(); } catch (x) {}
        },
        onStateChange: function (e) {
          if (e.data === 1 || e.data === 3) { started = true; msg.style.display = 'none'; }
        },
        onError: function () { next(); }
      }
    });
  }
  window.onYouTubeIframeAPIReady = function () { apiReady = true; if (keys.length) load(); else fail(); };
  window.addEventListener('message', function (e) {
    if (typeof e.data !== 'string' || !player) return;
    var origin = e.origin || '';
    var isAllowedOrigin =
      origin === window.location.origin ||
      origin === 'https://cinematch-azure.vercel.app' ||
      origin.indexOf('http://localhost') === 0 ||
      origin.indexOf('https://localhost') === 0 ||
      origin.indexOf('file://') === 0 ||
      origin === 'capacitor://localhost' ||
      origin === 'null';
    if (!isAllowedOrigin || e.source !== window.parent) return;
    var ALLOWED_FUNCS = { playVideo: 1, pauseVideo: 1, mute: 1, unMute: 1 };
    try {
      var p = JSON.parse(e.data);
      if (
        p &&
        p.event === 'command' &&
        typeof p.func === 'string' &&
        ALLOWED_FUNCS[p.func] &&
        typeof player[p.func] === 'function'
      ) {
        player[p.func]();
      }
    } catch (x) {}
  });
  window.addEventListener('keydown', function (e) {
    var kc = e.keyCode || e.which;
    var k = e.key;
    if (kc === 461 || kc === 10009 || kc === 27 || k === 'Escape' || k === 'Backspace') {
      try { e.preventDefault(); } catch (x) {}
      try {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage(
            JSON.stringify({ event: 'claquet_trailer_back', keyCode: kc, key: k || 'Escape' }),
            '*'
          );
        }
      } catch (x) {}
    }
  });
  if (!keys.length) { fail(); return; }
  var s = document.createElement('script');
  s.src = 'https://www.youtube.com/iframe_api';
  s.onerror = fail;
  document.head.appendChild(s);
  setTimeout(function () { if (!apiReady) fail(); }, 12000);
})();
</script></body></html>`;

  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy':
        "default-src 'self' https://www.youtube.com https://s.ytimg.com; script-src 'unsafe-inline' https://www.youtube.com https://s.ytimg.com; style-src 'unsafe-inline'; frame-src https://www.youtube.com https://www.youtube-nocookie.com;",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    },
  });
}
