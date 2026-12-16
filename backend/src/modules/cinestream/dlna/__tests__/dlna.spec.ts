import { BadRequestException } from '@nestjs/common';
import {
  buildDidlLiteMetadata,
  buildSoapEnvelope,
  DlnaService,
  formatDlnaTime,
  parseDeviceDescriptionXml,
  parseDlnaTimeToSeconds,
  parsePositionInfoXml,
  parseProtocolInfoSink,
  parseSsdpResponse,
  parseTransportInfoXml,
} from '../dlna.service';

describe('DLNA Casting Service & Parsers', () => {
  const originalVercelEnv = process.env.VERCEL;
  const originalDlnaEnv = process.env.CINESTREAM_DLNA_ENABLED;

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalVercelEnv === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = originalVercelEnv;

    if (originalDlnaEnv === undefined) delete process.env.CINESTREAM_DLNA_ENABLED;
    else process.env.CINESTREAM_DLNA_ENABLED = originalDlnaEnv;
  });

  it('interpreta resposta SSDP M-SEARCH extraindo LOCATION, USN e ST', () => {
    const raw = [
      'HTTP/1.1 200 OK',
      'CACHE-CONTROL: max-age=1800',
      'LOCATION: http://192.168.1.45:7676/smp_2_',
      'ST: urn:schemas-upnp-org:service:AVTransport:1',
      'USN: uuid:tv-living-room::urn:schemas-upnp-org:service:AVTransport:1',
      '',
    ].join('\r\n');

    expect(parseSsdpResponse(raw)).toEqual({
      location: 'http://192.168.1.45:7676/smp_2_',
      st: 'urn:schemas-upnp-org:service:AVTransport:1',
      usn: 'uuid:tv-living-room::urn:schemas-upnp-org:service:AVTransport:1',
    });
  });

  it('interpreta XML UPnP extraindo AVTransport, ConnectionManager e formatos suportados', () => {
    const xml = `<?xml version="1.0"?>
      <root xmlns="urn:schemas-upnp-org:device-1-0">
        <device>
          <friendlyName>Smart TV Sala LG</friendlyName>
          <manufacturer>LG Electronics</manufacturer>
          <modelName>OLED55C3</modelName>
          <serviceList>
            <service>
              <serviceType>urn:schemas-upnp-org:service:ConnectionManager:1</serviceType>
              <controlURL>/upnp/control/ConnectionManager1</controlURL>
            </service>
            <service>
              <serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType>
              <controlURL>/upnp/control/AVTransport1</controlURL>
            </service>
          </serviceList>
        </device>
      </root>`;

    expect(parseDeviceDescriptionXml(xml, 'http://192.168.1.45:1900/dmr.xml')).toEqual({
      friendlyName: 'Smart TV Sala LG',
      manufacturer: 'LG Electronics',
      modelName: 'OLED55C3',
      avTransportControlUrl: 'http://192.168.1.45:1900/upnp/control/AVTransport1',
      connectionManagerControlUrl: 'http://192.168.1.45:1900/upnp/control/ConnectionManager1',
    });

    const protocolXml = `<u:GetProtocolInfoResponse>
      <Sink>http-get:*:video/mp4:*,http-get:*:application/vnd.apple.mpegurl:*,http-get:*:video/x-matroska:*</Sink>
    </u:GetProtocolInfoResponse>`;
    expect(parseProtocolInfoSink(protocolXml)).toEqual([
      'video/mp4',
      'application/vnd.apple.mpegurl',
      'video/x-matroska',
    ]);
  });

  it('interpreta GetTransportInfo, GetPositionInfo e conversões HH:MM:SS', () => {
    expect(parseDlnaTimeToSeconds('01:02:03')).toBe(3723);
    expect(parseDlnaTimeToSeconds('NOT_IMPLEMENTED')).toBe(0);

    expect(
      parseTransportInfoXml(
        `<CurrentTransportState>PAUSED_PLAYBACK</CurrentTransportState><CurrentTransportStatus>OK</CurrentTransportStatus>`,
      ),
    ).toEqual({ transportState: 'PAUSED_PLAYBACK', transportStatus: 'OK' });

    expect(
      parsePositionInfoXml(
        `<TrackDuration>01:30:00</TrackDuration><RelTime>00:12:34.500</RelTime><TrackURI>https://cdn.example.com/movie.mp4</TrackURI>`,
      ),
    ).toEqual({
      positionSeconds: 754,
      durationSeconds: 5400,
      trackUri: 'https://cdn.example.com/movie.mp4',
    });
  });

  it('gera DIDL-Lite com escape XML, legenda, flags DLNA e envelope SOAP válidos', () => {
    const didl = buildDidlLiteMetadata({
      title: 'Duna & Parte 2 <4K>',
      streamUrl: 'https://cdn.example.com/dune.mp4?a=1&b=2',
      mimeType: 'video/mp4',
      subtitleUrl: 'https://cdn.example.com/pt-br.vtt',
    });

    expect(didl).toContain('<dc:title>Duna &amp; Parte 2 &lt;4K&gt;</dc:title>');
    expect(didl).toContain('sec:CaptionInfoEx sec:type="srt"');
    expect(didl).toContain('DLNA.ORG_FLAGS=');

    const soap = buildSoapEnvelope('Play', '<InstanceID>0</InstanceID><Speed>1</Speed>');
    expect(soap).toContain('urn:schemas-upnp-org:service:AVTransport:1');
    expect(soap).toContain('<u:Play');
    expect(formatDlnaTime(3665)).toBe('01:01:05');
  });

  it('envia Stop, faz fallback sem DIDL-Lite se TV rejeitar e consulta status real do dispositivo', async () => {
    delete process.env.VERCEL;
    delete process.env.CINESTREAM_DLNA_ENABLED;

    const service = new DlnaService();
    (service as unknown as { registry: Map<string, unknown> }).registry.set('tv-sala', {
      id: 'tv-sala',
      friendlyName: 'TV Sala Samsung',
      manufacturer: 'Samsung',
      modelName: 'Q80',
      host: '192.168.1.50',
      supportedProtocols: ['video/mp4'],
      supportsHls: false,
      supportsMp4: true,
      supportsMkv: false,
      locationUrl: 'http://192.168.1.50:9197/dmr',
      avTransportControlUrl: 'http://192.168.1.50:9197/upnp/control/AVTransport1',
      connectionManagerControlUrl: null,
      discoveredAt: Date.now(),
    });

    const soapActions: string[] = [];
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const soapAction = headers.SOAPACTION ?? '';
      const body = typeof init?.body === 'string' ? init.body : '';
      soapActions.push(soapAction);

      if (soapAction.includes('#SetAVTransportURI') && body.includes('DIDL-Lite')) {
        return new Response('<s:Fault>500</s:Fault>', { status: 500 });
      }
      if (soapAction.includes('#GetTransportInfo')) {
        return new Response(
          '<CurrentTransportState>PLAYING</CurrentTransportState><CurrentTransportStatus>OK</CurrentTransportStatus>',
          { status: 200 },
        );
      }
      if (soapAction.includes('#GetPositionInfo')) {
        return new Response(
          '<TrackDuration>00:45:00</TrackDuration><RelTime>00:05:10</RelTime>',
          { status: 200 },
        );
      }
      return new Response('<OK/>', { status: 200 });
    });

    const castRes = await service.castToDevice({
      deviceId: 'tv-sala',
      streamUrl: 'https://cdn.example.com/movie.mp4',
      title: 'Teste TV',
    });

    expect(castRes).toEqual({
      ok: true,
      deviceId: 'tv-sala',
      deviceName: 'TV Sala Samsung',
      state: 'PLAYING',
    });
    expect(soapActions.some((a) => a.includes('#Stop'))).toBe(true);
    expect(soapActions.filter((a) => a.includes('#SetAVTransportURI'))).toHaveLength(2);
    expect(soapActions.some((a) => a.includes('#Play'))).toBe(true);

    const status = await service.getDeviceStatus('tv-sala');
    expect(status).toEqual({
      deviceId: 'tv-sala',
      deviceName: 'TV Sala Samsung',
      transportState: 'PLAYING',
      playbackState: 'PLAYING',
      positionSeconds: 310,
      durationSeconds: 2700,
      trackUri: null,
    });
  });

  it('retorna mode=cloud com mensagem orientativa quando rodando em nuvem (Vercel)', async () => {
    process.env.VERCEL = '1';
    const service = new DlnaService();
    const res = await service.discoverDevices();

    expect(res).toMatchObject({
      mode: 'cloud',
      lanDiscoveryAvailable: false,
      devices: [],
    });
    expect(res.message).toContain('Vercel');
  });

  it('bloqueia cast/control para deviceId desconhecido evitando SSRF arbitrário', async () => {
    delete process.env.VERCEL;
    delete process.env.CINESTREAM_DLNA_ENABLED;
    const service = new DlnaService();

    await expect(
      service.castToDevice({
        deviceId: 'unregistered-device',
        streamUrl: 'https://cdn.example.com/video.mp4',
        title: 'Teste',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.controlDevice({
        deviceId: 'unregistered-device',
        action: 'PAUSE',
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
