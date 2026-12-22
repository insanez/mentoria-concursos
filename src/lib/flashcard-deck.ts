// Cálculos puros dos baralhos e da fila de estudo dos flashcards.
import type { Flashcard } from './flashcard-types';
import { formatInterval } from './srs';

/** O que as contagens dos baralhos precisam de cada card. */
export type DeckCard = Pick<Flashcard, 'subject' | 'topic' | 'state' | 'suspended' | 'due_at'>;

export interface DeckFilter {
  subject: string;
  topic?: string | null;
}

export interface DeckCounts {
  total: number;
  /** Novos ainda não estudados. */
  fresh: number;
  /** Já estudados e vencidos até o fim de hoje. */
  due: number;
  /** Revisões vencidas antes de hoje. */
  overdue: number;
  /** Cards que já passaram do aprendizado (em revisão). */
  learned: number;
}

export interface TopicDeck extends DeckCounts {
  topic: string | null;
}

export interface SubjectDeck extends DeckCounts {
  subject: string;
  topics: TopicDeck[];
}

/** Baralhos do aluno para o mentor: só contagens, sem o conteúdo dos cards. */
export interface MentorDecks {
  decks: SubjectDeck[];
  totals: DeckCounts;
  exam_date: string | null;
  reviewed_today: number;
}

const norm = (s: string | null | undefined) => (s ?? '').trim().toLocaleLowerCase('pt-BR');

export function sameText(a: string | null | undefined, b: string | null | undefined): boolean {
  return norm(a) === norm(b);
}

export function matchesFilter(card: Flashcard, filter: DeckFilter | null | undefined): boolean {
  if (!filter) return true;
  if (!sameText(card.subject, filter.subject)) return false;
  return filter.topic == null || sameText(card.topic, filter.topic);
}

/** Entra na sessão de hoje: não suspenso e novo ou vencendo até o fim do dia. */
export function isStudyable(card: Flashcard, dayEnd: string): boolean {
  return !card.suspended && (card.state === 'new' || card.due_at < dayEnd);
}

/** Cards do treino livre: todos os do assunto que não estão suspensos, mesmo os que só voltam outro dia. */
export function practiceCards(cards: Flashcard[], filter: DeckFilter | null): Flashcard[] {
  return cards.filter((c) => matchesFilter(c, filter) && !c.suspended);
}

export function countCards(cards: DeckCard[], dayStart: string, dayEnd: string): DeckCounts {
  const c: DeckCounts = { total: 0, fresh: 0, due: 0, overdue: 0, learned: 0 };
  for (const card of cards) {
    c.total += 1;
    if (card.state === 'review') c.learned += 1;
    if (card.suspended) continue;
    if (card.state === 'new') c.fresh += 1;
    else if (card.due_at < dayEnd) {
      c.due += 1;
      if (card.state === 'review' && card.due_at < dayStart) c.overdue += 1;
    }
  }
  return c;
}

const DAY_MS = 86_400_000;

/** Quando o card volta, em texto curto. Só revisão conta como atrasada, igual a `countCards`. */
export function dueLabel(
  card: Pick<Flashcard, 'state' | 'suspended' | 'due_at'>,
  dayStart: string,
  dayEnd: string,
): { text: string; overdue: boolean } {
  if (card.suspended) return { text: 'suspenso', overdue: false };
  if (card.state === 'new') return { text: 'novo', overdue: false };
  if (card.state === 'review' && card.due_at < dayStart) {
    const late = Math.ceil((Date.parse(dayStart) - Date.parse(card.due_at)) / DAY_MS);
    return { text: `atrasado ${late} ${late === 1 ? 'dia' : 'dias'}`, overdue: true };
  }
  if (card.due_at < dayEnd) return { text: 'hoje', overdue: false };
  const days = Math.floor((Date.parse(card.due_at) - Date.parse(dayEnd)) / DAY_MS) + 1;
  if (days < 30) return { text: `${days} ${days === 1 ? 'dia' : 'dias'}`, overdue: false };
  return { text: formatInterval(dayStart, card.due_at), overdue: false };
}

/** Ordena as matérias: as do plano primeiro, na ordem dele; o resto em ordem alfabética. */
export function sortDecks<T extends { subject: string }>(decks: T[], order: string[]): T[] {
  const rank = (s: string) => {
    const i = order.findIndex((o) => sameText(o, s));
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  return [...decks].sort((a, b) => rank(a.subject) - rank(b.subject) || a.subject.localeCompare(b.subject, 'pt-BR'));
}

/**
 * Baralhos por matéria e assunto. `order` (matérias do plano, na ordem dele) define a
 * ordem; o resto vem em ordem alfabética.
 */
export function buildDecks(cards: DeckCard[], dayStart: string, dayEnd: string, order: string[] = []): SubjectDeck[] {
  const bySubject = new Map<string, { subject: string; cards: DeckCard[] }>();
  for (const card of cards) {
    const key = norm(card.subject);
    if (!bySubject.has(key)) bySubject.set(key, { subject: card.subject, cards: [] });
    bySubject.get(key)!.cards.push(card);
  }
  return sortDecks([...bySubject.values()], order)
    .map(({ subject, cards: list }) => {
      const byTopic = new Map<string, { topic: string | null; cards: DeckCard[] }>();
      for (const card of list) {
        const key = norm(card.topic);
        if (!byTopic.has(key)) byTopic.set(key, { topic: card.topic, cards: [] });
        byTopic.get(key)!.cards.push(card);
      }
      const topics = [...byTopic.values()]
        .sort((a, b) => (a.topic === null ? 1 : b.topic === null ? -1 : a.topic.localeCompare(b.topic, 'pt-BR')))
        .map((t) => ({ topic: t.topic, ...countCards(t.cards, dayStart, dayEnd) }));
      return { subject, topics, ...countCards(list, dayStart, dayEnd) };
    });
}

/** Ordem de prioridade da fila: aprendendo (já vencido), revisões, novos, aprendendo adiantado. */
const LEARN_AHEAD_MS = 20 * 60_000;

export function pickNextCard(queue: Flashcard[], now: number): { card: Flashcard | null; waitUntil: string | null } {
  if (queue.length === 0) return { card: null, waitUntil: null };
  const byDue = (a: Flashcard, b: Flashcard) => a.due_at.localeCompare(b.due_at);
  const learning = queue.filter((c) => c.state === 'learning' || c.state === 'relearning').sort(byDue);
  const dueLearning = learning.find((c) => Date.parse(c.due_at) <= now);
  if (dueLearning) return { card: dueLearning, waitUntil: null };
  const review = queue.filter((c) => c.state === 'review').sort(byDue)[0];
  if (review) return { card: review, waitUntil: null };
  const fresh = queue.filter((c) => c.state === 'new').sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
  if (fresh) return { card: fresh, waitUntil: null };
  const ahead = learning.find((c) => Date.parse(c.due_at) <= now + LEARN_AHEAD_MS);
  if (ahead) return { card: ahead, waitUntil: null };
  return { card: null, waitUntil: learning[0]?.due_at ?? null };
}

/** Matérias e assuntos sugeridos no editor: os do plano (na ordem dele) e os dos cards já criados. */
export function buildSuggestions(
  blocks: { discipline_name: string; discipline_position: number; position: number; topic: string }[],
  cards: Pick<Flashcard, 'subject' | 'topic'>[],
): { subject: string; topics: string[] }[] {
  const map = new Map<string, { subject: string; topics: string[]; rank: number }>();
  const add = (subject: string, topic: string | null, rank: number) => {
    const key = norm(subject);
    if (!key) return;
    if (!map.has(key)) map.set(key, { subject, topics: [], rank });
    const entry = map.get(key)!;
    if (topic && !entry.topics.some((t) => sameText(t, topic))) entry.topics.push(topic);
  };
  [...blocks]
    .sort((a, b) => a.discipline_position - b.discipline_position || a.position - b.position)
    .forEach((b) => add(b.discipline_name, b.topic, b.discipline_position));
  cards.forEach((c) => add(c.subject, c.topic, Number.MAX_SAFE_INTEGER));
  return [...map.values()]
    .sort((a, b) => a.rank - b.rank || a.subject.localeCompare(b.subject, 'pt-BR'))
    .map(({ subject, topics }) => ({ subject, topics }));
}
