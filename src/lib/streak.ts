import { addDaysToKey, parseDateKey } from './domain';
import type { RankLog } from './rank';

/** Questões no dia para ele contar na sequência. */
export const STREAK_DAILY_MIN = 20;
/** Dias seguidos cumpridos para ganhar 1 congelamento. */
export const STREAK_FREEZE_EVERY = 7;
/** Máximo de congelamentos guardados. */
export const STREAK_FREEZE_MAX = 2;

export type StreakDayStatus = 'done' | 'frozen' | 'missed' | 'today';

export interface StreakResult {
  current: number;
  best: number;
  freezes: number;
  todayQuestions: number;
  dailyMin: number;
  /** Últimos 7 dias, terminando hoje. weekday: 0 = domingo. */
  week: { date: string; weekday: number; status: StreakDayStatus }[];
}

/**
 * Sequência de dias com a meta mínima de questões batida.
 * Um dia sem meta gasta um congelamento (se houver) em vez de zerar a sequência.
 * O dia de hoje ainda em aberto não quebra a sequência.
 */
export function computeStreak(logs: Pick<RankLog, 'logged_date' | 'total_questions'>[], todayKey: string, dailyMin = STREAK_DAILY_MIN): StreakResult {
  const perDay = new Map<string, number>();
  for (const l of logs) {
    if (l.logged_date > todayKey) continue;
    perDay.set(l.logged_date, (perDay.get(l.logged_date) ?? 0) + l.total_questions);
  }
  const todayQuestions = perDay.get(todayKey) ?? 0;
  const statusByDay = new Map<string, StreakDayStatus>();
  let current = 0;
  let best = 0;
  let freezes = 0;
  let doneInRow = 0;

  const first = [...perDay.keys()].sort()[0];
  if (first) {
    for (let day = first; day <= todayKey; day = addDaysToKey(day, 1)) {
      const met = (perDay.get(day) ?? 0) >= dailyMin;
      if (met) {
        current += 1;
        doneInRow += 1;
        if (doneInRow % STREAK_FREEZE_EVERY === 0) freezes = Math.min(STREAK_FREEZE_MAX, freezes + 1);
        statusByDay.set(day, 'done');
      } else if (day === todayKey) {
        statusByDay.set(day, 'today');
      } else if (current > 0 && freezes > 0) {
        freezes -= 1;
        doneInRow = 0;
        statusByDay.set(day, 'frozen');
      } else {
        current = 0;
        doneInRow = 0;
        statusByDay.set(day, 'missed');
      }
      best = Math.max(best, current);
    }
  }

  const week = Array.from({ length: 7 }, (_, i) => {
    const date = addDaysToKey(todayKey, i - 6);
    const status: StreakDayStatus = statusByDay.get(date) ?? (date === todayKey ? 'today' : 'missed');
    return { date, weekday: parseDateKey(date).getDay(), status };
  });

  return { current, best, freezes, todayQuestions, dailyMin, week };
}
