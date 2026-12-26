import {
  hasExcludedRealityGenre,
  isContentUnreleased,
  isExcludedRealitySeriesMeta,
  parseDurationToMs,
  resolveLocalizedTranslation,
  toContentCardDto,
} from './content-helpers';

describe('content-helpers', () => {
  it('identifica conteúdos futuros como não lançados (RF009)', () => {
    expect(isContentUnreleased('PLANNED', null)).toBe(true);
    expect(isContentUnreleased('IN_PRODUCTION', null)).toBe(true);
    expect(isContentUnreleased('IN_PRODUCTION', undefined)).toBe(true);
    expect(isContentUnreleased('RELEASED', new Date('2999-01-01T00:00:00.000Z'))).toBe(true);
    expect(isContentUnreleased('RELEASED', new Date('2020-01-01T00:00:00.000Z'))).toBe(false);
    expect(isContentUnreleased('RETURNING', null)).toBe(false);
  });

  it('prioriza releaseDate sobre status defasado no banco em isContentUnreleased', () => {
    expect(isContentUnreleased('POST_PRODUCTION', new Date('2025-12-01T00:00:00.000Z'))).toBe(false);
    expect(isContentUnreleased('IN_PRODUCTION', new Date('2024-06-15T00:00:00.000Z'))).toBe(false);
    expect(isContentUnreleased('PLANNED', new Date('2023-01-01T00:00:00.000Z'))).toBe(false);
    expect(isContentUnreleased('RELEASED', new Date('2999-01-01T00:00:00.000Z'))).toBe(true);
  });

  it('resolve tradução priorizando pt-BR e fallback para original', () => {
    const resolved = resolveLocalizedTranslation(
      [
        { language: 'en-US', title: 'Inception', overview: 'Dreams' },
        { language: 'pt-BR', title: 'A Origem', overview: 'Sonhos' },
      ],
      'Inception',
    );
    expect(resolved).toEqual({
      title: 'A Origem',
      overview: 'Sonhos',
      tagline: null,
    });

    const fallback = resolveLocalizedTranslation([], 'Original Only');
    expect(fallback.title).toBe('Original Only');
  });

  it('mapeia ContentCardDto aplicando regra N2 de nota efetiva', () => {
    const card = toContentCardDto(
      {
        id: 1,
        type: 'MOVIE',
        tmdbId: 27205,
        originalTitle: 'Inception',
        releaseYear: 2010,
        releaseDate: new Date('2010-07-16T00:00:00.000Z'),
        status: 'RELEASED',
        runtimeMinutes: 148,
        posterPath: '/poster.jpg',
        backdropPath: '/backdrop.jpg',
        tmdbRating: 8.4,
        tmdbVoteCount: 30000,
        imdbRating: 8.8,
        effectiveBrAge: 14,
        translations: [{ language: 'pt-BR', title: 'A Origem', overview: 'Sinopse' }],
        genres: [{ genre: { id: 28, name: 'Ação' } }],
      },
      {
        isWatched: true,
        inWishlist: false,
        isFavorite: true,
        liked: true,
        rating: null,
      },
      [4, 5],
    );

    expect(card.title).toBe('A Origem');
    expect(card.userState?.rating).toBeNull();
    expect(card.userState?.effectiveRating).toBe(4.5);
  });

  it('converte expressões de duração em milissegundos', () => {
    expect(parseDurationToMs('15m')).toBe(15 * 60_000);
    expect(parseDurationToMs('7d')).toBe(7 * 86_400_000);
  });

  it('identifica reality shows e talk/variedades pelos gêneros ou tipo TMDB', () => {
    expect(hasExcludedRealityGenre([10764])).toBe(true); // Reality (The Voice)
    expect(hasExcludedRealityGenre([18, 10767])).toBe(true); // Talk (Jimmy Fallon)
    expect(hasExcludedRealityGenre([18, 10765])).toBe(false); // Drama + Sci-Fi

    expect(isExcludedRealitySeriesMeta({ type: 'Reality' })).toBe(true);
    expect(isExcludedRealitySeriesMeta({ type: 'Talk Show' })).toBe(true);
    expect(isExcludedRealitySeriesMeta({ genres: [{ id: 10764 }] })).toBe(true);
    expect(
      isExcludedRealitySeriesMeta({ type: 'Scripted', genres: [{ id: 18 }, { id: 10765 }] }),
    ).toBe(false);
  });
});
