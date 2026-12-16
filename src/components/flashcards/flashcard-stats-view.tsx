// Estatísticas dos flashcards: acertos, constância, previsão de revisões e desempenho por matéria.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, Flame, Target, TrendingUp, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { formatDateBr } from '@/lib/domain';
import type { DeckFilter } from '@/lib/flashcard-deck';
import { hitRate, MATURE_DAYS, type FlashcardStats } from '@/lib/flashcard-stats';
import { flashcardsApi } from '@/lib/flashcards-api';
import { cn } from '@/lib/utils';

// Cores validadas para daltonismo (pares adjacentes) em fundo claro e escuro.
const C = {
  hit: 'bg-indigo-500',
  miss: 'bg-amber-500 dark:bg-amber-600',
  fresh: 'bg-sky-500',
  learning: 'bg-amber-500 dark:bg-amber-600',
  young: 'bg-indigo-500',
  mature: 'bg-emerald-600',
  suspended: 'bg-slate-300 dark:bg-slate-600',
  forecast: 'bg-indigo-500',
};

const WEEKDAY = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const weekday = (date: string) => WEEKDAY[new Date(`${date}T12:00:00Z`).getUTCDay()];
const dayMonth = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;
const pct = (n: number | null) => (n === null ? '–' : `${n}%`);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function FlashcardStatsView({
  studentId,
  isMentor,
  reloadKey,
  onOpenDeck,
}: {
  studentId: string | null;
  isMentor: boolean;
  reloadKey?: unknown;
  onOpenDeck: (filter: DeckFilter) => void;
}) {
  const [stats, setStats] = useState<FlashcardStats | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setStats(await flashcardsApi.stats(studentId));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [studentId]);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  if (error) {
    return (
      <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300">
        {error}
      </div>
    );
  }
  if (!stats) return <p className="text-sm text-muted-foreground">Carregando estatísticas...</p>;

  if (stats.all_time.answered === 0 && stats.subjects.length === 0) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-muted-foreground">
          {isMentor ? 'O aluno ainda não tem cards.' : 'Crie e estude seus cards para ver as estatísticas aqui.'}
        </CardContent>
      </Card>
    );
  }

  const todayRate = hitRate(stats.today_stats);
  const weekRate = hitRate(stats.week);
  const totalCards =
    stats.states.new + stats.states.learning + stats.states.young + stats.states.mature + stats.states.suspended;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <StatTile
          icon={<Target className="h-4 w-4" />}
          label="Respondidos hoje"
          value={String(stats.today_stats.answered)}
          sub={todayRate === null ? 'nenhuma resposta ainda' : `${todayRate}% de acerto`}
        />
        <StatTile
          icon={<TrendingUp className="h-4 w-4" />}
          label="Acerto em 7 dias"
          value={pct(weekRate)}
          sub={plural(stats.week.answered, 'resposta', 'respostas')}
        />
        <StatTile
          icon={<Flame className="h-4 w-4" />}
          label="Sequência"
          value={plural(stats.streak, 'dia', 'dias')}
          sub={`recorde: ${plural(stats.best_streak, 'dia', 'dias')}`}
        />
        <StatTile
          icon={<CalendarClock className="h-4 w-4" />}
          label="Cards maduros"
          value={String(stats.states.mature)}
          sub={`intervalo de ${MATURE_DAYS}+ dias`}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <DailyChart stats={stats} />
        <ForecastChart stats={stats} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardContent className="space-y-3 p-4">
            <SectionTitle title="Situação dos cards" sub={plural(totalCards, 'card', 'cards')} />
            <SegmentBar
              items={[
                { label: 'Novos', value: stats.states.new, color: C.fresh },
                { label: 'Aprendendo', value: stats.states.learning, color: C.learning },
                { label: 'Jovens', value: stats.states.young, color: C.young },
                { label: 'Maduros', value: stats.states.mature, color: C.mature },
                { label: 'Suspensos', value: stats.states.suspended, color: C.suspended },
              ]}
            />
            <p className="text-[11px] text-muted-foreground">
              Jovens: revisão com intervalo menor que {MATURE_DAYS} dias. Maduros: {MATURE_DAYS} dias ou mais.
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-3 p-4">
            <SectionTitle title="Como você avaliou" sub="últimos 30 dias" />
            <RatingBars r={stats.ratings_month} />
          </CardContent>
        </Card>
      </div>

      <SubjectTable stats={stats} onOpenDeck={onOpenDeck} />

      {stats.hardest.length > 0 ? (
        <Card>
          <CardContent className="space-y-2 p-4">
            <SectionTitle title="Cards que mais errou" sub="para reforçar" icon={<TriangleAlert className="h-4 w-4 text-amber-600" />} />
            <ul className="divide-y divide-border">
              {stats.hardest.map((h) => (
                <li key={h.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
                  <div className="min-w-0 flex-1 basis-full sm:basis-0">
                    <p className="text-sm line-clamp-2">{h.text || '(card sem texto)'}</p>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {h.subject}
                      {h.topic ? ` › ${h.topic}` : ''}
                    </p>
                  </div>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    errou {h.answered - h.correct} de {h.answered}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    className="ml-auto h-9 sm:h-8"
                    onClick={() => onOpenDeck({ subject: h.subject, topic: h.topic })}
                  >
                    Ver baralho
                  </Button>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function StatTile({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: string; sub: string }) {
  return (
    <Card>
      <CardContent className="p-3 sm:p-4">
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {icon}
          {label}
        </p>
        <p className="mt-1 text-xl sm:text-2xl font-semibold tabular-nums">{value}</p>
        <p className="text-[11px] text-muted-foreground">{sub}</p>
      </CardContent>
    </Card>
  );
}

function SectionTitle({ title, sub, icon }: { title: string; sub?: string; icon?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-2">
      <h2 className="flex items-center gap-1.5 text-sm font-semibold">
        {icon}
        {title}
      </h2>
      {sub ? <span className="text-[11px] text-muted-foreground">{sub}</span> : null}
    </div>
  );
}

function Legend({ items }: { items: { label: string; color: string; value?: string }[] }) {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          <span className={cn('h-2.5 w-2.5 rounded-sm', i.color)} />
          {i.label}
          {i.value ? <span className="font-medium text-foreground tabular-nums">{i.value}</span> : null}
        </span>
      ))}
    </div>
  );
}

/** Barras verticais com leitura do dia tocado/apontado (funciona no toque e no mouse). */
function BarChart({
  days,
  max,
  render,
  readout,
  labelEvery,
  label,
}: {
  days: string[];
  max: number;
  render: (i: number) => React.ReactNode;
  readout: (i: number) => React.ReactNode;
  labelEvery: (i: number) => string | null;
  label: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const shown = active ?? days.length - 1;
  return (
    <div className="space-y-2">
      <div className="min-h-[2.25rem] rounded-md bg-muted/50 px-2.5 py-1.5 text-xs" aria-live="polite">
        {readout(shown)}
      </div>
      <div
        className="relative flex h-32 items-end gap-[2px] border-b border-border"
        role="img"
        aria-label={label}
        onMouseLeave={() => setActive(null)}
      >
        {max > 0
          ? [0.5, 1].map((f) => (
              <div key={f} className="pointer-events-none absolute inset-x-0 border-t border-dashed border-border/70" style={{ bottom: `${f * 100}%` }}>
                <span className="absolute -top-2 right-0 bg-card pl-1 text-[10px] leading-none text-muted-foreground tabular-nums">
                  {Math.round(max * f)}
                </span>
              </div>
            ))
          : null}
        {days.map((d, i) => (
          <button
            key={d}
            type="button"
            aria-label={dayMonth(d)}
            onMouseEnter={() => setActive(i)}
            onFocus={() => setActive(i)}
            onClick={() => setActive(i)}
            className={cn(
              'relative flex h-full min-w-0 flex-1 cursor-pointer flex-col justify-end rounded-t-[3px] touch-manipulation outline-none',
              i === shown ? 'bg-muted' : 'hover:bg-muted/60',
            )}
          >
            {render(i)}
          </button>
        ))}
      </div>
      <div className="flex gap-[2px]">
        {days.map((d, i) => (
          <span key={d} className="min-w-0 flex-1 text-center text-[10px] leading-none text-muted-foreground whitespace-nowrap overflow-visible">
            {labelEvery(i) ?? ''}
          </span>
        ))}
      </div>
    </div>
  );
}

function DailyChart({ stats }: { stats: FlashcardStats }) {
  const max = Math.max(1, ...stats.daily.map((d) => d.total));
  const niceMax = Math.max(4, Math.ceil(max / 4) * 4);
  const monthRate = hitRate(stats.month);
  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <SectionTitle
          title="Respostas nos últimos 30 dias"
          sub={`${stats.month.answered} respostas · ${pct(monthRate)} de acerto · estudou ${stats.days_studied_month} de 30 dias`}
        />
        <Legend
          items={[
            { label: 'Acertos', color: C.hit },
            { label: 'Erros', color: C.miss },
          ]}
        />
        <BarChart
          label="Respostas por dia nos últimos 30 dias"
          days={stats.daily.map((d) => d.date)}
          max={niceMax}
          render={(i) => {
            const d = stats.daily[i];
            if (!d.total) return null;
            const miss = d.total - d.correct;
            return (
              <div className="flex w-full flex-col justify-end gap-[2px]" style={{ height: `${(d.total / niceMax) * 100}%` }}>
                {miss ? <div className={cn('w-full rounded-t-[3px]', C.miss)} style={{ flexGrow: miss, minHeight: 2 }} /> : null}
                {d.correct ? (
                  <div className={cn('w-full', miss ? '' : 'rounded-t-[3px]', C.hit)} style={{ flexGrow: d.correct, minHeight: 2 }} />
                ) : null}
              </div>
            );
          }}
          readout={(i) => {
            const d = stats.daily[i];
            const label = d.date === stats.today ? 'Hoje' : `${weekday(d.date)}, ${dayMonth(d.date)}`;
            return d.total ? (
              <>
                <strong>{label}</strong>: {plural(d.total, 'resposta', 'respostas')} · {d.correct} acertos · {d.total - d.correct} erros ·{' '}
                {Math.round((d.correct / d.total) * 100)}% de acerto
              </>
            ) : (
              <>
                <strong>{label}</strong>: sem estudo
              </>
            );
          }}
          labelEvery={(i) => (i === stats.daily.length - 1 ? 'hoje' : (stats.daily.length - 1 - i) % 7 === 0 ? dayMonth(stats.daily[i].date) : null)}
        />
      </CardContent>
    </Card>
  );
}

function ForecastChart({ stats }: { stats: FlashcardStats }) {
  const max = Math.max(1, ...stats.forecast.map((d) => d.count));
  const niceMax = Math.max(4, Math.ceil(max / 4) * 4);
  const week = stats.forecast.slice(0, 7).reduce((t, d) => t + d.count, 0);
  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <SectionTitle title="Revisões previstas" sub={`próximos 7 dias: ${plural(week, 'card', 'cards')}`} />
        <p className="text-[11px] text-muted-foreground">Cards atrasados entram em hoje. Não conta os cards novos.</p>
        <BarChart
          label="Revisões previstas para os próximos 14 dias"
          days={stats.forecast.map((d) => d.date)}
          max={niceMax}
          render={(i) => {
            const d = stats.forecast[i];
            return d.count ? (
              <div className={cn('w-full rounded-t-[3px]', C.forecast)} style={{ height: `${(d.count / niceMax) * 100}%`, minHeight: 2 }} />
            ) : null;
          }}
          readout={(i) => {
            const d = stats.forecast[i];
            const label = i === 0 ? 'Hoje' : i === 1 ? 'Amanhã' : `${weekday(d.date)}, ${dayMonth(d.date)}`;
            return (
              <>
                <strong>{label}</strong>: {d.count ? plural(d.count, 'revisão', 'revisões') : 'nenhuma revisão'}
              </>
            );
          }}
          labelEvery={(i) => (i === 0 ? 'hoje' : i % 3 === 0 ? weekday(stats.forecast[i].date) : null)}
        />
        {stats.forecast.length ? (
          <p className="sr-only">
            {stats.forecast.map((d) => `${formatDateBr(d.date)}: ${d.count}`).join('; ')}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function SegmentBar({ items }: { items: { label: string; value: number; color: string }[] }) {
  const total = items.reduce((t, i) => t + i.value, 0);
  return (
    <div className="space-y-2.5">
      <div className="flex h-3 w-full gap-[2px] overflow-hidden rounded-full bg-muted" role="img" aria-label={items.map((i) => `${i.label}: ${i.value}`).join(', ')}>
        {total
          ? items
              .filter((i) => i.value > 0)
              .map((i) => <div key={i.label} className={cn('h-full first:rounded-l-full last:rounded-r-full', i.color)} style={{ flexGrow: i.value }} title={`${i.label}: ${i.value}`} />)
          : null}
      </div>
      <Legend
        items={items.map((i) => ({
          label: i.label,
          color: i.color,
          value: `${i.value}${total ? ` (${Math.round((i.value / total) * 100)}%)` : ''}`,
        }))}
      />
    </div>
  );
}

function RatingBars({ r }: { r: FlashcardStats['ratings_month'] }) {
  const rows = [
    { label: 'Errei', value: r.again },
    { label: 'Difícil', value: r.hard },
    { label: 'Bom', value: r.good },
    { label: 'Fácil', value: r.easy },
  ];
  const total = rows.reduce((t, x) => t + x.value, 0);
  if (!total) return <p className="text-sm text-muted-foreground">Nenhuma resposta nos últimos 30 dias.</p>;
  return (
    <div className="space-y-2">
      {rows.map((x) => {
        const p = Math.round((x.value / total) * 100);
        return (
          <div key={x.label} className="grid grid-cols-[56px_minmax(0,1fr)_64px] items-center gap-2 text-xs">
            <span className="text-muted-foreground">{x.label}</span>
            <div className="h-2.5 rounded-full bg-muted">
              <div className="h-full rounded-full bg-indigo-500" style={{ width: `${p}%`, minWidth: x.value ? 4 : 0 }} />
            </div>
            <span className="text-right tabular-nums">
              {x.value} <span className="text-muted-foreground">({p}%)</span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

function rateTone(rate: number | null) {
  if (rate === null) return 'text-muted-foreground';
  if (rate < 60) return 'text-rose-600 dark:text-rose-400';
  if (rate < 80) return 'text-amber-700 dark:text-amber-400';
  return 'text-emerald-700 dark:text-emerald-400';
}

function SubjectTable({ stats, onOpenDeck }: { stats: FlashcardStats; onOpenDeck: (f: DeckFilter) => void }) {
  const [sortBy, setSortBy] = useState<'rate' | 'name'>('rate');
  const rows = useMemo(() => {
    const list = [...stats.subjects];
    if (sortBy === 'name') return list.sort((a, b) => a.subject.localeCompare(b.subject, 'pt-BR'));
    // Pior acerto primeiro; matérias sem resposta no fim.
    return list.sort((a, b) => {
      const ra = hitRate(a);
      const rb = hitRate(b);
      if (ra === null && rb === null) return a.subject.localeCompare(b.subject, 'pt-BR');
      if (ra === null) return 1;
      if (rb === null) return -1;
      return ra - rb || b.answered - a.answered;
    });
  }, [stats.subjects, sortBy]);
  if (!rows.length) return null;
  return (
    <Card>
      <CardContent className="p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <SectionTitle title="Por matéria" sub="acerto nos últimos 30 dias" />
          <div className="flex rounded-md border border-border p-0.5 text-xs">
            {(
              [
                ['rate', 'Pior acerto'],
                ['name', 'A–Z'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setSortBy(k)}
                className={cn(
                  'rounded px-2.5 py-1 cursor-pointer touch-manipulation',
                  sortBy === k ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="hidden md:grid grid-cols-[minmax(0,1fr)_70px_90px_minmax(140px,180px)_80px] gap-3 border-b border-border px-4 py-2 text-[11px] font-medium text-muted-foreground">
          <span>Matéria</span>
          <span className="text-right">Cards</span>
          <span className="text-right">Respostas</span>
          <span>Acerto</span>
          <span className="text-right">Maduros</span>
        </div>
        {rows.map((s) => {
          const rate = hitRate(s);
          return (
            <button
              key={s.subject}
              type="button"
              onClick={() => onOpenDeck({ subject: s.subject })}
              className="grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 border-b border-border px-4 py-3 text-left last:border-0 hover:bg-muted/40 md:grid-cols-[minmax(0,1fr)_70px_90px_minmax(140px,180px)_80px]"
            >
              <span className="text-sm font-medium line-clamp-2">{s.subject}</span>
              <span className="text-right text-sm tabular-nums md:hidden">
                <span className={cn('font-semibold', rateTone(rate))}>{pct(rate)}</span>
              </span>
              <span className="col-span-2 text-[11px] text-muted-foreground md:hidden">
                {plural(s.cards, 'card', 'cards')} · {plural(s.answered, 'resposta', 'respostas')} · {plural(s.mature, 'maduro', 'maduros')}
              </span>
              <span className="hidden md:block text-right text-sm tabular-nums">{s.cards}</span>
              <span className="hidden md:block text-right text-sm tabular-nums">{s.answered}</span>
              <span className="col-span-2 flex items-center gap-2 md:col-span-1">
                <span className="h-2 flex-1 rounded-full bg-muted">
                  <span className="block h-full rounded-full bg-indigo-500" style={{ width: `${rate ?? 0}%` }} />
                </span>
                <span className={cn('hidden md:inline w-10 text-right text-sm font-semibold tabular-nums', rateTone(rate))}>{pct(rate)}</span>
              </span>
              <span className="hidden md:block text-right text-sm tabular-nums">{s.mature}</span>
            </button>
          );
        })}
      </CardContent>
    </Card>
  );
}
