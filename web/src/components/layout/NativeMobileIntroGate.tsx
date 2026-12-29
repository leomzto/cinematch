'use client';

import { useCallback, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { TVIntroSplash } from '@/components/tv/TVIntroSplash';
import {
  checkAndroidAppUpdate,
  TVUpdateModal,
  type AppUpdateInfo,
} from '@/components/tv/TVUpdateModal';

export function NativeMobileIntroGate() {
  const pathname = usePathname();
  const [isNativeAndroid, setIsNativeAndroid] = useState(false);
  const [isNativeMobile, setIsNativeMobile] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (pathname?.startsWith('/tv')) {
      setIsNativeMobile(false);
      setIsNativeAndroid(false);
      return;
    }
    const win = window as Window & {
      Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
      ClaquetNativeApp?: { isTv?: () => boolean; getFlavor?: () => string };
    };
    if (win.ClaquetNativeApp?.isTv?.() === true || win.ClaquetNativeApp?.getFlavor?.() === 'tv') {
      setIsNativeMobile(false);
      setIsNativeAndroid(false);
      return;
    }
    const platform = win.Capacitor?.getPlatform?.();
    const native =
      Boolean(win.Capacitor?.isNativePlatform?.()) ||
      platform === 'android' ||
      platform === 'ios';
    setIsNativeMobile(native);
    setIsNativeAndroid(platform === 'android');
  }, [pathname]);

  const handleIntroFinish = useCallback(() => {
    if (!isNativeAndroid) return;
    void checkAndroidAppUpdate('mobile', false).then((info) => {
      if (info) setUpdateInfo(info);
    });
  }, [isNativeAndroid]);

  if (!isNativeMobile || pathname?.startsWith('/tv')) return null;

  return (
    <>
      <TVIntroSplash enabled variant="mobile" onFinish={handleIntroFinish} />
      {updateInfo && (
        <TVUpdateModal
          updateInfo={updateInfo}
          onClose={() => setUpdateInfo(null)}
        />
      )}
    </>
  );
}
