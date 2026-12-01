import { formatBrAgeLabel } from '@cinematch/shared';

const AGE_STYLES: Record<number, { label: string; className: string }> = {
  0: { label: 'L', className: 'bg-emerald-600 text-white border-emerald-500' },
  10: { label: '10', className: 'bg-sky-600 text-white border-sky-500' },
  12: { label: '12', className: 'bg-amber-400 text-slate-950 border-amber-300' },
  14: { label: '14', className: 'bg-orange-500 text-white border-orange-400' },
  16: { label: '16', className: 'bg-rose-600 text-white border-rose-500' },
  18: { label: '18', className: 'bg-zinc-900 text-white border-zinc-600' },
};

export interface BrAgeBadgeProps {
  age: number | null | undefined;
  showFullLabel?: boolean;
}

export function BrAgeBadge({ age, showFullLabel = false }: BrAgeBadgeProps) {
  if (age === null || age === undefined || !(age in AGE_STYLES)) {
    return (
      <span
        title="Classificação indicativa desconhecida"
        className="inline-flex items-center rounded-md border border-[var(--border)] bg-[var(--bg-muted)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--text-muted)]"
      >
        {showFullLabel ? 'Classificação desconhecida' : 'N/I'}
      </span>
    );
  }

  const style = AGE_STYLES[age];
  return (
    <span
      title={`Classificação indicativa BR: ${formatBrAgeLabel(age)}`}
      className={`inline-flex items-center justify-center rounded-md border px-1.5 py-0.5 text-[11px] font-bold leading-none ${style.className}`}
    >
      {showFullLabel ? formatBrAgeLabel(age) : style.label}
    </span>
  );
}
