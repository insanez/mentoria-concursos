import { addDaysToKey } from './domain';
import type { PlanStudy, RankLog } from './rank';

/** Quantos dias o gráfico do quadro "Hoje" mostra (hoje incluso). */
export const DAILY_STUDY_DAYS = 7;

export interface DailyStudyDay {
  date: string;
  questions: number;
  flashcards: number;
  minutes: number;
}

export interface DailyStudy {
  /** Do mais antigo para hoje (o último). */
  days: DailyStudyDay[];
  today: DailyStudyDay;
  /** Flashcards novos ou vencidos que ainda faltam estudar hoje. */
  cardsDue: number;
}

/**
 * Questões, flashcards e tempo por dia nos últimos 7 dias, para o cartão do topo.
 * `logs` já vem de `rankInput` (registros avulsos + sessões do plano + banco de questões).
 */
export function computeDailyStudy(
  studentId: string | null,
  logs: Pick<RankLog, 'logged_date' | 'total_questions'>[],
  plan: PlanStudy | undefined,
  todayKey: string,
): DailyStudy {
  const days = Array.from({ length: DAILY_STUDY_DAYS }, (_, i): DailyStudyDay => ({
    date: addDaysToKey(todayKey, i - (DAILY_STUDY_DAYS - 1)),
    questions: 0,
    flashcards: 0,
    minutes: 0,
  }));
  const byDate = new Map(days.map((d) => [d.date, d]));
  const add = (date: string, field: 'questions' | 'flashcards' | 'minutes', n: number) => {
    const day = byDate.get(date);
    if (day) day[field] += n;
  };
  for (const l of logs) add(l.logged_date, 'questions', l.total_questions);
  for (const s of plan?.sessions ?? []) if (s.student_id === studentId) add(s.session_date, 'minutes', s.minutes ?? 0);
  for (const t of plan?.times ?? []) if (t.student_id === studentId) add(t.date, 'minutes', t.minutes);
  for (const c of plan?.cards ?? []) if (c.student_id === studentId) add(c.date, 'flashcards', c.count);
  return {
    days,
    today: days[days.length - 1],
    cardsDue: plan?.cardsDue?.find((c) => c.student_id === studentId)?.count ?? 0,
  };
}

/** Horas no formato do cartão: 86h40, 3h, 45min. */
export function formatHours(total: number): string {
  const m = Math.max(0, Math.round(total));
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h === 0) return rest === 0 ? '0h' : `${rest}min`;
  return rest === 0 ? `${h}h` : `${h}h${String(rest).padStart(2, '0')}`;
}
