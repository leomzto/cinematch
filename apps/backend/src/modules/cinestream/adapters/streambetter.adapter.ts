import { Injectable, Logger } from '@nestjs/common';
import {
  normalizeStreamingLanguageCode,
  type StreamingFormat,
  type StreamingMediaQuery,
  type StreamingProvider,
  type StreamingProviderCatalogMatch,
  type StreamingProviderHealth,
  type StreamingProviderSearchQuery,
  type StreamingProviderSearchResult,
  type StreamingSeasonInfo,
  type StreamingSource,
} from '../contracts/streaming-provider.contract';

const STREAMBETTER_BASE_URL = 'https://streambetter.me';
const REQUEST_TIMEOUT_MS = 5000;

interface StreamBetterTitleItem {
  tmdb_id?: number;
  title?: string;
  type?: string;
  release_year?: number | null;
}

interface StreamBetterLookupResponse {
  success?: boolean;
  exists?: boolean;
  title?: StreamBetterTitleItem;
  titles?: StreamBetterTitleItem[];
}

interface StreamBetterV1Source {
  url?: string;
  type?: string;
  format?: string;
  quality?: string;
  label?: string;
  language?: string;
  audio?: string;
  dubbed?: boolean;
}

interface StreamBetterV1Response {
  success?: boolean;
  sources?: StreamBetterV1Source[];
}

/**
 * Adaptador para o provedor StreamBetter (`https://streambetter.me`).
 *
 * Mantido DESABILITADO por padrão:
 * - Embeds públicos estão protegidos por Cloudflare Turnstile ("Verificando...") e
 *   podem retornar HTTP 451 (nunca contornados por este adaptador).
 * - Links diretos (`/api/v1/stream`) exigem chave secreta (`CINESTREAM_STREAMBETTER_API_KEY`).
 * - Sem licença comercial de distribuição documentada.
 */
@Injectable()
export class StreamBetterAdapter implements StreamingProvider {
  readonly id = 'streambetter';
  readonly name = 'StreamBetter';
  readonly kind = 'DIRECT_PLAYBACK' as const;
  readonly priority = 40;
  readonly catalogMode = 'LISTED' as const;

  private readonly logger = new Logger(StreamBetterAdapter.name);

  isConfigured(): boolean {
    return process.env.CINESTREAM_STREAMBETTER_ENABLED?.trim().toLowerCase() === 'true';
  }

  private getApiKey(): string {
    return process.env.CINESTREAM_STREAMBETTER_API_KEY?.trim() ?? '';
  }

  private getEmbedKey(): string {
    return process.env.CINESTREAM_STREAMBETTER_EMBED_KEY?.trim() ?? '';
  }

  getConfigStatus(): StreamingProviderHealth {
    const configured = this.isConfigured();
    const hasApiKey = Boolean(this.getApiKey());
    const formats: StreamingFormat[] = hasApiKey ? ['HLS', 'MP4', 'IFRAME'] : ['IFRAME'];

    let reason: string;
    if (!configured) {
      reason =
        'Desabilitado por padrão (embed público protegido por Cloudflare Turnstile e sem licença documentada). Para ativar, defina CINESTREAM_STREAMBETTER_ENABLED=true e opcionalmente CINESTREAM_STREAMBETTER_API_KEY / CINESTREAM_STREAMBETTER_EMBED_KEY.';
    } else if (!hasApiKey) {
      reason =
        'Ativo em modo IFRAME canônico; pode exigir desafio Cloudflare Turnstile no navegador. Configure CINESTREAM_STREAMBETTER_API_KEY para consultar /api/v1/stream.';
    } else {
      reason = 'Ativo com chave de API (/api/v1/stream) e fallback IFRAME canônico.';
    }

    return {
      id: this.id,
      name: this.name,
      kind: this.kind,
      priority: this.priority,
      configured,
      formats,
      reason,
    };
  }

  private async fetchJson<T>(url: string, headers?: Record<string, string>): Promise<T | null> {
    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          ...headers,
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (!response.ok) {
        return null;
      }

      return (await response.json()) as T;
    } catch (err) {
      this.logger.warn(
        `Falha ao consultar StreamBetter (${new URL(url).pathname}): ${
          err instanceof Error ? err.message : 'erro desconhecido'
        }`,
      );
      return null;
    }
  }

  async searchCatalog(query: StreamingProviderSearchQuery): Promise<StreamingProviderSearchResult> {
    if (!this.isConfigured()) {
      return { providerId: this.id, items: [] };
    }

    const typeParam = query.type === 'SERIES' ? 'tv' : query.type === 'MOVIE' ? 'movie' : '';
    const limit = Math.min(Math.max(query.limit ?? 20, 1), 100);
    const params = new URLSearchParams({ limit: String(limit) });
    if (typeParam) {
      params.set('type', typeParam);
    }

    const data = await this.fetchJson<StreamBetterLookupResponse>(
      `${STREAMBETTER_BASE_URL}/api/titles?${params.toString()}`,
    );

    if (!data?.success || !Array.isArray(data.titles)) {
      return { providerId: this.id, items: [] };
    }

    const needle = query.query?.trim().toLowerCase() ?? '';
    const items: StreamingProviderCatalogMatch[] = [];

    for (const item of data.titles) {
      if (!item.tmdb_id || !item.title) continue;
      if (needle && !item.title.toLowerCase().includes(needle)) continue;
      items.push({
        tmdbId: item.tmdb_id,
        type: item.type === 'tv' ? 'SERIES' : 'MOVIE',
        title: item.title,
        year: item.release_year ?? null,
        providerId: this.id,
        providerName: this.name,
        hasDirectPlayback: true,
        hasPtBrAudio: false,
        hasPtBrSubtitles: false,
        formats: ['IFRAME'],
      });
    }

    return { providerId: this.id, items };
  }

  private mapV1Format(rawFormat?: string, url?: string): StreamingFormat | null {
    const normalized = (rawFormat ?? '').trim().toUpperCase();
    if (normalized === 'HLS' || normalized === 'M3U8' || url?.includes('.m3u8')) return 'HLS';
    if (normalized === 'DASH' || normalized === 'MPD' || url?.includes('.mpd')) return 'DASH';
    if (normalized === 'MP4' || url?.includes('.mp4')) return 'MP4';
    return null;
  }

  async getPlaybackSources(query: StreamingMediaQuery): Promise<StreamingSource[]> {
    if (!this.isConfigured() || !Number.isInteger(query.tmdbId) || query.tmdbId <= 0) {
      return [];
    }

    if (
      query.type === 'SERIES' &&
      (typeof query.seasonNumber !== 'number' ||
        !Number.isInteger(query.seasonNumber) ||
        query.seasonNumber < 0 ||
        typeof query.episodeNumber !== 'number' ||
        !Number.isInteger(query.episodeNumber) ||
        query.episodeNumber < 1)
    ) {
      return [];
    }

    const sources: StreamingSource[] = [];
    const apiKey = this.getApiKey();

    if (apiKey) {
      const streamParams = new URLSearchParams({
        type: query.type === 'SERIES' ? 'tv' : 'movie',
        tmdb_id: String(query.tmdbId),
      });
      if (query.type === 'SERIES') {
        streamParams.set('season', String(query.seasonNumber));
        streamParams.set('episode', String(query.episodeNumber));
      }

      const v1Data = await this.fetchJson<StreamBetterV1Response>(
        `${STREAMBETTER_BASE_URL}/api/v1/stream?${streamParams.toString()}`,
        { Authorization: `Bearer ${apiKey}` },
      );

      if (v1Data?.success && Array.isArray(v1Data.sources)) {
        for (const entry of v1Data.sources) {
          if (!entry.url) continue;
          const format = this.mapV1Format(entry.format ?? entry.type, entry.url);
          if (!format) continue;

          const langCode = normalizeStreamingLanguageCode(entry.language ?? entry.audio, entry.label);
          sources.push({
            providerId: this.id,
            providerName: this.name,
            kind: 'DIRECT_PLAYBACK',
            format,
            url: entry.url,
            quality: entry.quality,
            label: entry.label,
            audioTracks: langCode
              ? [
                  {
                    code: langCode,
                    label: entry.label || langCode,
                    isDubbed: Boolean(entry.dubbed),
                  },
                ]
              : [],
            subtitleTracks: [],
          });
        }
      }
    }

    // Confirma existência no catálogo público antes de sugerir embed canônico (nunca contorna HTTP 451).
    const existsData = await this.fetchJson<StreamBetterLookupResponse>(
      `${STREAMBETTER_BASE_URL}/api/titles?tmdb_id=${query.tmdbId}`,
    );

    if (!existsData?.success || !existsData.exists) {
      return sources;
    }

    const embedPath =
      query.type === 'SERIES'
        ? `/serie/${query.tmdbId}/${query.seasonNumber}/${query.episodeNumber}`
        : `/filme/${query.tmdbId}`;

    const embedParams = new URLSearchParams();
    const embedKey = this.getEmbedKey();
    if (embedKey) {
      embedParams.set('key', embedKey);
    }

    const embedUrl = `${STREAMBETTER_BASE_URL}${embedPath}${
      embedParams.toString() ? `?${embedParams.toString()}` : ''
    }`;

    sources.push({
      providerId: this.id,
      providerName: this.name,
      kind: 'DIRECT_PLAYBACK',
      format: 'IFRAME',
      url: embedUrl,
      label: 'StreamBetter Embed (Sujeito a Cloudflare Turnstile)',
      audioTracks: [],
      subtitleTracks: [],
    });

    return sources;
  }

  async getSeasonsAndEpisodes(_query: StreamingMediaQuery): Promise<StreamingSeasonInfo[]> {
    // Em testes reais, /api/season-episodes retornou episodes: [] para múltiplas séries populares.
    return [];
  }
}
