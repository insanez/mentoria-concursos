// Estatísticas dos flashcards: calculadas no Worker a partir do histórico de respostas
// (flashcard_reviews) e do estado atual dos cards. Função pura, testada sem banco.
import { cardHtmlToText } from './card-html';
import type { Flashcard, FlashcardKind } from './flashcard-types';
import { addDaysIso, zoneOffsetMs } from './srs';

/** Intervalo (dias) a partir do qual um card conta como "maduro", como no Anki. */
export const MATURE_DAYS = 21;
export const DAILY_WINDOW = 30;
export const FORECAST_DAYS = 14;

export interface ReviewRow {
  card_id: string;
  rating: number;
  correct: number | null;
  reviewed_at: string;
}

/** Agregados que o banco já devolve somados, para não trafegar um ano de respostas. */
export interface ReviewAggregates {
  all_time: RateWindow;
  /** Respostas e acertos de cada card (todo o histórico). */
  per_card: Map<string, RateWindow>;
  /** Dias (YYYY-MM-DD, fuso do app) em que houve estudo, para as sequências. */
  study_days: string[];
}

export interface DayCount {
  date: string;
  total: number;
  correct: number;
}

export interface RateWindow {
  answered: number;
  correct: number;
}

export interface SubjectStats {
  subject: string;
  cards: number;
  mature: number;
  lapses: number;
  answered: number;
  correct: number;
}

export interface HardCard {
  id: string;
  subject: string;
  topic: string | null;
  kind: FlashcardKind;
  text: string;
  lapses: number;
  answered: number;
  correct: number;
}

export interface FlashcardStats {
  today: string;
  today_stats: RateWindow;
  week: RateWindow;
  month: RateWindow;
  all_time: RateWindow;
  streak: number;
  best_streak: number;
  days_studied_month: number;
  states: { new: number; learning: number; young: number; mature: number; suspended: number };
  ratings_month: { again: number; hard: number; good: number; easy: number };
  daily: DayCount[];
  forecast: { date: string; count: number }[];
  subjects: SubjectStats[];
  hardest: HardCard[];
}

/** Acertou? ce/mc gravam `correct`; na pergunta aberta vale a avaliação (Errei = errou). */
export function isHit(r: Pick<ReviewRow, 'rating' | 'correct'>): boolean {
  return r.correct === null || r.correct === undefined ? r.rating > 1 : r.correct === 1;
}

/**
 * Converte instantes em datas locais. O Intl é lento para milhares de chamadas, então usamos o
 * deslocamento do fuso (o horário de Brasília não tem horário de verão) e só caímos no Intl se o
 * deslocamento mudar dentro da janela analisada.
 */
function dayInZone(timeZone: string, today: string) {
  const fmt = dateFormatter(timeZone);
  const ref = Date.parse(`${today}T12:00:00Z`);
  const offset = zoneOffsetMs(new Date(ref), timeZone);
  const stable = offset === zoneOffsetMs(new Date(ref - 400 * 86_400_000), timeZone) && offset === zoneOffsetMs(new Date(ref + 400 * 86_400_000), timeZone);
  if (!stable) return (iso: string) => fmt.format(new Date(iso));
  return (iso: string) => {
    const ms = Date.parse(iso);
    return Number.isNaN(ms) ? fmt.format(new Date(iso)) : new Date(ms + offset).toISOString().slice(0, 10);
  };
}

function dateFormatter(timeZone: string) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
}

function bump(w: RateWindow, hit: boolean) {
  w.answered += 1;
  if (hit) w.correct += 1;
}

/** Monta os agregados a partir das respostas brutas (usado nos testes e como referência). */
export function aggregateReviews(reviews: ReviewRow[], timeZone: string): ReviewAggregates {
  const fmt = dateFormatter(timeZone);
  const all: RateWindow = { answered: 0, correct: 0 };
  const perCard = new Map<string, RateWindow>();
  const days = new Set<string>();
  for (const r of reviews) {
    const hit = isHit(r);
    bump(all, hit);
    const pc = perCard.get(r.card_id) ?? { answered: 0, correct: 0 };
    bump(pc, hit);
    perCard.set(r.card_id, pc);
    days.add(fmt.format(new Date(r.reviewed_at)));
  }
  return { all_time: all, per_card: perCard, study_days: [...days] };
}

/**
 * `recent`: só as respostas dos últimos 30 dias (gráfico diário, janelas e avaliações).
 * `agg`: totais do histórico inteiro, já somados no banco.
 */
export function computeFlashcardStats(
  cards: Flashcard[],
  recent: ReviewRow[],
  agg: ReviewAggregates,
  today: string,
  timeZone: string,
): FlashcardStats {
  const dayOf = dayInZone(timeZone, today);
  const weekStart = addDaysIso(today, -6);
  const monthStart = addDaysIso(today, -(DAILY_WINDOW - 1));

  const todayStats: RateWindow = { answered: 0, correct: 0 };
  const week: RateWindow = { answered: 0, correct: 0 };
  const month: RateWindow = { answered: 0, correct: 0 };
  const ratings = { again: 0, hard: 0, good: 0, easy: 0 };
  const perDay = new Map<string, DayCount>();
  const perCard = agg.per_card;
  const studiedDays = new Set(agg.study_days);

  for (const r of recent) {
    const hit = isHit(r);
    const day = dayOf(r.reviewed_at);
    if (day === today) bump(todayStats, hit);
    if (day >= weekStart) bump(week, hit);
    if (day >= monthStart) {
      bump(month, hit);
      const d = perDay.get(day) ?? { date: day, total: 0, correct: 0 };
      d.total += 1;
      if (hit) d.correct += 1;
      perDay.set(day, d);
      if (r.rating === 1) ratings.again += 1;
      else if (r.rating === 2) ratings.hard += 1;
      else if (r.rating === 3) ratings.good += 1;
      else ratings.easy += 1;
    }
  }

  const daily: DayCount[] = [];
  for (let i = DAILY_WINDOW - 1; i >= 0; i--) {
    const date = addDaysIso(today, -i);
    daily.push(perDay.get(date) ?? { date, total: 0, correct: 0 });
  }

  // Sequência: dias seguidos com estudo até hoje (ou até ontem, se hoje ainda não estudou).
  let streak = 0;
  let cursor = studiedDays.has(today) ? today : addDaysIso(today, -1);
  while (studiedDays.has(cursor)) {
    streak += 1;
    cursor = addDaysIso(cursor, -1);
  }
  let best = 0;
  for (const day of studiedDays) {
    if (studiedDays.has(addDaysIso(day, -1))) continue; // só começa a contar no 1º dia de cada sequência
    let len = 0;
    let d = day;
    while (studiedDays.has(d)) {
      len += 1;
      d = addDaysIso(d, 1);
    }
    best = Math.max(best, len);
  }
  let daysStudiedMonth = 0;
  for (const day of studiedDays) if (day >= monthStart && day <= today) daysStudiedMonth += 1;

  const states = { new: 0, learning: 0, young: 0, mature: 0, suspended: 0 };
  const forecastMap = new Map<string, number>();
  const lastForecast = addDaysIso(today, FORECAST_DAYS - 1);
  const subjects = new Map<string, SubjectStats>();
  for (const c of cards) {
    const key = c.subject.trim().toLocaleLowerCase('pt-BR');
    const s = subjects.get(key) ?? { subject: c.subject, cards: 0, mature: 0, lapses: 0, answered: 0, correct: 0 };
    s.cards += 1;
    s.lapses += c.lapses;
    if (c.state === 'review' && c.interval_days >= MATURE_DAYS) s.mature += 1;
    subjects.set(key, s);

    if (c.suspended) {
      states.suspended += 1;
      continue;
    }
    if (c.state === 'new') states.new += 1;
    else if (c.state === 'learning' || c.state === 'relearning') states.learning += 1;
    else if (c.interval_days >= MATURE_DAYS) states.mature += 1;
    else states.young += 1;

    if (c.state !== 'new') {
      // Atrasados entram em hoje.
      const due = dayOf(c.due_at);
      const day = due < today ? today : due;
      if (day <= lastForecast) forecastMap.set(day, (forecastMap.get(day) ?? 0) + 1);
    }
  }

  // Acerto por matéria nos últimos 30 dias.
  const cardSubject = new Map(cards.map((c) => [c.id, c.subject.trim().toLocaleLowerCase('pt-BR')]));
  for (const r of recent) {
    if (dayOf(r.reviewed_at) < monthStart) continue;
    const key = cardSubject.get(r.card_id);
    const s = key ? subjects.get(key) : undefined;
    if (s) bump(s, isHit(r));
  }

  const forecast = Array.from({ length: FORECAST_DAYS }, (_, i) => {
    const date = addDaysIso(today, i);
    return { date, count: forecastMap.get(date) ?? 0 };
  });

  const hardest: HardCard[] = cards
    .map((c) => ({ c, pc: perCard.get(c.id) ?? { answered: 0, correct: 0 } }))
    .filter(({ pc }) => pc.answered - pc.correct > 0)
    .sort(
      (a, b) =>
        b.pc.answered - b.pc.correct - (a.pc.answered - a.pc.correct) ||
        b.c.lapses - a.c.lapses ||
        a.pc.correct / a.pc.answered - b.pc.correct / b.pc.answered,
    )
    .slice(0, 5)
    // Texto puro só dos 5 escolhidos (converter o HTML de todos os cards custaria caro).
    .map(({ c, pc }) => ({
      id: c.id,
      subject: c.subject,
      topic: c.topic,
      kind: c.kind,
      text: cardHtmlToText(c.front_html).slice(0, 180),
      lapses: c.lapses,
      answered: pc.answered,
      correct: pc.correct,
    }));

  return {
    today,
    today_stats: todayStats,
    week,
    month,
    all_time: agg.all_time,
    streak,
    best_streak: best,
    days_studied_month: daysStudiedMonth,
    states,
    ratings_month: ratings,
    daily,
    forecast,
    subjects: [...subjects.values()].sort((a, b) => a.subject.localeCompare(b.subject, 'pt-BR')),
    hardest,
  };
}

/** Percentual inteiro de acerto, ou null sem respostas. */
export function hitRate(w: RateWindow): number | null {
  return w.answered ? Math.round((w.correct / w.answered) * 100) : null;
}
