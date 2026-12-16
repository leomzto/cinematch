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

export function initNativeTvAdapters(): void {
  if (typeof window === 'undefined') return;
  const w = window as Window & {
    tizen?: TizenGlobal;
    webOS?: WebOSGlobal;
    ClaquetNativeApp?: { exitApp?: () => void; hideSplash?: () => void };
  };

  // Samsung Tizen: registra teclas de mídia do controle remoto
  try {
    if (w.tizen?.tvinputdevice?.registerKey) {
      const mediaKeys = [
        'MediaPlay',
        'MediaPause',
        'MediaPlayPause',
        'MediaFastForward',
        'MediaRewind',
        'MediaStop',
      ];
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

  // Garante foco na janela e no body para recebimento de D-Pad/BACK no webOS
  const ensureWebOSFocusReady = () => {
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

  ensureWebOSFocusReady();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ensureWebOSFocusReady, { once: true });
  }

  // LG webOS: suporte nativo ao evento webOSRelaunch
  document.addEventListener('webOSRelaunch', () => {
    ensureWebOSFocusReady();
  });

  // Polyfill unificado de saída do app para Tizen / webOS quando não houver ClaquetNativeApp (Android TV)
  if (!w.ClaquetNativeApp) {
    w.ClaquetNativeApp = {
      hideSplash: () => {},
      exitApp: () => {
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
