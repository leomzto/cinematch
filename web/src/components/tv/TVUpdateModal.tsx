'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, RefreshCw, Sparkles, X } from 'lucide-react';

export type UpdatePlatform = 'tv' | 'mobile';

export interface AppUpdateInfo {
  platform: UpdatePlatform;
  currentVersion: string;
  currentVersionCode: number;
  version: string;
  versionCode: number;
  apkUrl: string;
  sha256?: string;
  mandatory: boolean;
  changelog: string;
}

interface NativeAppInfo {
  versionName: string;
  versionCode: number;
  flavor?: string;
}

interface UpdateProgressEvent {
  progress?: number;
  status?: 'downloading' | 'installing' | 'error' | 'permission_required_tv';
  error?: string;
}

interface ClaquetUpdaterCapacitorPlugin {
  getAppInfo(): Promise<NativeAppInfo>;
  downloadAndInstall(options: { apkUrl: string; sha256?: string }): Promise<{ started?: boolean }>;
  addListener?(
    eventName: 'updateProgress',
    listenerFunc: (event: UpdateProgressEvent) => void,
  ): Promise<{ remove: () => Promise<void> }> | { remove: () => void };
}

interface ClaquetNativeUpdaterBridge {
  getAppInfo(): string;
  downloadAndInstall(apkUrl: string): void;
  downloadAndInstallWithHash?(apkUrl: string, sha256?: string): void;
}

declare global {
  interface Window {
    Capacitor?: {
      Plugins?: {
        ClaquetUpdater?: ClaquetUpdaterCapacitorPlugin;
      };
    };
    ClaquetNativeUpdater?: ClaquetNativeUpdaterBridge;
    __claquetUpdateProgress?: (event: UpdateProgressEvent) => void;
  }
}

const DISMISS_STORAGE_PREFIX = 'claquet_update_dismissed_';
const REMOTE_API_BASE = 'https://cinematch-azure.vercel.app';

function compareSemver(a: string, b: string): number {
  const pa = String(a || '0.0.0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i += 1) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

async function getNativeAppInfo(): Promise<NativeAppInfo | null> {
  if (typeof window === 'undefined') return null;

  const capPlugin = window.Capacitor?.Plugins?.ClaquetUpdater;
  if (capPlugin?.getAppInfo) {
    try {
      return await capPlugin.getAppInfo();
    } catch {
      // fallback to JsBridge
    }
  }

  const jsBridge = window.ClaquetNativeUpdater;
  if (jsBridge?.getAppInfo) {
    try {
      const raw = jsBridge.getAppInfo();
      return JSON.parse(raw) as NativeAppInfo;
    } catch {
      return null;
    }
  }

  return null;
}

export async function checkAndroidAppUpdate(
  platform: UpdatePlatform,
  manual = false,
): Promise<AppUpdateInfo | null> {
  if (typeof window === 'undefined') return null;

  const appInfo = await getNativeAppInfo();
  if (!appInfo) return null;

  const isLocalOrigin =
    process.env.NEXT_PUBLIC_TV_PACKAGED === '1' ||
    window.location.protocol === 'file:' ||
    window.location.protocol === 'capacitor:' ||
    (window.location.hostname === 'localhost' && !window.location.port);
  const cacheBust = Date.now();
  const primaryEndpoint = isLocalOrigin
    ? `${REMOTE_API_BASE}/api/app-version?platform=${platform}&_t=${cacheBust}`
    : `/api/app-version?platform=${platform}&_t=${cacheBust}`;
  const fallbackEndpoint = `${REMOTE_API_BASE}/tv/version.json?_t=${cacheBust}`;

  const fetchJsonWithTimeout = async (url: string, timeoutMs = 8000) => {
    const hasAbort = typeof AbortController !== 'undefined';
    const controller = hasAbort ? new AbortController() : null;
    const timeoutId = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const res = await fetch(url, {
        method: 'GET',
        cache: 'no-store',
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (!res.ok) return null;
      return (await res.json()) as {
        version?: string;
        versionCode?: number;
        apkUrl?: string;
        sha256?: string;
        mandatory?: boolean;
        changelog?: string;
        tv?: { version?: string; versionCode?: number; apkUrl?: string; sha256?: string; mandatory?: boolean };
        mobile?: { version?: string; versionCode?: number; apkUrl?: string; sha256?: string; mandatory?: boolean };
      };
    } catch {
      return null;
    } finally {
      if (timeoutId !== null) window.clearTimeout(timeoutId);
    }
  };

  const githubRawEndpoint = `https://raw.githubusercontent.com/leomzto/cinematch/main/web/public/tv/version.json?_t=${cacheBust}`;

  try {
    const [primaryData, githubData] = await Promise.all([
      fetchJsonWithTimeout(primaryEndpoint, 6000).then((d) => d ?? fetchJsonWithTimeout(fallbackEndpoint, 6000)),
      fetchJsonWithTimeout(githubRawEndpoint, 5000),
    ]);

    const pickVersion = (d: NonNullable<typeof primaryData>) => {
      const t = d[platform] ?? d;
      return t.version || d.version || '0.0.0';
    };

    const data =
      primaryData && githubData
        ? compareSemver(pickVersion(githubData), pickVersion(primaryData)) > 0
          ? githubData
          : primaryData
        : (githubData ?? primaryData);
    if (!data) return null;

    const target = data[platform] ?? data;
    const latestVersion = target.version || data.version || '';
    const latestVersionCode = Number(target.versionCode ?? data.versionCode ?? 0);
    const apkUrl = target.apkUrl || data.apkUrl || '';
    const rawSha = target.sha256 ?? data.sha256;
    const sha256 = typeof rawSha === 'string' && rawSha.trim() ? rawSha.trim() : undefined;
    const mandatory = Boolean(target.mandatory ?? data.mandatory ?? false);
    const changelog = data.changelog || '';

    if (!latestVersion || !apkUrl || !sha256) return null;
    if (!apkUrl.startsWith('https://github.com/leomzto/cinematch/releases/download/')) {
      return null;
    }

    const currentCode = Number(appInfo.versionCode || 0);
    const currentVersion = appInfo.versionName || '0.0.0';

    const hasNewerCode = latestVersionCode > 0 && currentCode > 0 && latestVersionCode > currentCode;
    const hasNewerSemver =
      (latestVersionCode <= 0 || currentCode <= 0 || latestVersionCode === currentCode) &&
      compareSemver(latestVersion, currentVersion) > 0;

    if (!hasNewerCode && !hasNewerSemver) {
      return null;
    }

    if (!manual && !mandatory) {
      try {
        if (window.sessionStorage.getItem(`${DISMISS_STORAGE_PREFIX}${latestVersion}`) === '1') {
          return null;
        }
      } catch {
        // ignore sessionStorage restrictions
      }
    }

    return {
      platform,
      currentVersion,
      currentVersionCode: currentCode,
      version: latestVersion,
      versionCode: latestVersionCode,
      apkUrl,
      sha256,
      mandatory,
      changelog,
    };
  } catch {
    return null;
  }
}

interface TVUpdateModalProps {
  updateInfo: AppUpdateInfo;
  returnFocusEl?: HTMLElement | null;
  onClose: () => void;
}

export function TVUpdateModal({ updateInfo, returnFocusEl, onClose }: TVUpdateModalProps) {
  const [status, setStatus] = useState<'idle' | 'downloading' | 'installing' | 'error'>('idle');
  const [progress, setProgress] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const updateBtnRef = useRef<HTMLButtonElement | null>(null);
  const laterBtnRef = useRef<HTMLButtonElement | null>(null);

  const isBusy = status === 'downloading' || status === 'installing';

  const handleDismiss = useCallback(() => {
    if (updateInfo.mandatory || isBusy) return;
    try {
      window.sessionStorage.setItem(`${DISMISS_STORAGE_PREFIX}${updateInfo.version}`, '1');
    } catch {
      // ignore
    }
    onClose();
    if (returnFocusEl && document.body.contains(returnFocusEl)) {
      window.setTimeout(() => returnFocusEl.focus(), 30);
    }
  }, [isBusy, onClose, returnFocusEl, updateInfo.mandatory, updateInfo.version]);

  useEffect(() => {
    updateBtnRef.current?.focus();
  }, []);

  useEffect(() => {
    if (status === 'error') {
      updateBtnRef.current?.focus();
    }
  }, [status]);

  useEffect(() => {
    const handleProgress = (evt: UpdateProgressEvent) => {
      if (typeof evt.progress === 'number') {
        setProgress(Math.max(0, Math.min(100, Math.round(evt.progress))));
      }
      if (evt.status === 'downloading') {
        setStatus('downloading');
        setErrorMessage(null);
      } else if (evt.status === 'installing') {
        setStatus('installing');
        setProgress(100);
        setErrorMessage(null);
        window.setTimeout(() => {
          setStatus((curr) => (curr === 'installing' ? 'idle' : curr));
        }, 12000);
      } else if (evt.status === 'error' || evt.status === 'permission_required_tv') {
        setStatus('error');
        setErrorMessage(evt.error || 'Falha ao baixar a atualização.');
      }
    };

    window.__claquetUpdateProgress = handleProgress;

    let removeListener: (() => void) | undefined;
    const capPlugin = window.Capacitor?.Plugins?.ClaquetUpdater;
    if (capPlugin?.addListener) {
      const handle = capPlugin.addListener('updateProgress', handleProgress);
      Promise.resolve(handle)
        .then((sub) => {
          removeListener = () => {
            void sub?.remove?.();
          };
        })
        .catch(() => {
          // ignore
        });
    }

    return () => {
      if (window.__claquetUpdateProgress === handleProgress) {
        delete window.__claquetUpdateProgress;
      }
      removeListener?.();
    };
  }, []);

  useEffect(() => {
    if (status !== 'downloading') return;

    const stallTimer = window.setTimeout(() => {
      setStatus('error');
      setErrorMessage(
        progress === 0
          ? 'O download não iniciou. Verifique a conexão e tente novamente.'
          : 'O download foi interrompido. Verifique a conexão e tente novamente.',
      );
    }, 20000);

    return () => window.clearTimeout(stallTimer);
  }, [status, progress]);

  const startUpdate = useCallback(async () => {
    setStatus('downloading');
    setProgress(0);
    setErrorMessage(null);

    const capPlugin = window.Capacitor?.Plugins?.ClaquetUpdater;
    if (capPlugin?.downloadAndInstall) {
      try {
        await capPlugin.downloadAndInstall(
          updateInfo.sha256
            ? { apkUrl: updateInfo.apkUrl, sha256: updateInfo.sha256 }
            : { apkUrl: updateInfo.apkUrl },
        );
        return;
      } catch (err) {
        setStatus('error');
        setErrorMessage(err instanceof Error ? err.message : 'Erro ao iniciar atualização.');
        return;
      }
    }

    const jsBridge = window.ClaquetNativeUpdater;
    if (jsBridge?.downloadAndInstall) {
      try {
        if (updateInfo.sha256 && typeof jsBridge.downloadAndInstallWithHash === 'function') {
          jsBridge.downloadAndInstallWithHash(updateInfo.apkUrl, updateInfo.sha256);
        } else {
          jsBridge.downloadAndInstall(updateInfo.apkUrl);
        }
        return;
      } catch (err) {
        setStatus('error');
        setErrorMessage(err instanceof Error ? err.message : 'Erro ao iniciar atualização.');
        return;
      }
    }

    setStatus('error');
    setErrorMessage('Atualizador nativo indisponível neste dispositivo.');
  }, [updateInfo.apkUrl, updateInfo.sha256]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const kc = e.keyCode;
      if (e.key === 'Escape' || e.key === 'Backspace' || kc === 10009 || kc === 461) {
        if (!updateInfo.mandatory && !isBusy) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          handleDismiss();
        }
        return;
      }
      if (e.key === 'Enter' || e.key === 'DPadCenter' || kc === 13 || kc === 23) {
        const active = document.activeElement;
        if (active === laterBtnRef.current) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          handleDismiss();
        } else if (active === updateBtnRef.current && !isBusy) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          void startUpdate();
        } else if (active instanceof HTMLButtonElement && !active.disabled) {
          e.preventDefault();
          e.stopPropagation();
          active.click();
        }
        return;
      }
      const isRight = e.key === 'ArrowRight' || e.key === 'Right' || kc === 39;
      const isLeft = e.key === 'ArrowLeft' || e.key === 'Left' || kc === 37;
      const isUp = e.key === 'ArrowUp' || e.key === 'Up' || kc === 38;
      const isDown = e.key === 'ArrowDown' || e.key === 'Down' || kc === 40;
      if (isRight && !updateInfo.mandatory && laterBtnRef.current) {
        if (document.activeElement === updateBtnRef.current) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          laterBtnRef.current.focus();
        }
      } else if (isLeft && updateBtnRef.current) {
        if (document.activeElement === laterBtnRef.current) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          updateBtnRef.current.focus();
        }
      } else if (isUp && !updateInfo.mandatory) {
        const closeBtn = document.getElementById('tv-update-close-btn');
        if (closeBtn) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          closeBtn.focus();
        }
      } else if (isDown && updateBtnRef.current) {
        if (document.activeElement?.id === 'tv-update-close-btn') {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          updateBtnRef.current.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [handleDismiss, isBusy, startUpdate, updateInfo.mandatory]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Nova Versão Disponível"
      onClick={(e) => {
        if (e.target === e.currentTarget && !updateInfo.mandatory && !isBusy) {
          handleDismiss();
        }
      }}
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/90 p-4 sm:p-8"
    >
      <div className="relative w-full max-w-xl rounded-2xl border border-white/15 bg-[#09090B] p-6 text-white shadow-2xl sm:p-8">
        {!updateInfo.mandatory && !isBusy && (
          <button
            id="tv-update-close-btn"
            type="button"
            onClick={handleDismiss}
            aria-label="Fechar"
            className="absolute right-4 top-4 flex h-9 w-9 touch-manipulation items-center justify-center rounded-full border border-white/15 bg-white/5 text-white/70 transition hover:bg-white/15 hover:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <X className="h-4 w-4" />
          </button>
        )}

        <div className="mb-4 inline-flex items-center rounded-full border border-blue-500/35 bg-blue-500/15 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-blue-300">
          <Sparkles className="mr-2 h-3.5 w-3.5" />
          Nova Versão Disponível
        </div>

        <h2 className="text-xl font-bold tracking-tight sm:text-2xl">
          Claquet {updateInfo.platform === 'tv' ? 'TV+' : 'Mobile'} v{updateInfo.version}
        </h2>
        <p className="mt-1 text-sm font-medium text-zinc-400">
          v{updateInfo.currentVersion} → v{updateInfo.version}
          {updateInfo.sha256 ? (
            <span className="ml-2 font-mono text-[11px] text-zinc-500">
              SHA-256: {updateInfo.sha256.slice(0, 12)}…
            </span>
          ) : null}
        </p>

        {updateInfo.changelog && (
          <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-4 text-sm leading-relaxed text-zinc-200">
            {updateInfo.changelog}
          </div>
        )}

        {isBusy && (
          <div className="mt-5">
            <div className="mb-2 flex items-center justify-between text-xs font-medium text-zinc-300">
              <span>
                {status === 'installing'
                  ? 'Abrindo instalador do sistema...'
                  : 'Baixando pacote de atualização...'}
              </span>
              <span>{progress}%</span>
            </div>
            <div
              role="progressbar"
              aria-valuenow={progress}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-2.5 w-full overflow-hidden rounded-full bg-white/10"
            >
              <div
                className="h-full rounded-full bg-blue-500 transition-all duration-200"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        )}

        {status === 'error' && errorMessage && (
          <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
            {errorMessage}
          </div>
        )}

        <div data-tv-nav-row="update-actions" data-tv-nav-wrap="true" className="mt-6 flex flex-wrap items-center">
          <button
            ref={updateBtnRef}
            type="button"
            disabled={isBusy}
            onClick={() => void startUpdate()}
            className="mr-3 mb-2 inline-flex flex-1 touch-manipulation items-center justify-center rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-500 focus:outline-none focus:ring-2 focus:ring-white disabled:cursor-not-allowed disabled:opacity-60 sm:flex-none"
          >
            {status === 'error' ? (
              <>
                <RefreshCw className="mr-2 h-4 w-4" />
                Tentar Novamente
              </>
            ) : (
              <>
                <ArrowDownToLine className="mr-2 h-4 w-4" />
                {isBusy ? 'Atualizando...' : 'Atualizar Agora'}
              </>
            )}
          </button>

          {!updateInfo.mandatory && !isBusy && (
            <button
              ref={laterBtnRef}
              type="button"
              onClick={handleDismiss}
              className="mr-3 mb-2 inline-flex flex-1 touch-manipulation items-center justify-center rounded-xl border border-white/15 bg-white/5 px-5 py-3 text-sm font-semibold text-zinc-200 transition last:mr-0 hover:bg-white/10 focus:outline-none focus:ring-2 focus:ring-white sm:flex-none"
            >
              Mais Tarde
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
