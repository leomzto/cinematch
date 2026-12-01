import type { Metadata } from 'next';
import { AppShell } from '@/components/layout/AppShell';
import './globals.css';

export const metadata: Metadata = {
  title: 'CineMatch — Descoberta, avaliação e organização de filmes e séries',
  description:
    'Descubra, avalie, acompanhe episódios, organize coleções e escolha filmes e séries em grupo com o CineMatch.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR">
      <body className="antialiased selection:bg-amber-500/30 selection:text-amber-100">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
