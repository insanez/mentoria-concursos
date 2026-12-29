import { useState } from 'react';
import { ChevronRight, Clock, Layers, ListChecks } from 'lucide-react';
import { formatHours, type DailyStudy } from '@/lib/daily-study';
import { parseDateKey } from '@/lib/domain';
import { cn } from '@/lib/utils';

type Measure = 'questions' | 'flashcards' | 'minutes';

const WEEK_LETTERS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S']; // domingo primeiro, como getDay()
const MEASURES: { id: Measure; label: string; icon: typeof Clock; tone: string; bar: string }[] = [
  { id: 'questions', label: 'questões', icon: ListChecks, tone: 'text-blue-600 dark:text-blue-400', bar: 'bg-blue-600 dark:bg-blue-400' },
  { id: 'flashcards', label: 'flashcards', icon: Layers, tone: 'text-violet-600 dark:text-violet-400', bar: 'bg-violet-600 dark:bg-violet-400' },
  { id: 'minutes', label: 'de estudo', icon: Clock, tone: 'text-amber-600 dark:text-amber-400', bar: 'bg-amber-600 dark:bg-amber-400' },
];
const BAR_MAX = 60; // px

const format = (measure: Measure, n: number) => (measure === 'minutes' ? formatHours(n) : n.toLocaleString('pt-BR'));

/** Quadro "Hoje": questões, flashcards e tempo do dia; tocar em um troca o gráfico dos 7 dias. */
export function TodayStrip({ daily, onStudyFlashcards }: { daily: DailyStudy; onStudyFlashcards?: () => void }) {
  const [selected, setSelected] = useState<Measure>('questions');
  const measure = MEASURES.find((m) => m.id === selected) ?? MEASURES[0];
  const values = daily.days.map((d) => d[selected]);
  const max = Math.max(1, ...values);
  const total = values.reduce((a, b) => a + b, 0);

  return (
    <div className="mt-3 rounded-lg border border-primary/30 bg-accent/40 px-3 py-2.5">
      <p className="text-xs font-semibold">Hoje</p>
      <div className="mt-1.5 grid grid-cols-3 gap-1.5 text-center">
        {MEASURES.map((m) => (
          <button
            key={m.id}
            type="button"
            aria-pressed={selected === m.id}
            onClick={() => setSelected(m.id)}
            className={cn(
              'min-w-0 rounded-md border px-1 py-1.5 transition-colors',
              selected === m.id ? 'border-primary/50 bg-card shadow-sm' : 'border-transparent hover:bg-card/60',
            )}
          >
            <span className="block text-2xl font-bold leading-tight tabular-nums">{format(m.id, daily.today[m.id])}</span>
            <span className="flex items-center justify-center gap-1 text-[11px] text-muted-foreground">
              <m.icon className={cn('h-3.5 w-3.5 shrink-0', m.tone)} aria-hidden="true" />
              {m.label}
            </span>
          </button>
        ))}
      </div>

      <div className="mt-3 flex items-baseline justify-between text-[11px] text-muted-foreground">
        <span>Últimos 7 dias</span>
        <span>
          total: <b className="text-foreground">{format(selected, total)}</b> {measure.label}
        </span>
      </div>
      <ul className="mt-1.5 grid grid-cols-7 gap-1 text-center text-[10px]" aria-label={`Últimos 7 dias, ${measure.label}`}>
        {daily.days.map((d, i) => {
          const isToday = i === daily.days.length - 1;
          const [, month, day] = d.date.split('-');
          return (
            <li key={d.date} title={`${day}/${month}: ${format(selected, d[selected])} ${measure.label}`}>
              <div className="flex h-20 flex-col items-center justify-end border-b border-border">
                <span className={cn('mb-0.5 tabular-nums', isToday ? 'font-bold' : 'text-muted-foreground')}>
                  {format(selected, d[selected])}
                </span>
                {d[selected] > 0 ? (
                  <div
                    className={cn('w-5 rounded-t', measure.bar, !isToday && 'opacity-45')}
                    style={{ height: `${Math.max(3, (d[selected] / max) * BAR_MAX)}px` }}
                  />
                ) : null}
              </div>
              <span className={cn('mt-1 block', isToday ? 'font-bold' : 'text-muted-foreground')}>
                {isToday ? 'hoje' : WEEK_LETTERS[parseDateKey(d.date).getDay()]}
              </span>
            </li>
          );
        })}
      </ul>

      {daily.cardsDue > 0 ? (
        <div className="mt-2 flex items-center justify-between gap-2 border-t border-border pt-2 text-xs">
          <span>
            <b>{daily.cardsDue.toLocaleString('pt-BR')} {daily.cardsDue === 1 ? 'flashcard' : 'flashcards'}</b> para estudar hoje
          </span>
          {onStudyFlashcards ? (
            <button type="button" onClick={onStudyFlashcards} className="flex items-center font-semibold text-primary hover:underline">
              Estudar <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
