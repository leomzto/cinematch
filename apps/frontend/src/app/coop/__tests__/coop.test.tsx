import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CoopLobbyPage from '../page';
import CoopRoomPage from '../[code]/page';

const pushMock = vi.fn();
const socketOnMock = vi.fn();
const socketOffMock = vi.fn();
const socketEmitMock = vi.fn();
const socketDisconnectMock = vi.fn();

const getCoopRoomsMock = vi.fn();
const createCoopRoomMock = vi.fn();
const joinCoopRoomMock = vi.fn();
const getCoopRoomMock = vi.fn();
const voteCoopRoundMock = vi.fn();
const chooseCoopRoundMock = vi.fn();
const getGenresMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
  useParams: () => ({ code: 'CINE99' }),
}));

vi.mock('socket.io-client', () => ({
  io: () => ({
    connected: true,
    on: (...args: unknown[]) => socketOnMock(...args),
    off: (...args: unknown[]) => socketOffMock(...args),
    emit: (...args: unknown[]) => socketEmitMock(...args),
    disconnect: (...args: unknown[]) => socketDisconnectMock(...args),
  }),
}));

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', email: 'leo@cinematch.app', displayName: 'Leo' },
    isAuthenticated: true,
    isLoading: false,
  }),
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    getStoredTokens: () => ({ accessToken: 'tok-coop', refreshToken: 'ref-coop' }),
    getCoopRooms: (...args: unknown[]) => getCoopRoomsMock(...args),
    createCoopRoom: (...args: unknown[]) => createCoopRoomMock(...args),
    joinCoopRoom: (...args: unknown[]) => joinCoopRoomMock(...args),
    getCoopRoom: (...args: unknown[]) => getCoopRoomMock(...args),
    voteCoopRound: (...args: unknown[]) => voteCoopRoundMock(...args),
    chooseCoopRound: (...args: unknown[]) => chooseCoopRoundMock(...args),
    getGenres: (...args: unknown[]) => getGenresMock(...args),
  };
});

const SAMPLE_CARD = {
  id: 77,
  type: 'MOVIE' as const,
  tmdbId: 550,
  title: 'Clube da Luta',
  originalTitle: 'Fight Club',
  overview: 'Um filme cult.',
  releaseYear: 1999,
  releaseDate: '1999-10-15',
  status: 'RELEASED',
  runtimeMinutes: 139,
  posterPath: '/fight.jpg',
  backdropPath: null,
  tmdbRating: 8.4,
  tmdbVoteCount: 28000,
  imdbRating: 8.8,
  effectiveBrAge: 18,
  genres: [{ id: 18, name: 'Drama' }],
};

describe('Modo Coop pages', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getGenresMock.mockResolvedValue([{ id: 18, name: 'Drama' }]);
  });

  it('permite criar e entrar em sala no lobby /coop', async () => {
    getCoopRoomsMock.mockResolvedValue([
      {
        id: 'r1',
        code: 'CINE99',
        status: 'OPEN',
        ownerId: 'user-1',
        inviteExpiresAt: null,
        createdAt: '2026-11-29T18:00:00Z',
        closedAt: null,
        participantCount: 2,
      },
    ]);
    joinCoopRoomMock.mockResolvedValue({ code: 'XYZ123' });

    render(<CoopLobbyPage />);
    expect(await screen.findByText('CINE99')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Código da sala'), { target: { value: 'xyz123' } });
    fireEvent.click(screen.getByRole('button', { name: /Entrar na sala/i }));

    await waitFor(() => {
      expect(joinCoopRoomMock).toHaveBeenCalledWith({ code: 'XYZ123', alias: undefined });
      expect(pushMock).toHaveBeenCalledWith('/coop/XYZ123');
    });
  });

  it('conecta via Socket.IO, vota no deck ativo e exibe match na sala /coop/[code]', async () => {
    getCoopRoomMock.mockResolvedValue({
      id: 'room-1',
      code: 'CINE99',
      status: 'OPEN',
      ownerId: 'user-1',
      inviteExpiresAt: null,
      createdAt: '2026-11-29T18:00:00Z',
      closedAt: null,
      myParticipantId: 'p1',
      participants: [
        {
          id: 'p1',
          userId: 'user-1',
          alias: null,
          displayName: 'Leo',
          joinedAt: '2026-11-29T18:00:00Z',
          leftAt: null,
          isOwner: true,
        },
        {
          id: 'p2',
          userId: 'user-2',
          alias: 'Bia',
          displayName: 'Beatriz',
          joinedAt: '2026-11-29T18:01:00Z',
          leftAt: null,
          isOwner: false,
        },
      ],
      activeRound: {
        id: 'rnd-1',
        number: 1,
        status: 'ACTIVE',
        endReason: null,
        participantCount: 2,
        requiredVotes: 2,
        targetMatches: 3,
        matchCount: 0,
        filters: null,
        chosenContentId: null,
        chosenMethod: null,
        chosenAt: null,
        startedAt: '2026-11-29T18:02:00Z',
        endedAt: null,
        myVotesCount: 0,
        deck: [
          {
            contentId: 77,
            position: 0,
            matchedAt: null,
            content: SAMPLE_CARD,
          },
        ],
        matches: [],
      },
      recentRounds: [],
    });
    voteCoopRoundMock.mockResolvedValue({
      vote: { contentId: 77, liked: true },
      matchCreated: true,
      roundStatus: 'ACTIVE',
      endReason: null,
      matchCount: 1,
    });

    render(<CoopRoomPage />);

    expect(await screen.findByText('Clube da Luta')).toBeInTheDocument();
    expect(socketEmitMock).toHaveBeenCalledWith('join_room', { code: 'CINE99' });
    expect(screen.getByText('Tempo real conectado')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Curtir/i }));
    await waitFor(() => {
      expect(voteCoopRoundMock).toHaveBeenCalledWith('CINE99', 'rnd-1', {
        contentId: 77,
        liked: true,
      });
    });
  });
});
