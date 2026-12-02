export interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showSubtitle?: boolean;
}

const SIZE_CONFIG = {
  sm: { width: 30, height: 22, iconClass: 'h-[22px] w-[30px]', textClass: 'text-[18px]' },
  md: { width: 34, height: 24, iconClass: 'h-6 w-[34px]', textClass: 'text-[20px]' },
  lg: { width: 40, height: 28, iconClass: 'h-7 w-10', textClass: 'text-[24px]' },
} as const;

export function BrandLogo({ size = 'md', showSubtitle = false }: BrandLogoProps) {
  const cfg = SIZE_CONFIG[size];

  return (
    <span className="inline-flex items-center gap-2.5 text-[var(--text)]">
      <img
        src="/icons/cinematch-logo.svg"
        width={cfg.width}
        height={cfg.height}
        alt=""
        aria-hidden="true"
        className={`${cfg.iconClass} shrink-0`}
      />
      <span className="flex flex-col leading-none">
        <span className={`font-bold tracking-[-0.025em] ${cfg.textClass}`}>CineMatch</span>
        {showSubtitle ? (
          <span className="mt-1 text-[8px] font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">
            Seu universo de cinema
          </span>
        ) : null}
      </span>
    </span>
  );
}
