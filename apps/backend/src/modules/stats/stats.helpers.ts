export const SAFE_UUID_FILE_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|pdf|csv|json)$/i;

export interface StatsTotalsDto {
  watchedMovies: number;
  watchedSeries: number;
  watchedEpisodes: number;
  wishlistCount: number;
  favoritesCount: number;
  totalSessions: number;
  totalDiaryEntries: number;
  totalWatchMinutes: number;
  completedSeries: number;
}

export interface MonthlyActivityDto {
  month: string;
  movies: number;
  episodes: number;
  sessions: number;
}

export interface PdfSection {
  heading: string;
  lines: string[];
}

export { escapeCsvField } from '@cinematch/shared';

export function toUtcDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function toUtcMonthKey(date: Date): string {
  return date.toISOString().slice(0, 7);
}

export function buildTrailing12Months(referenceDate = new Date()): string[] {
  const months: string[] = [];
  const y = referenceDate.getUTCFullYear();
  const m = referenceDate.getUTCMonth();
  for (let offset = 11; offset >= 0; offset -= 1) {
    const d = new Date(Date.UTC(y, m - offset, 1));
    months.push(toUtcMonthKey(d));
  }
  return months;
}

export function buildYearMonths(year: number): string[] {
  return Array.from({ length: 12 }, (_, idx) => {
    const month = String(idx + 1).padStart(2, '0');
    return `${year}-${month}`;
  });
}

function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return toUtcDateKey(dt);
}

/**
 * Computes current and longest consecutive-day streaks from YYYY-MM-DD date keys.
 */
export function computeStreaks(
  dateKeys: Iterable<string>,
  referenceDateKey = toUtcDateKey(new Date()),
): { current: number; longest: number } {
  const uniqueSorted = [...new Set(dateKeys)]
    .filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k))
    .sort();

  if (uniqueSorted.length === 0) {
    return { current: 0, longest: 0 };
  }

  let longest = 1;
  let running = 1;

  for (let i = 1; i < uniqueSorted.length; i += 1) {
    const expectedNext = addDaysToDateKey(uniqueSorted[i - 1], 1);
    if (uniqueSorted[i] === expectedNext) {
      running += 1;
      if (running > longest) {
        longest = running;
      }
    } else {
      running = 1;
    }
  }

  const dateSet = new Set(uniqueSorted);
  const yesterdayKey = addDaysToDateKey(referenceDateKey, -1);
  let anchor: string | null = null;
  if (dateSet.has(referenceDateKey)) {
    anchor = referenceDateKey;
  } else if (dateSet.has(yesterdayKey)) {
    anchor = yesterdayKey;
  }

  let current = 0;
  while (anchor && dateSet.has(anchor)) {
    current += 1;
    anchor = addDaysToDateKey(anchor, -1);
  }

  return { current, longest };
}

export async function renderPdfDocument(
  title: string,
  subtitle: string,
  sections: PdfSection[],
): Promise<Buffer> {
  const pdfkitModule = await import('pdfkit');
  const PDFDocument = (pdfkitModule.default ?? pdfkitModule) as typeof import('pdfkit');

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 48, size: 'A4' });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', (err: Error) => reject(err));

    doc.fontSize(20).fillColor('#0F172A').text(title);
    if (subtitle) {
      doc.moveDown(0.3).fontSize(11).fillColor('#475569').text(subtitle);
    }
    doc.moveDown(1);

    for (const section of sections) {
      doc.fontSize(14).fillColor('#1E293B').text(section.heading);
      doc.moveDown(0.3);
      if (section.lines.length === 0) {
        doc.fontSize(10).fillColor('#64748B').text('(Nenhum registro)');
      } else {
        for (const line of section.lines) {
          doc.fontSize(10).fillColor('#334155').text(line);
        }
      }
      doc.moveDown(0.8);
    }

    doc.end();
  });
}