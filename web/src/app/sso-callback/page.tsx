'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { HandleSSOCallback } from '@clerk/nextjs';
import { Loader2, ShieldCheck } from 'lucide-react';
import { Card } from '@/components/ui/Card';

export default function SsoCallbackPage() {
  const router = useRouter();

  return (
    <div className="mx-auto max-w-md py-12">
      <Card className="space-y-5 p-7 text-center sm:p-8">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-[var(--gold)]/35 bg-[var(--primary-tint)]">
          <Loader2 className="h-5 w-5 animate-spin text-[var(--gold)]" aria-hidden="true" />
        </div>
        <div className="space-y-2">
          <p className="eyebrow">Autenticação social</p>
          <h1 className="font-display text-2xl font-semibold text-[var(--text)]">
            Concluindo acesso seguro...
          </h1>
          <p className="text-xs leading-relaxed text-[var(--text-muted)]">
            Validando o retorno do provedor e preparando sua sessão no Claquet.
          </p>
        </div>

        <HandleSSOCallback
          navigateToApp={({ session, decorateUrl }) => {
            let safeNext: string | null = null;
            if (typeof window !== 'undefined') {
              const params = new URLSearchParams(window.location.search);
              const candidate = params.get('next') ?? params.get('redirect_url') ?? params.get('redirect');
              if (candidate && /^\/[^/\\]/.test(candidate)) {
                safeNext = candidate;
              }
            }
            const destination = session?.currentTask ? '/configuracoes' : (safeNext ?? '/perfil');
            const url = decorateUrl(destination);
            if (typeof window !== 'undefined') {
              const isAndroidExternalBrowser =
                /Android/i.test(navigator.userAgent) &&
                !(window as Window & { Capacitor?: unknown }).Capacitor;
              if (isAndroidExternalBrowser) {
                const host = window.location.host || 'cinematch-azure.vercel.app';
                const targetPath = url.startsWith('http')
                  ? new URL(url).pathname + new URL(url).search
                  : url;
                window.location.href = `intent://${host}${targetPath}#Intent;scheme=https;package=br.com.cinematch.app;S.browser_fallback_url=${encodeURIComponent(`https://${host}${targetPath}`)};end`;
                return;
              }
            }
            if (url.startsWith('http')) {
              window.location.assign(url);
              return;
            }
            router.replace(url);
          }}
          navigateToSignIn={() => {
            router.replace('/login?error=sso_failed');
          }}
          navigateToSignUp={() => {
            router.replace('/cadastro?complete=1');
          }}
        />

        <div className="flex items-center justify-center gap-2 border-t border-[var(--border-subtle)] pt-4 text-xs text-[var(--text-muted)]">
          <ShieldCheck className="h-4 w-4 text-[var(--gold)]" aria-hidden="true" />
          <Link href="/login" className="font-medium text-[var(--gold)] hover:underline">
            Demorou demais? Voltar para o login
          </Link>
        </div>
      </Card>
    </div>
  );
}
