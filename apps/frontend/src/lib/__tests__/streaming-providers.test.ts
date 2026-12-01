import { describe, expect, it } from 'vitest';
import {
  partitionStreamingProviders,
  sortStreamingProviders,
} from '../streaming-providers';

describe('streaming-providers', () => {
  it('prioriza os streamings famosos primeiro e separa canais secundários em others', () => {
    const raw = [
      { id: 1, name: 'Artiflix', logoPath: null },
      { id: 2, name: 'HBO Max Amazon Channel', logoPath: null },
      { id: 3, name: 'Paramount Plus', logoPath: null },
      { id: 4, name: 'Amazon Prime Video with Ads', logoPath: null },
      { id: 5, name: 'Disney Plus', logoPath: null },
      { id: 6, name: 'Netflix', logoPath: null },
      { id: 7, name: 'Oldflix', logoPath: null },
      { id: 8, name: 'HBO Max', logoPath: null },
      { id: 9, name: 'Amazon Prime Video', logoPath: null },
      { id: 10, name: 'Globoplay', logoPath: null },
      { id: 11, name: 'Apple TV', logoPath: null },
      { id: 12, name: 'Crunchyroll', logoPath: null },
    ];

    const { featured, others } = partitionStreamingProviders(raw);

    expect(featured.map((p) => p.name)).toEqual([
      'Netflix',
      'Amazon Prime Video',
      'Disney Plus',
      'HBO Max',
      'Paramount Plus',
      'Globoplay',
      'Apple TV',
      'Crunchyroll',
    ]);
    expect(others.map((p) => p.name)).toEqual([
      'Amazon Prime Video with Ads',
      'Artiflix',
      'HBO Max Amazon Channel',
      'Oldflix',
    ]);

    expect(sortStreamingProviders(raw).map((p) => p.name)).toEqual([
      ...featured.map((p) => p.name),
      ...others.map((p) => p.name),
    ]);
  });
});
