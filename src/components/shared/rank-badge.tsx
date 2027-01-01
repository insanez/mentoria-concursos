import { useId, useState } from 'react';
import type { Rank } from '@/lib/rank';
import { cn } from '@/lib/utils';

/** Parte de dentro de cada escudo, na arte de 256 x 256. */
const INNER: Record<Rank, { left: number; right: number; top: number; tip: number; center: number }> = {
  E: { left: 66, right: 191, top: 81, tip: 230.5, center: 129 },
  D: { left: 68, right: 188.5, top: 81, tip: 230.5, center: 128 },
  C: { left: 66.5, right: 190.5, top: 80, tip: 230, center: 129 },
  B: { left: 65, right: 191.5, top: 80, tip: 230, center: 128 },
  A: { left: 64, right: 192.5, top: 79.5, tip: 229.5, center: 128.5 },
  S: { left: 59, right: 196.5, top: 78.5, tip: 232, center: 128 },
};
/** Lado do quadrado da foto em relação à largura de dentro do escudo. */
const PHOTO_SCALE = 1.2;

/** Lado da foto na tela, em pixels, num brasão de `size` (para arrastar a foto no recorte). */
export function badgePhotoSide(rank: Rank, size: number): number {
  return ((INNER[rank].right - INNER[rank].left) * PHOTO_SCALE * size) / 256;
}

/**
 * Escudo de rank (E a S), com a arte oficial em public/ranks. Só o símbolo, sem nome.
 * Com `photo`, a foto ocupa o meio do escudo e a letra vai para a ponta, no próprio escudo em miniatura.
 */
export function RankBadge({
  rank,
  photo,
  size = 48,
  className,
  title,
}: {
  rank: Rank;
  /** Endereço da foto de perfil. */
  photo?: string;
  size?: number;
  className?: string;
  title?: string;
}) {
  const id = useId();
  // Foto que não abriu (apagada, sem internet): volta o brasão de sempre.
  const [failed, setFailed] = useState<string | null>(null);
  const src = `/ranks/rank-${rank.toLowerCase()}.png`;
  const label = title ?? `Rank ${rank}`;
  if (!photo || failed === photo) {
    return (
      <img
        src={src}
        width={size}
        height={size}
        alt={label}
        title={label}
        className={cn('shrink-0 select-none object-contain', className)}
        draggable={false}
      />
    );
  }
  const { left: l, right: r, top, tip, center } = INNER[rank];
  const inside = `M${l} ${top}H${r}V165C${r} 188 ${r - 27} 210 ${center} ${tip}C${l + 27} 210 ${l} 188 ${l} 165Z`;
  const whole = `M${l - 7} ${top - 8}H${r + 7}V166C${r + 7} 194 ${r - 21} 216 ${center} ${tip + 9}C${l + 21} 216 ${l - 7} 194 ${l - 7} 166Z`;
  const side = (r - l) * PHOTO_SCALE;
  // Em tamanho pequeno a miniatura cresce para a letra continuar legível.
  const mini = size < 50 ? 0.6 : size < 90 ? 0.52 : 0.42;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 256 256"
      role="img"
      aria-label={label}
      className={cn('shrink-0 select-none overflow-visible', className)}
    >
      <title>{label}</title>
      <defs>
        <clipPath id={`${id}-in`}>
          <path d={inside} />
        </clipPath>
        <clipPath id={`${id}-mini`}>
          <path d={whole} />
        </clipPath>
        <filter id={`${id}-blur`}>
          <feGaussianBlur stdDeviation="4" />
        </filter>
      </defs>
      <image href={src} width="256" height="256" />
      <g clipPath={`url(#${id}-in)`}>
        <image
          href={photo}
          x={center - side / 2}
          y={top}
          width={side}
          height={side}
          preserveAspectRatio="xMidYMid slice"
          onError={() => setFailed(photo)}
        />
        <path d={inside} fill="none" stroke="#000" strokeOpacity=".5" strokeWidth="7" filter={`url(#${id}-blur)`} />
      </g>
      <g
        transform={`translate(${center} 233) scale(${mini}) translate(${-center} -158)`}
        style={{ filter: 'drop-shadow(0 3px 5px rgb(0 0 0 / .55))' }}
      >
        <g clipPath={`url(#${id}-mini)`}>
          <image href={src} width="256" height="256" />
        </g>
      </g>
    </svg>
  );
}
