import { AlertCircle, CheckCircle2, Info } from 'lucide-react';

export interface AlertBannerProps {
  variant?: 'error' | 'success' | 'info';
  message: string;
  className?: string;
}

const STYLES = {
  error: {
    box: 'border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger-text)]',
    icon: AlertCircle,
    role: 'alert' as const,
  },
  success: {
    box: 'border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--success-text)]',
    icon: CheckCircle2,
    role: 'status' as const,
  },
  info: {
    box: 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)]',
    icon: Info,
    role: 'status' as const,
  },
};

export function AlertBanner({ variant = 'info', message, className = '' }: AlertBannerProps) {
  const cfg = STYLES[variant];
  const Icon = cfg.icon;

  return (
    <div
      role={cfg.role}
      className={`flex items-start gap-2.5 rounded-[10px] border px-3.5 py-2.5 text-[13px] ${cfg.box} ${className}`}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}
