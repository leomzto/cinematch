'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ArrowRight, CheckCircle2, MailCheck, RefreshCw, ShieldAlert } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { useAuth } from '@/context/AuthContext';

export default function VerificarContaPage() {
  const { user, isAuthenticated, isLoading, refreshSession } = useAuth();
  const [refreshing, setRefreshing] = useState(false);

  async function handleRefreshStatus() {
    setRefreshing(true);
    try {
      await refreshSession();
    } finally {
      setRefreshing(false);
    }
  }

  if (isAuthenticated && user?.emailVerified) {
    return (
      <div className="mx-auto max-w-md py-8 sm:py-12">
        <Card className="space-y-6 p-7 sm:p-8">
          <div className="space-y-2">
            <p className="eyebrow">E-mail confirmado</p>
            <h1 className="font-display text-3xl font-semibold tracking-[-0.015em] text-[var(--text)] sm:text-4xl">
              Conta verificada
            </h1>
            <p className="text-sm leading-relaxed text-[var(--text-muted)]">
              O e-mail <strong className="text-[var(--text)]">{user.email}</strong> já está
              verificado e protegido no CineMatch.
            </p>
          </div>

          <div className="flex items-start gap-3 rounded-[8px] border border-[var(--gold)]/35 bg-[var(--primary-tint)] p-4">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[var(--gold)]" aria-hidden="true" />
            <p className="text-xs leading-relaxed text-[var(--text)]">
              Todos os recursos de perfil, vinculação multi-provedor e alertas transacionais estão
              liberados para você.
            </p>
          </div>

          <Link
            href="/perfil"
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[6px] bg-[var(--primary)] px-4 text-sm font-semibold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)]"
          >
            <span>Ir para meu perfil</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md py-8 sm:py-12">
      <Card className="space-y-6 p-7 sm:p-8">
        <div className="space-y-2">
          <p className="eyebrow">Confirmação de e-mail</p>
          <h1 className="font-display text-3xl font-semibold tracking-[-0.015em] text-[var(--text)] sm:text-4xl">
            Verificar conta por código
          </h1>
          <p className="text-sm leading-relaxed text-[var(--text-muted)]">
            {isAuthenticated && user
              ? `Sua sessão (${user.email}) ainda aguarda confirmação do e-mail para liberar todos os recursos.`
              : 'Confirme seu endereço de e-mail com o código de 6 dígitos enviado na tela de cadastro ou login.'}
          </p>
        </div>

        <div className="space-y-3 rounded-[8px] border border-[var(--gold)]/30 bg-[var(--bg-muted)] p-4">
          <div className="flex items-center gap-2.5">
            {isAuthenticated ? (
              <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--gold)]" aria-hidden="true" />
            ) : (
              <MailCheck className="h-4 w-4 shrink-0 text-[var(--gold)]" aria-hidden="true" />
            )}
            <p className="text-xs font-semibold text-[var(--text)]">
              Como concluir a verificação por código
            </p>
          </div>
          <ol className="space-y-1.5 pl-1 text-xs leading-relaxed text-[var(--text-muted)]">
            <li>
              <strong className="text-[var(--gold)]">1.</strong> Abra o e-mail de verificação do
              CineMatch e copie o <strong className="text-[var(--text)]">código de 6 dígitos</strong>.
            </li>
            <li>
              <strong className="text-[var(--gold)]">2.</strong> Digite o código diretamente na tela
              de cadastro ou confirmação do acesso.
            </li>
            <li>
              <strong className="text-[var(--gold)]">3.</strong> Se já verificou na outra aba, clique
              em <strong className="text-[var(--text)]">Atualizar status</strong>.
            </li>
          </ol>
        </div>

        <div className="space-y-3">
          <Link
            href={isAuthenticated ? '/configuracoes' : '/login'}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[6px] bg-[var(--primary)] px-4 text-sm font-semibold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)]"
          >
            <span>
              {isLoading
                ? 'Verificando sessão...'
                : isAuthenticated
                  ? 'Gerenciar verificação nas configurações'
                  : 'Ir para a tela de login'}
            </span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>

          {isAuthenticated ? (
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void handleRefreshStatus()}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-4 text-sm font-medium text-[var(--text)] transition-colors hover:border-[var(--gold)]/50 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-4 w-4 text-[var(--gold)] ${refreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{refreshing ? 'Atualizando...' : 'Atualizar status de verificação'}</span>
            </button>
          ) : null}
        </div>

        <div className="border-t border-[var(--border-subtle)] pt-4 text-center text-sm text-[var(--text-muted)]">
          <Link href="/" className="font-medium text-[var(--gold)] hover:underline">
            Voltar para o início
          </Link>
        </div>
      </Card>
    </div>
  );
}
