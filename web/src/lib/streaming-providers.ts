import type { StreamingProviderDto } from '@/lib/types';

export const TMDB_BR_STREAMING_PROVIDERS = [
  { id: 8, name: 'Netflix' },
  { id: 119, name: 'Prime Video' },
  { id: 337, name: 'Disney+' },
  { id: 1899, name: 'HBO Max' },
  { id: 350, name: 'Apple TV+' },
  { id: 531, name: 'Paramount+' },
  { id: 307, name: 'Globoplay' },
  { id: 283, name: 'Crunchyroll' },
] as const;

export const CLAQUET_STREAMING_CATALOG_SERVICES = [
  {
    catalogId: 'streaming.nfx',
    name: 'Netflix',
    logoUrl: 'https://image.tmdb.org/t/p/w92/pbpMk2JmcoNnQwx5JGpXngfoWtp.jpg',
  },
  {
    catalogId: 'streaming.amp',
    name: 'Prime Video',
    logoUrl: 'https://image.tmdb.org/t/p/w92/pvske1MyAoymrs5bguRfVqYiM9a.jpg',
  },
  {
    catalogId: 'streaming.dnp',
    name: 'Disney+',
    logoUrl: 'https://image.tmdb.org/t/p/w92/97yvRBw1GzX7fXprcF80er19ot.jpg',
  },
  {
    catalogId: 'streaming.hbm',
    name: 'HBO Max',
    logoUrl: 'https://image.tmdb.org/t/p/w92/jbe4gVSfRlbPTdESXhEKpornsfu.jpg',
  },
  {
    catalogId: 'streaming.atp',
    name: 'Apple TV+',
    logoUrl: 'https://image.tmdb.org/t/p/w92/2E03IAZsX4ZaUqM7tXlctEPMGWS.jpg',
  },
  {
    catalogId: 'streaming.pmp',
    name: 'Paramount+',
    logoUrl: 'https://image.tmdb.org/t/p/w92/h5DcR0J2EESLitnhR8xLG1QymTE.jpg',
  },
  {
    catalogId: 'streaming.gop',
    name: 'Globoplay',
    logoUrl: 'https://image.tmdb.org/t/p/w92/7rwgEs15tFwyR9NPQ5vpzxTj19Q.jpg',
  },
  {
    catalogId: 'streaming.cru',
    name: 'Crunchyroll',
    logoUrl: 'https://image.tmdb.org/t/p/w92/fzN5Jok5Ig1eJ7gyNGoMhnLSCfh.jpg',
  },
] as const;

const SOURCE_TYPE_RANK: Record<string, number> = {
  sub: 1,
  free: 2,
  tve: 3,
  purchase: 4,
};

const FAMOUS_STANDALONE_ORDER: ReadonlyArray<{ id?: number; pattern: RegExp }> = [
  { id: 203, pattern: /^netflix$/i },
  { id: 26, pattern: /^(?:amazon\s+)?prime\s*video$/i },
  { id: 387, pattern: /^(?:hbo\s*)?max$/i },
  { id: 444, pattern: /^paramount\s*(?:\+|plus)$/i },
  { id: 371, pattern: /^apple\s*tv\s*(?:\+|plus)$/i },
  { id: 372, pattern: /^disney\s*(?:\+|plus)$/i },
  { id: 448, pattern: /^globo\s*play$/i },
  { id: 80, pattern: /^crunchyroll(?:\s+premium)?$/i },
  { id: 181, pattern: /^mubi$/i },
  { id: 391, pattern: /^pluto\s*tv$/i },
  { id: 549, pattern: /^claro\s*tv\+?$/i },
  { id: 510, pattern: /^mercado\s*play$/i },
];

const MAX_FEATURED_PROVIDERS = 10;

export function isStreamingVariant(name: string): boolean {
  const trimmed = name.trim();
  return (
    /\(\s*via\s+/i.test(trimmed) ||
    /\bamazon\s+channel\b/i.test(trimmed) ||
    /\bchannel\b/i.test(trimmed) ||
    /\bfree$/i.test(trimmed)
  );
}

function getFamousRank(provider: StreamingProviderDto): number {
  const sourceType = (provider.sourceType ?? '').trim().toLowerCase();
  if (sourceType === 'purchase') return 900;
  if (isStreamingVariant(provider.name)) return 500;
  const trimmed = provider.name.trim();
  const idx = FAMOUS_STANDALONE_ORDER.findIndex(
    (entry) => (entry.id !== undefined && entry.id === provider.id) || entry.pattern.test(trimmed),
  );
  return idx >= 0 ? idx : 200;
}

function getSourceTypeRank(sourceType?: string | null): number {
  const normalized = (sourceType ?? '').trim().toLowerCase();
  return SOURCE_TYPE_RANK[normalized] ?? 10;
}

/**
 * Particiona os provedores oficiais da Watchmode API entre plataformas famosas
 * principais (Netflix, Prime Video, HBO Max, Paramount+, AppleTV+, Disney+...) e
 * serviços menos conhecidos, variantes/canais ou lojas de compra/aluguel em "Ver mais".
 */
export function partitionStreamingProviders(providers: StreamingProviderDto[]): {
  featured: StreamingProviderDto[];
  others: StreamingProviderDto[];
} {
  const sorted = sortStreamingProviders(providers);
  const famous = sorted.filter((p) => getFamousRank(p) < 200);
  const nonVariantPrimary = sorted.filter((p) => {
    const type = (p.sourceType ?? '').trim().toLowerCase();
    return (
      (type === '' || type === 'sub' || type === 'free') &&
      !isStreamingVariant(p.name)
    );
  });

  const featured =
    famous.length > 0
      ? famous.slice(0, MAX_FEATURED_PROVIDERS)
      : nonVariantPrimary.slice(0, MAX_FEATURED_PROVIDERS);

  const featuredIds = new Set(featured.map((p) => p.id));
  const others = sorted.filter((p) => !featuredIds.has(p.id));

  return { featured, others };
}

/**
 * Ordena serviços de streaming por notoriedade/fama (Netflix, Prime Video, HBO Max,
 * Paramount+, AppleTV+, Disney+, Globoplay, Crunchyroll, MUBI, Pluto TV...),
 * seguidos pelos menos conhecidos, variantes de canais e lojas de compra/aluguel.
 */
export function sortStreamingProviders(
  providers: StreamingProviderDto[],
): StreamingProviderDto[] {
  return providers
    .map((provider, index) => ({ provider, index }))
    .sort((a, b) => {
      const fameDiff = getFamousRank(a.provider) - getFamousRank(b.provider);
      if (fameDiff !== 0) return fameDiff;
      const typeDiff =
        getSourceTypeRank(a.provider.sourceType) - getSourceTypeRank(b.provider.sourceType);
      if (typeDiff !== 0) return typeDiff;
      const alphaDiff = a.provider.name.localeCompare(b.provider.name, 'pt-BR', {
        sensitivity: 'base',
      });
      if (alphaDiff !== 0) return alphaDiff;
      return a.index - b.index;
    })
    .map((entry) => entry.provider);
}
