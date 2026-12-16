import type { Rank } from '@/lib/rank';
import { cn } from '@/lib/utils';

/** Escudo de rank (E a S), com a arte oficial em public/ranks. Só o símbolo, sem nome. */
export function RankBadge({
  rank,
  size = 48,
  className,
  title,
}: {
  rank: Rank;
  size?: number;
  className?: string;
  title?: string;
}) {
  return (
    <img
      src={`/ranks/rank-${rank.toLowerCase()}.png`}
      width={size}
      height={size}
      alt={title ?? `Rank ${rank}`}
      title={title ?? `Rank ${rank}`}
      className={cn('shrink-0 select-none object-contain', className)}
      draggable={false}
    />
  );
}
