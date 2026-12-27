'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { useSignIn } from '@clerk/nextjs';
import { ArrowRight, AtSign, Eye, EyeOff, LogOut, Mail, MailCheck } from 'lucide-react';
import { SocialAuthButtons } from '@/components/auth/SocialAuthButtons';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { useAuth } from '@/context/AuthContext';
import { normalizeClaquetUsername, translateClerkError } from '@/lib/clerk-errors';

function resolveSafeRedirectTarget(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const candidate = params.get('next') ?? params.get('redirect') ?? params.get('redirect_url');
  if (candidate && /^\/[^/\\]/.test(candidate)) {
    return candidate;
  }
  return null;
}

function resolveQueryAuthError(): { title: string; message: string; showVerifyLink: boolean } | null {
  if (typeof window === 'undefined') return null;
  const error = new URLSearchParams(window.location.search).get('error')?.trim().toLowerCase();
  if (!error) return null;

  if (error === 'email_not_verified' || error === 'forbidden') {
    return {
      title: 'Confirmação de e-mail necessária',
      message:
        'Para proteger sua conta no Claquet, confirme seu e-mail com o código de verificação de 6 dígitos.',
      showVerifyLink: true,
    };
  }

  if (error === 'access_denied' || error === 'oauth_access_denied') {
    return {
      title: 'Autenticação cancelada',
      message: 'O acesso com o provedor externo foi cancelado. Você pode tentar novamente abaixo.',
      showVerifyLink: false,
    };
  }

  if (error === 'sso_failed') {
    return {
      title: 'Não foi possível concluir o login social',
      message:
        'A autenticação externa foi interrompida ou cancelada. Tente novamente com Google, Apple ou suas credenciais.',
      showVerifyLink: false,
    };
  }

  return {
    title: 'Não foi possível concluir o login',
    message: 'Houve um erro durante a autenticação. Confira seus dados e tente novamente.',
    showVerifyLink: false,
  };
}

export default function LoginPage() {
  const router = useRouter();
  const { user, isAuthenticated, isLoading, authError: sessionAuthError, logout } = useAuth();
  const { signIn, errors, fetchStatus } = useSignIn();

  const [safeTarget, setSafeTarget] = useState<string | null>(() => resolveSafeRedirectTarget());
  const [queryAuthError, setQueryAuthError] = useState<{
    title: string;
    message: string;
    showVerifyLink: boolean;
  } | null>(() => resolveQueryAuthError());

  const [loginMode, setLoginMode] = useState<'username' | 'email'>('username');
  const [identifierInput, setIdentifierInput] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [mfaCode, setMfaCode] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [mfaNotice, setMfaNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [ssoLoading, setSsoLoading] = useState<'oauth_google' | 'oauth_apple' | null>(null);

  useEffect(() => {
    setSafeTarget(resolveSafeRedirectTarget());
    setQueryAuthError(resolveQueryAuthError());
  }, []);

  const destination = safeTarget ?? '/perfil';
  const busy = submitting || ssoLoading !== null || fetchStatus === 'fetching';
  const needsSecondFactor =
    signIn.status === 'needs_second_factor' || signIn.status === 'needs_client_trust';

  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      router.replace(destination);
    }
  }, [isLoading, isAuthenticated, router, destination]);

  async function finalizeSignInSession() {
    await signIn.finalize({
      navigate: async ({ session, decorateUrl }) => {
        const targetPath = session?.currentTask ? '/configuracoes' : destination;
        const url = decorateUrl(targetPath);
        if (url.startsWith('http')) {
          window.location.assign(url);
        } else {
          router.replace(url);
        }
      },
    });
  }

  async function handlePasswordSubmit(event: FormEvent) {
    event.preventDefault();
    setLocalError(null);

    const raw = identifierInput.trim();
    if (!raw) {
      setLocalError(
        loginMode === 'username'
          ? 'Informe seu @username para entrar.'
          : 'Informe seu endereço de e-mail para entrar.',
      );
      return;
    }
    if (!password) {
      setLocalError('Informe sua senha.');
      return;
    }

    const normalizedIdentifier =
      loginMode === 'username'
        ? normalizeClaquetUsername(raw)
        : raw.toLowerCase();

    if (loginMode === 'username' && normalizedIdentifier.length < 3) {
      setLocalError('O @username deve ter pelo menos 3 caracteres.');
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await signIn.password({
        identifier: normalizedIdentifier,
        password,
      });

      if (error) {
        setLocalError(translateClerkError(error));
        return;
      }

      if (signIn.status === 'complete') {
        await finalizeSignInSession();
        return;
      }

      if (signIn.status === 'needs_second_factor' || signIn.status === 'needs_client_trust') {
        const { error: sendErr } = await signIn.mfa.sendEmailCode();
        if (sendErr) {
          setLocalError(translateClerkError(sendErr));
        }
        return;
      }

      setLocalError('Etapa adicional de verificação necessária. Tente novamente.');
    } catch (err) {
      setLocalError(translateClerkError(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifySecondFactor(event: FormEvent) {
    event.preventDefault();
    setLocalError(null);
    const cleanCode = mfaCode.trim();
    if (cleanCode.length < 6) {
      setLocalError('Digite o código de 6 dígitos enviado para o seu e-mail.');
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await signIn.mfa.verifyEmailCode({ code: cleanCode });
      if (error) {
        setLocalError(translateClerkError(error));
        return;
      }

      if (signIn.status === 'complete') {
        await finalizeSignInSession();
      }
    } catch (err) {
      setLocalError(translateClerkError(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSsoSignIn(strategy: 'oauth_google' | 'oauth_apple') {
    setLocalError(null);
    setSsoLoading(strategy);
    try {
      const { error } = await signIn.sso({
        strategy,
        redirectUrl: destination,
        redirectCallbackUrl: '/sso-callback',
      });
      if (error) {
        setLocalError(translateClerkError(error));
        setSsoLoading(null);
      }
    } catch (err) {
      setLocalError(translateClerkError(err));
      setSsoLoading(null);
    }
  }

  const hookErrorText = errors?.fields?.code
    ? translateClerkError(errors.fields.code)
    : errors?.fields?.password
      ? translateClerkError(errors.fields.password)
      : errors?.fields?.identifier
        ? translateClerkError(errors.fields.identifier)
        : errors?.global?.[0]
          ? translateClerkError(errors.global[0])
          : null;

  const authError =
    localError
      ? { title: 'Falha ao entrar', message: localError, showVerifyLink: false }
      : hookErrorText
        ? { title: 'Falha ao entrar', message: hookErrorText, showVerifyLink: false }
        : queryAuthError ??
          (sessionAuthError
            ? {
                title: 'Falha ao validar sessão',
                message: sessionAuthError,
                showVerifyLink:
                  sessionAuthError.toLowerCase().includes('verifique') ||
                  sessionAuthError.toLowerCase().includes('e-mail'),
              }
            : null);

  if (isAuthenticated && user) {
    return (
      <div className="mx-auto max-w-md py-8 sm:py-12">
        <Card className="space-y-6 p-7 sm:p-8">
          <div className="space-y-2">
            <p className="eyebrow">Sessão ativa</p>
            <h1 className="font-display text-3xl font-semibold tracking-[-0.015em] text-[var(--text)] sm:text-4xl">
              Você já está conectado
            </h1>
            <p className="text-sm leading-relaxed text-[var(--text-muted)]">
              Sessão iniciada como{' '}
              <strong className="text-[var(--text)]">
                {user.displayName?.trim() || `@${user.username}`}
              </strong>
              .
            </p>
          </div>

          <div className="flex flex-col gap-3">
            <Link
              href={destination}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[6px] bg-[var(--primary)] px-4 text-sm font-semibold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)]"
            >
              <span>Continuar para o Claquet</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex h-11 w-full touch-manipulation items-center justify-center gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-4 text-sm font-medium text-[var(--text)] transition-colors hover:border-[var(--gold)]/50"
            >
              <LogOut className="h-4 w-4 text-[var(--gold)]" aria-hidden="true" />
              <span>Sair desta conta</span>
            </button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md py-8 sm:py-12">
      <Card className="space-y-6 p-7 sm:p-8">
        <div className="space-y-2">
          <p className="eyebrow">Acesso à conta</p>
          <h1 className="font-display text-3xl font-semibold tracking-[-0.015em] text-[var(--text)] sm:text-4xl">
            Entrar no Claquet
          </h1>
          <p className="text-sm leading-relaxed text-[var(--text-muted)]">
            Acesse suas listas, avaliações em 6 baldes, séries acompanhadas e salas do Claquet Match.
          </p>
        </div>

        {authError ? (
          <div
            role="alert"
            className="space-y-2 rounded-[8px] border border-[var(--gold)]/35 bg-[var(--primary-tint)] p-4 text-xs leading-relaxed text-[var(--text)]"
          >
            <p className="font-semibold text-[var(--gold)]">{authError.title}</p>
            <p className="text-[var(--text-muted)]">{authError.message}</p>
            {authError.showVerifyLink ? (
              <Link
                href="/verificar-conta"
                className="inline-flex font-semibold text-[var(--gold)] hover:underline"
              >
                Abrir verificação por código →
              </Link>
            ) : null}
          </div>
        ) : null}

        {needsSecondFactor ? (
          <form onSubmit={(e) => void handleVerifySecondFactor(e)} className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-[8px] border border-[var(--gold)]/30 bg-[var(--bg-muted)] p-3.5 text-xs leading-relaxed text-[var(--text-muted)]">
              <MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gold)]" aria-hidden="true" />
              <span>
                Para confirmar este dispositivo, digite o código de 6 dígitos enviado para o seu
                e-mail.
              </span>
            </div>

            <Input
              label="Código de verificação (6 dígitos)"
              name="mfaCode"
              inputMode="numeric"
              maxLength={6}
              value={mfaCode}
              onChange={(e) => setMfaCode(e.target.value.replace(/\s+/g, ''))}
              placeholder="000000"
              autoComplete="one-time-code"
              required
            />

            <Button type="submit" disabled={busy} className="w-full justify-center">
              <span>{busy ? 'Confirmando...' : 'Confirmar e entrar'}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>

            <div className="flex items-center justify-between text-xs">
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setLocalError(null);
                  setMfaNotice(null);
                  const { error: resendErr } = await signIn.mfa.sendEmailCode();
                  if (resendErr) {
                    setLocalError(translateClerkError(resendErr));
                  } else {
                    setMfaNotice('Novo código de verificação enviado para o seu e-mail.');
                  }
                }}
                className="touch-manipulation font-medium text-[var(--gold)] hover:underline disabled:opacity-50"
              >
                Reenviar código
              </button>
              {mfaNotice ? (
                <span className="text-[11px] text-[var(--success-text)]">{mfaNotice}</span>
              ) : null}
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  void signIn.reset();
                  setMfaCode('');
                  setMfaNotice(null);
                  setLocalError(null);
                }}
                className="touch-manipulation text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                Voltar
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-5">
            <div
              role="tablist"
              aria-label="Método de identificação"
              className="grid grid-cols-2 gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={loginMode === 'username'}
                onClick={() => {
                  setLoginMode('username');
                  setLocalError(null);
                }}
                className={`inline-flex h-9 touch-manipulation items-center justify-center gap-1.5 rounded-[6px] text-xs font-semibold transition-colors ${
                  loginMode === 'username'
                    ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                <AtSign className="h-3.5 w-3.5" aria-hidden="true" />
                <span>@Username</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={loginMode === 'email'}
                onClick={() => {
                  setLoginMode('email');
                  setLocalError(null);
                }}
                className={`inline-flex h-9 touch-manipulation items-center justify-center gap-1.5 rounded-[6px] text-xs font-semibold transition-colors ${
                  loginMode === 'email'
                    ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                <span>E-mail</span>
              </button>
            </div>

            <form onSubmit={(e) => void handlePasswordSubmit(e)} className="space-y-4">
              <Input
                label={loginMode === 'username' ? '@Username' : 'E-mail'}
                name="identifier"
                type={loginMode === 'email' ? 'email' : 'text'}
                value={identifierInput}
                onChange={(e) => setIdentifierInput(e.target.value)}
                placeholder={loginMode === 'username' ? '@manzato' : 'seu@email.com'}
                autoComplete="username"
                hint={
                  loginMode === 'username'
                    ? 'Você pode digitar com ou sem o prefixo @.'
                    : undefined
                }
                required
              />

              <div className="relative">
                <Input
                  label="Senha"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Sua senha"
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-[34px] touch-manipulation text-[var(--text-muted)] hover:text-[var(--gold)]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              <div className="flex justify-end">
                <Link
                  href="/esqueci-senha"
                  className="text-xs font-medium text-[var(--gold)] transition-colors hover:text-[var(--text)] hover:underline"
                >
                  Esqueci minha senha
                </Link>
              </div>

              <Button type="submit" disabled={busy} className="w-full justify-center">
                <span>
                  {isLoading
                    ? 'Validando sessão...'
                    : submitting
                      ? 'Entrando...'
                      : 'Entrar no Claquet'}
                </span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </form>

            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-[var(--border-subtle)]" />
              <span className="mx-3 text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                ou continuar com
              </span>
              <div className="flex-grow border-t border-[var(--border-subtle)]" />
            </div>

            <SocialAuthButtons
              disabled={busy}
              loadingStrategy={ssoLoading}
              onSelect={(strategy) => void handleSsoSignIn(strategy)}
              actionLabelPrefix="Continuar"
            />
          </div>
        )}

        <p className="border-t border-[var(--border-subtle)] pt-4 text-center text-sm text-[var(--text-muted)]">
          Ainda não tem conta?{' '}
          <Link href="/cadastro" className="font-medium text-[var(--gold)] hover:underline">
            Criar conta
          </Link>
        </p>
      </Card>
    </div>
  );
}
