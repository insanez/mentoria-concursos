import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, FlaskConical, Plus, RotateCcw, X } from 'lucide-react';
import { SessionDialog } from '@/components/plans/plan-dialogs';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useMentoria } from '@/lib/mentoria-context';
import { computeTaskStats } from '@/lib/plan-calc';
import type { PlanDetail, PlanTask } from '@/lib/plan-types';
import { plansApi } from '@/lib/plans-api';
import { TEC_CHANNEL, TEC_HOSTS, TEC_PREFIX, toProxyUrl } from '@/lib/tec-url';
import { useActivePlan } from '@/lib/use-active-plan';
import { cn } from '@/lib/utils';

interface TecRequest {
  at: string;
  method: string;
  url: string;
  status: number;
  correct: boolean | null;
  sample: string;
}

type TecMessage =
  | { type: 'page'; url: string }
  | { type: 'answer'; correct: boolean; url: string }
  | ({ type: 'request' } & Omit<TecRequest, 'at'>);

/** Link do TEC → caminho do espelho; aceita link completo ou caminho ("/questoes/cadernos/123"). */
function mirrorPath(link: string): string | null {
  const value = link.trim();
  if (!value) return `${TEC_PREFIX}/`;
  if (value.startsWith('/')) return toProxyUrl(value);
  try {
    const url = new URL(/^https?:/i.test(value) ? value : `https://${value}`);
    return TEC_HOSTS.includes(url.host) ? toProxyUrl(url.toString()) : null;
  } catch {
    return null;
  }
}

const isTecLink = (url: string) => mirrorPath(url) !== null && url.trim() !== '';

interface TecTaskRow {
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
    const link = task.links.find((l) => isTecLink(l.url));
    if (!link) continue;
    const block = task.block_id ? blocks.get(task.block_id) : undefined;
    rows.push({
      task,
      url: link.url,
      label: link.title || 'Caderno TEC',
      weekNumber: weeks.get(task.week_id) ?? 0,
      topic: task.title && block ? `${task.title} · ${block.topic}` : (block?.topic ?? task.title ?? ''),
      done: stats.get(task.id)?.done ?? 0,
    });
  }
  return rows.sort((a, b) => a.weekNumber - b.weekNumber || a.task.position - b.task.position);
}

/** Abre o espelho em outra aba. noopener: a aba do TEC não alcança esta janela da Mentoria. */
function openInNewTab(path: string) {
  window.open(path, '_blank', 'noopener');
}

/**
 * O quadro do TEC roda na mesma origem da Mentoria (pedido do Pedro: abrir dentro do site).
 * sandbox sem allow-top-navigation impede o TEC de tirar a página da Mentoria da tela; com
 * allow-same-origin o login do TEC funciona. Isso não isola o JS do TEC da Mentoria (é teste).
 */
const FRAME_SANDBOX =
  'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads';

/**
 * Ambiente de teste do espelho do TEC, só do mentor (worker/tec-proxy.ts): o mentor faz o papel do
 * aluno, abre o caderno TEC de um bloco do plano dele, e os acertos e erros contados no espelho
 * viram uma sessão lançada pelo mentor nesse bloco.
 */
export function TecTestPage() {
  const { activeStudent, activeStudentId } = useMentoria();
  const { detail, loading, error: planError, reload } = useActivePlan(activeStudentId, true);
  const rows = useMemo(() => (detail ? tecTasks(detail) : []), [detail]);

  const [running, setRunning] = useState<TecTaskRow | null>(null);
  const [right, setRight] = useState(0);
  const [wrong, setWrong] = useState(0);
  const [page, setPage] = useState<string | null>(null);
  const [requests, setRequests] = useState<TecRequest[]>([]);
  const [logOpen, setLogOpen] = useState(false);
  const [prefill, setPrefill] = useState<{ correct: number; wrong: number; notes: string } | null>(null);
  const [frameSrc, setFrameSrc] = useState<string | null>(null);
  const [link, setLink] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(TEC_CHANNEL);
    channel.onmessage = (event: MessageEvent<TecMessage>) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'page') setPage(String(msg.url));
      if (msg.type === 'answer') (msg.correct ? setRight : setWrong)((n) => n + 1);
      if (msg.type === 'request') {
        const row: TecRequest = {
          at: new Date().toLocaleTimeString('pt-BR'),
          method: String(msg.method),
          url: String(msg.url),
          status: Number(msg.status) || 0,
          correct: typeof msg.correct === 'boolean' ? msg.correct : null,
          sample: String(msg.sample ?? ''),
        };
        setRequests((list) => [row, ...list].slice(0, 30));
      }
    };
    return () => channel.close();
  }, []);

  const resetCount = () => {
    setRight(0);
    setWrong(0);
    setRequests([]);
  };

  const start = (row: TecTaskRow) => {
    const path = mirrorPath(row.url);
    if (!path) return;
    resetCount();
    setRunning(row);
    setFrameSrc(path);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openLink = () => {
    const path = mirrorPath(link);
    if (!path) {
      setLinkError('Cole um link do tecconcursos.com.br.');
      return;
    }
    setLinkError(null);
    setRunning(null);
    resetCount();
    setFrameSrc(path);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const register = () => {
    setPrefill({ correct: right, wrong, notes: 'Caderno TEC (espelho de teste)' });
    setLogOpen(true);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200">
        <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          Ambiente de teste, só do mentor. Você faz o papel do aluno: abre o caderno TEC de um bloco, resolve no quadro
          abaixo e registra a sessão no plano dele (fica como “lançada pelo mentor”). O login do TEC passa pelo servidor
          da Mentoria; use a sua conta de teste. Antes do primeiro caderno, clique em “Entrar no TEC” e faça o login no quadro.
        </span>
      </div>

      {frameSrc ? (
        <div className="rounded-lg border border-primary/40 bg-card">
          <div className="flex flex-wrap items-center gap-3 border-b border-border p-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs text-muted-foreground">
                {running ? `Resolvendo no TEC · Meta ${running.weekNumber}` : 'TEC pelo espelho'}
              </p>
              <p className="truncate text-sm font-medium" title={running?.topic}>
                {running ? `${running.task.discipline_name ?? 'Tarefa'} · ${running.topic}` : frameSrc}
              </p>
            </div>
            <div className="flex items-center gap-3 text-center">
              <div>
                <div className="text-lg font-semibold leading-tight text-emerald-600 tabular-nums">{right}</div>
                <div className="text-[11px] text-muted-foreground">Acertos</div>
              </div>
              <div>
                <div className="text-lg font-semibold leading-tight text-rose-600 tabular-nums">{wrong}</div>
                <div className="text-[11px] text-muted-foreground">Erros</div>
              </div>
              <div>
                <div className="text-lg font-semibold leading-tight tabular-nums">{right + wrong}</div>
                <div className="text-[11px] text-muted-foreground">Questões</div>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {running ? (
                <Button size="sm" onClick={register}>
                  <Plus className="h-3.5 w-3.5" /> Registrar sessão pelo aluno
                </Button>
              ) : null}
              <Button size="sm" variant="outline" onClick={resetCount} aria-label="Zerar contagem" title="Zerar contagem">
                <RotateCcw className="h-3.5 w-3.5" />
              </Button>
              <Button size="sm" variant="ghost" onClick={() => openInNewTab(frameSrc)} aria-label="Abrir em outra aba" title="Abrir em outra aba">
                <ExternalLink className="h-3.5 w-3.5" />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setFrameSrc(null);
                  setRunning(null);
                }}
                aria-label="Fechar o TEC"
                title="Fechar o TEC"
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
          <iframe
            key={frameSrc}
            src={frameSrc}
            title="TEC Concursos (espelho de teste)"
            sandbox={FRAME_SANDBOX}
            className="block h-[75vh] w-full rounded-b-lg bg-white"
          />
        </div>
      ) : null}

      <div className="rounded-lg border border-border bg-card p-4 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold">
            Blocos com caderno TEC {activeStudent ? `· ${activeStudent.full_name}` : ''}
          </h3>
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            Troque o aluno no seletor do topo.
            <Button
              size="xs"
              variant="outline"
              onClick={() => {
                setRunning(null);
                resetCount();
                setFrameSrc(`${TEC_PREFIX}/login`);
              }}
            >
              Entrar no TEC
            </Button>
          </span>
        </div>
        {loading ? <p className="text-xs text-muted-foreground">Carregando o plano…</p> : null}
        {planError ? <p className="text-xs text-rose-600">{planError}</p> : null}
        {!loading && !planError && !detail ? (
          <p className="text-xs text-muted-foreground">Este aluno não tem plano.</p>
        ) : null}
        {!loading && detail && rows.length === 0 ? (
          <p className="text-xs text-muted-foreground">Nenhum bloco do plano deste aluno tem link do TEC.</p>
        ) : null}
        {rows.length > 0 ? (
          <ul className="divide-y divide-border">
            {rows.map((row) => (
              <li
                key={row.task.id}
                className={cn('flex items-center gap-2 py-2', running?.task.id === row.task.id && 'bg-accent/60 -mx-2 px-2 rounded')}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-sm">
                    <Badge variant="warning">Meta {row.weekNumber}</Badge>
                    <span className="font-medium">{row.task.discipline_name ?? 'Tarefa'}</span>
                    {!row.task.released ? <Badge variant="muted">oculto para o aluno</Badge> : null}
                  </div>
                  <p className="truncate text-xs text-muted-foreground" title={row.topic}>
                    {row.topic} · {row.done}/{row.task.question_target} questões
                  </p>
                </div>
                <Button size="sm" variant={running?.task.id === row.task.id ? 'default' : 'outline'} onClick={() => start(row)}>
                  <ExternalLink className="h-3.5 w-3.5" /> Abrir no TEC
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <details className="rounded-lg border border-border bg-card p-4">
        <summary className="cursor-pointer text-sm font-semibold">Abrir outro link do TEC</summary>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <Input
            value={link}
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') openLink();
            }}
            placeholder="https://www.tecconcursos.com.br/... (vazio = página inicial, para entrar)"
            aria-label="Link do TEC"
          />
          <Button type="button" variant="outline" onClick={openLink} className="shrink-0">
            <ExternalLink className="h-4 w-4" /> Abrir
          </Button>
        </div>
        {linkError ? <p className="mt-1 text-xs text-rose-600">{linkError}</p> : null}
      </details>

      <details className="rounded-lg border border-border bg-card p-4">
        <summary className="cursor-pointer text-sm font-semibold">
          O que o espelho viu ({requests.length})
        </summary>
        <p className="mt-2 text-xs text-muted-foreground">
          {page ? `Última página: ${page}. ` : ''}
          Respostas enviadas ao TEC. Se aparecerem como “sem resultado”, me mande esta lista para eu ajustar a contagem.
        </p>
        <ul className="mt-2 space-y-1.5">
          {requests.map((r, i) => (
            <li key={`${r.at}-${i}`} className="rounded border border-border px-2 py-1.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-muted-foreground">{r.at}</span>
                <span className="font-mono">
                  {r.method} {r.status}
                </span>
                <span
                  className={cn(
                    'rounded px-1.5 font-medium',
                    r.correct === true && 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
                    r.correct === false && 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300',
                    r.correct === null && 'bg-muted text-muted-foreground',
                  )}
                >
                  {r.correct === true ? 'certa' : r.correct === false ? 'errada' : 'sem resultado'}
                </span>
              </div>
              <div className="mt-0.5 break-all font-mono text-[11px]">{r.url}</div>
              {r.sample ? (
                <details className="mt-0.5">
                  <summary className="cursor-pointer text-muted-foreground">Resposta do TEC</summary>
                  <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-all text-[11px]">{r.sample}</pre>
                </details>
              ) : null}
            </li>
          ))}
        </ul>
      </details>

      {detail ? (
        <SessionDialog
          open={logOpen}
          onOpenChange={setLogOpen}
          task={running?.task ?? null}
          topic={running?.topic ?? ''}
          today={detail.today}
          prefill={prefill}
          onSave={async (input) => {
            if (!running) return;
            await plansApi.createSession({ task_id: running.task.id, ...input });
            resetCount();
            setRunning(null);
            await reload();
          }}
        />
      ) : null}
    </div>
  );
}
