import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Pencil } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { cardHtmlToText } from '@/lib/card-html';
import { dueLabel } from '@/lib/flashcard-deck';
import type { Flashcard, MentorCardDetail } from '@/lib/flashcard-types';
import { flashcardsApi } from '@/lib/flashcards-api';
import { PLAN_TIMEZONE } from '@/lib/plan-calc';
import { cn } from '@/lib/utils';
import { CardEditorDialog, type SubjectSuggestion } from './card-editor-dialog';
import { CardHtml } from './rich-text-editor';

const LETTERS = 'ABCDE';
const KIND_LABELS = { ce: 'Certo ou Errado', mc: 'Múltipla escolha', open: 'Pergunta aberta' } as const;
const RIGHT = 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Card completo do aluno. Busca o conteúdo ao abrir e ao trocar de card. "Editar" troca o pop-up
 * pelo mesmo editor que o aluno usa; salvar ou cancelar volta para cá.
 */
export function MentorCardDialog({
  studentId,
  cardId,
  position,
  total,
  suggestions,
  onPrev,
  onNext,
  onEdited,
  onClose,
}: {
  studentId: string;
  cardId: string;
  /** Posição na lista filtrada, a partir de 1. */
  position: number;
  total: number;
  suggestions: SubjectSuggestion[];
  /** null = não há card para esse lado. */
  onPrev: (() => void) | null;
  onNext: (() => void) | null;
  onEdited: (card: Flashcard, before: Flashcard) => void;
  onClose: () => void;
}) {
  const [details, setDetails] = useState<Record<string, MentorCardDetail>>({});
  const [failed, setFailed] = useState<{ id: string; message: string } | null>(null);
  const [editing, setEditing] = useState(false);
  const detail = details[cardId];

  useEffect(() => {
    if (detail) return;
    let stale = false;
    setFailed(null);
    flashcardsApi.mentorCard(studentId, cardId).then(
      (d) => {
        if (!stale) setDetails((all) => ({ ...all, [cardId]: d }));
      },
      (err: unknown) => {
        if (!stale) setFailed({ id: cardId, message: err instanceof Error ? err.message : String(err) });
      },
    );
    return () => {
      stale = true;
    };
  }, [studentId, cardId, detail]);

  const keyHandler = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandler.current = (e) => {
    if (editing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const go = e.key === 'ArrowLeft' ? onPrev : e.key === 'ArrowRight' ? onNext : null;
    if (!go) return;
    e.preventDefault();
    go();
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyHandler.current(e);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const card = detail?.card;
  if (editing && card) {
    return (
      <CardEditorDialog
        open
        onOpenChange={(open) => !open && setEditing(false)}
        card={card}
        suggestions={suggestions}
        onSave={(id, input) => flashcardsApi.mentorUpdate(studentId, id, input)}
        onSaved={(saved) => {
          setDetails((all) => ({ ...all, [saved.id]: { ...all[saved.id], card: saved } }));
          onEdited(saved, card);
        }}
      />
    );
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-w-2xl flex-col gap-0 overflow-hidden p-0 max-sm:inset-0 max-sm:h-dvh max-sm:max-h-none max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-border py-3 pr-12 pl-4">
          <DialogTitle className="text-sm max-sm:flex-1">{card ? KIND_LABELS[card.kind] : 'Card do aluno'}</DialogTitle>
          <DialogDescription className="min-w-0 basis-full max-sm:order-last sm:flex-1 sm:basis-0">
            {card ? `${card.subject}${card.topic ? ` › ${card.topic}` : ''}` : 'Carregando…'}
          </DialogDescription>
          <Button variant="outline" size="xs" disabled={!card} onClick={() => setEditing(true)}>
            <Pencil className="h-3 w-3" /> Editar
          </Button>
        </div>

        <div key={cardId} className="min-h-40 flex-1 space-y-4 overflow-y-auto p-4">
          {detail ? (
            <CardBody detail={detail} />
          ) : failed?.id === cardId ? (
            <p className="text-sm text-rose-600 dark:text-rose-400">{failed.message}</p>
          ) : (
            <p className="text-sm text-muted-foreground">Carregando…</p>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-border p-3 max-sm:pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <Button variant="outline" size="sm" disabled={!onPrev} onClick={() => onPrev?.()}>
            <ChevronLeft className="h-4 w-4" /> Anterior
          </Button>
          <span className="text-xs text-muted-foreground tabular-nums">
            {position} de {total}
          </span>
          <Button variant="outline" size="sm" disabled={!onNext} onClick={() => onNext?.()}>
            Próximo <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{title}</h3>
      {children}
    </section>
  );
}

function CardBody({ detail }: { detail: MentorCardDetail }) {
  const { card, answers, errors } = detail;
  const due = dueLabel(card, detail.day_start, detail.day_end);
  const created = new Date(card.created_at).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: PLAN_TIMEZONE });
  return (
    <>
      <Section title="Frente">
        <CardHtml html={card.front_html} className="text-[15px]" />
        {card.kind === 'ce' ? (
          <p className={cn('inline-block rounded-md border px-2.5 py-1 text-sm', RIGHT)}>
            Gabarito: <strong>{card.answer === 'C' ? 'Certo' : 'Errado'}</strong>
          </p>
        ) : null}
        {card.kind === 'mc' ? (
          <ul className="space-y-1.5">
            {card.options.map((opt, idx) => {
              const right = card.answer === String(idx);
              return (
                <li key={idx} className={cn('flex items-center gap-2.5 rounded-lg border px-3 py-2 text-sm', right ? RIGHT : 'border-border')}>
                  <span
                    className={cn(
                      'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                      right ? 'bg-emerald-600 text-white' : 'bg-muted',
                    )}
                  >
                    {LETTERS[idx]}
                  </span>
                  <CardHtml html={opt} className="min-w-0 flex-1" />
                  {right ? <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">correta</span> : null}
                </li>
              );
            })}
          </ul>
        ) : null}
      </Section>

      <Section title="Verso">
        {card.kind === 'open' ? <CardHtml html={card.back_html} className="text-[15px]" /> : null}
        {cardHtmlToText(card.comment_html) ? (
          <div className="rounded-md bg-accent/70 px-3 py-2.5 text-sm">
            <CardHtml html={card.comment_html} />
          </div>
        ) : (
          <p className="text-sm text-muted-foreground italic">sem comentário</p>
        )}
      </Section>

      <div className="flex flex-wrap gap-1.5">
        {card.origin === 'wrong' ? <Badge variant="danger">errou a questão</Badge> : null}
        {card.origin === 'doubt' ? <Badge variant="warning">acertou com dúvida</Badge> : null}
        {card.origin === null ? <Badge variant="muted">motivo não informado</Badge> : null}
        <Badge variant="muted">criado em {created}</Badge>
        <Badge variant="muted">{plural(answers, 'revisão', 'revisões')}</Badge>
        <Badge variant={errors ? 'danger' : 'muted'}>{plural(errors, 'erro', 'erros')}</Badge>
        <Badge variant={due.overdue ? 'danger' : 'muted'}>próxima revisão: {due.text}</Badge>
      </div>
    </>
  );
}
