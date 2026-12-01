'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { ApiError, changePassword } from '@/lib/api';

export interface ChangePasswordModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export function ChangePasswordModal({ open, onClose, onSuccess }: ChangePasswordModalProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setError(null);
      setSuccess(null);
    }
  }, [open]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    if (!currentPassword.trim()) {
      setError('Informe sua senha atual.');
      return;
    }
    if (newPassword.length < 8) {
      setError('A nova senha deve ter pelo menos 8 caracteres.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('A confirmação da nova senha não confere.');
      return;
    }

    setSubmitting(true);
    try {
      await changePassword({
        currentPassword,
        newPassword,
        confirmPassword: confirmNewPassword,
      });
      setSuccess('Senha alterada com sucesso.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      onSuccess?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível alterar sua senha.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Alterar senha"
      description="Atualize a senha da sua conta mantendo esta sessão ativa."
      maxWidthClass="max-w-md"
    >
      <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
        <PasswordInput
          label="Senha atual"
          name="modal-currentPassword"
          autoComplete="current-password"
          value={currentPassword}
          onChange={(event) => setCurrentPassword(event.target.value)}
          disabled={submitting}
          required
        />
        <PasswordInput
          label="Nova senha"
          name="modal-newPassword"
          autoComplete="new-password"
          hint="Mínimo de 8 caracteres."
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
          disabled={submitting}
          required
        />
        <PasswordInput
          label="Confirmar nova senha"
          name="modal-confirmNewPassword"
          autoComplete="new-password"
          value={confirmNewPassword}
          onChange={(event) => setConfirmNewPassword(event.target.value)}
          disabled={submitting}
          required
        />

        {error ? <AlertBanner variant="error" message={error} /> : null}
        {success ? <AlertBanner variant="success" message={success} /> : null}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={submitting}>
            Fechar
          </Button>
          <Button type="submit" disabled={submitting}>
            {submitting ? 'Alterando...' : 'Salvar nova senha'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
