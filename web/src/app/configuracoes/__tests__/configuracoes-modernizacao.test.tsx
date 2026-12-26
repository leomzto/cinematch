import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { APP_VERSION } from '@claquet/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StatusIndicator } from '@/components/ui/StatusIndicator';
import { TimezoneSelect } from '@/components/ui/TimezoneSelect';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import * as api from '@/lib/api';
import ConfiguracoesPage from '../page';

const pushMock = vi.fn();
const useAuthMock = vi.fn();
const useUserMock = vi.fn();
const signOutMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: pushMock,
    replace: vi.fn(),
  }),
}));

vi.mock('@clerk/nextjs', () => ({
  ClerkProvider: ({ children }: { children: React.ReactNode }) => children,
  useAuth: () => useAuthMock(),
  useUser: () => useUserMock(),
  useClerk: () => ({ signOut: signOutMock }),
}));

const BASE_SETTINGS = {
  languageUi: 'pt-BR',
  languageContent: 'pt-BR',
  theme: 'DARK' as const,
  preferredCountries: [],
  preferredLanguages: [],
  smartEnabled: true,
  learningEnabled: true,
  personalizationLevel: 'MEDIUM' as const,
  skipReappearDays: 7,
  promptRatingAfterWatched: true,
  smartCollectionsAutomation: true,
  abandonAfterDays: 90,
  maxCertificationMovie: 14,
  maxCertificationSeries: null,
  strictSpoilerProtection: true,
  contentMix: 'BALANCED' as const,
  moviePopularity: 'BALANCED' as const,
  seriesPopularity: 'BALANCED' as const,
  eraPreference: 'BALANCED' as const,
  boldness: 'MEDIUM' as const,
  externalRatingInfluence: 'MEDIUM' as const,
  externalRatingSources: ['tmdb'],
  minExternalRating: null,
  listViewMode: 'GRID' as const,
  searchViewMode: 'GRID' as const,
  collectionViewMode: 'GRID' as const,
  onboardingStatus: 'COMPLETED' as const,
  onboardingCompletedAt: '2026-01-01T00:00:00.000Z',
  genrePreferences: [],
  streamingProviders: [],
  notificationPreferences: [],
  blockedEntities: [],
};

describe('Configurações modernizadas, AuthContext (Clerk) sem loop, Account Linking e LAN API', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    api.clearAccessTokenCache();
    api.setAccessTokenProvider(null);
    useAuthMock.mockReturnValue({
      isLoaded: true,
      isSignedIn: true,
      userId: 'user_clerk_u1',
      getToken: vi.fn().mockResolvedValue('clerk-jwt-u1'),
    });
    useUserMock.mockReturnValue({
      isLoaded: true,
      isSignedIn: true,
      user: {
        id: 'user_clerk_u1',
        passwordEnabled: true,
        verifiedExternalAccounts: [],
        createExternalAccount: vi.fn(),
        reload: vi.fn(),
      },
    });
  });

  it('AuthContext mantém referência estável de setSettingsState e carrega configurações apenas 1 vez', async () => {
    const getMeSpy = vi.spyOn(api, 'getMe').mockResolvedValue({
      id: 'u1',
      email: 'cine@match.dev',
      username: 'cine_user',
      displayName: 'Cine',
      timeZone: 'America/Sao_Paulo',
      emailNotificationsEnabled: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    const getSettingsSpy = vi.spyOn(api, 'getSettings').mockResolvedValue(BASE_SETTINGS);
    vi.spyOn(api, 'getGenres').mockResolvedValue([]);
    vi.spyOn(api, 'getProviders').mockResolvedValue([]);

    const capturedRefs: Array<(next: typeof BASE_SETTINGS | null) => void> = [];

    function RefProbe() {
      const { setSettingsState, settings } = useAuth();
      useEffect(() => {
        capturedRefs.push(setSettingsState);
      }, [setSettingsState]);
      return <span data-testid="probe-theme">{settings?.theme ?? 'none'}</span>;
    }

    render(
      <AuthProvider>
        <RefProbe />
        <ConfiguracoesPage />
      </AuthProvider>,
    );

    expect(await screen.findByRole('heading', { name: 'Configurações' })).toBeInTheDocument();

    // Aguarda um ciclo extra para garantir ausência de loop
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });

    expect(getMeSpy).toHaveBeenCalledTimes(1);
    // 1x em refreshMe + 1x em ConfiguracoesPage (nunca loop infinito!)
    expect(getSettingsSpy).toHaveBeenCalledTimes(2);
    expect(capturedRefs.length).toBe(1);
  });

  it('exibe e-mail desabilitado como imutável, vinculação Clerk e usa Switch ON/OFF', async () => {
    vi.spyOn(api, 'getMe').mockResolvedValue({
      id: 'u1',
      email: 'fixo@cinematch.dev',
      username: 'fixo_user',
      clerkUserId: 'user_clerk_u1',
      displayName: 'Usuário',
      timeZone: 'America/Manaus',
      emailNotificationsEnabled: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    vi.spyOn(api, 'getSettings').mockResolvedValue(BASE_SETTINGS);
    vi.spyOn(api, 'getGenres').mockResolvedValue([]);
    vi.spyOn(api, 'getProviders').mockResolvedValue([]);

    render(
      <AuthProvider>
        <ConfiguracoesPage />
      </AuthProvider>,
    );

    expect(await screen.findByRole('heading', { name: 'Perfil da conta' })).toBeInTheDocument();

    const displayNameInput = screen.getByLabelText('Nome de exibição') as HTMLInputElement;
    const usernameInput = screen.getByLabelText('Username') as HTMLInputElement;
    const emailInput = screen.getByLabelText('E-mail') as HTMLInputElement;
    const timezoneBtn = screen.getByRole('button', { name: /Fuso horário/i });
    const emailNotifSwitch = screen.getByRole('switch', {
      name: 'Receber e-mails transacionais e alertas de lançamento',
    });

    expect(emailInput).toBeDisabled();
    expect(emailInput.value).toBe('fixo@cinematch.dev');
    expect(screen.getByText('Métodos de acesso e vinculação de contas')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Alterar senha' })).toHaveAttribute(
      'href',
      '/redefinir-senha',
    );
    expect(screen.getByRole('button', { name: /Vincular Google/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Vincular Apple/i })).toBeInTheDocument();
    expect(emailNotifSwitch).toHaveAttribute('aria-checked', 'true');

    expect(
      displayNameInput.compareDocumentPosition(usernameInput) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      usernameInput.compareDocumentPosition(emailInput) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      emailInput.compareDocumentPosition(timezoneBtn) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      timezoneBtn.compareDocumentPosition(emailNotifSwitch) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Auto-save: botões manuais antigos não existem mais
    expect(screen.queryByRole('button', { name: 'Salvar preferências gerais' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Salvar perfil' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Salvar gêneros' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Salvar streamings' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Salvar notificações' })).not.toBeInTheDocument();
    expect(screen.getByText(/Salvamento automático ativo/i)).toBeInTheDocument();

    // 3 cards visuais de Aparência presentes
    expect(screen.getByRole('button', { name: /Cinema Escuro e imersivo/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Luz baixa Contraste claro suave/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sistema Acompanha o dispositivo/i })).toBeInTheDocument();

    // SmartModeControl único presente
    expect(screen.getByText(/Modo SMART/i)).toBeInTheDocument();

    // Switches para opções binárias
    expect(
      screen.getByRole('switch', { name: 'Perguntar nota em baldes após marcar como assistido' }),
    ).toHaveAttribute('aria-checked', 'true');
    expect(
      screen.getByRole('switch', { name: 'Proteção reforçada contra spoilers' }),
    ).toHaveAttribute('aria-checked', 'true');
    expect(
      screen.getByRole('switch', { name: 'Automação de coleções inteligentes' }),
    ).toHaveAttribute('aria-checked', 'true');
    expect(
      screen.getByRole('switch', { name: 'Controlar séries inativas' }),
    ).toHaveAttribute('aria-checked', 'true');
    expect(
      screen.getByRole('switch', { name: 'Ativar Novos episódios' }),
    ).toHaveAttribute('aria-checked', 'false');

    const updateSettingsSpy = vi.spyOn(api, 'updateSettings').mockResolvedValue({
      ...BASE_SETTINGS,
      strictSpoilerProtection: false,
    });
    fireEvent.click(
      screen.getByRole('switch', { name: 'Proteção reforçada contra spoilers' }),
    );
    await waitFor(() => {
      expect(updateSettingsSpy).toHaveBeenCalledWith(
        expect.objectContaining({ strictSpoilerProtection: false }),
      );
    });
  });

  it('alterna preferência de e-mails transacionais chamando updateMe({ emailNotificationsEnabled })', async () => {
    vi.spyOn(api, 'getMe').mockResolvedValue({
      id: 'u1',
      email: 'fixo@cinematch.dev',
      username: 'fixo_user',
      displayName: 'Usuário',
      timeZone: 'America/Sao_Paulo',
      emailNotificationsEnabled: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    vi.spyOn(api, 'getSettings').mockResolvedValue(BASE_SETTINGS);
    vi.spyOn(api, 'getGenres').mockResolvedValue([]);
    vi.spyOn(api, 'getProviders').mockResolvedValue([]);
    const updateMeSpy = vi.spyOn(api, 'updateMe').mockResolvedValue({
      id: 'u1',
      email: 'fixo@cinematch.dev',
      username: 'fixo_user',
      displayName: 'Usuário',
      timeZone: 'America/Sao_Paulo',
      emailNotificationsEnabled: false,
      createdAt: '2026-01-01T00:00:00.000Z',
    });

    render(
      <AuthProvider>
        <ConfiguracoesPage />
      </AuthProvider>,
    );

    const emailSwitch = await screen.findByRole('switch', {
      name: 'Receber e-mails transacionais e alertas de lançamento',
    });
    expect(emailSwitch).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(emailSwitch);

    await waitFor(() => {
      expect(updateMeSpy).toHaveBeenCalledWith({ emailNotificationsEnabled: false });
    });
    expect(emailSwitch).toHaveAttribute('aria-checked', 'false');
  });

  it('bloqueia desvinculação quando resta apenas um método válido e permite desvincular quando há outro ativo', async () => {
    const destroyGoogleOnlyMock = vi.fn();
    useUserMock.mockReturnValue({
      isLoaded: true,
      isSignedIn: true,
      user: {
        id: 'user_clerk_google_only',
        passwordEnabled: false,
        verifiedExternalAccounts: [
          {
            id: 'ext_g1',
            provider: 'google',
            emailAddress: 'manzato@gmail.com',
            destroy: destroyGoogleOnlyMock,
          },
        ],
        createExternalAccount: vi.fn(),
        reload: vi.fn(),
      },
    });
    vi.spyOn(api, 'getMe').mockResolvedValue({
      id: 'u1',
      email: 'manzato@gmail.com',
      username: 'manzato',
      clerkUserId: 'user_clerk_google_only',
      displayName: 'Manzato',
      timeZone: 'America/Sao_Paulo',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    vi.spyOn(api, 'getSettings').mockResolvedValue(BASE_SETTINGS);
    vi.spyOn(api, 'getGenres').mockResolvedValue([]);
    vi.spyOn(api, 'getProviders').mockResolvedValue([]);

    const { rerender } = render(
      <AuthProvider>
        <ConfiguracoesPage />
      </AuthProvider>,
    );

    const lockedBtn = await screen.findByRole('button', { name: /Único método ativo/i });
    expect(lockedBtn).toBeDisabled();
    expect(destroyGoogleOnlyMock).not.toHaveBeenCalled();

    const destroyAppleMock = vi.fn().mockResolvedValue(undefined);
    useUserMock.mockReturnValue({
      isLoaded: true,
      isSignedIn: true,
      user: {
        id: 'user_clerk_google_only',
        passwordEnabled: true,
        verifiedExternalAccounts: [
          {
            id: 'ext_a1',
            provider: 'apple',
            emailAddress: 'xyz@privaterelay.appleid.com',
            destroy: destroyAppleMock,
          },
        ],
        createExternalAccount: vi.fn(),
        reload: vi.fn().mockResolvedValue(undefined),
      },
    });

    rerender(
      <AuthProvider>
        <ConfiguracoesPage />
      </AuthProvider>,
    );

    expect(await screen.findByText('E-mail privado Apple')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Desvincular' }));
    await waitFor(() => {
      expect(destroyAppleMock).toHaveBeenCalledTimes(1);
    });
  });

  it('TimezoneSelect pesquisa fusos IANA e preserva fuso customizado do usuário', () => {
    function Wrapper() {
      const [tz, setTz] = useState('Custom/Legacy_Zone');
      return <TimezoneSelect label="Fuso horário" value={tz} onChange={setTz} />;
    }

    render(<Wrapper />);
    const trigger = screen.getByRole('button', { name: /Fuso horário/i });
    expect(trigger).toHaveTextContent('Custom/Legacy_Zone');

    fireEvent.click(trigger);
    expect(screen.getByRole('option', { name: 'Custom/Legacy_Zone' })).toBeInTheDocument();

    const search = screen.getByLabelText('Buscar fuso horário');
    fireEvent.change(search, { target: { value: 'Sao_Paulo' } });

    const spOption = screen.getByRole('option', { name: 'America/Sao_Paulo' });
    fireEvent.click(spOption);
    expect(trigger).toHaveTextContent('America/Sao_Paulo');
  });

  it('StatusIndicator renderiza estado ativo e inativo com texto acessível', () => {
    const { rerender } = render(<StatusIndicator active={true} activeLabel="Ativado" />);
    expect(screen.getByText('Ativado')).toBeInTheDocument();

    rerender(<StatusIndicator active={false} inactiveLabel="Desativado" />);
    expect(screen.getByText('Desativado')).toBeInTheDocument();
  });

  it('getApiBaseUrl e getApiOrigin resolvem corretamente para LAN IP vs localhost', () => {
    const originalLocation = window.location;
    try {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: { ...originalLocation, hostname: '192.168.1.42', protocol: 'http:' },
      });

      expect(api.getApiBaseUrl()).toBe('/api/v1');
      expect(api.getApiOrigin()).toBe('http://192.168.1.42:3001');
    } finally {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: originalLocation,
      });
    }
  });

  it('permite editar, reordenar e restaurar os acessos rápidos do menu inferior mobile em Aparência', async () => {
    window.localStorage.removeItem('cinematch:ui-prefs');
    vi.spyOn(api, 'getMe').mockResolvedValue({
      id: 'u1',
      email: 'user@cinematch.dev',
      username: 'user_dock',
      displayName: 'Usuário',
      timeZone: 'America/Sao_Paulo',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    vi.spyOn(api, 'getSettings').mockResolvedValue(BASE_SETTINGS);
    vi.spyOn(api, 'getGenres').mockResolvedValue([]);
    vi.spyOn(api, 'getProviders').mockResolvedValue([]);
    const updateSettingsSpy = vi.spyOn(api, 'updateSettings').mockImplementation(async (patch) => ({
      ...BASE_SETTINGS,
      ...patch,
    }));

    render(
      <AuthProvider>
        <ConfiguracoesPage />
      </AuthProvider>,
    );

    expect(await screen.findByText('MENU INFERIOR MOBILE')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Remover atalho Coop do menu mobile' }));
    await waitFor(() => {
      expect(updateSettingsSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({
          recommendationSectionLayout: expect.objectContaining({
            v102Prefs: expect.objectContaining({
              mobileDockRoutes: ['/', '/descoberta', '/biblioteca', '/recomendacoes'],
            }),
          }),
        }),
      );
    });

    const availableGroup = screen.getByRole('group', {
      name: 'Atalhos disponíveis para menu mobile',
    });
    fireEvent.click(within(availableGroup).getByRole('button', { name: /Watchlist/i }));
    await waitFor(() => {
      expect(updateSettingsSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({
          recommendationSectionLayout: expect.objectContaining({
            v102Prefs: expect.objectContaining({
              mobileDockRoutes: ['/', '/descoberta', '/biblioteca', '/recomendacoes', '/watchlist'],
            }),
          }),
        }),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Mover atalho Watchlist para cima' }));
    await waitFor(() => {
      expect(updateSettingsSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({
          recommendationSectionLayout: expect.objectContaining({
            v102Prefs: expect.objectContaining({
              mobileDockRoutes: ['/', '/descoberta', '/biblioteca', '/watchlist', '/recomendacoes'],
            }),
          }),
        }),
      );
    });

    const restoreButtons = screen.getAllByRole('button', { name: /Restaurar padrão/i });
    fireEvent.click(restoreButtons[restoreButtons.length - 1]);
    await waitFor(() => {
      expect(updateSettingsSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({
          recommendationSectionLayout: expect.objectContaining({
            v102Prefs: expect.objectContaining({
              mobileDockRoutes: ['/', '/descoberta', '/biblioteca', '/recomendacoes', '/coop'],
            }),
          }),
        }),
      );
    });
  });

  it('exibe versão atual e permite verificar atualizações consultando /tv/version.json', async () => {
    vi.spyOn(api, 'getMe').mockResolvedValue({
      id: 'u1',
      email: 'user@cinematch.dev',
      username: 'user_updates',
      displayName: 'Usuário',
      timeZone: 'America/Sao_Paulo',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    vi.spyOn(api, 'getSettings').mockResolvedValue(BASE_SETTINGS);
    vi.spyOn(api, 'getGenres').mockResolvedValue([]);
    vi.spyOn(api, 'getProviders').mockResolvedValue([]);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        version: APP_VERSION,
        mobile: { version: APP_VERSION },
      }),
    } as Response);

    render(
      <AuthProvider>
        <ConfiguracoesPage />
      </AuthProvider>,
    );

    expect(await screen.findByText(`Claquet v${APP_VERSION}`)).toBeInTheDocument();

    const checkBtn = screen.getByRole('button', { name: /Verificar atualizações/i });
    expect(checkBtn).toBeInTheDocument();

    fireEvent.click(checkBtn);

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringMatching(/^\/tv\/version\.json\?t=\d+$/),
        expect.objectContaining({ cache: 'no-store' }),
      );
    });

    expect(
      await screen.findByText(`Você já está na versão mais recente (v${APP_VERSION}).`),
    ).toBeInTheDocument();
  });
});
