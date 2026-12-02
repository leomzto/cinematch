import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import VerificarContaPage from '../page';

const refreshSessionMock = vi.fn().mockResolvedValue(undefined);
let mockIsAuthenticated = false;
let mockIsLoading = false;
let mockUser: { id: string; email: string; emailVerified?: boolean } | null = null;

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: mockUser,
    isAuthenticated: mockIsAuthenticated,
    isLoading: mockIsLoading,
    refreshSession: refreshSessionMock,
  }),
}));

describe('VerificarContaPage (Clerk)', () => {
  beforeEach(() => {
    refreshSessionMock.mockClear();
    mockIsAuthenticated = false;
    mockIsLoading = false;
    mockUser = null;
  });

  it('renderiza orientações de verificação por código para visitante em fluxo próprio', () => {
    render(<VerificarContaPage />);

    expect(screen.getByRole('heading', { name: 'Verificar conta por código' })).toBeInTheDocument();
    const loginLink = screen.getByRole('link', { name: /Ir para a tela de login/i });
    expect(loginLink).toHaveAttribute('href', '/login');
    expect(screen.queryByText(/Authorize App/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Atualizar status/i })).not.toBeInTheDocument();
  });

  it('exibe revalidação e atalho de configurações quando autenticado sem e-mail verificado', async () => {
    mockIsAuthenticated = true;
    mockUser = { id: 'u1', email: 'pendente@cinematch.dev', emailVerified: false };

    render(<VerificarContaPage />);

    const cfgLink = screen.getByRole('link', {
      name: /Gerenciar verificação nas configurações/i,
    });
    expect(cfgLink).toHaveAttribute('href', '/configuracoes');

    const refreshBtn = screen.getByRole('button', { name: /Atualizar status de verificação/i });
    fireEvent.click(refreshBtn);

    await waitFor(() => {
      expect(refreshSessionMock).toHaveBeenCalledTimes(1);
    });
  });

  it('confirma conta verificada e oferece acesso ao perfil', () => {
    mockIsAuthenticated = true;
    mockUser = { id: 'u1', email: 'ok@cinematch.dev', emailVerified: true };

    render(<VerificarContaPage />);

    expect(screen.getByRole('heading', { name: 'Conta verificada' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Ir para meu perfil/i })).toHaveAttribute(
      'href',
      '/perfil',
    );
  });
});
