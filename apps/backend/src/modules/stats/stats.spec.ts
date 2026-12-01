import {
  buildRetrospectiveSvg,
  buildTrailing12Months,
  buildYearMonths,
  computeStreaks,
  escapeCsvField,
  escapeXml,
  renderPdfDocument,
  renderRetrospectivePng,
  sanitizeRetrospectiveSnapshot,
} from './stats.helpers';

describe('Stats helpers (Module 9)', () => {
  it('neutralizes CSV formula injection prefixes and quotes special characters', () => {
    expect(escapeCsvField('=CMD()')).toBe("'=CMD()");
    expect(escapeCsvField(' =CMD()')).toBe("' =CMD()");
    expect(escapeCsvField('\n=CMD()')).toBe("\"'\\n=CMD()\"".replace('\\n', '\n'));
    expect(escapeCsvField('+1+1')).toBe("'+1+1");
    expect(escapeCsvField('-2+3')).toBe("'-2+3");
    expect(escapeCsvField('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(escapeCsvField('normal, "quoted"')).toBe('"normal, ""quoted"""');
    expect(escapeCsvField(null)).toBe('');
  });

  it('computes current and longest streaks accurately', () => {
    const res = computeStreaks(
      ['2026-11-20', '2026-11-21', '2026-11-22', '2026-11-27', '2026-11-28', '2026-11-29'],
      '2026-11-29',
    );
    expect(res).toEqual({ current: 3, longest: 3 });

    const broken = computeStreaks(['2026-11-01', '2026-11-02', '2026-11-03'], '2026-11-10');
    expect(broken).toEqual({ current: 0, longest: 3 });

    const yesterdayAlive = computeStreaks(['2026-11-27', '2026-11-28'], '2026-11-29');
    expect(yesterdayAlive).toEqual({ current: 2, longest: 2 });
  });

  it('builds 12 months for year or trailing window', () => {
    expect(buildYearMonths(2026)).toEqual([
      '2026-01',
      '2026-02',
      '2026-03',
      '2026-04',
      '2026-05',
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
    ]);
    const trailing = buildTrailing12Months(new Date('2026-03-15T12:00:00Z'));
    expect(trailing).toHaveLength(12);
    expect(trailing[0]).toBe('2025-04');
    expect(trailing[11]).toBe('2026-03');
  });

  it('sanitizes retrospective snapshot strictly (RF135: strips email, notes, tasteWeights)', () => {
    const dirty = {
      year: 2026,
      watchedMovies: 10,
      watchedSeries: 2,
      watchedEpisodes: 24,
      totalSessions: 12,
      totalWatchMinutes: 1400,
      averageEffectiveRating: 4.5,
      email: 'secret@example.com',
      privateNote: 'do not leak',
      tasteWeights: [{ refKey: '28', weight: 99 }],
      topGenres: [{ genreId: 28, name: 'Ação', count: 5 }],
      topTitles: [
        {
          contentId: 1,
          type: 'MOVIE',
          title: 'Matrix',
          releaseYear: 1999,
          posterPath: '/m.jpg',
          effectiveRating: 5,
          note: 'private title note',
        },
      ],
      monthlyActivity: [{ month: '2026-01', movies: 1, episodes: 2, sessions: 1 }],
    };

    const clean = sanitizeRetrospectiveSnapshot(dirty) as unknown as Record<string, unknown>;
    expect(clean.email).toBeUndefined();
    expect(clean.privateNote).toBeUndefined();
    expect(clean.tasteWeights).toBeUndefined();
    const topTitles = clean.topTitles as Array<Record<string, unknown>>;
    expect(topTitles[0].note).toBeUndefined();
    expect(topTitles[0].title).toBe('Matrix');
  });

  it('renders valid PNG (\x89PNG) via sharp and valid PDF (%PDF-) via pdfkit', async () => {
    const snapshot = sanitizeRetrospectiveSnapshot({
      year: 2026,
      watchedMovies: 4,
      watchedSeries: 1,
      watchedEpisodes: 10,
      totalSessions: 5,
      totalWatchMinutes: 640,
      averageEffectiveRating: 5.25,
      topGenres: [{ genreId: 878, name: 'Sci-Fi & Fantasia', count: 3 }],
      topTitles: [
        {
          contentId: 10,
          type: 'MOVIE',
          title: 'Dune <Part 1> & Beyond',
          releaseYear: 2021,
          posterPath: '/d.jpg',
          effectiveRating: 6,
        },
      ],
      monthlyActivity: buildYearMonths(2026).map((m) => ({
        month: m,
        movies: 0,
        episodes: 0,
        sessions: 0,
      })),
    });

    expect(escapeXml('A & B <C>')).toBe('A &amp; B &lt;C&gt;');
    const svg = buildRetrospectiveSvg(snapshot, 'Léo & Ana');
    expect(svg).toContain('5.3/6');
    expect(svg).toContain('6.0/6');

    const png = await renderRetrospectivePng(snapshot, 'Léo & Ana');
    expect(png.subarray(0, 4).toString('hex')).toBe('89504e47');

    const pdf = await renderPdfDocument('Retrospectiva 2026', 'Perfil: Léo', [
      { heading: 'Resumo', lines: ['Filmes: 4'] },
    ]);
    expect(pdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });
});
