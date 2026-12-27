'use client';

import { useCallback, useEffect, useState } from 'react';
import { useUser } from '@clerk/nextjs';
import { CheckCircle2, KeyRound, Link2, ShieldAlert, Unlink } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useAuth } from '@/context/AuthContext';
import { translateClerkError } from '@/lib/clerk-errors';

interface ProviderRowProps {
  id: 'google' | 'apple';
  title: string;
  description: string;
  connectedEmail?: string | null;
  isPrivateRelay?: boolean;
  connected: boolean;
  canUnlink: boolean;
  busy: boolean;
  onLink: () => void;
  onUnlink: () => void;
}

function ProviderRow({
  title,
  description,
  connectedEmail,
  isPrivateRelay,
  connected,
  canUnlink,
  busy,
  onLink,
  onUnlink,
}: ProviderRowProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] p-4">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[14px] font-semibold text-[var(--text)]">{title}</span>
          {connected ? (
            <Badge className="border-[var(--gold)]/35 bg-[var(--gold-soft)] text-[var(--gold)]">
              Vinculado
            </Badge>
          ) : (
            <Badge>Não vinculado</Badge>
          )}
          {connected && isPrivateRelay ? <Badge>E-mail privado Apple</Badge> : null}
        </div>
        <p className="text-xs text-[var(--text-muted)]">
          {connected && connectedEmail ? `Conectado como ${connectedEmail}` : description}
        </p>
      </div>

      {connected ? (
        <Button
          type="button"
          variant="secondary"
          disabled={busy || !canUnlink}
          onClick={onUnlink}
          title={
            canUnlink
              ? `Desvincular ${title}`
              : 'Cadastre ou vincule outro método de acesso antes de desvincular este.'
          }
          className="h-9 px-3 text-xs"
        >
          <Unlink className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
          <span>{canUnlink ? 'Desvincular' : 'Único método ativo'}</span>
        </Button>
      ) : (
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={onLink}
          className="h-9 px-3 text-xs"
        >
          <Link2 className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
          <span>Vincular {title}</span>
        </Button>
      )}
    </div>
  );
}

export function LinkedAccountsSection() {
  const { user, refreshMe } = useAuth();
  const { isLoaded, isSignedIn, user: clerkUser } = useUser();

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const linked = params.get('linked');
    if (linked) {
      setFeedback(`Conta ${linked === 'apple' ? 'Apple' : 'Google'} vinculada com segurança!`);
      params.delete('linked');
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
      void refreshMe();
    }
  }, [refreshMe]);

  const externalAccounts = clerkUser?.verifiedExternalAccounts ?? [];
  const googleAccount = externalAccounts.find((acc) => acc.provider === 'google');
  const appleAccount = externalAccounts.find((acc) => acc.provider === 'apple');
  const hasPassword = Boolean(clerkUser?.passwordEnabled);
  const totalMethods = (hasPassword ? 1 : 0) + externalAccounts.length;
  const canUnlink = totalMethods > 1;

  const handleLinkProvider = useCallback(
    async (strategy: 'oauth_google' | 'oauth_apple') => {
      setErrorMessage(null);
      setFeedback(null);

      if (!isLoaded || !isSignedIn || !clerkUser) {
        setErrorMessage('Faça login novamente para vincular um provedor externo.');
        return;
      }

      const providerLabel = strategy === 'oauth_google' ? 'google' : 'apple';
      setBusyKey(strategy);
      try {
        const redirectUrl =
          typeof window !== 'undefined'
            ? `${window.location.origin}/configuracoes?linked=${providerLabel}`
            : '/configuracoes';
        const externalAccount = await clerkUser.createExternalAccount({
          strategy,
          redirectUrl,
        });
        const redirectTarget = externalAccount?.verification?.externalVerificationRedirectURL;
        if (redirectTarget) {
          window.location.assign(redirectTarget.toString());
          return;
        }
        await clerkUser.reload();
        await refreshMe();
        setFeedback('Provedor vinculado com sucesso.');
      } catch (err) {
        setErrorMessage(translateClerkError(err, 'Não foi possível iniciar a vinculação.'));
      } finally {
        setBusyKey(null);
      }
    },
    [isLoaded, isSignedIn, clerkUser, refreshMe],
  );

  const handleUnlinkAccount = useCallback(
    async (account: (typeof externalAccounts)[number] | undefined, label: string) => {
      setErrorMessage(null);
      setFeedback(null);

      if (!account || !clerkUser) return;
      if (!canUnlink) {
        setErrorMessage(
          'Mantenha pelo menos outro método de acesso ativo (senha ou outro provedor social) antes de desvincular este.',
        );
        return;
      }

      setBusyKey(`unlink-${account.id}`);
      try {
        await account.destroy();
        await clerkUser.reload();
        await refreshMe();
        setFeedback(`Acesso via ${label} desvinculado com segurança.`);
      } catch (err) {
        setErrorMessage(
          translateClerkError(err, `Não foi possível desvincular sua conta ${label}.`),
        );
      } finally {
        setBusyKey(null);
      }
    },
    [canUnlink, clerkUser, refreshMe],
  );

  return (
    <div className="space-y-4 border-t border-[var(--border)]/60 pt-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[var(--gold)]" aria-hidden="true" />
            <p className="text-[14px] font-semibold text-[var(--text)]">
              Métodos de acesso e vinculação de contas
            </p>
          </div>
          <p className="text-xs text-[var(--text-muted)]">
            Todos os métodos vinculados abaixo entram na mesma conta{' '}
            <strong className="text-[var(--text)]">@{user?.username}</strong> preservando todo o
            seu histórico.
          </p>
        </div>
      </div>

      {feedback ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-[8px] border border-[var(--gold)]/35 bg-[var(--primary-tint)] p-3 text-xs text-[var(--text)]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--gold)]" aria-hidden="true" />
          <span>{feedback}</span>
        </div>
      ) : null}

      {errorMessage ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-[8px] border border-[var(--gold)]/35 bg-[var(--primary-tint)] p-3 text-xs text-[var(--text)]"
        >
          <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--gold)]" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] p-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-[14px] font-semibold text-[var(--text)]">
                @Username e E-mail + Senha
              </span>
              {hasPassword ? (
                <Badge className="border-[var(--gold)]/35 bg-[var(--gold-soft)] text-[var(--gold)]">
                  Ativo
                </Badge>
              ) : (
                <Badge>Sem senha definida</Badge>
              )}
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              Identificadores: <strong className="text-[var(--text)]">@{user?.username}</strong> e{' '}
              <strong className="text-[var(--text)]">{user?.email}</strong>
            </p>
          </div>
          <a
            href="/redefinir-senha"
            className="inline-flex h-9 items-center rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 text-xs font-medium text-[var(--text)] transition-colors hover:border-[var(--gold)]/50 hover:text-[var(--gold)]"
          >
            {hasPassword ? 'Alterar senha' : 'Definir senha'}
          </a>
        </div>

        <ProviderRow
          id="google"
          title="Google"
          description="Entre com sua conta Google na mesma conta Claquet."
          connected={Boolean(googleAccount)}
          connectedEmail={googleAccount?.emailAddress}
          canUnlink={canUnlink}
          busy={busyKey !== null}
          onLink={() => void handleLinkProvider('oauth_google')}
          onUnlink={() => void handleUnlinkAccount(googleAccount, 'Google')}
        />

        <ProviderRow
          id="apple"
          title="Apple"
          description="Entre com Sign in with Apple (compatível com e-mail oculto / Private Relay)."
          connected={Boolean(appleAccount)}
          connectedEmail={appleAccount?.emailAddress}
          isPrivateRelay={Boolean(
            appleAccount?.emailAddress?.toLowerCase().endsWith('@privaterelay.appleid.com'),
          )}
          canUnlink={canUnlink}
          busy={busyKey !== null}
          onLink={() => void handleLinkProvider('oauth_apple')}
          onUnlink={() => void handleUnlinkAccount(appleAccount, 'Apple')}
        />
      </div>
    </div>
  );
}
