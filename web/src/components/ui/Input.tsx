import type { InputHTMLAttributes } from 'react';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
  error?: string;
}

export function Input({ label, hint, error, id, className = '', ...props }: InputProps) {
  const inputId = id ?? props.name ?? label.toLowerCase().replace(/\s+/g, '-');

  return (
    <div className="space-y-1.5">
      <label htmlFor={inputId} className="block text-[13px] font-medium text-[var(--text)]">
        {label}
      </label>
      <input
        id={inputId}
        aria-invalid={Boolean(error)}
        className={`w-full rounded-[10px] border border-[var(--border)] bg-[var(--bg-muted)] px-3.5 py-2.5 text-[13px] text-[var(--text)] placeholder:text-[var(--text-muted)]/80 transition-colors focus:border-[var(--primary)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 ${className}`}
        {...props}
      />
      {error ? <p className="text-xs text-[var(--danger-text)]">{error}</p> : null}
      {hint ? <p className="text-xs text-[var(--text-muted)]">{hint}</p> : null}
    </div>
  );
}
