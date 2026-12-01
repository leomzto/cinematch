import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api';
import LoginPage from '../page';

const pushMock = vi.fn();
const loginMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
}));

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    login: loginMock,
  }),
}));

describe('LoginPage', () => {
  beforeEach(() => {
    pushMock.mockReset();
    loginMock.mockReset();
  });

  it('renderiza campos de e-mail, senha e links para cadastro e recuperação', () => {
    render(<LoginPage />);
    expect(screen.getByRole('heading', { name: 'Entrar no CineMatch' })).toBeInTheDocument();
    expect(screen.getByLabelText('E-mail')).toBeInTheDocument();
    expect(screen.getByLabelText('Senha')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Criar conta' })).toHaveAttribute('href', '/cadastro');
    expect(screen.getByRole('link', { name: 'Esqueci minha senha' })).toHaveAttribute('href', '/esqueci-senha');
  });

  it('valida campos no cliente antes de chamar API', async () => {
    render(<LoginPage />);
    fireEvent.submit(screen.getByRole('button', { name: 'Entrar' }).closest('form')!);
    expect(await screen.findByRole('alert')).toHaveTextContent(/e-mail válido/i);
    expect(loginMock).not.toHaveBeenCalled();
  });

  it('autentica usuário e redireciona para /descoberta em caso de sucesso', async () => {
    loginMock.mockResolvedValueOnce({ id: 'u1', email: 'cine@match.dev' });
    render(<LoginPage />);

    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'cine@match.dev' } });
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'senhaSegura123' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Entrar' }).closest('form')!);

    await waitFor(() => {
      expect(loginMock).toHaveBeenCalledWith({ email: 'cine@match.dev', password: 'senhaSegura123' });
      expect(pushMock).toHaveBeenCalledWith('/descoberta');
    });
  });

  it('exibe mensagem de erro retornada pelo backend', async () => {
    loginMock.mockRejectedValueOnce(
      new ApiError({ statusCode: 401, error: 'Unauthorized', message: 'Credenciais inválidas.' }),
    );
    render(<LoginPage />);

    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'cine@match.dev' } });
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'errada' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Entrar' }).closest('form')!);

    expect(await screen.findByRole('alert')).toHaveTextContent('Credenciais inválidas.');
  });
});
