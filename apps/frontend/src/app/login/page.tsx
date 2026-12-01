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

function resolveSafeRedirectTarget(): string {
  if (typeof window === 'undefined') return '/descoberta';
  const params = new URLSearchParams(window.location.search);
  const candidate = params.get('next') ?? params.get('redirect');
  if (candidate && candidate.startsWith('/') && !candidate.startsWith('//')) {
    return candidate;
  }
  return '/descoberta';
}

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Informe um endereço de e-mail válido.');
      return;
    }
    if (!password) {
      setError('Informe sua senha.');
      return;
    }

    setIsSubmitting(true);
    try {
      await login({ email: trimmedEmail, password });
      router.push(resolveSafeRedirectTarget());
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Não foi possível entrar no momento. Tente novamente.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-md py-8 sm:py-12">
      <Card className="space-y-6 p-7 sm:p-8">
        <div className="space-y-2">
          <p className="eyebrow">Acesso à conta</p>
          <h1 className="font-display text-3xl font-semibold tracking-[-0.015em] text-[var(--text)] sm:text-4xl">
            Entrar no CineMatch
          </h1>
          <p className="text-sm leading-relaxed text-[var(--text-muted)]">
            Acesse suas listas, avaliações, sessões e preferências personalizadas.
          </p>
        </div>

        <form onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-4">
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
            autoComplete="current-password"
            placeholder="Sua senha"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={isSubmitting}
            required
          />

          <div className="flex justify-end">
            <Link
              href="/esqueci-senha"
              className="text-xs font-medium text-[var(--gold)] transition-colors hover:text-[var(--text)] hover:underline"
            >
              Esqueci minha senha
            </Link>
          </div>

          {error ? <AlertBanner variant="error" message={error} /> : null}

          <Button type="submit" fullWidth disabled={isSubmitting}>
            {isSubmitting ? 'Entrando...' : 'Entrar'}
          </Button>
        </form>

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
