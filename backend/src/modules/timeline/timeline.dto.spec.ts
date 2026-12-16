import {
  createDiaryEntrySchema,
  diaryQuerySchema,
  parseFlexibleDate,
  timelineQuerySchema,
} from './timeline.dto';

describe('Timeline & Diary DTOs', () => {
  describe('parseFlexibleDate', () => {
    it('expands YYYY-MM-DD to UTC day start or end', () => {
      expect(parseFlexibleDate('2026-11-29', 'start').toISOString()).toBe(
        '2026-11-29T00:00:00.000Z',
      );
      expect(parseFlexibleDate('2026-11-29', 'end').toISOString()).toBe(
        '2026-11-29T23:59:59.999Z',
      );
    });
  });

  describe('schemas', () => {
    it('validates timelineQuerySchema defaults and date bounds', () => {
      const parsed = timelineQuerySchema.parse({
        type: 'MOVIE_SESSION',
        dateFrom: '2026-01-01',
        dateTo: '2026-12-31',
      });
      expect(parsed.page).toBe(1);
      expect(parsed.limit).toBe(20);
      expect(parsed.includeDeleted).toBe(false);
      expect(parsed.dateFrom?.toISOString()).toBe('2026-01-01T00:00:00.000Z');
      expect(parsed.dateTo?.toISOString()).toBe('2026-12-31T23:59:59.999Z');
    });

    it('rejects empty body on createDiaryEntrySchema', () => {
      expect(() => createDiaryEntrySchema.parse({ body: '   ' })).toThrow();
    });

    it('trims q on diaryQuerySchema', () => {
      expect(diaryQuerySchema.parse({ q: '   ' }).q).toBeUndefined();
      expect(diaryQuerySchema.parse({ q: '  ficção  ' }).q).toBe('ficção');
    });
  });
});
