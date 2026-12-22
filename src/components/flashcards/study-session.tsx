import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, Clock, Pencil, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { pickNextCard, type DeckFilter } from '@/lib/flashcard-deck';
import type { Flashcard } from '@/lib/flashcard-types';
import { formatDateBr } from '@/lib/domain';
import { formatInterval, previewAll, type Rating } from '@/lib/srs';
import { cn } from '@/lib/utils';
import { CardHtml } from './rich-text-editor';

const LETTERS = 'ABCDE';

const GRADE_STYLES: Record<Rating, string> = {
  1: 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-300',
  2: 'border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100 dark:border-amber-900/70 dark:bg-amber-950/50 dark:text-amber-300',
  3: 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900/70 dark:bg-emerald-950/50 dark:text-emerald-300',
  4: 'border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100 dark:border-sky-900/70 dark:bg-sky-950/50 dark:text-sky-300',
};
const GRADE_LABELS: Record<Rating, string> = { 1: 'Errei', 2: 'Difícil', 3: 'Bom', 4: 'Fácil' };

type Answer = { kind: 'ce'; value: 'C' | 'E' } | { kind: 'mc'; value: number } | { kind: 'open' };

/**
 * Sessão de estudo estilo Anki: responde, vê o gabarito e o comentário e avalia.
 * `practice` = treino livre: nada é gravado; o card errado volta no fim da fila.
 */
export function StudySession({
  initialQueue,
  practice = false,
  filter,
  capAt,
  examDate,
  dayEnd,
  onReview,
  onEdit,
  onExit,
}: {
  initialQueue: Flashcard[];
  practice?: boolean;
  filter: DeckFilter | null;
  capAt: string | null;
  examDate: string | null;
  dayEnd: string;
  onReview: (card: Flashcard, rating: Rating, correct: boolean | null) => Promise<Flashcard>;
  onEdit: (card: Flashcard, apply: (updated: Flashcard) => void) => void;
  onExit: () => void;
}) {
  const [queue, setQueue] = useState<Flashcard[]>(initialQueue);
  const [done, setDone] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forceAhead, setForceAhead] = useState(false);

  // Relógio para liberar os cards em aprendizado (1 min, 10 min...).
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(t);
  }, []);

  const current = queue.find((c) => c.id === currentId) ?? null;
  const next = useMemo(
    () =>
      practice
        ? { card: queue[0] ?? null, waitUntil: null }
        : pickNextCard(queue, forceAhead ? Number.MAX_SAFE_INTEGER : now),
    [practice, queue, now, forceAhead],
  );

  useEffect(() => {
    if (current) return;
    if (next.card) {
      setCurrentId(next.card.id);
      setAnswer(null);
      setForceAhead(false);
    }
  }, [current, next.card]);

  const counts = useMemo(() => {
    let fresh = 0;
    let learning = 0;
    let review = 0;
    for (const c of queue) {
      if (c.state === 'new') fresh += 1;
      else if (c.state === 'review') review += 1;
      else learning += 1;
    }
    return { fresh, learning, review };
  }, [queue]);

  const correct: boolean | null = useMemo(() => {
    if (!current || !answer) return null;
    if (answer.kind === 'ce') return answer.value === current.answer;
    if (answer.kind === 'mc') return String(answer.value) === current.answer;
    return null;
  }, [current, answer]);

  const previews = useMemo(
    () => (current && answer ? previewAll(current, new Date(), capAt) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recalcula ao responder
    [current, answer, capAt],
  );

  const rate = useCallback(
    async (rating: Rating) => {
      if (!current || !answer || saving) return;
      if (practice) {
        setDone((n) => n + 1);
        setQueue((q) => {
          const rest = q.filter((c) => c.id !== current.id);
          return rating === 1 ? [...rest, current] : rest;
        });
        setCurrentId(null);
        setAnswer(null);
        return;
      }
      setSaving(true);
      setError(null);
      try {
        const updated = await onReview(current, rating, correct);
        setDone((n) => n + 1);
        setQueue((q) => {
          const rest = q.filter((c) => c.id !== updated.id);
          return updated.due_at < dayEnd && !updated.suspended ? [...rest, updated] : rest;
        });
        setCurrentId(null);
        setAnswer(null);
        setNow(Date.now());
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setSaving(false);
      }
    },
    [current, answer, saving, practice, onReview, correct, dayEnd],
  );

  // Atalhos de teclado.
  const keyHandler = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandler.current = (e: KeyboardEvent) => {
    if (!current || e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;
    if (document.querySelector('[role="dialog"]')) return;
    const key = e.key.toLowerCase();
    if (!answer) {
      if (current.kind === 'ce' && (key === 'c' || key === 'e')) setAnswer({ kind: 'ce', value: key === 'c' ? 'C' : 'E' });
      else if (current.kind === 'mc') {
        const idx = /^[1-5]$/.test(key) ? Number(key) - 1 : 'abcde'.indexOf(key);
        if (idx >= 0 && idx < current.options.length) setAnswer({ kind: 'mc', value: idx });
      } else if (current.kind === 'open' && (key === ' ' || key === 'enter')) setAnswer({ kind: 'open' });
      else return;
      e.preventDefault();
      return;
    }
    if (correct === false) {
      if (key === ' ' || key === 'enter') {
        e.preventDefault();
        void rate(1);
      }
      return;
    }
    if (!practice && /^[1-4]$/.test(key)) {
      const r = Number(key) as Rating;
      if (correct === true && r === 1) return;
      e.preventDefault();
      void rate(r);
    } else if (practice && correct === null && key === '1') {
      e.preventDefault();
      void rate(1);
    } else if (key === ' ' || key === 'enter') {
      e.preventDefault();
      void rate(3);
    }
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyHandler.current(e);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const total = done + queue.length;
  const header = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Button variant="ghost" size="sm" onClick={onExit}>
        <ArrowLeft className="h-4 w-4" /> Sair
      </Button>
      <span className="text-xs text-muted-foreground truncate">
        {filter ? `${filter.subject}${filter.topic ? ` · ${filter.topic}` : ''}` : 'Todos os baralhos'}
      </span>
    </div>
  );

  if (!current) {
    const waiting = next.waitUntil;
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        {header}
        <Card>
          <CardContent className="py-10 text-center space-y-3">
            {waiting ? (
              <>
                <Clock className="mx-auto h-8 w-8 text-primary" />
                <p className="font-semibold">Falta pouco!</p>
                <p className="text-sm text-muted-foreground">
                  {queue.length === 1 ? 'O último card volta' : `Os ${queue.length} cards em aprendizado voltam`} em{' '}
                  {formatInterval(new Date(now), waiting)}.
                </p>
                <div className="flex justify-center gap-2">
                  <Button variant="outline" onClick={onExit}>
                    Sair por agora
                  </Button>
                  <Button onClick={() => setForceAhead(true)}>Estudar agora</Button>
                </div>
              </>
            ) : (
              <>
                <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-600" />
                <p className="font-semibold">{practice ? 'Treino concluído!' : 'Parabéns, você terminou por hoje!'}</p>
                <p className="text-sm text-muted-foreground">
                  {done === 0 ? 'Não há cards para estudar agora.' : `${done} ${done === 1 ? 'resposta' : 'respostas'} nesta sessão.`}
                  {practice ? ' Os cards continuam voltando nas datas de antes.' : ''}
                </p>
                <Button onClick={onExit}>Voltar aos baralhos</Button>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  const ratingButton = (r: Rating, disabled = false) => (
    <button
      key={r}
      type="button"
      disabled={disabled || saving}
      onClick={() => void rate(r)}
      className={cn(
        'min-h-12 rounded-md border px-1.5 py-2 text-center text-sm font-semibold transition-colors cursor-pointer touch-manipulation select-none disabled:cursor-not-allowed disabled:opacity-35',
        GRADE_STYLES[r],
      )}
    >
      <span className="block text-[11px] font-normal opacity-85">{previews ? formatInterval(new Date(), previews[r].due_at) : ''}</span>
      {GRADE_LABELS[r]}
    </button>
  );

  return (
    <div className="mx-auto max-w-2xl space-y-3">
      {header}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            Card {done + 1} de {total}
          </span>
          {practice ? (
            <span>Treino · não muda a data dos cards</span>
          ) : (
            <span className="flex gap-3 font-semibold">
              <span className="text-sky-600 dark:text-sky-400">{counts.fresh} novos</span>
              <span className="text-rose-600 dark:text-rose-400">{counts.learning} aprendendo</span>
              <span className="text-emerald-600 dark:text-emerald-400">{counts.review} revisões</span>
            </span>
          )}
        </div>
        <Progress value={total ? (done / total) * 100 : 0} className="h-1.5" />
      </div>

      <Card>
        <CardContent className="p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <span className="basis-full sm:basis-auto line-clamp-2" title={current.topic ?? undefined}>
              {current.subject}
              {current.topic ? ` › ${current.topic}` : ''}
            </span>
            <Badge variant="outline" className="text-[10px]">
              {current.kind === 'ce' ? 'Certo ou Errado' : current.kind === 'mc' ? 'Múltipla escolha' : 'Pergunta aberta'}
            </Badge>
            {current.origin === 'wrong' ? <Badge variant="danger" className="text-[10px]">errei</Badge> : null}
            {current.origin === 'doubt' ? <Badge variant="warning" className="text-[10px]">dúvida</Badge> : null}
            <Button
              variant="ghost"
              size="xs"
              className="ml-auto"
              onClick={() => onEdit(current, (u) => setQueue((q) => q.map((c) => (c.id === u.id ? { ...u } : c))))}
            >
              <Pencil className="h-3 w-3" /> Editar
            </Button>
          </div>

          <CardHtml html={current.front_html} className="text-base sm:text-[15px]" />

          {current.kind === 'ce' ? (
            <div className="grid grid-cols-2 gap-2">
              {(['C', 'E'] as const).map((v) => {
                const chosen = answer?.kind === 'ce' && answer.value === v;
                const isRight = current.answer === v;
                return (
                  <button
                    key={v}
                    type="button"
                    disabled={!!answer}
                    onClick={() => setAnswer({ kind: 'ce', value: v })}
                    className={cn(
                      'min-h-12 rounded-lg border-2 px-3 py-3 text-base sm:text-sm font-semibold transition-colors cursor-pointer touch-manipulation select-none disabled:cursor-default',
                      !answer &&
                        (v === 'C'
                          ? 'border-emerald-200 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-900 dark:text-emerald-400 dark:hover:bg-emerald-950/40'
                          : 'border-rose-200 text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400 dark:hover:bg-rose-950/40'),
                      answer && isRight && 'border-emerald-600 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
                      answer && chosen && !isRight && 'border-rose-600 bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
                      answer && !chosen && !isRight && 'border-border text-muted-foreground opacity-60',
                    )}
                  >
                    {v === 'C' ? 'Certo' : 'Errado'}
                    {answer && chosen ? <span className="ml-1 text-xs font-normal">· sua resposta</span> : null}
                    {answer && isRight && !chosen ? <span className="ml-1 text-xs font-normal">· gabarito</span> : null}
                  </button>
                );
              })}
            </div>
          ) : null}

          {current.kind === 'mc' ? (
            <div className="space-y-1.5">
              {current.options.map((opt, idx) => {
                const chosen = answer?.kind === 'mc' && answer.value === idx;
                const isRight = current.answer === String(idx);
                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={!!answer}
                    onClick={() => setAnswer({ kind: 'mc', value: idx })}
                    className={cn(
                      'flex w-full min-h-12 items-center gap-2.5 rounded-lg border-2 px-3 py-2.5 sm:py-2 text-left text-[15px] sm:text-sm transition-colors cursor-pointer touch-manipulation disabled:cursor-default',
                      !answer && 'border-border hover:border-primary/50 hover:bg-accent/50',
                      answer && isRight && 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40',
                      answer && chosen && !isRight && 'border-rose-600 bg-rose-50 dark:bg-rose-950/40',
                      answer && !chosen && !isRight && 'border-border opacity-60',
                    )}
                  >
                    <span
                      className={cn(
                        'flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-bold',
                        answer && isRight && 'bg-emerald-600 text-white',
                        answer && chosen && !isRight && 'bg-rose-600 text-white',
                      )}
                    >
                      {LETTERS[idx]}
                    </span>
                    <CardHtml html={opt} className="flex-1 min-w-0" />
                    {answer && chosen ? (
                      <span className={cn('text-[11px] font-semibold', isRight ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400')}>
                        sua resposta
                      </span>
                    ) : answer && isRight ? (
                      <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">correta</span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ) : null}

          {current.kind === 'open' && !answer ? (
            <Button className="w-full h-12 sm:h-10 text-base sm:text-sm" onClick={() => setAnswer({ kind: 'open' })}>
              Mostrar resposta
            </Button>
          ) : null}

          {answer ? (
            <div className="space-y-3">
              {current.kind === 'open' ? (
                <div className="border-t border-border pt-3">
                  <CardHtml html={current.back_html} />
                </div>
              ) : (
                <div
                  className={cn(
                    'flex items-center gap-2 rounded-md px-3 py-2 text-sm',
                    correct
                      ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : 'bg-rose-50 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300',
                  )}
                >
                  {correct ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <XCircle className="h-4 w-4 shrink-0" />}
                  <p>
                    <strong>{correct ? 'Você acertou!' : 'Você errou.'}</strong>{' '}
                    {correct
                      ? practice ? '' : 'Agora diga como foi para lembrar:'
                      : `Gabarito: ${current.kind === 'ce' ? (current.answer === 'C' ? 'CERTO' : 'ERRADO') : LETTERS[Number(current.answer)]}.`}
                  </p>
                </div>
              )}

              {current.comment_html ? (
                <div className="rounded-md bg-accent/70 px-3 py-2.5 text-sm">
                  <CardHtml html={current.comment_html} />
                </div>
              ) : null}

              <div className="max-md:sticky max-md:bottom-[calc(3.5rem+env(safe-area-inset-bottom))] max-md:z-10 max-md:-mx-4 max-md:border-t max-md:border-border max-md:bg-card/95 max-md:px-4 max-md:py-3 max-md:backdrop-blur">
              {correct === false ? (
                <Button className="w-full h-12 sm:h-10 text-base sm:text-sm" disabled={saving} onClick={() => void rate(1)}>
                  {practice
                    ? 'Próximo · volta no fim do treino'
                    : `Próximo · volta em ${previews ? formatInterval(new Date(), previews[1].due_at) : '1 min'}`}
                </Button>
              ) : practice ? (
                correct === true ? (
                  <Button className="w-full h-12 sm:h-10 text-base sm:text-sm" onClick={() => void rate(3)}>
                    Próximo
                  </Button>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <Button variant="outline" className="h-12 sm:h-10" onClick={() => void rate(1)}>
                      Errei
                    </Button>
                    <Button className="h-12 sm:h-10" onClick={() => void rate(3)}>
                      Acertei
                    </Button>
                  </div>
                )
              ) : (
                <div className={cn('grid gap-2', correct === true ? 'grid-cols-3' : 'grid-cols-4')}>
                  {correct === true ? null : ratingButton(1)}
                  {ratingButton(2)}
                  {ratingButton(3)}
                  {ratingButton(4)}
                </div>
              )}
              </div>
            </div>
          ) : null}

          {error ? <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p> : null}
        </CardContent>
      </Card>

      <p className="hidden sm:block [@media(pointer:coarse)]:hidden text-center text-[11px] text-muted-foreground">
        Atalhos: {current.kind === 'ce' ? 'C ou E respondem' : current.kind === 'mc' ? 'A–E (ou 1–5) respondem' : 'espaço mostra a resposta'} ·{' '}
        {practice
          ? current.kind === 'open' ? '1 = Errei · Enter = Acertei' : 'Enter = Próximo'
          : `${current.kind === 'open' ? '1 a 4 avaliam' : '2, 3 e 4 avaliam'} · Enter = Bom / Próximo`}
        {examDate && !practice ? ` · Intervalos limitados à data da prova (${formatDateBr(examDate)}).` : ''}
      </p>
    </div>
  );
}
