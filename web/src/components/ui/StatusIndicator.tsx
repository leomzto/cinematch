export interface StatusIndicatorProps {
  active: boolean;
  label?: string;
  activeLabel?: string;
  inactiveLabel?: string;
  tone?: 'primary' | 'success' | 'warning' | 'muted';
  className?: string;
}

const TONE_CLASSES: Record<NonNullable<StatusIndicatorProps['tone']>, { active: string; inactive: string }> = {
  primary: {
    active: 'border-[var(--primary)]/45 bg-[var(--primary-tint)] text-[var(--text)]',
    inactive: 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)]',
  },
  success: {
    active: 'border-[var(--gold)]/45 bg-[var(--gold-tint)] text-[var(--gold)]',
    inactive: 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)]',
  },
  warning: {
    active: 'border-[var(--gold)]/45 bg-[var(--gold-tint)] text-[var(--gold)]',
    inactive: 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)]',
  },
  muted: {
    active: 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text)]',
    inactive: 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)]',
  },
};

/**
 * Accessible status indicator displaying a filled (active) or hollow (inactive) circle plus text.
 */
export function StatusIndicator({
  active,
  label,
  activeLabel = 'Ativo',
  inactiveLabel = 'Inativo',
  tone = 'success',
  className = '',
}: StatusIndicatorProps) {
  const displayLabel = label ?? (active ? activeLabel : inactiveLabel);
  const toneClass = active ? TONE_CLASSES[tone].active : TONE_CLASSES[tone].inactive;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[5px] border px-2.5 py-0.5 text-[11px] font-semibold ${toneClass} ${className}`}
    >
      <span
        aria-hidden="true"
        className={`h-2 w-2 shrink-0 rounded-full ${
          active ? 'bg-current' : 'border-[1.5px] border-current bg-transparent'
        }`}
      />
      <span>{displayLabel}</span>
      {label ? <span className="sr-only">{active ? '(ativo)' : '(inativo)'}</span> : null}
    </span>
  );
}
