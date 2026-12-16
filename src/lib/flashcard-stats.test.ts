import { describe, expect, it } from 'vitest';
import { aggregateReviews, computeFlashcardStats as compute, hitRate, isHit, type ReviewRow } from './flashcard-stats';
import type { Flashcard } from './flashcard-types';

const TZ = 'America/Sao_Paulo';

function card(over: Partial<Flashcard>): Flashcard {
  return {
    id: 'c', student_id: 's', subject: 'Penal', topic: null, kind: 'ce', front_html: '<b>Texto</b>', back_html: '',
    comment_html: '', options: [], answer: 'C', origin: null, suspended: false, state: 'new', step: 0, ease: 2.5,
    interval_days: 0, due_at: '2026-12-12T12:00:00.000Z', reps: 0, lapses: 0, last_reviewed_at: null,
    created_at: '2026-12-01T12:00:00.000Z', updated_at: '2026-12-01T12:00:00.000Z', ...over,
  };
}
const rev = (card_id: string, day: string, hit: boolean, rating = hit ? 3 : 1): ReviewRow => ({
  card_id, rating, correct: hit ? 1 : 0, reviewed_at: `${day}T15:00:00.000Z`,
});

const computeFlashcardStats = (cards: Flashcard[], reviews: ReviewRow[], today: string, tz: string) =>
  compute(cards, reviews, aggregateReviews(reviews, tz), today, tz);

describe('estatísticas dos flashcards', () => {
  it('pergunta aberta conta acerto pela avaliação', () => {
    expect(isHit({ rating: 1, correct: null })).toBe(false);
    expect(isHit({ rating: 2, correct: null })).toBe(true);
    expect(isHit({ rating: 3, correct: 0 })).toBe(false);
    expect(hitRate({ answered: 0, correct: 0 })).toBeNull();
    expect(hitRate({ answered: 3, correct: 2 })).toBe(67);
  });

  it('sequência, melhor sequência, janelas e fuso', () => {
    const reviews = [
      rev('a', '2026-11-01', true), rev('a', '2026-11-02', true), rev('a', '2026-11-03', true), rev('a', '2026-11-04', false),
      rev('a', '2026-12-10', true), rev('a', '2026-12-11', false), rev('a', '2026-12-12', true),
      // 01:30 UTC do dia 13 ainda é dia 12 em São Paulo
      { card_id: 'a', rating: 3, correct: 1, reviewed_at: '2026-12-13T01:30:00.000Z' },
    ];
    const s = computeFlashcardStats([card({ id: 'a' })], reviews, '2026-12-12', TZ);
    expect(s.streak).toBe(3);
    expect(s.best_streak).toBe(4);
    expect(s.today_stats).toEqual({ answered: 2, correct: 2 });
    expect(s.week).toEqual({ answered: 4, correct: 3 });
    expect(s.month.answered).toBe(4);
    expect(s.days_studied_month).toBe(3);
    // sem estudo hoje, a sequência termina ontem
    expect(computeFlashcardStats([], reviews.slice(0, 6), '2026-12-12', TZ).streak).toBe(2);
    expect(computeFlashcardStats([], reviews.slice(0, 5), '2026-12-12', TZ).streak).toBe(0);
  });

  it('estados, previsão com atrasados em hoje e cards difíceis', () => {
    const cards = [
      card({ id: 'n' }),
      card({ id: 'l', state: 'learning', due_at: '2026-12-12T13:00:00.000Z' }),
      card({ id: 'y', state: 'review', interval_days: 5, due_at: '2026-12-01T12:00:00.000Z' }),
      card({ id: 'm', state: 'review', interval_days: 30, due_at: '2026-12-15T12:00:00.000Z', subject: 'Processo' }),
      card({ id: 'x', state: 'review', interval_days: 30, suspended: true }),
      card({ id: 'f', state: 'review', interval_days: 60, due_at: '2027-03-01T12:00:00.000Z' }),
    ];
    const s = computeFlashcardStats(cards, [rev('y', '2026-12-11', false), rev('y', '2026-12-12', false), rev('m', '2026-12-12', true)], '2026-12-12', TZ);
    expect(s.states).toEqual({ new: 1, learning: 1, young: 1, mature: 2, suspended: 1 });
    expect(s.forecast).toHaveLength(14);
    expect(s.forecast[0]).toEqual({ date: '2026-12-12', count: 2 });
    expect(s.forecast[3]).toEqual({ date: '2026-12-15', count: 1 });
    expect(s.forecast.reduce((t, d) => t + d.count, 0)).toBe(3);
    expect(s.hardest.map((h) => [h.id, h.answered, h.correct, h.text])).toEqual([['y', 2, 0, 'Texto']]);
    const penal = s.subjects.find((x) => x.subject === 'Penal')!;
    expect(penal).toMatchObject({ cards: 5, answered: 2, correct: 0, mature: 2 });
  });
});
