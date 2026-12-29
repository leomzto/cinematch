import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import {
  mergeRemotePlaybackProgress,
  removePlaybackProgress,
  savePlaybackProgress,
  loadContinueWatchingList,
  type CinestreamContinueWatchingEntry,
} from '@/lib/cinestream-api';
import { PosterCard } from '@/components/content/PosterCard';
import { TVTrailerModal } from '@/components/tv/TVTrailerModal';
import * as nativeDownloads from '@/lib/native-downloads';
import * as quickDownload from '@/lib/quick-download';
import * as cinestreamApi from '@/lib/cinestream-api';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock('@/lib/native-downloads', () => ({
  isOfflineDownloadSupported: vi.fn(async () => true),
}));

vi.mock('@/lib/quick-download', () => ({
  startQuickMovieDownload: vi.fn(async () => ({ ok: true })),
  startQuickSeriesDownload: vi.fn(async () => ({ enqueued: 2 })),
}));

describe('5 Bugs Fixes — Continue Watching, Mobile Long-Press Download & In-App Trailers', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('mergeRemotePlaybackProgress respeita dismissedContentIds e mantém ordenação determinística', () => {
    const userId = 'u-sync-1';
    const base: CinestreamContinueWatchingEntry = {
      userId,
      contentId: 10,
      type: 'MOVIE',
      title: 'Filme A',
      posterPath: null,
      backdropPath: null,
      positionSeconds: 120,
      durationSeconds: 3600,
      completed: false,
      updatedAt: '2026-12-28T10:00:00.000Z',
    };

    savePlaybackProgress(base);
    removePlaybackProgress(10, userId);

    const remoteItems: CinestreamContinueWatchingEntry[] = [
      { ...base, contentId: 10, title: 'Filme A' },
      { ...base, contentId: 20, title: 'Filme B', updatedAt: '2026-12-28T12:00:00.000Z' },
      { ...base, contentId: 50, title: 'Filme C', updatedAt: '2026-12-28T12:00:00.000Z' },
      { ...base, contentId: 30, title: 'Filme D', updatedAt: '2026-12-28T11:00:00.000Z' },
    ];

    const merged = mergeRemotePlaybackProgress(userId, remoteItems, [10]);
    expect(merged.continueWatching.map((i) => i.contentId)).toEqual([50, 20, 30]);
    expect(merged.pendingSync).toHaveLength(0);
    expect(loadContinueWatchingList(userId).map((i) => i.contentId)).toEqual([50, 20, 30]);
  });

  it('PosterCard Mobile: long-press exibe Baixar e inicia download rápido de filme sem abrir player', async () => {
    vi.useFakeTimers();
    vi.mocked(nativeDownloads.isOfflineDownloadSupported).mockResolvedValue(true);

    const { container } = render(
      <PosterCard
        item={{
          id: 701,
          tmdbId: 701,
          type: 'MOVIE',
          title: 'Filme Offline',
          originalTitle: 'Offline Movie',
          posterPath: '/p.jpg',
          releaseYear: 2026,
          tmdbRating: 8.1,
          effectiveBrAge: 12,
        } as any}
        onQuickActions={vi.fn()}
      />,
    );

    await act(async () => {
      await Promise.resolve();
    });

    const card = container.firstElementChild as HTMLElement;
    fireEvent.pointerDown(card, { pointerType: 'touch', clientX: 10, clientY: 10 });
    act(() => {
      vi.advanceTimersByTime(520);
    });

    const downloadBtn = screen.getByRole('button', { name: /Baixar/i });
    expect(downloadBtn).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(downloadBtn);
      await Promise.resolve();
    });

    expect(quickDownload.startQuickMovieDownload).toHaveBeenCalledWith(
      expect.objectContaining({ contentId: 701, title: 'Filme Offline' }),
    );
  });

  it('PosterCard Mobile: long-press em série abre seletor de episódio/temporada sem navegar para o player', async () => {
    vi.useFakeTimers();
    vi.mocked(nativeDownloads.isOfflineDownloadSupported).mockResolvedValue(true);
    const detailSpy = vi
      .spyOn(cinestreamApi, 'getCinestreamTitleDetail')
      .mockResolvedValue({
        seasons: [
          {
            seasonNumber: 1,
            name: 'Temporada 1',
            episodeCount: 2,
            airDate: null,
            posterPath: null,
            episodes: [
              { episodeNumber: 1, name: 'Piloto', overview: '', airDate: null, runtimeMinutes: 45, stillPath: null, tmdbRating: null },
              { episodeNumber: 2, name: 'Segundo', overview: '', airDate: null, runtimeMinutes: 45, stillPath: null, tmdbRating: null },
            ],
          },
        ],
      } as any);

    const { container } = render(
      <PosterCard
        item={{
          id: 801,
          tmdbId: 801,
          type: 'SERIES',
          title: 'Série Offline',
          originalTitle: 'Offline Series',
          posterPath: '/s.jpg',
          releaseYear: 2026,
          tmdbRating: 8.5,
          effectiveBrAge: 14,
        } as any}
        onQuickActions={vi.fn()}
      />,
    );

    await act(async () => {
      await Promise.resolve();
    });

    const card = container.firstElementChild as HTMLElement;
    fireEvent.pointerDown(card, { pointerType: 'touch', clientX: 10, clientY: 10 });
    act(() => {
      vi.advanceTimersByTime(520);
    });

    const downloadBtn = screen.getByRole('button', { name: /Baixar/i });
    await act(async () => {
      fireEvent.click(downloadBtn);
      await Promise.resolve();
    });

    expect(detailSpy).toHaveBeenCalledWith(801);
    vi.useRealTimers();
    await waitFor(() => {
      expect(screen.getByText(/Baixar Temporada 1 inteira/i)).toBeInTheDocument();
    });
  });

  it('TVTrailerModal: reproduz trailer in-app sem window.open e restaura foco ao fechar com Escape', () => {
    vi.useFakeTimers();
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    const triggerBtn = document.createElement('button');
    document.body.appendChild(triggerBtn);
    const onClose = vi.fn();

    render(
      <TVTrailerModal
        videoKey="dQw4w9WgXcQ"
        title="Filme Trailer"
        returnFocusEl={triggerBtn}
        onClose={onClose}
      />,
    );

    const iframe = screen.getByTitle('Trailer de Filme Trailer') as HTMLIFrameElement;
    expect(iframe.src).toContain('/tv/trailer?v=dQw4w9WgXcQ');
    expect(openSpy).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(40);
    });
    expect(document.activeElement).toBe(triggerBtn);
    triggerBtn.remove();
    openSpy.mockRestore();
  });
});
