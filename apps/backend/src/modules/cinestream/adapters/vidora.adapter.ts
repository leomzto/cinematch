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

const VIDORA_BASE_URL = 'https://vidora.ac';

/**
 * Adaptador para o provedor Vidora (`https://vidora.ac`).
 *
 * Desabilitado por padrão por não possuir termos de licença/autorização comercial
 * documentados. Ativação explícita somente no backend via `CINESTREAM_VIDORA_ENABLED=true`.
 * Entrega exclusivamente fontes `IFRAME` (não fabrica faixas de áudio/legenda nem URL direta).
 */
@Injectable()
export class VidoraAdapter implements StreamingProvider {
  readonly id = 'vidora';
  readonly name = 'Vidora (Embed Externo)';
  readonly kind = 'DIRECT_PLAYBACK' as const;
  readonly priority = 50;
  readonly catalogMode = 'TMDB_ON_DEMAND' as const;

  isConfigured(): boolean {
    return process.env.CINESTREAM_VIDORA_ENABLED?.trim().toLowerCase() === 'true';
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
        ? 'Ativo via opt-in (IFRAME). Idiomas, áudio e legendas dependem do player externo e não são garantidos antecipadamente.'
        : 'Desabilitado por padrão (sem licença/termos documentados). Defina CINESTREAM_VIDORA_ENABLED=true no backend para uso experimental em IFRAME.',
    };
  }

  async searchCatalog(_query: StreamingProviderSearchQuery): Promise<StreamingProviderSearchResult> {
    // Vidora não disponibiliza API pública de catálogo/pesquisa.
    return {
      providerId: this.id,
      items: [],
    };
  }

  async getPlaybackSources(query: StreamingMediaQuery): Promise<StreamingSource[]> {
    if (!this.isConfigured() || !Number.isInteger(query.tmdbId) || query.tmdbId <= 0) {
      return [];
    }

    const params = new URLSearchParams({
      autoplay: 'false',
      title: 'true',
      poster: 'true',
    });

    if (query.type === 'MOVIE') {
      return [
        {
          providerId: this.id,
          providerName: this.name,
          kind: 'DIRECT_PLAYBACK',
          format: 'IFRAME',
          url: `${VIDORA_BASE_URL}/movie/${query.tmdbId}?${params.toString()}`,
          label: 'Vidora Embed (Idioma/Legenda no player)',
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
          url: `${VIDORA_BASE_URL}/tv/${query.tmdbId}/${query.seasonNumber}/${query.episodeNumber}?${params.toString()}`,
          label: `Vidora Embed T${query.seasonNumber}E${query.episodeNumber} (Idioma/Legenda no player)`,
          audioTracks: [],
          subtitleTracks: [],
        },
      ];
    }

    return [];
  }

  async getSeasonsAndEpisodes(_query: StreamingMediaQuery): Promise<StreamingSeasonInfo[]> {
    // Vidora não disponibiliza endpoint de temporadas/episódios.
    return [];
  }
}
