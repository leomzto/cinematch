'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { useSignUp } from '@clerk/nextjs';
import { ArrowRight, Eye, EyeOff, LogOut, MailCheck, UserCheck } from 'lucide-react';
import { SocialAuthButtons } from '@/components/auth/SocialAuthButtons';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { useAuth } from '@/context/AuthContext';
import {
  normalizeClaquetUsername,
  translateClerkError,
  validateClaquetUsername,
} from '@/lib/clerk-errors';

function splitFullName(fullName: string): { firstName?: string; lastName?: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return {};
  if (parts.length === 1) return { firstName: parts[0] };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

export default function CadastroPage() {
  const router = useRouter();
  const { user, isAuthenticated, isLoading, logout } = useAuth();
  const { signUp, errors, fetchStatus } = useSignUp();

  const [step, setStep] = useState<'form' | 'verify_email' | 'complete_oauth'>('form');
  const [displayName, setDisplayName] = useState('');
  const [usernameInput, setUsernameInput] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [verificationCode, setVerificationCode] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const [localError, setLocalError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [ssoLoading, setSsoLoading] = useState<'oauth_google' | 'oauth_apple' | null>(null);

  const busy = submitting || ssoLoading !== null || fetchStatus === 'fetching';

  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      router.replace('/perfil');
    }
  }, [isLoading, isAuthenticated, router]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (
      params.get('complete') === '1' &&
      signUp.status === 'missing_requirements' &&
      signUp.missingFields?.includes('username')
    ) {
      setStep('complete_oauth');
    } else if (
      signUp.status === 'missing_requirements' &&
      signUp.unverifiedFields?.includes('email_address') &&
      (signUp.missingFields?.length ?? 0) === 0
    ) {
      setStep('verify_email');
    }
  }, [signUp.status, signUp.missingFields, signUp.unverifiedFields]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(() => setResendCooldown((prev) => Math.max(0, prev - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  async function finalizeSignUpSession() {
    await signUp.finalize({
      navigate: async ({ session, decorateUrl }) => {
        const destination = session?.currentTask ? '/configuracoes' : '/onboarding';
        const url = decorateUrl(destination);
        if (url.startsWith('http')) {
          window.location.assign(url);
        } else {
          router.replace(url);
        }
      },
    });
  }

  async function handleSignupSubmit(event: FormEvent) {
    event.preventDefault();
    setLocalError(null);

    const { normalized, error: usernameError } = validateClaquetUsername(usernameInput);
    if (usernameError) {
      setLocalError(usernameError);
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !normalizedEmail.includes('@')) {
      setLocalError('Informe um endereço de e-mail válido.');
      return;
    }

    if (password.length < 8) {
      setLocalError('A senha deve ter pelo menos 8 caracteres.');
      return;
    }

    if (password !== confirmPassword) {
      setLocalError('A confirmação de senha não coincide.');
      return;
    }

    const { firstName, lastName } = splitFullName(displayName);

    setSubmitting(true);
    try {
      const { error } = await signUp.password({
        emailAddress: normalizedEmail,
        username: normalized,
        password,
        ...(firstName ? { firstName } : {}),
        ...(lastName ? { lastName } : {}),
      });

      if (error) {
        setLocalError(translateClerkError(error));
        return;
      }

      if (signUp.status === 'complete') {
        await finalizeSignUpSession();
        return;
      }

      if (signUp.unverifiedFields?.includes('email_address')) {
        const { error: sendErr } = await signUp.verifications.sendEmailCode();
        if (sendErr) {
          setLocalError(translateClerkError(sendErr));
          return;
        }
        setResendCooldown(30);
        setStep('verify_email');
        return;
      }

      setLocalError('Confira os requisitos restantes do cadastro e tente novamente.');
    } catch (err) {
      setLocalError(translateClerkError(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifyEmailCode(event: FormEvent) {
    event.preventDefault();
    setLocalError(null);
    const cleanCode = verificationCode.trim();
    if (cleanCode.length < 6) {
      setLocalError('Digite o código de 6 dígitos enviado para o seu e-mail.');
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await signUp.verifications.verifyEmailCode({ code: cleanCode });
      if (error) {
        setLocalError(translateClerkError(error));
        return;
      }

      if (signUp.status === 'complete') {
        await finalizeSignUpSession();
        return;
      }

      if (signUp.missingFields?.includes('username')) {
        setStep('complete_oauth');
      }
    } catch (err) {
      setLocalError(translateClerkError(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCompleteOAuthUsername(event: FormEvent) {
    event.preventDefault();
    setLocalError(null);
    const { normalized, error: usernameError } = validateClaquetUsername(usernameInput);
    if (usernameError) {
      setLocalError(usernameError);
      return;
    }

    const { firstName, lastName } = splitFullName(displayName);

    setSubmitting(true);
    try {
      const { error } = await signUp.update({
        username: normalized,
        ...(firstName ? { firstName } : {}),
        ...(lastName ? { lastName } : {}),
      });
      if (error) {
        setLocalError(translateClerkError(error));
        return;
      }

      if (signUp.status === 'complete') {
        await finalizeSignUpSession();
        return;
      }

      if (signUp.unverifiedFields?.includes('email_address')) {
        const { error: sendErr } = await signUp.verifications.sendEmailCode();
        if (sendErr) {
          setLocalError(translateClerkError(sendErr));
          return;
        }
        setResendCooldown(30);
        setStep('verify_email');
      }
    } catch (err) {
      setLocalError(translateClerkError(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSsoSignUp(strategy: 'oauth_google' | 'oauth_apple') {
    setLocalError(null);
    setSsoLoading(strategy);
    try {
      const { error } = await signUp.sso({
        strategy,
        redirectUrl: '/onboarding',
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

  const normalizedPreview = normalizeClaquetUsername(usernameInput);
  const displayError =
    localError ??
    (errors?.fields?.code
      ? translateClerkError(errors.fields.code)
      : errors?.fields?.username
        ? translateClerkError(errors.fields.username)
        : errors?.fields?.emailAddress
          ? translateClerkError(errors.fields.emailAddress)
          : errors?.fields?.password
            ? translateClerkError(errors.fields.password)
            : errors?.global?.[0]
              ? translateClerkError(errors.global[0])
              : null);

  if (isAuthenticated && user) {
    return (
      <div className="mx-auto max-w-md py-8 sm:py-12">
        <Card className="space-y-6 p-7 sm:p-8">
          <div className="space-y-2">
            <p className="eyebrow">Conta conectada</p>
            <h1 className="font-display text-3xl font-semibold tracking-[-0.015em] text-[var(--text)] sm:text-4xl">
              Você já possui uma sessão ativa
            </h1>
            <p className="text-sm leading-relaxed text-[var(--text-muted)]">
              Conectado como{' '}
              <strong className="text-[var(--text)]">
                {user.displayName?.trim() || `@${user.username}`}
              </strong>
              .
            </p>
          </div>

          <div className="flex flex-col gap-3">
            <Link
              href="/perfil"
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[6px] bg-[var(--primary)] px-4 text-sm font-semibold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)]"
            >
              <span>Ir para meu perfil</span>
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
          <p className="eyebrow">
            {step === 'verify_email'
              ? 'Verificação por código'
              : step === 'complete_oauth'
                ? 'Último passo'
                : 'Nova conta'}
          </p>
          <h1 className="font-display text-3xl font-semibold tracking-[-0.015em] text-[var(--text)] sm:text-4xl">
            {step === 'verify_email'
              ? 'Confirmar seu e-mail'
              : step === 'complete_oauth'
                ? 'Escolha seu @username'
                : 'Criar conta no Claquet'}
          </h1>
          <p className="text-sm leading-relaxed text-[var(--text-muted)]">
            {step === 'verify_email'
              ? 'Digite o código de 6 dígitos enviado para concluir a criação da sua conta.'
              : step === 'complete_oauth'
                ? 'Defina seu identificador público único no formato @username para concluir o cadastro.'
                : 'Crie sua conta com @username, e-mail verificado por código, Google ou Apple.'}
          </p>
        </div>

        {displayError ? (
          <div
            role="alert"
            className="rounded-[8px] border border-[var(--gold)]/35 bg-[var(--primary-tint)] p-3.5 text-xs leading-relaxed text-[var(--text)]"
          >
            {displayError}
          </div>
        ) : null}

        {step === 'verify_email' ? (
          <form onSubmit={(e) => void handleVerifyEmailCode(e)} className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-[8px] border border-[var(--gold)]/30 bg-[var(--bg-muted)] p-3.5 text-xs leading-relaxed text-[var(--text-muted)]">
              <MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gold)]" aria-hidden="true" />
              <span>
                Enviamos um código de 6 dígitos para{' '}
                <strong className="text-[var(--text)]">{email || signUp.emailAddress}</strong>.
              </span>
            </div>

            <Input
              label="Código de 6 dígitos"
              name="verificationCode"
              inputMode="numeric"
              maxLength={6}
              value={verificationCode}
              onChange={(e) => setVerificationCode(e.target.value.replace(/\s+/g, ''))}
              placeholder="000000"
              autoComplete="one-time-code"
              required
            />

            <Button type="submit" disabled={busy} className="w-full justify-center">
              <span>{busy ? 'Verificando...' : 'Verificar código e concluir'}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>

            <div className="flex items-center justify-between text-xs">
              <button
                type="button"
                disabled={busy || resendCooldown > 0}
                onClick={async () => {
                  setLocalError(null);
                  const { error } = await signUp.verifications.sendEmailCode();
                  if (error) {
                    setLocalError(translateClerkError(error));
                  } else {
                    setResendCooldown(30);
                  }
                }}
                className="touch-manipulation font-medium text-[var(--gold)] hover:underline disabled:opacity-50"
              >
                {resendCooldown > 0 ? `Reenviar em ${resendCooldown}s` : 'Reenviar código'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  void signUp.reset();
                  setStep('form');
                  setVerificationCode('');
                  setLocalError(null);
                }}
                className="touch-manipulation text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                Alterar dados
              </button>
            </div>
          </form>
        ) : step === 'complete_oauth' ? (
          <form onSubmit={(e) => void handleCompleteOAuthUsername(e)} className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] p-3.5 text-xs leading-relaxed text-[var(--text-muted)]">
              <UserCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gold)]" aria-hidden="true" />
              <span>
                Sua conta social foi validada. Agora escolha um{' '}
                <strong className="text-[var(--text)]">@username</strong> público para o Claquet.
              </span>
            </div>

            <Input
              label="@Username"
              name="username"
              value={usernameInput}
              onChange={(e) => setUsernameInput(e.target.value)}
              placeholder="@seu_username"
              hint={
                normalizedPreview
                  ? `Identificador público: @${normalizedPreview}`
                  : '3 a 24 caracteres: letras, números e underline (_).'
              }
              required
            />

            <Button type="submit" disabled={busy} className="w-full justify-center">
              <span>{busy ? 'Concluindo...' : 'Concluir cadastro'}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </form>
        ) : (
          <div className="space-y-5">
            <SocialAuthButtons
              disabled={busy}
              loadingStrategy={ssoLoading}
              onSelect={(strategy) => void handleSsoSignUp(strategy)}
              actionLabelPrefix="Cadastrar"
            />

            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-[var(--border-subtle)]" />
              <span className="mx-3 text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                ou criar com e-mail e senha
              </span>
              <div className="flex-grow border-t border-[var(--border-subtle)]" />
            </div>

            <form onSubmit={(e) => void handleSignupSubmit(e)} className="space-y-4">
              <Input
                label="Nome de exibição"
                name="displayName"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Como você quer aparecer no Claquet"
                autoComplete="name"
              />

              <Input
                label="@Username"
                name="username"
                value={usernameInput}
                onChange={(e) => setUsernameInput(e.target.value)}
                placeholder="@seu_username"
                autoComplete="username"
                hint={
                  normalizedPreview
                    ? `Seu perfil público será @${normalizedPreview}`
                    : 'Entre 3 e 24 caracteres (letras, números e _).'
                }
                required
              />

              <Input
                label="E-mail"
                name="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="seu@email.com"
                autoComplete="email"
                required
              />

              <div className="relative">
                <Input
                  label="Senha"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo de 8 caracteres"
                  autoComplete="new-password"
                  required
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-[34px] text-[var(--text-muted)] hover:text-[var(--gold)]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              <Input
                label="Confirmar senha"
                name="confirmPassword"
                type={showPassword ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repita sua senha"
                autoComplete="new-password"
                required
              />

              <div id="clerk-captcha" />

              <Button type="submit" disabled={busy} className="w-full justify-center">
                <span>{submitting ? 'Criando conta...' : 'Criar conta'}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </form>
          </div>
        )}

        <p className="border-t border-[var(--border-subtle)] pt-4 text-center text-sm text-[var(--text-muted)]">
          Já possui conta?{' '}
          <Link href="/login" className="font-medium text-[var(--gold)] hover:underline">
            Entrar
          </Link>
        </p>
      </Card>
    </div>
  );
}
