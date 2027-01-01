// Aba "Troféus do mês" do Ranking: troféus do aluno, parcial do mês e vencedores dos meses encerrados.
import { Timer } from 'lucide-react';
import { GroupTag } from '@/components/ranking/group-tag';
import { METALS, TrophyCup } from '@/components/ranking/trophy-cup';
import { RankBadge } from '@/components/shared/rank-badge';
import { photoUrl } from '@/lib/photo';
import { daysBetween } from '@/lib/plan-calc';
import { monthName, type RankingResult } from '@/lib/ranking';
import { cn } from '@/lib/utils';

const CARD = 'rounded-xl border border-border bg-card p-3 shadow-sm sm:p-4';
const fmt = (n: number) => n.toLocaleString('pt-BR');
const capitalize = (s: string) => s[0].toLocaleUpperCase('pt-BR') + s.slice(1);

export function TrophiesView({ data, isMentor }: { data: RankingResult; isMentor: boolean }) {
  const { month, today, trophies } = data;
  const left = daysBetween(today, month.end);
  const ranked = month.rows.filter((r) => r.position !== null && r.points > 0);
  // Os 5 primeiros e, se o aluno estiver mais atrás, a linha dele.
  const shown = ranked.filter((r, i) => i < 5 || r.is_me);
  const mine = trophies.filter((m) => m.final).flatMap((m) => m.winners.filter((w) => w.is_me).map((w) => ({ ...w, month: m.month })));

  return (
    <>
      {!isMentor ? (
        <div className="rounded-xl border border-primary/40 bg-accent p-3 sm:p-4">
          <p className="text-sm font-semibold">Seus troféus</p>
          {mine.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-x-5 gap-y-3">
              {mine.map((t) => (
                <div key={t.month} className="flex flex-col items-center">
                  <TrophyCup place={t.place} month={t.month} size={66} />
                  <p className="mt-1 text-[11px] font-medium">
                    {METALS[t.place - 1].name} · {capitalize(monthName(t.month))}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">Você ainda não tem troféus. Termine o mês entre os 3 primeiros para ganhar o seu.</p>
          )}
        </div>
      ) : null}

      <div className={CARD}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold">{capitalize(monthName(month.month))}, em disputa</p>
          <span className="flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
            <Timer className="h-3 w-3" /> {left <= 0 ? 'termina hoje' : left === 1 ? 'falta 1 dia' : `faltam ${left} dias`}
          </span>
        </div>
        {shown.length > 0 ? (
          <>
            <p className="text-xs text-muted-foreground">Quem levaria os troféus se o mês fechasse hoje</p>
            <div className="mt-2 divide-y divide-border">
              {shown.map((r) => (
                <div key={r.position} className={cn('flex items-center gap-3 px-1 py-2', r.is_me && 'rounded-md bg-accent/70')}>
                  <span className="flex w-9 shrink-0 justify-center text-sm font-bold tabular-nums">
                    {r.position! <= 3 ? <TrophyCup place={r.position!} month={month.month} size={32} /> : `${r.position}º`}
                  </span>
                  <RankBadge rank={r.rank} photo={photoUrl(r.photo)} size={40} />
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    <span className={cn('truncate text-sm', r.is_me ? 'font-semibold' : 'font-medium')}>{r.is_me ? 'Você' : r.name}</span>
                    {r.group ? <GroupTag group={r.group} /> : null}
                  </span>
                  <span className="shrink-0 text-sm font-bold tabular-nums text-primary">
                    {fmt(r.points)}
                    <span className="text-[10px] font-medium text-muted-foreground"> pts</span>
                  </span>
                </div>
              ))}
            </div>
          </>
        ) : (
          <p className="mt-1 text-xs text-muted-foreground">Ninguém pontuou neste mês ainda.</p>
        )}
      </div>

      {trophies.map((m) => (
        <div key={m.month} className={CARD}>
          <p className="text-sm font-semibold">
            {capitalize(monthName(m.month))} de {m.month.slice(0, 4)}
          </p>
          {!m.final ? (
            <p className="text-xs text-muted-foreground">Resultado parcial: hoje ainda dá para lançar o que foi estudado no mês. Os troféus saem amanhã.</p>
          ) : null}
          <div className="mt-2 grid grid-cols-3 gap-2">
            {m.winners.map((w) => (
              <div key={w.place} className="flex min-w-0 flex-col items-center text-center" style={{ gridColumn: w.place }}>
                <TrophyCup place={w.place} month={m.month} size={62} />
                <p className="mt-1 w-full truncate text-xs font-semibold sm:text-sm">{w.is_me ? 'Você' : w.name}</p>
                {w.group ? (
                  <p>
                    <GroupTag group={w.group} />
                  </p>
                ) : null}
                <p className="text-xs font-bold tabular-nums text-primary">{fmt(w.points)} pts</p>
              </div>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}
