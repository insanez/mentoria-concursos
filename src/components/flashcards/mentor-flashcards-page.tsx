import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Layers3 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { isLocalDevMode } from '@/lib/api';
import { formatDateBr } from '@/lib/domain';
import { buildSuggestions, sameText, sortDecks, type DeckCounts, type DeckFilter, type MentorDecks } from '@/lib/flashcard-deck';
import { flashcardsApi } from '@/lib/flashcards-api';
import { useMentoria } from '@/lib/mentoria-context';
import { useActivePlan } from '@/lib/use-active-plan';
import { DeckRow, DeckTableHeader, ErrorBox, Kpi, SectionTabs } from './deck-parts';
import { FlashcardStatsView } from './flashcard-stats-view';
import { MentorCardList } from './mentor-card-list';

/**
 * Flashcards do aluno ativo, vistos pelo mentor, que pode editar o conteúdo dos cards. Baixa só as
 * contagens; as linhas vêm ao abrir um baralho e o card completo ao abrir o pop-up.
 */
export function MentorFlashcardsPage() {
  const { activeStudentId, students } = useMentoria();
  const student = students.find((s) => s.id === activeStudentId);
  const { detail: plan } = useActivePlan(activeStudentId, true);
  const [data, setData] = useState<MentorDecks | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'decks' | 'stats'>('decks');
  /** Baralho aberto; `topic` ausente = a matéria inteira. */
  const [open, setOpen] = useState<DeckFilter | null>(null);
  const openRef = useRef<HTMLDivElement>(null);
  const scrollToOpen = useRef(false);

  const load = useCallback(async () => {
    if (isLocalDevMode || !activeStudentId) return;
    setError(null);
    try {
      setData(await flashcardsApi.mentorDecks(activeStudentId));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [activeStudentId]);
  useEffect(() => {
    void load();
  }, [load]);

  const decks = useMemo(() => {
    const order = [...(plan?.blocks ?? [])]
      .sort((a, b) => a.discipline_position - b.discipline_position)
      .map((b) => b.discipline_name);
    return sortDecks(data?.decks ?? [], order);
  }, [data, plan]);

  const suggestions = useMemo(
    () => buildSuggestions(plan?.blocks ?? [], decks.flatMap((d) => d.topics.map((t) => ({ subject: d.subject, topic: t.topic })))),
    [plan, decks],
  );

  // Veio das Estatísticas: leva a tela até o baralho aberto.
  useEffect(() => {
    if (tab !== 'decks' || !open || !scrollToOpen.current) return;
    scrollToOpen.current = false;
    openRef.current?.scrollIntoView?.({ block: 'start' });
  }, [tab, open]);

  if (isLocalDevMode) {
    return (
      <p className="text-sm text-muted-foreground">
        Os flashcards usam o banco D1. Rode <code>npm run cf:dev</code> para testá-los localmente.
      </p>
    );
  }
  if (!activeStudentId) {
    return <p className="text-sm text-muted-foreground">Escolha um aluno para ver os flashcards dele.</p>;
  }

  const isOpen = (f: DeckFilter) =>
    open !== null &&
    sameText(open.subject, f.subject) &&
    (open.topic === undefined) === (f.topic === undefined) &&
    sameText(open.topic, f.topic);

  const deck = (title: string, counts: DeckCounts, filter: DeckFilter, strong: boolean) => {
    const expanded = isOpen(filter);
    const toggle = () => setOpen(expanded ? null : filter);
    return (
      <div ref={expanded ? openRef : undefined} className="scroll-mt-16">
        <DeckRow
          title={title}
          counts={counts}
          strong={strong}
          indent={!strong}
          onOpen={toggle}
          action={
            <Button size="sm" variant="outline" aria-expanded={expanded} onClick={toggle}>
              {expanded ? 'Fechar' : 'Ver cards'}
            </Button>
          }
        />
        {expanded ? (
          <MentorCardList
            studentId={activeStudentId}
            subject={filter.subject}
            topic={filter.topic}
            suggestions={suggestions}
            onMoved={() => void load()}
          />
        ) : null}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-lg font-semibold">
          <Layers3 className="h-5 w-5" /> Flashcards{student ? ` de ${student.full_name}` : ''}
        </h1>
        <p className="text-xs text-muted-foreground">
          Cards criados pelo aluno a partir das questões que errou ou ficou em dúvida.
          {data?.exam_date ? ` Intervalos limitados à data da prova (${formatDateBr(data.exam_date)}).` : ''}
        </p>
      </div>
      <SectionTabs current={tab} onChange={setTab} />

      {tab === 'stats' ? (
        <FlashcardStatsView
          studentId={activeStudentId}
          isMentor
          reloadKey={data}
          onOpenDeck={(f) => {
            // Card sem assunto numa matéria sem assuntos: não há linha de assunto, abre a matéria.
            const topics = decks.find((d) => sameText(d.subject, f.subject))?.topics ?? [];
            const hasRow = f.topic != null || topics.length > 1;
            scrollToOpen.current = true;
            setOpen(f.topic !== undefined && hasRow ? { subject: f.subject, topic: f.topic } : { subject: f.subject });
            setTab('decks');
          }}
        />
      ) : (
        <>
          {error ? <ErrorBox>{error}</ErrorBox> : null}
          {!data && !error ? <p className="text-sm text-muted-foreground">Carregando...</p> : null}
          {data ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Kpi label="Para hoje" value={data.totals.fresh + data.totals.due} className="text-sky-600 dark:text-sky-400" />
              <Kpi label="Novos" value={data.totals.fresh} />
              <Kpi label="Atrasados" value={data.totals.overdue} className={data.totals.overdue ? 'text-rose-600 dark:text-rose-400' : ''} />
              <Kpi label="Respostas hoje" value={data.reviewed_today} />
            </div>
          ) : null}
          {data && decks.length === 0 ? (
            <Card>
              <CardContent className="py-8 text-center font-medium">O aluno ainda não criou cards.</CardContent>
            </Card>
          ) : null}
          {decks.length > 0 ? (
            <Card>
              <CardContent className="p-0">
                <DeckTableHeader />
                {decks.map((d) => (
                  <div key={d.subject} className="border-b border-border last:border-0">
                    {deck(d.subject, d, { subject: d.subject }, true)}
                    {d.topics.length > 1 || d.topics[0]?.topic ? (
                      <div className="bg-muted/30">
                        {d.topics.map((t) => (
                          <Fragment key={t.topic ?? '__sem'}>{deck(t.topic ?? 'Sem assunto', t, { subject: d.subject, topic: t.topic }, false)}</Fragment>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}
        </>
      )}
    </div>
  );
}
