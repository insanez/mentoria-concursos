// Horas estudadas por dia: uma linha por aluno, sete dias por vez, com o total do período.
import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { studyHoursDays, type StudyHoursData } from '@/lib/mentor-tools';
import { mentorToolsApi } from '@/lib/mentor-tools-api';
import { formatMinutes, todayInZone } from '@/lib/plan-calc';
import { cn } from '@/lib/utils';

const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const weekday = (day: string) => WEEKDAYS[new Date(`${day}T12:00:00Z`).getUTCDay()];
const dayMonth = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

/** "2h30", "2h", "45min": cabe na coluna do celular. */
function short(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}min`;
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
}

// No celular o nome e o total ficam na linha de cima e os sete dias embaixo; no computador, tudo em uma linha.
const rowClass = 'grid grid-cols-7 items-center gap-1 sm:grid-cols-[minmax(0,1.6fr)_repeat(7,minmax(0,1fr))_5rem]';

export function StudyHoursCard({ onOpenStudent }: { onOpenStudent: (studentId: string) => void }) {
  const [weeksBack, setWeeksBack] = useState(0);
  const [data, setData] = useState<StudyHoursData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const today = todayInZone();
  const days = studyHoursDays(today, weeksBack);
  const start = days[0];
  const end = days[6];

  useEffect(() => {
    let alive = true;
    setError(null);
    mentorToolsApi
      .studyHours(start, end)
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e instanceof Error ? e.message : 'Não foi possível carregar as horas.'));
    return () => {
      alive = false;
    };
  }, [start, end]);

  // Enquanto o outro período carrega, não mostra os números do anterior sob as datas novas.
  const ready = data?.start === start ? data : null;

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-1.5 text-sm">
              <Clock className="h-4 w-4" /> Horas estudadas por dia
            </CardTitle>
            <CardDescription>Soma do tempo informado nas sessões de cada dia.</CardDescription>
          </div>
          <div className="flex items-center gap-1">
            <Button size="xs" variant="outline" aria-label="7 dias anteriores" onClick={() => setWeeksBack((n) => n + 1)}>
              <ChevronLeft className="h-3.5 w-3.5" />
            </Button>
            <span className="min-w-24 text-center text-xs tabular-nums">
              {dayMonth(start)} a {dayMonth(end)}
            </span>
            <Button
              size="xs"
              variant="outline"
              aria-label="7 dias seguintes"
              disabled={weeksBack === 0}
              onClick={() => setWeeksBack((n) => Math.max(0, n - 1))}
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-2">
        {error ? <p className="text-xs text-rose-600">{error}</p> : null}
        {!ready && !error ? <p className="text-xs text-muted-foreground">Carregando...</p> : null}
        {ready && ready.students.length === 0 ? (
          <p className="text-xs text-muted-foreground">Nenhum aluno com plano ativo ou registro nestes dias.</p>
        ) : null}
        {ready && ready.students.length > 0 ? (
          <>
            <div className={cn(rowClass, 'text-center text-[11px] text-muted-foreground')} aria-hidden="true">
              <span className="hidden text-left sm:block">Aluno</span>
              {days.map((d) => (
                <span key={d} className={cn('leading-tight', d === today && 'font-semibold text-foreground')}>
                  {d === today ? 'hoje' : weekday(d)}
                  <span className="block tabular-nums">{dayMonth(d)}</span>
                </span>
              ))}
              <span className="hidden text-right sm:block">Total</span>
            </div>
            <ul className="divide-y divide-border">
              {ready.students.map((s) => {
                const byDay = new Map(s.days.map((d) => [d.date, d.minutes]));
                return (
                  <li key={s.student_id} className={cn(rowClass, 'py-2')}>
                    <div className="col-span-7 flex min-w-0 items-center justify-between gap-2 sm:col-span-1">
                      <button
                        type="button"
                        className="min-w-0 truncate text-left text-sm font-medium hover:underline"
                        title={`Abrir o desempenho de ${s.student_name}`}
                        onClick={() => onOpenStudent(s.student_id)}
                      >
                        {s.student_name}
                      </button>
                      <span className="shrink-0 text-xs font-semibold tabular-nums sm:hidden">Total {formatMinutes(s.minutes)}</span>
                    </div>
                    {days.map((d) => {
                      const minutes = byDay.get(d);
                      const label =
                        minutes === undefined ? 'sem registro' : minutes === 0 ? 'estudou, sem tempo informado' : formatMinutes(minutes);
                      return (
                        <span
                          key={d}
                          role="img"
                          aria-label={`${weekday(d)} ${dayMonth(d)}: ${label}`}
                          title={`${dayMonth(d)}: ${label}`}
                          className={cn(
                            'whitespace-nowrap rounded py-1 text-center text-[11px] tabular-nums sm:text-xs',
                            minutes ? 'bg-emerald-500/15 font-medium' : 'text-muted-foreground',
                            minutes === 0 && 'bg-muted text-[9px] sm:text-[11px]',
                          )}
                        >
                          {minutes === undefined ? '–' : minutes === 0 ? 's/ tempo' : short(minutes)}
                        </span>
                      );
                    })}
                    <span className="hidden text-right text-xs font-semibold tabular-nums sm:block">{formatMinutes(s.minutes)}</span>
                  </li>
                );
              })}
            </ul>
            <p className="text-[11px] text-muted-foreground">
              “s/ tempo”: estudou no dia, mas não informou quanto tempo. “–”: nenhum registro.
            </p>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
