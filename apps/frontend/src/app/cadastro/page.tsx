'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useState } from 'react';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { useAuth } from '@/context/AuthContext';
import { ApiError } from '@/lib/api';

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
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    const trimmedName = displayName.trim();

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
