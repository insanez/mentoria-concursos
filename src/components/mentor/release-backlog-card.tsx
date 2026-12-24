import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ChevronDown, ListChecks, Zap } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { formatDateBr } from '@/lib/domain';
import { readyToRelease } from '@/lib/mentor-tools';
import { mentorToolsApi, type ReleaseReadyResult } from '@/lib/mentor-tools-api';
import type { ReleaseBacklogTask, ReleaseBacklogWeek, StudentReleaseBacklog } from '@/lib/plan-types';
import { plansApi } from '@/lib/plans-api';
import { cn } from '@/lib/utils';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const taskLabel = (t: ReleaseBacklogTask) => [t.discipline_name, t.topic].filter(Boolean).join(' · ') || 'Bloco';
const ratio = (done: number, total: number) => (total > 0 ? done / total : 0);
const pct = (v: number) => `${Math.round(v * 100)}%`;
const fmt = (n: number) => n.toLocaleString('pt-BR');

/** Meta fechada em que só sobraram blocos ignorados: não há o que liberar. */
const nothingLeft = (w: ReleaseBacklogWeek) => w.ignored > 0 && w.hidden.length === 0 && w.no_caderno.length === 0;

/** Quantas coisas faltam liberar no aluno: metas fechadas + blocos ocultos + blocos sem caderno. */
const pendingCount = (s: StudentReleaseBacklog) =>
  s.weeks.reduce((n, w) => n + (w.released || nothingLeft(w) ? 0 : 1) + (w.released ? w.hidden.length : 0) + w.no_caderno.length, 0);
const rank = (s: StudentReleaseBacklog) => (s.open_tasks === 0 ? 0 : pendingCount(s) > 0 ? 1 : 2);

/**
 * "Progresso e liberações": uma linha por aluno com plano ativo (meta atual e situação);
 * ao abrir, a meta atual e as duas próximas lado a lado, com o progresso do que ele vê e o
 * que ainda falta liberar (meta fechada, blocos ocultos, blocos sem caderno).
 */
export function ReleaseBacklogCard({
  onOpenStudent,
  onChanged,
}: {
  onOpenStudent: (studentId: string) => void;
  /** Avisa a tela quando algo foi liberado (a fila "Precisa de você" recarrega). */
  onChanged?: () => void;
}) {
  const [data, setData] = useState<StudentReleaseBacklog[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [confirmAll, setConfirmAll] = useState(false);
  const [result, setResult] = useState<ReleaseReadyResult | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await plansApi.releaseBacklog());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível carregar.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
      await load();
      onChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível liberar.');
    } finally {
      setBusy(null);
    }
  };

  /** Libera de uma vez o que já tem caderno (de todos os alunos ou de um só). */
  const releaseReady = async (assignmentId?: string) => {
    setConfirmAll(false);
    setResult(null);
    await act(assignmentId ? `ready:${assignmentId}` : 'ready:all', async () => {
      setResult(await mentorToolsApi.releaseReady(assignmentId));
    });
  };

  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  if (!data && !error) return null;
  const students = [...(data ?? [])].sort(
    (a, b) => rank(a) - rank(b) || a.student_name.localeCompare(b.student_name, 'pt-BR'),
  );
  const stuck = students.filter((s) => rank(s) === 0).length;
  const pending = students.filter((s) => rank(s) === 1).length;
  const ok = students.length - stuck - pending;
  const readyCount = students.reduce((n, s) => n + readyToRelease(s).taskIds.length, 0);
  const readyStudents = students.filter((s) => readyToRelease(s).taskIds.length > 0).length;

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="text-sm flex items-center gap-1.5">
              <ListChecks className="h-4 w-4" />
              Progresso e liberações
            </CardTitle>
            <CardDescription>Clique no aluno para ver a meta atual e as duas próximas.</CardDescription>
          </div>
          {students.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {stuck > 0 ? <Badge variant="danger">{stuck} sem tarefa aberta</Badge> : null}
              {pending > 0 ? <Badge variant="warning">{pending} com pendências</Badge> : null}
              {ok > 0 ? <Badge variant="success">{ok} em dia</Badge> : null}
            </div>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="space-y-2">
        {readyCount > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-xs">
            <span>
              <strong>{plural(readyCount, 'bloco pronto', 'blocos prontos')}</strong> para liberar (já com caderno) em{' '}
              {plural(readyStudents, 'aluno', 'alunos')}.
            </span>
            {confirmAll ? (
              <span className="flex items-center gap-1.5">
                <span className="text-muted-foreground">Liberar tudo agora?</span>
                <Button size="sm" disabled={busy !== null} onClick={() => void releaseReady()}>
                  Confirmar
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmAll(false)}>
                  Cancelar
                </Button>
              </span>
            ) : (
              <Button size="sm" disabled={busy !== null} onClick={() => setConfirmAll(true)}>
                <Zap className="h-3.5 w-3.5" />
                {busy === 'ready:all' ? 'Liberando...' : 'Liberar o que está pronto'}
              </Button>
            )}
          </div>
        ) : null}
        {result ? <ReleaseResult result={result} onClose={() => setResult(null)} /> : null}
        {error ? <p className="text-xs text-rose-600">{error}</p> : null}
        {data && students.length === 0 ? <p className="text-xs text-muted-foreground">Nenhum aluno com plano ativo.</p> : null}
        {students.length > 0 ? (
          <div className="hidden lg:grid grid-cols-[minmax(0,1.3fr)_minmax(0,2fr)_10rem_1.5rem] gap-3 px-3 text-[11px] uppercase tracking-wide text-muted-foreground">
            <span>Aluno</span>
            <span>Meta atual</span>
            <span>Situação</span>
            <span />
          </div>
        ) : null}
        {students.map((s) => (
          <StudentRow
            key={s.assignment_id}
            s={s}
            expanded={open.has(s.assignment_id)}
            onToggle={() => toggle(s.assignment_id)}
            busy={busy}
            onOpenPlan={() => onOpenStudent(s.student_id)}
            onReleaseWeek={(w) => act(w.id, () => plansApi.setWeekReleased(w.id, true, true))}
            onReleaseTask={(t) => act(t.id, () => plansApi.setTaskReleased(t.id, true))}
            onIgnore={(key, ids) => act(key, async () => void (await plansApi.setTasksIgnored(ids, true)))}
            onReleaseReady={() => void releaseReady(s.assignment_id)}
          />
        ))}
      </CardContent>
    </Card>
  );
}

function StatusBadge({ s }: { s: StudentReleaseBacklog }) {
  if (s.open_tasks === 0) return <Badge variant="danger">Sem tarefa aberta</Badge>;
  const n = pendingCount(s);
  if (n > 0) return <Badge variant="warning">{plural(n, 'pendência', 'pendências')}</Badge>;
  return <Badge variant="success">Tudo liberado</Badge>;
}

function StudentRow({
  s,
  expanded,
  onToggle,
  busy,
  onOpenPlan,
  onReleaseWeek,
  onReleaseTask,
  onIgnore,
  onReleaseReady,
}: {
  s: StudentReleaseBacklog;
  expanded: boolean;
  onToggle: () => void;
  busy: string | null;
  onOpenPlan: () => void;
  onReleaseWeek: (w: ReleaseBacklogWeek) => void;
  onReleaseTask: (t: ReleaseBacklogTask) => void;
  onIgnore: (key: string, taskIds: string[]) => void;
  onReleaseReady: () => void;
}) {
  const current = s.weeks.find((w) => w.number === s.current_week);
  const ready = readyToRelease(s).taskIds.length;
  const p = current?.progress;
  const share = p ? ratio(p.questions_done, p.questions_target) : 0;
  return (
    <div className={cn('min-w-0 rounded-md border border-border', expanded && 'bg-muted/30')}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="grid w-full grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1.3fr)_minmax(0,2fr)_10rem_1.5rem] items-center gap-x-3 gap-y-1.5 px-3 py-2 text-left hover:bg-accent/50 rounded-md"
      >
        <span className="min-w-0">
          <span className="block text-sm font-medium truncate">{s.student_name}</span>
          <span className="block text-[11px] text-muted-foreground truncate">{s.plan_name}</span>
        </span>
        <span className="col-span-2 lg:col-span-1 order-last lg:order-none min-w-0 text-xs">
          {current && p && p.blocks_total > 0 ? (
            <span className="flex items-center gap-2">
              <span className="shrink-0 font-medium">Meta {current.number}</span>
              <Progress value={share * 100} className="h-1.5 flex-1" aria-label={`Progresso da meta ${current.number}`} />
              <span className="shrink-0 text-muted-foreground">
                <strong className="text-foreground">{pct(share)}</strong> · {p.blocks_done}/{p.blocks_total} blocos
              </span>
            </span>
          ) : (
            <span className="text-muted-foreground">
              {s.current_week ? `Meta ${s.current_week}: nada visível ainda` : 'Nenhuma meta liberada'}
            </span>
          )}
        </span>
        <span className="flex items-center gap-2 justify-self-end lg:justify-self-start">
          <StatusBadge s={s} />
          <ChevronDown className={cn('h-4 w-4 text-muted-foreground transition-transform lg:hidden', expanded && 'rotate-180')} />
        </span>
        <ChevronDown className={cn('hidden lg:block h-4 w-4 text-muted-foreground transition-transform', expanded && 'rotate-180')} />
      </button>

      {expanded ? (
        <div className="border-t border-border p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              {s.open_tasks === 0
                ? 'O aluno não tem nenhum bloco aberto para fazer agora.'
                : `${plural(s.open_tasks, 'bloco aberto', 'blocos abertos')} para o aluno agora.`}
            </span>
            <span className="flex flex-wrap gap-1.5">
              {ready > 0 ? (
                <Button size="sm" disabled={busy !== null} onClick={onReleaseReady}>
                  <Zap className="h-3.5 w-3.5" />
                  {busy === `ready:${s.assignment_id}` ? 'Liberando...' : `Liberar ${plural(ready, 'bloco pronto', 'blocos prontos')}`}
                </Button>
              ) : null}
              <Button size="sm" variant="outline" onClick={onOpenPlan}>
                Abrir plano do aluno
              </Button>
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            {s.weeks.map((w) => (
              <WeekCard
                key={w.id}
                week={w}
                isCurrent={w.number === s.current_week}
                busy={busy}
                onReleaseWeek={() => onReleaseWeek(w)}
                onReleaseTask={onReleaseTask}
                onIgnore={onIgnore}
              />
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function WeekCard({
  week: w,
  isCurrent,
  busy,
  onReleaseWeek,
  onReleaseTask,
  onIgnore,
}: {
  week: ReleaseBacklogWeek;
  isCurrent: boolean;
  busy: string | null;
  onReleaseWeek: () => void;
  onReleaseTask: (t: ReleaseBacklogTask) => void;
  onIgnore: (key: string, taskIds: string[]) => void;
}) {
  const p = w.progress;
  const withoutCaderno = [...w.no_caderno, ...w.hidden.filter((t) => !t.ready)].map((t) => t.id);
  const ignoreButton = (t: ReleaseBacklogTask) => (
    <Button
      size="sm"
      variant="ghost"
      className="h-6 shrink-0 px-1.5 text-[11px] text-muted-foreground"
      disabled={busy !== null}
      aria-label={`Ignorar: ${taskLabel(t)}`}
      onClick={() => onIgnore(`ignore:${t.id}`, [t.id])}
    >
      {busy === `ignore:${t.id}` ? '...' : 'Ignorar'}
    </Button>
  );
  const share = ratio(p.questions_done, p.questions_target);
  const canRelease = (!w.released && !nothingLeft(w)) || w.hidden.length > 0;
  const finished = p.blocks_total > 0 && p.blocks_done === p.blocks_total && canRelease === false && w.no_caderno.length === 0;
  return (
    <div className="flex min-w-0 flex-col rounded-md border border-border bg-card p-2.5 text-xs">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <strong className="text-sm">Meta {w.number}</strong>
        <span className="text-[11px] text-muted-foreground">
          {isCurrent ? 'Atual · ' : ''}
          {formatDateBr(w.start_date)} a {formatDateBr(w.end_date)}
        </span>
      </div>

      <div className="mt-1.5 flex flex-wrap gap-1">
        {!w.released && !nothingLeft(w) ? <Badge variant="warning">Meta não liberada</Badge> : null}
        {w.released && w.hidden.length > 0 ? (
          <Badge variant="warning">{plural(w.hidden.length, 'bloco oculto', 'blocos ocultos')}</Badge>
        ) : null}
        {w.no_caderno.length > 0 ? <Badge variant="danger">{w.no_caderno.length} sem caderno</Badge> : null}
        {w.ignored > 0 ? <Badge variant="muted">{plural(w.ignored, 'ignorado', 'ignorados')}</Badge> : null}
        {w.released && !canRelease && w.no_caderno.length === 0 ? (
          <Badge variant="success">{finished ? 'Concluída' : 'Tudo liberado'}</Badge>
        ) : null}
      </div>

      {p.blocks_total > 0 ? (
        <div className="mt-2 space-y-1">
          <div className="flex items-center gap-2">
            <Progress value={share * 100} className="h-1.5 flex-1" aria-label={`Progresso da meta ${w.number}`} />
            <strong>{pct(share)}</strong>
          </div>
          <p className="text-[11px] text-muted-foreground">
            {p.blocks_done} de {p.blocks_total} blocos · {fmt(p.questions_done)} de {fmt(p.questions_target)} questões
          </p>
        </div>
      ) : (
        <p className="mt-2 text-[11px] text-muted-foreground">O aluno ainda não vê nenhum bloco desta meta.</p>
      )}

      <div className="mt-2 flex-1 space-y-2">
        <TaskGroup title="Em andamento" count={w.open.length}>
          {w.open.map((t) => (
            <li key={t.id} className="min-w-0 space-y-0.5">
              <span className="block truncate" title={taskLabel(t)}>
                {taskLabel(t)}
              </span>
              <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Progress value={ratio(t.done, t.target) * 100} className="h-1 flex-1" />
                {t.done}/{t.target}
              </span>
            </li>
          ))}
        </TaskGroup>
        <TaskGroup title="Sem caderno" count={w.no_caderno.length} tone="text-rose-600">
          {w.no_caderno.map((t) => (
            <li key={t.id} className="flex min-w-0 items-center justify-between gap-1">
              <span className="min-w-0 truncate" title={taskLabel(t)}>
                {taskLabel(t)}
              </span>
              {ignoreButton(t)}
            </li>
          ))}
        </TaskGroup>
        <TaskGroup title="Ocultos" count={w.released ? w.hidden.length : 0} tone="text-amber-700 dark:text-amber-400">
          {w.hidden.map((t) => (
            <li key={t.id} className="flex min-w-0 items-center justify-between gap-1">
              <span className="min-w-0 truncate text-muted-foreground" title={taskLabel(t)}>
                {taskLabel(t)}
              </span>
              <span className="flex shrink-0">
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6 shrink-0 px-1.5 text-[11px]"
                  disabled={busy !== null}
                  onClick={() => onReleaseTask(t)}
                >
                  {busy === t.id ? '...' : 'Liberar'}
                </Button>
                {ignoreButton(t)}
              </span>
            </li>
          ))}
        </TaskGroup>
      </div>

      {withoutCaderno.length > 0 ? (
        <Button
          size="sm"
          variant="outline"
          className="mt-2 w-full"
          title="Tira da conta desta meta os blocos sem caderno. Para reativar, abra o plano do aluno."
          disabled={busy !== null}
          onClick={() => onIgnore(`ignore:${w.id}`, withoutCaderno)}
        >
          {busy === `ignore:${w.id}` ? 'Ignorando...' : `Ignorar ${withoutCaderno.length} sem caderno`}
        </Button>
      ) : null}
      {canRelease ? (
        <Button size="sm" className="mt-2 w-full" disabled={busy !== null} onClick={onReleaseWeek}>
          {busy === w.id ? 'Liberando...' : w.released ? 'Liberar o resto da meta' : 'Liberar meta inteira'}
        </Button>
      ) : null}
    </div>
  );
}

function TaskGroup({
  title,
  count,
  tone,
  children,
}: {
  title: string;
  count: number;
  tone?: string;
  children: ReactNode;
}) {
  if (count === 0) return null;
  return (
    <details className="group min-w-0">
      <summary className={cn('cursor-pointer select-none font-medium', tone)}>
        {title} ({count})
      </summary>
      <ul className="mt-1 max-h-40 space-y-1 overflow-y-auto pl-2">{children}</ul>
    </details>
  );
}

/** Resultado do "Liberar o que está pronto": o que foi liberado e o que ficou esperando caderno. */
function ReleaseResult({ result, onClose }: { result: ReleaseReadyResult; onClose: () => void }) {
  const waiting = result.waiting.reduce((n, w) => n + w.items.length, 0);
  return (
    <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/60 dark:text-emerald-200">
      <div className="flex items-start justify-between gap-2">
        <p>
          {result.tasks > 0
            ? `Liberados ${plural(result.tasks, 'bloco', 'blocos')}${result.weeks > 0 ? ` e ${plural(result.weeks, 'meta', 'metas')}` : ''} de ${plural(result.students, 'aluno', 'alunos')}.`
            : 'Nada novo para liberar.'}
          {waiting > 0 ? ` ${plural(waiting, 'bloco ficou', 'blocos ficaram')} de fora por estar sem caderno.` : ''}
        </p>
        <button type="button" className="shrink-0 underline" onClick={onClose}>
          Fechar
        </button>
      </div>
      {waiting > 0 ? (
        <details className="mt-1">
          <summary className="cursor-pointer select-none font-medium">Ver os blocos sem caderno</summary>
          <ul className="mt-1 max-h-48 space-y-1 overflow-y-auto pl-2">
            {result.waiting.map((w) => (
              <li key={w.student_id}>
                <strong>{w.student_name}</strong>:{' '}
                {w.items
                  .map((i) => `M${i.week} ${[i.discipline_name, i.topic].filter(Boolean).join(' · ')}`)
                  .join('; ')}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
