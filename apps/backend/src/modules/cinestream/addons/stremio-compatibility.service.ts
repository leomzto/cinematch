import { Injectable } from '@nestjs/common';
import type {
  NormalizedAddonCatalogItem,
  NormalizedAddonStream,
  NormalizedAddonSubtitle,
  StremioManifest,
  StremioMeta,
  StremioMetaPreview,
  StremioStream,
  StremioSubtitle,
} from '@cinematch/cinestream-addon-types';
import {
  classifyStremioStream,
  extractQualityBadge,
  normalizeStremioResourceSupport,
  parseStrictAddonLanguage,
} from '@cinematch/cinestream-addon-utils';
import { z } from 'zod';

const extraDescriptorSchema = z.object({
  name: z.string().min(1),
  isRequired: z.boolean().optional(),
  options: z.array(z.string()).optional(),
  optionsLimit: z.number().int().positive().optional(),
});

const catalogDescriptorSchema = z.object({
  type: z.string().min(1),
  id: z.string().min(1),
  name: z.string().optional(),
  extra: z.array(extraDescriptorSchema).optional(),
  extraSupported: z.array(z.string()).optional(),
  extraRequired: z.array(z.string()).optional(),
});

const resourceSchema = z.union([
  z.string().min(1),
  z.object({
    name: z.string().min(1),
    types: z.array(z.string()).optional(),
    idPrefixes: z.array(z.string()).optional(),
  }),
]);

export const stremioManifestSchema = z.object({
  id: z.string().trim().min(3).max(160),
  version: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(160),
  description: z.string().max(1200).optional(),
  logo: z.string().optional(),
  background: z.string().optional(),
  types: z.array(z.string().min(1)).min(1),
  resources: z.array(resourceSchema).default([]),
  catalogs: z.array(catalogDescriptorSchema).default([]),
  idPrefixes: z.array(z.string()).optional(),
  behaviorHints: z
    .object({
      adult: z.boolean().optional(),
      p2p: z.boolean().optional(),
      configurable: z.boolean().optional(),
      configurationRequired: z.boolean().optional(),
    })
    .optional(),
});

@Injectable()
export class StremioCompatibilityService {
  validateManifest(raw: unknown): StremioManifest {
    return stremioManifestSchema.parse(raw) as StremioManifest;
  }

  getBaseUrlFromManifestUrl(manifestUrl: string): string {
    const parsed = new URL(manifestUrl);
    parsed.pathname = parsed.pathname.replace(/\/manifest\.json$/i, '');
    return parsed.toString().replace(/\/+$/, '');
  }

  supportsResource(
    manifest: StremioManifest,
    resourceName: string,
    stremioType: string,
    externalId: string,
  ): boolean {
    return normalizeStremioResourceSupport(manifest, resourceName, stremioType, externalId);
  }

  buildResourceUrl(
    manifestUrl: string,
    resource: 'catalog' | 'meta' | 'stream' | 'subtitles',
    type: string,
    id: string,
    extra?: Record<string, string>,
  ): string {
    const baseUrl = this.getBaseUrlFromManifestUrl(manifestUrl);
    const encodedType = encodeURIComponent(type);
    const encodedId = encodeURIComponent(id);

    if (resource === 'catalog' && extra && Object.keys(extra).length > 0) {
      const pairs = Object.entries(extra)
        .filter(([, v]) => Boolean(v && v.trim()))
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v.trim())}`)
        .join('&');
      if (pairs) {
        return `${baseUrl}/catalog/${encodedType}/${encodedId}/${pairs}.json`;
      }
    }

    return `${baseUrl}/${resource}/${encodedType}/${encodedId}.json`;
  }

  normalizeCatalogItems(
    addonKey: string,
    addonName: string,
    metas: StremioMetaPreview[],
  ): NormalizedAddonCatalogItem[] {
    const items: NormalizedAddonCatalogItem[] = [];
    for (const meta of metas) {
      if (!meta || typeof meta.id !== 'string' || typeof meta.name !== 'string') continue;
      if (meta.type !== 'movie' && meta.type !== 'series') continue;

      const imdbMatch = meta.id.match(/^(tt\d+)$/i);
      const tmdbMatch = meta.id.match(/^tmdb:(\d+)$/i);
      const yearMatch = String(meta.releaseInfo ?? '').match(/\b(19\d{2}|20\d{2})\b/);

      items.push({
        addonKey,
        addonName,
        externalId: meta.id,
        imdbId: imdbMatch ? imdbMatch[1].toLowerCase() : null,
        tmdbId: tmdbMatch ? Number(tmdbMatch[1]) : null,
        type: meta.type === 'series' ? 'SERIES' : 'MOVIE',
        title: meta.name.trim(),
        posterUrl: typeof meta.poster === 'string' && meta.poster.startsWith('http') ? meta.poster : null,
        backdropUrl:
          typeof meta.background === 'string' && meta.background.startsWith('http')
            ? meta.background
            : null,
        overview: typeof meta.description === 'string' ? meta.description : null,
        releaseYear: yearMatch ? Number(yearMatch[1]) : null,
      });
    }
    return items;
  }

  normalizeSubtitles(
    addonKey: string,
    addonName: string,
    subtitles: StremioSubtitle[],
  ): NormalizedAddonSubtitle[] {
    const results: NormalizedAddonSubtitle[] = [];
    for (let i = 0; i < subtitles.length; i += 1) {
      const sub = subtitles[i];
      if (!sub || typeof sub.url !== 'string' || !/^https?:\/\//i.test(sub.url)) continue;
      const langInfo = parseStrictAddonLanguage(sub.lang, sub.id);
      const lowerUrl = sub.url.toLowerCase();
      const format: 'vtt' | 'srt' = lowerUrl.includes('.srt') ? 'srt' : 'vtt';

      results.push({
        id: sub.id || `${addonKey}-sub-${i}`,
        addonKey,
        addonName,
        code: langInfo.code,
        rawLang: sub.lang || 'und',
        label: langInfo.label,
        format,
        url: sub.url,
        confirmedPtBr: langInfo.confirmedPtBr,
      });
    }
    return results;
  }

  normalizeStreams(
    addonKey: string,
    addonName: string,
    streams: StremioStream[],
  ): NormalizedAddonStream[] {
    const results: NormalizedAddonStream[] = [];

    for (const stream of streams) {
      if (!stream || typeof stream !== 'object') continue;
      const format = classifyStremioStream(stream);
      if (format === 'UNSUPPORTED') continue;

      const targetUrl = (stream.url || stream.externalUrl || '').trim();
      if (!targetUrl) continue;

      const combinedText = [stream.name, stream.title, stream.description].filter(Boolean).join(' ');
      const quality = extractQualityBadge(combinedText);
      const langInfo = parseStrictAddonLanguage(undefined, combinedText);
      const isDubbed = /\b(dub|dublado|dual\s*audio|pt[-_ ]?br)\b/i.test(combinedText);

      const embeddedSubs = Array.isArray(stream.subtitles)
        ? this.normalizeSubtitles(
            addonKey,
            addonName,
            stream.subtitles.map((s, idx) => ({
              id: s.id || `${addonKey}-stream-sub-${idx}`,
              url: s.url,
              lang: s.lang,
            })),
          )
        : [];

      results.push({
        addonKey,
        addonName,
        protocol: 'STREMIO',
        format,
        url: targetUrl,
        title: (stream.title || stream.name || addonName).trim(),
        quality,
        notWebReady: Boolean(stream.behaviorHints?.notWebReady),
        audioTracks:
          langInfo.code !== 'und'
            ? [
                {
                  code: langInfo.code,
                  label: langInfo.label,
                  isDubbed,
                  confirmedPtBr: langInfo.confirmedPtBr,
                },
              ]
            : [],
        subtitles: embeddedSubs,
      });
    }

    return results;
  }

  sanitizeMeta(raw: unknown): StremioMeta | null {
    if (!raw || typeof raw !== 'object') return null;
    const obj = raw as { meta?: unknown };
    if (!obj.meta || typeof obj.meta !== 'object') return null;
    const meta = obj.meta as StremioMeta;
    if (!meta.id || !meta.name) return null;
    return meta;
  }
}
