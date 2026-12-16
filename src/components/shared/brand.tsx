import { useId } from 'react';
import { cn } from '@/lib/utils';

export const BRAND_NAME = 'Mentoria Rank S';

/** Emblema da marca: escudo hexagonal com o "S" de rank máximo. */
export function BrandMark({ className }: { className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg
      viewBox="0 0 64 64"
      role="img"
      aria-label={BRAND_NAME}
      className={cn('h-8 w-8 shrink-0', className)}
    >
      <defs>
        <linearGradient id={`${id}-bg`} x1="8" y1="4" x2="56" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#7c5cff" />
          <stop offset="0.55" stopColor="#4f46e5" />
          <stop offset="1" stopColor="#0ea5e9" />
        </linearGradient>
        <linearGradient id={`${id}-s`} x1="22" y1="16" x2="42" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#c7f9ff" />
        </linearGradient>
      </defs>
      <path
        d="M32 2.5 57.5 17v30L32 61.5 6.5 47V17Z"
        fill={`url(#${id}-bg)`}
      />
      <path
        d="M32 7.5 53 19.5v25L32 56.5 11 44.5v-25Z"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.28"
        strokeWidth="1.5"
      />
      <path
        d="M41.5 22.5c-1.6-2.6-5-4.3-9.4-4.3-5.8 0-9.6 3-9.6 7.3 0 4.6 3.9 6.2 9 7.3 4.4.9 6 1.8 6 3.8 0 2.1-2.2 3.4-5.6 3.4-3.7 0-6.4-1.5-7.8-4.1l-4.4 3.1c2.2 3.8 6.7 6 12.2 6 6.6 0 10.9-3.2 10.9-8.2 0-4.7-3.6-6.5-9.4-7.7-4-.8-5.5-1.6-5.5-3.4 0-1.8 1.8-3 4.6-3 2.8 0 4.9 1.1 6 3Z"
        fill={`url(#${id}-s)`}
      />
    </svg>
  );
}

/** Logotipo completo: emblema + nome. */
export function BrandLogo({
  subtitle,
  size = 'md',
  className,
}: {
  subtitle?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const markSize = size === 'lg' ? 'h-12 w-12' : size === 'sm' ? 'h-7 w-7' : 'h-9 w-9';
  const titleSize = size === 'lg' ? 'text-2xl' : size === 'sm' ? 'text-sm' : 'text-base';
  return (
    <div className={cn('flex items-center gap-2.5 min-w-0', className)}>
      <BrandMark className={markSize} />
      <div className="min-w-0">
        <BrandWordmark className={titleSize} />
        {subtitle ? (
          <p className="truncate text-[11px] text-muted-foreground">{subtitle}</p>
        ) : null}
      </div>
    </div>
  );
}

export function BrandWordmark({ className }: { className?: string }) {
  return (
    <p className={cn('truncate font-bold leading-tight tracking-tight', className)}>
      Mentoria{' '}
      <span className="text-primary">Rank S</span>
    </p>
  );
}
