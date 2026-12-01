export interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
}

const SIZE_CONFIG = {
  sm: { width: 32, height: 24, iconClass: 'h-6 w-8', textClass: 'text-[20px]' },
  md: { width: 36, height: 26, iconClass: 'h-[26px] w-[36px]', textClass: 'text-[21px]' },
  lg: { width: 42, height: 30, iconClass: 'h-[30px] w-[42px]', textClass: 'text-[25px]' },
} as const;

export function BrandLogo({ size = 'md' }: BrandLogoProps) {
  const cfg = SIZE_CONFIG[size];

  return (
    <span className="inline-flex items-center gap-2.5 font-bold tracking-[-0.02em] text-[var(--text)]">
      <img
        src="/icons/cinematch-logo.svg"
        width={cfg.width}
        height={cfg.height}
        alt=""
        aria-hidden="true"
        className={`${cfg.iconClass} shrink-0`}
      />
      <span className={cfg.textClass}>CineMatch</span>
    </span>
  );
}
