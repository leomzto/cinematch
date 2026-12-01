import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StatusIndicator } from '@/components/ui/StatusIndicator';
import { TimezoneSelect } from '@/components/ui/TimezoneSelect';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import * as api from '@/lib/api';
import ConfiguracoesPage from '../page';

const pushMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: pushMock,
    replace: vi.fn(),
  }),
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

describe('Configurações modernizadas, AuthContext sem loop e LAN API', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('AuthContext mantém referência estável de setSettingsState e carrega configurações apenas 1 vez', async () => {
    window.localStorage.setItem(api.ACCESS_TOKEN_KEY, 'fake-access');
    window.localStorage.setItem(api.REFRESH_TOKEN_KEY, 'fake-refresh');

    const getMeSpy = vi.spyOn(api, 'getMe').mockResolvedValue({
      id: 'u1',
      email: 'cine@match.dev',
      username: 'cine_user',
      displayName: 'Cine',
      timeZone: 'America/Sao_Paulo',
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
    // 1x em refreshSession + 1x em ConfiguracoesPage (nunca loop infinito!)
    expect(getSettingsSpy).toHaveBeenCalledTimes(2);
    expect(capturedRefs.length).toBe(1);
  });

  it('exibe e-mail desabilitado como imutável, remove seção SMART duplicada e usa Switch ON/OFF', async () => {
    window.localStorage.setItem(api.ACCESS_TOKEN_KEY, 'fake-access');
    vi.spyOn(api, 'getMe').mockResolvedValue({
      id: 'u1',
      email: 'fixo@cinematch.dev',
      username: 'fixo_user',
      displayName: 'Usuário',
      timeZone: 'America/Manaus',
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
    const changePasswordBtn = screen.getByRole('button', { name: 'Alterar senha' });

    expect(emailInput).toBeDisabled();
    expect(emailInput.value).toBe('fixo@cinematch.dev');
    // Texto "E-mail imutável" / aviso permanente removido
    expect(screen.queryByText(/imutável/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/não pode ser alterado/i)).not.toBeInTheDocument();

    // Verifica sequência exata dos controles:
    // 1. Nome de exibição -> 2. Username -> 3. E-mail -> 4. Fuso horário -> 5. Alterar senha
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
      timezoneBtn.compareDocumentPosition(changePasswordBtn) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Auto-save: botões manuais antigos não existem mais
    expect(screen.queryByRole('button', { name: 'Salvar preferências gerais' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Salvar perfil' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Salvar gêneros' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Salvar streamings' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Salvar notificações' })).not.toBeInTheDocument();
    expect(screen.getByText(/Salvamento automático ativo/i)).toBeInTheDocument();

    // Seção duplicada removida (não existem selects duplicados antigos, nem cfg-mix ou cfg-theme)
    expect(document.getElementById('cfg-personalization')).toBeNull();
    expect(document.getElementById('cfg-era')).toBeNull();
    expect(document.getElementById('cfg-pop')).toBeNull();
    expect(document.getElementById('cfg-mix')).toBeNull();
    expect(document.getElementById('cfg-theme')).toBeNull();
    expect(screen.queryByLabelText('Tema da interface')).not.toBeInTheDocument();
    expect(screen.queryByText('Aprender com minhas avaliações e swipes')).not.toBeInTheDocument();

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

  it('abre modal e valida/envia alteração de senha na seção Perfil da conta', async () => {
    window.localStorage.setItem(api.ACCESS_TOKEN_KEY, 'fake-access');
    window.localStorage.setItem(api.REFRESH_TOKEN_KEY, 'fake-refresh');

    vi.spyOn(api, 'getMe').mockResolvedValue({
      id: 'u1',
      email: 'fixo@cinematch.dev',
      username: 'fixo_user',
      displayName: 'Usuário',
      timeZone: 'America/Sao_Paulo',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    vi.spyOn(api, 'getSettings').mockResolvedValue(BASE_SETTINGS);
    vi.spyOn(api, 'getGenres').mockResolvedValue([]);
    vi.spyOn(api, 'getProviders').mockResolvedValue([]);
    const changePasswordSpy = vi
      .spyOn(api, 'changePassword')
      .mockResolvedValue({ ok: true });

    render(
      <AuthProvider>
        <ConfiguracoesPage />
      </AuthProvider>,
    );

    const openModalBtn = await screen.findByRole('button', { name: 'Alterar senha' });
    fireEvent.click(openModalBtn);

    const pwdDialog = await screen.findByRole('dialog');
    const dialogScope = within(pwdDialog);

    fireEvent.change(dialogScope.getByLabelText('Senha atual'), {
      target: { value: 'SenhaAntiga1' },
    });
    fireEvent.change(dialogScope.getByLabelText('Nova senha'), {
      target: { value: 'NovaSenha123' },
    });
    fireEvent.change(dialogScope.getByLabelText('Confirmar nova senha'), {
      target: { value: 'Diferente123' },
    });
    fireEvent.click(dialogScope.getByRole('button', { name: 'Salvar nova senha' }));

    expect(
      await dialogScope.findByText(/confirmação da nova senha não confere/i),
    ).toBeInTheDocument();
    expect(changePasswordSpy).not.toHaveBeenCalled();

    fireEvent.change(dialogScope.getByLabelText('Confirmar nova senha'), {
      target: { value: 'NovaSenha123' },
    });
    fireEvent.click(dialogScope.getByRole('button', { name: 'Salvar nova senha' }));

    await waitFor(() => {
      expect(changePasswordSpy).toHaveBeenCalledWith({
        currentPassword: 'SenhaAntiga1',
        newPassword: 'NovaSenha123',
        confirmPassword: 'NovaSenha123',
      });
    });

    expect(
      await dialogScope.findByText(/Senha alterada com sucesso/i),
    ).toBeInTheDocument();
    expect((dialogScope.getByLabelText('Senha atual') as HTMLInputElement).value).toBe('');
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
});
