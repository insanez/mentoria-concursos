import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Check, ClipboardPaste, FileQuestion, Flag, Pencil, Play, Plus, Sparkles, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { isLocalDevMode } from '@/lib/api';
import type { Question, QuestionFilter, QuestionLaw, QuestionReport, QuestionStatus } from '@/lib/question-types';
import { questionsApi } from '@/lib/questions-api';
import { cn } from '@/lib/utils';
import { EditQuestionDialog, GenerateDialog, LawDialog } from './question-dialogs';
import { SolveView } from './solve-view';

const STATUSES: { id: QuestionStatus; label: string }[] = [
  { id: 'pending', label: 'Aguardando revisão' },
  { id: 'approved', label: 'Aprovadas' },
  { id: 'discarded', label: 'Descartadas' },
];
const ALL_LAWS = 'todas';

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Aluno: só a tela Resolver, com as questões do concurso do plano dele. */
export function StudentQuestionsPage({ filter, onFilterChange }: { filter: QuestionFilter; onFilterChange: (f: QuestionFilter) => void }) {
  if (isLocalDevMode) return <LocalDevNotice title="Questões" />;
  return (
    <div className="space-y-3">
      <div>
        <h1 className="flex items-center gap-2 text-lg font-semibold">
          <FileQuestion className="h-5 w-5" aria-hidden="true" /> Questões
        </h1>
        <p className="text-xs text-muted-foreground">Escolha a matéria e o assunto. "Não resolvidas" mostra só o que você ainda não fez.</p>
      </div>
      <SolveView filter={filter} onFilterChange={onFilterChange} />
    </div>
  );
}

function LocalDevNotice({ title }: { title: string }) {
  return (
    <div className="space-y-2">
      <h1 className="text-lg font-semibold">{title}</h1>
      <p className="text-sm text-muted-foreground">
        O banco de questões usa o banco D1. Rode <code>npm run cf:dev</code> para testá-lo localmente.
      </p>
    </div>
  );
}

/** Só mentor: banco de questões por lei e, com `solve`, a tela Resolver. */
export function QuestionsPage({
  solve,
  onSolve,
  onSolveFilter,
}: {
  /** Filtro da tela Resolver; null = tela do banco. */
  solve: QuestionFilter | null;
  onSolve: (filter: QuestionFilter) => void;
  /** Troca o filtro sem sair da tela Resolver. */
  onSolveFilter: (filter: QuestionFilter) => void;
}) {
  if (isLocalDevMode) return <LocalDevNotice title="Banco de questões" />;
  return solve ? <SolveView filter={solve} onFilterChange={onSolveFilter} /> : <QuestionBank onSolve={onSolve} />;
}

function QuestionBank({ onSolve }: { onSolve: (filter: QuestionFilter) => void }) {
  const [laws, setLaws] = useState<QuestionLaw[] | null>(null);
  const [reports, setReports] = useState<QuestionReport[]>([]);
  const [questions, setQuestions] = useState<Question[] | null>(null);
  const [status, setStatus] = useState<QuestionStatus>('pending');
  const [lawId, setLawId] = useState<string | null>(null);
  const [lawDialog, setLawDialog] = useState<{ id: string | null } | null>(null);
  const [generating, setGenerating] = useState<QuestionLaw | null>(null);
  const [editing, setEditing] = useState<Question | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Resposta de um filtro antigo que chega atrasada é ignorada.
  const request = useRef(0);

  const load = useCallback(async () => {
    const id = ++request.current;
    try {
      const [l, r, q] = await Promise.all([
        questionsApi.laws(),
        questionsApi.reports(),
        questionsApi.list(status, { law_id: lawId }),
      ]);
      if (id !== request.current) return;
      setLaws(l);
      setReports(r);
      setQuestions(q);
    } catch (err) {
      if (id === request.current) setError(message(err));
    }
  }, [status, lawId]);
  useEffect(() => {
    void load();
    return () => {
      request.current += 1;
    };
  }, [load]);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      await load();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  const lawActions = (l: QuestionLaw) => (
    <div className="flex flex-wrap gap-1.5 sm:flex-nowrap">
      <Button size="xs" variant="outline" onClick={() => setLawDialog({ id: l.id })}>
        <ClipboardPaste className="h-3 w-3" aria-hidden="true" />
        {l.text_length > 0 ? 'Editar texto da lei' : 'Colar texto da lei'}
      </Button>
      <Button
        size="xs"
        variant="outline"
        disabled={l.text_length === 0}
        title={l.text_length === 0 ? 'Cole o texto da lei primeiro' : undefined}
        onClick={() => setGenerating(l)}
      >
        <Sparkles className="h-3 w-3" aria-hidden="true" /> Gerar questões com IA
      </Button>
      <Button
        size="xs"
        variant="ghost"
        disabled={l.approved === 0}
        aria-label={`Resolver questões: ${l.name}`}
        onClick={() => onSolve({ law_id: l.id, scope: 'all' })}
      >
        <Play className="h-3 w-3" aria-hidden="true" /> Resolver
      </Button>
    </div>
  );

  const approvedTotal = laws?.reduce((s, l) => s + l.approved, 0) ?? 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold">
            <FileQuestion className="h-5 w-5" aria-hidden="true" /> Banco de questões
          </h1>
          <p className="text-xs text-muted-foreground">Questões Certo ou Errado por lei. Só você vê esta área; os alunos não têm acesso.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setLawDialog({ id: null })}>
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Nova lei
          </Button>
          <Button size="sm" disabled={approvedTotal === 0} onClick={() => onSolve({ scope: 'all' })}>
            <Play className="h-3.5 w-3.5" aria-hidden="true" /> Resolver questões
          </Button>
        </div>
      </div>

      {error ? (
        <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300">
          {error}
        </div>
      ) : null}
      {notice ? (
        <div role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/60 dark:text-emerald-300">
          {notice}
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Leis</CardTitle>
        </CardHeader>
        <CardContent>
          {laws ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Lei</TableHead>
                  <TableHead className="text-right max-sm:px-1 max-sm:text-[10px] max-sm:tracking-normal">Aprovadas</TableHead>
                  <TableHead className="text-right max-sm:px-1 max-sm:text-[10px] max-sm:tracking-normal">Aguardando revisão</TableHead>
                  <TableHead className="text-right max-sm:px-1 max-sm:text-[10px] max-sm:tracking-normal">Reportadas</TableHead>
                  <TableHead className="max-sm:hidden">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {laws.map((l) => (
                  <Fragment key={l.id}>
                    <TableRow className="max-sm:border-b-0">
                      <TableCell className="sm:min-w-48">
                        <p className="font-medium">{l.name}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {l.reference || 'sem número'} ·{' '}
                          {l.text_length > 0 ? `${l.text_length.toLocaleString('pt-BR')} caracteres` : 'sem texto'}
                          {l.block_id ? '' : ' · sem bloco do plano'}
                        </p>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{l.approved}</TableCell>
                      <TableCell className="text-right tabular-nums">{l.pending}</TableCell>
                      <TableCell className={cn('text-right tabular-nums', l.reported > 0 && 'font-semibold text-rose-600 dark:text-rose-400')}>
                        {l.reported}
                      </TableCell>
                      <TableCell className="max-sm:hidden">{lawActions(l)}</TableCell>
                    </TableRow>
                    {/* No celular as ações ficam embaixo, sem precisar rolar a tabela. */}
                    <TableRow className="sm:hidden">
                      <TableCell colSpan={4} className="pt-0">{lawActions(l)}</TableCell>
                    </TableRow>
                  </Fragment>
                ))}
              </TableBody>
            </Table>
          ) : error ? null : (
            <p className="text-sm text-muted-foreground">Carregando...</p>
          )}
        </CardContent>
      </Card>

      {reports.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Erros reportados</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2">
              {reports.map((r) => (
                <li key={r.id} className="space-y-2 rounded-md border border-border p-3 text-sm">
                  <p className="flex items-start gap-1.5">
                    <Flag className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden="true" />
                    <span className="min-w-0 whitespace-pre-line break-words">{r.note}</span>
                  </p>
                  <p className="break-words text-xs text-muted-foreground">
                    #{r.question.id} · {r.question.law_name}, {r.question.article}: {r.question.statement}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    <Button size="xs" variant="outline" onClick={() => setEditing(r.question)}>
                      <Pencil className="h-3 w-3" aria-hidden="true" /> Editar questão
                    </Button>
                    <Button size="xs" variant="outline" disabled={busy} onClick={() => void act(() => questionsApi.resolveReport(r.id))}>
                      <Check className="h-3 w-3" aria-hidden="true" /> Marcar como resolvido
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Revisão</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {STATUSES.map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={status === s.id}
                onClick={() => {
                  setQuestions(null);
                  setStatus(s.id);
                }}
                className={cn(
                  'h-8 cursor-pointer rounded-full border px-3 text-xs font-medium',
                  status === s.id ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-accent',
                )}
              >
                {s.label}
              </button>
            ))}
            <Select
              value={lawId ?? ALL_LAWS}
              onValueChange={(v) => {
                setQuestions(null);
                setLawId(v === ALL_LAWS ? null : v);
              }}
            >
              <SelectTrigger aria-label="Lei" className="h-8 w-auto max-w-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="max-w-[calc(100vw-2rem)]">
                <SelectItem value={ALL_LAWS}>Todas as leis</SelectItem>
                {laws?.map((l) => (
                  <SelectItem key={l.id} value={l.id}>
                    {l.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {questions && questions.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhuma questão aqui.</p>
          ) : questions ? (
            <ul className="space-y-2">
              {questions.map((q) => (
                <ReviewItem
                  key={q.id}
                  question={q}
                  busy={busy}
                  onEdit={() => setEditing(q)}
                  onStatus={(next) => void act(() => questionsApi.setStatus(q.id, next))}
                />
              ))}
            </ul>
          ) : error ? null : (
            <p className="text-sm text-muted-foreground">Carregando...</p>
          )}
        </CardContent>
      </Card>

      {lawDialog ? (
        <LawDialog
          lawId={lawDialog.id}
          onClose={() => setLawDialog(null)}
          onSaved={() => {
            setLawDialog(null);
            void act(async () => {});
          }}
        />
      ) : null}
      {generating ? (
        <GenerateDialog
          law={generating}
          onClose={() => setGenerating(null)}
          onDone={(r) => {
            const id = generating.id;
            setGenerating(null);
            setError(null);
            setNotice(
              `${r.created} ${r.created === 1 ? 'questão nova aguardando' : 'questões novas aguardando'} revisão.` +
                (r.rejected > 0 ? ` ${r.rejected} descartadas na conferência automática (trecho que não está na lei, repetida ou incompleta).` : ''),
            );
            setStatus('pending');
            setLawId(id);
            void load();
          }}
        />
      ) : null}
      {editing ? (
        <EditQuestionDialog
          question={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void act(async () => {});
          }}
        />
      ) : null}
    </div>
  );
}

function ReviewItem({
  question: q,
  busy,
  onEdit,
  onStatus,
}: {
  question: Question;
  busy: boolean;
  onEdit: () => void;
  onStatus: (status: QuestionStatus) => void;
}) {
  return (
    <li className="space-y-2 rounded-md border border-border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <strong className="text-primary">#{q.id}</strong>
        <span className="text-muted-foreground">
          {q.law_reference || q.law_name}, {q.article}
        </span>
        <Badge variant={q.answer === 'C' ? 'success' : 'danger'}>Gabarito: {q.answer === 'C' ? 'Certo' : 'Errado'}</Badge>
      </div>
      <p className="text-xs text-muted-foreground">{q.intro}</p>
      <p className="whitespace-pre-line break-words">{q.statement}</p>
      <blockquote className="whitespace-pre-line break-words border-l-2 border-primary/40 pl-3 text-xs text-muted-foreground">
        “{q.law_excerpt}”
      </blockquote>
      <p className="break-words text-xs">{q.explanation}</p>
      <div className="flex flex-wrap gap-1.5">
        <Button size="xs" variant="outline" onClick={onEdit}>
          <Pencil className="h-3 w-3" aria-hidden="true" /> Editar
        </Button>
        {q.status !== 'discarded' ? (
          <Button size="xs" variant="outline" disabled={busy} onClick={() => onStatus('discarded')}>
            <Trash2 className="h-3 w-3" aria-hidden="true" /> Descartar
          </Button>
        ) : null}
        {q.status !== 'approved' ? (
          <Button size="xs" variant="success" disabled={busy} onClick={() => onStatus('approved')}>
            <Check className="h-3 w-3" aria-hidden="true" /> Aprovar
          </Button>
        ) : null}
      </div>
    </li>
  );
}
