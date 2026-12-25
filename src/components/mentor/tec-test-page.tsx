import { useMemo, useRef, useState } from 'react';
import { ExternalLink, Plus, X } from 'lucide-react';
import { SessionDialog } from '@/components/plans/plan-dialogs';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useMentoria } from '@/lib/mentoria-context';
import { computeTaskStats, isIgnored } from '@/lib/plan-calc';
import type { PlanDetail, PlanTask } from '@/lib/plan-types';
import { plansApi } from '@/lib/plans-api';
import { tecEmbedUrl, tecLink } from '@/lib/tec-score';
import { useActivePlan } from '@/lib/use-active-plan';
import { useTecCapture } from '@/lib/use-tec-capture';

interface TecTaskRow {
  id: string;
  task: PlanTask;
  url: string;
  label: string;
  weekNumber: number;
  topic: string;
  done: number;
}

/** Blocos do plano do aluno com caderno do TEC, na ordem das metas. */
function tecTasks(detail: PlanDetail): TecTaskRow[] {
  const stats = computeTaskStats(detail.tasks, detail.sessions);
  const weeks = new Map(detail.weeks.map((w) => [w.id, w.number]));
  const blocks = new Map(detail.blocks.map((b) => [b.id, b]));
  const rows: TecTaskRow[] = [];
  for (const task of detail.tasks) {
    if (isIgnored(task, stats)) continue;
    const block = task.block_id ? blocks.get(task.block_id) : undefined;
    const links = task.links.filter((link) => tecLink(link.url));
    for (const [index, link] of links.entries()) {
      rows.push({
        id: task.id + ':' + index,
        task,
        url: link.url,
        label: link.title || 'Caderno TEC',
        weekNumber: weeks.get(task.week_id) ?? 0,
        topic: task.title && block ? `${task.title} · ${block.topic}` : (block?.topic ?? task.title ?? ''),
        done: stats.get(task.id)?.done ?? 0,
      });
    }
  }
  return rows.sort((a, b) => a.weekNumber - b.weekNumber || a.task.position - b.task.position);
}

interface WorkbookSelection {
  row: TecTaskRow | null;
  source: string | null;
}

export function TecTestPage() {
  const { activeStudent, activeStudentId } = useMentoria();
  const { detail, loading, error, reload } = useActivePlan(activeStudentId, true);
  const currentPlan = detail?.assignment.student_id === activeStudentId ? detail : null;
  return (
    <TecWorkbooks
      key={activeStudentId ?? 'no-student'}
      studentName={activeStudent?.full_name}
      detail={currentPlan}
      loading={loading}
      error={error}
      reload={reload}
    />
  );
}

function TecWorkbooks({ studentName, detail, loading, error, reload }: {
  studentName?: string;
  detail: PlanDetail | null;
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
}) {
  const rows = useMemo(() => (detail ? tecTasks(detail) : []), [detail]);
  const [selection, setSelection] = useState<WorkbookSelection | null>(null);

  function select(row: TecTaskRow | null) {
    setSelection({ row, source: row ? tecEmbedUrl(row.url) : null });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <div className="space-y-4">
      {selection ? (
        <WorkbookTest
          key={selection.row?.id ?? 'standalone'}
          initial={selection}
          today={detail?.today}
          close={() => setSelection(null)}
          onSaved={async () => {
            setSelection(null);
            await reload();
          }}
        />
      ) : null}

      <div className="space-y-3 rounded-lg border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Blocos com caderno TEC {studentName ? '· ' + studentName : ''}</h3>
          <Button type="button" size="sm" variant="outline" onClick={() => select(null)}>Testar outro caderno</Button>
        </div>
        {loading ? <p className="text-xs text-muted-foreground">Carregando o plano…</p> : null}
        {error ? <p role="alert" className="text-xs text-rose-600">{error}</p> : null}
        {!loading && !error && !detail ? <p className="text-xs text-muted-foreground">Este aluno não tem plano.</p> : null}
        {detail && rows.length === 0 ? <p className="text-xs text-muted-foreground">Nenhum bloco deste plano tem link do TEC.</p> : null}
        {rows.length ? (
          <ul className="divide-y divide-border">
            {rows.map((row) => (
              <li key={row.id} className="flex items-center gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-sm">
                    <Badge variant="warning">Meta {row.weekNumber}</Badge>
                    <span className="font-medium">{row.task.discipline_name ?? row.label}</span>
                    {!row.task.released ? <Badge variant="muted">oculto para o aluno</Badge> : null}
                  </div>
                  <p className="truncate text-xs text-muted-foreground" title={row.topic}>
                    {row.topic} · {row.label} · {row.done}/{row.task.question_target} questões
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={() => select(row)}>Testar caderno</Button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

function WorkbookTest({ initial, today, close, onSaved }: {
  initial: WorkbookSelection;
  today?: string;
  close: () => void;
  onSaved: () => Promise<void>;
}) {
  const { row } = initial;
  const [source, setSource] = useState(initial.source);
  const [link, setLink] = useState('');
  const [linkError, setLinkError] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [prefill, setPrefill] = useState<{ correct: number; wrong: number; notes: string } | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const capture = useTecCapture();
  const external = tecLink(row?.url ?? '')?.href ?? source;

  function register() {
    capture.stop();
    setPrefill(capture.count.total > 0 ? {
      correct: capture.count.correct,
      wrong: capture.count.wrong,
      notes: 'Caderno TEC',
    } : null);
    setLogOpen(true);
  }

  return (
    <section className="rounded-lg border border-border bg-card">
      <div className="space-y-3 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">{row ? row.topic || row.label : 'Caderno TEC de teste'}</h2>
          <div className="flex flex-wrap items-center gap-2">
            {external ? (
              <Button asChild size="sm" variant="outline">
                <a href={external} target="_blank" rel="noopener noreferrer"><ExternalLink /> Abrir no TEC</a>
              </Button>
            ) : null}
            <Button size="icon" variant="ghost" onClick={close} aria-label="Fechar o caderno"><X /></Button>
          </div>
        </div>

        {source ? (
          <>
            <p className="text-xs text-muted-foreground">
              Compartilhe esta aba no Chrome ou Edge do computador e aguarde o placar inicial antes de responder.
              A leitura acontece no navegador. As imagens não são salvas nem enviadas.
            </p>
            <div className="flex flex-wrap items-center gap-3" aria-label="Placar da sessão">
              <span className="text-sm tabular-nums">Acertos <strong>{capture.count.correct}</strong></span>
              <span className="text-sm tabular-nums">Erros <strong>{capture.count.wrong}</strong></span>
              <span className="text-sm tabular-nums">Resolvidas <strong>{capture.count.total}</strong></span>
              {capture.active ? (
                <Button size="sm" variant="outline" onClick={() => capture.stop()}>Encerrar contagem</Button>
              ) : (
                <Button size="sm" onClick={() => { if (frame.current) void capture.start(frame.current); }}>
                  {capture.count.total ? 'Iniciar nova contagem' : 'Iniciar contagem'}
                </Button>
              )}
            </div>
            <p role="status" className="text-xs text-muted-foreground">{capture.status}</p>
            {capture.needsReview ? <p className="text-xs text-amber-700 dark:text-amber-400">Confira o placar antes de salvar.</p> : null}
          </>
        ) : (
          <form className="space-y-2" onSubmit={(event) => {
            event.preventDefault();
            const embed = tecEmbedUrl(link);
            setLinkError(!embed);
            if (embed) setSource(embed);
          }}>
            <label htmlFor="tec-embed" className="block text-xs text-muted-foreground">
              Cole o link do caderno, o link de compartilhamento ou o código para incorporar do TEC.
            </label>
            <div className="flex flex-wrap gap-2">
              <Input id="tec-embed" value={link} onChange={(event) => setLink(event.target.value)}
                placeholder="Link ou código do caderno" className="min-w-48 flex-1" />
              <Button type="submit" size="sm">Abrir caderno no quadro</Button>
            </div>
            {linkError ? <p role="alert" className="text-xs text-rose-600">Use o endereço de um caderno, o link de compartilhamento ou o iframe oficial do TEC.</p> : null}
          </form>
        )}

        {row && today ? (
          <Button type="button" size="sm" variant="outline" onClick={register}>
            <Plus /> Registrar sessão pelo aluno
          </Button>
        ) : null}
      </div>
      {source ? (
        <iframe
          ref={frame}
          src={source}
          title="Caderno oficial do TEC Concursos"
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
          className="block h-[75vh] min-h-[460px] w-full rounded-b-lg border-t border-border bg-white"
        />
      ) : null}
      {row && today ? (
        <SessionDialog
          open={logOpen}
          onOpenChange={setLogOpen}
          task={row.task}
          topic={row.topic}
          today={today}
          prefill={prefill}
          onSave={async (input) => {
            await plansApi.createSession({ task_id: row.task.id, ...input });
            await onSaved();
          }}
        />
      ) : null}
    </section>
  );
}
