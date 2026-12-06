import { Injectable } from '@nestjs/common';
import { EXCLUDED_REALITY_VARIETY_WHERE, resolveLocalizedTranslation } from '../../../common/content-helpers';
import { PrismaService } from '../../../prisma/prisma.service';
import type {
  StreamingMediaQuery,
  StreamingProvider,
  StreamingProviderHealth,
  StreamingProviderSearchQuery,
  StreamingProviderSearchResult,
  StreamingSeasonInfo,
  StreamingSource,
} from '../contracts/streaming-provider.contract';

/**
 * Adaptador isolado de disponibilidade oficial (Watchmode / TMDB no banco do CineMatch).
 * Retorna exclusivamente `kind: 'OFFICIAL_LINK'` — nunca é tratado como reprodução direta.
 */
@Injectable()
export class OfficialAvailabilityAdapter implements StreamingProvider {
  readonly id = 'official-availability';
  readonly name = 'Onde Assistir Oficial (Watchmode / TMDB)';
  readonly kind = 'OFFICIAL_LINK' as const;
  readonly priority = 10;

  constructor(private readonly prisma: PrismaService) {}

  isConfigured(): boolean {
    return true;
  }

  getConfigStatus(): StreamingProviderHealth {
    return {
      id: this.id,
      name: this.name,
      kind: this.kind,
      priority: this.priority,
      configured: true,
      formats: ['IFRAME'],
      reason: 'Fornece links oficiais de streaming no Brasil (não é fonte de reprodução direta).',
    };
  }

  async searchCatalog(query: StreamingProviderSearchQuery): Promise<StreamingProviderSearchResult> {
    const q = query.query?.trim();
    const rows = await this.prisma.content.findMany({
      where: {
        ...EXCLUDED_REALITY_VARIETY_WHERE,
        ...(query.type ? { type: query.type } : {}),
        ...(q
          ? {
              OR: [
                { originalTitle: { contains: q, mode: 'insensitive' } },
                { translations: { some: { title: { contains: q, mode: 'insensitive' } } } },
              ],
            }
          : {}),
        availability: { some: { country: 'BR', webUrl: { not: null } } },
      },
      include: { translations: true },
      take: query.limit ?? 15,
      orderBy: [{ tmdbPopularity: 'desc' }, { id: 'asc' }],
    });

    return {
      providerId: this.id,
      items: rows.map((row) => ({
        tmdbId: row.tmdbId,
        type: row.type,
        title: resolveLocalizedTranslation(row.translations, row.originalTitle, 'pt-BR').title,
        year: row.releaseYear,
        providerId: this.id,
        providerName: this.name,
        hasDirectPlayback: false,
        hasPtBrAudio: false,
        hasPtBrSubtitles: false,
        formats: [],
      })),
    };
  }

  async getPlaybackSources(query: StreamingMediaQuery): Promise<StreamingSource[]> {
    const country = query.country ?? 'BR';
    const content = await this.prisma.content.findUnique({
      where: { type_tmdbId: { type: query.type, tmdbId: query.tmdbId } },
      select: {
        id: true,
        availability: {
          where: { country, webUrl: { not: null } },
          include: { provider: true },
          orderBy: [{ kind: 'asc' }, { providerId: 'asc' }],
        },
      },
    });

    if (!content) return [];

    return content.availability
      .filter((a) => Boolean(a.webUrl))
      .map((a) => ({
        providerId: `${this.id}:${a.providerId}`,
        providerName: a.provider.name,
        kind: 'OFFICIAL_LINK',
        format: 'IFRAME',
        url: a.webUrl!,
        quality: a.format ?? undefined,
        label:
          a.kind === 'SUBSCRIPTION'
            ? `${a.provider.name} (Assinatura)`
            : `${a.provider.name} (${a.kind})`,
        audioTracks: [],
        subtitleTracks: [],
        requiresSubscription: a.kind === 'SUBSCRIPTION',
        price: a.price,
        country: a.country,
      }));
  }

  async getSeasonsAndEpisodes(query: StreamingMediaQuery): Promise<StreamingSeasonInfo[]> {
    if (query.type !== 'SERIES') return [];
    const content = await this.prisma.content.findUnique({
      where: { type_tmdbId: { type: 'SERIES', tmdbId: query.tmdbId } },
      select: { id: true },
    });
    if (!content) return [];

    const seasons = await this.prisma.season.findMany({
      where: { seriesId: content.id, seasonNumber: { gt: 0 } },
      include: {
        episodes: {
          orderBy: { episodeNumber: 'asc' },
        },
      },
      orderBy: { seasonNumber: 'asc' },
    });

    return seasons.map((season) => ({
      seasonNumber: season.seasonNumber,
      name: season.name,
      airDate: season.airDate ? season.airDate.toISOString().slice(0, 10) : null,
      episodeCount: season.episodeCount ?? season.episodes.length,
      posterPath: season.posterPath,
      episodes: season.episodes.map((ep) => ({
        id: ep.id,
        episodeNumber: ep.episodeNumber,
        name: ep.name ?? `Episódio ${ep.episodeNumber}`,
        overview: ep.overview,
        airDate: ep.airDate ? ep.airDate.toISOString().slice(0, 10) : null,
        runtimeMinutes: ep.runtimeMinutes,
        stillPath: ep.stillPath,
        tmdbRating: ep.tmdbRating,
      })),
    }));
  }
}
