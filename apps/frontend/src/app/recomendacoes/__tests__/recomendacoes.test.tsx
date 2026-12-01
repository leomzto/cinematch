import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import RecomendacoesPage from '../page';

const getRecommendationsMock = vi.fn();
const generateRecommendationsMock = vi.fn();
const getTasteProfilesMock = vi.fn();
const getRecommendationsHistoryMock = vi.fn();
const sendRecommendationFeedbackMock = vi.fn();
const deleteRecommendationFeedbackMock = vi.fn();
const updateLibraryItemMock = vi.fn();

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    isLoading: false,
  }),
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    getRecommendations: (...args: unknown[]) => getRecommendationsMock(...args),
    generateRecommendations: (...args: unknown[]) => generateRecommendationsMock(...args),
    getTasteProfiles: (...args: unknown[]) => getTasteProfilesMock(...args),
    getRecommendationsHistory: (...args: unknown[]) => getRecommendationsHistoryMock(...args),
    sendRecommendationFeedback: (...args: unknown[]) => sendRecommendationFeedbackMock(...args),
    deleteRecommendationFeedback: (...args: unknown[]) =>
      deleteRecommendationFeedbackMock(...args),
    updateLibraryItem: (...args: unknown[]) => updateLibraryItemMock(...args),
  };
});

const SAMPLE_RECOMMENDATIONS = {
  batchId: 'batch-1',
  createdAt: '2026-11-29T18:00:00Z',
  smartEnabled: true,
  profileUsed: {
    id: 'prof-1',
    kind: 'GENERAL' as const,
    name: 'Perfil Geral',
  },
  totalItems: 1,
  sections: [
    {
      key: 'top_picks',
      title: 'Escolhas principais para você',
      items: [
        {
          id: 'rec-1',
          section: 'top_picks',
          rank: 1,
          score: 88,
          level: 'HIGH' as const,
          factors: {
            simple: 'Combina com seu gosto por Ficção Científica e notas altas.',
            detailed: [
              {
                dimension: 'GENRE',
                label: 'Ficção científica',
                impact: 4.2,
                reason: 'Peso positivo elevado no seu perfil',
              },
            ],
          },
          flags: { inWishlist: true },
          feedback: null,
          content: {
            id: 501,
            type: 'MOVIE' as const,
            tmdbId: 603,
            title: 'Blade Runner 2049',
            originalTitle: 'Blade Runner 2049',
            overview: null,
            releaseYear: 2017,
            releaseDate: '2017-10-06',
            status: 'RELEASED',
            runtimeMinutes: 164,
            posterPath: '/br2049.jpg',
            backdropPath: null,
            tmdbRating: 8.0,
            tmdbVoteCount: 12000,
            imdbRating: 8.0,
            effectiveBrAge: 14,
            genres: [{ id: 878, name: 'Ficção científica' }],
          },
        },
      ],
    },
  ],
};

describe('RecomendacoesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getRecommendationsMock.mockResolvedValue(SAMPLE_RECOMMENDATIONS);
    getTasteProfilesMock.mockResolvedValue({
      learningEnabled: true,
      profiles: [
        {
          id: 'prof-1',
          kind: 'GENERAL',
          name: 'Perfil Geral',
          isActive: true,
          learningSince: '2026-01-01T00:00:00Z',
        },
      ],
      activeProfile: null,
    });
    getRecommendationsHistoryMock.mockResolvedValue([
      { batchId: 'batch-1', createdAt: '2026-11-29T18:00:00Z', count: 1 },
    ]);
  });

  it('exibe compatibilidade com rótulo explícito de estimativa, expande fatores e envia feedback', async () => {
    sendRecommendationFeedbackMock.mockResolvedValue({});
    deleteRecommendationFeedbackMock.mockResolvedValue(undefined);
    generateRecommendationsMock.mockResolvedValue(SAMPLE_RECOMMENDATIONS);

    render(<RecomendacoesPage />);

    expect((await screen.findAllByText('Blade Runner 2049')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('88% compatível (estimativa)')).toBeInTheDocument();
    expect(screen.getByText('Nível Alta')).toBeInTheDocument();
    expect(screen.getAllByText('Na Watchlist').length).toBeGreaterThanOrEqual(1);

    // Expand "Ver por quê"
    fireEvent.click(screen.getAllByRole('button', { name: /Ver por quê/i })[0]);
    expect(screen.getByText(/Peso positivo elevado no seu perfil/i)).toBeInTheDocument();

    // Mark Relevant and then toggle off
    fireEvent.click(screen.getByRole('button', { name: 'Relevante' }));
    await waitFor(() => {
      expect(sendRecommendationFeedbackMock).toHaveBeenCalledWith({
        contentId: 501,
        recommendationId: 'rec-1',
        value: 'RELEVANT',
      });
    });

    fireEvent.click(screen.getByRole('button', { name: 'Relevante' }));
    await waitFor(() => {
      expect(deleteRecommendationFeedbackMock).toHaveBeenCalledWith(501);
    });

    // Generate new recommendations
    fireEvent.click(screen.getByRole('button', { name: /Gerar novas recomendações/i }));
    await waitFor(() => {
      expect(generateRecommendationsMock).toHaveBeenCalledWith({
        profileId: 'prof-1',
        type: undefined,
      });
    });
  });

  it('exibe mensagem informativa clara quando não houver novos candidatos disponíveis após exclusões', async () => {
    getRecommendationsMock.mockResolvedValue({
      batchId: 'batch-empty',
      createdAt: '2026-11-30T10:00:00Z',
      smartEnabled: true,
      profileUsed: {
        id: 'prof-1',
        kind: 'GENERAL' as const,
        name: 'Perfil Geral',
      },
      totalItems: 0,
      sections: [],
      emptyMessage:
        'Nenhum título novo disponível após aplicar suas exclusões (assistidos, Watchlist, séries em andamento, pulados, bloqueios e recomendações recentes).',
    });

    render(<RecomendacoesPage />);

    expect(await screen.findByText('Nenhum título novo disponível no momento')).toBeInTheDocument();
    expect(
      screen.getByText(/Nenhum título novo disponível após aplicar suas exclusões/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Ajustar preferências/i })).toBeInTheDocument();
  });

  it('permite avaliação rápida em baldes no card e remove imediatamente ao marcar Não relevante', async () => {
    updateLibraryItemMock.mockResolvedValue({});
    sendRecommendationFeedbackMock.mockResolvedValue({ ok: true, cooldownDays: 7 });

    render(<RecomendacoesPage />);

    expect((await screen.findAllByText('Blade Runner 2049')).length).toBeGreaterThanOrEqual(1);

    const ratingGroup = screen.getByRole('group', {
      name: 'Avaliação rápida de Blade Runner 2049',
    });
    fireEvent.click(within(ratingGroup).getByRole('button', { name: '6 baldes' }));

    await waitFor(() => {
      expect(updateLibraryItemMock).toHaveBeenCalledWith(501, {
        isWatched: true,
        rating: 6,
        liked: true,
        inWishlist: false,
      });
    });

    await waitFor(() => {
      expect(screen.queryByText('Blade Runner 2049')).not.toBeInTheDocument();
    });
  });

  it('alterna Watchlist com fundo azul e remove da Watchlist ao clicar novamente', async () => {
    updateLibraryItemMock.mockResolvedValue({});

    render(<RecomendacoesPage />);

    const watchlistBtn = await screen.findByRole('button', { name: '+ Watchlist' });
    expect(watchlistBtn).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(watchlistBtn);

    await waitFor(() => {
      expect(updateLibraryItemMock).toHaveBeenCalledWith(501, { inWishlist: true });
    });

    const activeBtn = await screen.findByRole('button', { name: 'Na Watchlist' });
    expect(activeBtn).toHaveAttribute('aria-pressed', 'true');
    expect(activeBtn.className).toContain('bg-[#2563EB]');

    fireEvent.click(activeBtn);

    await waitFor(() => {
      expect(updateLibraryItemMock).toHaveBeenCalledWith(501, { inWishlist: false });
    });
    expect(await screen.findByRole('button', { name: '+ Watchlist' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });
});
