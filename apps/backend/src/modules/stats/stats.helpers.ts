import { MAX_RATING_BUCKETS } from '@cinematch/shared';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';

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

export interface RetrospectiveTopTitle {
  contentId: number;
  type: 'MOVIE' | 'SERIES';
  title: string;
  releaseYear: number | null;
  posterPath: string | null;
  effectiveRating: number | null;
}

export interface RetrospectiveSnapshot {
  year: number;
  watchedMovies: number;
  watchedSeries: number;
  watchedEpisodes: number;
  totalSessions: number;
  totalWatchMinutes: number;
  averageEffectiveRating: number | null;
  topGenres: Array<{ genreId: number; name: string; count: number }>;
  topTitles: RetrospectiveTopTitle[];
  monthlyActivity: MonthlyActivityDto[];
}

export interface PdfSection {
  heading: string;
  lines: string[];
}

export { escapeCsvField } from '@cinematch/shared';

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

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

/**
 * Strict RF135 sanitizer: drops any unexpected or private fields from retrospective snapshots.
 */
export function sanitizeRetrospectiveSnapshot(raw: unknown): RetrospectiveSnapshot {
  const obj = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const topGenresRaw = Array.isArray(obj.topGenres) ? obj.topGenres : [];
  const topTitlesRaw = Array.isArray(obj.topTitles) ? obj.topTitles : [];
  const monthlyRaw = Array.isArray(obj.monthlyActivity) ? obj.monthlyActivity : [];

  return {
    year: typeof obj.year === 'number' ? obj.year : new Date().getUTCFullYear(),
    watchedMovies: typeof obj.watchedMovies === 'number' ? obj.watchedMovies : 0,
    watchedSeries: typeof obj.watchedSeries === 'number' ? obj.watchedSeries : 0,
    watchedEpisodes: typeof obj.watchedEpisodes === 'number' ? obj.watchedEpisodes : 0,
    totalSessions: typeof obj.totalSessions === 'number' ? obj.totalSessions : 0,
    totalWatchMinutes: typeof obj.totalWatchMinutes === 'number' ? obj.totalWatchMinutes : 0,
    averageEffectiveRating:
      typeof obj.averageEffectiveRating === 'number' ? obj.averageEffectiveRating : null,
    topGenres: topGenresRaw
      .filter((g): g is Record<string, unknown> => typeof g === 'object' && g !== null)
      .slice(0, 10)
      .map((g) => ({
        genreId: Number(g.genreId ?? 0),
        name: String(g.name ?? ''),
        count: Number(g.count ?? 0),
      })),
    topTitles: topTitlesRaw
      .filter((t): t is Record<string, unknown> => typeof t === 'object' && t !== null)
      .slice(0, 5)
      .map((t) => ({
        contentId: Number(t.contentId ?? 0),
        type: t.type === 'SERIES' ? 'SERIES' : 'MOVIE',
        title: String(t.title ?? ''),
        releaseYear: typeof t.releaseYear === 'number' ? t.releaseYear : null,
        posterPath: typeof t.posterPath === 'string' ? t.posterPath : null,
        effectiveRating: typeof t.effectiveRating === 'number' ? t.effectiveRating : null,
      })),
    monthlyActivity: monthlyRaw
      .filter((m): m is Record<string, unknown> => typeof m === 'object' && m !== null)
      .slice(0, 12)
      .map((m) => ({
        month: String(m.month ?? ''),
        movies: Number(m.movies ?? 0),
        episodes: Number(m.episodes ?? 0),
        sessions: Number(m.sessions ?? 0),
      })),
  };
}

export function buildRetrospectiveSvg(
  snapshot: RetrospectiveSnapshot,
  displayName: string | null,
): string {
  const safeName = escapeXml(displayName?.trim() || 'CineMatch');
  const hours = Math.round((snapshot.totalWatchMinutes / 60) * 10) / 10;
  const avgRatingText =
    snapshot.averageEffectiveRating !== null
      ? `${snapshot.averageEffectiveRating.toFixed(1)}/${MAX_RATING_BUCKETS}`
      : 'N/A';

  const topGenresLines = snapshot.topGenres
    .slice(0, 4)
    .map(
      (g, idx) =>
        `<text x="64" y="${430 + idx * 34}" fill="#E2E8F0" font-family="DejaVu Sans, Arial, sans-serif" font-size="20">${idx + 1}. ${escapeXml(g.name)} (${g.count})</text>`,
    )
    .join('\n');

  const topTitlesLines = snapshot.topTitles
    .slice(0, 5)
    .map((t, idx) => {
      const yearPart = t.releaseYear ? ` (${t.releaseYear})` : '';
      const ratingPart =
        t.effectiveRating !== null
          ? ` — ${t.effectiveRating.toFixed(1)}/${MAX_RATING_BUCKETS}`
          : '';
      const label = `${idx + 1}. ${t.title}${yearPart}${ratingPart}`;
      const truncated = label.length > 52 ? `${label.slice(0, 49)}...` : label;
      return `<text x="560" y="${430 + idx * 34}" fill="#F8FAFC" font-family="DejaVu Sans, Arial, sans-serif" font-size="19">${escapeXml(truncated)}</text>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg width="1080" height="720" viewBox="0 0 1080 720" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0F172A"/>
      <stop offset="60%" stop-color="#1E1B4B"/>
      <stop offset="100%" stop-color="#311042"/>
    </linearGradient>
    <linearGradient id="accent" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#F43F5E"/>
      <stop offset="100%" stop-color="#F59E0B"/>
    </linearGradient>
  </defs>
  <rect width="1080" height="720" fill="url(#bg)"/>
  <rect x="48" y="42" width="160" height="6" rx="3" fill="url(#accent)"/>
  <text x="48" y="96" fill="#F8FAFC" font-family="DejaVu Sans, Arial, sans-serif" font-size="40" font-weight="bold">CineMatch Retrospectiva ${snapshot.year}</text>
  <text x="48" y="134" fill="#CBD5E1" font-family="DejaVu Sans, Arial, sans-serif" font-size="22">${safeName}</text>

  <rect x="48" y="170" width="230" height="145" rx="16" fill="#1E293B" stroke="#334155"/>
  <text x="72" y="218" fill="#94A3B8" font-family="DejaVu Sans, Arial, sans-serif" font-size="18">Filmes assistidos</text>
  <text x="72" y="280" fill="#F43F5E" font-family="DejaVu Sans, Arial, sans-serif" font-size="48" font-weight="bold">${snapshot.watchedMovies}</text>

  <rect x="298" y="170" width="230" height="145" rx="16" fill="#1E293B" stroke="#334155"/>
  <text x="322" y="218" fill="#94A3B8" font-family="DejaVu Sans, Arial, sans-serif" font-size="18">Episódios / Séries</text>
  <text x="322" y="280" fill="#38BDF8" font-family="DejaVu Sans, Arial, sans-serif" font-size="44" font-weight="bold">${snapshot.watchedEpisodes} / ${snapshot.watchedSeries}</text>

  <rect x="548" y="170" width="230" height="145" rx="16" fill="#1E293B" stroke="#334155"/>
  <text x="572" y="218" fill="#94A3B8" font-family="DejaVu Sans, Arial, sans-serif" font-size="18">Tempo assistido</text>
  <text x="572" y="280" fill="#34D399" font-family="DejaVu Sans, Arial, sans-serif" font-size="44" font-weight="bold">${hours}h</text>

  <rect x="798" y="170" width="234" height="145" rx="16" fill="#1E293B" stroke="#334155"/>
  <text x="822" y="218" fill="#94A3B8" font-family="DejaVu Sans, Arial, sans-serif" font-size="18">Nota média</text>
  <text x="822" y="280" fill="#FBBF24" font-family="DejaVu Sans, Arial, sans-serif" font-size="44" font-weight="bold">${escapeXml(avgRatingText)}</text>

  <rect x="48" y="348" width="470" height="310" rx="16" fill="#1E293B" stroke="#334155"/>
  <text x="64" y="390" fill="#FBBF24" font-family="DejaVu Sans, Arial, sans-serif" font-size="22" font-weight="bold">Gêneros favoritos</text>
  ${topGenresLines || '<text x="64" y="430" fill="#94A3B8" font-family="DejaVu Sans, Arial, sans-serif" font-size="18">Sem gêneros registrados no período</text>'}

  <rect x="538" y="348" width="494" height="310" rx="16" fill="#1E293B" stroke="#334155"/>
  <text x="560" y="390" fill="#F43F5E" font-family="DejaVu Sans, Arial, sans-serif" font-size="22" font-weight="bold">Top Títulos</text>
  ${topTitlesLines || '<text x="560" y="430" fill="#94A3B8" font-family="DejaVu Sans, Arial, sans-serif" font-size="18">Sem títulos registrados no período</text>'}

  <text x="48" y="692" fill="#64748B" font-family="DejaVu Sans, Arial, sans-serif" font-size="16">Gerado por CineMatch</text>
</svg>`;
}

export async function renderRetrospectivePng(
  snapshot: RetrospectiveSnapshot,
  displayName: string | null,
): Promise<Buffer> {
  const svg = buildRetrospectiveSvg(snapshot, displayName);
  return sharp(Buffer.from(svg, 'utf-8')).png().toBuffer();
}

export function renderPdfDocument(
  title: string,
  subtitle: string,
  sections: PdfSection[],
): Promise<Buffer> {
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
