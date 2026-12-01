import type { StreamingProviderDto } from '@/lib/types';

/**
 * Exact normalized-name priority map for major streaming platforms in Brazil.
 * Secondary add-on channels (e.g., "... Amazon Channel", "... with Ads") intentionally
 * do not match here so they are grouped under "Ver mais".
 */
const FEATURED_STREAMING_RANK: Record<string, number> = {
  netflix: 1,
  'amazon prime video': 2,
  'prime video': 3,
  'disney plus': 4,
  'disney+': 5,
  'hbo max': 6,
  max: 7,
  'paramount plus': 8,
  'paramount+': 9,
  globoplay: 10,
  'apple tv+': 11,
  'apple tv plus': 12,
  'apple tv': 13,
  'star plus': 14,
  'star+': 15,
  crunchyroll: 16,
  telecine: 17,
  'mercado play': 18,
  'pluto tv': 19,
  'claro tv+': 20,
  'claro video': 21,
  mubi: 22,
  looke: 23,
  plex: 24,
};

function getFeaturedRank(name: string): number | null {
  const normalized = name.trim().toLowerCase();
  return FEATURED_STREAMING_RANK[normalized] ?? null;
}

/**
 * Splits providers into popular featured services (ordered by prominence)
 * and remaining/channel services (sorted alphabetically).
 */
export function partitionStreamingProviders(providers: StreamingProviderDto[]): {
  featured: StreamingProviderDto[];
  others: StreamingProviderDto[];
} {
  const featured: StreamingProviderDto[] = [];
  const others: StreamingProviderDto[] = [];

  for (const provider of providers) {
    if (getFeaturedRank(provider.name) !== null) {
      featured.push(provider);
    } else {
      others.push(provider);
    }
  }

  featured.sort((a, b) => {
    const rankA = getFeaturedRank(a.name) ?? 999;
    const rankB = getFeaturedRank(b.name) ?? 999;
    if (rankA !== rankB) return rankA - rankB;
    return a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' });
  });

  others.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));

  if (featured.length === 0 && others.length > 10) {
    return {
      featured: others.slice(0, 10),
      others: others.slice(10),
    };
  }

  return { featured, others };
}

/**
 * Returns all streaming providers ordered with major popular services first.
 */
export function sortStreamingProviders(
  providers: StreamingProviderDto[],
): StreamingProviderDto[] {
  const { featured, others } = partitionStreamingProviders(providers);
  return [...featured, ...others];
}
