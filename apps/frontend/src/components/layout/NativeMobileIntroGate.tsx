'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { TVIntroSplash } from '@/components/tv/TVIntroSplash';

export function NativeMobileIntroGate() {
  const pathname = usePathname();
  const [isNativeMobile, setIsNativeMobile] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (pathname?.startsWith('/tv')) {
      setIsNativeMobile(false);
      return;
    }
    const win = window as Window & {
      Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
    };
    const native =
      Boolean(win.Capacitor?.isNativePlatform?.()) ||
      win.Capacitor?.getPlatform?.() === 'android' ||
      win.Capacitor?.getPlatform?.() === 'ios';
    setIsNativeMobile(native);
  }, [pathname]);

  if (!isNativeMobile || pathname?.startsWith('/tv')) return null;

  return <TVIntroSplash enabled variant="mobile" />;
}
