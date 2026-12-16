import { CastMediaService } from '../cast-media.service';

describe('CastMediaService', () => {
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
    const fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: 'https://edge1.cdn.example.com/stream.mp4?token=abc&expires=999999' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(null, {
          status: 200,
          headers: {
            'content-type': 'video/mp4',
            'accept-ranges': 'bytes',
            'content-length': '1048576',
          },
        }),
      );

    const service = new CastMediaService();
    const res = await service.prepareMedia({
      streamUrl: 'https://addon.example.com/ff/r/123',
      format: 'MP4',
      title: 'Interestelar',
      targetProtocol: 'dlna',
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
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
    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(null, {
        status: 200,
        headers: { 'content-type': 'application/vnd.apple.mpegurl' },
      }),
    );

    const service = new CastMediaService();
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
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response('<html>Blocked</html>', {
          status: 403,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
      )
      .mockResolvedValueOnce(
        new Response('<html>Blocked</html>', {
          status: 403,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
      );

    const service = new CastMediaService();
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
    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('<html>Landing page</html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      }),
    );

    const service = new CastMediaService();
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
