import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from '../AuthContext';

const useAuthMock = vi.fn();
const useUserMock = vi.fn();
const signOutMock = vi.fn();
const getMeMock = vi.fn();
const getSettingsMock = vi.fn();
const setAccessTokenProviderMock = vi.fn();

vi.mock('@clerk/nextjs', () => ({
  useAuth: () => useAuthMock(),
  useUser: () => useUserMock(),
  useClerk: () => ({ signOut: signOutMock }),
}));

vi.mock('@/lib/api', () => ({
  clearAccessTokenCache: vi.fn(),
  deleteMe: vi.fn(),
  getMe: () => getMeMock(),
  getSettings: () => getSettingsMock(),
  setAccessTokenProvider: (...args: unknown[]) => setAccessTokenProviderMock(...args),
  updateMe: vi.fn(),
}));

function SessionProbe() {
  const { isLoading, isAuthenticated, user, authError, logout } = useAuth();
  return (
    <div>
      <span data-testid="loading">{String(isLoading)}</span>
      <span data-testid="authenticated">{String(isAuthenticated)}</span>
      <span data-testid="user-email">{user?.email ?? ''}</span>
      <span data-testid="auth-error">{authError ?? ''}</span>
      <button type="button" onClick={() => void logout()}>
        Sair
      </button>
    </div>
  );
}

describe('AuthContext (sessão Clerk e falhas explícitas)', () => {
  beforeEach(() => {
    useAuthMock.mockReset();
    useUserMock.mockReset();
    signOutMock.mockReset();
    getMeMock.mockReset();
    getSettingsMock.mockReset();
    setAccessTokenProviderMock.mockReset();
  });

  it('encerra isLoading como false rapidamente quando não há usuário autenticado', async () => {
    useAuthMock.mockReturnValue({
      isLoaded: true,
      isSignedIn: false,
      userId: null,
      getToken: vi.fn(),
    });
    useUserMock.mockReturnValue({ user: null });

    render(
      <AuthProvider>
        <SessionProbe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('false');
    });
    expect(screen.getByTestId('authenticated')).toHaveTextContent('false');
    expect(screen.getByTestId('auth-error')).toHaveTextContent('');
    expect(getMeMock).not.toHaveBeenCalled();
  });

  it('não trava em loading infinito e expõe authError quando getMe falha', async () => {
    useAuthMock.mockReturnValue({
      isLoaded: true,
      isSignedIn: true,
      userId: 'user_clerk_err',
      getToken: vi.fn().mockResolvedValue('clerk-jwt'),
    });
    useUserMock.mockReturnValue({
      user: { id: 'user_clerk_err' },
    });
    getMeMock.mockRejectedValue(
      new Error('Já existe uma conta CineMatch com este e-mail aguardando vínculo seguro.'),
    );
    getSettingsMock.mockResolvedValue(null);

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    render(
      <AuthProvider>
        <SessionProbe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('false');
    });
    expect(screen.getByTestId('authenticated')).toHaveTextContent('false');
    expect(screen.getByTestId('auth-error')).toHaveTextContent(
      'Já existe uma conta CineMatch com este e-mail aguardando vínculo seguro.',
    );

    consoleSpy.mockRestore();
  });

  it('hidrata sessão, registra tokenProvider do Clerk e aciona signOut no logout', async () => {
    useAuthMock.mockReturnValue({
      isLoaded: true,
      isSignedIn: true,
      userId: 'user_clerk_ok',
      getToken: vi.fn().mockResolvedValue('clerk-jwt-ok'),
    });
    useUserMock.mockReturnValue({
      user: { id: 'user_clerk_ok' },
    });
    getMeMock.mockResolvedValue({
      id: 'uuid-1',
      email: 'ok@cinematch.dev',
      username: 'cine_ok',
      clerkUserId: 'user_clerk_ok',
      displayName: 'Cine OK',
      timeZone: 'America/Sao_Paulo',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    getSettingsMock.mockResolvedValue({ theme: 'DARK' });
    signOutMock.mockResolvedValue(undefined);

    render(
      <AuthProvider>
        <SessionProbe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('authenticated')).toHaveTextContent('true');
    });
    expect(screen.getByTestId('loading')).toHaveTextContent('false');
    expect(screen.getByTestId('user-email')).toHaveTextContent('ok@cinematch.dev');
    expect(setAccessTokenProviderMock).toHaveBeenCalledWith(expect.any(Function));

    fireEvent.click(screen.getByRole('button', { name: 'Sair' }));
    await waitFor(() => {
      expect(signOutMock).toHaveBeenCalledWith({ redirectUrl: '/' });
    });
  });
});
