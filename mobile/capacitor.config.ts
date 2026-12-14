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
      '*.vercel.app',
      '*.clerk.accounts.dev',
      '*.clerk.com',
      'accounts.google.com',
      'appleid.apple.com',
    ],
  },
  android: {
    allowMixedContent: true,
    backgroundColor: '#0A0F1E',
  },
  ios: {
    contentInset: 'automatic',
    backgroundColor: '#0A0F1E',
  },
};

export default config;
