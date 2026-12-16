'use client';

import { PasswordResetFlow } from '@/components/auth/PasswordResetFlow';

export default function EsqueciSenhaPage() {
  return (
    <PasswordResetFlow
      eyebrow="Recuperação de acesso"
      title="Esqueci minha senha"
      subtitle="Receba um código de verificação de 6 dígitos por e-mail para redefinir sua senha com segurança."
    />
  );
}
