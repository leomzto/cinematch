import type { Metadata, Viewport } from 'next';
import { Cormorant_Garamond, Manrope } from 'next/font/google';
import { ClerkProvider } from '@clerk/nextjs';
import { AppShell } from '@/components/layout/AppShell';
import { NativeMobileIntroGate } from '@/components/layout/NativeMobileIntroGate';
import { PwaRegister } from '@/components/layout/PwaRegister';
import './globals.css';

const manrope = Manrope({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

const cormorant = Cormorant_Garamond({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  style: ['normal', 'italic'],
  variable: '--font-display',
  display: 'swap',
});

export const viewport: Viewport = {
  themeColor: '#0a0f1e',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  manifest: '/manifest.webmanifest',
  applicationName: 'Claquet',
  appleWebApp: { capable: true, title: 'Claquet', statusBarStyle: 'black-translucent' },
  icons: {
    icon: [
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180' }],
  },
  title: 'Claquet — Boas histórias merecem ficar com você',
  description:
    'Descubra, avalie em seis baldes, acompanhe séries, organize sua coleção e decida filmes e séries em grupo com o Claquet.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" suppressHydrationWarning className={`${manrope.variable} ${cormorant.variable}`}>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('cinematch:theme');if(t==='LIGHT'||t==='DARK'||t==='SYSTEM'){document.documentElement.setAttribute('data-theme',t.toLowerCase());}var pb=localStorage.getItem('claquet:pure-black')||localStorage.getItem('cinematch:pure-black');if(pb==='true'||pb==='1'){document.documentElement.setAttribute('data-pure-black','true');}}catch(e){}})();`,
          }}
        />
      </head>
      <body className="antialiased selection:bg-[var(--primary-tint)] selection:text-[var(--text)]">
        <ClerkProvider
          signInUrl="/login"
          signUpUrl="/cadastro"
          signInFallbackRedirectUrl="/perfil"
          signUpFallbackRedirectUrl="/cadastro?complete=1"
        >
          <NativeMobileIntroGate />
          <AppShell>{children}</AppShell>
          <PwaRegister />
        </ClerkProvider>
      </body>
    </html>
  );
}
