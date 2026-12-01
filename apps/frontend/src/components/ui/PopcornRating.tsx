'use client';

import { MAX_RATING_BUCKETS } from '@cinematch/shared';
import { Popcorn, X } from 'lucide-react';

export interface PopcornRatingProps {
  value: number | null | undefined;
  onChange?: (next: number | null) => void;
  disabled?: boolean;
  readOnly?: boolean;
  size?: 'sm' | 'md';
  label?: string;
}

const RATING_BUCKETS = Array.from({ length: MAX_RATING_BUCKETS }, (_, idx) => idx + 1);

export function PopcornRating({
  value,
  onChange,
  disabled = false,
  readOnly = false,
  size = 'md',
  label = 'Avaliação em baldes',
}: PopcornRatingProps) {
  const current =
    typeof value === 'number' && value >= 1 && value <= MAX_RATING_BUCKETS ? value : null;
  const iconSize = size === 'sm' ? 'h-4 w-4' : 'h-5 w-5';
  const btnPadding = size === 'sm' ? 'p-1' : 'p-1.5';

  return (
    <div className="inline-flex flex-wrap items-center gap-1" role="group" aria-label={label}>
      {RATING_BUCKETS.map((score) => {
        const active = current !== null && score <= current;
        return (
          <button
            key={score}
            type="button"
            disabled={disabled || readOnly}
            aria-label={`${score} ${score === 1 ? 'balde' : 'baldes'}`}
            aria-pressed={current === score}
            onClick={() => {
              if (readOnly || disabled || !onChange) return;
              onChange(current === score ? null : score);
            }}
            className={`inline-flex items-center justify-center rounded-lg transition-transform ${btnPadding} ${
              readOnly ? 'cursor-default' : 'hover:scale-110 disabled:cursor-not-allowed disabled:opacity-50'
            } ${
              active
                ? 'text-[var(--primary)] bg-[var(--primary)]/15'
                : 'text-[var(--text-muted)]/45 hover:text-[var(--text-muted)]'
            }`}
          >
            <Popcorn className={iconSize} aria-hidden="true" />
          </button>
        );
      })}
      {!readOnly && current !== null && onChange ? (
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange(null)}
          aria-label="Limpar nota"
          title="Limpar nota"
          className="ml-0.5 inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-muted)] hover:text-[var(--text)]"
        >
          <X className="h-3 w-3" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
