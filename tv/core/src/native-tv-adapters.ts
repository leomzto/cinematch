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
      isTv?: () => boolean;
    };
  };

  const isWebOsEnv = Boolean(w.webOS || w.webOSSystem);

  try {
    const nativeFlavor = w.ClaquetNativeApp?.getFlavor?.();
    document.documentElement.dataset.tvPlatform = w.tizen
      ? 'tizen'
      : isWebOsEnv
        ? 'webos'
        : nativeFlavor === 'tv'
          ? 'androidtv'
          : 'web';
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

    (w as Window & { __claquetTvAdapterReady?: boolean }).__claquetTvAdapterReady = true;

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
    let lastHidden: boolean | null = null;
    const handleVisibilityChange = () => {
      const isHidden =
        document.visibilityState === 'hidden' ||
        Boolean((document as Document & { webkitHidden?: boolean }).webkitHidden);
      if (isHidden === lastHidden) return;
      lastHidden = isHidden;

      if (!isHidden) {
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
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    document.addEventListener('webkitvisibilitychange', handleVisibilityChange);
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
    // LG webOS: restaura foco espacial ao fechar teclado virtual do sistema
    document.addEventListener('keyboardStateChange', (ev: Event) => {
      const detail = (ev as CustomEvent<{ visibility?: boolean }>).detail;
      if (detail && detail.visibility === false) {
        requestAnimationFrame(() => ensureTvFocusReady());
      }
    });
    // Samsung Tizen: garante registro de teclas de mídia do controle remoto e lê app-control de deep-link
    const readTizenAppControl = () => {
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
            (w as Window & { __claquetPendingDeepLink?: Record<string, string> }).__claquetPendingDeepLink =
              mapped;
            window.dispatchEvent(new CustomEvent('claquet:tv-deep-link', { detail: mapped }));
          }
        }
      } catch {
        // ignore unsupported Tizen app-control
      }
    };
    readTizenAppControl();
    window.addEventListener('appcontrol', readTizenAppControl);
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
      const targetEl = ev.target as HTMLElement | null;
      const isInput = Boolean(
        targetEl &&
          (targetEl.tagName === 'INPUT' ||
            targetEl.tagName === 'TEXTAREA' ||
            targetEl.isContentEditable),
      );
      if ((w.tizen || isWebOsEnv) && !isInput) {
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
      if (ev.defaultPrevented) return;
      const kc = ev.keyCode || ev.which;
      // Samsung Tizen: tecla dedicada Exit (10182) encerra o app nativo de forma limpa
      if (kc === 10182 || ev.key === 'Exit') {
        ev.preventDefault();
        ev.stopPropagation();
        w.ClaquetNativeApp?.exitApp?.();
        return;
      }
      const targetEl = ev.target as HTMLElement | null;
      const isTextInputFocused = Boolean(
        targetEl &&
          (targetEl.tagName === 'INPUT' ||
            targetEl.tagName === 'TEXTAREA' ||
            targetEl.isContentEditable),
      );
      if (!isTextInputFocused) {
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
        if (ev.key === 'Search' || ev.key === 'BrowserSearch' || kc === 10225) {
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
          ev.key === 'Tools' ||
          kc === 457 ||
          kc === 458 ||
          kc === 10132 ||
          kc === 10133 ||
          kc === 10135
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
        if (ev.key === 'Favorites' || ev.key === 'Bookmarks') {
          try {
            window.dispatchEvent(new CustomEvent('claquet:tv-shortcut', { detail: { color: 'green' } }));
          } catch {
            // ignore
          }
        }
        if (ev.key === 'Captions' || ev.key === 'Caption' || ev.key === 'Subtitle' || kc === 10221 || kc === 460) {
          try {
            window.dispatchEvent(new CustomEvent('claquet:tv-toggle-captions'));
          } catch {
            // ignore
          }
        }
        if (ev.key === 'AudioTrack' || ev.key === 'MediaAudioTrack' || kc === 10209) {
          try {
            window.dispatchEvent(new CustomEvent('claquet:tv-toggle-audio'));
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
      }
      if (ev.key === 'MediaStop' || kc === 413) {
        try {
          if (document.querySelector('video, object[type="application/avplayer"]')) {
            ev.preventDefault();
            window.dispatchEvent(new CustomEvent('claquet:tv-back'));
          }
        } catch {
          // ignore
        }
      }
      if (
        !ev.defaultPrevented &&
        ((isWebOsEnv && kc === 461 && ev.key !== 'GoBack') ||
          ev.key === 'XF86Back' ||
          kc === 10009)
      ) {
        ev.preventDefault();
        try {
          window.dispatchEvent(new CustomEvent('claquet:tv-back'));
        } catch {
          // ignore
        }
      }
    });
    const clearPausedVideoBuffers = () => {
      try {
        let cleared = false;
        document.querySelectorAll('video').forEach((v) => {
          if (
            v.dataset.claquetActivePlayer === 'true' ||
            v.getAttribute('data-claquet-active-player') === 'true'
          ) {
            return;
          }
          const srcStr = v.currentSrc || '';
          if (v.paused && (v.readyState > 0 || v.hasAttribute('src')) && !srcStr.startsWith('blob:')) {
            v.removeAttribute('src');
            v.load();
            cleared = true;
          }
        });
        if (cleared) {
          window.dispatchEvent(new CustomEvent('claquet:tv-buffer-cleared'));
        }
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
      isTv: () => true,
      hideSplash: () => {},
      exitApp: () => {
        try {
          window.dispatchEvent(new CustomEvent('claquet:tv-flush-progress'));
          window.dispatchEvent(new CustomEvent('claquet:tv-exit-requested'));
        } catch {
          // ignore
        }
        try {
          const avplay = (
            w as Window & {
              webapis?: { avplay?: { stop?: () => void; close?: () => void } };
            }
          ).webapis?.avplay;
          avplay?.stop?.();
          avplay?.close?.();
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
