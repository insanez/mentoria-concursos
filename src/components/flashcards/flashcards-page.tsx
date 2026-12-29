import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Layers3, Pause, Pencil, Play, Plus, RotateCcw, Search, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { isLocalDevMode } from '@/lib/api';
import { cardHtmlToText } from '@/lib/card-html';
import { formatDateBr } from '@/lib/domain';
import {
  buildDecks,
  buildSuggestions,
  countCards,
  isStudyable,
  matchesFilter,
  practiceCards,
  type DeckCounts,
  type DeckFilter,
} from '@/lib/flashcard-deck';
import type { Flashcard, FlashcardList } from '@/lib/flashcard-types';
import { flashcardsApi } from '@/lib/flashcards-api';
import { formatInterval } from '@/lib/srs';
import { useActivePlan } from '@/lib/use-active-plan';
import { cn } from '@/lib/utils';
import { CardEditorDialog, type CardDefaults } from './card-editor-dialog';
import { DeckRow, DeckTableHeader, ErrorBox, Kpi, SectionTabs } from './deck-parts';
import { FlashcardStatsView } from './flashcard-stats-view';
import { StudySession } from './study-session';

/** Sem matéria = todos os cards (atalho "Estudar" do quadro Hoje). */
export interface FlashcardFocus extends Partial<DeckFilter> {
  /** Abrir direto a sessão de estudo. */
  study?: boolean;
  /** Abrir direto o treino livre (os de hoje já estão em dia). */
  practice?: boolean;
}

type View = { kind: 'decks' } | { kind: 'stats' } | { kind: 'cards'; filter: DeckFilter | null } | { kind: 'study'; filter: DeckFilter | null; queue: Flashcard[]; practice?: boolean };

/** Quantos cards a lista mostra por vez (o resto entra em "Mostrar mais"). */
const PAGE_SIZE = 60;

const KIND_SHORT: Record<Flashcard['kind'], string> = { ce: 'C/E', mc: 'A–E', open: 'Aberta' };

/** Flashcards do próprio aluno. O mentor usa MentorFlashcardsPage. */
export function FlashcardsPage({
  focus,
  onFocusHandled,
}: {
  focus?: FlashcardFocus | null;
  onFocusHandled?: () => void;
}) {
  const { detail: plan } = useActivePlan(null, false);
  const [data, setData] = useState<FlashcardList | null>(null);
  const [loading, setLoading] = useState(!isLocalDevMode);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>({ kind: 'decks' });
  const [editor, setEditor] = useState<{ card: Flashcard | null; defaults?: CardDefaults; apply?: (c: Flashcard) => void } | null>(null);
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [shown, setShown] = useState(PAGE_SIZE);

  const load = useCallback(async () => {
    if (isLocalDevMode) {
      setLoading(false);
      return null;
    }
    setError(null);
    try {
      const list = await flashcardsApi.list();
      setData(list);
      return list;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setLoading(!isLocalDevMode);
    setView({ kind: 'decks' });
    void load();
  }, [load]);

  const cards = useMemo(() => data?.cards ?? [], [data]);
  // Texto puro de cada card, calculado uma vez (a busca e a lista não reprocessam o HTML a cada tecla).
  const plain = useMemo(() => {
    const map = new Map<string, { front: string; search: string }>();
    for (const c of cards) {
      const front = cardHtmlToText(c.front_html);
      map.set(c.id, {
        front,
        search: `${front} ${cardHtmlToText(c.comment_html)} ${c.topic ?? ''}`.toLocaleLowerCase('pt-BR'),
      });
    }
    return map;
  }, [cards]);
  const cardFilter = view.kind === 'cards' ? view.filter : null;
  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLocaleLowerCase('pt-BR');
    return cards
      .filter((c) => matchesFilter(c, cardFilter))
      .filter((c) => !q || (plain.get(c.id)?.search ?? '').includes(q))
      .sort((a, b) => (a.topic ?? '').localeCompare(b.topic ?? '', 'pt-BR') || a.created_at.localeCompare(b.created_at));
  }, [cards, cardFilter, deferredQuery, plain]);
  useEffect(() => setShown(PAGE_SIZE), [cardFilter, deferredQuery]);
  const order = useMemo(() => {
    const seen: string[] = [];
    for (const b of [...(plan?.blocks ?? [])].sort((a, b) => a.discipline_position - b.discipline_position)) {
      if (!seen.includes(b.discipline_name)) seen.push(b.discipline_name);
    }
    return seen;
  }, [plan]);
  const decks = useMemo(
    () => (data ? buildDecks(cards, data.day_start, data.day_end, order) : []),
    [cards, data, order],
  );
  const totals = useMemo(() => (data ? countCards(cards, data.day_start, data.day_end) : null), [cards, data]);
  const suggestions = useMemo(() => buildSuggestions(plan?.blocks ?? [], cards), [plan, cards]);

  const startStudy = useCallback(
    (filter: DeckFilter | null, list: FlashcardList | null = data) => {
      if (!list) return;
      const queue = list.cards.filter((c) => matchesFilter(c, filter) && isStudyable(c, list.day_end));
      setView({ kind: 'study', filter, queue });
    },
    [data],
  );

  /** Treino livre: responde de novo sem gravar nada (agenda, estatísticas e ranking ficam iguais). */
  const startPractice = useCallback(
    (filter: DeckFilter | null, list: FlashcardList | null = data) => {
      if (!list) return;
      setView({ kind: 'study', filter, queue: practiceCards(list.cards, filter), practice: true });
    },
    [data],
  );

  // Atalho vindo do plano ("Fazer flashcards deste assunto").
  useEffect(() => {
    if (!focus || !data) return;
    const filter = focus.subject ? { subject: focus.subject, topic: focus.topic ?? null } : null;
    if (focus.study) startStudy(filter, data);
    else if (focus.practice) startPractice(filter, data);
    else setView({ kind: 'cards', filter });
    onFocusHandled?.();
  }, [focus, data, startStudy, startPractice, onFocusHandled]);

  const upsert = (card: Flashcard) =>
    setData((d) => (d ? { ...d, cards: d.cards.some((c) => c.id === card.id) ? d.cards.map((c) => (c.id === card.id ? card : c)) : [...d.cards, card] } : d));

  const act = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  if (isLocalDevMode) {
    return (
      <div className="space-y-2">
        <h1 className="text-lg font-semibold">Flashcards</h1>
        <p className="text-sm text-muted-foreground">
          Os flashcards usam o banco D1. Rode <code>npm run cf:dev</code> para testá-los localmente.
        </p>
      </div>
    );
  }

  const editorDialog = (
    <CardEditorDialog
      open={editor !== null}
      onOpenChange={(o) => !o && setEditor(null)}
      card={editor?.card ?? null}
      defaults={editor?.defaults}
      suggestions={suggestions}
      onSaved={(card) => {
        upsert(card);
        editor?.apply?.(card);
      }}
    />
  );

  if (view.kind === 'study' && data) {
    return (
      <>
        <StudySession
          initialQueue={view.queue}
          practice={view.practice}
          filter={view.filter}
          capAt={data.cap_at}
          examDate={data.exam_date}
          dayEnd={data.day_end}
          onReview={async (card, rating, correct) => {
            const updated = await flashcardsApi.review(card.id, { rating, correct });
            upsert(updated);
            setData((d) => (d ? { ...d, reviewed_today: d.reviewed_today + 1 } : d));
            return updated;
          }}
          onEdit={(card, apply) => setEditor({ card, apply })}
          onExit={() => {
            setView({ kind: 'decks' });
            void load();
          }}
        />
        {editorDialog}
      </>
    );
  }

  const header = (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h1 className="text-lg font-semibold flex items-center gap-2">
          <Layers3 className="h-5 w-5" /> Flashcards
        </h1>
        <p className="text-xs text-muted-foreground">
          Errou ou ficou em dúvida? Vira card. Revise todo dia o que está para hoje.
          {data?.exam_date ? ` Intervalos limitados à data da prova (${formatDateBr(data.exam_date)}).` : ''}
        </p>
      </div>
      <div className="flex w-full gap-2 sm:w-auto">
        <Button variant="outline" className="flex-1 sm:flex-none" onClick={() => setEditor({ card: null })}>
          <Plus className="h-4 w-4" /> Novo card
        </Button>
        <Button className="flex-1 sm:flex-none" disabled={!totals || totals.fresh + totals.due === 0} onClick={() => startStudy(null)}>
          <Play className="h-4 w-4" /> Estudar tudo{totals ? ` (${totals.fresh + totals.due})` : ''}
        </Button>
      </div>
    </div>
  );

  const errorBox = error ? <ErrorBox>{error}</ErrorBox> : null;

  const tabs = <SectionTabs current={view.kind} onChange={(kind) => setView({ kind })} />;

  if (view.kind === 'stats') {
    return (
      <div className="space-y-4">
        {header}
        {tabs}
        <FlashcardStatsView
          studentId={null}
          isMentor={false}
          reloadKey={data}
          onOpenDeck={(filter) => setView({ kind: 'cards', filter })}
        />
        {editorDialog}
      </div>
    );
  }

  if (view.kind === 'cards' && data) {
    const filter = view.filter;
    const list = filtered;
    const counts = countCards(cards.filter((c) => matchesFilter(c, filter)), data.day_start, data.day_end);
    const practice = practiceCards(cards, filter).length;
    return (
      <div className="space-y-4">
        {header}
        {errorBox}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Button variant="ghost" size="sm" onClick={() => setView({ kind: 'decks' })}>
              <ArrowLeft className="h-4 w-4" /> Baralhos
            </Button>
            <span className="text-sm font-semibold truncate">
              {filter ? filter.subject : 'Todos os cards'}
              {filter?.topic ? <span className="font-normal text-muted-foreground"> · {filter.topic}</span> : null}
            </span>
          </div>
          <div className="flex gap-2">
            {filter ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setEditor({ card: null, defaults: { subject: filter.subject, topic: filter.topic } })}
              >
                <Plus className="h-4 w-4" /> Card aqui
              </Button>
            ) : null}
            {counts.fresh + counts.due === 0 && practice > 0 ? (
              <Button size="sm" onClick={() => startPractice(filter)}>
                <RotateCcw className="h-4 w-4" /> Treinar de novo ({practice})
              </Button>
            ) : (
              <Button size="sm" disabled={counts.fresh + counts.due === 0} onClick={() => startStudy(filter)}>
                <Play className="h-4 w-4" /> Estudar ({counts.fresh + counts.due})
              </Button>
            )}
          </div>
        </div>
        {counts.fresh + counts.due === 0 && practice > 0 ? (
          <p className="text-xs text-muted-foreground">
            Os cards de hoje já estão em dia ✓ Eles voltam sozinhos na data de cada um. Se quiser, treine de novo agora: o treino não muda essas datas.
          </p>
        ) : null}
        <div className="relative max-w-sm">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input className="pl-8 text-base sm:text-sm" placeholder="Buscar nos cards..." value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <Card>
          <CardContent className="p-0">
            {list.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">Nenhum card aqui.</p>
            ) : (
              <ul className="divide-y divide-border">
                {list.slice(0, shown).map((c) => (
                  <li key={c.id} className={cn('flex flex-wrap items-center gap-2 px-3 py-2.5', c.suspended && 'opacity-60')}>
                    <div className="min-w-0 basis-full sm:basis-0 flex-1">
                      <p className="text-sm line-clamp-2 sm:line-clamp-1">{plain.get(c.id)?.front || '—'}</p>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {!filter?.topic && c.topic ? `${c.topic} · ` : ''}
                        {c.reps > 0 ? `${c.reps} ${c.reps === 1 ? 'resposta' : 'respostas'}` : 'nunca estudado'}
                        {c.lapses > 0 ? ` · ${c.lapses} ${c.lapses === 1 ? 'erro' : 'erros'}` : ''}
                      </p>
                    </div>
                    <Badge variant="outline" className="text-[10px]">
                      {KIND_SHORT[c.kind]}
                    </Badge>
                    <DueBadge card={c} dayEnd={data.day_end} now={data.server_now} />
                    <div className="ml-auto flex">
                      <Button size="icon" className="h-10 w-10 sm:h-8 sm:w-8" variant="ghost" aria-label="Editar card" title="Editar" onClick={() => setEditor({ card: c })}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="icon" className="h-10 w-10 sm:h-8 sm:w-8"
                        variant="ghost"
                        aria-label={c.suspended ? 'Reativar card' : 'Suspender card'}
                        title={c.suspended ? 'Reativar' : 'Suspender (não aparece no estudo)'}
                        onClick={() => act(async () => upsert(await flashcardsApi.setSuspended(c.id, !c.suspended)))}
                      >
                        {c.suspended ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                      </Button>
                      <Button
                        size="icon" className="h-10 w-10 sm:h-8 sm:w-8"
                        variant="ghost"
                        aria-label="Reiniciar card"
                        title="Reiniciar (volta a ser novo)"
                        onClick={() => {
                          if (window.confirm('Reiniciar este card? Ele volta a ser novo e recomeça os intervalos.')) {
                            void act(async () => upsert(await flashcardsApi.reset(c.id)));
                          }
                        }}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="icon" className="h-10 w-10 sm:h-8 sm:w-8"
                        variant="ghost"
                        aria-label="Apagar card"
                        title="Apagar"
                        onClick={() => {
                          if (window.confirm('Apagar este card? Não dá para desfazer.')) {
                            void act(async () => {
                              await flashcardsApi.remove(c.id);
                              setData((d) => (d ? { ...d, cards: d.cards.filter((x) => x.id !== c.id) } : d));
                            });
                          }
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {list.length > shown ? (
              <div className="border-t border-border p-3 text-center">
                <Button variant="outline" size="sm" onClick={() => setShown((n) => n + PAGE_SIZE)}>
                  Mostrar mais ({list.length - shown} restantes)
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>
        {editorDialog}
      </div>
    );
  }

  const deckAction = (counts: DeckCounts, filter: DeckFilter, strong = false) => {
    const today = counts.fresh + counts.due;
    const practice = today === 0 ? practiceCards(cards, filter).length : 0;
    if (practice > 0) {
      return (
        <Button size="sm" variant="outline" title="Em dia. O treino não muda a data de volta dos cards." onClick={() => startPractice(filter)}>
          Treinar ({practice})
        </Button>
      );
    }
    return today === 0 ? (
      <Button size="sm" variant="outline" onClick={() => setView({ kind: 'cards', filter })}>
        Ver cards
      </Button>
    ) : (
      <Button size="sm" variant={strong ? 'default' : 'outline'} onClick={() => startStudy(filter)}>
        Estudar ({today})
      </Button>
    );
  };

  return (
    <div className="space-y-4">
      {header}
      {tabs}
      {errorBox}
      {loading ? <p className="text-sm text-muted-foreground">Carregando...</p> : null}
      {totals ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Kpi label="Para hoje" value={totals.fresh + totals.due} className="text-sky-600 dark:text-sky-400" />
          <Kpi label="Novos" value={totals.fresh} />
          <Kpi label="Atrasados" value={totals.overdue} className={totals.overdue ? 'text-rose-600 dark:text-rose-400' : ''} />
          <Kpi label="Total de cards" value={totals.total} />
        </div>
      ) : null}

      {data && decks.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center space-y-2">
            <p className="font-medium">Você ainda não tem cards.</p>
            <p className="text-sm text-muted-foreground">
              Toda questão que você errar ou acertar com dúvida vira um card, com o comentário mais relevante.
            </p>
            <Button onClick={() => setEditor({ card: null })}>
              <Plus className="h-4 w-4" /> Criar o primeiro card
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {decks.length > 0 ? (
        <Card>
          <CardContent className="p-0">
            <DeckTableHeader />
            {decks.map((d) => (
              <div key={d.subject} className="border-b border-border last:border-0">
                <DeckRow
                  title={d.subject}
                  counts={d}
                  strong
                  onOpen={() => setView({ kind: 'cards', filter: { subject: d.subject } })}
                  action={deckAction(d, { subject: d.subject }, true)}
                />
                {d.topics.length > 1 || (d.topics.length === 1 && d.topics[0].topic) ? (
                  <div className="bg-muted/30">
                    {d.topics.map((t) => (
                      <DeckRow
                        key={t.topic ?? '__sem'}
                        title={t.topic ?? 'Sem assunto'}
                        counts={t}
                        indent
                        onOpen={() => setView({ kind: 'cards', filter: { subject: d.subject, topic: t.topic } })}
                        action={deckAction(t, { subject: d.subject, topic: t.topic })}
                      />
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}
      {editorDialog}
    </div>
  );
}

function DueBadge({ card, dayEnd, now }: { card: Flashcard; dayEnd: string; now: string }) {
  if (card.suspended) return <Badge variant="muted">suspenso</Badge>;
  if (card.state === 'new') return <Badge variant="secondary">novo</Badge>;
  if (card.due_at < dayEnd) return <Badge variant="danger">hoje</Badge>;
  return <Badge variant="muted">em {formatInterval(now, card.due_at)}</Badge>;
}
