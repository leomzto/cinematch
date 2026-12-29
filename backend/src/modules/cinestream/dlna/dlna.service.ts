import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import * as dgram from 'node:dgram';
import { isIP } from 'node:net';
import type { DlnaCastDto, DlnaControlDto } from './dlna.dto';

const SSDP_MULTICAST_ADDR = '239.255.255.250';
const SSDP_PORT = 1900;
const AV_TRANSPORT_SERVICE_TYPE = 'urn:schemas-upnp-org:service:AVTransport:1';
const CONNECTION_MANAGER_SERVICE_TYPE = 'urn:schemas-upnp-org:service:ConnectionManager:1';
const MEDIA_RENDERER_DEVICE_TYPE = 'urn:schemas-upnp-org:device:MediaRenderer:1';
const DEVICE_REGISTRY_TTL_MS = 15 * 60 * 1000;

export interface DlnaDeviceDto {
  id: string;
  friendlyName: string;
  manufacturer: string | null;
  modelName: string | null;
  host: string;
  supportedProtocols: string[];
  supportsHls: boolean;
  supportsMp4: boolean;
  supportsMkv: boolean;
}

export interface DlnaDiscoveryResultDto {
  mode: 'lan' | 'cloud';
  lanDiscoveryAvailable: boolean;
  devices: DlnaDeviceDto[];
  message?: string;
}

export interface DlnaDeviceStatusDto {
  deviceId: string;
  deviceName: string;
  transportState: string;
  playbackState: 'PLAYING' | 'PAUSED' | 'BUFFERING' | 'STOPPED' | 'IDLE';
  positionSeconds: number;
  durationSeconds: number;
  trackUri: string | null;
}

interface DiscoveredDlnaDevice extends DlnaDeviceDto {
  locationUrl: string;
  avTransportControlUrl: string;
  connectionManagerControlUrl: string | null;
  discoveredAt: number;
}

export function xmlEscape(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function formatDlnaTime(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  return [hours, minutes, seconds].map((n) => String(n).padStart(2, '0')).join(':');
}

export function parseDlnaTimeToSeconds(rawTime?: string | null): number {
  if (!rawTime) return 0;
  const trimmed = rawTime.trim().split('.')[0] ?? '';
  if (!trimmed || /NOT_IMPLEMENTED/i.test(trimmed)) return 0;
  const parts = trimmed.split(':').map((p) => Number(p));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n) || n < 0)) return 0;
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}

export function parseSsdpResponse(
  raw: string,
): { location: string; usn: string; st: string } | null {
  const lines = raw.split(/\r?\n/);
  let location = '';
  let usn = '';
  let st = '';

  for (const line of lines) {
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).trim();
    if (key === 'location') location = val;
    else if (key === 'usn') usn = val;
    else if (key === 'st' || key === 'nt') st = val;
  }

  if (!location) return null;
  try {
    const parsed = new URL(location);
    if (parsed.protocol !== 'http:') return null;
  } catch {
    return null;
  }

  return { location, usn, st };
}

function extractXmlTag(xml: string, tagName: string): string | null {
  const regex = new RegExp(
    `<(?:[a-zA-Z0-9_-]+:)?${tagName}[^>]*>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${tagName}>`,
    'i',
  );
  const match = xml.match(regex);
  if (!match?.[1]) return null;
  return match[1].trim();
}

export function parseDeviceDescriptionXml(
  xml: string,
  locationUrl: string,
): {
  friendlyName: string;
  manufacturer: string | null;
  modelName: string | null;
  avTransportControlUrl: string | null;
  connectionManagerControlUrl: string | null;
} | null {
  if (!xml || !xml.includes('<')) return null;

  const friendlyName = extractXmlTag(xml, 'friendlyName') || 'Dispositivo DLNA';
  const manufacturer = extractXmlTag(xml, 'manufacturer');
  const modelName = extractXmlTag(xml, 'modelName');

  const serviceMatches = xml.matchAll(/<service\b[^>]*>([\s\S]*?)<\/service>/gi);
  let avTransportControlUrl: string | null = null;
  let connectionManagerControlUrl: string | null = null;

  for (const match of serviceMatches) {
    const block = match[1] ?? '';
    const serviceType = (extractXmlTag(block, 'serviceType') ?? '').toLowerCase();
    const rawControlUrl = extractXmlTag(block, 'controlURL');
    if (!rawControlUrl) continue;

    let resolvedUrl: string;
    try {
      const resolved = new URL(rawControlUrl, locationUrl);
      if (resolved.protocol !== 'http:') continue;
      resolvedUrl = resolved.toString();
    } catch {
      continue;
    }

    if (serviceType.includes('avtransport') && !avTransportControlUrl) {
      avTransportControlUrl = resolvedUrl;
    } else if (serviceType.includes('connectionmanager') && !connectionManagerControlUrl) {
      connectionManagerControlUrl = resolvedUrl;
    }
  }

  return {
    friendlyName,
    manufacturer,
    modelName,
    avTransportControlUrl,
    connectionManagerControlUrl,
  };
}

export function parseProtocolInfoSink(xml: string): string[] {
  const sink = extractXmlTag(xml, 'Sink');
  if (!sink) return [];
  const entries = sink
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

  const mimes = new Set<string>();
  for (const entry of entries) {
    const parts = entry.split(':');
    const mime = parts[2]?.trim().toLowerCase();
    if (mime && (mime.startsWith('video/') || mime.includes('mpegurl') || mime === '*')) {
      mimes.add(mime);
    }
  }
  return Array.from(mimes);
}

export function parseTransportInfoXml(xml: string): {
  transportState: string;
  transportStatus: string;
} {
  const transportState = (extractXmlTag(xml, 'CurrentTransportState') ?? 'STOPPED').toUpperCase();
  const transportStatus = (extractXmlTag(xml, 'CurrentTransportStatus') ?? 'OK').toUpperCase();
  return { transportState, transportStatus };
}

export function parsePositionInfoXml(xml: string): {
  positionSeconds: number;
  durationSeconds: number;
  trackUri: string | null;
} {
  const relTime = extractXmlTag(xml, 'RelTime');
  const duration = extractXmlTag(xml, 'TrackDuration');
  const trackUri = extractXmlTag(xml, 'TrackURI');
  return {
    positionSeconds: parseDlnaTimeToSeconds(relTime),
    durationSeconds: parseDlnaTimeToSeconds(duration),
    trackUri,
  };
}

export function buildDidlLiteMetadata(params: {
  title: string;
  streamUrl: string;
  mimeType: string;
  subtitleUrl?: string;
}): string {
  const safeTitle = xmlEscape(params.title);
  const safeUrl = xmlEscape(params.streamUrl);
  const safeMime = xmlEscape(params.mimeType || 'video/mp4');
  const safeSubUrl = params.subtitleUrl ? xmlEscape(params.subtitleUrl) : null;

  const captionTag = safeSubUrl
    ? `<sec:CaptionInfoEx sec:type="srt">${safeSubUrl}</sec:CaptionInfoEx><res protocolInfo="http-get:*:text/vtt:*">${safeSubUrl}</res>`
    : '';

  return `<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" xmlns:sec="http://www.sec.co.kr/"><item id="0" parentID="-1" restricted="1"><dc:title>${safeTitle}</dc:title><upnp:class>object.item.videoItem</upnp:class><res protocolInfo="http-get:*:${safeMime}:DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000">${safeUrl}</res>${captionTag}</item></DIDL-Lite>`;
}

export function buildSoapEnvelope(
  action: string,
  innerXml: string,
  serviceType: string = AV_TRANSPORT_SERVICE_TYPE,
): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">
  <s:Body>
    <u:${action} xmlns:u="${serviceType}">
      ${innerXml}
    </u:${action}>
  </s:Body>
</s:Envelope>`;
}

function isLanHttpUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    if (!host || host === '127.0.0.1' || host === '::1' || host === 'localhost') {
      return false;
    }
    if (host.startsWith('169.254.')) return false;
    const ipVersion = isIP(host);
    if (ipVersion === 4) {
      const octets = host.split('.').map(Number);
      if (octets.length !== 4 || octets.some((n) => !Number.isFinite(n))) return false;
      const [a, b] = octets;
      return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
    }
    return host.endsWith('.local');
  } catch {
    return false;
  }
}

function mapTransportState(
  state: string,
): 'PLAYING' | 'PAUSED' | 'BUFFERING' | 'STOPPED' | 'IDLE' {
  if (state === 'PLAYING') return 'PLAYING';
  if (state === 'PAUSED_PLAYBACK' || state === 'PAUSED') return 'PAUSED';
  if (state === 'TRANSITIONING') return 'BUFFERING';
  if (state === 'STOPPED') return 'STOPPED';
  return 'IDLE';
}

@Injectable()
export class DlnaService {
  private readonly logger = new Logger(DlnaService.name);
  private readonly registry = new Map<string, DiscoveredDlnaDevice>();

  isCloudRuntime(): boolean {
    return process.env.VERCEL === '1' || process.env.CINESTREAM_DLNA_ENABLED === 'false';
  }

  private pruneExpiredDevices(): void {
    const now = Date.now();
    for (const [id, dev] of this.registry.entries()) {
      if (now - dev.discoveredAt > DEVICE_REGISTRY_TTL_MS) {
        this.registry.delete(id);
      }
    }
  }

  getDeviceSupportedProtocols(deviceId?: string): string[] | undefined {
    if (!deviceId) return undefined;
    this.pruneExpiredDevices();
    return this.registry.get(deviceId)?.supportedProtocols;
  }

  private getValidatedDevice(deviceId: string): DiscoveredDlnaDevice {
    this.pruneExpiredDevices();
    const device = this.registry.get(deviceId);
    if (!device) {
      throw new BadRequestException(
        'Dispositivo DLNA não encontrado ou expirado. Faça uma nova busca na rede local.',
      );
    }
    if (!isLanHttpUrl(device.avTransportControlUrl)) {
      throw new BadRequestException('Endpoint DLNA inválido ou fora da rede local.');
    }
    return device;
  }

  private buildSearchPacket(st: string): Buffer {
    const msg = [
      'M-SEARCH * HTTP/1.1',
      `HOST: ${SSDP_MULTICAST_ADDR}:${SSDP_PORT}`,
      'MAN: "ssdp:discover"',
      'MX: 2',
      `ST: ${st}`,
      '',
      '',
    ].join('\r\n');
    return Buffer.from(msg, 'utf8');
  }

  private sendSsdpProbe(timeoutMs: number): Promise<Array<{ location: string; usn: string }>> {
    return new Promise((resolve) => {
      const hits = new Map<string, { location: string; usn: string }>();
      let closed = false;
      const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });

      const finish = () => {
        if (closed) return;
        closed = true;
        try {
          socket.close();
        } catch {
          // ignore close errors
        }
        resolve(Array.from(hits.values()));
      };

      const timer = setTimeout(finish, timeoutMs);

      socket.on('error', (err) => {
        this.logger.warn(`SSDP discovery error: ${err.message}`);
        clearTimeout(timer);
        finish();
      });

      socket.on('message', (buf) => {
        const parsed = parseSsdpResponse(buf.toString('utf8'));
        if (!parsed || !isLanHttpUrl(parsed.location)) return;
        if (!hits.has(parsed.location)) {
          hits.set(parsed.location, {
            location: parsed.location,
            usn: parsed.usn || parsed.location,
          });
        }
      });

      socket.bind(0, () => {
        try {
          const p1 = this.buildSearchPacket(AV_TRANSPORT_SERVICE_TYPE);
          const p2 = this.buildSearchPacket(MEDIA_RENDERER_DEVICE_TYPE);
          socket.send(p1, 0, p1.length, SSDP_PORT, SSDP_MULTICAST_ADDR);
          socket.send(p2, 0, p2.length, SSDP_PORT, SSDP_MULTICAST_ADDR);
        } catch {
          clearTimeout(timer);
          finish();
        }
      });
    });
  }

  private async fetchDeviceProtocols(connectionManagerUrl: string | null): Promise<string[]> {
    if (!connectionManagerUrl || !isLanHttpUrl(connectionManagerUrl)) return [];
    try {
      const xml = await this.sendSoapAction(
        connectionManagerUrl,
        'GetProtocolInfo',
        '',
        CONNECTION_MANAGER_SERVICE_TYPE,
        2000,
      );
      return parseProtocolInfoSink(xml);
    } catch {
      return [];
    }
  }

  async discoverDevices(timeoutMs = 2200): Promise<DlnaDiscoveryResultDto> {
    if (this.isCloudRuntime()) {
      return {
        mode: 'cloud',
        lanDiscoveryAvailable: false,
        devices: [],
        message:
          'Este backend está em nuvem (Vercel) sem acesso multicast à sua Wi-Fi local. Use Google Cast pelo navegador/Android ou os apps DLNA diretos abaixo.',
      };
    }

    this.pruneExpiredDevices();
    const ssdpHits = await this.sendSsdpProbe(timeoutMs);

    const discovered: DiscoveredDlnaDevice[] = [];
    await Promise.all(
      ssdpHits.map(async (hit) => {
        try {
          if (!isLanHttpUrl(hit.location)) return;
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 2500);
          const res = await fetch(hit.location, {
            redirect: 'manual',
            signal: controller.signal,
            headers: { Accept: 'application/xml, text/xml' },
          }).finally(() => clearTimeout(timeout));
          if (res.status >= 300 && res.status < 400) {
            await res.body?.cancel().catch(() => undefined);
            return;
          }
          if (!res.ok) return;
          const xml = await this.readCappedText(res, 512 * 1024);
          const parsed = parseDeviceDescriptionXml(xml, hit.location);
          if (!parsed?.avTransportControlUrl || !isLanHttpUrl(parsed.avTransportControlUrl)) {
            return;
          }

          const supportedProtocols = await this.fetchDeviceProtocols(
            parsed.connectionManagerControlUrl,
          );
          const lowerProtocols = supportedProtocols.map((p) => p.toLowerCase());
          const supportsMp4 =
            lowerProtocols.length === 0 ||
            lowerProtocols.some((p) => p.includes('mp4') || p === '*');
          const supportsHls = lowerProtocols.some(
            (p) => p.includes('mpegurl') || p.includes('hls') || p === '*',
          );
          const supportsMkv = lowerProtocols.some(
            (p) => p.includes('matroska') || p.includes('mkv') || p === '*',
          );

          const locUrl = new URL(hit.location);
          const id = createHash('sha256')
            .update(`${hit.usn}|${parsed.avTransportControlUrl}`)
            .digest('hex')
            .slice(0, 24);

          const dev: DiscoveredDlnaDevice = {
            id,
            friendlyName: parsed.friendlyName,
            manufacturer: parsed.manufacturer,
            modelName: parsed.modelName,
            host: locUrl.hostname,
            supportedProtocols,
            supportsHls,
            supportsMp4,
            supportsMkv,
            locationUrl: hit.location,
            avTransportControlUrl: parsed.avTransportControlUrl,
            connectionManagerControlUrl: parsed.connectionManagerControlUrl,
            discoveredAt: Date.now(),
          };
          this.registry.set(id, dev);
          discovered.push(dev);
        } catch {
          // Ignora dispositivo que não respondeu dentro do timeout
        }
      }),
    );

    const unique = Array.from(
      new Map(discovered.map((d) => [d.id, d])).values(),
    ).map<DlnaDeviceDto>(
      ({
        id,
        friendlyName,
        manufacturer,
        modelName,
        host,
        supportedProtocols,
        supportsHls,
        supportsMp4,
        supportsMkv,
      }) => ({
        id,
        friendlyName,
        manufacturer,
        modelName,
        host,
        supportedProtocols,
        supportsHls,
        supportsMp4,
        supportsMkv,
      }),
    );

    return {
      mode: 'lan',
      lanDiscoveryAvailable: true,
      devices: unique,
    };
  }

  private async readCappedText(res: Response, maxBytes: number): Promise<string> {
    const contentLength = Number(res.headers.get('content-length') ?? '0');
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      await res.body?.cancel().catch(() => undefined);
      throw new BadRequestException('Resposta DLNA excede o tamanho máximo permitido.');
    }
    if (!res.body) {
      const text = await res.text();
      if (Buffer.byteLength(text, 'utf8') > maxBytes) {
        throw new BadRequestException('Resposta DLNA excede o tamanho máximo permitido.');
      }
      return text;
    }
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => undefined);
          throw new BadRequestException('Resposta DLNA excede o tamanho máximo permitido.');
        }
        chunks.push(value);
      }
    }
    return Buffer.concat(chunks.map((c) => Buffer.from(c)), total).toString('utf8');
  }

  private async sendSoapAction(
    controlUrl: string,
    action: string,
    innerXml: string,
    serviceType: string = AV_TRANSPORT_SERVICE_TYPE,
    timeoutMs = 4500,
  ): Promise<string> {
    if (!isLanHttpUrl(controlUrl)) {
      throw new BadRequestException('Endpoint DLNA inválido ou fora da rede local.');
    }
    const envelope = buildSoapEnvelope(action, innerXml, serviceType);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const response = await fetch(controlUrl, {
      method: 'POST',
      redirect: 'manual',
      signal: controller.signal,
      headers: {
        'Content-Type': 'text/xml; charset="utf-8"',
        SOAPACTION: `"${serviceType}#${action}"`,
      },
      body: envelope,
    }).finally(() => clearTimeout(timeout));

    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => undefined);
      throw new BadRequestException(`Dispositivo DLNA retornou redirecionamento inválido em ${action}.`);
    }

    const bodyText = await this.readCappedText(response, 512 * 1024);
    if (!response.ok) {
      throw new BadRequestException(
        `A TV DLNA recusou o comando ${action} (HTTP ${response.status}).`,
      );
    }
    return bodyText;
  }

  async castToDevice(dto: DlnaCastDto): Promise<{
    ok: true;
    deviceId: string;
    deviceName: string;
    state: 'PLAYING';
  }> {
    if (this.isCloudRuntime()) {
      throw new BadRequestException(
        'Transmissão LAN direta via servidor está indisponível em ambiente nuvem.',
      );
    }

    const device = this.getValidatedDevice(dto.deviceId);
    const metadata = buildDidlLiteMetadata({
      title: dto.title,
      streamUrl: dto.streamUrl,
      mimeType: dto.mimeType || 'video/mp4',
      subtitleUrl: dto.subtitleUrl,
    });

    // Algumas TVs (Samsung/Sony) exigem Stop prévio antes de trocar URI
    try {
      await this.sendSoapAction(
        device.avTransportControlUrl,
        'Stop',
        '<InstanceID>0</InstanceID>',
        AV_TRANSPORT_SERVICE_TYPE,
        2000,
      );
    } catch {
      // Ignora caso não haja sessão prévia ativa
    }

    try {
      await this.sendSoapAction(
        device.avTransportControlUrl,
        'SetAVTransportURI',
        `<InstanceID>0</InstanceID><CurrentURI>${xmlEscape(dto.streamUrl)}</CurrentURI><CurrentURIMetaData>${xmlEscape(metadata)}</CurrentURIMetaData>`,
      );
    } catch {
      // Fallback para renderers estritos (LG/Philips/Roku) que rejeitam tags DIDL-Lite extensas
      await this.sendSoapAction(
        device.avTransportControlUrl,
        'SetAVTransportURI',
        `<InstanceID>0</InstanceID><CurrentURI>${xmlEscape(dto.streamUrl)}</CurrentURI><CurrentURIMetaData></CurrentURIMetaData>`,
      );
    }

    await this.sendSoapAction(
      device.avTransportControlUrl,
      'Play',
      '<InstanceID>0</InstanceID><Speed>1</Speed>',
    );

    return {
      ok: true,
      deviceId: device.id,
      deviceName: device.friendlyName,
      state: 'PLAYING',
    };
  }

  async controlDevice(dto: DlnaControlDto): Promise<{
    ok: true;
    deviceId: string;
    action: DlnaControlDto['action'];
  }> {
    if (this.isCloudRuntime()) {
      throw new BadRequestException(
        'Controle LAN direto via servidor está indisponível em ambiente nuvem.',
      );
    }

    const device = this.getValidatedDevice(dto.deviceId);

    switch (dto.action) {
      case 'PLAY':
        await this.sendSoapAction(
          device.avTransportControlUrl,
          'Play',
          '<InstanceID>0</InstanceID><Speed>1</Speed>',
        );
        break;
      case 'PAUSE':
        await this.sendSoapAction(
          device.avTransportControlUrl,
          'Pause',
          '<InstanceID>0</InstanceID>',
        );
        break;
      case 'STOP':
        await this.sendSoapAction(
          device.avTransportControlUrl,
          'Stop',
          '<InstanceID>0</InstanceID>',
        );
        break;
      case 'SEEK':
        await this.sendSoapAction(
          device.avTransportControlUrl,
          'Seek',
          `<InstanceID>0</InstanceID><Unit>REL_TIME</Unit><Target>${formatDlnaTime(dto.positionSeconds ?? 0)}</Target>`,
        );
        break;
    }

    return {
      ok: true,
      deviceId: device.id,
      action: dto.action,
    };
  }

  async getDeviceStatus(deviceId: string): Promise<DlnaDeviceStatusDto> {
    if (this.isCloudRuntime()) {
      throw new BadRequestException(
        'Consulta de status LAN indisponível em ambiente nuvem.',
      );
    }

    const device = this.getValidatedDevice(deviceId);
    const [transportXml, positionXml] = await Promise.all([
      this.sendSoapAction(
        device.avTransportControlUrl,
        'GetTransportInfo',
        '<InstanceID>0</InstanceID>',
      ),
      this.sendSoapAction(
        device.avTransportControlUrl,
        'GetPositionInfo',
        '<InstanceID>0</InstanceID>',
      ).catch(() => ''),
    ]);

    const transport = parseTransportInfoXml(transportXml);
    const position = parsePositionInfoXml(positionXml);

    return {
      deviceId: device.id,
      deviceName: device.friendlyName,
      transportState: transport.transportState,
      playbackState: mapTransportState(transport.transportState),
      positionSeconds: position.positionSeconds,
      durationSeconds: position.durationSeconds,
      trackUri: position.trackUri,
    };
  }
}
