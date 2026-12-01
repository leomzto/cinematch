'use client';

import { MAX_RATING_BUCKETS } from '@cinematch/shared';
import { Award, Clock, Film, Flame, Sparkles, Star, Tv } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';

function readNumber(obj: Record<string, unknown>, ...keys: string[]): number | null {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'number' && Number.isFinite(val)) return val;
  }
  return null;
}

function readObject(obj: Record<string, unknown>, ...keys: string[]): Record<string, unknown> | null {
  for (const key of keys) {
    const val = obj[key];
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      return val as Record<string, unknown>;
    }
  }
  return null;
}

function formatWatchTime(minutes: number | null): string {
  if (minutes === null) return '—';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}min`;
  return m === 0 ? `${h}h` : `${h}h ${m}min`;
}

export function RetrospectiveSnapshotView({
  snapshot,
}: {
  snapshot: Record<string, unknown> | null | undefined;
}) {
  if (!snapshot) return null;

  const yearTotals = readObject(snapshot, 'yearTotals', 'totals');
  const source = yearTotals ?? snapshot;

  const movies = readNumber(source, 'watchedMovies', 'moviesCount', 'movies');
  const series = readNumber(source, 'watchedSeries', 'seriesCount', 'series');
  const episodes = readNumber(source, 'watchedEpisodes', 'episodesCount', 'episodes');
  const minutes = readNumber(source, 'totalWatchMinutes', 'watchMinutes', 'minutes');
  const sessions = readNumber(source, 'totalSessions', 'sessionsCount');

  const ratingsObj = readObject(snapshot, 'ratings');
  const avgRating =
    (ratingsObj ? readNumber(ratingsObj, 'averageEffectiveRating', 'average') : null) ??
    readNumber(snapshot, 'averageEffectiveRating', 'averageRating');

  const streakObj = readObject(snapshot, 'streakDays', 'streak');
  const longestStreak =
    (streakObj ? readNumber(streakObj, 'longest', 'max') : null) ??
    readNumber(snapshot, 'longestStreakDays');

  const rawGenres = Array.isArray(snapshot.topGenres) ? snapshot.topGenres : [];
  const rawPeople = Array.isArray(snapshot.topPeople) ? snapshot.topPeople : [];
  const rawHighlights = Array.isArray(snapshot.highlights)
    ? snapshot.highlights
    : Array.isArray(snapshot.topTitles)
      ? snapshot.topTitles
      : Array.isArray(snapshot.topRated)
        ? snapshot.topRated
        : [];

  const persona =
    typeof snapshot.persona === 'string'
      ? snapshot.persona
      : typeof snapshot.summary === 'string'
        ? snapshot.summary
        : null;

  return (
    <div className="space-y-6">
      {persona ? (
        <Card className="border-[var(--primary)]/30 bg-[var(--primary)]/5 p-5">
          <p className="flex items-center gap-2 text-sm font-semibold text-[var(--primary)]">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            Resumo do seu ano
          </p>
          <p className="mt-1 text-sm text-[var(--text)]">{persona}</p>
        </Card>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {movies !== null ? (
          <Card className="space-y-1 p-5">
            <p className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Filmes <Film className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
            </p>
            <p className="text-3xl font-bold text-[var(--text)]">{movies}</p>
          </Card>
        ) : null}

        {series !== null || episodes !== null ? (
          <Card className="space-y-1 p-5">
            <p className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Séries &amp; Eps <Tv className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
            </p>
            <p className="text-3xl font-bold text-[var(--text)]">
              {series ?? 0}{' '}
              {episodes !== null ? (
                <span className="text-sm font-medium text-[var(--text-muted)]">({episodes} eps)</span>
              ) : null}
            </p>
          </Card>
        ) : null}

        {minutes !== null ? (
          <Card className="space-y-1 p-5">
            <p className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Tempo assistido <Clock className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
            </p>
            <p className="text-3xl font-bold text-[var(--text)]">{formatWatchTime(minutes)}</p>
            {sessions !== null ? (
              <p className="text-xs text-[var(--text-muted)]">{sessions} sessões</p>
            ) : null}
          </Card>
        ) : null}

        {avgRating !== null || longestStreak !== null ? (
          <Card className="space-y-1 p-5">
            <p className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Nota &amp; Streak <Flame className="h-4 w-4 text-amber-400" aria-hidden="true" />
            </p>
            <p className="flex items-center gap-1.5 text-2xl font-bold text-[var(--text)]">
              {avgRating !== null ? (
                <>
                  <Star className="h-5 w-5 fill-amber-400 text-amber-400" aria-hidden="true" />
                  {avgRating.toFixed(2)}
                </>
              ) : (
                `${longestStreak ?? 0} dias`
              )}
            </p>
            {longestStreak !== null && avgRating !== null ? (
              <p className="text-xs text-[var(--text-muted)]">Maior sequência: {longestStreak} dias</p>
            ) : null}
          </Card>
        ) : null}
      </div>

      {rawGenres.length > 0 ? (
        <Card className="space-y-3">
          <h3 className="text-base font-bold text-[var(--text)]">Gêneros favoritos</h3>
          <div className="flex flex-wrap gap-2">
            {rawGenres.map((item, idx) => {
              if (typeof item === 'string') {
                return <Badge key={`${item}-${idx}`}>{item}</Badge>;
              }
              const rec = item as Record<string, unknown>;
              const name = String(rec.name ?? rec.genre ?? `Gênero #${idx + 1}`);
              const count = typeof rec.count === 'number' ? rec.count : null;
              return (
                <Badge key={`${name}-${idx}`} className="border-[var(--primary)]/30 text-[var(--text)]">
                  {name}
                  {count !== null ? ` (${count})` : ''}
                </Badge>
              );
            })}
          </div>
        </Card>
      ) : null}

      {rawPeople.length > 0 ? (
        <Card className="space-y-3">
          <h3 className="text-base font-bold text-[var(--text)]">Nomes em destaque</h3>
          <div className="flex flex-wrap gap-2">
            {rawPeople.map((item, idx) => {
              if (typeof item === 'string') {
                return <Badge key={`${item}-${idx}`}>{item}</Badge>;
              }
              const rec = item as Record<string, unknown>;
              const name = String(rec.name ?? `#${idx + 1}`);
              const count = typeof rec.count === 'number' ? rec.count : null;
              return (
                <Badge key={`${name}-${idx}`}>
                  {name}
                  {count !== null ? ` (${count})` : ''}
                </Badge>
              );
            })}
          </div>
        </Card>
      ) : null}

      {rawHighlights.length > 0 ? (
        <Card className="space-y-3">
          <h3 className="flex items-center gap-2 text-base font-bold text-[var(--text)]">
            <Award className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
            Destaques do ano
          </h3>
          <ul className="grid gap-2 sm:grid-cols-2">
            {rawHighlights.map((item, idx) => {
              if (typeof item === 'string') {
                return (
                  <li
                    key={`${item}-${idx}`}
                    className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--text)]"
                  >
                    {item}
                  </li>
                );
              }
              const rec = item as Record<string, unknown>;
              const title = String(rec.title ?? rec.name ?? `Destaque #${idx + 1}`);
              const subtitle =
                typeof rec.subtitle === 'string'
                  ? rec.subtitle
                  : typeof rec.releaseYear === 'number'
                    ? String(rec.releaseYear)
                    : null;
              const rating = readNumber(rec, 'effectiveRating', 'rating');
              return (
                <li
                  key={`${title}-${idx}`}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-sm"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[var(--text)]">{title}</p>
                    {subtitle ? (
                      <p className="text-xs text-[var(--text-muted)]">{subtitle}</p>
                    ) : null}
                  </div>
                  {rating !== null ? (
                    <Badge className="shrink-0 border-[var(--primary)]/40 text-[var(--primary)]">
                      {rating}/{MAX_RATING_BUCKETS} {rating === 1 ? 'balde' : 'baldes'}
                    </Badge>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
