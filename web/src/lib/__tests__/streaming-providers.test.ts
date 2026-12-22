import { describe, expect, it } from 'vitest';
import {
  CLAQUET_STREAMING_CATALOG_SERVICES,
  partitionStreamingProviders,
  sortStreamingProviders,
} from '../streaming-providers';

describe('streaming-providers (Watchmode API attributes)', () => {
  it('ordena plataformas famosas primeiro (Netflix, Prime Video, HBO Max, Paramount+, AppleTV+, Disney+) e envia menos conhecidos, variantes e compras para others', () => {
    const raw = [
      { id: 349, name: 'AppleTV', logoPath: 'https://cdn.watchmode.com/provider_logos/appletv_100px.png', sourceType: 'purchase' },
      { id: 490, name: 'HBO Max (Via Amazon Prime)', logoPath: 'https://cdn.watchmode.com/provider_logos/hbomax_100px.png', sourceType: 'sub' },
      { id: 372, name: 'Disney+', logoPath: 'https://cdn.watchmode.com/provider_logos/disney_100px.png', sourceType: 'sub' },
      { id: 421, name: 'Curiosity Stream', logoPath: 'https://cdn.watchmode.com/provider_logos/curiosity_100px.png', sourceType: 'sub' },
      { id: 371, name: 'AppleTV+', logoPath: 'https://cdn.watchmode.com/provider_logos/appletvplus_100px.png', sourceType: 'sub' },
      { id: 444, name: 'Paramount+', logoPath: 'https://cdn.watchmode.com/provider_logos/paramount_100px.png', sourceType: 'sub' },
      { id: 387, name: 'HBO Max', logoPath: 'https://cdn.watchmode.com/provider_logos/hbomax_100px.png', sourceType: 'sub' },
      { id: 26, name: 'Prime Video', logoPath: 'https://cdn.watchmode.com/provider_logos/prime_video_100px.png', sourceType: 'sub' },
      { id: 203, name: 'Netflix', logoPath: 'https://cdn.watchmode.com/provider_logos/netflix_100px.png', sourceType: 'sub' },
      { id: 454, name: 'HBO MAX Free', logoPath: 'https://cdn.watchmode.com/provider_logos/hbomax_100px.png', sourceType: 'free' },
      { id: 3, name: 'Google Play', logoPath: 'https://cdn.watchmode.com/provider_logos/google_play_100px.png', sourceType: 'purchase' },
    ];

    const { featured, others } = partitionStreamingProviders(raw);

    expect(featured.map((p) => p.name)).toEqual([
      'Netflix',
      'Prime Video',
      'HBO Max',
      'Paramount+',
      'AppleTV+',
      'Disney+',
    ]);
    expect(others.map((p) => p.name)).toEqual([
      'Curiosity Stream',
      'HBO Max (Via Amazon Prime)',
      'HBO MAX Free',
      'AppleTV',
      'Google Play',
    ]);

    expect(sortStreamingProviders(raw).map((p) => p.name)).toEqual([
      ...featured.map((p) => p.name),
      ...others.map((p) => p.name),
    ]);
  });

  it('expõe CLAQUET_STREAMING_CATALOG_SERVICES compartilhado com 8 serviços válidos', () => {
    expect(CLAQUET_STREAMING_CATALOG_SERVICES).toHaveLength(8);
    const ids = new Set<string>();
    for (const svc of CLAQUET_STREAMING_CATALOG_SERVICES) {
      expect(svc.catalogId.startsWith('streaming.')).toBe(true);
      expect(svc.name.length).toBeGreaterThan(0);
      expect(svc.logoUrl.startsWith('https://')).toBe(true);
      ids.add(svc.catalogId);
    }
    expect(ids.size).toBe(8);
  });
});
