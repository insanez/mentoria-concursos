import type { StudyActivity, StudyLog, Topic } from '../types/database';
import { addDaysToKey } from './domain';

export type Rank = 'E' | 'D' | 'C' | 'B' | 'A' | 'S';

export const RANKS: Rank[] = ['E', 'D', 'C', 'B', 'A', 'S'];
/** Ranks com critérios editáveis (o E é sempre o ponto de partida). */
export const EDITABLE_RANKS = ['D', 'C', 'B', 'A', 'S'] as const;
export type EditableRank = (typeof EDITABLE_RANKS)[number];

export interface RankCriteria {
  minQuestions: number;
  minAccuracy: number; // %
  minGoals: number; // %
  minSubjectAccuracy: number; // %, 0 = não exige
}

export interface RankSettings {
  /** Janela (em dias) usada para medir o rank. */
  windowDays: number;
  /** Dias seguidos abaixo do critério antes de cair um nível. */
  graceDays: number;
  /** Matérias com menos questões que isso na janela não contam para o piso por matéria. */
  subjectMinQuestions: number;
  /** Questões no dia para contar nos dias seguidos (streak). */
  streakDailyMin: number;
  criteria: Record<EditableRank, RankCriteria>;
}

export const DEFAULT_RANK_SETTINGS: RankSettings = {
  windowDays: 30,
  graceDays: 14,
  subjectMinQuestions: 20,
  streakDailyMin: 20,
  criteria: {
    D: { minQuestions: 300, minAccuracy: 0, minGoals: 0, minSubjectAccuracy: 0 },
    C: { minQuestions: 800, minAccuracy: 65, minGoals: 0, minSubjectAccuracy: 0 },
    B: { minQuestions: 1500, minAccuracy: 72, minGoals: 0, minSubjectAccuracy: 0 },
    A: { minQuestions: 2500, minAccuracy: 80, minGoals: 85, minSubjectAccuracy: 0 },
    S: { minQuestions: 3500, minAccuracy: 85, minGoals: 95, minSubjectAccuracy: 70 },
  },
};

const E_CRITERIA: RankCriteria = { minQuestions: 0, minAccuracy: 0, minGoals: 0, minSubjectAccuracy: 0 };

function criteriaOf(settings: RankSettings, rank: Rank): RankCriteria {
  return rank === 'E' ? E_CRITERIA : settings.criteria[rank];
}

/**
 * Valida e completa a configuração vinda do banco ou do formulário.
 * Lança Error com mensagem em português quando um número está fora do limite.
 */
export function normalizeRankSettings(raw: unknown): RankSettings {
  const src = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown, fallback: number, label: string, min: number, max: number): number => {
    if (v === undefined || v === null || v === '') return fallback;
    const n = typeof v === 'number' ? v : Number(v);
    if (!Number.isFinite(n) || !Number.isInteger(n) || n < min || n > max) {
      throw new Error(`${label}: use um número inteiro entre ${min} e ${max}.`);
    }
    return n;
  };
  const d = DEFAULT_RANK_SETTINGS;
  const rawCriteria = (typeof src.criteria === 'object' && src.criteria !== null ? src.criteria : {}) as Record<string, unknown>;
  const criteria = {} as Record<EditableRank, RankCriteria>;
  for (const r of EDITABLE_RANKS) {
    const c = (typeof rawCriteria[r] === 'object' && rawCriteria[r] !== null ? rawCriteria[r] : {}) as Record<string, unknown>;
    const def = d.criteria[r];
    criteria[r] = {
      minQuestions: num(c.minQuestions, def.minQuestions, `Rank ${r}, questões`, 0, 100000),
      minAccuracy: num(c.minAccuracy, def.minAccuracy, `Rank ${r}, % de acerto`, 0, 100),
      minGoals: num(c.minGoals, def.minGoals, `Rank ${r}, % das metas`, 0, 100),
      minSubjectAccuracy: num(c.minSubjectAccuracy, def.minSubjectAccuracy, `Rank ${r}, acerto mínimo por matéria`, 0, 100),
    };
  }
  return {
    windowDays: num(src.windowDays, d.windowDays, 'Período', 7, 90),
    graceDays: num(src.graceDays, d.graceDays, 'Dias até cair de nível', 1, 60),
    subjectMinQuestions: num(src.subjectMinQuestions, d.subjectMinQuestions, 'Questões mínimas por matéria', 0, 1000),
    streakDailyMin: num(src.streakDailyMin, d.streakDailyMin, 'Questões no dia para contar a sequência', 1, 1000),
    criteria,
  };
}

/** O que o rank e os dias seguidos usam de um registro de questões. */
export type RankLog = Pick<StudyLog, 'topic_id' | 'logged_date' | 'total_questions' | 'wrong_questions' | 'blank_questions'>;
export type RankActivity = Pick<StudyActivity, 'is_completed'>;
export type RankTopic = Pick<Topic, 'id' | 'subject_id'>;

/** Sessão de um plano semanal (de qualquer plano do aluno), como entra no rank. */
export interface PlanStudySession {
  student_id: string;
  /** Matéria da tarefa (null em revisão/complemento sem matéria). */
  discipline_id: string | null;
  session_date: string;
  resolved: number;
  wrong: number;
  blank: number;
  /** Tempo da sessão em minutos (0 quando o aluno não informou). */
  minutes?: number;
}

/** Blocos-base que o aluno enxerga no plano ativo e quantos já concluiu. */
export interface PlanStudyGoals {
  student_id: string;
  done: number;
  total: number;
}

export interface PlanStudy {
  sessions: PlanStudySession[];
  goals: PlanStudyGoals[];
  /**
   * Respostas do aluno no banco de questões, somadas por dia e matéria da lei (sem tempo).
   * Contam no total de questões, no acerto e nos dias seguidos, mas não nas metas do plano.
   */
  bank?: PlanStudySession[];
  /** Flashcards estudados por dia nos últimos dias (card diferente, como no ranking). */
  cards?: CardStudyDay[];
  /** Tempo de simulado, redação e flashcards, por dia (fora das sessões do plano). */
  times?: { student_id: string; date: string; minutes: number }[];
  /** Flashcards novos ou vencidos até o fim de hoje, por aluno. */
  cardsDue?: { student_id: string; count: number }[];
}

export interface CardStudyDay {
  student_id: string;
  date: string;
  count: number;
}

/** Sessões do plano e respostas do banco de questões de um aluno, juntas. */
export function studySessionsOf(plan: PlanStudy | undefined, studentId: string | null): PlanStudySession[] {
  if (!plan || !studentId) return [];
  return [...plan.sessions, ...(plan.bank ?? [])].filter((s) => s.student_id === studentId);
}

/** Questões e acertos do aluno no banco de questões. */
export function bankTotals(plan: PlanStudy | undefined, studentId: string | null): { resolved: number; correct: number } {
  const rows = (plan?.bank ?? []).filter((s) => s.student_id === studentId);
  const resolved = rows.reduce((n, s) => n + s.resolved, 0);
  const wrong = rows.reduce((n, s) => n + s.wrong + s.blank, 0);
  return { resolved, correct: resolved - wrong };
}

/**
 * Junta os registros de estudo avulsos com o plano semanal do aluno: cada sessão do plano (e cada
 * dia de respostas no banco de questões) vira um registro e cada bloco que ele enxerga vira uma meta.
 */
export function rankInput(
  studentId: string | null,
  base: { logs: RankLog[]; activities: RankActivity[]; topics: RankTopic[] },
  plan: PlanStudy | undefined,
): { logs: RankLog[]; activities: RankActivity[]; topics: RankTopic[] } {
  if (!plan || !studentId) return base;
  const key = (disciplineId: string) => `plano:${disciplineId}`;
  const sessions = studySessionsOf(plan, studentId);
  const disciplines = new Set(sessions.flatMap((s) => (s.discipline_id ? [key(s.discipline_id)] : [])));
  const goals = plan.goals.filter((g) => g.student_id === studentId);
  return {
    logs: [
      ...base.logs,
      ...sessions.map((s) => ({
        topic_id: s.discipline_id ? key(s.discipline_id) : '',
        logged_date: s.session_date,
        total_questions: s.resolved,
        wrong_questions: s.wrong,
        blank_questions: s.blank,
      })),
    ],
    activities: [
      ...base.activities,
      ...goals.flatMap((g) => Array.from({ length: g.total }, (_, i) => ({ is_completed: i < g.done }))),
    ],
    topics: [...base.topics, ...[...disciplines].map((id) => ({ id, subject_id: id }))],
  };
}

/** Horas estudadas e dias com estudo na janela do rank (cartão do topo). */
export interface StudyTime {
  minutes: number;
  activeDays: number;
}

/**
 * Soma o tempo das sessões do plano na janela do rank e conta os dias com algum estudo
 * (questões registradas ou sessão com tempo).
 */
export function computeStudyTime(
  studentId: string | null,
  logs: Pick<RankLog, 'logged_date' | 'total_questions'>[],
  plan: PlanStudy | undefined,
  todayKey: string,
  windowDays: number,
): StudyTime {
  const start = addDaysToKey(todayKey, -(windowDays - 1));
  const inWindow = (d: string) => d >= start && d <= todayKey;
  const days = new Set(logs.filter((l) => l.total_questions > 0 && inWindow(l.logged_date)).map((l) => l.logged_date));
  let minutes = 0;
  for (const s of plan?.sessions ?? []) {
    if (s.student_id !== studentId || !inWindow(s.session_date)) continue;
    const m = s.minutes ?? 0;
    minutes += m;
    if (m > 0) days.add(s.session_date);
  }
  for (const t of plan?.times ?? []) {
    if (t.student_id !== studentId || !inWindow(t.date)) continue;
    minutes += t.minutes;
    days.add(t.date);
  }
  return { minutes, activeDays: days.size };
}

export interface RankStats {
  questions: number;
  accuracy: number; // 0-100, ponderado
  goalsPercent: number; // 0-100
  weakestSubjectAccuracy: number | null;
}

export interface RankMissing {
  label: string;
  progress: number; // 0-1
}

export interface RankResult {
  rank: Rank;
  next: Rank | null;
  stats: RankStats;
  missing: RankMissing[];
  progressToNext: number; // 0-100
}

export function computeRankStats(
  logs: RankLog[],
  activities: RankActivity[],
  topics: RankTopic[],
  todayKey: string,
  settings: RankSettings = DEFAULT_RANK_SETTINGS,
): RankStats {
  const start = addDaysToKey(todayKey, -(settings.windowDays - 1));
  const subjectOf = new Map(topics.map((t) => [t.id, t.subject_id]));
  const bySubject = new Map<string, { total: number; correct: number }>();
  let total = 0;
  let correct = 0;
  for (const log of logs) {
    if (log.logged_date < start || log.logged_date > todayKey) continue;
    const ok = Math.max(0, log.total_questions - log.wrong_questions - log.blank_questions);
    total += log.total_questions;
    correct += ok;
    const subj = subjectOf.get(log.topic_id);
    if (subj) {
      const agg = bySubject.get(subj) ?? { total: 0, correct: 0 };
      agg.total += log.total_questions;
      agg.correct += ok;
      bySubject.set(subj, agg);
    }
  }
  let weakest: number | null = null;
  for (const agg of bySubject.values()) {
    if (agg.total === 0 || agg.total < settings.subjectMinQuestions) continue;
    const acc = (agg.correct / agg.total) * 100;
    if (weakest == null || acc < weakest) weakest = acc;
  }
  const done = activities.filter((a) => a.is_completed).length;
  return {
    questions: total,
    accuracy: total > 0 ? (correct / total) * 100 : 0,
    goalsPercent: activities.length > 0 ? (done / activities.length) * 100 : 0,
    weakestSubjectAccuracy: weakest,
  };
}

function missingFor(stats: RankStats, c: RankCriteria): RankMissing[] {
  const missing: RankMissing[] = [];
  if (stats.questions < c.minQuestions) {
    missing.push({
      label: `${(c.minQuestions - stats.questions).toLocaleString('pt-BR')} questões`,
      progress: stats.questions / c.minQuestions,
    });
  }
  if (stats.accuracy < c.minAccuracy) {
    missing.push({
      label: `acerto de ${c.minAccuracy}% (hoje ${Math.floor(stats.accuracy)}%)`,
      progress: stats.accuracy / c.minAccuracy,
    });
  }
  if (stats.goalsPercent < c.minGoals) {
    missing.push({
      label: `${c.minGoals}% das metas (hoje ${Math.floor(stats.goalsPercent)}%)`,
      progress: stats.goalsPercent / c.minGoals,
    });
  }
  if (
    c.minSubjectAccuracy > 0 &&
    (stats.weakestSubjectAccuracy == null || stats.weakestSubjectAccuracy < c.minSubjectAccuracy)
  ) {
    missing.push({
      label: `todas as matérias com ${c.minSubjectAccuracy}% ou mais`,
      progress: (stats.weakestSubjectAccuracy ?? 0) / c.minSubjectAccuracy,
    });
  }
  return missing;
}

function resultFor(stats: RankStats, idx: number, settings: RankSettings): RankResult {
  const next = RANKS[idx + 1] ?? null;
  if (!next) return { rank: RANKS[idx], next: null, stats, missing: [], progressToNext: 100 };
  const missing = missingFor(stats, criteriaOf(settings, next));
  // Progresso = o critério mais atrasado (é ele que segura a subida).
  const progressToNext = Math.round(Math.min(1, ...missing.map((m) => m.progress)) * 100);
  return { rank: RANKS[idx], next, stats, missing, progressToNext };
}

function rawRankIndex(stats: RankStats, settings: RankSettings): number {
  let idx = 0;
  for (let i = 1; i < RANKS.length; i++) {
    if (missingFor(stats, criteriaOf(settings, RANKS[i])).length === 0) idx = i;
    else break;
  }
  return idx;
}

/** Rank "bruto": só o que o aluno bate hoje, sem a regra de queda. */
export function computeRank(stats: RankStats, settings: RankSettings = DEFAULT_RANK_SETTINGS): RankResult {
  return resultFor(stats, rawRankIndex(stats, settings), settings);
}

/**
 * Rank com a regra de queda: sobe assim que bate todos os critérios;
 * só cai um nível depois de `graceDays` seguidos abaixo do critério do rank atual.
 * Sem guardar histórico: recalcula o rank "bruto" de cada dia recente.
 */
export function computeStudentRank(
  logs: RankLog[],
  activities: RankActivity[],
  topics: RankTopic[],
  todayKey: string,
  settings: RankSettings = DEFAULT_RANK_SETTINGS,
): RankResult {
  const stats = computeRankStats(logs, activities, topics, todayKey, settings);
  const todayIdx = rawRankIndex(stats, settings);
  let recentBest = todayIdx;
  let olderBest = -1;
  for (let d = 1; d < settings.graceDays * 2; d++) {
    const day = addDaysToKey(todayKey, -d);
    const idx = rawRankIndex(computeRankStats(logs, activities, topics, day, settings), settings);
    if (d < settings.graceDays) recentBest = Math.max(recentBest, idx);
    else olderBest = Math.max(olderBest, idx);
  }
  return resultFor(stats, Math.max(recentBest, olderBest - 1, 0), settings);
}
