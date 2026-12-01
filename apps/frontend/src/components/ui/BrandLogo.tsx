import { Film } from 'lucide-react';

export function BrandLogo() {
  return (
    <span className="inline-flex items-center gap-2.5 font-semibold tracking-tight text-[var(--text)]">
      <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--primary)] text-[var(--primary-foreground)] shadow-sm">
        <Film className="h-5 w-5" aria-hidden="true" />
      </span>
      <span className="text-lg">
        Cine<span className="text-[var(--primary)]">Match</span>
      </span>
    </span>
  );
}
