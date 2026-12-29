import dns from 'node:dns';
import { CastMediaService } from '../cast-media.service';

describe('CastMediaService', () => {
  beforeEach(() => {
    jest
      .spyOn(dns.promises, 'lookup')
      .mockResolvedValue([{ address: '93.184.216.34', family: 4 }] as never);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('marca fontes IFRAME como incompatíveis sem interromper reprodução local', async () => {
    const service = new CastMediaService();
    const res = await service.prepareMedia({
      streamUrl: 'https://embed.example.com/player/123',
      format: 'IFRAME',
      title: 'Filme Iframe',
      targetProtocol: 'google_cast',
    });

    expect(res.compatible).toBe(false);
    expect(res.reason).toContain('IFRAME');
  });

  it('resolve redirects HTTP para URL direta final, extrai MIME, Range e detecta URL assinada', async () => {
    const service = new CastMediaService();
    const probeMock = jest
      .spyOn(service as unknown as { pinnedProbeRequest: jest.Mock }, 'pinnedProbeRequest')
      .mockResolvedValueOnce({
        statusCode: 302,
        location: 'https://edge1.cdn.example.com/stream.mp4?token=abc&expires=999999',
        contentType: null,
        acceptRanges: '',
        contentLength: null,
      })
      .mockResolvedValueOnce({
        statusCode: 200,
        location: undefined,
        contentType: 'video/mp4',
        acceptRanges: 'bytes',
        contentLength: 1048576,
      });

    const res = await service.prepareMedia({
      streamUrl: 'https://addon.example.com/ff/r/123',
      format: 'MP4',
      title: 'Interestelar',
      targetProtocol: 'dlna',
    });

    expect(probeMock).toHaveBeenCalledTimes(2);
    expect(res).toEqual({
      compatible: true,
      resolvedUrl: 'https://edge1.cdn.example.com/stream.mp4?token=abc&expires=999999',
      mimeType: 'video/mp4',
      supportsRange: true,
      contentLength: 1048576,
      signedUrlWarning: true,
      requiresProxy: false,
      redirected: true,
    });
  });

  it('sinaliza incompatibilidade quando TV DLNA não suporta HLS em ConnectionManager', async () => {
    const service = new CastMediaService();
    jest
      .spyOn(service as unknown as { pinnedProbeRequest: jest.Mock }, 'pinnedProbeRequest')
      .mockResolvedValueOnce({
        statusCode: 200,
        location: undefined,
        contentType: 'application/vnd.apple.mpegurl',
        acceptRanges: '',
        contentLength: null,
      });

    const res = await service.prepareMedia(
      {
        streamUrl: 'https://cdn.example.com/live/master.m3u8',
        format: 'HLS',
        title: 'Série HLS',
        targetProtocol: 'dlna',
      },
      ['video/mp4'],
    );

    expect(res.compatible).toBe(false);
    expect(res.reason).toContain('HLS');
  });

  it('não marca MP4 como HTML inválido quando CDN retorna 403 anti-bot ao IP do servidor', async () => {
    const service = new CastMediaService();
    jest
      .spyOn(service as unknown as { pinnedProbeRequest: jest.Mock }, 'pinnedProbeRequest')
      .mockResolvedValueOnce({
        statusCode: 403,
        location: undefined,
        contentType: 'text/html',
        acceptRanges: '',
        contentLength: null,
      })
      .mockResolvedValueOnce({
        statusCode: 403,
        location: undefined,
        contentType: 'text/html',
        acceptRanges: '',
        contentLength: null,
      });

    const res = await service.prepareMedia({
      streamUrl: 'https://addon.example.com/ff/r/658',
      format: 'MP4',
      title: 'Interestelar',
      targetProtocol: 'google_cast',
    });

    expect(res.compatible).toBe(true);
    expect(res.mimeType).toBe('video/mp4');
  });

  it('marca como incompatível quando servidor retorna 200 OK com página text/html real', async () => {
    const service = new CastMediaService();
    jest
      .spyOn(service as unknown as { pinnedProbeRequest: jest.Mock }, 'pinnedProbeRequest')
      .mockResolvedValueOnce({
        statusCode: 200,
        location: undefined,
        contentType: 'text/html',
        acceptRanges: '',
        contentLength: null,
      });

    const res = await service.prepareMedia({
      streamUrl: 'https://site.example.com/watch',
      format: 'MP4',
      title: 'Interestelar',
      targetProtocol: 'google_cast',
    });

    expect(res.compatible).toBe(false);
    expect(res.reason).toContain('HTML');
  });
});
