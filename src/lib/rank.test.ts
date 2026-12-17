import { describe, expect, it } from 'vitest';
import type { StudyActivity, StudyLog, Topic } from '@/types/database';
import { addDaysToKey } from './domain';
import { computeRank, computeRankStats, computeStudentRank, computeStudyTime, normalizeRankSettings, rankInput, bankTotals } from './rank';
import { computeStreak } from './streak';

const topics = [
  { id: 't1', subject_id: 's1' },
  { id: 't2', subject_id: 's2' },
] as Topic[];

function log(date: string, total: number, wrong: number, topic = 't1'): StudyLog {
  return {
    id: `${date}-${topic}-${total}`, student_id: 'st', activity_id: null, topic_id: topic,
    logged_date: date, total_questions: total, wrong_questions: wrong, blank_questions: 0,
    notes: '', marks_theory_done: false, created_by: 'st', created_at: date, updated_at: date,
  };
}
const acts = (done: number, total: number) =>
  Array.from({ length: total }, (_, i) => ({ id: `a${i}`, is_completed: i < done })) as StudyActivity[];

const TODAY = '2026-12-14';

describe('rank', () => {
  it('começa no E e sobe ao bater os critérios', () => {
    expect(computeRank(computeRankStats([], [], topics, TODAY)).rank).toBe('E');
    const logs = [log(TODAY, 300, 200)];
    expect(computeRank(computeRankStats(logs, [], topics, TODAY)).rank).toBe('D');
    const c = [log(TODAY, 800, 280)]; // 65%
    expect(computeRank(computeRankStats(c, [], topics, TODAY)).rank).toBe('C');
  });

  it('usa só os últimos 30 dias', () => {
    const logs = [log(addDaysToKey(TODAY, -30), 1000, 0)];
    expect(computeRankStats(logs, [], topics, TODAY).questions).toBe(0);
  });

  it('A exige 85% das metas e S exige todas as matérias com 70%', () => {
    const logs = [log(TODAY, 2000, 200, 't1'), log(TODAY, 1600, 240, 't2')];
    expect(computeRank(computeRankStats(logs, acts(8, 10), topics, TODAY)).rank).toBe('B');
    expect(computeRank(computeRankStats(logs, acts(10, 10), topics, TODAY)).rank).toBe('S');
    const weak = [log(TODAY, 3400, 300, 't1'), log(TODAY, 200, 80, 't2')]; // t2 em 60%
    expect(computeRank(computeRankStats(weak, acts(10, 10), topics, TODAY)).rank).toBe('A');
  });

  it('só cai um nível depois de 2 semanas abaixo do critério', () => {
    // 1.000 questões a 70% há 20 dias = C naquela época; hoje a janela ainda tem as questões
    const old = addDaysToKey(TODAY, -20);
    const logs = [log(old, 800, 240)];
    // cai o acerto: questões recentes ruins
    const bad = [...logs, log(addDaysToKey(TODAY, -5), 200, 150)];
    expect(computeRank(computeRankStats(bad, [], topics, TODAY)).rank).toBe('D');
    // foi C até 5 dias atrás: mantém C
    expect(computeStudentRank(bad, [], topics, TODAY).rank).toBe('C');
    // 15+ dias abaixo: cai um nível só (C -> D), mesmo que o bruto seja E
    const gone = [log(addDaysToKey(TODAY, -25), 800, 240)];
    expect(computeRank(computeRankStats(gone, [], topics, TODAY)).rank).toBe('C');
    const later = addDaysToKey(TODAY, 20);
    expect(computeRank(computeRankStats(gone, [], topics, later)).rank).toBe('E');
    expect(computeStudentRank(gone, [], topics, later).rank).toBe('D');
  });
});

describe('critérios ajustáveis', () => {
  it('usa os números do mentor e recusa valores fora do limite', () => {
    const s = normalizeRankSettings({ criteria: { D: { minQuestions: 50 } } });
    expect(s.criteria.D.minQuestions).toBe(50);
    expect(s.criteria.C.minQuestions).toBe(800);
    expect(computeRank(computeRankStats([log(TODAY, 60, 0)], [], topics, TODAY, s), s).rank).toBe('D');
    expect(() => normalizeRankSettings({ windowDays: 0 })).toThrow('Período');
    expect(() => normalizeRankSettings({ criteria: { A: { minAccuracy: 120 } } })).toThrow('Rank A');
  });
});

describe('rank com o plano semanal', () => {
  const session = (student: string, date: string, resolved: number, wrong: number, discipline: string | null = 'd1') => ({
    student_id: student, discipline_id: discipline, session_date: date, resolved, wrong, blank: 0,
  });

  it('soma as sessões do plano aos registros avulsos, só do aluno, sem precisar de confirmação', () => {
    const plan = {
      sessions: [session('st', TODAY, 20, 5), session('outro', TODAY, 500, 0)],
      goals: [{ student_id: 'st', done: 1, total: 4 }, { student_id: 'outro', done: 9, total: 9 }],
    };
    const input = rankInput('st', { logs: [log(TODAY, 10, 0)], activities: [], topics }, plan);
    const stats = computeRankStats(input.logs, input.activities, input.topics, TODAY);
    expect(stats.questions).toBe(30);
    expect(stats.accuracy).toBeCloseTo((25 / 30) * 100);
    expect(stats.goalsPercent).toBe(25);
    const streak = computeStreak(input.logs, TODAY, 20);
    expect(streak.todayQuestions).toBe(30);
    expect(streak.current).toBe(1);
  });

  it('o piso por matéria usa a disciplina do plano; sessão sem matéria só soma no total', () => {
    const plan = {
      sessions: [session('st', TODAY, 40, 4, 'd1'), session('st', TODAY, 40, 20, 'd2'), session('st', TODAY, 40, 40, null)],
      goals: [],
    };
    const input = rankInput('st', { logs: [], activities: [], topics }, plan);
    const stats = computeRankStats(input.logs, input.activities, input.topics, TODAY);
    expect(stats.questions).toBe(120);
    expect(stats.weakestSubjectAccuracy).toBe(50);
  });

  it('as respostas no banco de questões somam no total, no acerto e nos dias seguidos, mas não nas metas', () => {
    const plan = {
      sessions: [session('st', TODAY, 10, 2)],
      goals: [{ student_id: 'st', done: 1, total: 2 }],
      bank: [session('st', TODAY, 15, 5), session('outro', TODAY, 99, 0)],
    };
    const input = rankInput('st', { logs: [], activities: [], topics }, plan);
    const stats = computeRankStats(input.logs, input.activities, input.topics, TODAY);
    expect(stats.questions).toBe(25);
    expect(stats.accuracy).toBeCloseTo((18 / 25) * 100);
    expect(stats.goalsPercent).toBe(50);
    expect(computeStreak(input.logs, TODAY, 20).todayQuestions).toBe(25);
    expect(bankTotals(plan, 'st')).toEqual({ resolved: 15, correct: 10 });
  });

  it('sem dados do plano (modo local) nada muda', () => {
    const base = { logs: [log(TODAY, 10, 0)], activities: [], topics };
    expect(rankInput('st', base, undefined)).toBe(base);
  });
});

describe('horas e dias de estudo do cartão do topo', () => {
  const session = (date: string, minutes: number, student = 'st') => ({
    student_id: student, discipline_id: 'd1', session_date: date, resolved: 0, wrong: 0, blank: 0, minutes,
  });

  it('soma só as sessões do aluno dentro da janela e conta cada dia uma vez', () => {
    const plan = {
      goals: [],
      sessions: [
        session(TODAY, 90),
        session(TODAY, 30),
        session(addDaysToKey(TODAY, -29), 40),
        session(addDaysToKey(TODAY, -30), 600), // fora da janela de 30 dias
        session(TODAY, 999, 'outro'),
      ],
    };
    const logs = [log(addDaysToKey(TODAY, -3), 20, 5), log(TODAY, 10, 0)];
    expect(computeStudyTime('st', logs, plan, TODAY, 30)).toEqual({ minutes: 160, activeDays: 3 });
  });

  it('sem plano nem registros dá zero', () => {
    expect(computeStudyTime('st', [], undefined, TODAY, 30)).toEqual({ minutes: 0, activeDays: 0 });
  });
});
