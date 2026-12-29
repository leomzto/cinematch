import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'br.com.cinematch.app',
  appName: 'Claquet',
  webDir: 'www',
  server: {
    url: 'https://cinematch-azure.vercel.app',
    cleartext: true,
    androidScheme: 'https',
    allowNavigation: [
      'cinematch-azure.vercel.app',
      '*.clerk.accounts.dev',
      '*.clerk.com',
      'www.youtube-nocookie.com',
      'youtube-nocookie.com',
      'www.youtube.com',
      'youtube.com',
      '*.googlevideo.com',
    ],
  },
  android: {
    allowMixedContent: true,
    backgroundColor: '#09090B',
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 0,
      launchAutoHide: false,
      backgroundColor: '#09090B',
      showSpinner: false,
    },
  },
  ios: {
    contentInset: 'automatic',
    backgroundColor: '#09090B',
  },
};

export default config;
