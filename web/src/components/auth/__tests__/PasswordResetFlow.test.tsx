import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PasswordResetFlow } from '../PasswordResetFlow';

const replaceMock = vi.fn();
const createMock = vi.fn();
const sendCodeMock = vi.fn();
const verifyCodeMock = vi.fn();
const submitPasswordMock = vi.fn();
const finalizeMock = vi.fn();
const resetMock = vi.fn();

let mockStatus = 'needs_identifier';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: replaceMock, push: vi.fn() }),
}));

vi.mock('@clerk/nextjs', () => ({
  useSignIn: () => ({
    fetchStatus: 'idle',
    errors: { fields: {}, global: null, raw: null },
    signIn: {
      get status() {
        return mockStatus;
      },
      create: createMock,
      resetPasswordEmailCode: {
        sendCode: sendCodeMock,
        verifyCode: verifyCodeMock,
        submitPassword: submitPasswordMock,
      },
      finalize: finalizeMock,
      reset: resetMock,
    },
  }),
}));

describe('PasswordResetFlow (Clerk Código + Nova Senha Golden-Amber)', () => {
  beforeEach(() => {
    replaceMock.mockReset();
    createMock.mockReset();
    sendCodeMock.mockReset();
    verifyCodeMock.mockReset();
    submitPasswordMock.mockReset();
    finalizeMock.mockReset();
    resetMock.mockReset();
    mockStatus = 'needs_identifier';
  });

  it('envia código para @username normalizado, verifica 6 dígitos, redefine senha e finaliza sessão', async () => {
    createMock.mockResolvedValue({ error: null });
    sendCodeMock.mockResolvedValue({ error: null });
    verifyCodeMock.mockImplementation(async () => {
      mockStatus = 'needs_new_password';
      return { error: null };
    });
    submitPasswordMock.mockImplementation(async () => {
      mockStatus = 'complete';
      return { error: null };
    });
    finalizeMock.mockImplementation(async ({ navigate }) => {
      await navigate({ session: null, decorateUrl: (u: string) => u });
      return { error: null };
    });

    render(
      <PasswordResetFlow
        eyebrow="Recuperação"
        title="Redefinir senha"
        subtitle="Subtítulo"
      />,
    );

    fireEvent.change(screen.getByLabelText('E-mail ou @username'), {
      target: { value: '@Manzato' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Enviar código de recuperação/i }));

    await waitFor(() => {
      expect(createMock).toHaveBeenCalledWith({ identifier: 'manzato' });
      expect(sendCodeMock).toHaveBeenCalledTimes(1);
    });

    const codeInput = await screen.findByLabelText('Código de 6 dígitos');
    fireEvent.change(codeInput, { target: { value: '123456' } });
    fireEvent.change(screen.getByLabelText('Nova senha'), {
      target: { value: 'NovaSenha123' },
    });
    fireEvent.change(screen.getByLabelText('Confirmar nova senha'), {
      target: { value: 'NovaSenha123' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Redefinir senha' }));

    await waitFor(() => {
      expect(verifyCodeMock).toHaveBeenCalledWith({ code: '123456' });
      expect(submitPasswordMock).toHaveBeenCalledWith({
        password: 'NovaSenha123',
        signOutOfOtherSessions: true,
      });
      expect(finalizeMock).toHaveBeenCalledTimes(1);
      expect(replaceMock).toHaveBeenCalledWith('/perfil');
    });
  });
});
