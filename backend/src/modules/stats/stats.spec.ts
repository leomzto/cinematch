import {
  buildTrailing12Months,
  buildYearMonths,
  computeStreaks,
  escapeCsvField,
  renderPdfDocument,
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

  it('renders valid PDF (%PDF-) via pdfkit', async () => {
    const pdf = await renderPdfDocument('Estatísticas 2026', 'Perfil: Léo', [
      { heading: 'Resumo', lines: ['Filmes: 4'] },
    ]);
    expect(pdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });
});
