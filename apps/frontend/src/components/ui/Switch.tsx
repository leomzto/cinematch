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
 * Reusable accessible ON/OFF toggle switch matching the Figma Cinema Noir spec.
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
  const trackClasses = isSmall ? 'h-[22px] w-[40px]' : 'h-[27px] w-[48px]';
  const thumbClasses = isSmall ? 'h-[15px] w-[15px]' : 'h-[19px] w-[19px]';
  const thumbTranslate = checked
    ? isSmall
      ? 'translate-x-[20px]'
      : 'translate-x-[25px]'
    : 'translate-x-[4px]';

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
      className={`inline-flex shrink-0 items-center gap-2.5 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--gold)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)] disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
    >
      <span
        aria-hidden="true"
        className={`relative inline-flex items-center rounded-full transition-colors duration-200 ${trackClasses} ${
          checked ? 'bg-[var(--primary)]' : 'bg-[var(--switch-off)]'
        }`}
      >
        <span
          className={`inline-block transform rounded-full bg-[#f3f0ec] shadow-sm transition-transform duration-200 ${thumbClasses} ${thumbTranslate}`}
        />
      </span>
      {showStateLabel ? (
        <span
          className={`min-w-[2.1rem] rounded-[4px] px-1.5 py-0.5 text-center text-[10px] font-bold uppercase tracking-wider transition-colors ${
            checked
              ? 'bg-[var(--primary-tint)] text-[var(--gold)]'
              : 'bg-[var(--bg-muted)] text-[var(--text-muted)]'
          }`}
        >
          {checked ? 'ON' : 'OFF'}
        </span>
      ) : null}
    </button>
  );
}
