import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, Flag, Shuffle, Undo2, X, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { AnswerResult, QuestionAnswer, QuestionFilter, QuestionLaw, SolveQuestion, SolveScope } from '@/lib/question-types';
import { questionsApi } from '@/lib/questions-api';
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
export function SolveView({ filter, onFilterChange }: { filter: QuestionFilter; onFilterChange: (f: QuestionFilter) => void }) {
  const [laws, setLaws] = useState<QuestionLaw[]>([]);
  const [questions, setQuestions] = useState<SolveQuestion[] | null>(null);
  const [index, setIndex] = useState(0);
  /** Respostas dadas nesta visita: ao voltar para a questão, o gabarito continua aberto. */
  const [results, setResults] = useState<Record<number, AnswerResult>>({});
  const [choice, setChoice] = useState<QuestionAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  /** Questão para abrir quando a lista do novo filtro chegar (desfazer fora do filtro atual). */
  const goTo = useRef<number | null>(null);

  const { law_id, block_id, discipline_id, scope = 'all' } = filter;

  useEffect(() => {
    questionsApi.laws().then(setLaws, (err: unknown) => setError(message(err)));
  }, []);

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
  }, [law_id, block_id, discipline_id, scope]);

  const question = questions?.[index];
  const result = question ? results[question.id] : undefined;
  const selected = result?.your_answer ?? choice;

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
      const r = await questionsApi.answer(question.id, choice);
      setResults((all) => ({ ...all, [question.id]: r }));
      setLast(question.id, r.correct ? 1 : 0);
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
    });

  const random = () => {
    if (!questions || questions.length < 2) return;
    const jump = 1 + Math.floor(Math.random() * (questions.length - 1));
    open((index + jump) % questions.length);
  };

  const total = questions?.length ?? 0;
  const right = questions?.filter((q) => q.last_correct === 1).length ?? 0;
  const wrong = questions?.filter((q) => q.last_correct === 0).length ?? 0;

  // Leis e blocos com questão aprovada (mais os do filtro atual, para o chip nunca ficar sem nome).
  const lawOptions = laws.filter((l) => l.approved > 0 || l.id === law_id);
  const blockOptions = [
    ...new Map(
      laws.filter((l) => l.block_id && (l.approved > 0 || l.block_id === block_id)).map((l) => [l.block_id!, l.block_topic ?? l.name]),
    ),
  ];
  const disciplineName = laws.find((l) => l.discipline_id === discipline_id)?.discipline_name ?? 'Matéria';
  const blockOfLaw = (id: string | null | undefined) => laws.find((l) => l.id === id)?.block_id ?? null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtros">
        <ChipSelect
          label="Lei"
          all="Todas as leis"
          value={law_id}
          options={lawOptions.map((l) => [l.id, l.name])}
          onChange={(id) => changeFilter({ ...filter, law_id: id, block_id: id && blockOfLaw(id) !== block_id ? null : block_id })}
        />
        <ChipSelect
          label="Bloco"
          all="Todos os blocos"
          value={block_id}
          options={blockOptions}
          onChange={(id) => changeFilter({ ...filter, block_id: id, law_id: id && law_id && blockOfLaw(law_id) !== id ? null : law_id })}
        />
        {discipline_id ? (
          <button
            type="button"
            onClick={() => changeFilter({ ...filter, discipline_id: null })}
            aria-label={`Tirar o filtro de matéria: ${disciplineName}`}
            className="flex h-8 max-w-full cursor-pointer items-center gap-1 rounded-full border border-primary bg-accent px-3 text-xs text-accent-foreground"
          >
            <span className="truncate">{disciplineName}</span>
            <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </button>
        ) : null}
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
          </button>
        ))}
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
                Assunto: <FilterLink onClick={() => changeFilter({ scope, law_id: question.law_id })}>{question.law_name}</FilterLink>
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
            {questions ? 'Nenhuma questão aprovada neste filtro.' : error ? 'Não foi possível carregar as questões.' : 'Carregando questões...'}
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

      {question ? (
        <ReportDialog
          key={question.id}
          open={reporting}
          onOpenChange={setReporting}
          questionId={question.id}
          onSent={() => setNotice('Erro reportado. Ele aparece no Banco de questões para você revisar.')}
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

function ChipSelect({
  label,
  all,
  value,
  options,
  onChange,
}: {
  label: string;
  all: string;
  value: string | null | undefined;
  options: [string, string][];
  onChange: (value: string | null) => void;
}) {
  // Filtro vindo da URL que não existe (mais): mostra o próprio valor em vez de um chip vazio.
  const missing = value && !options.some(([id]) => id === value) ? value : null;
  return (
    <Select value={value ?? ANY} onValueChange={(v) => onChange(v === ANY ? null : v)}>
      <SelectTrigger
        aria-label={label}
        className={cn('h-8 w-auto max-w-full rounded-full text-xs sm:max-w-72', value && 'border-primary bg-accent text-accent-foreground')}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="max-w-[calc(100vw-2rem)]">
        <SelectItem value={ANY}>{all}</SelectItem>
        {missing ? <SelectItem value={missing}>{`${label} do link`}</SelectItem> : null}
        {options.map(([id, name]) => (
          <SelectItem key={id} value={id}>
            {name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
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
