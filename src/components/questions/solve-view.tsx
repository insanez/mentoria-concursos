import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, Flag, RotateCcw, Shuffle, Undo2, X, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { AnswerResult, QuestionAnswer, QuestionFilter, SolveFilterOption, SolveQuestion, SolveScope } from '@/lib/question-types';
import { questionsApi } from '@/lib/questions-api';
import { answeredDisciplines, filterCounts, type FilterChoice } from '@/lib/solve-filter';
import { cn } from '@/lib/utils';

const SCOPES: { id: SolveScope; label: string }[] = [
  { id: 'all', label: 'Todas' },
  { id: 'unanswered', label: 'Não resolvidas' },
  { id: 'wrong', label: 'Errei' },
];
const OPTIONS: { id: QuestionAnswer; label: string }[] = [
  { id: 'C', label: 'Certo' },
  { id: 'E', label: 'Errado' },
];
const ANSWER_LABEL = { C: 'Certo', E: 'Errado' } as const;
/** O Select do Radix não aceita valor vazio. */
const ANY = 'todos';

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Tela Resolver: uma questão por vez, dentro do filtro que também está na URL. */
export function SolveView({
  filter,
  onFilterChange,
  ranked = false,
}: {
  filter: QuestionFilter;
  onFilterChange: (f: QuestionFilter) => void;
  /** Aluno: as respostas dele contam no ranking (as do mentor não). */
  ranked?: boolean;
}) {
  /** Leis e blocos que posso resolver, com as contagens das minhas respostas. */
  const [options, setOptions] = useState<SolveFilterOption[] | null>(null);
  const [questions, setQuestions] = useState<SolveQuestion[] | null>(null);
  const [index, setIndex] = useState(0);
  /** Respostas dadas nesta visita: ao voltar para a questão, o gabarito continua aberto. */
  const [results, setResults] = useState<Record<number, AnswerResult & { repeated: boolean }>>({});
  const [choice, setChoice] = useState<QuestionAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const [resetting, setResetting] = useState(false);
  /** Muda para buscar a lista de novo com o mesmo filtro (depois de reiniciar uma matéria). */
  const [reload, setReload] = useState(0);
  /** Questão para abrir quando a lista do novo filtro chegar (desfazer fora do filtro atual). */
  const goTo = useRef<number | null>(null);

  const { law_id, block_id, discipline_id, scope = 'all' } = filter;

  const loadOptions = useCallback(() => {
    questionsApi.solveFilters().then(setOptions, (err: unknown) => setError(message(err)));
  }, []);
  useEffect(loadOptions, [loadOptions]);

  useEffect(() => {
    let stale = false;
    setQuestions(null);
    setError(null);
    questionsApi.solveList({ law_id, block_id, discipline_id, scope }).then(
      (list) => {
        if (stale) return;
        const target = goTo.current === null ? -1 : list.findIndex((q) => q.id === goTo.current);
        goTo.current = null;
        setQuestions(list);
        setIndex(Math.max(0, target));
        setChoice(null);
        setResults({});
      },
      (err: unknown) => {
        if (!stale) setError(message(err));
      },
    );
    return () => {
      stale = true;
    };
  }, [law_id, block_id, discipline_id, scope, reload]);

  const question = questions?.[index];
  const result = question ? results[question.id] : undefined;
  const selected = result?.your_answer ?? choice;
  /** Já tinha resposta antes desta: o placar do topo conta cada questão uma vez, então não sobe. */
  const repeated = result ? result.repeated : question != null && question.last_correct !== null;

  const open = useCallback((i: number) => {
    setIndex(i);
    setChoice(null);
    setNotice(null);
    setError(null);
  }, []);

  const changeFilter = (next: QuestionFilter) => {
    setNotice(null);
    onFilterChange(next);
  };

  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  const setLast = (id: number, last: number | null) =>
    setQuestions((list) => list?.map((q) => (q.id === id ? { ...q, last_correct: last } : q)) ?? null);

  const solve = () =>
    act(async () => {
      if (!question || !choice) return;
      const r = await questionsApi.answer(question.id, choice, block_id ?? null);
      setResults((all) => ({ ...all, [question.id]: { ...r, repeated: question.last_correct !== null } }));
      setLast(question.id, r.correct ? 1 : 0);
      loadOptions();
    });

  const undo = () =>
    act(async () => {
      const undone = await questionsApi.undo();
      if (!undone) {
        setNotice('Não há resposta para desfazer.');
        return;
      }
      const i = questions?.findIndex((q) => q.id === undone.question_id) ?? -1;
      setResults(({ [undone.question_id]: _gone, ...rest }) => rest);
      setLast(undone.question_id, undone.last_correct);
      setChoice(null);
      if (i >= 0) setIndex(i);
      else {
        goTo.current = undone.question_id;
        onFilterChange({ scope: 'all' });
      }
      setNotice(`Resposta da questão #${undone.question_id} desfeita.`);
      loadOptions();
    });

  const afterReset = (target: ResetTarget, count: number) => {
    setReload((n) => n + 1);
    loadOptions();
    onFilterChange(
      target.subject
        ? { scope: 'all', discipline_id: discipline_id ?? null, law_id: law_id ?? null, block_id: block_id ?? null }
        : { scope: 'all', discipline_id: target.discipline_id },
    );
    setNotice(`${target.name}: ${questionCount(count)} para resolver de novo. Suas estatísticas não mudaram.`);
  };

  const random = () => {
    if (!questions || questions.length < 2) return;
    const jump = 1 + Math.floor(Math.random() * (questions.length - 1));
    open((index + jump) % questions.length);
  };

  const total = questions?.length ?? 0;
  const right = questions?.filter((q) => q.last_correct === 1).length ?? 0;
  const wrong = questions?.filter((q) => q.last_correct === 0).length ?? 0;

  const f = filterCounts(options ?? [], filter);
  const answered = answeredDisciplines(options ?? []);
  /** Assunto do filtro (lei e/ou bloco), para reiniciar só ele. */
  const subjectCount = f.counts.all - f.counts.unanswered;
  const subject: ResetTarget | null =
    (law_id || block_id) && subjectCount > 0
      ? {
          id: SUBJECT,
          name: block_id ? `Bloco: ${f.blockName ?? 'bloco do link'}` : (f.laws.find((l) => l.id === law_id)?.name ?? 'Assunto'),
          count: subjectCount,
          discipline_id: discipline_id ?? (law_id ? (f.lawDiscipline.get(law_id) ?? null) : null),
          subject: { law_id: law_id ?? null, block_id: block_id ?? null },
        }
      : null;
  const targets: ResetTarget[] = [...(subject ? [subject] : []), ...answered.map((d) => ({ ...d, discipline_id: d.id }))];

  return (
    <div className="space-y-3">
      <div className="space-y-2" role="group" aria-label="O que estudar">
        <div className="grid gap-2 sm:grid-cols-2">
          <FilterSelect
            label="Matéria"
            all="Todas as matérias"
            value={discipline_id}
            options={f.disciplines}
            onChange={(id) =>
              changeFilter({
                ...filter,
                discipline_id: id,
                law_id: id && f.lawDiscipline.get(law_id ?? '') !== id ? null : law_id,
                block_id: null,
              })
            }
          />
          <FilterSelect
            label="Assunto"
            all={discipline_id ? 'Todos os assuntos da matéria' : 'Todos os assuntos'}
            value={law_id}
            options={f.laws}
            onChange={(id) =>
              changeFilter({
                ...filter,
                law_id: id,
                discipline_id: id ? (f.lawDiscipline.get(id) ?? discipline_id) : discipline_id,
                block_id: id && block_id && !f.lawBlocks.get(id)?.has(block_id) ? null : block_id,
              })
            }
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {SCOPES.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={scope === s.id}
              onClick={() => changeFilter({ ...filter, scope: s.id })}
              className={cn(
                'h-8 cursor-pointer rounded-full border px-3 text-xs font-medium',
                scope === s.id ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-accent',
              )}
            >
              {s.label}
              {options ? <> <span className="tabular-nums opacity-80">{f.counts[s.id]}</span></> : null}
            </button>
          ))}
          {block_id ? (
            <button
              type="button"
              onClick={() => changeFilter({ ...filter, block_id: null })}
              aria-label={`Tirar o filtro de bloco: ${f.blockName ?? 'bloco do link'}`}
              className="flex h-8 max-w-full cursor-pointer items-center gap-1 rounded-full border border-primary bg-accent px-3 text-xs text-accent-foreground"
            >
              <span className="truncate">Bloco: {f.blockName ?? 'bloco do link'}</span>
              <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </button>
          ) : null}
          {targets.length > 0 ? (
            <Button size="sm" variant="ghost" className="text-muted-foreground sm:ml-auto" disabled={busy} onClick={() => setResetting(true)}>
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> {subject ? 'Reiniciar assunto' : 'Reiniciar matéria'}
            </Button>
          ) : null}
        </div>
      </div>

      {error ? (
        <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300">
          {error}
        </div>
      ) : null}
      {notice ? (
        <p role="status" className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs">
          {notice}
        </p>
      ) : null}

      <section className="overflow-hidden rounded-lg border border-border bg-card">
        {question ? (
          <>
            <header className="space-y-1 px-4 py-3 text-sm">
              <h1 className="text-base font-semibold">
                Questão {index + 1} de {total}{' '}
                <span className="text-sm font-normal text-muted-foreground">
                  (<strong className="text-foreground">{right + wrong}</strong> Resolvidas,{' '}
                  <strong className="text-emerald-700 dark:text-emerald-400">{right}</strong> Acertos e{' '}
                  <strong className="text-rose-600 dark:text-rose-400">{wrong}</strong> Erros)
                </span>
              </h1>
              <p className="text-xs text-muted-foreground">
                Matéria:{' '}
                {question.discipline_id ? (
                  <FilterLink onClick={() => changeFilter({ scope, discipline_id: question.discipline_id })}>
                    {question.discipline_name ?? 'Matéria do plano'}
                  </FilterLink>
                ) : (
                  'não informada'
                )}
              </p>
              <p className="text-xs text-muted-foreground">
                Assunto: <FilterLink onClick={() => changeFilter({ scope, discipline_id: question.discipline_id, law_id: question.law_id })}>{question.law_name}</FilterLink>
              </p>
            </header>

            <div className="flex flex-wrap items-center justify-between gap-2 border-y border-border bg-muted/50 px-4 py-2 text-xs">
              <p className="min-w-0 break-words">
                <strong className="text-primary">#{question.id}</strong> · Banco da Mentoria · Estilo Cebraspe ·{' '}
                {question.law_reference || question.law_name}, {question.article}
              </p>
              <Button size="xs" variant="ghost" className="text-muted-foreground" onClick={() => setReporting(true)}>
                <Flag className="h-3.5 w-3.5" aria-hidden="true" /> Reportar erro
              </Button>
            </div>

            <div className="space-y-4 px-4 py-4">
              <div className="space-y-3 text-sm leading-relaxed sm:text-base">
                <p className="break-words">{question.intro}</p>
                <p className="whitespace-pre-line break-words">{question.statement}</p>
              </div>

              <div role="radiogroup" aria-label="Sua resposta" className="divide-y divide-border border-y border-border">
                {OPTIONS.map((o) => {
                  const on = selected === o.id;
                  const isKey = result?.answer === o.id;
                  return (
                    <button
                      key={o.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      disabled={Boolean(result) || busy}
                      onClick={() => setChoice(o.id)}
                      className={cn(
                        'flex w-full cursor-pointer items-center gap-3 px-1 py-2.5 text-left text-sm disabled:cursor-default sm:text-base',
                        !result && 'hover:bg-accent',
                        on && !result && 'bg-accent',
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          'flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold',
                          on ? 'border-primary bg-primary text-primary-foreground' : 'border-input text-muted-foreground',
                          result && isKey && 'border-emerald-600 bg-emerald-600 text-white',
                          result && on && !isKey && 'border-rose-600 bg-rose-600 text-white',
                        )}
                      >
                        {o.id}
                      </span>
                      {o.label}
                    </button>
                  );
                })}
              </div>

              {repeated ? (
                <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs">
                  {result
                    ? `Resposta gravada${ranked ? ' e contada no ranking' : ''}. Você já tinha resolvido esta questão, por isso o total de Resolvidas não aumentou.`
                    : `Você já resolveu esta questão e ${question.last_correct === 1 ? 'acertou' : 'errou'}. Se responder de novo, ${ranked ? 'ela conta de novo no ranking, mas ' : ''}o total de Resolvidas não aumenta.`}
                </p>
              ) : null}

              {result ? (
                <ResultBox result={result} reference={question.law_reference || question.law_name} />
              ) : (
                <Button className="w-full font-semibold sm:w-auto" disabled={!choice || busy} onClick={() => void solve()}>
                  RESOLVER QUESTÃO
                </Button>
              )}
            </div>
          </>
        ) : (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">
            {!questions
              ? error
                ? 'Não foi possível carregar as questões.'
                : 'Carregando questões...'
              : scope === 'unanswered' && f.counts.all > 0
                ? 'Você já resolveu todas as questões deste filtro. Tente "Errei" para revisar os erros ou "Reiniciar" para fazer de novo.'
                : scope === 'wrong' && f.counts.all > 0
                  ? 'Nenhum erro neste filtro.'
                  : options?.length === 0
                    ? 'Ainda não há questões para resolver.'
                    : 'Nenhuma questão neste filtro.'}
          </p>
        )}

        <footer className="grid grid-cols-2 gap-2 border-t border-border px-4 py-3 sm:flex sm:flex-wrap">
          <Button size="sm" variant="outline" disabled={!question || index === 0} onClick={() => open(index - 1)}>
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Anterior
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="sm:order-last"
            disabled={!question || index >= total - 1}
            onClick={() => open(index + 1)}
          >
            Próxima <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <Button size="sm" variant="outline" disabled={total < 2} onClick={random}>
            <Shuffle className="h-3.5 w-3.5" aria-hidden="true" /> Aleatório
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void undo()}>
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" /> Desfazer última ação
          </Button>
        </footer>
      </section>

      {resetting ? (
        <ResetDialog
          onClose={() => setResetting(false)}
          targets={targets}
          initial={subject ? SUBJECT : (discipline_id ?? question?.discipline_id ?? null)}
          onReset={afterReset}
        />
      ) : null}
      {question ? (
        <ReportDialog
          key={question.id}
          open={reporting}
          onOpenChange={setReporting}
          questionId={question.id}
          onSent={() => setNotice('Erro reportado. Obrigado por avisar!')}
        />
      ) : null}
    </div>
  );
}

function FilterLink({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="cursor-pointer text-left text-primary underline underline-offset-2">
      {children}
    </button>
  );
}

function FilterSelect({
  label,
  all,
  value,
  options,
  onChange,
}: {
  label: string;
  all: string;
  value: string | null | undefined;
  options: FilterChoice[];
  onChange: (value: string | null) => void;
}) {
  // Filtro vindo da URL que não existe (mais): mostra o próprio valor em vez de um campo vazio.
  const missing = value && !options.some((o) => o.id === value) ? value : null;
  return (
    <label className="flex min-w-0 flex-col gap-1 text-[11px] font-medium text-muted-foreground">
      {label}
      <Select value={value ?? ANY} onValueChange={(v) => onChange(v === ANY ? null : v)}>
        <SelectTrigger
          aria-label={label}
          className={cn('h-9 w-full text-sm text-foreground', value && 'border-primary bg-accent text-accent-foreground')}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="max-w-[calc(100vw-2rem)]">
          <SelectItem value={ANY}>{all}</SelectItem>
          {missing ? <SelectItem value={missing}>{`${label} do link`}</SelectItem> : null}
          {options.map((o) => (
            <SelectItem key={o.id} value={o.id}>
              {o.name} ({o.count})
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </label>
  );
}

function ResultBox({ result, reference }: { result: AnswerResult; reference: string }) {
  const Icon = result.correct ? CheckCircle2 : XCircle;
  return (
    <div
      role="status"
      className={cn(
        'space-y-2 rounded-md border px-4 py-3 text-sm',
        result.correct
          ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-100'
          : 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-100',
      )}
    >
      <p className="flex items-center gap-1.5 font-semibold">
        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
        {result.correct ? 'Você acertou!' : 'Você errou.'} Gabarito: {ANSWER_LABEL[result.answer]}
      </p>
      <blockquote className="whitespace-pre-line break-words border-l-2 border-current/40 pl-3">“{result.law_excerpt}”</blockquote>
      <p className="text-xs font-medium">
        {reference}, {result.article}
      </p>
      <p className="break-words">{result.explanation}</p>
    </div>
  );
}

const questionCount = (n: number) => (n === 1 ? '1 questão' : `${n} questões`);

/** Valor do Select para "só o assunto do filtro". */
const SUBJECT = 'assunto-do-filtro';

/** O que reiniciar: o assunto do filtro ou uma matéria inteira (`count` = respondidas). */
interface ResetTarget extends FilterChoice {
  discipline_id: string | null;
  subject?: { law_id: string | null; block_id: string | null };
}

/** Escolhe o assunto ou a matéria e confirma: as respondidas voltam a "Não resolvidas", sem mexer nas estatísticas. */
function ResetDialog({
  onClose,
  targets,
  initial,
  onReset,
}: {
  onClose: () => void;
  targets: ResetTarget[];
  initial: string | null;
  onReset: (target: ResetTarget, count: number) => void;
}) {
  const [id, setId] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosen = targets.find((t) => t.id === id);
  const confirm = async () => {
    if (!chosen) return;
    setBusy(true);
    setError(null);
    try {
      const count = chosen.subject
        ? await questionsApi.resetDiscipline(chosen.discipline_id, chosen.subject)
        : await questionsApi.resetDiscipline(chosen.id);
      onClose();
      onReset(chosen, count);
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reiniciar questões</DialogTitle>
          <DialogDescription>
            Escolha o assunto ou a matéria. As questões que você já respondeu nele voltam para "Não resolvidas". O total de questões
            feitas, os acertos, o ranking e as metas continuam iguais. Não dá para desfazer.
          </DialogDescription>
        </DialogHeader>
        <Select value={chosen?.id ?? ''} onValueChange={setId}>
          <SelectTrigger aria-label="O que reiniciar" className="h-9 w-full text-sm">
            <SelectValue placeholder="Escolha o assunto ou a matéria" />
          </SelectTrigger>
          <SelectContent className="max-w-[calc(100vw-2rem)]">
            {targets.map((t) => (
              <SelectItem key={t.id} value={t.id}>
                {t.subject ? 'Só este assunto' : 'Matéria inteira'}: {t.name} ({t.count} {t.count === 1 ? 'respondida' : 'respondidas'})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {error ? <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">{error}</p> : null}
        <DialogFooter>
          <Button size="sm" variant="outline" disabled={busy} onClick={onClose}>
            Cancelar
          </Button>
          <Button size="sm" disabled={busy || !chosen} onClick={() => void confirm()}>
            {chosen ? `Reiniciar ${questionCount(chosen.count)}` : 'Reiniciar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReportDialog({
  open,
  onOpenChange,
  questionId,
  onSent,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  questionId: number;
  onSent: () => void;
}) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await questionsApi.report(questionId, note);
      setNote('');
      onOpenChange(false);
      onSent();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reportar erro na questão #{questionId}</DialogTitle>
          <DialogDescription>Diga o que está errado: gabarito, artigo, enunciado ou lei desatualizada.</DialogDescription>
        </DialogHeader>
        <Textarea aria-label="O que está errado" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
        {error ? <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">{error}</p> : null}
        <DialogFooter>
          <Button size="sm" disabled={busy || !note.trim()} onClick={() => void send()}>
            Enviar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
