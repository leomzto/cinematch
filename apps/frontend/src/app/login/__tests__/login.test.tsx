import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import LoginPage from '../page';

const replaceMock = vi.fn();
const logoutMock = vi.fn();
const passwordMock = vi.fn();
const ssoMock = vi.fn();
const finalizeMock = vi.fn();
const mfaSendEmailCodeMock = vi.fn();
const mfaVerifyEmailCodeMock = vi.fn();
const resetMock = vi.fn();

let mockSignInStatus = 'needs_identifier';
let mockIsAuthenticated = false;
let mockIsLoading = false;
let mockAuthError: string | null = null;
let mockUser: { id: string; email: string; username: string; displayName?: string | null } | null = null;

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: replaceMock, push: vi.fn() }),
}));

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: mockUser,
    isAuthenticated: mockIsAuthenticated,
    isLoading: mockIsLoading,
    authError: mockAuthError,
    logout: logoutMock,
  }),
}));

vi.mock('@clerk/nextjs', () => ({
  useSignIn: () => ({
    fetchStatus: 'idle',
    errors: { fields: {}, global: null, raw: null },
    signIn: {
      get status() {
        return mockSignInStatus;
      },
      password: passwordMock,
      sso: ssoMock,
      finalize: finalizeMock,
      reset: resetMock,
      mfa: {
        sendEmailCode: mfaSendEmailCodeMock,
        verifyEmailCode: mfaVerifyEmailCodeMock,
      },
    },
  }),
}));

describe('LoginPage (Clerk Golden-Amber Custom Flow)', () => {
  beforeEach(() => {
    replaceMock.mockReset();
    logoutMock.mockReset();
    passwordMock.mockReset();
    ssoMock.mockReset();
    finalizeMock.mockReset();
    mfaSendEmailCodeMock.mockReset();
    mfaVerifyEmailCodeMock.mockReset();
    resetMock.mockReset();

    mockSignInStatus = 'needs_identifier';
    mockIsAuthenticated = false;
    mockIsLoading = false;
    mockAuthError = null;
    mockUser = null;
    window.history.pushState({}, '', '/login');
  });

  it('oferece alternância inline @Username / E-mail, normaliza @manzato e aciona signIn.password + finalize', async () => {
    passwordMock.mockImplementation(async () => {
      mockSignInStatus = 'complete';
      return { error: null };
    });
    finalizeMock.mockImplementation(async ({ navigate }) => {
      await navigate({ session: null, decorateUrl: (u: string) => u });
      return { error: null };
    });

    render(<LoginPage />);

    expect(screen.getByRole('heading', { name: 'Entrar no CineMatch' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '@Username' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: /Continuar com Google/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Continuar com Apple/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Esqueci minha senha' })).toHaveAttribute(
      'href',
      '/esqueci-senha',
    );
    expect(screen.getByRole('link', { name: 'Criar conta' })).toHaveAttribute('href', '/cadastro');

    fireEvent.change(screen.getByLabelText('@Username'), { target: { value: '  @Manzato ' } });
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'SenhaForte123' } });
    fireEvent.click(screen.getByRole('button', { name: /Entrar no CineMatch/i }));

    await waitFor(() => {
      expect(passwordMock).toHaveBeenCalledWith({
        identifier: 'manzato',
        password: 'SenhaForte123',
      });
    });
    await waitFor(() => {
      expect(finalizeMock).toHaveBeenCalledTimes(1);
      expect(replaceMock).toHaveBeenCalledWith('/perfil');
    });
  });

  it('permite alternar para E-mail na mesma tela e acionar Google / Apple SSO', async () => {
    ssoMock.mockResolvedValue({ error: null });

    const { unmount } = render(<LoginPage />);

    fireEvent.click(screen.getByRole('tab', { name: 'E-mail' }));
    expect(screen.getByLabelText('E-mail')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Continuar com Google/i }));
    await waitFor(() => {
      expect(ssoMock).toHaveBeenCalledWith({
        strategy: 'oauth_google',
        redirectUrl: '/perfil',
        redirectCallbackUrl: '/sso-callback',
      });
    });
    unmount();

    render(<LoginPage />);
    fireEvent.click(screen.getByRole('button', { name: /Continuar com Apple/i }));
    await waitFor(() => {
      expect(ssoMock).toHaveBeenCalledWith({
        strategy: 'oauth_apple',
        redirectUrl: '/perfil',
        redirectCallbackUrl: '/sso-callback',
      });
    });
  });

  it('trata Device Trust (needs_client_trust) com código por e-mail e exibe erros sem travar', async () => {
    passwordMock.mockImplementation(async () => {
      mockSignInStatus = 'needs_client_trust';
      return { error: null };
    });
    mfaSendEmailCodeMock.mockResolvedValue({ error: null });

    const { rerender } = render(<LoginPage />);

    fireEvent.change(screen.getByLabelText('@Username'), { target: { value: 'manzato' } });
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'SenhaForte123' } });
    fireEvent.click(screen.getByRole('button', { name: /Entrar no CineMatch/i }));

    await waitFor(() => {
      expect(mfaSendEmailCodeMock).toHaveBeenCalledTimes(1);
    });

    rerender(<LoginPage />);
    expect(screen.getByLabelText(/Código de verificação/i)).toBeInTheDocument();

    mockAuthError = 'Falha externa na sessão';
    mockSignInStatus = 'needs_identifier';
    rerender(<LoginPage />);
    expect(screen.getByRole('alert')).toHaveTextContent('Falha externa na sessão');
  });

  it('exibe sessão ativa com botão de sair quando autenticado', async () => {
    mockIsAuthenticated = true;
    mockUser = {
      id: 'u1',
      email: 'cine@match.dev',
      username: 'cinefilo',
      displayName: 'Cinéfilo',
    };

    render(<LoginPage />);

    expect(screen.getByRole('heading', { name: 'Você já está conectado' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Sair desta conta/i }));
    expect(logoutMock).toHaveBeenCalledTimes(1);

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/perfil');
    });
  });
});
