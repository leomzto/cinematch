'use client';

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  id?: string;
  ariaLabel?: string;
  ariaDescribedBy?: string;
  showStateLabel?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * Reusable accessible ON/OFF toggle switch styled with CineMatch theme tokens.
 */
export function Switch({
  checked,
  onChange,
  disabled = false,
  id,
  ariaLabel,
  ariaDescribedBy,
  showStateLabel = true,
  size = 'md',
  className = '',
}: SwitchProps) {
  const isSmall = size === 'sm';
  const trackClasses = isSmall ? 'h-5 w-9' : 'h-6 w-11';
  const thumbClasses = isSmall ? 'h-3.5 w-3.5' : 'h-4 w-4';
  const thumbTranslate = checked
    ? isSmall
      ? 'translate-x-4'
      : 'translate-x-5'
    : 'translate-x-0.5';

  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      aria-describedby={ariaDescribedBy}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`inline-flex shrink-0 items-center gap-2 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)] disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
    >
      <span
        aria-hidden="true"
        className={`relative inline-flex items-center rounded-full border transition-colors duration-200 ${trackClasses} ${
          checked
            ? 'border-[var(--primary)] bg-[var(--primary)]'
            : 'border-[var(--border)] bg-[var(--bg-muted)]'
        }`}
      >
        <span
          className={`inline-block transform rounded-full shadow-sm transition-transform duration-200 ${thumbClasses} ${thumbTranslate} ${
            checked ? 'bg-[var(--primary-foreground)]' : 'bg-[var(--text-muted)]'
          }`}
        />
      </span>
      {showStateLabel ? (
        <span
          className={`min-w-[2.1rem] rounded-md px-1.5 py-0.5 text-center text-[10px] font-bold uppercase tracking-wider transition-colors ${
            checked
              ? 'bg-[var(--primary)]/15 text-[var(--primary)]'
              : 'bg-[var(--bg-muted)] text-[var(--text-muted)]'
          }`}
        >
          {checked ? 'ON' : 'OFF'}
        </span>
      ) : null}
    </button>
  );
}
