import type { HTMLAttributes } from 'react';

export function Card({ className = '', children, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={`rounded-[8px] border border-[var(--border)]/80 bg-[var(--bg-elevated)] p-6 ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}
