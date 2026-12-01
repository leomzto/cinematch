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
    active: 'border-[var(--primary)]/35 bg-[var(--primary)]/10 text-[var(--primary)]',
    inactive: 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)]',
  },
  success: {
    active: 'border-emerald-500/35 bg-[var(--success-bg)] text-[var(--success-text)]',
    inactive: 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)]',
  },
  warning: {
    active: 'border-amber-500/40 bg-amber-500/10 text-amber-500',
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
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${toneClass} ${className}`}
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
