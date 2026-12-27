'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { useSignIn } from '@clerk/nextjs';
import { ArrowRight, CheckCircle2, Eye, EyeOff, KeyRound, MailCheck } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { normalizeClaquetUsername, translateClerkError } from '@/lib/clerk-errors';

interface PasswordResetFlowProps {
  title: string;
  subtitle: string;
  eyebrow: string;
}

export function PasswordResetFlow({ title, subtitle, eyebrow }: PasswordResetFlowProps) {
  const router = useRouter();
  const { signIn, errors, fetchStatus } = useSignIn();

  const [step, setStep] = useState<'request' | 'reset' | 'done'>('request');
  const [identifier, setIdentifier] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const busy = submitting || fetchStatus === 'fetching';

  async function handleRequestCode(event: FormEvent) {
    event.preventDefault();
    setLocalError(null);
    const trimmed = identifier.trim();
    if (!trimmed) {
      setLocalError('Informe seu e-mail ou @username cadastrado.');
      return;
    }

    const normalizedIdentifier = trimmed.includes('@') && !trimmed.startsWith('@')
      ? trimmed.toLowerCase()
      : normalizeClaquetUsername(trimmed);

    setSubmitting(true);
    try {
      const { error: createErr } = await signIn.create({
        identifier: normalizedIdentifier,
      });
      if (createErr) {
        setLocalError(translateClerkError(createErr));
        return;
      }

      const { error: sendErr } = await signIn.resetPasswordEmailCode.sendCode();
      if (sendErr) {
        setLocalError(translateClerkError(sendErr));
        return;
      }

      setStep('reset');
    } catch (err) {
      setLocalError(translateClerkError(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitReset(event: FormEvent) {
    event.preventDefault();
    setLocalError(null);

    const cleanCode = code.trim();
    if (signIn.status !== 'needs_new_password' && cleanCode.length < 6) {
      setLocalError('Digite o código de 6 dígitos enviado para o seu e-mail.');
      return;
    }
    if (password.length < 8) {
      setLocalError('A nova senha deve ter pelo menos 8 caracteres.');
      return;
    }
    if (password !== confirmPassword) {
      setLocalError('A confirmação de senha não coincide.');
      return;
    }

    setSubmitting(true);
    try {
      if (signIn.status !== 'needs_new_password') {
        const { error: verifyErr } = await signIn.resetPasswordEmailCode.verifyCode({
          code: cleanCode,
        });
        if (verifyErr) {
          setLocalError(translateClerkError(verifyErr));
          return;
        }
      }

      const { error: submitErr } = await signIn.resetPasswordEmailCode.submitPassword({
        password,
        signOutOfOtherSessions: true,
      });
      if (submitErr) {
        setLocalError(translateClerkError(submitErr));
        return;
      }

      if (signIn.status === 'complete') {
        await signIn.finalize({
          navigate: async ({ decorateUrl }) => {
            setStep('done');
            const url = decorateUrl('/perfil');
            if (url.startsWith('http')) {
              window.location.assign(url);
            } else {
              router.replace(url);
            }
          },
        });
      } else {
        setStep('done');
      }
    } catch (err) {
      setLocalError(translateClerkError(err));
    } finally {
      setSubmitting(false);
    }
  }

  const displayError =
    localError ??
    (errors?.fields?.code
      ? translateClerkError(errors.fields.code)
      : errors?.fields?.password
        ? translateClerkError(errors.fields.password)
        : errors?.fields?.identifier
          ? translateClerkError(errors.fields.identifier)
          : errors?.global?.[0]
            ? translateClerkError(errors.global[0])
            : null);

  return (
    <div className="mx-auto max-w-md py-8 sm:py-12">
      <Card className="space-y-6 p-7 sm:p-8">
        <div className="space-y-2">
          <p className="eyebrow">{eyebrow}</p>
          <h1 className="font-display text-3xl font-semibold tracking-[-0.015em] text-[var(--text)] sm:text-4xl">
            {title}
          </h1>
          <p className="text-sm leading-relaxed text-[var(--text-muted)]">{subtitle}</p>
        </div>

        {displayError ? (
          <div
            role="alert"
            className="rounded-[8px] border border-[var(--gold)]/35 bg-[var(--primary-tint)] p-3.5 text-xs leading-relaxed text-[var(--text)]"
          >
            {displayError}
          </div>
        ) : null}

        {step === 'done' ? (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-[8px] border border-[var(--gold)]/35 bg-[var(--primary-tint)] p-4">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[var(--gold)]" aria-hidden="true" />
              <p className="text-xs leading-relaxed text-[var(--text)]">
                Senha redefinida com sucesso! Sua nova sessão foi iniciada.
              </p>
            </div>
            <Link
              href="/perfil"
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[6px] bg-[var(--primary)] px-4 text-sm font-semibold text-[var(--primary-foreground)] transition-colors hover:bg-[var(--primary-hover)]"
            >
              <span>Continuar para o Claquet</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        ) : step === 'request' ? (
          <form onSubmit={(e) => void handleRequestCode(e)} className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] p-3.5 text-xs leading-relaxed text-[var(--text-muted)]">
              <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gold)]" aria-hidden="true" />
              <span>
                Enviaremos um código de 6 dígitos para o seu e-mail principal para validar a troca
                de senha.
              </span>
            </div>

            <Input
              label="E-mail ou @username"
              name="identifier"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="seu@email.com ou @username"
              autoComplete="username"
              required
            />

            <Button type="submit" disabled={busy} className="w-full justify-center">
              <span>{busy ? 'Enviando...' : 'Enviar código de recuperação'}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </form>
        ) : (
          <form onSubmit={(e) => void handleSubmitReset(e)} className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-[8px] border border-[var(--gold)]/30 bg-[var(--bg-muted)] p-3.5 text-xs leading-relaxed text-[var(--text-muted)]">
              <MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gold)]" aria-hidden="true" />
              <span>
                Digite o código de 6 dígitos enviado para o seu e-mail e defina sua nova senha.
              </span>
            </div>

            {signIn.status !== 'needs_new_password' ? (
              <Input
                label="Código de 6 dígitos"
                name="code"
                inputMode="numeric"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\s+/g, ''))}
                placeholder="000000"
                autoComplete="one-time-code"
                required
              />
            ) : null}

            <div className="relative">
              <Input
                label="Nova senha"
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
              label="Confirmar nova senha"
              name="confirmPassword"
              type={showPassword ? 'text' : 'password'}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Repita a nova senha"
              autoComplete="new-password"
              required
            />

            <Button type="submit" disabled={busy} className="w-full justify-center">
              <span>{busy ? 'Redefinindo...' : 'Redefinir senha'}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>

            <div className="flex items-center justify-between text-xs">
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setLocalError(null);
                  try {
                    const res = await signIn.resetPasswordEmailCode.sendCode();
                    if (res?.error) {
                      setLocalError(res.error.message || 'Não foi possível reenviar o código.');
                    }
                  } catch {
                    setLocalError('Não foi possível reenviar o código. Tente novamente em instantes.');
                  }
                }}
                className="font-medium text-[var(--gold)] hover:underline disabled:opacity-50"
              >
                Reenviar código
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  void signIn.reset();
                  setStep('request');
                  setCode('');
                  setLocalError(null);
                }}
                className="text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                Alterar conta
              </button>
            </div>
          </form>
        )}

        <div className="border-t border-[var(--border-subtle)] pt-4 text-center text-sm text-[var(--text-muted)]">
          <Link href="/login" className="font-medium text-[var(--gold)] hover:underline">
            Voltar para o login
          </Link>
        </div>
      </Card>
    </div>
  );
}
