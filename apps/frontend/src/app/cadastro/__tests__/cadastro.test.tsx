import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CadastroPage from '../page';

const replaceMock = vi.fn();
const logoutMock = vi.fn();
const signUpPasswordMock = vi.fn();
const signUpSsoMock = vi.fn();
const signUpUpdateMock = vi.fn();
const signUpFinalizeMock = vi.fn();
const sendEmailCodeMock = vi.fn();
const verifyEmailCodeMock = vi.fn();
const resetMock = vi.fn();

let mockSignUpStatus = 'missing_requirements';
let mockMissingFields: string[] = [];
let mockUnverifiedFields: string[] = [];
let mockIsAuthenticated = false;
let mockIsLoading = false;
let mockUser: { id: string; email: string; username: string; displayName?: string | null } | null = null;

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: replaceMock, push: vi.fn() }),
}));

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: mockUser,
    isAuthenticated: mockIsAuthenticated,
    isLoading: mockIsLoading,
    logout: logoutMock,
  }),
}));

vi.mock('@clerk/nextjs', () => ({
  useSignUp: () => ({
    fetchStatus: 'idle',
    errors: { fields: {}, global: null, raw: null },
    signUp: {
      get status() {
        return mockSignUpStatus;
      },
      get missingFields() {
        return mockMissingFields;
      },
      get unverifiedFields() {
        return mockUnverifiedFields;
      },
      emailAddress: 'novo@cinematch.dev',
      password: signUpPasswordMock,
      sso: signUpSsoMock,
      update: signUpUpdateMock,
      finalize: signUpFinalizeMock,
      reset: resetMock,
      verifications: {
        sendEmailCode: sendEmailCodeMock,
        verifyEmailCode: verifyEmailCodeMock,
      },
    },
  }),
}));

describe('CadastroPage (Clerk Custom Flow + Verificação por Código + @Username)', () => {
  beforeEach(() => {
    replaceMock.mockReset();
    logoutMock.mockReset();
    signUpPasswordMock.mockReset();
    signUpSsoMock.mockReset();
    signUpUpdateMock.mockReset();
    signUpFinalizeMock.mockReset();
    sendEmailCodeMock.mockReset();
    verifyEmailCodeMock.mockReset();
    resetMock.mockReset();

    mockSignUpStatus = 'missing_requirements';
    mockMissingFields = [];
    mockUnverifiedFields = [];
    mockIsAuthenticated = false;
    mockIsLoading = false;
    mockUser = null;
    window.history.pushState({}, '', '/cadastro');
  });

  it('cadastra @username, e-mail e senha, envia código de 6 dígitos e finaliza ao verificar', async () => {
    signUpPasswordMock.mockImplementation(async () => {
      mockUnverifiedFields = ['email_address'];
      return { error: null };
    });
    sendEmailCodeMock.mockResolvedValue({ error: null });
    verifyEmailCodeMock.mockImplementation(async () => {
      mockSignUpStatus = 'complete';
      mockUnverifiedFields = [];
      return { error: null };
    });
    signUpFinalizeMock.mockImplementation(async ({ navigate }) => {
      await navigate({ session: null, decorateUrl: (u: string) => u });
      return { error: null };
    });

    render(<CadastroPage />);

    expect(screen.getByRole('heading', { name: 'Criar conta no CineMatch' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Cadastrar com Google/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Cadastrar com Apple/i })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Nome de exibição'), {
      target: { value: 'Marina Silva' },
    });
    fireEvent.change(screen.getByLabelText('@Username'), {
      target: { value: '@Marina_Cine' },
    });
    fireEvent.change(screen.getByLabelText('E-mail'), {
      target: { value: 'Marina@CineMatch.dev' },
    });
    fireEvent.change(screen.getByLabelText('Senha'), {
      target: { value: 'SenhaSegura123' },
    });
    fireEvent.change(screen.getByLabelText('Confirmar senha'), {
      target: { value: 'SenhaSegura123' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Criar conta/i }));

    await waitFor(() => {
      expect(signUpPasswordMock).toHaveBeenCalledWith({
        emailAddress: 'marina@cinematch.dev',
        username: 'marina_cine',
        password: 'SenhaSegura123',
        firstName: 'Marina',
        lastName: 'Silva',
      });
      expect(sendEmailCodeMock).toHaveBeenCalledTimes(1);
    });

    expect(
      await screen.findByRole('heading', { name: 'Confirmar seu e-mail' }),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Código de 6 dígitos'), {
      target: { value: '424242' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Verificar código e concluir/i }));

    await waitFor(() => {
      expect(verifyEmailCodeMock).toHaveBeenCalledWith({ code: '424242' });
      expect(signUpFinalizeMock).toHaveBeenCalledTimes(1);
      expect(replaceMock).toHaveBeenCalledWith('/onboarding');
    });
  });

  it('permite completar @username após primeiro cadastro via Google/Apple (?complete=1)', async () => {
    window.history.pushState({}, '', '/cadastro?complete=1');
    mockSignUpStatus = 'missing_requirements';
    mockMissingFields = ['username'];

    signUpUpdateMock.mockImplementation(async () => {
      mockSignUpStatus = 'complete';
      mockMissingFields = [];
      return { error: null };
    });
    signUpFinalizeMock.mockImplementation(async ({ navigate }) => {
      await navigate({ session: null, decorateUrl: (u: string) => u });
      return { error: null };
    });

    render(<CadastroPage />);

    expect(screen.getByRole('heading', { name: 'Escolha seu @username' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('@Username'), {
      target: { value: '@leo_oauth' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Concluir cadastro/i }));

    await waitFor(() => {
      expect(signUpUpdateMock).toHaveBeenCalledWith({ username: 'leo_oauth' });
      expect(signUpFinalizeMock).toHaveBeenCalledTimes(1);
      expect(replaceMock).toHaveBeenCalledWith('/onboarding');
    });
  });

  it('exibe estado de sessão ativa e redireciona para /perfil quando já autenticado', async () => {
    mockIsAuthenticated = true;
    mockUser = {
      id: 'u2',
      email: 'novo@cinematch.dev',
      username: 'leo_cine',
      displayName: 'Léo',
    };

    render(<CadastroPage />);

    expect(
      screen.getByRole('heading', { name: 'Você já possui uma sessão ativa' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Sair desta conta/i }));
    expect(logoutMock).toHaveBeenCalledTimes(1);

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/perfil');
    });
  });
});
