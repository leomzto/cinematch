import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import HistoricoPage from '../page';

const getTimelineMock = vi.fn();
const deleteTimelineActivityMock = vi.fn();
const restoreTimelineActivityMock = vi.fn();
const getDiaryEntriesMock = vi.fn();
const createDiaryEntryMock = vi.fn();
const updateDiaryEntryMock = vi.fn();
const deleteDiaryEntryMock = vi.fn();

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
    getTimeline: (...args: unknown[]) => getTimelineMock(...args),
    deleteTimelineActivity: (...args: unknown[]) => deleteTimelineActivityMock(...args),
    restoreTimelineActivity: (...args: unknown[]) => restoreTimelineActivityMock(...args),
    getDiaryEntries: (...args: unknown[]) => getDiaryEntriesMock(...args),
    createDiaryEntry: (...args: unknown[]) => createDiaryEntryMock(...args),
    updateDiaryEntry: (...args: unknown[]) => updateDiaryEntryMock(...args),
    deleteDiaryEntry: (...args: unknown[]) => deleteDiaryEntryMock(...args),
  };
});

describe('HistoricoPage', () => {
  beforeEach(() => {
    getTimelineMock.mockReset();
    deleteTimelineActivityMock.mockReset();
    restoreTimelineActivityMock.mockReset();
    getDiaryEntriesMock.mockReset();
    createDiaryEntryMock.mockReset();
    updateDiaryEntryMock.mockReset();
    deleteDiaryEntryMock.mockReset();

    getTimelineMock.mockResolvedValue({
      items: [
        {
          id: 'act-1',
          type: 'MOVIE_WATCHED',
          occurredAt: '2026-11-28T18:00:00Z',
          hasTime: true,
          rating: 5,
          note: 'Sessão incrível no cinema.',
          metadata: null,
          deletedAt: null,
          content: {
            id: 101,
            type: 'MOVIE',
            tmdbId: 157336,
            title: 'Interestelar',
            originalTitle: 'Interstellar',
            overview: null,
            releaseYear: 2014,
            releaseDate: '2014-11-06',
            status: 'RELEASED',
            runtimeMinutes: 169,
            posterPath: '/interstellar.jpg',
            backdropPath: null,
            tmdbRating: 8.6,
            tmdbVoteCount: 34000,
            imdbRating: 8.7,
            effectiveBrAge: 10,
            genres: [],
          },
          episode: null,
          sessionId: null,
        },
      ],
      total: 1,
      page: 1,
      limit: 20,
    });

    getDiaryEntriesMock.mockResolvedValue({
      items: [
        {
          id: 'd-1',
          entryDate: '2026-11-28',
          body: 'Reassisti Interestelar e a trilha do Hans Zimmer continua impecável.',
          contentId: 101,
          sessionId: null,
          activityId: null,
          content: null,
          createdAt: '2026-11-28T20:00:00Z',
          updatedAt: '2026-11-28T20:00:00Z',
        },
      ],
      total: 1,
      page: 1,
      limit: 20,
    });
  });

  it('permite soft-delete com Desfazer na Linha do Tempo e alternar para Diário com busca e criação', async () => {
    deleteTimelineActivityMock.mockResolvedValue(undefined);
    restoreTimelineActivityMock.mockResolvedValue({});
    createDiaryEntryMock.mockResolvedValue({
      id: 'd-2',
      entryDate: '2026-11-29',
      body: 'Nova entrada pessoal',
      contentId: null,
      sessionId: null,
      activityId: null,
      content: null,
      createdAt: '2026-11-29T10:00:00Z',
      updatedAt: '2026-11-29T10:00:00Z',
    });

    render(<HistoricoPage />);

    expect(await screen.findByText(/Interestelar \(2014\)/)).toBeInTheDocument();

    // Soft-delete timeline item + undo
    fireEvent.click(screen.getByRole('button', { name: /Remover atividade/i }));
    await waitFor(() => {
      expect(deleteTimelineActivityMock).toHaveBeenCalledWith('act-1');
    });

    const undoBtn = await screen.findByRole('button', { name: /Desfazer exclusão/i });
    fireEvent.click(undoBtn);
    await waitFor(() => {
      expect(restoreTimelineActivityMock).toHaveBeenCalledWith('act-1');
    });

    // Switch to Diary tab
    fireEvent.click(screen.getByRole('tab', { name: 'Diário' }));
    expect(await screen.findByText(/trilha do Hans Zimmer/i)).toBeInTheDocument();

    // Portuguese FTS search
    fireEvent.change(screen.getByLabelText('Buscar no diário'), {
      target: { value: 'Zimmer' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Buscar no diário' }));
    await waitFor(() => {
      expect(getDiaryEntriesMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ q: 'Zimmer' }),
      );
    });

    // Create new diary entry
    fireEvent.click(screen.getByRole('button', { name: /Nova entrada/i }));
    fireEvent.change(screen.getByLabelText('Texto da entrada'), {
      target: { value: 'Nova entrada pessoal' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar entrada' }));
    await waitFor(() => {
      expect(createDiaryEntryMock).toHaveBeenCalledWith(
        expect.objectContaining({ body: 'Nova entrada pessoal' }),
      );
    });
  });

  it('exibe badge de plataforma nos itens, filtra por plataforma e aplica preset Últimos 7 dias', async () => {
    getTimelineMock.mockResolvedValue({
      items: [
        {
          id: 'act-platform-1',
          type: 'EPISODE_WATCHED',
          occurredAt: '2026-12-20T21:00:00Z',
          hasTime: true,
          rating: null,
          note: null,
          metadata: { platform: 'Android TV' },
          deletedAt: null,
          content: {
            id: 102,
            type: 'SERIES',
            tmdbId: 1396,
            title: 'Breaking Bad',
            originalTitle: 'Breaking Bad',
            overview: null,
            releaseYear: 2008,
            releaseDate: '2008-01-20',
            status: 'ENDED',
            runtimeMinutes: 45,
            posterPath: '/bb.jpg',
            backdropPath: null,
            tmdbRating: 8.9,
            tmdbVoteCount: 14000,
            imdbRating: 9.5,
            effectiveBrAge: 16,
            genres: [],
          },
          episode: null,
          sessionId: 'sess-tv-1',
        },
      ],
      total: 1,
      page: 1,
      limit: 20,
    });

    render(<HistoricoPage />);

    expect(await screen.findByText(/Breaking Bad \(2008\)/)).toBeInTheDocument();
    expect(screen.getAllByText('Android TV').length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText('Plataforma'), {
      target: { value: 'Claquet TV+ (Android TV)' },
    });

    await waitFor(() => {
      expect(getTimelineMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ platform: 'Claquet TV+ (Android TV)' }),
        expect.any(Object),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Últimos 7 dias' }));
    await waitFor(() => {
      expect(getTimelineMock).toHaveBeenLastCalledWith(
        expect.objectContaining({
          dateFrom: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
          dateTo: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        }),
        expect.any(Object),
      );
    });
  });

  it('Escape dentro do campo de busca limpa apenas a busca sem apagar outros filtros e suporta modo Calendário', async () => {
    render(<HistoricoPage />);
    expect(await screen.findByText(/Interestelar \(2014\)/)).toBeInTheDocument();

    const platformSelect = screen.getByLabelText('Plataforma') as HTMLSelectElement;
    fireEvent.change(platformSelect, { target: { value: 'Claquet TV+ (Android TV)' } });
    expect(platformSelect.value).toBe('Claquet TV+ (Android TV)');

    const searchInput = screen.getByLabelText('Filtrar histórico por título') as HTMLInputElement;
    searchInput.focus();
    fireEvent.change(searchInput, { target: { value: 'Inter' } });
    expect(searchInput.value).toBe('Inter');

    fireEvent.keyDown(searchInput, { key: 'Escape' });
    expect(searchInput.value).toBe('');
    expect(platformSelect.value).toBe('Claquet TV+ (Android TV)');

    // Alterna para visualização em Calendário
    fireEvent.click(screen.getByRole('button', { name: 'Calendário' }));
    expect(await screen.findByRole('button', { name: 'Mês anterior' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Próximo mês' })).toBeInTheDocument();
  });
});
