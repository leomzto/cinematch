import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CineStreamHomePage from '../page';
import { CineStreamPlayer } from '@/components/cinestream/CineStreamPlayer';
import {
  getSavedPlaybackProgress,
  loadContinueWatchingList,
  mergeRemotePlaybackProgress,
  savePlaybackProgress,
} from '@/lib/cinestream-api';

const listCinestreamAddonsMock = vi.fn();
const getCinestreamAddonCatalogMock = vi.fn();
const importCinestreamAddonMock = vi.fn();
const updateCinestreamAddonPreferenceMock = vi.fn();
const removeCinestreamAddonMock = vi.fn();

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    isLoading: false,
    user: { id: 'u1', name: 'Leo' },
  }),
}));

vi.mock('@/lib/cinestream-addons-api', () => ({
  listCinestreamAddons: (...args: unknown[]) => listCinestreamAddonsMock(...args),
  getCinestreamAddonCatalog: (...args: unknown[]) => getCinestreamAddonCatalogMock(...args),
  importCinestreamAddon: (...args: unknown[]) => importCinestreamAddonMock(...args),
  updateCinestreamAddonPreference: (...args: unknown[]) =>
    updateCinestreamAddonPreferenceMock(...args),
  removeCinestreamAddon: (...args: unknown[]) => removeCinestreamAddonMock(...args),
}));

describe('CineStream Frontend (/stream & Player)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    listCinestreamAddonsMock.mockReset();
    getCinestreamAddonCatalogMock.mockReset();
    importCinestreamAddonMock.mockReset();
    updateCinestreamAddonPreferenceMock.mockReset();
    removeCinestreamAddonMock.mockReset();

    listCinestreamAddonsMock.mockResolvedValue({ items: [] });
    getCinestreamAddonCatalogMock.mockResolvedValue({ shelves: [], errors: [] });
  });

  it('abre na modalidade Add-ons por padrão com FenixFlix, BXStreams, importação Stremio e sem tags de add-on nos pôsteres', async () => {
    listCinestreamAddonsMock.mockResolvedValue({
      items: [
        {
          id: 'addon-fenix',
          addonKey: 'global:com.fenixflix',
          manifestId: 'com.fenixflix',
          name: 'FenixFlix',
          version: '1.3.2',
          description: 'Add-on global FenixFlix',
          logoUrl: null,
          protocol: 'STREMIO',
          trustLevel: 'GLOBAL_DEFAULT',
          status: 'ACTIVE',
          isGlobalDefault: true,
          isBlocked: false,
          blockReason: null,
          enabledForUser: true,
          priority: 100,
          canUninstall: false,
          configurable: false,
          resources: ['stream', 'catalog', 'meta'],
          types: ['movie', 'series'],
          catalogsCount: 6,
          lastError: null,
        },
        {
          id: 'addon-bxstreams',
          addonKey: 'global:com.bxstreams',
          manifestId: 'com.bxstreams',
          name: 'BXStreams',
          version: '1.0.3',
          description: 'BXStreams Stremio',
          logoUrl: null,
          protocol: 'STREMIO',
          trustLevel: 'GLOBAL_DEFAULT',
          status: 'ACTIVE',
          isGlobalDefault: true,
          isBlocked: false,
          blockReason: null,
          enabledForUser: true,
          priority: 90,
          canUninstall: false,
          configurable: false,
          resources: ['stream'],
          types: ['movie', 'series'],
          catalogsCount: 0,
          lastError: null,
        },
      ],
    });
    getCinestreamAddonCatalogMock.mockResolvedValue({
      shelves: [
        {
          id: 'addon-fenix:movie:populares_fenix',
          addonId: 'addon-fenix',
          addonKey: 'global:com.fenixflix',
          addonName: 'FenixFlix',
          title: 'Filmes Populares · FenixFlix',
          items: [
            {
              addonKey: 'global:com.fenixflix',
              addonName: 'FenixFlix',
              externalId: 'tt0137523',
              imdbId: 'tt0137523',
              tmdbId: 550,
              type: 'MOVIE',
              title: 'Clube da Luta',
              posterUrl: 'https://image.tmdb.org/t/p/w342/fight.jpg',
              backdropUrl: 'https://image.tmdb.org/t/p/w1280/fight-bg.jpg',
              overview: 'Drama cult.',
              releaseYear: 1999,
              contentId: 101,
              tmdbRating: 8.4,
              effectiveBrAge: 18,
            },
          ],
        },
      ],
      errors: [{ addonId: 'addon-broken', addonName: 'Addon Externo', message: 'Timeout 8s' }],
    });
    updateCinestreamAddonPreferenceMock.mockResolvedValue({ addon: { id: 'addon-fenix' } });
    importCinestreamAddonMock.mockResolvedValue({
      addon: { id: 'addon-custom', name: 'Meu Add-on' },
    });

    render(<CineStreamHomePage />);

    const addonsTab = screen.getByRole('tab', { name: 'Add-ons' });
    const storeTab = screen.getByRole('tab', { name: 'Loja de Addons' });
    expect(addonsTab).toHaveAttribute('aria-selected', 'true');
    expect(storeTab).toHaveAttribute('aria-selected', 'false');
    expect(screen.queryByRole('tab', { name: 'Provedores nativos' })).not.toBeInTheDocument();

    expect(await screen.findByRole('heading', { name: 'FenixFlix' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'BXStreams' })).toBeInTheDocument();
    expect(screen.getByText('Filmes Populares · FenixFlix')).toBeInTheDocument();
    expect(screen.getByText(/Timeout 8s/i)).toBeInTheDocument();
    expect(screen.getAllByText('8.4').length).toBeGreaterThan(0);

    // Toggle individual de preferência do add-on
    const toggleButtons = screen.getAllByRole('button', { name: 'Ativo' });
    fireEvent.click(toggleButtons[0]);
    await waitFor(() => {
      expect(updateCinestreamAddonPreferenceMock).toHaveBeenCalledWith('addon-fenix', {
        enabled: false,
      });
    });

    // Importação por URL de manifesto Stremio
    fireEvent.click(screen.getByRole('button', { name: /Adicionar add-on/i }));
    const manifestInput = screen.getByLabelText(/URL do manifesto Stremio/i);
    fireEvent.change(manifestInput, {
      target: { value: 'https://meuaddon.example.org/manifest.json' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Importar add-on/i }));
    await waitFor(() => {
      expect(importCinestreamAddonMock).toHaveBeenCalledWith(
        'https://meuaddon.example.org/manifest.json',
      );
    });
  });

  it('player diferencia áudio e legenda WebVTT PT-BR, avisa sem dublagem e conclui sem nota automática', () => {
    const onComplete = vi.fn();

    render(
      <CineStreamPlayer
        title="Clube da Luta"
        sources={[
          {
            providerId: 'addon:global:com.fenixflix',
            providerName: 'FenixFlix',
            kind: 'DIRECT_PLAYBACK',
            format: 'MP4',
            url: 'https://cdn.example.com/movie.mp4',
            quality: '1080p',
            audioTracks: [
              { code: 'en', label: 'Inglês', isDubbed: false, isDefault: true },
            ],
            subtitleTracks: [
              {
                code: 'pt-BR',
                label: 'Português (Brasil)',
                format: 'vtt',
                url: 'https://cdn.example.com/pt-br.vtt',
                isDefault: true,
              },
            ],
          },
        ]}
        audioNotice="Áudio dublado em português (PT-BR) não confirmado para estas fontes; reproduzindo com legendas em PT-BR."
        onPlaybackComplete={onComplete}
      />,
    );

    expect(
      screen.getByText(/Áudio dublado em português \(PT-BR\) não confirmado/i),
    ).toBeInTheDocument();

    const audioSelect = screen.getByLabelText('Selecionar idioma de áudio') as HTMLSelectElement;
    const subtitleSelect = screen.getByLabelText('Selecionar legenda') as HTMLSelectElement;

    expect(audioSelect.value).toBe('en:orig');
    expect(subtitleSelect.value).toBe('pt-BR:vtt');

    fireEvent.click(screen.getByRole('button', { name: /Concluir e registrar sessão/i }));
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('deduplica Continuar assistindo mantendo apenas o último episódio assistido por série e preservando progresso por episódio', async () => {
    savePlaybackProgress({
      userId: 'u1',
      contentId: 2522,
      type: 'SERIES',
      title: 'The Pitt',
      posterPath: null,
      backdropPath: '/the-pitt.jpg',
      positionSeconds: 120,
      durationSeconds: 3600,
      updatedAt: '2026-12-07T02:00:00.000Z',
    });
    savePlaybackProgress({
      userId: 'u1',
      contentId: 2522,
      type: 'SERIES',
      title: 'The Pitt',
      posterPath: null,
      backdropPath: '/the-pitt.jpg',
      seasonNumber: 1,
      episodeNumber: 1,
      positionSeconds: 0,
      durationSeconds: 3000,
      updatedAt: '2026-12-07T02:10:00.000Z',
    });
    savePlaybackProgress({
      userId: 'u1',
      contentId: 2522,
      type: 'SERIES',
      title: 'The Pitt',
      posterPath: null,
      backdropPath: '/the-pitt.jpg',
      seasonNumber: 2,
      episodeNumber: 1,
      positionSeconds: 1800,
      durationSeconds: 3000,
      updatedAt: '2026-12-07T02:20:00.000Z',
    });
    savePlaybackProgress({
      userId: 'u1',
      contentId: 2522,
      type: 'SERIES',
      title: 'The Pitt',
      posterPath: null,
      backdropPath: '/the-pitt.jpg',
      seasonNumber: 2,
      episodeNumber: 2,
      positionSeconds: 0,
      durationSeconds: 3100,
      updatedAt: '2026-12-07T02:35:00.000Z',
    });
    savePlaybackProgress({
      userId: 'u1',
      contentId: 2466,
      type: 'MOVIE',
      title: 'Mayday',
      posterPath: null,
      backdropPath: '/mayday.jpg',
      positionSeconds: 480,
      durationSeconds: 6000,
      updatedAt: '2026-12-07T02:30:00.000Z',
    });

    const deduplicated = loadContinueWatchingList('u1');
    expect(deduplicated).toHaveLength(2);
    expect(deduplicated[0]?.contentId).toBe(2522);
    expect(deduplicated[0]?.seasonNumber).toBe(2);
    expect(deduplicated[0]?.episodeNumber).toBe(2);
    expect(deduplicated[1]?.contentId).toBe(2466);

    // Progresso individual dos episódios anteriores continua preservado ao retomar um episódio específico
    expect(getSavedPlaybackProgress(2522, 2, 1, 'u1')?.positionSeconds).toBe(1800);

    render(<CineStreamHomePage />);

    expect(await screen.findByText('Continuar assistindo')).toBeInTheDocument();
    expect(screen.getAllByText('The Pitt')).toHaveLength(1);
    expect(screen.getByText('T2 · E2 · 0%')).toBeInTheDocument();
    expect(screen.queryByText('T2 · E1 · 60%')).not.toBeInTheDocument();
    expect(screen.queryByText('T1 · E1 · 0%')).not.toBeInTheDocument();
  });

  it('mescla progresso remoto de outro dispositivo mantendo o registro mais recente por episódio e deduplicando Continuar assistindo', () => {
    // Registro local antigo do T2E1
    savePlaybackProgress({
      userId: 'u1',
      contentId: 2522,
      type: 'SERIES',
      title: 'The Pitt',
      posterPath: null,
      backdropPath: '/the-pitt.jpg',
      seasonNumber: 2,
      episodeNumber: 1,
      positionSeconds: 300,
      durationSeconds: 3000,
      updatedAt: '2026-12-07T01:00:00.000Z',
    });

    // Progresso feito no outro dispositivo (mobile) é mais recente: T2E1 avançado + novo T2E2 + filme exclusivo local mais novo
    savePlaybackProgress({
      userId: 'u1',
      contentId: 2466,
      type: 'MOVIE',
      title: 'Mayday',
      posterPath: null,
      backdropPath: '/mayday.jpg',
      positionSeconds: 900,
      durationSeconds: 6000,
      updatedAt: '2026-12-07T02:15:00.000Z',
    });

    const merged = mergeRemotePlaybackProgress('u1', [
      {
        userId: 'u1',
        contentId: 2522,
        type: 'SERIES',
        title: 'The Pitt',
        posterPath: null,
        backdropPath: '/the-pitt.jpg',
        seasonNumber: 2,
        episodeNumber: 1,
        positionSeconds: 1800,
        durationSeconds: 3000,
        updatedAt: '2026-12-07T02:10:00.000Z',
      },
      {
        userId: 'u1',
        contentId: 2522,
        type: 'SERIES',
        title: 'The Pitt',
        posterPath: null,
        backdropPath: '/the-pitt.jpg',
        seasonNumber: 2,
        episodeNumber: 2,
        positionSeconds: 620,
        durationSeconds: 3100,
        updatedAt: '2026-12-07T02:40:00.000Z',
      },
    ]);

    expect(merged.continueWatching).toHaveLength(2);
    expect(merged.continueWatching[0]).toMatchObject({
      contentId: 2522,
      seasonNumber: 2,
      episodeNumber: 2,
      positionSeconds: 620,
    });
    expect(merged.continueWatching[1]).toMatchObject({
      contentId: 2466,
      positionSeconds: 900,
    });
    expect(getSavedPlaybackProgress(2522, 2, 1, 'u1')?.positionSeconds).toBe(1800);
    expect(merged.pendingSync.map((e) => e.contentId)).toEqual([2466]);
  });
});
