import { Injectable } from '@nestjs/common';
import type {
  StreamingMediaQuery,
  StreamingProvider,
  StreamingProviderHealth,
  StreamingProviderSearchQuery,
  StreamingProviderSearchResult,
  StreamingSeasonInfo,
  StreamingSource,
} from '../contracts/streaming-provider.contract';

const POMFY_BASE_URL = 'https://api.pomfy.stream';

/**
 * Adaptador para o provedor Pomfy (`https://api.pomfy.stream`).
 *
 * Mantido DESABILITADO por padrão após reprovação na homologação:
 * - `/lista` retornou HTTP 500 (`Supabase error: 522`);
 * - acesso direto às rotas de mídia retornou HTTP 403;
 * - em iframe (`localhost`), renderizou aviso de indisponibilidade sem inicializar player.
 */
@Injectable()
export class PomfyAdapter implements StreamingProvider {
  readonly id = 'pomfy';
  readonly name = 'Pomfy (Reprovado na Homologação)';
  readonly kind = 'DIRECT_PLAYBACK' as const;
  readonly priority = 45;
  readonly catalogMode = 'LISTED' as const;

  isConfigured(): boolean {
    const enabled = process.env.CINESTREAM_POMFY_ENABLED?.trim().toLowerCase() === 'true';
    const allowUnverified =
      process.env.CINESTREAM_POMFY_ALLOW_UNVERIFIED?.trim().toLowerCase() === 'true';
    return enabled && allowUnverified;
  }

  getConfigStatus(): StreamingProviderHealth {
    const configured = this.isConfigured();
    return {
      id: this.id,
      name: this.name,
      kind: this.kind,
      priority: this.priority,
      configured,
      formats: ['IFRAME'],
      reason: configured
        ? 'Forçado manualmente apesar da falha na homologação (CINESTREAM_POMFY_ENABLED=true + CINESTREAM_POMFY_ALLOW_UNVERIFIED=true).'
        : 'Desabilitado após reprovação na homologação: catálogo /lista retornou HTTP 500 (Supabase 522) e embed não inicializou player.',
    };
  }

  async searchCatalog(_query: StreamingProviderSearchQuery): Promise<StreamingProviderSearchResult> {
    // /lista retornou HTTP 500 (Supabase 522) durante a homologação.
    return {
      providerId: this.id,
      items: [],
    };
  }

  async getPlaybackSources(query: StreamingMediaQuery): Promise<StreamingSource[]> {
    if (!this.isConfigured() || !Number.isInteger(query.tmdbId) || query.tmdbId <= 0) {
      return [];
    }

    if (query.type === 'MOVIE') {
      return [
        {
          providerId: this.id,
          providerName: this.name,
          kind: 'DIRECT_PLAYBACK',
          format: 'IFRAME',
          url: `${POMFY_BASE_URL}/filme/${query.tmdbId}`,
          label: 'Pomfy Embed (Experimental)',
          audioTracks: [],
          subtitleTracks: [],
        },
      ];
    }

    if (
      query.type === 'SERIES' &&
      typeof query.seasonNumber === 'number' &&
      Number.isInteger(query.seasonNumber) &&
      query.seasonNumber >= 0 &&
      typeof query.episodeNumber === 'number' &&
      Number.isInteger(query.episodeNumber) &&
      query.episodeNumber >= 1
    ) {
      return [
        {
          providerId: this.id,
          providerName: this.name,
          kind: 'DIRECT_PLAYBACK',
          format: 'IFRAME',
          url: `${POMFY_BASE_URL}/serie/${query.tmdbId}/${query.seasonNumber}/${query.episodeNumber}`,
          label: `Pomfy Embed T${query.seasonNumber}E${query.episodeNumber} (Experimental)`,
          audioTracks: [],
          subtitleTracks: [],
        },
      ];
    }

    return [];
  }

  async getSeasonsAndEpisodes(_query: StreamingMediaQuery): Promise<StreamingSeasonInfo[]> {
    return [];
  }
}
