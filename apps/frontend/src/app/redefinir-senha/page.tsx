'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { FormEvent, Suspense, useEffect, useState } from 'react';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { ApiError, resetPassword } from '@/lib/api';

function RedefinirSenhaForm() {
  const searchParams = useSearchParams();
  const initialToken = searchParams.get('token') ?? '';

  const [token, setToken] = useState(initialToken);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const queryToken = searchParams.get('token');
    if (queryToken) {
      setToken(queryToken);
    }
  }, [searchParams]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    const trimmedToken = token.trim();
    if (!trimmedToken) {
      setError('Informe o token de redefinição recebido.');
      return;
    }
    if (newPassword.length < 8) {
      setError('A nova senha deve ter pelo menos 8 caracteres.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('As senhas informadas não conferem.');
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await resetPassword({ token: trimmedToken, newPassword });
      setSuccess(
        response?.message ??
          'Senha redefinida com sucesso! Suas sessões anteriores foram encerradas. Agora você pode entrar com a nova senha.',
      );
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Não foi possível redefinir a senha. Verifique se o token ainda é válido.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Card className="space-y-6 p-7 sm:p-8">
      <div className="space-y-2">
        <p className="eyebrow">Nova senha</p>
        <h1 className="font-display text-3xl font-semibold tracking-[-0.015em] text-[var(--text)] sm:text-4xl">
          Redefinir senha
        </h1>
        <p className="text-sm leading-relaxed text-[var(--text-muted)]">
          Informe o token de recuperação e defina uma nova senha para sua conta.
        </p>
      </div>

      <form onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-4">
        <Input
          label="Token de redefinição"
          name="token"
          type="text"
          placeholder="Cole o token recebido"
          value={token}
          onChange={(event) => setToken(event.target.value)}
          disabled={isSubmitting}
          required
        />
        <PasswordInput
          label="Nova senha"
          name="newPassword"
          autoComplete="new-password"
          placeholder="Mínimo de 8 caracteres"
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
          disabled={isSubmitting}
          required
        />
        <PasswordInput
          label="Confirmar nova senha"
          name="confirmPassword"
          autoComplete="new-password"
          placeholder="Repita a nova senha"
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
          disabled={isSubmitting}
          required
        />

        {error ? <AlertBanner variant="error" message={error} /> : null}
        {success ? <AlertBanner variant="success" message={success} /> : null}

        <Button type="submit" fullWidth disabled={isSubmitting}>
          {isSubmitting ? 'Redefinindo...' : 'Salvar nova senha'}
        </Button>
      </form>

      <div className="border-t border-[var(--border-subtle)] pt-4 text-center text-sm text-[var(--text-muted)]">
        <Link href="/login" className="font-medium text-[var(--gold)] hover:underline">
          Ir para Entrar
        </Link>
      </div>
    </Card>
  );
}

export default function RedefinirSenhaPage() {
  return (
    <div className="mx-auto max-w-md py-8 sm:py-12">
      <Suspense
        fallback={
          <Card>
            <p className="text-sm text-[var(--text-muted)]">Carregando formulário...</p>
          </Card>
        }
      >
        <RedefinirSenhaForm />
      </Suspense>
    </div>
  );
}
