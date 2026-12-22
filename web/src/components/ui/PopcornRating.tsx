'use client';

import { MAX_RATING_BUCKETS } from '@claquet/shared';
import { X } from 'lucide-react';

export interface PopcornRatingProps {
  value: number | null | undefined;
  onChange?: (next: number | null) => void;
  disabled?: boolean;
  readOnly?: boolean;
  size?: 'sm' | 'md';
  variant?: 'inline' | 'cards';
  showLegend?: boolean;
  label?: string;
}

const RATING_BUCKETS = Array.from({ length: MAX_RATING_BUCKETS }, (_, idx) => idx + 1);

export function PopcornRating({
  value,
  onChange,
  disabled = false,
  readOnly = false,
  size = 'md',
  variant = 'inline',
  showLegend = true,
  label = 'Avaliação em baldes',
}: PopcornRatingProps) {
  const current =
    typeof value === 'number' && value >= 1 && value <= MAX_RATING_BUCKETS ? value : null;

  if (variant === 'cards') {
    return (
      <div className="space-y-3">
        <div
          className="grid grid-cols-6 gap-2 sm:gap-2.5"
          role="group"
          aria-label={label}
        >
          {RATING_BUCKETS.map((score) => {
            const active = current !== null && score <= current;
            const exact = current === score;
            return (
              <button
                key={score}
                type="button"
                disabled={disabled || readOnly}
                aria-label={`${score} ${score === 1 ? 'balde' : 'baldes'}`}
                aria-pressed={exact}
                onClick={() => {
                  if (readOnly || disabled || !onChange) return;
                  onChange(exact ? null : score);
                }}
                className={`group flex h-[74px] touch-manipulation flex-col items-center justify-center gap-2 rounded-[5px] border transition-all ${
                  readOnly
                    ? 'cursor-default'
                    : 'cursor-pointer hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-50'
                } ${
                  exact
                    ? 'border-[var(--primary)]/80 bg-[var(--rating-selected-bg)]'
                    : active
                      ? 'border-[var(--gold)]/25 bg-[var(--bg-muted)]'
                      : 'border-[var(--border)]/60 bg-[var(--bg-muted)] hover:border-[var(--gold)]/45'
                }`}
              >
                <img
                  src={active ? '/icons/popcorn-filled.svg' : '/icons/popcorn-empty.svg'}
                  width={24}
                  height={29}
                  decoding="async"
                  alt=""
                  aria-hidden="true"
                  className="h-[29px] w-[24px] shrink-0 transition-transform group-hover:scale-105"
                />
                <span
                  className={`text-[10px] font-bold leading-none ${
                    active ? 'text-[var(--gold)]' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {score}
                </span>
              </button>
            );
          })}
        </div>

        {(showLegend || (!readOnly && current !== null && onChange)) ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
            {showLegend ? (
              <div className="flex items-center gap-6">
                <span className="text-[var(--text-muted)]">1–3 · Não gostei</span>
                <span className="text-[var(--gold)]">4–6 · Gostei</span>
              </div>
            ) : (
              <span />
            )}
            {!readOnly && current !== null && onChange ? (
              <button
                type="button"
                disabled={disabled}
                onClick={() => onChange(null)}
                aria-label="Limpar nota"
                title="Limpar nota"
                className="inline-flex touch-manipulation items-center gap-1 rounded-[4px] px-2 py-0.5 text-[10px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-muted)] hover:text-[var(--text)]"
              >
                <X className="h-3 w-3" aria-hidden="true" />
                Limpar
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  }

  const iconDims =
    size === 'sm'
      ? { w: 14, h: 17, cls: 'h-[17px] w-[14px]' }
      : { w: 20, h: 24, cls: 'h-[24px] w-[20px]' };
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
            className={`inline-flex touch-manipulation items-center justify-center rounded-[5px] transition-all ${btnPadding} ${
              readOnly
                ? 'cursor-default'
                : 'hover:scale-110 disabled:cursor-not-allowed disabled:opacity-50'
            } ${
              current === score
                ? 'bg-[var(--rating-selected-bg)] ring-1 ring-[var(--primary)]/60'
                : active
                  ? 'bg-[var(--bg-muted)]'
                  : 'opacity-70 hover:bg-[var(--bg-muted)] hover:opacity-100'
            }`}
          >
            <img
              src={active ? '/icons/popcorn-filled.svg' : '/icons/popcorn-empty.svg'}
              width={iconDims.w}
              height={iconDims.h}
              decoding="async"
              alt=""
              aria-hidden="true"
              className={`${iconDims.cls} shrink-0`}
            />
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
          className="ml-0.5 inline-flex touch-manipulation items-center rounded-[4px] px-1.5 py-0.5 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-muted)] hover:text-[var(--text)]"
        >
          <X className="h-3 w-3" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
