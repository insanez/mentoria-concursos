import { useState } from 'react';
import { Flame, Snowflake } from 'lucide-react';
import { STREAK_FREEZE_EVERY, STREAK_FREEZE_MAX, type StreakDayStatus, type StreakResult } from '@/lib/streak';
import { cn } from '@/lib/utils';

const WEEK_LETTERS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S']; // domingo primeiro, como getDay()

const DOT: Record<StreakDayStatus, string> = {
  done: 'bg-orange-500 text-white',
  frozen: 'bg-sky-500 text-white',
  missed: 'bg-muted text-muted-foreground',
  today: 'bg-orange-100 text-orange-700 ring-2 ring-orange-400 dark:bg-orange-950 dark:text-orange-300',
};

/** Faixa compacta de dias seguidos; toque para ver recorde e congelamentos. */
export function StreakStrip({ streak }: { streak: StreakResult }) {
  const [open, setOpen] = useState(false);
  const active = streak.current > 0;
  const todayDone = streak.todayQuestions >= streak.dailyMin;

  return (
    <div className="mt-3 rounded-lg border border-border bg-muted/30">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 py-2 text-left sm:gap-3"
      >
        <span className="flex items-center gap-1">
          <Flame className={cn('h-5 w-5', active ? 'fill-orange-400 text-orange-500' : 'text-muted-foreground')} />
          <span className="text-base font-bold leading-none">{streak.current}</span>
          <span className="text-[11px] text-muted-foreground leading-none">{streak.current === 1 ? 'dia' : 'dias'}</span>
        </span>

        <span className="flex flex-1 justify-center gap-1" aria-label="Últimos 7 dias">
          {streak.week.map((d) => (
            <span
              key={d.date}
              title={d.date}
              className={cn('flex h-5 w-5 items-center justify-center rounded-full text-[9px] font-semibold', DOT[d.status])}
            >
              {d.status === 'frozen' ? <Snowflake className="h-3 w-3" /> : WEEK_LETTERS[d.weekday]}
            </span>
          ))}
        </span>

        <span className="shrink-0 whitespace-nowrap text-right leading-tight">
          <span className={cn('block text-xs font-semibold', todayDone ? 'text-orange-600 dark:text-orange-400' : '')}>
            {todayDone ? 'feito ✓' : 'faltam'}
          </span>
          <span className="block text-[10px] text-muted-foreground">
            {todayDone ? 'hoje' : `${streak.dailyMin - streak.todayQuestions} hoje`}
          </span>
        </span>
      </button>

      {open ? (
        <div className="border-t border-border px-3 py-2 text-xs space-y-1">
          <p>
            Recorde: <strong>{streak.best} {streak.best === 1 ? 'dia' : 'dias'}</strong>
            <span className="mx-2 text-muted-foreground">·</span>
            Congelamentos: <strong>{streak.freezes} de {STREAK_FREEZE_MAX}</strong>
          </p>
          <p className="text-muted-foreground">
            O dia conta com {streak.dailyMin} questões. A cada {STREAK_FREEZE_EVERY} dias seguidos você ganha 1
            congelamento, que cobre 1 dia sem estudo.
          </p>
        </div>
      ) : null}
    </div>
  );
}
