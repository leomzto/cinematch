import { BadRequestException } from '@nestjs/common';
import {
  buildDidlLiteMetadata,
  buildSoapEnvelope,
  DlnaService,
  formatDlnaTime,
  parseDeviceDescriptionXml,
  parseSsdpResponse,
} from '../dlna.service';

describe('DLNA Casting Service & Parsers', () => {
  const originalVercelEnv = process.env.VERCEL;
  const originalDlnaEnv = process.env.CINESTREAM_DLNA_ENABLED;

  afterEach(() => {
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

  it('interpreta XML do dispositivo UPnP e resolve controlURL relativo de AVTransport', () => {
    const xml = `<?xml version="1.0"?>
      <root xmlns="urn:schemas-upnp-org:device-1-0">
        <device>
          <friendlyName>Smart TV Sala LG</friendlyName>
          <manufacturer>LG Electronics</manufacturer>
          <modelName>OLED55C3</modelName>
          <serviceList>
            <service>
              <serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType>
              <controlURL>/upnp/control/RenderingControl1</controlURL>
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
    });
  });

  it('gera DIDL-Lite com escape XML, legenda e envelope SOAP válidos', () => {
    const didl = buildDidlLiteMetadata({
      title: 'Duna & Parte 2 <4K>',
      streamUrl: 'https://cdn.example.com/dune.mp4?a=1&b=2',
      mimeType: 'video/mp4',
      subtitleUrl: 'https://cdn.example.com/pt-br.vtt',
    });

    expect(didl).toContain('<dc:title>Duna &amp; Parte 2 &lt;4K&gt;</dc:title>');
    expect(didl).toContain('sec:CaptionInfoEx sec:type="srt"');
    expect(didl).toContain('https://cdn.example.com/dune.mp4?a=1&amp;b=2');

    const soap = buildSoapEnvelope('Play', '<InstanceID>0</InstanceID><Speed>1</Speed>');
    expect(soap).toContain('urn:schemas-upnp-org:service:AVTransport:1');
    expect(soap).toContain('<u:Play');
    expect(formatDlnaTime(3665)).toBe('01:01:05');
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
