import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api';
import CadastroPage from '../page';

const pushMock = vi.fn();
const registerMock = vi.fn();
const checkUsernameAvailabilityMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
}));

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    register: registerMock,
  }),
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    checkUsernameAvailability: (...args: unknown[]) => checkUsernameAvailabilityMock(...args),
  };
});

describe('CadastroPage', () => {
  beforeEach(() => {
    pushMock.mockReset();
    registerMock.mockReset();
    checkUsernameAvailabilityMock.mockReset();
    checkUsernameAvailabilityMock.mockResolvedValue({ username: 'leo_cine', available: true, own: false });
  });

  it('renderiza formulário de cadastro com campo @username e link para login', () => {
    render(<CadastroPage />);
    expect(screen.getByRole('heading', { name: 'Criar conta no CineMatch' })).toBeInTheDocument();
    expect(screen.getByLabelText('Nome de exibição')).toBeInTheDocument();
    expect(screen.getByLabelText('@username')).toBeInTheDocument();
    expect(screen.getByLabelText('E-mail')).toBeInTheDocument();
    expect(screen.getByLabelText('Senha')).toBeInTheDocument();
    expect(screen.getByLabelText('Confirmar senha')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Entrar' })).toHaveAttribute('href', '/login');
  });

  it('valida confirmação de senha antes de enviar', async () => {
    render(<CadastroPage />);
    fireEvent.change(screen.getByLabelText('@username'), { target: { value: 'leo_cine' } });
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'novo@cinematch.dev' } });
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: '12345678' } });
    fireEvent.change(screen.getByLabelText('Confirmar senha'), { target: { value: 'diferente' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Criar conta' }).closest('form')!);

    expect(await screen.findByRole('alert')).toHaveTextContent(/não conferem/i);
    expect(registerMock).not.toHaveBeenCalled();
  });

  it('cria conta enviando username e timeZone detectado e redireciona para /onboarding', async () => {
    registerMock.mockResolvedValueOnce({ id: 'u2', email: 'novo@cinematch.dev', username: 'leo_cine' });
    render(<CadastroPage />);

    fireEvent.change(screen.getByLabelText('Nome de exibição'), { target: { value: 'Léo' } });
    fireEvent.change(screen.getByLabelText('@username'), { target: { value: '@Leo_Cine' } });
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'novo@cinematch.dev' } });
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'SenhaForte123' } });
    fireEvent.change(screen.getByLabelText('Confirmar senha'), { target: { value: 'SenhaForte123' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Criar conta' }).closest('form')!);

    await waitFor(() => {
      expect(registerMock).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'novo@cinematch.dev',
          username: 'leo_cine',
          password: 'SenhaForte123',
          displayName: 'Léo',
          timeZone: expect.any(String),
        }),
      );
      expect(pushMock).toHaveBeenCalledWith('/onboarding');
    });
  });

  it('alterna visibilidade da senha e detecta Caps Lock no cadastro', () => {
    render(<CadastroPage />);
    const passwordInput = screen.getByLabelText('Senha') as HTMLInputElement;
    expect(passwordInput.type).toBe('password');

    const toggleButtons = screen.getAllByRole('button', { name: 'Mostrar senha' });
    fireEvent.click(toggleButtons[0]);
    expect(passwordInput.type).toBe('text');

    const capsOnEvent = new KeyboardEvent('keydown', { key: 'A', bubbles: true, cancelable: true });
    Object.defineProperty(capsOnEvent, 'getModifierState', {
      value: (key: string) => key === 'CapsLock',
    });
    fireEvent(passwordInput, capsOnEvent);
    expect(screen.getByText('Caps Lock ativado')).toBeInTheDocument();
  });

  it('exibe erro do servidor quando @username ou e-mail já estão em uso', async () => {
    registerMock.mockRejectedValueOnce(
      new ApiError({ statusCode: 409, error: 'Conflict', message: 'Este @username já está em uso.' }),
    );
    render(<CadastroPage />);

    fireEvent.change(screen.getByLabelText('@username'), { target: { value: 'duplicado' } });
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'existente@cinematch.dev' } });
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'SenhaForte123' } });
    fireEvent.change(screen.getByLabelText('Confirmar senha'), { target: { value: 'SenhaForte123' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Criar conta' }).closest('form')!);

    expect(await screen.findByRole('alert')).toHaveTextContent('Este @username já está em uso.');
  });
});
