import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClaquetCastMiniController } from '../ClaquetCastMiniController';
import { ClaquetCastProvider, useClaquetCast } from '@/context/ClaquetCastContext';
import { GoogleCastAdapter } from '@/lib/claquet-cast/google-cast-adapter';

function MockCastTriggerHarness() {
  const { session, castToDlnaDevice, connectAndCastGoogleCast } = useClaquetCast();
  return (
    <div>
      <span data-testid="cast-status">{session.status}</span>
      <button
        type="button"
        onClick={() =>
          void castToDlnaDevice(
            {
              id: 'tv-lg',
              friendlyName: 'LG OLED Sala',
              protocol: 'dlna',
              host: '192.168.1.33',
              supportsMp4: true,
            },
            {
              title: 'Duna: Parte 2',
              streamUrl: 'https://cdn.example.com/dune2.mp4',
              format: 'MP4',
              currentTimeSeconds: 0,
            },
          )
        }
      >
        Transmitir DLNA Teste
      </button>
      <button
        type="button"
        onClick={() =>
          void connectAndCastGoogleCast({
            title: 'Interestelar',
            streamUrl: 'https://cdn.example.com/interstellar.mp4',
            format: 'MP4',
          })
        }
      >
        Transmitir Chromecast Teste
      </button>
    </div>
  );
}

describe('Claquet Cast (Google Cast SDK + DLNA + Mini Controlador)', () => {
  afterEach(() => {
    window.sessionStorage.clear();
    vi.restoreAllMocks();
    delete (window as unknown as Record<string, unknown>).cast;
    delete (window as unknown as Record<string, unknown>).chrome;
  });

  it('nunca inicia transmissão automática e controla sessão DLNA persistente via mini controlador', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/cinestream/dlna/prepare')) {
        return new Response(
          JSON.stringify({
            compatible: true,
            resolvedUrl: 'https://cdn.example.com/dune2.mp4',
            mimeType: 'video/mp4',
            supportsRange: true,
            contentLength: 1000,
            signedUrlWarning: false,
            requiresProxy: false,
            redirected: false,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/cinestream/dlna/cast')) {
        return new Response(
          JSON.stringify({ ok: true, deviceId: 'tv-lg', deviceName: 'LG OLED Sala', state: 'PLAYING' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/cinestream/dlna/control')) {
        return new Response(
          JSON.stringify({ ok: true, deviceId: 'tv-lg', action: 'PAUSE' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    render(
      <ClaquetCastProvider>
        <MockCastTriggerHarness />
        <ClaquetCastMiniController />
      </ClaquetCastProvider>,
    );

    // Sem seleção explícita, não inicia transmissão nem renderiza mini controlador
    expect(screen.getByTestId('cast-status')).toHaveTextContent('idle');
    expect(screen.queryByLabelText('Controlador de transmissão Claquet Cast')).not.toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Transmitir DLNA Teste' }));
    });

    const controller = await screen.findByLabelText('Controlador de transmissão Claquet Cast');
    expect(controller).toBeInTheDocument();
    expect(controller).toHaveTextContent('Duna: Parte 2');
    expect(controller).toHaveTextContent('TV: LG OLED Sala');
    expect(controller).toHaveTextContent('DLNA');

    // Pausa remotamente na TV
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Pausar na TV' }));
    });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/cinestream/dlna/control'),
      expect.objectContaining({ method: 'POST' }),
    );
    expect(screen.getByRole('button', { name: 'Reproduzir na TV' })).toBeInTheDocument();

    // Desconectar controle sem interromper reprodução independente na TV
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Desconectar controle da TV/i }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Manter na TV/i }));
    });
    expect(screen.queryByLabelText('Controlador de transmissão Claquet Cast')).not.toBeInTheDocument();
  });

  it('GoogleCastAdapter solicita sessão, envia loadMedia com legenda e executa pause/seek/stop', async () => {
    const loadMediaMock = vi.fn().mockResolvedValue(undefined);
    const requestSessionMock = vi.fn().mockResolvedValue(undefined);
    const endCurrentSessionMock = vi.fn();
    const playOrPauseMock = vi.fn();
    const seekMock = vi.fn();
    const stopMock = vi.fn();

    const mockPlayerInstance = {
      isConnected: true,
      playerState: 'PLAYING',
      currentTime: 25,
      duration: 600,
      isPaused: false,
    };

    const mockSession = {
      getCastDevice: () => ({ friendlyName: 'Chromecast Sala', deviceId: 'cc-1' }),
      getSessionId: () => 'sess-1',
      loadMedia: loadMediaMock,
    };

    (window as unknown as Record<string, unknown>).cast = {
      framework: {
        CastContext: {
          getInstance: () => ({
            setOptions: vi.fn(),
            requestSession: requestSessionMock,
            getCurrentSession: () => mockSession,
            endCurrentSession: endCurrentSessionMock,
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
          }),
        },
        CastContextEventType: { SESSION_STATE_CHANGED: 'session', CAST_STATE_CHANGED: 'cast' },
        RemotePlayer: function MockRemotePlayer() {
          return mockPlayerInstance;
        },
        RemotePlayerController: function MockRemotePlayerController() {
          return {
            playOrPause: playOrPauseMock,
            seek: seekMock,
            stop: stopMock,
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
          };
        },
        RemotePlayerEventType: { ANY_CHANGE: 'any' },
      },
    };

    (window as unknown as Record<string, unknown>).chrome = {
      cast: {
        AutoJoinPolicy: { ORIGIN_SCOPED: 'origin_scoped' },
        media: {
          DEFAULT_MEDIA_RECEIVER_APP_ID: 'CC1AD845',
          StreamType: { BUFFERED: 'BUFFERED' },
          TrackType: { TEXT: 'TEXT' },
          TextTrackType: { SUBTITLES: 'SUBTITLES' },
          MediaInfo: function MediaInfo(this: Record<string, unknown>, id: string, type: string) {
            this.contentId = id;
            this.contentType = type;
          },
          LoadRequest: function LoadRequest(this: Record<string, unknown>, mediaInfo: unknown) {
            this.mediaInfo = mediaInfo;
          },
          GenericMediaMetadata: function GenericMediaMetadata() {},
          Track: function Track(this: Record<string, unknown>, id: number, type: string) {
            this.trackId = id;
            this.trackType = type;
          },
        },
      },
    };

    const adapter = new GoogleCastAdapter();
    adapter.subscribe({ onStateChange: vi.fn() });

    const dev = await adapter.requestSession();
    expect(requestSessionMock).toHaveBeenCalledTimes(1);
    expect(dev).toEqual({ deviceName: 'Chromecast Sala', deviceId: 'cc-1' });

    await adapter.loadMedia(
      {
        title: 'Interestelar',
        streamUrl: 'https://cdn.example.com/interstellar.mp4',
        subtitleUrl: 'https://cdn.example.com/pt.vtt',
        currentTimeSeconds: 120,
      },
      'https://cdn.example.com/interstellar.mp4',
      'video/mp4',
    );
    expect(loadMediaMock).toHaveBeenCalledTimes(1);

    adapter.pause();
    expect(playOrPauseMock).toHaveBeenCalledTimes(1);

    adapter.seek(300);
    expect(mockPlayerInstance.currentTime).toBe(300);
    expect(seekMock).toHaveBeenCalledTimes(1);

    adapter.stop(false);
    expect(endCurrentSessionMock).toHaveBeenCalledWith(false);
    expect(stopMock).not.toHaveBeenCalled();

    await waitFor(() => expect(loadMediaMock).toHaveBeenCalled());
  });
});
