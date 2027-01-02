import { useEffect, useState } from 'react';
import { CalendarRange, CheckCircle2, ClipboardCheck, Layers3, NotebookPen, Pause, Play, Square, Timer, Trash2, type LucideIcon } from 'lucide-react';
import { StudyKindPicker } from '@/components/plans/plan-dialogs';
import { DurationField, durationMinutes, splitMinutes } from '@/components/shared/duration-field';
import { MockExamDialog } from '@/components/shared/mock-exams';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { mockExamsApi } from '@/lib/mock-exams-api';
import { formatMinutes, taskTopic } from '@/lib/plan-calc';
import type { FlashcardTimeEntry, PlanDetail, StudyKind } from '@/lib/plan-types';
import { plansApi } from '@/lib/plans-api';
import {
  announceStudy,
  availableEssays,
  availableTasks,
  essaysDoneToday,
  flashcardTimeApi,
  formatClock,
  timerMinutes,
  useStudyTimer,
} from '@/lib/study-timer';
import { cn } from '@/lib/utils';

const iconButton = 'flex h-7 w-7 items-center justify-center rounded-full cursor-pointer transition-colors';

/** Cronômetro do topo: play, pause e stop. Pausar ou parar abre a janela para registrar o tempo. */
export function StudyTimer({ userId, onRegistered }: { userId: string; onRegistered: () => void }) {
  const timer = useStudyTimer(userId);
  const [open, setOpen] = useState(false);
  const [mockMinutes, setMockMinutes] = useState<number | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    if (!done) return;
    const id = window.setTimeout(() => setDone(null), 5000);
    return () => window.clearTimeout(id);
  }, [done]);

  const stop = () => {
    timer.pause();
    setOpen(true);
  };
  const registered = (message: string) => {
    timer.reset();
    setOpen(false);
    setDone(message);
    announceStudy();
    onRegistered();
  };

  const { status } = timer;
  return (
    <>
      <div
        role="group"
        aria-label="Cronômetro de estudo"
        className={cn(
          'flex h-8 items-center gap-0.5 rounded-full border pr-0.5 pl-2 text-xs',
          status === 'running' && 'border-primary/40 bg-accent',
          status === 'paused' && 'border-amber-400/60 bg-amber-50 dark:bg-amber-950/40',
          status === 'idle' && 'border-border',
        )}
      >
        {status === 'running' ? (
          <span className="mx-1 h-2 w-2 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" />
        ) : (
          <Timer className={cn('h-3.5 w-3.5 shrink-0', status === 'paused' ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground')} aria-hidden="true" />
        )}
        <span role="timer" aria-live="off" className={cn('px-1 tabular-nums', status === 'idle' ? 'font-medium text-muted-foreground' : 'font-semibold')}>
          {formatClock(timer.ms)}
        </span>
        {status === 'running' ? (
          <button type="button" aria-label="Pausar" title="Pausar" onClick={stop} className={cn(iconButton, 'hover:bg-card')}>
            <Pause className="h-3.5 w-3.5 fill-current" />
          </button>
        ) : (
          <button
            type="button"
            aria-label={status === 'paused' ? 'Continuar o cronômetro' : 'Iniciar o cronômetro'}
            title={status === 'paused' ? 'Continuar' : 'Iniciar'}
            onClick={() => timer.play()}
            className={cn(iconButton, 'text-primary hover:bg-accent')}
          >
            <Play className="h-3.5 w-3.5 fill-current" />
          </button>
        )}
        {status !== 'idle' ? (
          <button type="button" aria-label="Parar e registrar" title="Parar e registrar" onClick={stop} className={cn(iconButton, 'text-rose-600 hover:bg-card dark:text-rose-400')}>
            <Square className="h-3 w-3 fill-current" />
          </button>
        ) : null}
      </div>

      {open ? (
        <RegisterDialog
          minutes={timerMinutes(timer.ms)}
          onClose={() => setOpen(false)}
          onContinue={(edited) => {
            // Sem correção, volta exatamente de onde parou (com os segundos).
            timer.play(edited === null ? undefined : edited * 60_000);
            setOpen(false);
          }}
          onDiscard={() => {
            timer.reset();
            setOpen(false);
          }}
          onMockExam={(minutes) => {
            setOpen(false);
            setMockMinutes(minutes);
          }}
          onRegistered={registered}
        />
      ) : null}
      <MockExamDialog
        open={mockMinutes !== null}
        onOpenChange={(o) => (o ? null : setMockMinutes(null))}
        initialMinutes={mockMinutes}
        onSave={async (input) => {
          await mockExamsApi.save(input);
          registered(`Simulado registrado${input.duration_minutes ? `: ${formatMinutes(input.duration_minutes)}` : ''}.`);
        }}
      />
      {done ? (
        <p
          role="status"
          className="fixed top-16 left-1/2 z-50 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 shadow-lg dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" /> {done}
        </p>
      ) : null}
    </>
  );
}

/** Quantos blocos aparecem antes do "Ver mais". */
const FIRST_BLOCKS = 5;

function RegisterDialog({
  minutes,
  onClose,
  onContinue,
  onDiscard,
  onMockExam,
  onRegistered,
}: {
  minutes: number;
  onClose: () => void;
  /** Tempo corrigido em minutos, ou null se o aluno não mexeu nele. */
  onContinue: (edited: number | null) => void;
  onDiscard: () => void;
  onMockExam: (minutes: number) => void;
  onRegistered: (message: string) => void;
}) {
  const [time, setTime] = useState(() => splitMinutes(minutes));
  const [detail, setDetail] = useState<PlanDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [cardTime, setCardTime] = useState<FlashcardTimeEntry[]>([]);
  /** 't:<tarefa>', 'e:<meta>', 'simulado' ou 'flashcards'. */
  const [choice, setChoice] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [kind, setKind] = useState<StudyKind>('questoes');
  const [numbers, setNumbers] = useState({ correct: '', wrong: '', blank: '' });
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const overview = await plansApi.overview(null);
        const active = overview.assignments.find((a) => a.status === 'active');
        const plan = active ? await plansApi.get(active.id) : null;
        if (!cancelled) setDetail(plan);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Não foi possível carregar os blocos.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    flashcardTimeApi.today().then((list) => !cancelled && setCardTime(list), () => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const blocksById = new Map(detail?.blocks.map((b) => [b.id, b]));
  const tasks = detail ? availableTasks(detail) : [];
  const essays = detail ? availableEssays(detail) : [];
  const doneEssays = detail ? essaysDoneToday(detail) : [];
  const doneChoice = doneEssays.find((w) => `e:${w.id}` === choice);
  const shown = showAll ? tasks : tasks.slice(0, FIRST_BLOCKS);
  const spent = durationMinutes(time);

  const pick = (next: string) => {
    setChoice(next);
    setKind('questoes');
    setNumbers({ correct: '', wrong: '', blank: '' });
    setError(null);
  };

  const submit = async () => {
    if (!spent) return setError(spent === undefined ? 'Tempo inválido: use horas e minutos inteiros, até 24 horas.' : 'Informe o tempo.');
    if (!choice) return setError('Escolha o que você fez.');
    if (choice === 'simulado') return onMockExam(spent);
    const task = tasks.find((t) => `t:${t.id}` === choice);
    const [correct, wrong, blank] = [numbers.correct, numbers.wrong, numbers.blank].map((v) => (v.trim() === '' ? 0 : Number(v)));
    if (task && kind === 'questoes' && (![correct, wrong, blank].every((n) => Number.isInteger(n) && n >= 0) || correct + wrong + blank === 0)) {
      return setError('Informe os acertos e erros, ou marque "Só teoria" ou "Videoaula".');
    }
    setSaving(true);
    setError(null);
    try {
      const label = formatMinutes(spent);
      if (task) {
        await plansApi.createSession({
          task_id: task.id,
          study_kind: kind,
          ...(kind === 'questoes' ? { correct, wrong, blank } : { correct: 0, wrong: 0, blank: 0 }),
          duration_minutes: spent,
        });
        onRegistered(`${task.discipline_name ? `Bloco de ${task.discipline_name}` : 'Bloco'} concluído: ${label}.`);
      } else if (choice === 'flashcards') {
        await flashcardTimeApi.add(spent);
        onRegistered(`Flashcards: ${label} registrados.`);
      } else {
        await plansApi.setEssay(choice.slice(2), true, { minutes: spent });
        onRegistered(doneChoice ? `Tempo da redação: ${label}.` : `Redação entregue: ${label}.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível registrar.');
      setSaving(false);
    }
  };

  const option = (id: string, Icon: LucideIcon, title: string, subtitle: string, extra?: React.ReactNode) => {
    const active = choice === id;
    return (
      <div key={id} className={cn('rounded-md border', active ? 'border-primary bg-accent' : 'border-border')}>
        <button type="button" role="radio" aria-checked={active} onClick={() => pick(id)} className="flex w-full cursor-pointer items-center gap-3 px-3 py-2 text-left">
          <Icon className={cn('h-4 w-4 shrink-0', active ? 'text-primary' : 'text-muted-foreground')} aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium">{title}</span>
            <span className={cn('block text-[11px] text-muted-foreground', !active && 'truncate')}>{subtitle}</span>
          </span>
          <span className={cn('flex h-4 w-4 shrink-0 items-center justify-center rounded-full border', active ? 'border-primary' : 'border-input')} aria-hidden="true">
            {active ? <span className="h-2 w-2 rounded-full bg-primary" /> : null}
          </span>
        </button>
        {active && extra ? <div className="space-y-2 px-3 pb-3">{extra}</div> : null}
      </div>
    );
  };

  const numberField = (field: keyof typeof numbers, label: string) => (
    <div className="space-y-1">
      <Label htmlFor={`st-${field}`}>{label}</Label>
      <Input id={`st-${field}`} className="bg-card" inputMode="numeric" value={numbers[field]} onChange={(e) => setNumbers({ ...numbers, [field]: e.target.value })} />
    </div>
  );
  const sessionFields = (
    <>
      <StudyKindPicker value={kind} onChange={setKind} />
      {kind === 'questoes' ? (
        <div className="grid grid-cols-3 gap-2">
          {numberField('correct', 'Acertos')}
          {numberField('wrong', 'Erros')}
          {numberField('blank', 'Em branco')}
        </div>
      ) : null}
    </>
  );

  const action = !choice
    ? 'Registrar'
    : choice === 'simulado'
      ? 'Continuar'
      : choice === 'flashcards'
        ? 'Registrar tempo'
        : choice.startsWith('e:')
          ? doneChoice
            ? doneChoice.essay_minutes
              ? 'Trocar o tempo da redação'
              : 'Salvar o tempo da redação'
            : 'Registrar redação'
          : 'Registrar e concluir bloco';

  return (
    <Dialog open onOpenChange={(o) => (o ? null : onClose())}>
      <DialogContent onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>Cronômetro pausado</DialogTitle>
          <DialogDescription>Confira o tempo e escolha o que você fez.</DialogDescription>
        </DialogHeader>
        <DurationField id="st-time" label="Tempo (pode corrigir)" value={time} onChange={setTime} />
        <div className="min-w-0 space-y-1.5" role="radiogroup" aria-label="O que você fez?">
          <p className="text-sm font-medium">O que você fez?</p>
          {loading ? <p className="text-xs text-muted-foreground">Carregando os blocos...</p> : null}
          {shown.map((t) =>
            option(
              `t:${t.id}`,
              CalendarRange,
              `${t.kind === 'review' ? 'Revisão: ' : t.kind === 'extra' ? 'Complemento: ' : ''}${t.discipline_name ?? 'Atividade'}`,
              taskTopic(t, blocksById),
              sessionFields,
            ),
          )}
          {tasks.length > shown.length ? (
            <Button type="button" size="xs" variant="ghost" className="text-primary" onClick={() => setShowAll(true)}>
              Ver mais {tasks.length - shown.length} {tasks.length - shown.length === 1 ? 'bloco' : 'blocos'}
            </Button>
          ) : null}
          {!loading && detail && tasks.length === 0 ? <p className="text-xs text-muted-foreground">Nenhum bloco disponível agora.</p> : null}
          {doneEssays.map((w) =>
            option(
              `e:${w.id}`,
              NotebookPen,
              `Redação da meta ${w.number} (entregue hoje)`,
              w.essay_topic ?? '',
              <>
                <p className="text-xs">
                  {w.essay_minutes
                    ? `Esta redação já está registrada com ${formatMinutes(w.essay_minutes)}. Se trocar, o tempo novo substitui o anterior, não soma.`
                    : 'Esta redação já está entregue, mas sem tempo. Salve o tempo aqui.'}
                </p>
                {w.essay_minutes ? (
                  <Button type="button" size="xs" variant="outline" onClick={onDiscard}>
                    Já está certo, zerar o cronômetro
                  </Button>
                ) : null}
              </>,
            ),
          )}
          {essays.map((w) =>
            option(
              `e:${w.id}`,
              NotebookPen,
              `Redação da meta ${w.number}`,
              w.essay_topic ?? '',
              doneEssays.length > 0 ? (
                <p role="note" className="rounded-md border border-amber-300 bg-amber-50 px-2 py-1.5 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
                  Você já entregou hoje a redação da meta {doneEssays.map((d) => d.number).join(' e ')}. Registre esta só se escreveu outra redação.
                </p>
              ) : undefined,
            ),
          )}
          {option('simulado', ClipboardCheck, 'Simulado', 'No próximo passo: nome, acertos e nota')}
          {option(
            'flashcards',
            Layers3,
            'Flashcards',
            'Guarda só o tempo, os cards já contam sozinhos',
            cardTime.length > 0 ? (
              <>
              <p className="text-xs">O tempo de agora soma com o que já está registrado hoje:</p>
              <ul className="space-y-1 text-xs text-muted-foreground">
                {cardTime.map((c) => (
                  <li key={c.id} className="flex items-center justify-between">
                    {formatMinutes(c.minutes)}
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      aria-label={`Apagar ${formatMinutes(c.minutes)} de flashcards`}
                      onClick={() =>
                        void flashcardTimeApi.remove(c.id).then(
                          () => {
                            setCardTime((list) => list.filter((x) => x.id !== c.id));
                            announceStudy();
                          },
                          (err) => setError(err instanceof Error ? err.message : 'Não foi possível apagar.'),
                        )
                      }
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </li>
                ))}
              </ul>
              </>
            ) : undefined,
          )}
        </div>
        {error ? <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">{error}</p> : null}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            onClick={() => {
              if (spent === undefined) return setError('Tempo inválido: use horas e minutos inteiros, até 24 horas.');
              onContinue((spent ?? 0) === minutes ? null : (spent ?? 0));
            }}
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" /> Continuar contando
          </Button>
          <Button type="button" disabled={saving || !choice} onClick={() => void submit()}>
            {saving ? 'Registrando...' : action}
          </Button>
        </DialogFooter>
        {confirmDiscard ? (
          <p className="flex items-center justify-center gap-2 text-xs">
            Apagar este tempo?
            <Button type="button" size="xs" variant="destructive" onClick={onDiscard}>Sim</Button>
            <Button type="button" size="xs" variant="ghost" onClick={() => setConfirmDiscard(false)}>Não</Button>
          </p>
        ) : (
          <button type="button" onClick={() => setConfirmDiscard(true)} className="cursor-pointer justify-self-center text-xs text-muted-foreground underline">
            Descartar este tempo
          </button>
        )}
      </DialogContent>
    </Dialog>
  );
}
