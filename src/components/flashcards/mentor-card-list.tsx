import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cardHtmlToText, cardRowText } from '@/lib/card-html';
import { dueLabel, sameText } from '@/lib/flashcard-deck';
import type { Flashcard, FlashcardOrigin, MentorCardFilter, MentorCardPage } from '@/lib/flashcard-types';
import { flashcardsApi } from '@/lib/flashcards-api';
import { cn } from '@/lib/utils';
import type { SubjectSuggestion } from './card-editor-dialog';
import { MentorCardDialog } from './mentor-card-dialog';

const FILTERS: { id: MentorCardFilter; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'ce', label: 'C/E' },
  { id: 'mc', label: 'Múltipla' },
  { id: 'open', label: 'Aberta' },
  { id: 'most_wrong', label: 'Mais errados' },
  { id: 'no_comment', label: 'Sem comentário' },
];
const KIND_SHORT = { ce: 'C/E', mc: 'Múltipla', open: 'Aberta' } as const;

const ORIGINS: { id: FlashcardOrigin | null; label: string; dot: string }[] = [
  { id: 'wrong', label: 'errou a questão', dot: 'bg-rose-500' },
  { id: 'doubt', label: 'acertou com dúvida', dot: 'bg-amber-400' },
  { id: null, label: 'motivo não informado', dot: 'bg-slate-300 dark:bg-slate-600' },
];

/**
 * Cards de uma matéria ou assunto, uma linha por card e 30 por vez.
 * Use `key` por baralho: trocar de baralho recomeça a lista.
 */
export function MentorCardList({
  studentId,
  subject,
  topic,
  suggestions,
  onMoved,
}: {
  studentId: string;
  subject: string;
  topic?: string | null;
  suggestions: SubjectSuggestion[];
  /** Um card mudou de matéria ou assunto: as contagens dos baralhos precisam ser refeitas. */
  onMoved: () => void;
}) {
  const [filter, setFilter] = useState<MentorCardFilter>('all');
  const [page, setPage] = useState<MentorCardPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  // Resposta de um filtro antigo que chega atrasada é ignorada.
  const request = useRef(0);
  // Cards editados desde a última página: podem ter saído do filtro e deslocado as próximas linhas.
  const edited = useRef(new Set<string>());
  // O que refazer ao fechar o pop-up (antes disso a lista mudaria embaixo dele).
  const stale = useRef({ list: false, decks: false });

  /** Busca uma página; devolve a lista já somada, ou null se falhou ou ficou velha. */
  const fetchPage = useCallback(
    async (previous: MentorCardPage | null) => {
      const id = ++request.current;
      setLoading(true);
      setError(null);
      try {
        // Recua uma linha por card editado; o que vier repetido sai logo abaixo.
        const offset = Math.max(0, (previous?.next_offset ?? 0) - edited.current.size);
        const next = await flashcardsApi.mentorCards(studentId, { subject, topic, filter, offset });
        if (id !== request.current) return null;
        edited.current.clear();
        // O aluno pode criar cards entre uma página e outra: não repete linha.
        const seen = new Set(previous?.rows.map((r) => r.id));
        const merged = { ...next, rows: [...(previous?.rows ?? []), ...next.rows.filter((r) => !seen.has(r.id))] };
        setPage(merged);
        return merged;
      } catch (err) {
        if (id === request.current) setError(err instanceof Error ? err.message : String(err));
        return null;
      } finally {
        if (id === request.current) setLoading(false);
      }
    },
    [studentId, subject, topic, filter],
  );

  useEffect(() => {
    setPage(null);
    edited.current.clear();
    void fetchPage(null);
    return () => {
      request.current += 1;
    };
  }, [fetchPage]);

  const rows = page?.rows ?? [];
  // Card editado que saiu do filtro continua na tela até fechar o pop-up.
  const total = Math.max(page?.total ?? 0, rows.length);
  const hasMore = page !== null && page.next_offset !== null;
  const current = open === null ? null : (rows[open] ?? null);

  const goNext = async () => {
    if (open === null || loading) return;
    if (open + 1 < rows.length) {
      setOpen(open + 1);
      return;
    }
    const merged = await fetchPage(page);
    if (merged && open + 1 < merged.rows.length) setOpen((now) => (now === open ? open + 1 : now));
  };

  const onEdited = (card: Flashcard, before: Flashcard) => {
    edited.current.add(card.id);
    setPage((p) =>
      p && { ...p, rows: p.rows.map((r) => (r.id === card.id ? { ...r, kind: card.kind, origin: card.origin, front: cardRowText(card.front_html) } : r)) },
    );
    const moved = !sameText(card.subject, before.subject) || !sameText(card.topic, before.topic);
    const leftFilter = filter === 'no_comment' ? cardHtmlToText(card.comment_html) !== '' : ['ce', 'mc', 'open'].includes(filter) && card.kind !== filter;
    if (moved) stale.current.decks = true;
    if (moved || leftFilter) stale.current.list = true;
  };

  const closeDialog = () => {
    setOpen(null);
    const { list, decks } = stale.current;
    stale.current = { list: false, decks: false };
    if (list) {
      edited.current.clear();
      void fetchPage(null);
    }
    if (decks) onMoved();
  };

  return (
    <div className="space-y-2 border-t border-border bg-background px-3 py-3">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar cards">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={cn(
              'cursor-pointer touch-manipulation rounded-full border px-2.5 py-1 text-xs',
              filter === f.id
                ? 'border-primary/40 bg-accent font-medium text-accent-foreground'
                : 'border-border text-muted-foreground hover:text-foreground',
            )}
          >
            {f.label}
          </button>
        ))}
      </div>

      {page && rows.length === 0 ? <p className="py-2 text-sm text-muted-foreground">Nenhum card neste filtro.</p> : null}
      {page && rows.length > 0 ? (
        <ul className="divide-y divide-border overflow-hidden rounded-md border border-border bg-card">
          {rows.map((r, i) => {
            const origin = ORIGINS.find((o) => o.id === r.origin) ?? ORIGINS[2];
            const due = dueLabel(r, page.day_start, page.day_end);
            return (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => setOpen(i)}
                  className={cn(
                    'flex w-full cursor-pointer items-center gap-2 px-2.5 py-2 text-left hover:bg-accent/50 touch-manipulation',
                    r.suspended && 'opacity-60',
                  )}
                >
                  <span className={cn('h-2 w-2 shrink-0 rounded-full', origin.dot)} title={origin.label}>
                    <span className="sr-only">{origin.label}</span>
                  </span>
                  <Badge variant="outline" className="shrink-0 px-1.5 text-[10px]">
                    {KIND_SHORT[r.kind]}
                  </Badge>
                  <span className="min-w-0 flex-1 truncate text-sm">{r.front || '—'}</span>
                  <span className="flex shrink-0 gap-x-2 text-[11px] whitespace-nowrap tabular-nums max-sm:flex-col max-sm:items-end">
                    <span className={r.errors > 0 ? 'font-medium text-rose-600 dark:text-rose-400' : 'text-muted-foreground'}>errou {r.errors}×</span>
                    <span className={cn('sm:min-w-16 sm:text-right', due.overdue ? 'text-rose-600 dark:text-rose-400' : 'text-muted-foreground')}>
                      {due.text}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}

      {error ? (
        <p className="text-xs text-rose-600 dark:text-rose-400">
          {error}{' '}
          <button type="button" className="cursor-pointer underline" onClick={() => void fetchPage(page)}>
            Tentar de novo
          </button>
        </p>
      ) : null}
      {loading && !page ? <p className="py-2 text-sm text-muted-foreground">Carregando cards…</p> : null}

      {page && rows.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>
            Mostrando {rows.length} de {total}
          </span>
          {hasMore ? (
            <Button variant="outline" size="sm" disabled={loading} onClick={() => void fetchPage(page)}>
              {loading ? 'Carregando…' : 'Carregar mais 30'}
            </Button>
          ) : null}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
        {ORIGINS.map((o) => (
          <span key={o.label} className="inline-flex items-center gap-1.5">
            <span className={cn('h-2 w-2 rounded-full', o.dot)} aria-hidden="true" /> {o.label}
          </span>
        ))}
      </div>

      {open !== null && current && page ? (
        <MentorCardDialog
          studentId={studentId}
          cardId={current.id}
          position={open + 1}
          total={total}
          suggestions={suggestions}
          onPrev={open > 0 ? () => setOpen(open - 1) : null}
          onNext={open + 1 < rows.length || hasMore ? () => void goNext() : null}
          onEdited={onEdited}
          onClose={closeDialog}
        />
      ) : null}
    </div>
  );
}
