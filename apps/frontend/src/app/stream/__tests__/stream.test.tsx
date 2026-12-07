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

const getCinestreamCatalogMock = vi.fn();
const listCinestreamAddonsMock = vi.fn();
const getCinestreamAddonCatalogMock = vi.fn();
const importCinestreamAddonMock = vi.fn();
const updateCinestreamAddonPreferenceMock = vi.fn();
const removeCinestreamAddonMock = vi.fn();
const createSessionMock = vi.fn();
const updateLibraryItemMock = vi.fn();
const deleteRemotePlaybackProgressMock = vi.fn();

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    isLoading: false,
    user: { id: 'u1', name: 'Leo' },
  }),
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    createSession: (...args: unknown[]) => createSessionMock(...args),
    updateLibraryItem: (...args: unknown[]) => updateLibraryItemMock(...args),
  };
});

vi.mock('@/lib/cinestream-api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/cinestream-api')>();
  return {
    ...actual,
    getCinestreamCatalog: (...args: unknown[]) => getCinestreamCatalogMock(...args),
    deleteRemotePlaybackProgress: (...args: unknown[]) =>
      deleteRemotePlaybackProgressMock(...args),
  };
});

vi.mock('@/lib/cinestream-addons-api', () => ({
  listCinestreamAddons: (...args: unknown[]) => listCinestreamAddonsMock(...args),
  getCinestreamAddonCatalog: (...args: unknown[]) => getCinestreamAddonCatalogMock(...args),
  importCinestreamAddon: (...args: unknown[]) => importCinestreamAddonMock(...args),
  updateCinestreamAddonPreference: (...args: unknown[]) =>
    updateCinestreamAddonPreferenceMock(...args),
  removeCinestreamAddon: (...args: unknown[]) => removeCinestreamAddonMock(...args),
}));

describe('Claquet TV+ Frontend (/stream & Player)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    getCinestreamCatalogMock.mockReset();
    listCinestreamAddonsMock.mockReset();
    getCinestreamAddonCatalogMock.mockReset();
    importCinestreamAddonMock.mockReset();
    updateCinestreamAddonPreferenceMock.mockReset();
    removeCinestreamAddonMock.mockReset();
    createSessionMock.mockReset();
    updateLibraryItemMock.mockReset();
    deleteRemotePlaybackProgressMock.mockReset();

    createSessionMock.mockResolvedValue({ id: 'sess-1' });
    updateLibraryItemMock.mockResolvedValue({ ok: true });
    deleteRemotePlaybackProgressMock.mockResolvedValue(true);

    getCinestreamCatalogMock.mockResolvedValue({
      hero: null,
      shelves: [],
      genres: [],
      providers: [],
      providerErrors: [],
    });
    listCinestreamAddonsMock.mockResolvedValue({ items: [] });
    getCinestreamAddonCatalogMock.mockResolvedValue({ shelves: [], errors: [] });
  });

  it('usa ordem Tudo -> Filmes -> Séries, alterna Catálogo TMDB/Add-ons via Switch e exibe add-ons apenas em Meus Add-ons com tag Padrão no FenixFlix', async () => {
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
      ],
    });
    getCinestreamCatalogMock.mockResolvedValue({
      hero: null,
      shelves: [
        {
          id: 'tmdb-popular',
          title: 'Filmes populares',
          items: [
            {
              id: 101,
              tmdbId: 550,
              type: 'MOVIE',
              title: 'Clube da Luta TMDB',
              originalTitle: 'Fight Club',
              overview: 'Drama cult.',
              releaseYear: 1999,
              releaseDate: '1999-10-15',
              runtimeMinutes: 139,
              posterPath: '/fight.jpg',
              backdropPath: '/fight-bg.jpg',
              tmdbRating: 8.8,
              imdbRating: 8.8,
              effectiveBrAge: 18,
              genres: [],
              hasDirectPlayback: true,
              hasPtBrSubtitles: true,
              hasPtBrAudio: false,
              officialLinksCount: 0,
            },
          ],
        },
      ],
      genres: [],
      providers: [],
      providerErrors: [],
    });
    getCinestreamAddonCatalogMock.mockResolvedValue({
      streamingServices: [
        {
          catalogId: 'streaming.nfx',
          name: 'Netflix',
          addonId: 'addon-tmdb',
          logoUrl: 'https://image.tmdb.org/t/p/w92/pbpMk2JmcoNnQwx5JGpXngfoWtp.jpg',
          types: ['MOVIE', 'SERIES'],
        },
        {
          catalogId: 'streaming.amp',
          name: 'Prime Video',
          addonId: 'addon-tmdb',
          logoUrl: 'https://image.tmdb.org/t/p/w92/pvske1MyAoymrs5bguRfVqYiM9a.jpg',
          types: ['MOVIE', 'SERIES'],
        },
      ],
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

    // Ordem obrigatória na barra superior: Tudo -> Filmes -> Séries
    const typeTabs = screen
      .getByRole('tablist', { name: 'Tipo no Claquet TV+' })
      .querySelectorAll('[role="tab"]');
    expect(Array.from(typeTabs).map((el) => el.textContent?.trim())).toEqual([
      'Tudo',
      'Filmes',
      'Séries',
    ]);

    const catalogTab = screen.getByRole('tab', { name: 'Catálogo' });
    const myAddonsTab = screen.getByRole('tab', { name: /Meus Add-ons/i });
    const storeTab = screen.getByRole('tab', { name: 'Loja de Addons' });
    expect(catalogTab).toHaveAttribute('aria-selected', 'true');
    expect(myAddonsTab).toHaveAttribute('aria-selected', 'false');
    expect(storeTab).toHaveAttribute('aria-selected', 'false');

    // Por padrão usa catálogo TMDB do Claquet e não lista os add-ons instalados na tela inicial
    expect(await screen.findByText('Filmes populares')).toBeInTheDocument();
    expect(screen.getByText(/Usando catálogo TMDB do Claquet/i)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'FenixFlix' })).not.toBeInTheDocument();

    // Switch alterna para Catálogo próprio dos add-ons e exibe serviços de streaming lado a lado com logos
    fireEvent.click(screen.getByRole('switch', { name: /Usar catálogo próprio dos add-ons/i }));
    expect(await screen.findByText('Filmes Populares · FenixFlix')).toBeInTheDocument();
    expect(screen.getByText(/Timeout 8s/i)).toBeInTheDocument();
    expect(screen.getAllByText('8.4').length).toBeGreaterThan(0);

    const netflixBtn = screen.getByRole('button', { name: /Netflix/i });
    const primeBtn = screen.getByRole('button', { name: /Prime Video/i });
    expect(netflixBtn).toBeInTheDocument();
    expect(primeBtn).toBeInTheDocument();
    expect(screen.getByAltText('Netflix')).toHaveAttribute(
      'src',
      'https://image.tmdb.org/t/p/w92/pbpMk2JmcoNnQwx5JGpXngfoWtp.jpg',
    );
    fireEvent.click(netflixBtn);
    await waitFor(() => {
      expect(getCinestreamAddonCatalogMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ catalogId: 'streaming.nfx' }),
      );
    });

    // Clicando em Meus Add-ons exibe FenixFlix com tag Padrão, toggle e importação manual
    fireEvent.click(myAddonsTab);
    expect(await screen.findByRole('heading', { name: 'FenixFlix' })).toBeInTheDocument();
    expect(screen.getByText('Padrão')).toBeInTheDocument();

    const toggleButtons = screen.getAllByRole('button', { name: 'Ativo' });
    fireEvent.click(toggleButtons[0]);
    await waitFor(() => {
      expect(updateCinestreamAddonPreferenceMock).toHaveBeenCalledWith('addon-fenix', {
        enabled: false,
      });
    });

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

  it('permite abrir ações em Continuar assistindo via botão "..." ou segurar banner, ver ficha, remover e avaliar salvando sessão', async () => {
    savePlaybackProgress({
      userId: 'u1',
      contentId: 2466,
      type: 'MOVIE',
      title: 'Mayday',
      posterPath: '/mayday.jpg',
      backdropPath: '/mayday-bg.jpg',
      positionSeconds: 900,
      durationSeconds: 6000,
      updatedAt: '2026-12-07T02:15:00.000Z',
    });
    savePlaybackProgress({
      userId: 'u1',
      contentId: 550,
      type: 'MOVIE',
      title: 'Clube da Luta',
      posterPath: '/fight.jpg',
      backdropPath: '/fight-bg.jpg',
      positionSeconds: 1200,
      durationSeconds: 7200,
      updatedAt: '2026-12-07T02:10:00.000Z',
    });

    render(<CineStreamHomePage />);

    // 1. Abrir menu pelo botão "..." em Mayday -> conferir link da ficha e remover de Continuar assistindo
    const maydayMoreBtn = await screen.findByRole('button', { name: 'Mais ações para Mayday' });
    fireEvent.click(maydayMoreBtn);

    const detailsLink = await screen.findByRole('link', { name: /Ver ficha completa/i });
    expect(detailsLink).toHaveAttribute('href', '/conteudo/2466');

    fireEvent.click(screen.getByRole('button', { name: /Remover de Continuar assistindo/i }));
    await waitFor(() => {
      expect(deleteRemotePlaybackProgressMock).toHaveBeenCalledWith(2466);
      expect(screen.queryByRole('button', { name: 'Mais ações para Mayday' })).not.toBeInTheDocument();
    });

    // 2. Abrir menu segurando/menu de contexto no card Clube da Luta -> avaliar nota 5 + salvar sessão e remover de Continuar assistindo
    fireEvent.contextMenu(screen.getByText('Clube da Luta'));
    fireEvent.click(await screen.findByRole('button', { name: /Avaliar filme/i }));

    fireEvent.click(screen.getByRole('button', { name: '5 baldes' }));
    fireEvent.click(screen.getByRole('button', { name: /Salvar avaliação/i }));

    await waitFor(() => {
      expect(createSessionMock).toHaveBeenCalledWith(
        550,
        expect.objectContaining({
          status: 'FINISHED',
          rating: 5,
          note: 'Assistido via Claquet TV+',
        }),
      );
      expect(updateLibraryItemMock).toHaveBeenCalledWith(550, {
        isWatched: true,
        liked: true,
        rating: 5,
      });
      expect(deleteRemotePlaybackProgressMock).toHaveBeenCalledWith(550);
      expect(
        screen.queryByRole('button', { name: 'Mais ações para Clube da Luta' }),
      ).not.toBeInTheDocument();
    });
  });
});
