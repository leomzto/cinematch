import {
  computeCompatibilityLevel,
  isCandidateAllowedByBrAgeCap,
  scoreCandidatesDeterministically,
  type EngineCandidate,
  type EngineSettings,
} from './recommendations.engine';

function makeCandidate(overrides: Partial<EngineCandidate> & { id: number }): EngineCandidate {
  return {
    type: 'MOVIE',
    title: `Title ${overrides.id}`,
    releaseYear: 2022,
    originCountries: ['US'],
    originalLanguage: 'en',
    tmdbRating: 7.5,
    tmdbVoteCount: 1000,
    tmdbPopularity: 50,
    traktRating: 7.6,
    traktVotes: 500,
    traktWatchers: 10,
    imdbRating: 7.4,
    effectiveBrAge: 12,
    genreIds: [28],
    genreNames: new Map([[28, 'Ação']]),
    personIds: [],
    personNames: new Map(),
    franchiseIds: [],
    franchiseNames: new Map(),
    keywordIds: [],
    keywordNames: new Map(),
    ...overrides,
  };
}

const DEFAULT_SETTINGS: EngineSettings = {
  smartEnabled: true,
  personalizationLevel: 'MEDIUM',
  contentMix: 'BALANCED',
  boldness: 'MEDIUM',
  moviePopularity: 'BALANCED',
  seriesPopularity: 'BALANCED',
  eraPreference: 'BALANCED',
  externalRatingInfluence: 'MEDIUM',
  externalRatingSources: [],
  minExternalRating: null,
  maxCertificationMovie: null,
  maxCertificationSeries: null,
  preferredCountries: [],
  preferredLanguages: [],
};

describe('recommendations.engine', () => {
  it('computes compatibility levels at exact boundaries (75, 45)', () => {
    expect(computeCompatibilityLevel(75)).toBe('HIGH');
    expect(computeCompatibilityLevel(74.9)).toBe('MEDIUM');
    expect(computeCompatibilityLevel(45)).toBe('MEDIUM');
    expect(computeCompatibilityLevel(44.9)).toBe('LOW');
  });

  it('enforces conservative N7 BR age caps per content type', () => {
    expect(isCandidateAllowedByBrAgeCap('MOVIE', 12, 12, 16)).toBe(true);
    expect(isCandidateAllowedByBrAgeCap('MOVIE', 14, 12, 16)).toBe(false);
    expect(isCandidateAllowedByBrAgeCap('MOVIE', null, 12, 16)).toBe(false);
    expect(isCandidateAllowedByBrAgeCap('SERIES', 16, 12, 16)).toBe(true);
    expect(isCandidateAllowedByBrAgeCap('SERIES', 18, 12, 16)).toBe(false);
  });

  it('produces deterministic scores bounded to [0, 100] and explains factors', () => {
    const c1 = makeCandidate({
      id: 1,
      genreIds: [878],
      genreNames: new Map([[878, 'Ficção científica']]),
      tmdbRating: 8.8,
      imdbRating: 8.7,
    });
    const c2 = makeCandidate({
      id: 2,
      genreIds: [27],
      genreNames: new Map([[27, 'Terror']]),
      tmdbRating: 5.5,
      imdbRating: 5.2,
    });

    const run1 = scoreCandidatesDeterministically({
      candidates: [c2, c1],
      weights: [
        { dimension: 'GENRE', refKey: '878', label: 'Ficção científica', effectiveWeight: 3.0 },
      ],
      settings: {
        ...DEFAULT_SETTINGS,
        maxCertificationMovie: 14,
      },
      genrePreferences: [{ genreId: 27, mode: 'AVOID' }],
      limit: 10,
    });

    const run2 = scoreCandidatesDeterministically({
      candidates: [c2, c1],
      weights: [
        { dimension: 'GENRE', refKey: '878', label: 'Ficção científica', effectiveWeight: 3.0 },
      ],
      settings: {
        ...DEFAULT_SETTINGS,
        maxCertificationMovie: 14,
      },
      genrePreferences: [{ genreId: 27, mode: 'AVOID' }],
      limit: 10,
    });

    expect(run1).toEqual(run2);
    expect(run1).toHaveLength(2);
    expect(run1[0].contentId).toBe(1);
    expect(run1[0].score).toBeGreaterThanOrEqual(75);
    expect(run1[0].level).toBe('HIGH');
    expect(run1[0].factors.simple.length).toBeGreaterThan(0);
    expect(run1[0].factors.detailed.length).toBeGreaterThan(0);
    expect(run1[1].contentId).toBe(2);
    expect(run1[1].score).toBeGreaterThanOrEqual(0);
    expect(run1[1].score).toBeLessThanOrEqual(100);
  });

  it('respects EXPLORE genre boosts and HIDDEN_GEMS without watchlist bonus', () => {
    const gem = makeCandidate({
      id: 10,
      tmdbRating: 8.3,
      imdbRating: 8.2,
      tmdbVoteCount: 30,
      tmdbPopularity: 5,
    });
    const explore = makeCandidate({
      id: 11,
      genreIds: [99],
      genreNames: new Map([[99, 'Documentário']]),
      tmdbVoteCount: 900,
      tmdbPopularity: 80,
    });

    const results = scoreCandidatesDeterministically({
      candidates: [gem, explore],
      weights: [],
      settings: DEFAULT_SETTINGS,
      genrePreferences: [{ genreId: 99, mode: 'EXPLORE' }],
      limit: 10,
    });

    const gemRec = results.find((r) => r.contentId === 10);
    expect(gemRec?.flags.lowVoteCount).toBe(true);
    expect(gemRec?.factors.detailed.some((d) => d.dimension === 'WISHLIST')).toBe(false);
    const exploreRec = results.find((r) => r.contentId === 11);
    expect(exploreRec?.factors.detailed.some((d) => d.dimension === 'EXPLORE_GENRE')).toBe(true);
  });

  it('disables taste weight impact when smartEnabled is false while respecting ContentMix', () => {
    const movie = makeCandidate({ id: 30, type: 'MOVIE', genreIds: [878] });
    const series = makeCandidate({ id: 31, type: 'SERIES', genreIds: [18] });

    const results = scoreCandidatesDeterministically({
      candidates: [movie, series],
      weights: [{ dimension: 'GENRE', refKey: '878', label: 'Sci-Fi', effectiveWeight: 5.0 }],
      settings: {
        ...DEFAULT_SETTINGS,
        smartEnabled: false,
        contentMix: 'PRIORITIZE_SERIES',
      },
      genrePreferences: [],
      limit: 10,
    });

    const movieRec = results.find((r) => r.contentId === 30);
    const seriesRec = results.find((r) => r.contentId === 31);
    expect(movieRec?.factors.detailed.some((d) => d.dimension === 'GENRE')).toBe(false);
    expect(seriesRec!.score).toBeGreaterThan(movieRec!.score);
  });

  it('penalizes ABANDONED series with reduced priority instead of omitting (RF138)', () => {
    const regularSeries = makeCandidate({ id: 20, type: 'SERIES' });
    const abandonedSeries = makeCandidate({ id: 21, type: 'SERIES', abandonedSeries: true });

    const results = scoreCandidatesDeterministically({
      candidates: [abandonedSeries, regularSeries],
      weights: [],
      settings: DEFAULT_SETTINGS,
      genrePreferences: [],
      limit: 10,
    });

    const regularRec = results.find((r) => r.contentId === 20);
    const abandonedRec = results.find((r) => r.contentId === 21);
    expect(abandonedRec).toBeDefined();
    expect(abandonedRec?.flags.isAbandonedSeries).toBe(true);
    expect(abandonedRec!.score).toBeLessThan(regularRec!.score);
  });

  it('atribui afinidade social e descoberta Trakt complementar às seções correspondentes', () => {
    const scored = scoreCandidatesDeterministically({
      candidates: [
        makeCandidate({
          id: 1,
          tmdbRating: 9.8,
          traktRating: 9.5,
          imdbRating: 9.4,
        }),
        makeCandidate({
          id: 2,
          socialAffinityScore: 0.8,
          socialSupporterCount: 3,
          tmdbRating: 6.2,
          traktRating: 6.2,
          imdbRating: null,
        }),
        makeCandidate({
          id: 3,
          traktRecommendedFromTitle: 'Matrix',
          traktWatchers: 120,
          tmdbRating: 6.1,
          traktRating: 6.1,
          imdbRating: null,
        }),
      ],
      weights: [],
      settings: DEFAULT_SETTINGS,
      genrePreferences: [],
      limit: 3,
    });

    const sectionsById = new Map(scored.map((s) => [s.contentId, s.section]));
    expect(sectionsById.get(1)).toBe('BEST_MATCH');
    expect(sectionsById.get(2)).toBe('SOCIAL_AFFINITY');
    expect(sectionsById.get(3)).toBe('COMMUNITY_DISCOVERY');
  });
});
