'use client';

import { BR_AGE_SCALE, formatBrAgeLabel, MAX_RATING_BUCKETS } from '@claquet/shared';
import type { ContentType, GenreDto, SmartCollectionCriteria, SmartCollectionInList } from '@/lib/types';

export interface SmartCriteriaFieldsProps {
  criteria: SmartCollectionCriteria;
  genres: GenreDto[];
  onChange: (next: SmartCollectionCriteria) => void;
  idPrefix?: string;
}

export function formatSmartCriteriaSummary(
  criteria: SmartCollectionCriteria | null | undefined,
  genres: GenreDto[] = [],
): string[] {
  if (!criteria) return [];
  const tags: string[] = [];
  if (criteria.type === 'MOVIE') tags.push('Somente filmes');
  if (criteria.type === 'SERIES') tags.push('Somente séries');
  if (criteria.inList === 'WATCHED') tags.push('Lista: Assistidos');
  if (criteria.inList === 'WISHLIST') tags.push('Lista: Watchlist');
  if (criteria.inList === 'FAVORITES') tags.push('Lista: Favoritos');
  if (typeof criteria.minTmdbRating === 'number') {
    tags.push(`TMDB ≥ ${criteria.minTmdbRating}`);
  }
  if (typeof criteria.minUserRating === 'number') {
    tags.push(
      `Sua nota ≥ ${criteria.minUserRating} ${criteria.minUserRating === 1 ? 'balde' : 'baldes'}`,
    );
  }
  if (typeof criteria.yearFrom === 'number' || typeof criteria.yearTo === 'number') {
    tags.push(`Anos: ${criteria.yearFrom ?? '...'}–${criteria.yearTo ?? '...'}`);
  }
  if (typeof criteria.maxBrAge === 'number') {
    tags.push(`Até ${formatBrAgeLabel(criteria.maxBrAge)}`);
  }
  if (typeof criteria.maxRuntimeMinutes === 'number') {
    tags.push(`Até ${criteria.maxRuntimeMinutes} min`);
  }
  if (criteria.onlyMyProviders) {
    tags.push('Nos meus streamings');
  }
  if (criteria.excludeWatched) {
    tags.push('Não assistidos');
  }
  if (Array.isArray(criteria.genreIds) && criteria.genreIds.length > 0) {
    const genreMap = new Map(genres.map((g) => [g.id, g.name]));
    const names = criteria.genreIds.map((id) => genreMap.get(id) ?? `#${id}`);
    tags.push(`Gêneros: ${names.join(', ')}`);
  }
  return tags;
}

export function SmartCriteriaFields({
  criteria,
  genres,
  onChange,
  idPrefix = 'smart',
}: SmartCriteriaFieldsProps) {
  const selectedGenres = criteria.genreIds ?? [];

  function toggleGenre(genreId: number) {
    const exists = selectedGenres.includes(genreId);
    const nextIds = exists
      ? selectedGenres.filter((id) => id !== genreId)
      : [...selectedGenres, genreId];
    onChange({
      ...criteria,
      genreIds: nextIds.length > 0 ? nextIds : undefined,
    });
  }

  return (
    <div className="space-y-4 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label
            htmlFor={`${idPrefix}-type`}
            className="block text-xs font-medium text-[var(--text-muted)]"
          >
            Tipo de conteúdo
          </label>
          <select
            id={`${idPrefix}-type`}
            value={criteria.type ?? 'ALL'}
            onChange={(e) => {
              const val = e.target.value as 'ALL' | ContentType;
              onChange({ ...criteria, type: val === 'ALL' ? undefined : val });
            }}
            className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text)]"
          >
            <option value="ALL">Filmes e séries</option>
            <option value="MOVIE">Somente filmes</option>
            <option value="SERIES">Somente séries</option>
          </select>
        </div>

        <div className="space-y-1">
          <label
            htmlFor={`${idPrefix}-in-list`}
            className="block text-xs font-medium text-[var(--text-muted)]"
          >
            Origem na biblioteca
          </label>
          <select
            id={`${idPrefix}-in-list`}
            value={criteria.inList ?? 'ANY'}
            onChange={(e) => {
              const val = e.target.value as SmartCollectionInList;
              onChange({
                ...criteria,
                inList: val === 'ANY' ? undefined : val,
                ...(val === 'WATCHED' ? { excludeWatched: undefined } : {}),
              });
            }}
            className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text)]"
          >
            <option value="ANY">Qualquer origem</option>
            <option value="WATCHED">Assistidos</option>
            <option value="WISHLIST">Watchlist</option>
            <option value="FAVORITES">Favoritos</option>
          </select>
        </div>

        <div className="space-y-1">
          <label
            htmlFor={`${idPrefix}-min-tmdb`}
            className="block text-xs font-medium text-[var(--text-muted)]"
          >
            Nota mínima TMDB (0–10)
          </label>
          <input
            id={`${idPrefix}-min-tmdb`}
            type="number"
            min={0}
            max={10}
            step={0.5}
            value={criteria.minTmdbRating ?? ''}
            placeholder="Ex.: 7.5"
            onChange={(e) => {
              const raw = e.target.value.trim();
              const parsed = raw === '' ? undefined : Number(raw);
              onChange({
                ...criteria,
                minTmdbRating:
                  parsed !== undefined && Number.isFinite(parsed)
                    ? Math.max(0, Math.min(10, parsed))
                    : undefined,
              });
            }}
            className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text)]"
          />
        </div>

        <div className="space-y-1">
          <label
            htmlFor={`${idPrefix}-min-user`}
            className="block text-xs font-medium text-[var(--text-muted)]"
          >
            Sua nota mínima (baldes)
          </label>
          <select
            id={`${idPrefix}-min-user`}
            value={criteria.minUserRating ?? ''}
            onChange={(e) => {
              const raw = e.target.value;
              onChange({
                ...criteria,
                minUserRating: raw === '' ? undefined : Number(raw),
              });
            }}
            className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text)]"
          >
            <option value="">Sem mínimo</option>
            {Array.from({ length: MAX_RATING_BUCKETS }, (_, idx) => idx + 1).map((n) => (
              <option key={n} value={n}>
                {n}+ {n === 1 ? 'balde' : 'baldes'}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label
            htmlFor={`${idPrefix}-year-from`}
            className="block text-xs font-medium text-[var(--text-muted)]"
          >
            Ano inicial
          </label>
          <input
            id={`${idPrefix}-year-from`}
            type="number"
            min={1900}
            max={2100}
            value={criteria.yearFrom ?? ''}
            placeholder="Ex.: 2010"
            onChange={(e) => {
              const raw = e.target.value.trim();
              const parsed = raw === '' ? undefined : Number(raw);
              onChange({
                ...criteria,
                yearFrom: parsed !== undefined && Number.isFinite(parsed) ? Math.trunc(parsed) : undefined,
              });
            }}
            onBlur={() => {
              if (criteria.yearFrom === undefined) return;
              const clamped = Math.max(1900, Math.min(2100, Math.trunc(criteria.yearFrom)));
              onChange({
                ...criteria,
                yearFrom: clamped,
                yearTo:
                  criteria.yearTo !== undefined && criteria.yearTo < clamped
                    ? clamped
                    : criteria.yearTo,
              });
            }}
            className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text)]"
          />
        </div>

        <div className="space-y-1">
          <label
            htmlFor={`${idPrefix}-year-to`}
            className="block text-xs font-medium text-[var(--text-muted)]"
          >
            Ano final
          </label>
          <input
            id={`${idPrefix}-year-to`}
            type="number"
            min={1900}
            max={2100}
            value={criteria.yearTo ?? ''}
            placeholder="Ex.: 2026"
            onChange={(e) => {
              const raw = e.target.value.trim();
              const parsed = raw === '' ? undefined : Number(raw);
              onChange({
                ...criteria,
                yearTo: parsed !== undefined && Number.isFinite(parsed) ? Math.trunc(parsed) : undefined,
              });
            }}
            onBlur={() => {
              if (criteria.yearTo === undefined) return;
              const clamped = Math.max(1900, Math.min(2100, Math.trunc(criteria.yearTo)));
              onChange({
                ...criteria,
                yearTo: clamped,
                yearFrom:
                  criteria.yearFrom !== undefined && criteria.yearFrom > clamped
                    ? clamped
                    : criteria.yearFrom,
              });
            }}
            className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text)]"
          />
        </div>

        <div className="space-y-1 sm:col-span-2">
          <label
            htmlFor={`${idPrefix}-max-age`}
            className="block text-xs font-medium text-[var(--text-muted)]"
          >
            Classificação indicativa máxima (BR)
          </label>
          <select
            id={`${idPrefix}-max-age`}
            value={criteria.maxBrAge ?? ''}
            onChange={(e) => {
              const raw = e.target.value;
              onChange({
                ...criteria,
                maxBrAge: raw === '' ? undefined : Number(raw),
              });
            }}
            className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text)]"
          >
            <option value="">Sem restrição etária</option>
            {BR_AGE_SCALE.map((age) => (
              <option key={age} value={age}>
                Até {formatBrAgeLabel(age)}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label
            htmlFor={`${idPrefix}-max-runtime`}
            className="block text-xs font-medium text-[var(--text-muted)]"
          >
            Duração máxima (min)
          </label>
          <input
            id={`${idPrefix}-max-runtime`}
            type="number"
            min={20}
            max={600}
            value={criteria.maxRuntimeMinutes ?? ''}
            placeholder="Ex.: 100"
            onChange={(e) => {
              const raw = e.target.value.trim();
              const parsed = raw === '' ? undefined : Number(raw);
              onChange({
                ...criteria,
                maxRuntimeMinutes:
                  parsed !== undefined && Number.isFinite(parsed)
                    ? Math.max(1, Math.min(600, Math.trunc(parsed)))
                    : undefined,
              });
            }}
            className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text)]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-4 pt-2 sm:col-span-2">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--text)]">
            <input
              type="checkbox"
              checked={Boolean(criteria.onlyMyProviders)}
              onChange={(e) =>
                onChange({
                  ...criteria,
                  onlyMyProviders: e.target.checked ? true : undefined,
                })
              }
              className="h-4 w-4 rounded border-[var(--border)] accent-[var(--primary)]"
            />
            Somente nos meus streamings
          </label>
          <label
            className={`inline-flex items-center gap-2 text-xs ${
              criteria.inList === 'WATCHED'
                ? 'cursor-not-allowed text-[var(--text-muted)] opacity-60'
                : 'cursor-pointer text-[var(--text)]'
            }`}
          >
            <input
              type="checkbox"
              disabled={criteria.inList === 'WATCHED'}
              checked={criteria.inList !== 'WATCHED' && Boolean(criteria.excludeWatched)}
              onChange={(e) =>
                onChange({
                  ...criteria,
                  excludeWatched: e.target.checked ? true : undefined,
                })
              }
              className="h-4 w-4 rounded border-[var(--border)] accent-[var(--primary)]"
            />
            Ocultar já assistidos
          </label>
        </div>
      </div>

      {genres.length > 0 ? (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-[var(--text-muted)]">Gêneros incluídos</p>
          <div className="flex flex-wrap gap-1.5">
            {genres.map((genre) => {
              const active = selectedGenres.includes(genre.id);
              return (
                <button
                  key={genre.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleGenre(genre.id)}
                  className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                    active
                      ? 'border-[var(--primary)] bg-[var(--primary)]/15 text-[var(--primary)]'
                      : 'border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {genre.name}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
