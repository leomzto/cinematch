'use client';

import Link from 'next/link';
import { FormEvent, useState } from 'react';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { ApiError, forgotPassword } from '@/lib/api';

export default function EsqueciSenhaPage() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Informe um endereço de e-mail válido.');
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await forgotPassword(trimmedEmail);
      setSuccess(
        response?.message ??
          'Se o e-mail estiver cadastrado, enviaremos instruções para redefinir sua senha.',
      );
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Não foi possível solicitar a recuperação de senha. Tente novamente.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-md py-8 sm:py-12">
      <Card className="space-y-6 p-7 sm:p-8">
        <div className="space-y-2">
          <p className="eyebrow">Recuperação de acesso</p>
          <h1 className="font-display text-3xl font-semibold tracking-[-0.015em] text-[var(--text)] sm:text-4xl">
            Esqueci minha senha
          </h1>
          <p className="text-sm leading-relaxed text-[var(--text-muted)]">
            Informe seu e-mail cadastrado para receber o token de redefinição de senha.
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

          {error ? <AlertBanner variant="error" message={error} /> : null}
          {success ? <AlertBanner variant="success" message={success} /> : null}

          <Button type="submit" fullWidth disabled={isSubmitting}>
            {isSubmitting ? 'Enviando...' : 'Solicitar redefinição'}
          </Button>
        </form>

        <div className="flex flex-col gap-2 border-t border-[var(--border-subtle)] pt-4 text-center text-sm text-[var(--text-muted)]">
          <Link href="/redefinir-senha" className="font-medium text-[var(--gold)] hover:underline">
            Já tenho um token de redefinição
          </Link>
          <Link href="/login" className="hover:text-[var(--text)] hover:underline">
            Voltar para Entrar
          </Link>
        </div>
      </Card>
    </div>
  );
}
