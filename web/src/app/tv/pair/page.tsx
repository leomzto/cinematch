'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { CheckCircle2, Loader2, LogIn, Tv } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/lib/api';

function TvPairContent() {
  const searchParams = useSearchParams();
  const { isAuthenticated, isLoading, user } = useAuth();
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [approved, setApproved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const initial = (searchParams.get('code') ?? '').replace(/\D/g, '').slice(0, 6);
    if (initial) setCode(initial);
  }, [searchParams]);

  const handleApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = code.replace(/\D/g, '').slice(0, 6);
    if (cleaned.length !== 6) {
      setError('Digite o código de 6 dígitos exibido na TV.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest('/auth/tv-pair/approve', {
        method: 'POST',
        body: { code: cleaned },
      });
      setApproved(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Código inválido ou expirado. Gere um novo código na TV.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#050811] px-4 py-10 text-white">
      <div className="w-full max-w-md space-y-6 rounded-3xl border border-white/15 bg-[#0b1326] p-7 text-center shadow-2xl">
        <div className="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-[#0064FF]/20 text-[#60a5fa]">
          <Tv className="h-7 w-7" aria-hidden="true" />
        </div>

        <div className="space-y-1.5">
          <h1 className="text-2xl font-extrabold text-white">Conectar Smart TV</h1>
          <p className="text-xs text-slate-300">
            Autorize o acesso da sua conta Claquet diretamente na televisão.
          </p>
        </div>

        {isLoading ? (
          <div className="flex justify-center py-6">
            <Loader2 className="h-6 w-6 animate-spin text-[#0064FF]" aria-hidden="true" />
          </div>
        ) : !isAuthenticated ? (
          <div className="space-y-4">
            <p className="text-sm text-slate-300">
              Faça login no Claquet primeiro para autorizar a sua TV.
            </p>
            <Link
              href={`/login?redirect_url=${encodeURIComponent(`/tv/pair${code ? `?code=${code}` : ''}`)}`}
              className="inline-flex w-full touch-manipulation items-center justify-center gap-2 rounded-xl bg-[#0064FF] px-5 py-3 text-sm font-bold text-white hover:bg-[#1a75ff]"
            >
              <LogIn className="h-4 w-4" aria-hidden="true" />
              Entrar na minha conta
            </Link>
          </div>
        ) : approved ? (
          <div className="space-y-3 rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-5">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-400" aria-hidden="true" />
            <p className="text-base font-bold text-emerald-200">TV conectada com sucesso!</p>
            <p className="text-xs text-slate-300">
              Você já pode voltar para a televisão e aproveitar o Claquet TV+.
            </p>
          </div>
        ) : (
          <form onSubmit={(e) => void handleApprove(e)} className="space-y-4">
            <p className="text-xs text-slate-400">
              Conectando como <strong className="text-white">{user?.displayName || user?.email}</strong>
            </p>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              aria-label="Código de 6 dígitos da TV"
              aria-invalid={Boolean(error)}
              className="w-full touch-manipulation rounded-xl border border-white/20 bg-white/10 px-4 py-3.5 text-center font-mono text-2xl font-bold tracking-[0.35em] text-white placeholder:text-slate-500 focus:border-[#0064FF] focus:outline-none"
            />
            {error ? (
              <p role="alert" className="rounded-lg border border-red-500/35 bg-red-950/50 px-3 py-2 text-xs text-red-200">
                {error}
              </p>
            ) : null}
            <button
              type="submit"
              disabled={submitting || code.length !== 6}
              className="inline-flex w-full touch-manipulation items-center justify-center gap-2 rounded-xl bg-[#0064FF] px-5 py-3.5 text-sm font-bold text-white transition-colors hover:bg-[#1a75ff] disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : null}
              Autorizar esta TV
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

export default function TvPairPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#050811] text-white">
          <Loader2 className="h-6 w-6 animate-spin text-[#0064FF]" />
        </div>
      }
    >
      <TvPairContent />
    </Suspense>
  );
}
