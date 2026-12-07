import type { StremioManifest, StremioStream } from '@cinematch/cinestream-addon-types';
import { validateManifestShape } from '@cinematch/cinestream-addon-sdk';

export function createMockStremioManifest(
  overrides: Partial<StremioManifest> = {},
): StremioManifest {
  return {
    id: 'com.example.mock',
    version: '1.0.0',
    name: 'Mock Add-on',
    description: 'Add-on de teste para validação de contrato Stremio.',
    types: ['movie', 'series'],
    resources: ['catalog', 'meta', 'stream', 'subtitles'],
    catalogs: [
      {
        type: 'movie',
        id: 'mock-movies',
        name: 'Filmes de Teste',
        extra: [{ name: 'search', isRequired: false }],
      },
    ],
    idPrefixes: ['tt', 'tmdb'],
    ...overrides,
  };
}

export function createMockStreamResponse(streams: StremioStream[] = []): { streams: StremioStream[] } {
  return { streams };
}

export function assertValidManifest(manifest: StremioManifest): void {
  const issues = validateManifestShape(manifest);
  if (issues.length > 0) {
    throw new Error(`Manifesto inválido: ${issues.join('; ')}`);
  }
}
