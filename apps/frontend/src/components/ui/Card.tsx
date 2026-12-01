import type { HTMLAttributes } from 'react';

export function Card({ className = '', children, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={`rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-6 shadow-lg/20 ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}
