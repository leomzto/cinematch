import type { HTMLAttributes } from 'react';

export function Badge({ className = '', children, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={`inline-flex items-center rounded-[5px] border border-[var(--border)] bg-[var(--bg-muted)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)] ${className}`}
      {...props}
    >
      {children}
    </span>
  );
}
