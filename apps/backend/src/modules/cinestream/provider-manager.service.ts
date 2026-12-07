import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import {
  CINESTREAM_PROVIDERS,
  normalizeStreamingLanguageCode,
  sourceHasPtBrAudio,
  sourceHasPtBrSubtitles,
  type AggregatedSourcesResult,
  type StreamingFormat,
  type StreamingMediaQuery,
  type StreamingProvider,
  type StreamingProviderCatalogMatch,
  type StreamingProviderError,
  type StreamingProviderHealth,
  type StreamingProviderSearchQuery,
  type StreamingSeasonInfo,
  type StreamingSource,
} from './contracts/streaming-provider.contract';

const VALID_DIRECT_FORMATS = new Set<StreamingFormat>(['HLS', 'DASH', 'MP4', 'IFRAME']);

function isSafeMediaUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

@Injectable()
export class ProviderManagerService {
  private readonly logger = new Logger(ProviderManagerService.name);
  private readonly registry = new Map<string, StreamingProvider>();

  constructor(
    @Optional()
    @Inject(CINESTREAM_PROVIDERS)
    initialProviders?: StreamingProvider[],
  ) {
    if (Array.isArray(initialProviders)) {
      for (const provider of initialProviders) {
        this.registerProvider(provider);
      }
    }
  }

  registerProvider(provider: StreamingProvider): void {
    this.registry.set(provider.id, provider);
  }

  unregisterProvider(providerId: string): boolean {
    return this.registry.delete(providerId);
  }

  getProvider(providerId: string): StreamingProvider | undefined {
    return this.registry.get(providerId);
  }

  private getOrderedProviders(): StreamingProvider[] {
    return [...this.registry.values()].sort((a, b) => b.priority - a.priority);
  }

  listProviders(): StreamingProviderHealth[] {
    return this.getOrderedProviders().map((provider) => {
      try {
        return provider.getConfigStatus();
      } catch (err) {
        return {
          id: provider.id,
          name: provider.name,
          kind: provider.kind,
          priority: provider.priority,
          configured: false,
          formats: [],
          reason: err instanceof Error ? err.message : 'Falha ao consultar status do provedor.',
        };
      }
    });
  }

  async searchAcrossProviders(query: StreamingProviderSearchQuery): Promise<{
    items: StreamingProviderCatalogMatch[];
    providerErrors: StreamingProviderError[];
  }> {
    const activeProviders = this.getOrderedProviders().filter((p) => {
      if (query.providerId && p.id !== query.providerId) {
        return false;
      }
      try {
        return p.isConfigured();
      } catch {
        return false;
      }
    });

    const settled = await Promise.allSettled(
      activeProviders.map((provider) => provider.searchCatalog(query)),
    );

    const items: StreamingProviderCatalogMatch[] = [];
    const providerErrors: StreamingProviderError[] = [];

    settled.forEach((result, index) => {
      const provider = activeProviders[index];
      if (result.status === 'fulfilled') {
        if (result.value.error) {
          providerErrors.push({
            providerId: provider.id,
            providerName: provider.name,
            message: result.value.error,
          });
        }
        items.push(...result.value.items);
      } else {
        const message =
          result.reason instanceof Error
            ? result.reason.message
            : 'Erro inesperado ao consultar catálogo do provedor.';
        this.logger.warn(`Provedor ${provider.id} falhou na busca: ${message}`);
        providerErrors.push({
          providerId: provider.id,
          providerName: provider.name,
          message,
        });
      }
    });

    return { items, providerErrors };
  }

  async getAggregatedSources(
    query: StreamingMediaQuery,
    options?: { requirePtBrSubtitles?: boolean; preferredProviderId?: string },
  ): Promise<AggregatedSourcesResult> {
    const activeProviders = this.getOrderedProviders().filter((p) => {
      try {
        return p.isConfigured();
      } catch {
        return false;
      }
    });

    const settled = await Promise.allSettled(
      activeProviders.map((provider) => provider.getPlaybackSources(query)),
    );

    const rawDirect: StreamingSource[] = [];
    const officialLinks: StreamingSource[] = [];
    const providerErrors: StreamingProviderError[] = [];

    settled.forEach((result, index) => {
      const provider = activeProviders[index];
      if (result.status !== 'fulfilled') {
        const message =
          result.reason instanceof Error
            ? result.reason.message
            : 'Falha ao consultar fontes de reprodução.';
        this.logger.warn(`Provedor ${provider.id} falhou para TMDB=${query.tmdbId}: ${message}`);
        providerErrors.push({
          providerId: provider.id,
          providerName: provider.name,
          message,
        });
        return;
      }

      for (const source of result.value) {
        if (!source.url || !isSafeMediaUrl(source.url)) {
          continue;
        }
        // Requisito 7: links oficiais (Watchmode/TMDB) NUNCA viram reprodução direta.
        if (provider.kind === 'OFFICIAL_LINK' || source.kind === 'OFFICIAL_LINK') {
          officialLinks.push({
            ...source,
            providerId: source.providerId || provider.id,
            providerName: source.providerName || provider.name,
            kind: 'OFFICIAL_LINK',
          });
          continue;
        }

        if (!VALID_DIRECT_FORMATS.has(source.format)) {
          continue;
        }

        rawDirect.push({
          ...source,
          providerId: source.providerId || provider.id,
          providerName: source.providerName || provider.name,
          kind: 'DIRECT_PLAYBACK',
          audioTracks: source.audioTracks.map((track) => ({
            ...track,
            code: normalizeStreamingLanguageCode(track.code, track.label) || track.code,
          })),
          subtitleTracks: source.subtitleTracks.map((sub) => ({
            ...sub,
            code: normalizeStreamingLanguageCode(sub.code, sub.label) || sub.code,
          })),
        });
      }
    });

    const filteredDirect = options?.requirePtBrSubtitles
      ? rawDirect.filter((src) => sourceHasPtBrSubtitles(src))
      : rawDirect;

    const providerPriority = new Map(activeProviders.map((p) => [p.id, p.priority]));

    const directSources = [...filteredDirect].sort((a, b) => {
      if (options?.preferredProviderId) {
        if (a.providerId === options.preferredProviderId && b.providerId !== options.preferredProviderId) {
          return -1;
        }
        if (b.providerId === options.preferredProviderId && a.providerId !== options.preferredProviderId) {
          return 1;
        }
      }
      const ptAudioDiff = Number(sourceHasPtBrAudio(b)) - Number(sourceHasPtBrAudio(a));
      if (ptAudioDiff !== 0) return ptAudioDiff;

      const ptSubDiff = Number(sourceHasPtBrSubtitles(b)) - Number(sourceHasPtBrSubtitles(a));
      if (ptSubDiff !== 0) return ptSubDiff;

      // Preferir player nativo (MP4/HLS/DASH) antes de IFRAME
      const iframeDiff = Number(a.format === 'IFRAME') - Number(b.format === 'IFRAME');
      if (iframeDiff !== 0) return iframeDiff;

      return (providerPriority.get(b.providerId) ?? 0) - (providerPriority.get(a.providerId) ?? 0);
    });

    const audioMap = new Map<string, { code: string; label: string; isDubbed: boolean }>();
    const subtitleMap = new Map<string, { code: string; label: string }>();

    for (const src of directSources) {
      for (const track of src.audioTracks) {
        const key = `${track.code.toLowerCase()}:${track.isDubbed ? 'dub' : 'orig'}`;
        if (!audioMap.has(key)) {
          audioMap.set(key, {
            code: track.code,
            label: track.label,
            isDubbed: track.isDubbed,
          });
        }
      }
      for (const sub of src.subtitleTracks) {
        const key = sub.code.toLowerCase();
        if (!subtitleMap.has(key)) {
          subtitleMap.set(key, {
            code: sub.code,
            label: sub.label,
          });
        }
      }
    }

    const hasDirectPlayback = directSources.length > 0;
    const hasPtBrAudio = directSources.some((src) => sourceHasPtBrAudio(src));
    const hasPtBrSubtitles = directSources.some((src) => sourceHasPtBrSubtitles(src));

    let audioNotice: string;
    if (!hasDirectPlayback) {
      audioNotice =
        'Nenhuma fonte de reprodução direta autorizada está configurada para este título no momento.';
    } else if (!hasPtBrAudio) {
      audioNotice = hasPtBrSubtitles
        ? 'Áudio dublado em português (PT-BR) não confirmado para estas fontes; reproduzindo com legendas em PT-BR.'
        : 'Áudio dublado e legendas em português (PT-BR) não confirmados para estas fontes.';
    } else {
      audioNotice = 'Áudio dublado em português (PT-BR) confirmado nas fontes disponíveis.';
    }

    return {
      directSources,
      officialLinks,
      hasDirectPlayback,
      hasPtBrAudio,
      hasPtBrSubtitles,
      meetsPtBrSubtitleRequirement: hasPtBrSubtitles,
      audioNotice,
      availableAudioLanguages: [...audioMap.values()],
      availableSubtitleLanguages: [...subtitleMap.values()],
      providerErrors,
    };
  }

  async getSeasonsAndEpisodes(query: StreamingMediaQuery): Promise<{
    seasons: StreamingSeasonInfo[];
    providerErrors: StreamingProviderError[];
  }> {
    if (query.type !== 'SERIES') {
      return { seasons: [], providerErrors: [] };
    }

    const activeProviders = this.getOrderedProviders().filter((p) => {
      try {
        return p.isConfigured();
      } catch {
        return false;
      }
    });

    const settled = await Promise.allSettled(
      activeProviders.map((provider) => provider.getSeasonsAndEpisodes(query)),
    );

    const providerErrors: StreamingProviderError[] = [];
    const seasonMap = new Map<number, StreamingSeasonInfo>();

    settled.forEach((result, index) => {
      const provider = activeProviders[index];
      if (result.status !== 'fulfilled') {
        const message =
          result.reason instanceof Error
            ? result.reason.message
            : 'Falha ao consultar temporadas e episódios.';
        providerErrors.push({
          providerId: provider.id,
          providerName: provider.name,
          message,
        });
        return;
      }

      for (const season of result.value) {
        const existing = seasonMap.get(season.seasonNumber);
        if (!existing) {
          seasonMap.set(season.seasonNumber, {
            ...season,
            episodes: [...season.episodes].sort((a, b) => a.episodeNumber - b.episodeNumber),
          });
        } else if (existing.episodes.length === 0 && season.episodes.length > 0) {
          seasonMap.set(season.seasonNumber, {
            ...existing,
            ...season,
            episodes: [...season.episodes].sort((a, b) => a.episodeNumber - b.episodeNumber),
          });
        }
      }
    });

    const seasons = [...seasonMap.values()].sort((a, b) => a.seasonNumber - b.seasonNumber);
    return { seasons, providerErrors };
  }
}
