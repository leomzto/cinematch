import type { ContentCardDto } from '@cinematch/shared';
import {
  detectImageMagicBytes,
  isSafeCoverKey,
  MAX_CUSTOM_COVER_BYTES,
  planSmartCollectionRecalculation,
  resolveCollectionCoverUrl,
  resolveEffectiveAgeCaps,
  sanitizePublicContentCard,
} from './collections.rules';

describe('collections.rules', () => {
  describe('detectImageMagicBytes', () => {
    it('detects PNG, JPEG and WEBP magic bytes', () => {
      const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
      const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
      const webp = Buffer.concat([
        Buffer.from('RIFF', 'ascii'),
        Buffer.from([0x24, 0x00, 0x00, 0x00]),
        Buffer.from('WEBP', 'ascii'),
      ]);

      expect(detectImageMagicBytes(png)).toEqual({ ext: 'png', mimeType: 'image/png' });
      expect(detectImageMagicBytes(jpg)).toEqual({ ext: 'jpg', mimeType: 'image/jpeg' });
      expect(detectImageMagicBytes(webp)).toEqual({ ext: 'webp', mimeType: 'image/webp' });
    });

    it('rejects non-image payloads and oversized buffers', () => {
      expect(detectImageMagicBytes(Buffer.from('<svg></svg>'))).toBeNull();
      expect(detectImageMagicBytes(Buffer.alloc(0))).toBeNull();
      const oversizedPng = Buffer.alloc(MAX_CUSTOM_COVER_BYTES + 1);
      oversizedPng[0] = 0x89;
      oversizedPng[1] = 0x50;
      oversizedPng[2] = 0x4e;
      oversizedPng[3] = 0x47;
      oversizedPng[4] = 0x0d;
      oversizedPng[5] = 0x0a;
      oversizedPng[6] = 0x1a;
      oversizedPng[7] = 0x0a;
      expect(detectImageMagicBytes(oversizedPng)).toBeNull();
    });
  });

  describe('isSafeCoverKey', () => {
    it('accepts UUID cover filenames and blocks path traversal', () => {
      expect(isSafeCoverKey('550e8400-e29b-41d4-a716-446655440000.png')).toBe(true);
      expect(isSafeCoverKey('../secret.png')).toBe(false);
      expect(isSafeCoverKey('..\\secret.jpg')).toBe(false);
      expect(isSafeCoverKey('550e8400-e29b-41d4-a716-446655440000.svg')).toBe(false);
    });
  });

  describe('planSmartCollectionRecalculation (RF055)', () => {
    it('preserves EXCLUDED and USER items while syncing SYSTEM items', () => {
      const plan = planSmartCollectionRecalculation(
        [
          { contentId: 1, state: 'EXCLUDED', source: 'USER', position: null },
          { contentId: 2, state: 'INCLUDED', source: 'USER', position: 0 },
          { contentId: 3, state: 'INCLUDED', source: 'SYSTEM', position: 1 },
          { contentId: 4, state: 'INCLUDED', source: 'SYSTEM', position: 2 },
        ],
        [1, 3, 5],
      );

      expect(plan.toAdd).toEqual([5]);
      expect(plan.toRemove).toEqual([4]);
      expect(plan.preservedExcludedCount).toBe(1);
      expect(plan.preservedUserCount).toBe(1);
    });
  });

  describe('sanitizePublicContentCard (RF135)', () => {
    it('strips userState completely from shared cards', () => {
      const card: ContentCardDto = {
        id: 10,
        type: 'MOVIE',
        tmdbId: 550,
        title: 'Clube da Luta',
        originalTitle: 'Fight Club',
        overview: 'Resumo',
        releaseYear: 1999,
        releaseDate: '1999-10-15',
        status: 'RELEASED',
        runtimeMinutes: 139,
        posterPath: '/poster.jpg',
        backdropPath: '/back.jpg',
        tmdbRating: 8.4,
        tmdbVoteCount: 25000,
        imdbRating: 8.8,
        effectiveBrAge: 18,
        genres: [{ id: 18, name: 'Drama' }],
        userState: {
          isWatched: true,
          inWishlist: false,
          isFavorite: true,
          liked: true,
          rating: 5,
          effectiveRating: 5,
        },
      };

      const sanitized = sanitizePublicContentCard(card);
      expect('userState' in sanitized).toBe(false);
      expect(sanitized.title).toBe('Clube da Luta');
    });
  });

  describe('resolveCollectionCoverUrl & age caps', () => {
    it('resolves CUSTOM, POSTER and AUTO cover URLs properly', () => {
      expect(
        resolveCollectionCoverUrl({
          coverMode: 'CUSTOM',
          coverImageKey: '550e8400-e29b-41d4-a716-446655440000.png',
          coverContentPosterPath: '/ignored.jpg',
          previewPosters: ['/auto.jpg'],
        }),
      ).toBe('/api/v1/collections/covers/550e8400-e29b-41d4-a716-446655440000.png');

      expect(
        resolveCollectionCoverUrl({
          coverMode: 'POSTER',
          coverImageKey: null,
          coverContentPosterPath: '/poster.jpg',
          previewPosters: ['/auto.jpg'],
        }),
      ).toBe('/poster.jpg');

      expect(
        resolveCollectionCoverUrl({
          coverMode: 'AUTO',
          coverImageKey: null,
          coverContentPosterPath: null,
          previewPosters: [null, '/auto2.jpg'],
        }),
      ).toBe('/auto2.jpg');
    });

    it('uses strictest BR age cap per content type', () => {
      expect(
        resolveEffectiveAgeCaps({
          criteriaMaxBrAge: 14,
          settingsMaxMovie: 12,
          settingsMaxSeries: 16,
        }),
      ).toEqual({ movieCap: 12, seriesCap: 14 });
    });
  });
});
