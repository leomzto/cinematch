import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CineStreamHomePage from '../page';
import { CineStreamPlayer } from '@/components/cinestream/CineStreamPlayer';

const getCinestreamCatalogMock = vi.fn();

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    isLoading: false,
    user: { id: 'u1', name: 'Leo' },
  }),
}));

vi.mock('@/lib/cinestream-api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/cinestream-api')>();
  return {
    ...actual,
    getCinestreamCatalog: (...args: unknown[]) => getCinestreamCatalogMock(...args),
  };
});

describe('CineStream Frontend (/stream & Player)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    getCinestreamCatalogMock.mockReset();
  });

  it('renderiza catálogo /stream estilo streaming com hero, continuar assistindo e carrosséis PT-BR', async () => {
    window.localStorage.setItem(
      'cinematch:cinestream-progress-v1',
      JSON.stringify([
        {
          contentId: 101,
          type: 'MOVIE',
          title: 'Clube da Luta',
          posterPath: '/p1.jpg',
          backdropPath: '/b1.jpg',
          positionSeconds: 1200,
          durationSeconds: 3600,
          updatedAt: '2026-12-06T12:00:00.000Z',
        },
      ]),
    );

    getCinestreamCatalogMock.mockResolvedValue({
      hero: {
        id: 101,
        tmdbId: 550,
        type: 'MOVIE',
        title: 'Clube da Luta',
        originalTitle: 'Fight Club',
        overview: 'Um homem insone forma um clube clandestino.',
        releaseYear: 1999,
        releaseDate: '1999-10-15',
        runtimeMinutes: 139,
        posterPath: '/p1.jpg',
        backdropPath: '/b1.jpg',
        tmdbRating: 8.4,
        imdbRating: 8.8,
        effectiveBrAge: 18,
        genres: [{ id: 18, name: 'Drama' }],
        hasDirectPlayback: true,
        hasPtBrSubtitles: true,
        hasPtBrAudio: false,
        officialLinksCount: 1,
      },
      shelves: [
        {
          id: 'direct-ptbr',
          title: 'Pronto para assistir em PT-BR',
          subtitle: 'Fontes diretas configuradas com legenda em português brasileiro confirmada',
          items: [
            {
              id: 101,
              tmdbId: 550,
              type: 'MOVIE',
              title: 'Clube da Luta',
              originalTitle: 'Fight Club',
              overview: null,
              releaseYear: 1999,
              releaseDate: '1999-10-15',
              runtimeMinutes: 139,
              posterPath: '/p1.jpg',
              backdropPath: '/b1.jpg',
              tmdbRating: 8.4,
              imdbRating: 8.8,
              effectiveBrAge: 18,
              genres: [{ id: 18, name: 'Drama' }],
              hasDirectPlayback: true,
              hasPtBrSubtitles: true,
              hasPtBrAudio: false,
              officialLinksCount: 1,
            },
          ],
        },
      ],
      genres: [{ id: 18, name: 'Drama' }],
      providers: [
        {
          id: 'configured-media',
          name: 'Acervo Configurado (Autorizado)',
          kind: 'DIRECT_PLAYBACK',
          priority: 100,
          configured: true,
          formats: ['MP4'],
        },
      ],
      providerErrors: [],
    });

    render(<CineStreamHomePage />);

    expect(await screen.findByText('Pronto para assistir em PT-BR')).toBeInTheDocument();
    expect(screen.getByText('Continuar assistindo')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Assistir/i })).toHaveAttribute('href', '/stream/101');
    expect(screen.getByText('Legenda PT-BR confirmada')).toBeInTheDocument();

    // Alterna aba Séries -> refaz busca com type: 'SERIES'
    fireEvent.click(screen.getByRole('tab', { name: 'Séries' }));
    await waitFor(() => {
      expect(getCinestreamCatalogMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ type: 'SERIES' }),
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
            providerId: 'partner-hls',
            providerName: 'Parceiro HLS',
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

  it('permite selecionar provedor ativo na tela inicial e exibe estado público sem provedores habilitados', async () => {
    getCinestreamCatalogMock.mockResolvedValueOnce({
      hero: {
        id: 202,
        tmdbId: 27205,
        type: 'MOVIE',
        title: 'A Origem',
        originalTitle: 'Inception',
        overview: 'Um ladrão invade sonhos.',
        releaseYear: 2010,
        releaseDate: '2010-07-16',
        runtimeMinutes: 148,
        posterPath: '/p2.jpg',
        backdropPath: '/b2.jpg',
        tmdbRating: 8.8,
        imdbRating: 8.8,
        effectiveBrAge: 14,
        genres: [{ id: 28, name: 'Ação' }],
        hasDirectPlayback: true,
        hasPtBrSubtitles: false,
        hasPtBrAudio: false,
        officialLinksCount: 0,
      },
      shelves: [],
      genres: [],
      selectedProviderId: 'vidora',
      providers: [
        {
          id: 'vidora',
          name: 'Vidora (Embed Externo)',
          kind: 'DIRECT_PLAYBACK',
          priority: 50,
          configured: true,
          formats: ['IFRAME'],
        },
        {
          id: 'configured-media',
          name: 'Acervo Configurado (Autorizado)',
          kind: 'DIRECT_PLAYBACK',
          priority: 100,
          configured: true,
          formats: ['MP4'],
        },
        {
          id: 'pomfy',
          name: 'Pomfy',
          kind: 'DIRECT_PLAYBACK',
          priority: 45,
          configured: false,
          formats: ['IFRAME'],
        },
      ],
      providerErrors: [],
    });

    render(<CineStreamHomePage />);

    expect(await screen.findByRole('button', { name: /Vidora/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Acervo Configurado/i })).toBeInTheDocument();
    // Provedor desabilitado (Pomfy configured:false) não deve ser listado para seleção
    expect(screen.queryByRole('button', { name: /Pomfy/i })).not.toBeInTheDocument();

    getCinestreamCatalogMock.mockResolvedValueOnce({
      hero: null,
      shelves: [],
      genres: [],
      selectedProviderId: null,
      providers: [],
      providerErrors: [],
    });

    fireEvent.click(screen.getByRole('button', { name: /Acervo Configurado/i }));
    await waitFor(() => {
      expect(getCinestreamCatalogMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ providerId: 'configured-media' }),
      );
    });

    expect(
      await screen.findByText(/Nenhum provedor de streaming ativo no momento/i),
    ).toBeInTheDocument();
  });
});
