import { describe, expect, it } from 'vitest';
import type { StudyLog } from '@/types/database';
import { addDaysToKey } from './domain';
import { computeStreak } from './streak';

const TODAY = '2026-12-16'; // quarta
const log = (date: string, total: number) => ({ logged_date: date, total_questions: total }) as StudyLog;
const days = (from: number, to: number, total = 25) =>
  Array.from({ length: to - from + 1 }, (_, i) => log(addDaysToKey(TODAY, -(to - i)), total));

describe('streak', () => {
  it('conta dias com a meta mínima e hoje em aberto não quebra', () => {
    const r = computeStreak([...days(1, 5), log(TODAY, 10)], TODAY);
    expect(r.current).toBe(5);
    expect(r.todayQuestions).toBe(10);
    expect(r.week.map((d) => d.status)).toEqual(['missed', 'done', 'done', 'done', 'done', 'done', 'today']);
    expect(r.week[6].weekday).toBe(3);
  });

  it('dia abaixo do mínimo zera sem congelamento', () => {
    const r = computeStreak([...days(4, 6), log(addDaysToKey(TODAY, -3), 5), ...days(1, 2)], TODAY);
    expect(r.current).toBe(2);
    expect(r.best).toBe(3);
  });

  it('7 dias seguidos dão 1 congelamento, que cobre 1 falta', () => {
    const logs = [...days(10, 16), ...days(1, 8)]; // falta no dia -9
    const r = computeStreak(logs, TODAY);
    expect(r.current).toBe(15);
    expect(r.freezes).toBe(1); // gastou 1, ganhou outro com mais 7 dias
  });
});
