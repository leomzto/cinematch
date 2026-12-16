import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import NotificacoesPage from '../page';

const getNotificationsMock = vi.fn();
const markNotificationReadMock = vi.fn();
const markAllNotificationsReadMock = vi.fn();
const deleteNotificationMock = vi.fn();
const evaluateNotificationsMock = vi.fn();
const getReleaseAlertsMock = vi.fn();
const deactivateReleaseAlertMock = vi.fn();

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
    getNotifications: (...args: unknown[]) => getNotificationsMock(...args),
    markNotificationRead: (...args: unknown[]) => markNotificationReadMock(...args),
    markAllNotificationsRead: (...args: unknown[]) => markAllNotificationsReadMock(...args),
    deleteNotification: (...args: unknown[]) => deleteNotificationMock(...args),
    evaluateNotifications: (...args: unknown[]) => evaluateNotificationsMock(...args),
    getReleaseAlerts: (...args: unknown[]) => getReleaseAlertsMock(...args),
    deactivateReleaseAlert: (...args: unknown[]) => deactivateReleaseAlertMock(...args),
  };
});

describe('NotificacoesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getNotificationsMock.mockResolvedValue({
      items: [
        {
          id: 'notif-1',
          category: 'NEW_EPISODE',
          title: 'Novo episódio disponível',
          body: 'S02E01 de Severance já estreou.',
          contentId: 101,
          link: '/conteudo/101',
          dedupeKey: 'ep-101',
          readAt: null,
          createdAt: '2026-11-29T18:00:00Z',
        },
      ],
      unreadCount: 1,
      total: 1,
      page: 1,
      limit: 20,
    });
    getReleaseAlertsMock.mockResolvedValue([
      {
        contentId: 202,
        createdAt: '2026-11-20T10:00:00Z',
        content: {
          id: 202,
          type: 'MOVIE',
          tmdbId: 999,
          title: 'Duna: Messias',
          originalTitle: 'Dune: Messiah',
          overview: null,
          releaseYear: 2026,
          releaseDate: '2026-12-18',
          status: 'POST_PRODUCTION',
          runtimeMinutes: null,
          posterPath: '/dune3.jpg',
          backdropPath: null,
          tmdbRating: null,
          tmdbVoteCount: null,
          imdbRating: null,
          effectiveBrAge: 14,
          genres: [],
        },
      },
    ]);
  });

  it('lista notificações, avalia novos lançamentos e gerencia alertas N6 na aba de alertas', async () => {
    markNotificationReadMock.mockResolvedValue({});
    evaluateNotificationsMock.mockResolvedValue({ created: 1 });
    deactivateReleaseAlertMock.mockResolvedValue({ active: false, contentId: 202 });

    render(<NotificacoesPage />);

    expect(await screen.findByText('Novo episódio disponível')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Marcar como lida/i }));
    await waitFor(() => {
      expect(markNotificationReadMock).toHaveBeenCalledWith('notif-1');
    });

    fireEvent.click(
      screen.getByRole('button', { name: /Verificar novos lançamentos\/episódios/i }),
    );
    await waitFor(() => {
      expect(evaluateNotificationsMock).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByRole('tab', { name: /Alertas de lançamento/i }));
    expect(await screen.findByText('Duna: Messias')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Desativar alerta/i }));
    await waitFor(() => {
      expect(deactivateReleaseAlertMock).toHaveBeenCalledWith(202);
    });
  });
});
