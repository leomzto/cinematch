import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppEnv } from '../../config/env.schema';

const OMDB_BASE_URL = 'https://www.omdbapi.com/';
const REQUEST_TIMEOUT_MS = 6000;

export interface OmdbEnrichment {
  imdbRating: number | null;
  imdbVoteCount: number | null;
  metascore: number | null;
  rottenTomatoes: number | null;
  awardsText: string | null;
}

interface OmdbRawResponse {
  Response?: string;
  imdbRating?: string;
  imdbVotes?: string;
  Metascore?: string;
  Awards?: string;
  Ratings?: Array<{ Source?: string; Value?: string }>;
}

@Injectable()
export class OmdbClient {
  private readonly logger = new Logger(OmdbClient.name);

  constructor(private readonly config: ConfigService<AppEnv, true>) {}

  private getApiKey(): string | null {
    const key = this.config.get('OMDB_API_KEY', { infer: true });
    return key && key.trim().length > 0 ? key.trim() : null;
  }

  isConfigured(): boolean {
    return this.getApiKey() !== null;
  }

  async getByImdbId(imdbId: string): Promise<OmdbEnrichment | null> {
    const apiKey = this.getApiKey();
    if (!apiKey || !imdbId) {
      return null;
    }

    const url = new URL(OMDB_BASE_URL);
    url.searchParams.set('i', imdbId);
    url.searchParams.set('apikey', apiKey);

    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (!response.ok) {
        this.logger.warn(`OMDb retornou status ${response.status} para ${imdbId}`);
        return null;
      }

      const raw = (await response.json()) as OmdbRawResponse;
      if (raw.Response === 'False') {
        return null;
      }

      const imdbRating =
        raw.imdbRating && raw.imdbRating !== 'N/A' ? Number.parseFloat(raw.imdbRating) : NaN;
      const imdbVoteCount =
        raw.imdbVotes && raw.imdbVotes !== 'N/A'
          ? Number.parseInt(raw.imdbVotes.replace(/,/g, ''), 10)
          : NaN;
      const metascore =
        raw.Metascore && raw.Metascore !== 'N/A' ? Number.parseInt(raw.Metascore, 10) : NaN;

      const rtEntry = raw.Ratings?.find((r) => r.Source === 'Rotten Tomatoes');
      const rtMatch = rtEntry?.Value ? /^(\d+)%$/.exec(rtEntry.Value.trim()) : null;
      const rottenTomatoes = rtMatch ? Number.parseInt(rtMatch[1], 10) : null;

      const awardsText =
        raw.Awards && raw.Awards !== 'N/A' && raw.Awards.trim().length > 0
          ? raw.Awards.trim()
          : null;

      return {
        imdbRating: Number.isFinite(imdbRating) ? imdbRating : null,
        imdbVoteCount: Number.isFinite(imdbVoteCount) ? imdbVoteCount : null,
        metascore: Number.isFinite(metascore) ? metascore : null,
        rottenTomatoes,
        awardsText,
      };
    } catch (err) {
      const name = err instanceof Error ? err.name : 'UnknownError';
      this.logger.warn(`Falha de rede/timeout ao consultar OMDb para ${imdbId}: ${name}`);
      return null;
    }
  }
}
