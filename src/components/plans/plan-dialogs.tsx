import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { PlanBlock, PlanSession, PlanTask, PlanWeek } from '@/lib/plan-types';
import type { ResourceLink } from '@/types/database';
import { linksToText, selectClass, textToLinks } from './plan-form-utils';

const toInt = (v: string) => (v.trim() === '' ? 0 : Number(v));

function useAsyncSubmit(onOpenChange: (open: boolean) => void) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (fn: () => Promise<void>) => {
    setSaving(true);
    setError(null);
    try {
      await fn();
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };
  return { saving, error, setError, submit };
}

function FormError({ error }: { error: string | null }) {
  return error ? <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p> : null;
}

// ---------------------------------------------------------------------------

export function SessionDialog({
  open,
  onOpenChange,
  task,
  topic,
  today,
  bankDone = 0,
  session = null,
  prefill = null,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task: PlanTask | null;
  topic: string;
  today: string;
  /** Sessão já registrada: o diálogo abre preenchido para corrigir. */
  session?: PlanSession | null;
  /** Questões deste bloco resolvidas no banco do app (já contam aqui). */
  bankDone?: number;
  /** Sessão nova já preenchida (ex.: acertos e erros contados no espelho do TEC). */
  prefill?: { correct: number; wrong: number; notes?: string } | null;
  onSave: (input: {
    correct: number;
    wrong: number;
    blank: number;
    session_date: string;
    notes: string | null;
    duration_minutes: number | null;
  }) => Promise<void>;
}) {
  const [correct, setCorrect] = useState('');
  const [hours, setHours] = useState('');
  const [minutes, setMinutes] = useState('');
  const [wrong, setWrong] = useState('');
  const [blank, setBlank] = useState('');
  const [sessionDate, setSessionDate] = useState(today);
  const [notes, setNotes] = useState('');
  const { saving, error, setError, submit } = useAsyncSubmit(onOpenChange);

  useEffect(() => {
    if (!open) return;
    const str = (n: number | null | undefined) => (n ? String(n) : '');
    setCorrect(session ? String(session.correct) : prefill ? String(prefill.correct) : '');
    setWrong(session ? String(session.wrong) : prefill ? String(prefill.wrong) : '');
    setBlank(str(session?.blank));
    setHours(session?.duration_minutes ? String(Math.floor(session.duration_minutes / 60)) : '');
    setMinutes(session?.duration_minutes ? String(session.duration_minutes % 60) : '');
    setNotes(session?.notes ?? prefill?.notes ?? '');
    setSessionDate(session?.session_date ?? today);
    setError(null);
  }, [open, today, session, prefill, setError]);

  const values = [correct, wrong, blank].map(toInt);
  const valid = values.every((n) => Number.isInteger(n) && n >= 0);
  const resolved = valid ? values[0] + values[1] + values[2] : 0;
  const pct = resolved > 0 ? Math.round((values[0] / resolved) * 100) : null;
  const [h, m] = [hours, minutes].map(toInt);
  const timeValid = Number.isInteger(h) && Number.isInteger(m) && h >= 0 && m >= 0 && h * 60 + m <= 1440;
  const duration = timeValid && h * 60 + m > 0 ? h * 60 + m : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{session ? 'Editar sessão' : 'Registrar sessão'}</DialogTitle>
          <DialogDescription>
            {task?.discipline_name ? `${task.discipline_name} · ` : ''}
            {topic}
          </DialogDescription>
        </DialogHeader>
        {bankDone > 0 ? (
          <p role="note" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
            {bankDone === 1 ? 'Você já resolveu 1 questão' : `Você já resolveu ${bankDone} questões`} deste bloco no banco de
            questões, e elas já contam aqui. Registre só as que fez fora do app.
          </p>
        ) : null}
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid || resolved === 0) {
              setError('Informe números inteiros, com pelo menos uma questão.');
              return;
            }
            if (!timeValid) {
              setError('Tempo inválido: use horas e minutos inteiros, até 24 horas.');
              return;
            }
            void submit(() =>
              onSave({
                correct: values[0],
                wrong: values[1],
                blank: values[2],
                session_date: sessionDate,
                notes: notes.trim() || null,
                duration_minutes: duration,
              }),
            );
          }}
        >
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1">
              <Label htmlFor="ps-correct">Acertos</Label>
              <Input id="ps-correct" inputMode="numeric" value={correct} onChange={(e) => setCorrect(e.target.value)} autoFocus />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ps-wrong">Erros</Label>
              <Input id="ps-wrong" inputMode="numeric" value={wrong} onChange={(e) => setWrong(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ps-blank">Em branco</Label>
              <Input id="ps-blank" inputMode="numeric" value={blank} onChange={(e) => setBlank(e.target.value)} />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Resolvidas: <strong>{resolved}</strong>
            {pct !== null ? ` · aproveitamento ${pct}%` : ''}
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="ps-date">Data</Label>
              <Input id="ps-date" type="date" value={sessionDate} onChange={(e) => setSessionDate(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ps-hours">Tempo que levou</Label>
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Input
                  id="ps-hours"
                  className="w-16"
                  inputMode="numeric"
                  placeholder="0"
                  aria-label="Horas"
                  value={hours}
                  onChange={(e) => setHours(e.target.value)}
                />
                h
                <Input
                  className="w-16"
                  inputMode="numeric"
                  placeholder="0"
                  aria-label="Minutos"
                  value={minutes}
                  onChange={(e) => setMinutes(e.target.value)}
                />
                min
              </div>
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="ps-notes">Observações (opcional)</Label>
            <Textarea id="ps-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <FormError error={error} />
          <DialogFooter>
            <Button type="submit" disabled={saving}>
              {saving ? 'Salvando...' : session ? 'Salvar alterações' : 'Salvar sessão'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------

export function TaskEditDialog({
  open,
  onOpenChange,
  task,
  blocks,
  weeks,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task: PlanTask | null;
  blocks: PlanBlock[];
  weeks: PlanWeek[];
  onSave: (patch: {
    question_target: number;
    block_id?: string | null;
    cycle?: number | null;
    week_id: string;
    links: ResourceLink[];
    instructions: string | null;
    title?: string | null;
    question_bank: boolean;
  }) => Promise<void>;
}) {
  const [target, setTarget] = useState('');
  const [questionBank, setQuestionBank] = useState(false);
  const [blockId, setBlockId] = useState('');
  const [cycle, setCycle] = useState('');
  const [weekId, setWeekId] = useState('');
  const [links, setLinks] = useState('');
  const [instructions, setInstructions] = useState('');
  const [title, setTitle] = useState('');
  const { saving, error, setError, submit } = useAsyncSubmit(onOpenChange);

  useEffect(() => {
    if (!open || !task) return;
    setTarget(String(task.question_target));
    setBlockId(task.block_id ?? '');
    setCycle(task.cycle ? String(task.cycle) : '');
    setWeekId(task.week_id);
    setLinks(linksToText(task.links));
    setInstructions(task.instructions ?? '');
    setTitle(task.title ?? '');
    setQuestionBank(Boolean(task.question_bank));
    setError(null);
  }, [open, task, setError]);

  if (!task) return null;
  const isBase = task.kind === 'base';
  const options = isBase ? blocks.filter((b) => b.discipline_id === task.discipline_id) : blocks;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Editar tarefa</DialogTitle>
          <DialogDescription>
            {task.discipline_name ?? (task.kind === 'review' ? 'Revisão' : 'Complemento')}. As mudanças valem só para este aluno.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const n = toInt(target);
            if (!Number.isInteger(n) || n < 0) {
              setError('Quantidade inválida.');
              return;
            }
            void submit(() =>
              onSave({
                question_target: n,
                week_id: weekId,
                links: textToLinks(links),
                instructions: instructions.trim() || null,
                question_bank: questionBank,
                ...(isBase
                  ? { block_id: blockId, cycle: cycle ? Number(cycle) : 1 }
                  : { title: title.trim() || null, block_id: blockId || null }),
              }),
            );
          }}
        >
          {!isBase ? (
            <div className="space-y-1">
              <Label htmlFor="te-title">Título</Label>
              <Input id="te-title" value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label htmlFor="te-target">Questões</Label>
              <Input id="te-target" inputMode="numeric" value={target} onChange={(e) => setTarget(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="te-week">Meta</Label>
              <select id="te-week" className={selectClass} value={weekId} onChange={(e) => setWeekId(e.target.value)}>
                {weeks.map((w) => (
                  <option key={w.id} value={w.id}>
                    Meta {w.number}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <div className="space-y-1">
              <Label htmlFor="te-block">Bloco</Label>
              <select id="te-block" className={selectClass} value={blockId} onChange={(e) => setBlockId(e.target.value)}>
                {!isBase ? <option value="">Sem bloco</option> : null}
                {options.map((b) => (
                  <option key={b.id} value={b.id}>
                    {isBase ? '' : `${b.discipline_name} · `}
                    {b.position}. {b.topic}
                  </option>
                ))}
              </select>
            </div>
            {isBase ? (
              <div className="space-y-1 w-20">
                <Label htmlFor="te-cycle">Volta</Label>
                <Input id="te-cycle" inputMode="numeric" value={cycle} onChange={(e) => setCycle(e.target.value)} />
              </div>
            ) : null}
          </div>
          <label className="flex items-start gap-2 rounded-md border border-border px-2.5 py-2 text-xs cursor-pointer">
            <Checkbox
              className="mt-0.5"
              checked={questionBank}
              onCheckedChange={(v) => setQuestionBank(v === true)}
              aria-label="Questões do banco do sistema"
            />
            <span>
              <span className="font-medium">Questões do banco do sistema</span>
              <span className="block text-muted-foreground">
                Vale como caderno. O aluno abre as questões deste assunto no app, já em "Não resolvidas", e cada resposta
                conta na meta do bloco. Ao marcar, vale também para este mesmo bloco nas outras metas.
              </span>
            </span>
          </label>
          <div className="space-y-1">
            <Label htmlFor="te-links">Links de cadernos (um por linha: Título | https://...)</Label>
            <Textarea id="te-links" rows={3} value={links} onChange={(e) => setLinks(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="te-instr">Instruções</Label>
            <Textarea id="te-instr" rows={3} value={instructions} onChange={(e) => setInstructions(e.target.value)} />
          </div>
          <FormError error={error} />
          <DialogFooter>
            <Button type="submit" disabled={saving}>
              {saving ? 'Salvando...' : 'Salvar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------

export function ManualTaskDialog({
  open,
  onOpenChange,
  week,
  blocks,
  baseTasks,
  blockLabel,
  onSave,
  initial,
  weeks,
  weekHint,
  heading,
  description,
  submitLabel,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  week: PlanWeek | null;
  blocks: PlanBlock[];
  baseTasks: PlanTask[];
  blockLabel: (t: PlanTask) => string;
  /** weekId vem preenchido quando o diálogo mostra a escolha de meta (`weeks`). */
  onSave: (
    input: {
      kind: 'review' | 'extra';
      title: string;
      question_target: number;
      block_id: string | null;
      replaces_task_id: string | null;
      links: ResourceLink[];
      instructions: string | null;
    },
    weekId?: string,
  ) => Promise<void>;
  /** Valores iniciais (ex.: revisão enviada pela tela de Desempenho). */
  initial?: {
    kind?: 'review' | 'extra';
    title?: string;
    question_target?: number;
    block_id?: string | null;
    /** Caderno já preenchido (ex.: o usado no bloco). */
    links?: ResourceLink[];
    /** Orientação já preenchida (ex.: revisão sugerida pelos erros). */
    instructions?: string | null;
  };
  /** Se vier, o mentor escolhe a meta; `week` é a meta já marcada. */
  weeks?: PlanWeek[];
  /** Observação ao lado do número da meta na lista (ex.: "atual"). */
  weekHint?: (w: PlanWeek) => string;
  heading?: string;
  description?: string;
  submitLabel?: string;
}) {
  const [kind, setKind] = useState<'review' | 'extra'>('review');
  const [weekId, setWeekId] = useState('');
  const [title, setTitle] = useState('');
  const [target, setTarget] = useState('');
  const [blockId, setBlockId] = useState('');
  const [replaces, setReplaces] = useState('');
  const [links, setLinks] = useState('');
  const [instructions, setInstructions] = useState('');
  const { saving, error, setError, submit } = useAsyncSubmit(onOpenChange);

  useEffect(() => {
    if (!open) return;
    setKind(initial?.kind ?? 'review');
    setWeekId(week?.id ?? '');
    setTitle(initial?.title ?? '');
    setTarget(initial?.question_target !== undefined ? String(initial.question_target) : '');
    setBlockId(initial?.block_id ?? '');
    setReplaces('');
    setLinks(initial?.links?.length ? linksToText(initial.links) : '');
    setInstructions(initial?.instructions ?? '');
    setError(null);
    // Só ao abrir: os valores iniciais não devem apagar o que o mentor já digitou.
  }, [open, setError]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{heading ?? 'Adicionar revisão ou complemento'}</DialogTitle>
          <DialogDescription>
            {description ?? (
              <>
                Meta {week?.number}. Não altera a sequência de blocos. Se escolher uma tarefa-base para substituir,
                as questões contam nela (uma única vez); caso contrário, contam à parte.
              </>
            )}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const n = toInt(target);
            if (!title.trim()) return setError('Informe um título.');
            if (!Number.isInteger(n) || n < 0) return setError('Quantidade inválida.');
            if (weeks && !weekId) return setError('Escolha a meta.');
            void submit(() =>
              onSave(
                {
                  kind,
                  title: title.trim(),
                  question_target: n,
                  block_id: blockId || null,
                  replaces_task_id: replaces || null,
                  links: textToLinks(links),
                  instructions: instructions.trim() || null,
                },
                weeks ? weekId : undefined,
              ),
            );
          }}
        >
          {weeks ? (
            <div className="space-y-1">
              <Label htmlFor="mt-week">Entra na meta</Label>
              <select id="mt-week" className={selectClass} value={weekId} onChange={(e) => setWeekId(e.target.value)}>
                {[...weeks]
                  .sort((a, b) => a.number - b.number)
                  .map((w) => {
                    const hint = weekHint?.(w);
                    return (
                      <option key={w.id} value={w.id}>
                        Meta {w.number}
                        {hint ? ` (${hint})` : ''}
                      </option>
                    );
                  })}
              </select>
            </div>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label htmlFor="mt-kind">Tipo</Label>
              <select id="mt-kind" className={selectClass} value={kind} onChange={(e) => setKind(e.target.value as 'review' | 'extra')}>
                <option value="review">Revisão</option>
                <option value="extra">Questões complementares</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="mt-target">Questões</Label>
              <Input id="mt-target" inputMode="numeric" value={target} onChange={(e) => setTarget(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="mt-title">Título</Label>
            <Input id="mt-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex.: Revisão de crase" />
          </div>
          {baseTasks.length > 0 ? (
            <div className="space-y-1">
              <Label htmlFor="mt-replaces">Substitui parte de uma tarefa-base?</Label>
              <select id="mt-replaces" className={selectClass} value={replaces} onChange={(e) => setReplaces(e.target.value)}>
                <option value="">Não, é adicional</option>
                {baseTasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.discipline_name} · {blockLabel(t)}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          {!replaces ? (
            <div className="space-y-1">
              <Label htmlFor="mt-block">Assunto (opcional)</Label>
              <select id="mt-block" className={selectClass} value={blockId} onChange={(e) => setBlockId(e.target.value)}>
                <option value="">Nenhum</option>
                {blocks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.discipline_name} · {b.position}. {b.topic}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div className="space-y-1">
            <Label htmlFor="mt-links">Links (um por linha: Título | https://...)</Label>
            <Textarea id="mt-links" rows={2} value={links} onChange={(e) => setLinks(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="mt-instr">Instruções</Label>
            <Textarea id="mt-instr" rows={2} value={instructions} onChange={(e) => setInstructions(e.target.value)} />
          </div>
          <FormError error={error} />
          <DialogFooter>
            <Button type="submit" disabled={saving}>
              {saving ? 'Salvando...' : (submitLabel ?? 'Adicionar')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------

export function WeekEditDialog({
  open,
  onOpenChange,
  week,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  week: PlanWeek | null;
  onSave: (patch: { start_date: string; end_date: string; essay_topic: string | null }) => Promise<void>;
}) {
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [essay, setEssay] = useState('');
  const { saving, error, setError, submit } = useAsyncSubmit(onOpenChange);

  useEffect(() => {
    if (!open || !week) return;
    setStart(week.start_date);
    setEnd(week.end_date);
    setEssay(week.essay_topic ?? '');
    setError(null);
  }, [open, week, setError]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Editar meta {week?.number}</DialogTitle>
          <DialogDescription>Prazo e tema da redação desta meta, só para este aluno.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(() => onSave({ start_date: start, end_date: end, essay_topic: essay.trim() || null }));
          }}
        >
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label htmlFor="we-start">Início</Label>
              <Input id="we-start" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="we-end">Fim</Label>
              <Input id="we-end" type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="we-essay">Tema da redação</Label>
            <Input id="we-essay" value={essay} onChange={(e) => setEssay(e.target.value)} />
          </div>
          <FormError error={error} />
          <DialogFooter>
            <Button type="submit" disabled={saving}>
              {saving ? 'Salvando...' : 'Salvar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
