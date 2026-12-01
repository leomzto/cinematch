'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useEffect, useState } from 'react';
import { Check, Loader2, X } from 'lucide-react';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { useAuth } from '@/context/AuthContext';
import { ApiError, checkUsernameAvailability } from '@/lib/api';

const USERNAME_REGEX = /^[a-z0-9_]{3,24}$/;

function normalizeUsernameInput(raw: string): string {
  return raw.replace(/^@+/, '').replace(/\s+/g, '').toLowerCase();
}

function detectBrowserTimeZone(): string | undefined {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz && tz.trim().length > 0 ? tz.trim() : undefined;
  } catch {
    return undefined;
  }
}

export default function CadastroPage() {
  const router = useRouter();
  const { register } = useAuth();
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<
    'idle' | 'invalid' | 'checking' | 'available' | 'taken'
  >('idle');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const clean = normalizeUsernameInput(username);
    if (!clean) {
      setUsernameStatus('idle');
      return;
    }
    if (!USERNAME_REGEX.test(clean)) {
      setUsernameStatus('invalid');
      return;
    }
    if (typeof checkUsernameAvailability !== 'function') {
      setUsernameStatus('idle');
      return;
    }
    let cancelled = false;
    setUsernameStatus('checking');
    const timer = window.setTimeout(async () => {
      try {
        const res = await checkUsernameAvailability(clean);
        if (!cancelled) {
          setUsernameStatus(res.available ? 'available' : 'taken');
        }
      } catch {
        if (!cancelled) setUsernameStatus('idle');
      }
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [username]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    const trimmedName = displayName.trim();
    const cleanUsername = normalizeUsernameInput(username);

    if (!USERNAME_REGEX.test(cleanUsername)) {
      setError(
        'Informe um @username válido (3 a 24 caracteres usando apenas letras, números e underline).',
      );
      return;
    }
    if (usernameStatus === 'taken') {
      setError('Este @username já está em uso. Escolha outro identificador.');
      return;
    }
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Informe um endereço de e-mail válido.');
      return;
    }
    if (password.length < 8) {
      setError('A senha deve ter pelo menos 8 caracteres.');
      return;
    }
    if (password !== confirmPassword) {
      setError('As senhas informadas não conferem.');
      return;
    }

    setIsSubmitting(true);
    try {
      const detectedTimeZone = detectBrowserTimeZone();
      await register({
        email: trimmedEmail,
        username: cleanUsername,
        password,
        displayName: trimmedName.length > 0 ? trimmedName : undefined,
        ...(detectedTimeZone ? { timeZone: detectedTimeZone } : {}),
      });
      router.push('/onboarding');
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Não foi possível criar a conta no momento. Tente novamente.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-md py-8 sm:py-12">
      <Card className="space-y-6 p-7 sm:p-8">
        <div className="space-y-2">
          <p className="eyebrow">Nova conta</p>
          <h1 className="font-display text-3xl font-semibold tracking-[-0.015em] text-[var(--text)] sm:text-4xl">
            Criar conta no CineMatch
          </h1>
          <p className="text-sm leading-relaxed text-[var(--text-muted)]">
            Comece a descobrir filmes e séries e acompanhar seu histórico pessoal.
          </p>
        </div>

        <form onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-4">
          <Input
            label="Nome de exibição"
            name="displayName"
            type="text"
            autoComplete="name"
            placeholder="Como você quer ser chamado"
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            disabled={isSubmitting}
          />
          <div className="space-y-1.5">
            <label htmlFor="username" className="block text-[13px] font-medium text-[var(--text)]">
              @username
            </label>
            <div className="relative flex items-center">
              <span className="pointer-events-none absolute left-3.5 text-sm font-semibold text-[var(--gold)]">
                @
              </span>
              <input
                id="username"
                name="username"
                type="text"
                autoComplete="username"
                placeholder="ex: cinefilo_sp"
                value={username}
                onChange={(event) => setUsername(normalizeUsernameInput(event.target.value))}
                disabled={isSubmitting}
                required
                className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] py-2.5 pl-8 pr-9 text-[13px] text-[var(--text)] placeholder:text-[var(--text-muted)]/80 transition-colors focus:border-[var(--gold)]/70 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
              />
              {usernameStatus === 'checking' ? (
                <Loader2 className="absolute right-3 h-4 w-4 animate-spin text-[var(--text-muted)]" />
              ) : usernameStatus === 'available' ? (
                <Check className="absolute right-3 h-4 w-4 text-emerald-400" />
              ) : usernameStatus === 'taken' || usernameStatus === 'invalid' ? (
                <X className="absolute right-3 h-4 w-4 text-[var(--danger-text)]" />
              ) : null}
            </div>
            {usernameStatus === 'available' ? (
              <p className="text-xs text-emerald-400">@{normalizeUsernameInput(username)} está disponível.</p>
            ) : usernameStatus === 'taken' ? (
              <p className="text-xs text-[var(--danger-text)]">Este @username já está em uso.</p>
            ) : usernameStatus === 'invalid' ? (
              <p className="text-xs text-[var(--danger-text)]">
                Use de 3 a 24 caracteres (letras, números e underline).
              </p>
            ) : (
              <p className="text-xs text-[var(--text-muted)]">
                Identificador único exibido no seu perfil (letras, números e _).
              </p>
            )}
          </div>
          <Input
            label="E-mail"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="voce@exemplo.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            disabled={isSubmitting}
            required
          />
          <PasswordInput
            label="Senha"
            name="password"
            autoComplete="new-password"
            placeholder="Crie uma senha forte"
            hint="Mínimo de 8 caracteres."
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={isSubmitting}
            required
          />
          <PasswordInput
            label="Confirmar senha"
            name="confirmPassword"
            autoComplete="new-password"
            placeholder="Repita a senha"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            disabled={isSubmitting}
            required
          />

          {error ? <AlertBanner variant="error" message={error} /> : null}

          <Button type="submit" fullWidth disabled={isSubmitting}>
            {isSubmitting ? 'Criando conta...' : 'Criar conta'}
          </Button>
        </form>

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
