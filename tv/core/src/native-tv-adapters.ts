interface TizenGlobal {
  tvinputdevice?: {
    registerKey?: (keyName: string) => void;
  };
  application?: {
    getCurrentApplication?: () => { exit?: () => void };
  };
}

interface WebOSGlobal {
  platformBack?: () => void;
}

let tvListenersBound = false;

export function initNativeTvAdapters(): void {
  if (typeof window === 'undefined') return;
  const w = window as Window & {
    tizen?: TizenGlobal;
    webOS?: WebOSGlobal;
    webOSSystem?: WebOSGlobal;
    ClaquetNativeApp?: {
      exitApp?: () => void;
      hideSplash?: () => void;
      getFlavor?: () => string;
    };
  };

  const isWebOsEnv = Boolean(w.webOS || w.webOSSystem);

  try {
    document.documentElement.dataset.tvPlatform = w.tizen ? 'tizen' : isWebOsEnv ? 'webos' : 'web';
    const nav = navigator as Navigator & { deviceMemory?: number };
    const lowCores = typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency <= 2;
    const lowMem = typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 2;
    if ((w.tizen || isWebOsEnv) && (lowCores || lowMem)) {
      document.documentElement.dataset.tvLowSpec = 'true';
    }
  } catch {
    // ignore
  }

  // Samsung Tizen: registra teclas de mídia do controle remoto
  try {
    if (w.tizen?.tvinputdevice?.registerKey) {
      const mediaKeys = Array.from(
        new Set([
          'MediaPlay',
          'MediaPause',
          'Play',
          'Pause',
          'MediaPlayPause',
          'PlayPause',
          'MediaFastForward',
          'MediaRewind',
          'FastForward',
          'Rewind',
          'MediaStop',
          'Stop',
          'MediaTrackNext',
          'MediaTrackPrevious',
          'MediaNext',
          'MediaPrevious',
          'MediaSkipForward',
          'MediaSkipBackward',
          'Search',
          'Info',
          'Caption',
          'AudioTrack',
          'Menu',
          'Exit',
          'Tools',
          'ChannelUp',
          'ChannelDown',
          'ChannelList',
          'PreviousChannel',
          'Guide',
          'Subtitle',
          'Audio',
          'ColorF0Red',
          'ColorF1Green',
          'ColorF2Yellow',
          'ColorF3Blue',
          'PageUp',
          'PageDown',
        ]),
      );
      for (const k of mediaKeys) {
        try {
          w.tizen.tvinputdevice.registerKey(k);
        } catch {
          // ignore unsupported key
        }
      }
    }
  } catch {
    // ignore non-Tizen
  }

  // Garante foco na janela e no body para recebimento de D-Pad/BACK no webOS e Tizen
  const ensureTvFocusReady = () => {
    if (document.visibilityState === 'hidden') return;
    document.documentElement.dataset.tvWindowFocused = 'true';
    try {
      window.focus();
    } catch {
      // ignore
    }
    try {
      if (document.body) {
        if (!document.body.hasAttribute('tabindex')) {
          document.body.setAttribute('tabindex', '-1');
        }
        const active = document.activeElement;
        if (!active || active === document.documentElement) {
          document.body.focus({ preventScroll: true });
        }
      }
    } catch {
      // ignore
    }
  };

  ensureTvFocusReady();

  if (!tvListenersBound) {
    tvListenersBound = true;
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', ensureTvFocusReady, { once: true });
    }

    // LG webOS: suporte nativo aos eventos webOSLaunch, webOSRelaunch e cursorStateChange (Magic Remote)
    document.addEventListener('webOSLaunch', ensureTvFocusReady);
    document.addEventListener('webOSLaunch', () => {
      requestAnimationFrame(() => ensureTvFocusReady());
    });
    document.addEventListener('webOSRelaunch', (ev: Event) => {
      ensureTvFocusReady();
      try {
        window.dispatchEvent(new CustomEvent('claquet:tv-visible'));
        window.dispatchEvent(new CustomEvent('claquet:tv-relaunch'));
        window.dispatchEvent(new CustomEvent('claquet:tv-resume-recovery'));
        const detail = (ev as CustomEvent<Record<string, unknown> | undefined>).detail;
        if (detail && Object.keys(detail).length > 0) {
          window.dispatchEvent(new CustomEvent('claquet:tv-deep-link', { detail }));
        }
      } catch {
        // ignore
      }
    });

    // Samsung Tizen: tecla dedicada Exit (10182) encerra o app nativo de forma limpa
    (w as Window & { __claquetTvAdapterReady?: boolean }).__claquetTvAdapterReady = true;
    window.addEventListener('keydown', (ev: KeyboardEvent) => {
      if (ev.keyCode === 10182 || ev.key === 'Exit') {
        ev.preventDefault();
        ev.stopPropagation();
        try {
          window.dispatchEvent(new CustomEvent('claquet:tv-flush-progress'));
        } catch {
          // ignore
        }
        w.ClaquetNativeApp?.exitApp?.();
      }
    });

    document.addEventListener('cursorStateChange', (ev: Event) => {
      const detail = (ev as CustomEvent<{ visibility?: boolean }>).detail;
      const visible = Boolean(detail?.visibility);
      document.documentElement.dataset.webosCursor = visible ? 'visible' : 'hidden';
      window.dispatchEvent(new CustomEvent('claquet:webos-cursor', { detail: { visible } }));
      if (!visible) {
        ensureTvFocusReady();
      }
    });

    // Samsung Tizen / webOS: recupera foco espacial ao retornar do Smart Hub / Launcher / Overlays
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        requestAnimationFrame(() => ensureTvFocusReady());
        window.dispatchEvent(new CustomEvent('claquet:tv-visible'));
      } else {
        document.documentElement.dataset.tvWindowFocused = 'false';
        try {
          window.dispatchEvent(new CustomEvent('claquet:tv-pause-if-playing'));
          window.dispatchEvent(new CustomEvent('claquet:tv-flush-progress'));
          if (w.tizen || isWebOsEnv) {
            document.querySelectorAll('video').forEach((v) => {
              if (!v.paused) v.pause();
            });
          }
        } catch {
          // ignore
        }
      }
    });
    document.addEventListener('webkitvisibilitychange', () => {
      if (!(document as Document & { webkitHidden?: boolean }).webkitHidden) {
        ensureTvFocusReady();
        window.dispatchEvent(new CustomEvent('claquet:tv-visible'));
      } else {
        document.documentElement.dataset.tvWindowFocused = 'false';
        try {
          window.dispatchEvent(new CustomEvent('claquet:tv-pause-if-playing'));
          window.dispatchEvent(new CustomEvent('claquet:tv-flush-progress'));
          if (w.tizen || isWebOsEnv) {
            document.querySelectorAll('video').forEach((v) => {
              if (!v.paused) v.pause();
            });
          }
        } catch {
          // ignore
        }
      }
    });
    window.addEventListener('focus', ensureTvFocusReady);
    window.addEventListener('blur', () => {
      document.documentElement.dataset.tvWindowFocused = 'false';
    });
    window.addEventListener('pagehide', () => {
      document.documentElement.dataset.tvWindowFocused = 'false';
      try {
        window.dispatchEvent(new CustomEvent('claquet:tv-pause-if-playing'));
        window.dispatchEvent(new CustomEvent('claquet:tv-flush-progress'));
      } catch {
        // ignore
      }
    });
    window.addEventListener('pageshow', (ev: PageTransitionEvent) => {
      ensureTvFocusReady();
      if (ev.persisted) {
        window.dispatchEvent(new CustomEvent('claquet:tv-visible'));
      }
    });
    document.addEventListener('webOSRelaunch', (ev: Event) => {
      ensureTvFocusReady();
      window.dispatchEvent(new CustomEvent('claquet:tv-visible'));
      const detail = (ev as CustomEvent<Record<string, unknown> | undefined>).detail;
      if (detail && (detail.contentId || detail.url || detail.target)) {
        try {
          window.dispatchEvent(new CustomEvent('claquet:tv-deep-link', { detail }));
        } catch {
          // ignore
        }
      }
    });
    // LG webOS: restaura foco espacial ao fechar teclado virtual do sistema
    document.addEventListener('keyboardStateChange', (ev: Event) => {
      const detail = (ev as CustomEvent<{ visibility?: boolean }>).detail;
      if (detail && detail.visibility === false) {
        requestAnimationFrame(() => ensureTvFocusReady());
      }
    });
    // Samsung Tizen: garante registro de teclas de mídia do controle remoto e lê app-control de deep-link
    try {
      const app = w.tizen?.application?.getCurrentApplication?.() as
        | {
            getRequestedAppControl?: () => {
              appControl?: { data?: Array<{ key?: string; value?: string[] }> };
            };
          }
        | undefined;
      const appData = app?.getRequestedAppControl?.()?.appControl?.data ?? [];
      if (appData.length > 0) {
        const mapped: Record<string, string> = {};
        for (const entry of appData) {
          if (entry?.key && Array.isArray(entry.value) && entry.value[0]) {
            mapped[entry.key] = entry.value[0];
          }
        }
        if (mapped.contentId || mapped.section || mapped.url) {
          window.dispatchEvent(new CustomEvent('claquet:tv-deep-link', { detail: mapped }));
        }
      }
    } catch {
      // ignore unsupported Tizen app-control
    }
    if (w.tizen?.tvinputdevice?.registerKey) {
      const mediaKeys = [
        'MediaPlayPause',
        'MediaPlay',
        'MediaPause',
        'MediaStop',
        'MediaRewind',
        'MediaFastForward',
        'MediaTrackNext',
        'MediaTrackPrevious',
        'Info',
        'Guide',
        'Search',
        'ChannelUp',
        'ChannelDown',
        'Exit',
        'Caption',
        'AudioTrack',
        'MediaSkipForward',
        'MediaSkipBackward',
        'ColorF0Red',
        'ColorF1Green',
        'ColorF2Yellow',
        'ColorF3Blue',
        'PageUp',
        'PageDown',
      ];
      for (const k of mediaKeys) {
        try {
          w.tizen.tvinputdevice.registerKey(k);
        } catch {
          // ignore unsupported key on older Tizen models
        }
      }
    }
    window.addEventListener('hashchange', ensureTvFocusReady);
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      window.dispatchEvent(new CustomEvent('claquet:network-lost'));
    }
    window.addEventListener('online', () => {
      ensureTvFocusReady();
      window.dispatchEvent(new CustomEvent('claquet:network-restored'));
    });
    window.addEventListener('offline', () => {
      window.dispatchEvent(new CustomEvent('claquet:network-lost'));
    });
    document.addEventListener('contextmenu', (ev: Event) => {
      if (w.tizen || isWebOsEnv) {
        ev.preventDefault();
      }
    });
    document.addEventListener('dragstart', (ev: Event) => {
      if (w.tizen || isWebOsEnv) {
        ev.preventDefault();
      }
    });
    document.addEventListener('selectstart', (ev: Event) => {
      if (w.tizen || isWebOsEnv) {
        ev.preventDefault();
      }
    });
    window.addEventListener('beforeunload', () => {
      try {
        window.dispatchEvent(new CustomEvent('claquet:tv-flush-progress'));
      } catch {
        // ignore
      }
    });
    window.addEventListener('keydown', (ev: KeyboardEvent) => {
      const kc = ev.keyCode || ev.which;
      const targetEl = ev.target as HTMLElement | null;
      const isTextInputFocused = Boolean(
        targetEl &&
          (targetEl.tagName === 'INPUT' ||
            targetEl.tagName === 'TEXTAREA' ||
            targetEl.isContentEditable),
      );
      const colorMap: Record<number, 'red' | 'green' | 'yellow' | 'blue'> = {
        403: 'red',
        183: 'red',
        404: 'green',
        184: 'green',
        405: 'yellow',
        185: 'yellow',
        406: 'blue',
        186: 'blue',
      };
      const color =
        colorMap[kc] ??
        (ev.key === 'ColorF0Red'
          ? 'red'
          : ev.key === 'ColorF1Green'
            ? 'green'
            : ev.key === 'ColorF2Yellow'
              ? 'yellow'
              : ev.key === 'ColorF3Blue'
                ? 'blue'
                : undefined);
      if (color) {
        try {
          window.dispatchEvent(new CustomEvent('claquet:tv-shortcut', { detail: { color } }));
        } catch {
          // ignore
        }
      }
      if (ev.key === 'Search' || ev.key === 'BrowserSearch' || (!isTextInputFocused && kc === 84)) {
        const bridge = w.ClaquetNativeApp as
          | (Record<string, unknown> & { startVoiceSearch?: () => void })
          | undefined;
        if (typeof bridge?.startVoiceSearch === 'function') {
          ev.preventDefault();
          bridge.startVoiceSearch();
        } else {
          try {
            window.dispatchEvent(new CustomEvent('claquet:tv-shortcut', { detail: { color: 'yellow' } }));
          } catch {
            // ignore
          }
        }
      }
      if (
        ev.key === 'Info' ||
        ev.key === 'Guide' ||
        ev.key === 'Menu' ||
        ev.key === 'ContextMenu' ||
        ev.key === 'Settings' ||
        kc === 457 ||
        kc === 10132 ||
        kc === 10133
      ) {
        try {
          window.dispatchEvent(new CustomEvent('claquet:tv-shortcut', { detail: { color: 'blue' } }));
        } catch {
          // ignore
        }
      }
      if (ev.key === 'BrowserHome' || ev.key === 'HomePage' || kc === 10071) {
        try {
          window.dispatchEvent(new CustomEvent('claquet:tv-shortcut', { detail: { color: 'red' } }));
        } catch {
          // ignore
        }
      }
      if (ev.key === 'Favorites' || ev.key === 'Bookmarks' || (!isTextInputFocused && kc === 174)) {
        try {
          window.dispatchEvent(new CustomEvent('claquet:tv-shortcut', { detail: { color: 'green' } }));
        } catch {
          // ignore
        }
      }
      if (ev.key === 'Captions' || ev.key === 'Subtitle' || kc === 10221 || kc === 460) {
        try {
          window.dispatchEvent(new CustomEvent('claquet:tv-toggle-captions'));
        } catch {
          // ignore
        }
      }
      if (ev.key === 'AudioTrack' || ev.key === 'MediaAudioTrack' || kc === 10209 || (!isTextInputFocused && kc === 222)) {
        try {
          window.dispatchEvent(new CustomEvent('claquet:tv-toggle-audio'));
        } catch {
          // ignore
        }
      }
      if (ev.key === 'MediaStop' || kc === 413) {
        try {
          if (document.querySelector('video')) {
            window.dispatchEvent(new CustomEvent('claquet:tv-back'));
          }
        } catch {
          // ignore
        }
      }
      if (ev.key === 'Exit' || kc === 10182) {
        try {
          window.dispatchEvent(new CustomEvent('claquet:tv-flush-progress'));
          const bridge = w.ClaquetNativeApp as { exitApp?: () => void } | undefined;
          bridge?.exitApp?.();
        } catch {
          // ignore
        }
      }
      if ((isWebOsEnv && kc === 461 && ev.key !== 'GoBack') || ev.key === 'XF86Back') {
        ev.preventDefault();
        try {
          window.dispatchEvent(new CustomEvent('claquet:tv-back'));
        } catch {
          // ignore
        }
      }
      if (ev.key === 'MediaTrackNext' || kc === 176 || kc === 10233) {
        try {
          window.dispatchEvent(new CustomEvent('claquet:tv-next-episode'));
        } catch {
          // ignore
        }
      }
      if (ev.key === 'MediaTrackPrevious' || kc === 177 || kc === 10232) {
        try {
          window.dispatchEvent(new CustomEvent('claquet:tv-prev-episode'));
        } catch {
          // ignore
        }
      }
    });
    const clearPausedVideoBuffers = () => {
      try {
        document.querySelectorAll('video').forEach((v) => {
          if (v.paused && v.readyState > 0 && !v.currentSrc.startsWith('blob:')) {
            v.removeAttribute('src');
            v.load();
          }
        });
      } catch {
        // ignore
      }
    };
    window.addEventListener('lowmemory', () => {
      clearPausedVideoBuffers();
      try {
        window.dispatchEvent(new CustomEvent('claquet:tv-low-memory'));
      } catch {
        // ignore
      }
    });
    window.addEventListener('claquet:tv-low-memory', clearPausedVideoBuffers);
  }

  // Polyfill unificado de saída do app para Tizen / webOS quando não houver ClaquetNativeApp (Android TV)
  if (!w.ClaquetNativeApp) {
    w.ClaquetNativeApp = {
      getFlavor: () => 'tv',
      hideSplash: () => {},
      exitApp: () => {
        try {
          window.dispatchEvent(new CustomEvent('claquet:tv-flush-progress'));
          window.dispatchEvent(new CustomEvent('claquet:tv-exit-requested'));
        } catch {
          // ignore
        }
        try {
          if (w.tizen?.application?.getCurrentApplication) {
            w.tizen.application.getCurrentApplication().exit?.();
            return;
          }
        } catch {
          // ignore
        }
        try {
          if (w.webOS?.platformBack) {
            w.webOS.platformBack();
            return;
          }
          if (w.webOSSystem?.platformBack) {
            w.webOSSystem.platformBack();
            return;
          }
          const palm = (w as Window & { PalmSystem?: { deactivate?: () => void } }).PalmSystem;
          if (palm?.deactivate) {
            palm.deactivate();
            return;
          }
        } catch {
          // ignore
        }
        try {
          window.close();
        } catch {
          // ignore
        }
      },
    };
  }
}

export function suppressNativeSoftKeyboard(suppressed: boolean): void {
  if (typeof window === 'undefined') return;
  const bridge = (
    window as unknown as {
      ClaquetNativeApp?: {
        setSoftInputSuppressed?: (s: boolean) => void;
        hideSoftKeyboard?: () => void;
      };
    }
  ).ClaquetNativeApp;
  try {
    bridge?.setSoftInputSuppressed?.(suppressed);
    if (suppressed) bridge?.hideSoftKeyboard?.();
  } catch {
    // ignore
  }
}
