import { useId } from 'react';
import { Crown } from 'lucide-react';
import { monthName, type TrophyCount } from '@/lib/ranking';

export const METALS = [
  { name: 'Ouro', light: '#fde68a', mid: '#f59e0b', dark: '#b45309' },
  { name: 'Prata', light: '#f8fafc', mid: '#a8b4c4', dark: '#64748b' },
  { name: 'Bronze', light: '#fdba74', mid: '#d9722b', dark: '#8a3d10' },
];

/** Taça com o lugar (1 a 3) e, se tiver mês, a sigla dele na base. */
export function TrophyCup({ place, month, size }: { place: number; month?: string; size: number }) {
  const metal = METALS[place - 1];
  const gradient = useId();
  return (
    <svg
      width={size}
      height={Math.round(size * 1.15)}
      viewBox="0 0 80 92"
      role="img"
      aria-label={`Troféu de ${metal.name.toLowerCase()}${month ? `, ${monthName(month)}` : ''}`}
      className="shrink-0"
    >
      <defs>
        <linearGradient id={gradient} x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor={metal.light} />
          <stop offset="1" stopColor={metal.mid} />
        </linearGradient>
      </defs>
      <path d="M20 14H7c0 16 6 25 17 27M60 14h13c0 16-6 25-17 27" fill="none" stroke={metal.mid} strokeWidth="5" strokeLinecap="round" />
      <path d="M18 6h44v20c0 17-9 27-22 27S18 43 18 26z" fill={`url(#${gradient})`} stroke={metal.dark} strokeWidth="1.5" />
      <path d="M25 11h5v17c0 7 2 12 5 16-7-3-10-10-10-19z" fill="#fff" opacity=".5" />
      <text x="42" y="35" textAnchor="middle" fontSize="19" fontWeight="800" fill={metal.dark}>
        {place}º
      </text>
      <path d="M36 53h8l2 11H34z" fill={metal.mid} />
      <rect x="14" y="64" width="52" height="22" rx="4" fill="#1e1b4b" />
      {month ? (
        <text x="40" y="79.500" textAnchor="middle" fontSize="12" fontWeight="700" letterSpacing="1" fill={metal.light}>
          {monthName(month).slice(0, 3).toUpperCase()}
        </text>
      ) : null}
    </svg>
  );
}

/** O que o aluno já ganhou, ao lado do nome no ranking geral: "1× coroa (semana), 2× taça de ouro". */
export function Awards({ crowns = 0, trophies = [0, 0, 0] }: { crowns?: number; trophies?: TrophyCount }) {
  if (crowns === 0 && trophies.every((n) => n === 0)) return null;
  const item = 'inline-flex items-center gap-0.5 text-[11px] font-semibold tabular-nums';
  return (
    <span className="inline-flex flex-wrap items-center justify-center gap-x-1.5">
      {crowns > 0 ? (
        <span className={item} title={crowns === 1 ? '1 semana vencida' : `${crowns} semanas vencidas`}>
          {crowns}×<Crown className="h-[18px] w-[18px] fill-amber-400 text-amber-600" role="img" aria-label="Coroa de semana vencida" />
        </span>
      ) : null}
      {trophies.map((n, i) =>
        n > 0 ? (
          <span key={METALS[i].name} className={item} title={`${n} de ${METALS[i].name.toLowerCase()}`}>
            {n}×<TrophyCup place={i + 1} size={18} />
          </span>
        ) : null,
      )}
    </span>
  );
}
