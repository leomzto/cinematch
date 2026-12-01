import { MAX_RATING_BUCKETS } from '@cinematch/shared';

export interface RatingSegmentsProps {
  value: number | null | undefined;
  showLabel?: boolean;
  className?: string;
}

const SEGMENTS = Array.from({ length: MAX_RATING_BUCKETS }, (_, i) => i + 1);

/**
 * Compact 6-segment horizontal indicator (X/6) matching Figma Collection & Timeline cards.
 */
export function RatingSegments({
  value,
  showLabel = true,
  className = '',
}: RatingSegmentsProps) {
  const numeric =
    typeof value === 'number' && Number.isFinite(value)
      ? Math.max(0, Math.min(MAX_RATING_BUCKETS, Math.round(value)))
      : 0;

  if (value === null || value === undefined || numeric <= 0) {
    return null;
  }

  return (
    <div
      className={`inline-flex items-center gap-2 ${className}`}
      aria-label={`Nota ${numeric} de ${MAX_RATING_BUCKETS}`}
    >
      <div className="flex items-center gap-[5px]" aria-hidden="true">
        {SEGMENTS.map((segment) => (
          <span
            key={segment}
            className={`h-[5px] w-[11px] rounded-[2px] ${
              segment <= numeric ? 'bg-[var(--gold)]' : 'bg-[var(--border)]'
            }`}
          />
        ))}
      </div>
      {showLabel ? (
        <span className="text-[11px] font-bold text-[var(--gold)]">
          {Number.isInteger(value) ? value : value.toFixed(1).replace('.', ',')}/{MAX_RATING_BUCKETS}
        </span>
      ) : null}
    </div>
  );
}
