import { describe, expect, it } from 'vitest';
import { computeDailyStudy } from './daily-study';

const session = (student_id: string, session_date: string, minutes: number) => ({
  student_id, session_date, minutes, discipline_id: null, resolved: 10, wrong: 0, blank: 0,
});

describe('quadro Hoje', () => {
  it('soma por dia só o que é do aluno e ignora fora dos 7 dias', () => {
    const { days, today, cardsDue } = computeDailyStudy(
      'st',
      [
        { logged_date: '2027-01-02', total_questions: 20 },
        { logged_date: '2027-01-02', total_questions: 25 },
        { logged_date: '2026-12-27', total_questions: 7 },
        { logged_date: '2026-12-26', total_questions: 99 },
        { logged_date: '2027-01-03', total_questions: 99 },
      ],
      {
        goals: [],
        sessions: [session('st', '2027-01-02', 80), session('outro', '2027-01-02', 60)],
        cards: [
          { student_id: 'st', date: '2027-01-02', count: 18 },
          { student_id: 'outro', date: '2027-01-02', count: 5 },
        ],
        cardsDue: [{ student_id: 'outro', count: 3 }, { student_id: 'st', count: 12 }],
      },
      '2027-01-02',
    );
    expect(days).toHaveLength(7);
    expect(days[0]).toEqual({ date: '2026-12-27', questions: 7, flashcards: 0, minutes: 0 });
    expect(today).toEqual({ date: '2027-01-02', questions: 45, flashcards: 18, minutes: 80 });
    expect(cardsDue).toBe(12);
  });

  it('sem dados mostra zeros', () => {
    const r = computeDailyStudy('st', [], undefined, '2027-01-02');
    expect(r.today).toEqual({ date: '2027-01-02', questions: 0, flashcards: 0, minutes: 0 });
    expect(r.cardsDue).toBe(0);
  });
});
