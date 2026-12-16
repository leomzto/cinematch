import fs from 'node:fs';
import path from 'node:path';
import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import {
  sourceHasPtBrAudio,
  sourceHasPtBrSubtitles,
  type StreamingMediaQuery,
  type StreamingProvider,
  type StreamingProviderHealth,
  type StreamingProviderSearchQuery,
  type StreamingProviderSearchResult,
  type StreamingSeasonInfo,
  type StreamingSource,
} from '../contracts/streaming-provider.contract';

const audioTrackSchema = z.object({
  code: z.string().min(1),
  label: z.string().min(1),
  isDubbed: z.boolean().default(false),
  isDefault: z.boolean().optional(),
});

const subtitleTrackSchema = z.object({
  code: z.string().min(1),
  label: z.string().min(1),
  format: z.enum(['vtt', 'srt', 'embedded']).default('vtt'),
  url: z.string().min(1).optional(),
  isDefault: z.boolean().optional(),
});

const sourceEntrySchema = z.object({
  format: z.enum(['HLS', 'DASH', 'MP4', 'IFRAME']),
  url: z.string().min(1),
  quality: z.string().optional(),
  label: z.string().optional(),
  audioTracks: z.array(audioTrackSchema).default([]),
  subtitleTracks: z.array(subtitleTrackSchema).default([]),
});

const manifestItemSchema = z.object({
  tmdbId: z.coerce.number().int().positive(),
  type: z.enum(['MOVIE', 'SERIES']),
  title: z.string().min(1),
  year: z.coerce.number().int().optional(),
  seasonNumber: z.coerce.number().int().min(0).optional(),
  episodeNumber: z.coerce.number().int().min(1).optional(),
  episodeName: z.string().optional(),
  sources: z.array(sourceEntrySchema).min(1),
});

const manifestSchema = z.array(manifestItemSchema);

export type ConfiguredManifestItem = z.infer<typeof manifestItemSchema>;

/**
 * Adaptador isolado para mídia própria ou licenciada explicitamente configurada
 * via variáveis de ambiente (`CINESTREAM_MEDIA_MANIFEST_JSON` ou
 * `CINESTREAM_MEDIA_MANIFEST_PATH`). Não fabrica fontes quando não configurado.
 */
@Injectable()
export class ConfiguredMediaAdapter implements StreamingProvider {
  readonly id = 'configured-media';
  readonly name = 'Acervo Configurado (Autorizado)';
  readonly kind = 'DIRECT_PLAYBACK' as const;
  readonly priority = 100;
  readonly catalogMode = 'LISTED' as const;

  private readonly logger = new Logger(ConfiguredMediaAdapter.name);
  private cachedRawKey: string | null = null;
  private cachedItems: ConfiguredManifestItem[] = [];

  private resolveManifestPath(filePath: string): string {
    return path.isAbsolute(filePath) ? filePath : path.resolve(process.cwd(), filePath);
  }

  private loadManifest(): ConfiguredManifestItem[] {
    const inlineJson = process.env.CINESTREAM_MEDIA_MANIFEST_JSON?.trim() ?? '';
    const filePath = process.env.CINESTREAM_MEDIA_MANIFEST_PATH?.trim() ?? '';
    const cacheKey = `${inlineJson}::${filePath}`;

    if (this.cachedRawKey === cacheKey) {
      return this.cachedItems;
    }

    let rawJson = inlineJson;
    if (!rawJson && filePath) {
      try {
        const resolved = this.resolveManifestPath(filePath);
        if (fs.existsSync(resolved)) {
          rawJson = fs.readFileSync(resolved, 'utf8');
        }
      } catch (err) {
        this.logger.warn(
          `Não foi possível ler CINESTREAM_MEDIA_MANIFEST_PATH (${filePath}): ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }

    if (!rawJson) {
      this.cachedRawKey = cacheKey;
      this.cachedItems = [];
      return [];
    }

    try {
      const parsed = JSON.parse(rawJson);
      const validated = manifestSchema.safeParse(parsed);
      if (!validated.success) {
        this.logger.warn(
          `Manifesto Claquet TV+ inválido: ${validated.error.issues.map((i) => i.message).join('; ')}`,
        );
        this.cachedRawKey = cacheKey;
        this.cachedItems = [];
        return [];
      }
      this.cachedRawKey = cacheKey;
      this.cachedItems = validated.data;
      return validated.data;
    } catch (err) {
      this.logger.warn(
        `Falha ao interpretar JSON de mídia Claquet TV+: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      this.cachedRawKey = cacheKey;
      this.cachedItems = [];
      return [];
    }
  }

  isConfigured(): boolean {
    return this.loadManifest().length > 0;
  }

  getConfigStatus(): StreamingProviderHealth {
    const items = this.loadManifest();
    const formats = [...new Set(items.flatMap((i) => i.sources.map((s) => s.format)))];
    return {
      id: this.id,
      name: this.name,
      kind: this.kind,
      priority: this.priority,
      configured: items.length > 0,
      formats,
      ...(items.length === 0
        ? {
            reason:
              'Configure CINESTREAM_MEDIA_MANIFEST_JSON ou CINESTREAM_MEDIA_MANIFEST_PATH com fontes autorizadas (HLS, DASH, MP4 ou IFRAME).',
          }
        : {}),
    };
  }

  private toStreamingSources(entry: ConfiguredManifestItem): StreamingSource[] {
    return entry.sources.map((src) => ({
      providerId: this.id,
      providerName: this.name,
      kind: 'DIRECT_PLAYBACK',
      format: src.format,
      url: src.url,
      quality: src.quality,
      label: src.label,
      audioTracks: src.audioTracks,
      subtitleTracks: src.subtitleTracks,
      isEmbed: src.format === 'IFRAME',
    }));
  }

  async searchCatalog(query: StreamingProviderSearchQuery): Promise<StreamingProviderSearchResult> {
    const items = this.loadManifest();
    const q = query.query?.trim().toLowerCase() ?? '';
    const limit = query.limit ?? 20;

    const grouped = new Map<string, ConfiguredManifestItem[]>();
    for (const item of items) {
      if (query.type && item.type !== query.type) continue;
      if (q && !item.title.toLowerCase().includes(q)) continue;
      const key = `${item.type}:${item.tmdbId}`;
      const list = grouped.get(key) ?? [];
      list.push(item);
      grouped.set(key, list);
    }

    const matches = [...grouped.values()].slice(0, limit).map((entries) => {
      const first = entries[0];
      const allSources = entries.flatMap((e) => this.toStreamingSources(e));
      return {
        tmdbId: first.tmdbId,
        type: first.type,
        title: first.title,
        year: first.year ?? null,
        providerId: this.id,
        providerName: this.name,
        hasDirectPlayback: true,
        hasPtBrAudio: allSources.some((s) => sourceHasPtBrAudio(s)),
        hasPtBrSubtitles: allSources.some((s) => sourceHasPtBrSubtitles(s)),
        formats: [...new Set(allSources.map((s) => s.format))],
      };
    });

    return {
      providerId: this.id,
      items: matches,
    };
  }

  async getPlaybackSources(query: StreamingMediaQuery): Promise<StreamingSource[]> {
    const items = this.loadManifest();
    const matching = items.filter((item) => {
      if (item.tmdbId !== query.tmdbId || item.type !== query.type) return false;
      if (query.type === 'SERIES') {
        if (
          typeof query.seasonNumber === 'number' &&
          typeof item.seasonNumber === 'number' &&
          item.seasonNumber !== query.seasonNumber
        ) {
          return false;
        }
        if (
          typeof query.episodeNumber === 'number' &&
          typeof item.episodeNumber === 'number' &&
          item.episodeNumber !== query.episodeNumber
        ) {
          return false;
        }
      }
      return true;
    });

    return matching.flatMap((entry) => this.toStreamingSources(entry));
  }

  async getSeasonsAndEpisodes(query: StreamingMediaQuery): Promise<StreamingSeasonInfo[]> {
    if (query.type !== 'SERIES') return [];
    const items = this.loadManifest().filter(
      (item) =>
        item.tmdbId === query.tmdbId &&
        item.type === 'SERIES' &&
        typeof item.seasonNumber === 'number' &&
        typeof item.episodeNumber === 'number',
    );

    const seasonsMap = new Map<number, StreamingSeasonInfo>();
    for (const item of items) {
      const sNum = item.seasonNumber!;
      const eNum = item.episodeNumber!;
      const existing = seasonsMap.get(sNum) ?? {
        seasonNumber: sNum,
        name: `Temporada ${sNum}`,
        airDate: null,
        episodeCount: 0,
        posterPath: null,
        episodes: [],
      };
      if (!existing.episodes.some((ep) => ep.episodeNumber === eNum)) {
        existing.episodes.push({
          episodeNumber: eNum,
          name: item.episodeName ?? `Episódio ${eNum}`,
          overview: null,
          airDate: null,
          runtimeMinutes: null,
          stillPath: null,
          tmdbRating: null,
        });
        existing.episodeCount = existing.episodes.length;
      }
      seasonsMap.set(sNum, existing);
    }

    return [...seasonsMap.values()]
      .map((s) => ({
        ...s,
        episodes: s.episodes.sort((a, b) => a.episodeNumber - b.episodeNumber),
      }))
      .sort((a, b) => a.seasonNumber - b.seasonNumber);
  }
}
