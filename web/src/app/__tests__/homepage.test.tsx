import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '@/components/layout/AppShell';
import HomePage from '../page';

const pushMock = vi.fn();
const getPopularContentsMock = vi.fn();
const getDiscoveryMock = vi.fn();
const getUnreadNotificationsCountMock = vi.fn();

let mockIsAuthenticated = false;
let mockUser: { id: string; email: string; displayName: string | null } | null = null;
let mockSettings: { onboardingStatus?: 'PENDING' | 'COMPLETED' | 'SKIPPED' } | null = null;

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
  usePathname: () => '/',
}));

vi.mock('@/context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: () => ({
    user: mockUser,
    settings: mockSettings,
    isAuthenticated: mockIsAuthenticated,
    isLoading: false,
    logout: vi.fn(),
  }),
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    getPopularContents: (...args: unknown[]) => getPopularContentsMock(...args),
    getDiscovery: (...args: unknown[]) => getDiscoveryMock(...args),
    getUnreadNotificationsCount: (...args: unknown[]) => getUnreadNotificationsCountMock(...args),
  };
});

const SAMPLE_MOVIE = {
  id: 101,
  type: 'MOVIE' as const,
  tmdbId: 550,
  title: 'Clube da Luta',
  originalTitle: 'Fight Club',
  overview: 'Um homem insone forma um clube clandestino.',
  releaseYear: 1999,
  releaseDate: '1999-10-15',
  status: 'RELEASED' as const,
  runtimeMinutes: 139,
  posterPath: '/fight.jpg',
  backdropPath: null,
  tmdbRating: 8.4,
  tmdbVoteCount: 28000,
  imdbRating: 8.8,
  effectiveBrAge: 18,
  genres: [{ id: 18, name: 'Drama' }],
};

const SAMPLE_SERIES = {
  id: 202,
  type: 'SERIES' as const,
  tmdbId: 1396,
  title: 'Breaking Bad',
  originalTitle: 'Breaking Bad',
  overview: 'Um professor de química passa a produzir metanfetamina.',
  releaseYear: 2008,
  releaseDate: '2008-01-20',
  status: 'ENDED' as const,
  runtimeMinutes: 45,
  posterPath: '/bb.jpg',
  backdropPath: null,
  tmdbRating: 8.9,
  tmdbVoteCount: 15000,
  imdbRating: 9.5,
  effectiveBrAge: 16,
  genres: [{ id: 80, name: 'Crime' }],
};

describe('HomePage & Navegação Pública', () => {
  beforeEach(() => {
    mockIsAuthenticated = false;
    mockUser = null;
    mockSettings = null;
    pushMock.mockReset();
    getPopularContentsMock.mockReset();
    getDiscoveryMock.mockReset();
    getUnreadNotificationsCountMock.mockReset();

    getUnreadNotificationsCountMock.mockResolvedValue({ unreadCount: 0 });
    getPopularContentsMock.mockResolvedValue({
      items: [SAMPLE_MOVIE, SAMPLE_SERIES],
      total: 2,
    });
    getDiscoveryMock.mockResolvedValue({
      items: [SAMPLE_MOVIE, SAMPLE_SERIES],
      canUndo: false,
    });
  });

  it('renderiza hero público, busca integrada, CTAs de auth, seções SMART/Coop e escala de 1 a 6 baldes', async () => {
    render(<HomePage />);

    expect(
      screen.getByRole('heading', { name: /Boas histórias merecem ficar com você/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Explorar Descoberta/i })).toHaveAttribute(
      'href',
      '/descoberta',
    );
    expect(
      screen.getByRole('link', { name: /Começar minha história/i }),
    ).toHaveAttribute('href', '/cadastro');
    expect(
      screen.getByRole('link', { name: /Criar minha conta grátis/i }),
    ).toHaveAttribute('href', '/cadastro');

    expect(
      screen.getByRole('heading', { name: /Duas pessoas\.\s*Um próximo favorito\./i }),
    ).toBeInTheDocument();

    // Escala de 1 a 6 baldes e zero menções antigas a "1 a 5 pipocas"
    expect(screen.getAllByText(/1 a 6 baldes/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/1 a 5 pipocas/i)).not.toBeInTheDocument();

    // Submissão da barra de busca pública navega para /busca?q=...
    const searchInput = screen.getByPlaceholderText(/Buscar filmes, séries, atores ou franquias/i);
    fireEvent.change(searchInput, { target: { value: 'Matrix' } });
    fireEvent.submit(searchInput.closest('form')!);
    expect(pushMock).toHaveBeenCalledWith('/busca?q=Matrix');

    // Vitrine de populares carregada sem login com links para /conteudo/[id]
    await waitFor(() => {
      expect(getPopularContentsMock).toHaveBeenCalledWith({ type: 'ALL', limit: 5 });
    });

    const movieLinks = await screen.findAllByRole('link', { name: /Clube da Luta/i });
    expect(movieLinks.some((el) => el.getAttribute('href') === '/conteudo/101')).toBe(true);
    const seriesLinks = screen.getAllByRole('link', { name: /Breaking Bad/i });
    expect(seriesLinks.some((el) => el.getAttribute('href') === '/conteudo/202')).toBe(true);
  });

  it('permite filtrar vitrine de populares por Filmes e Séries e avança prévia de descoberta', async () => {
    render(<HomePage />);

    await waitFor(() => {
      expect(getPopularContentsMock).toHaveBeenCalledWith({ type: 'ALL', limit: 5 });
    });

    // Filtro Filmes
    fireEvent.click(screen.getByRole('button', { name: 'Filmes' }));
    await waitFor(() => {
      expect(getPopularContentsMock).toHaveBeenCalledWith({ type: 'MOVIE', limit: 5 });
    });

    // Filtro Séries
    fireEvent.click(screen.getByRole('button', { name: 'Séries' }));
    await waitFor(() => {
      expect(getPopularContentsMock).toHaveBeenCalledWith({ type: 'SERIES', limit: 5 });
    });

    // Prévia interativa ao vivo avança ao clicar em Gostei
    await waitFor(() => {
      expect(screen.getByText('1 de 2')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Gostei/i }));
    expect(screen.getByText('2 de 2')).toBeInTheDocument();
    expect(screen.getByText(/marcado na prévia como Gostei/i)).toBeInTheDocument();
  });

  it('exibe fallback amigável quando a vitrine de populares falha (offline)', async () => {
    getPopularContentsMock.mockRejectedValueOnce(new Error('Network error'));
    render(<HomePage />);

    expect(
      await screen.findByText(/Não foi possível carregar os títulos em alta agora/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Tentar novamente/i })).toBeInTheDocument();
  });

  it('exibe atalhos autenticados na homepage quando usuário está logado', async () => {
    mockIsAuthenticated = true;
    mockUser = { id: 'u1', email: 'leo@cinematch.dev', displayName: 'Léo' };
    mockSettings = { onboardingStatus: 'PENDING' };

    render(<HomePage />);

    expect(
      await screen.findByRole('heading', { name: /Bom te ver, Léo/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Ver recomendações/i })).toHaveAttribute(
      'href',
      '/recomendacoes',
    );
    expect(screen.getByRole('link', { name: /Personalizar agora/i })).toHaveAttribute(
      'href',
      '/onboarding',
    );
    expect(screen.getByRole('link', { name: /filmes assistidos/i })).toHaveAttribute(
      'href',
      '/biblioteca',
    );
    expect(screen.getByRole('link', { name: /séries assistidas/i })).toHaveAttribute(
      'href',
      '/series',
    );
    expect(await screen.findByRole('link', { name: /Ver detalhes/i })).toHaveAttribute(
      'href',
      '/conteudo/101',
    );
    expect(screen.queryByRole('link', { name: /Descobrir este filme/i })).not.toBeInTheDocument();
  });

  it('AppShell exibe apenas links públicos para visitantes e navegação completa quando autenticado', () => {
    const { rerender } = render(
      <AppShell>
        <div>Conteúdo</div>
      </AppShell>,
    );

    const nav = screen.getByRole('navigation', { name: 'Navegação principal' });
    expect(nav).toHaveTextContent('Início');
    expect(nav).toHaveTextContent('Descoberta');
    expect(nav).toHaveTextContent('Busca');
    expect(nav).not.toHaveTextContent('Minha coleção');
    expect(nav).not.toHaveTextContent('Watchlist');
    expect(nav).not.toHaveTextContent('Mais recursos');
    expect(
      screen.getAllByRole('link', { name: 'Entrar' }).some((el) => el.getAttribute('href') === '/login'),
    ).toBe(true);
    expect(
      screen
        .getAllByRole('link', { name: 'Criar conta' })
        .some((el) => el.getAttribute('href') === '/cadastro'),
    ).toBe(true);

    mockIsAuthenticated = true;
    mockUser = { id: 'u1', email: 'leo@cinematch.dev', displayName: 'Léo' };
    rerender(
      <AppShell>
        <div>Conteúdo</div>
      </AppShell>,
    );

    const authNav = screen.getByRole('navigation', { name: 'Navegação principal' });
    expect(authNav).toHaveTextContent('Meu cinema');
    expect(authNav).toHaveTextContent('Claquet TV+');
    expect(authNav).toHaveTextContent('Explorar');
    expect(authNav).toHaveTextContent('Minha Lista');
    expect(authNav).toHaveTextContent('Séries');
    expect(authNav).toHaveTextContent('Claquet Match');
    expect(authNav).toHaveTextContent('Downloads');
    expect(authNav).toHaveTextContent('Mais ferramentas');
  });

  it('RadarCarousel exibe múltiplos alertas com setas de navegação e indicadores', async () => {
    const { RadarCarousel } = await import('@/components/home/RadarCarousel');
    render(
      <RadarCarousel
        alerts={[
          {
            contentId: 101,
            createdAt: '2026-12-01T10:00:00Z',
            content: {
              ...SAMPLE_MOVIE,
              id: 101,
              title: 'Duna: Parte Três',
              status: 'IN_PRODUCTION',
              releaseDate: '2026-12-18',
            },
          },
          {
            contentId: 202,
            createdAt: '2026-12-01T10:05:00Z',
            content: {
              ...SAMPLE_SERIES,
              id: 202,
              title: 'Série Futura 2027',
              status: 'PLANNED',
              releaseDate: '2027-02-10',
            },
          },
        ]}
      />,
    );

    expect(screen.getByText('Duna: Parte Três')).toBeInTheDocument();
    expect(screen.getByText('1/2')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Próximo alerta' }));
    expect(screen.getByText('Série Futura 2027')).toBeInTheDocument();
    expect(screen.getByText('2/2')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Alerta anterior' }));
    expect(screen.getByText('Duna: Parte Três')).toBeInTheDocument();
  });
});
