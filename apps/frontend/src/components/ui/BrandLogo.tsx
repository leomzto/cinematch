export interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
}

const SIZE_CONFIG = {
  sm: { icon: 24, iconClass: 'h-6 w-6', textClass: 'text-[21px]' },
  md: { icon: 26, iconClass: 'h-[26px] w-[26px]', textClass: 'text-[22px]' },
  lg: { icon: 30, iconClass: 'h-[30px] w-[30px]', textClass: 'text-[26px]' },
} as const;

export function BrandLogo({ size = 'md' }: BrandLogoProps) {
  const cfg = SIZE_CONFIG[size];

  return (
    <span className="inline-flex items-center gap-2.5 font-bold tracking-[-0.02em] text-[var(--text)]">
      <img
        src="/icons/film.svg"
        width={cfg.icon}
        height={cfg.icon}
        alt=""
        aria-hidden="true"
        className={`${cfg.iconClass} shrink-0`}
      />
      <span className={cfg.textClass}>cinematch</span>
    </span>
  );
}
