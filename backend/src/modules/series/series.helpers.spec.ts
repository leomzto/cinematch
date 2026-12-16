import {
  computeDerivedSeriesProgress,
  isEpisodeAired,
  shouldSeriesAutoComplete,
} from './series.helpers';

describe('Series Helpers (N2 / N4 / RF009 / Strict Spoiler Protection)', () => {
  const todayUtc = '2026-11-29';

  describe('isEpisodeAired', () => {
    it('returns false when airDate is null or in the future, true when <= today', () => {
      expect(isEpisodeAired(null, todayUtc)).toBe(false);
      expect(isEpisodeAired(new Date('2026-11-30T00:00:00.000Z'), todayUtc)).toBe(false);
      expect(isEpisodeAired(new Date('2026-11-29T00:00:00.000Z'), todayUtc)).toBe(true);
      expect(isEpisodeAired(new Date('2020-01-01T00:00:00.000Z'), todayUtc)).toBe(true);
    });
  });

  describe('computeDerivedSeriesProgress', () => {
    const seasons = [
      {
        id: 100,
        seasonNumber: 0,
        name: 'Especiais',
        airDate: new Date('2022-01-01T00:00:00.000Z'),
        episodeCount: 1,
        posterPath: null,
        episodes: [
          {
            id: 1001,
            episodeNumber: 1,
            name: 'Especial de Natal',
            overview: 'Spoiler do especial',
            airDate: new Date('2022-12-25T00:00:00.000Z'),
            runtimeMinutes: 45,
            stillPath: '/special.jpg',
            tmdbRating: 7.5,
          },
        ],
      },
      {
        id: 101,
        seasonNumber: 1,
        name: 'Temporada 1',
        airDate: new Date('2023-01-01T00:00:00.000Z'),
        episodeCount: 3,
        posterPath: '/s1.jpg',
        episodes: [
          {
            id: 1,
            episodeNumber: 1,
            name: 'Piloto',
            overview: 'Resumo Ep 1',
            airDate: new Date('2023-01-01T00:00:00.000Z'),
            runtimeMinutes: 50,
            stillPath: '/ep1.jpg',
            tmdbRating: 8.1,
          },
          {
            id: 2,
            episodeNumber: 2,
            name: 'Segundo',
            overview: 'Plot twist Ep 2',
            airDate: new Date('2023-01-08T00:00:00.000Z'),
            runtimeMinutes: 48,
            stillPath: '/ep2.jpg',
            tmdbRating: 8.4,
          },
          {
            id: 3,
            episodeNumber: 3,
            name: 'Futuro',
            overview: 'Ainda não exibido',
            airDate: new Date('2027-01-01T00:00:00.000Z'),
            runtimeMinutes: 52,
            stillPath: '/ep3.jpg',
            tmdbRating: null,
          },
        ],
      },
      {
        id: 102,
        seasonNumber: 2,
        name: 'Temporada 2',
        airDate: new Date('2024-01-01T00:00:00.000Z'),
        episodeCount: 1,
        posterPath: '/s2.jpg',
        episodes: [
          {
            id: 4,
            episodeNumber: 1,
            name: 'Retorno',
            overview: 'Resumo S2E1',
            airDate: new Date('2024-01-01T00:00:00.000Z'),
            runtimeMinutes: 55,
            stillPath: '/ep4.jpg',
            tmdbRating: 8.6,
          },
        ],
      },
    ];

    it('excludes specials and unaired episodes from totals/nextEpisode and masks unwatched spoilers', () => {
      const progress = new Map([
        [
          1,
          {
            watched: true,
            watchedAt: new Date('2026-05-01T12:00:00.000Z'),
            rating: 4,
            comment: 'Ótimo piloto',
          },
        ],
        [
          2,
          {
            watched: false,
            watchedAt: null,
            rating: null,
            comment: null,
          },
        ],
      ]);

      const result = computeDerivedSeriesProgress({
        seasons,
        progressByEpisodeId: progress,
        seasonRatingBySeasonId: new Map([[102, 5]]),
        seriesUserRating: null,
        strictSpoilerProtection: true,
        todayUtc,
      });

      // Regular aired episodes: Ep 1, Ep 2 (S1) + Ep 4 (S2) = 3. Ep 3 is unaired; Ep 1001 is special.
      expect(result.totalAiredEpisodes).toBe(3);
      expect(result.watchedEpisodesCount).toBe(1);
      expect(result.completionPercent).toBe(33.33);
      expect(result.nextEpisode).toEqual({
        id: 2,
        seasonNumber: 1,
        episodeNumber: 2,
        name: 'Segundo',
        airDate: '2023-01-08',
      });

      // N2 ratings: S1 has ep1=4 -> effective=4; S2 has manual=5 -> effective=5; series avg=(4+5)/2=4.5
      expect(result.seasons[1].effectiveRating).toBe(4);
      expect(result.seasons[2].userRating).toBe(5);
      expect(result.seasons[2].effectiveRating).toBe(5);
      expect(result.effectiveSeriesRating).toBe(4.5);

      // Strict spoiler protection: Ep 1 watched -> visible; Ep 2 unwatched -> masked
      expect(result.seasons[1].episodes[0].spoilerHidden).toBe(false);
      expect(result.seasons[1].episodes[0].overview).toBe('Resumo Ep 1');
      expect(result.seasons[1].episodes[0].stillPath).toBe('/ep1.jpg');

      expect(result.seasons[1].episodes[1].spoilerHidden).toBe(true);
      expect(result.seasons[1].episodes[1].overview).toBeNull();
      expect(result.seasons[1].episodes[1].stillPath).toBeNull();
    });

    it('prioritizes UserContent.rating over season averages (N2) including 6-bucket scale', () => {
      const result = computeDerivedSeriesProgress({
        seasons,
        progressByEpisodeId: new Map(),
        seasonRatingBySeasonId: new Map([[102, 6]]),
        seriesUserRating: 6,
        strictSpoilerProtection: false,
        todayUtc,
      });

      expect(result.seasons[2].effectiveRating).toBe(6);
      expect(result.effectiveSeriesRating).toBe(6);

      const fallbackFromSeason = computeDerivedSeriesProgress({
        seasons,
        progressByEpisodeId: new Map(),
        seasonRatingBySeasonId: new Map([[102, 6]]),
        seriesUserRating: null,
        strictSpoilerProtection: false,
        todayUtc,
      });
      expect(fallbackFromSeason.effectiveSeriesRating).toBe(6);
    });
  });

  describe('shouldSeriesAutoComplete', () => {
    it('completes only when all aired episodes are watched and series is ENDED/CANCELED without upcoming episodes', () => {
      expect(
        shouldSeriesAutoComplete({
          watchedEpisodesCount: 10,
          totalAiredEpisodes: 10,
          contentStatus: 'ENDED',
          nextEpisodeAirDate: null,
          todayUtc,
        }),
      ).toBe(true);

      expect(
        shouldSeriesAutoComplete({
          watchedEpisodesCount: 10,
          totalAiredEpisodes: 10,
          contentStatus: 'RETURNING',
          nextEpisodeAirDate: null,
          todayUtc,
        }),
      ).toBe(false);

      expect(
        shouldSeriesAutoComplete({
          watchedEpisodesCount: 10,
          totalAiredEpisodes: 10,
          contentStatus: 'ENDED',
          nextEpisodeAirDate: new Date('2026-12-10T00:00:00.000Z'),
          todayUtc,
        }),
      ).toBe(false);
    });
  });
});
