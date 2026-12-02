import type { Metadata } from 'next';
import { Cormorant_Garamond, Manrope } from 'next/font/google';
import { ClerkProvider } from '@clerk/nextjs';
import { AppShell } from '@/components/layout/AppShell';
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

export const metadata: Metadata = {
  title: 'CineMatch — Boas histórias merecem ficar com você',
  description:
    'Descubra, avalie em seis baldes, acompanhe séries, organize sua coleção e decida filmes e séries em grupo com o CineMatch.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" suppressHydrationWarning className={`${manrope.variable} ${cormorant.variable}`}>
      <body className="antialiased selection:bg-[var(--primary-tint)] selection:text-[var(--text)]">
        <ClerkProvider
          signInUrl="/login"
          signUpUrl="/cadastro"
          signInFallbackRedirectUrl="/perfil"
          signUpFallbackRedirectUrl="/cadastro?complete=1"
        >
          <AppShell>{children}</AppShell>
        </ClerkProvider>
      </body>
    </html>
  );
}
