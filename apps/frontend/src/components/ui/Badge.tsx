import type { HTMLAttributes } from 'react';

export function Badge({ className = '', children, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={`inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--bg-muted)] px-2.5 py-0.5 text-xs font-medium text-[var(--text-muted)] ${className}`}
      {...props}
    >
      {children}
    </span>
  );
}
