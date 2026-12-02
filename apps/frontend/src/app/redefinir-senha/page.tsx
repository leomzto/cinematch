'use client';

import { PasswordResetFlow } from '@/components/auth/PasswordResetFlow';

export default function RedefinirSenhaPage() {
  return (
    <PasswordResetFlow
      eyebrow="Segurança da conta"
      title="Redefinir senha"
      subtitle="Informe seu e-mail ou @username, valide o código de 6 dígitos recebido e escolha uma nova senha."
    />
  );
}
