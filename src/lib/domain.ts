import type {
  Exam,
  StudyActivity,
  StudyLog,
  Subject,
  SubjectMetrics,
  Topic,
  TopicMetrics,
  WeeklyEvolutionPoint,
} from '../types/database';

export function toDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getTodayKey(): string {
  return toDateKey(new Date());
}

export function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function addDaysToKey(dateKey: string, days: number): string {
  const d = parseDateKey(dateKey);
  d.setDate(d.getDate() + days);
  return toDateKey(d);
}

export function getWeekStart(dateKey: string): string {
  const d = parseDateKey(dateKey);
  const day = d.getDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diffToMonday);
  return toDateKey(d);
}

export function getWeekDays(weekStartKey: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDaysToKey(weekStartKey, i));
}

export function formatDateBr(dateKey: string | null | undefined): string {
  if (!dateKey) return '—';
  const parts = dateKey.split('-');
  if (parts.length !== 3) return dateKey;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatShortDateBr(dateKey: string): string {
  const parts = dateKey.split('-');
  if (parts.length !== 3) return dateKey;
  return `${parts[2]}/${parts[1]}`;
}

const WEEKDAYS_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const WEEKDAYS_LONG = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
];

export function formatWeekdayShort(dateKey: string): string {
  return WEEKDAYS_SHORT[parseDateKey(dateKey).getDay()] ?? '';
}

export function formatWeekdayLong(dateKey: string): string {
  return WEEKDAYS_LONG[parseDateKey(dateKey).getDay()] ?? '';
}

export function computeCorrectQuestions(
  total: number,
  wrong: number,
  blank = 0,
): number {
  const safeTotal = Math.max(0, Math.floor(total));
  const safeWrong = Math.max(0, Math.floor(wrong));
  const safeBlank = Math.max(0, Math.floor(blank));
  return Math.max(0, safeTotal - safeWrong - safeBlank);
}

export function computeAccuracyPercent(
  total: number,
  correct: number,
): number | null {
  if (total <= 0) return null;
  return Math.round((correct / total) * 1000) / 10;
}

export function formatAccuracy(percent: number | null): string {
  if (percent === null) return '—';
  return `${percent.toFixed(percent % 1 === 0 ? 0 : 1).replace('.', ',')}%`;
}

/**
 * Calcula metricas individuais de cada assunto sem contabilizar questoes em duplicidade.
 * Cada registro de study_logs pertence a exatamente um topic_id.
 */
export function computeTopicMetricsMap(
  topics: Topic[],
  activities: StudyActivity[],
  logs: StudyLog[],
): Map<string, TopicMetrics> {
  const map = new Map<string, TopicMetrics>();

  for (const t of topics) {
    map.set(t.id, {
      topicId: t.id,
      totalQuestions: 0,
      wrongQuestions: 0,
      blankQuestions: 0,
      correctQuestions: 0,
      accuracyPercent: null,
      revisions: t.manual_revisions || 0,
      lastStudiedAt: t.manual_last_studied_at || null,
    });
  }

  for (const log of logs) {
    const entry = map.get(log.topic_id);
    if (!entry) continue;
    entry.totalQuestions += log.total_questions;
    entry.wrongQuestions += log.wrong_questions;
    entry.blankQuestions += log.blank_questions;
    entry.correctQuestions += computeCorrectQuestions(
      log.total_questions,
      log.wrong_questions,
      log.blank_questions,
    );
    if (
      log.logged_date &&
      (!entry.lastStudiedAt || log.logged_date > entry.lastStudiedAt)
    ) {
      entry.lastStudiedAt = log.logged_date;
    }
  }

  for (const act of activities) {
    const entry = map.get(act.topic_id);
    if (!entry) continue;
    if (act.is_completed && act.activity_type === 'revisao') {
      entry.revisions += 1;
    }
    const completionDate = act.completed_at ?? act.scheduled_date;
    if (
      act.is_completed &&
      completionDate &&
      (!entry.lastStudiedAt || completionDate > entry.lastStudiedAt)
    ) {
      entry.lastStudiedAt = completionDate;
    }
  }

  for (const entry of map.values()) {
    entry.accuracyPercent = computeAccuracyPercent(
      entry.totalQuestions,
      entry.correctQuestions,
    );
  }

  return map;
}

/**
 * Identifica assuntos folha (assuntos sem subtopicos) para calcular progresso real do edital
 * sem distorcao por cabecalhos de grupos.
 */
export function getLeafTopicIds(topics: Topic[]): Set<string> {
  const parentIds = new Set<string>();
  for (const t of topics) {
    if (t.parent_id) parentIds.add(t.parent_id);
  }
  const leafIds = new Set<string>();
  for (const t of topics) {
    if (!parentIds.has(t.id)) {
      leafIds.add(t.id);
    }
  }
  return leafIds;
}

export function computeSubjectMetricsMap(
  subjects: Subject[],
  topics: Topic[],
  topicMetrics: Map<string, TopicMetrics>,
): Map<string, SubjectMetrics> {
  const leafIds = getLeafTopicIds(topics);
  const map = new Map<string, SubjectMetrics>();

  for (const s of subjects) {
    map.set(s.id, {
      subjectId: s.id,
      totalTopics: 0,
      studiedTopics: 0,
      inProgressTopics: 0,
      notStartedTopics: 0,
      completionPercent: 0,
      totalQuestions: 0,
      wrongQuestions: 0,
      blankQuestions: 0,
      correctQuestions: 0,
      accuracyPercent: null,
    });
  }

  for (const t of topics) {
    const sm = map.get(t.subject_id);
    if (!sm) continue;

    // Soma questoes de cada topic exatamente uma vez
    const tm = topicMetrics.get(t.id);
    if (tm) {
      sm.totalQuestions += tm.totalQuestions;
      sm.wrongQuestions += tm.wrongQuestions;
      sm.blankQuestions += tm.blankQuestions;
      sm.correctQuestions += tm.correctQuestions;
    }

    // Progresso do edital conta assuntos folha
    if (leafIds.has(t.id)) {
      sm.totalTopics += 1;
      if (t.status === 'estudado') sm.studiedTopics += 1;
      else if (t.status === 'em_andamento') sm.inProgressTopics += 1;
      else sm.notStartedTopics += 1;
    }
  }

  for (const sm of map.values()) {
    sm.completionPercent =
      sm.totalTopics > 0
        ? Math.round((sm.studiedTopics / sm.totalTopics) * 1000) / 10
        : 0;
    sm.accuracyPercent = computeAccuracyPercent(
      sm.totalQuestions,
      sm.correctQuestions,
    );
  }

  return map;
}

export interface OverallSummary {
  editalPercent: number;
  totalLeafTopics: number;
  studiedLeafTopics: number;
  questionsToday: number;
  questionsThisWeek: number;
  totalQuestions: number;
  totalCorrect: number;
  totalWrong: number;
  totalBlank: number;
  overallAccuracy: number | null;
  completedActivities: number;
  pendingActivities: number;
}

export function computeOverallSummary(
  topics: Topic[],
  activities: StudyActivity[],
  logs: StudyLog[],
  todayKey: string,
): OverallSummary {
  const leafIds = getLeafTopicIds(topics);
  let totalLeafTopics = 0;
  let studiedLeafTopics = 0;

  for (const t of topics) {
    if (leafIds.has(t.id)) {
      totalLeafTopics += 1;
      if (t.status === 'estudado') studiedLeafTopics += 1;
    }
  }

  const weekStart = getWeekStart(todayKey);
  const weekEnd = addDaysToKey(weekStart, 6);

  let questionsToday = 0;
  let questionsThisWeek = 0;
  let totalQuestions = 0;
  let totalCorrect = 0;
  let totalWrong = 0;
  let totalBlank = 0;

  for (const log of logs) {
    const correct = computeCorrectQuestions(
      log.total_questions,
      log.wrong_questions,
      log.blank_questions,
    );
    totalQuestions += log.total_questions;
    totalCorrect += correct;
    totalWrong += log.wrong_questions;
    totalBlank += log.blank_questions;

    if (log.logged_date === todayKey) {
      questionsToday += log.total_questions;
    }
    if (log.logged_date >= weekStart && log.logged_date <= weekEnd) {
      questionsThisWeek += log.total_questions;
    }
  }

  let completedActivities = 0;
  let pendingActivities = 0;
  for (const act of activities) {
    if (act.is_completed) completedActivities += 1;
    else pendingActivities += 1;
  }

  return {
    editalPercent:
      totalLeafTopics > 0
        ? Math.round((studiedLeafTopics / totalLeafTopics) * 1000) / 10
        : 0,
    totalLeafTopics,
    studiedLeafTopics,
    questionsToday,
    questionsThisWeek,
    totalQuestions,
    totalCorrect,
    totalWrong,
    totalBlank,
    overallAccuracy: computeAccuracyPercent(totalQuestions, totalCorrect),
    completedActivities,
    pendingActivities,
  };
}

export function computeWeeklyEvolution(
  logs: StudyLog[],
  maxWeeks = 10,
): WeeklyEvolutionPoint[] {
  const buckets = new Map<
    string,
    { total: number; correct: number; wrong: number }
  >();

  for (const log of logs) {
    if (log.total_questions <= 0 || !log.logged_date) continue;
    const weekStart = getWeekStart(log.logged_date);
    const prev = buckets.get(weekStart) ?? { total: 0, correct: 0, wrong: 0 };
    prev.total += log.total_questions;
    prev.wrong += log.wrong_questions;
    prev.correct += computeCorrectQuestions(
      log.total_questions,
      log.wrong_questions,
      log.blank_questions,
    );
    buckets.set(weekStart, prev);
  }

  const sortedWeeks = Array.from(buckets.keys()).sort();
  const recentWeeks = sortedWeeks.slice(-maxWeeks);

  return recentWeeks.map((weekStart) => {
    const b = buckets.get(weekStart)!;
    const acc = computeAccuracyPercent(b.total, b.correct) ?? 0;
    return {
      weekStart,
      weekLabel: formatShortDateBr(weekStart),
      totalQuestions: b.total,
      correctQuestions: b.correct,
      wrongQuestions: b.wrong,
      accuracyPercent: acc,
    };
  });
}

export function getActiveExam(exams: Exam[]): Exam | null {
  if (exams.length === 0) return null;
  return exams.find((e) => e.is_active) ?? exams[0];
}

export type RankTier = 'E' | 'D' | 'C' | 'B' | 'A' | 'S';

export const RANK_ORDER: RankTier[] = ['E', 'D', 'C', 'B', 'A', 'S'];

export interface RankTierDefinition {
  tier: RankTier;
  title: string;
  minEdital: number;
  minAccuracy: number;
  minCompletedFallback?: number;
}

export const RANK_DEFINITIONS: RankTierDefinition[] = [
  { tier: 'E', title: 'Iniciante', minEdital: 0, minAccuracy: 0 },
  {
    tier: 'D',
    title: 'Base em Formação',
    minEdital: 15,
    minAccuracy: 0,
    minCompletedFallback: 2,
  },
  { tier: 'C', title: 'Intermediário', minEdital: 35, minAccuracy: 65 },
  { tier: 'B', title: 'Avançado', minEdital: 55, minAccuracy: 72 },
  { tier: 'A', title: 'Competitivo', minEdital: 75, minAccuracy: 78 },
  { tier: 'S', title: 'Pronto para a Prova', minEdital: 90, minAccuracy: 82 },
];

export interface StudentRankProfile {
  rank: RankTier;
  title: string;
  nextRank: RankTier | null;
  nextTitle: string | null;
  nextRequirementText: string;
  progressToNextPercent: number;
  streakDays: number;
  points: number;
}

export function computeStudyStreakDays(
  activities: StudyActivity[],
  logs: StudyLog[],
  todayKey: string,
): number {
  const activeDays = new Set<string>();
  for (const log of logs) {
    if (log.logged_date) activeDays.add(log.logged_date);
  }
  for (const act of activities) {
    if (act.is_completed && act.completed_at) {
      activeDays.add(act.completed_at.slice(0, 10));
    }
  }
  if (activeDays.size === 0) return 0;

  let cursor = activeDays.has(todayKey)
    ? todayKey
    : addDaysToKey(todayKey, -1);
  if (!activeDays.has(cursor)) return 0;

  let streak = 0;
  while (activeDays.has(cursor)) {
    streak += 1;
    cursor = addDaysToKey(cursor, -1);
  }
  return streak;
}

export function getGoalRankMeta(activity: StudyActivity): {
  shortRank: string;
  missionLabel: string;
  points: number;
} {
  if (activity.activity_type === 'simulado') {
    return {
      shortRank: 'Avaliação Rank B',
      missionLabel: 'Simulado Rank B',
      points: 150,
    };
  }
  if (activity.activity_type === 'questoes') {
    return {
      shortRank: 'Rank C',
      missionLabel: 'Missão Rank C',
      points: 80,
    };
  }
  if (activity.activity_type === 'revisao') {
    return {
      shortRank: 'Rank C',
      missionLabel: 'Missão Rank C',
      points: 75,
    };
  }
  return {
    shortRank: 'Rank D',
    missionLabel: 'Missão Rank D',
    points: 60,
  };
}

export function computeStudentRankProfile(
  summary: OverallSummary,
  activities: StudyActivity[],
  logs: StudyLog[],
  todayKey: string,
): StudentRankProfile {
  const acc = summary.overallAccuracy ?? 0;
  let currentIdx = 0;

  for (let i = 1; i < RANK_DEFINITIONS.length; i++) {
    const def = RANK_DEFINITIONS[i];
    const meetsEditalAndAcc =
      summary.editalPercent >= def.minEdital && acc >= def.minAccuracy;
    const meetsFallback =
      def.minCompletedFallback != null &&
      summary.completedActivities >= def.minCompletedFallback;
    if (meetsEditalAndAcc || meetsFallback) {
      currentIdx = i;
    } else {
      break;
    }
  }

  const currentDef = RANK_DEFINITIONS[currentIdx];
  const nextDef = RANK_DEFINITIONS[currentIdx + 1] ?? null;

  let progressToNextPercent = 100;
  let nextRequirementText = 'Rank máximo atingido — foco em manter a constância.';

  if (nextDef) {
    const editalRatio =
      nextDef.minEdital > 0
        ? Math.min(1, summary.editalPercent / nextDef.minEdital)
        : 1;
    const accRatio =
      nextDef.minAccuracy > 0 ? Math.min(1, acc / nextDef.minAccuracy) : 1;
    const combined =
      nextDef.minAccuracy > 0 ? editalRatio * 0.6 + accRatio * 0.4 : editalRatio;
    progressToNextPercent = Math.max(5, Math.min(99, Math.round(combined * 100)));

    nextRequirementText =
      nextDef.minAccuracy > 0
        ? `${nextDef.minEdital}% do edital + ${nextDef.minAccuracy}% de acerto`
        : `${nextDef.minEdital}% do edital (ou ${nextDef.minCompletedFallback ?? 2} metas concluídas)`;
  }

  let points = 0;
  for (const act of activities) {
    if (act.is_completed) {
      points += getGoalRankMeta(act).points;
    }
  }
  points += Math.floor(summary.totalQuestions / 2);

  return {
    rank: currentDef.tier,
    title: currentDef.title,
    nextRank: nextDef?.tier ?? null,
    nextTitle: nextDef?.title ?? null,
    nextRequirementText,
    progressToNextPercent,
    streakDays: computeStudyStreakDays(activities, logs, todayKey),
    points,
  };
}

export interface ParsedTopicItem {
  title: string;
  subtopics: string[];
}

export interface ParsedSubjectBlock {
  name: string;
  topics: ParsedTopicItem[];
}

function isLikelyHeadingLine(trimmed: string): boolean {
  if (!trimmed) return false;
  if (/^#{1,4}\s+/.test(trimmed)) return true;
  if (/^([-*•–—]|\d+[.)]|\d+\.\d+|[ivxlcdm]+[.)-]|\(?[a-z]\))\s+/i.test(trimmed)) {
    return false;
  }
  if (trimmed.endsWith(':') && trimmed.length <= 95) return true;
  const letters = trimmed.replace(/[^A-Za-zÀ-ÖØ-öø-ÿ]/g, '');
  if (
    letters.length >= 3 &&
    letters === letters.toUpperCase() &&
    trimmed.length <= 95 &&
    !/[.;!?]$/.test(trimmed)
  ) {
    return true;
  }
  return false;
}

function normalizeSyllabusInput(rawText: string): string[] {
  const rawLines = rawText.replace(/\r\n/g, '\n').split('\n');

  // 1. Rejunta quebras de linha artificiais vindas de PDF
  const rejoined: string[] = [];
  for (let i = 0; i < rawLines.length; i++) {
    const current = rawLines[i];
    const trimmed = current.trim();
    if (!trimmed) {
      rejoined.push('');
      continue;
    }

    if (
      rejoined.length > 0 &&
      rejoined[rejoined.length - 1].trim() !== '' &&
      !isLikelyHeadingLine(rejoined[rejoined.length - 1].trim()) &&
      !isLikelyHeadingLine(trimmed) &&
      !/^([-*•–—]|\d+(?:\.\d+)*[.):\s]|[IVXLCDM]+\s*[-.)]|\(?[a-z]\))\s*/i.test(
        trimmed,
      )
    ) {
      const prev = rejoined[rejoined.length - 1];
      const prevTrimmed = prev.trim();
      const prevEndedClean = /[.;:!?]$/.test(prevTrimmed);
      const startsLowerOrConnector =
        /^[a-záéíóúâêôãõç0-9(,)/]/.test(trimmed) ||
        /^(e|ou|de|da|do|das|dos|em|no|na|nos|nas|para|com|por|sobre|ao|aos|à|às)\b/i.test(
          trimmed,
        );

      if (!prevEndedClean && startsLowerOrConnector) {
        if (prevTrimmed.endsWith('-') && /^[a-záéíóúâêôãõç]/i.test(trimmed)) {
          rejoined[rejoined.length - 1] = `${prevTrimmed.slice(0, -1)}${trimmed}`;
        } else {
          rejoined[rejoined.length - 1] = `${prevTrimmed} ${trimmed}`;
        }
        continue;
      }
    }

    rejoined.push(current);
  }

  // 2. Expande blocos corridos numerados (padrao Cebraspe/FGV)
  const expanded: string[] = [];
  for (const line of rejoined) {
    const trimmed = line.trim();
    if (!trimmed) {
      expanded.push('');
      continue;
    }

    // Caso "DIREITO PENAL: 1 Aplicacao... 1.1 Principios... 2 Teoria..."
    let working = trimmed;
    const headerWithInlineItems = working.match(
      /^([A-ZÀ-Ý0-9\s/&-]{3,80}):\s+(.+)$/,
    );
    if (
      headerWithInlineItems &&
      !/^https?$/i.test(headerWithInlineItems[1].trim()) &&
      (/(?:^|\s)\d+(?:\.\d+)*\.?\s+[A-ZÁÉÍÓÚÂÊÔÃÕÇ(]/.test(
        headerWithInlineItems[2],
      ) ||
        headerWithInlineItems[2].includes(';'))
    ) {
      expanded.push(`${headerWithInlineItems[1].trim()}:`);
      working = headerWithInlineItems[2].trim();
    }

    // Quebra itens numerados na mesma linha apos pontuacao (. ; :)
    const splitNumbered = working.replace(
      /([.;:])\s+(?=(?:\d+(?:\.\d+)*)\.?[\s)]+[A-ZÁÉÍÓÚÂÊÔÃÕÇ(])/g,
      '$1\n',
    );
    const numberedLines = splitNumbered.split('\n');

    if (
      numberedLines.length === 1 &&
      !headerWithInlineItems &&
      !/^\d+(?:\.\d+)*[.):\s]/.test(trimmed) &&
      (trimmed.match(/;/g) ?? []).length === 0
    ) {
      expanded.push(line);
      continue;
    }

    for (const nl of numberedLines) {
      const t = nl.trim();
      if (!t) continue;
      const isNumbered = /^\d+(?:\.\d+)*[.):\s]/.test(t);
      const semiCount = (t.match(/;/g) ?? []).length;
      if (!isNumbered && semiCount >= 1) {
        for (const part of t.split(';')) {
          const pt = part.trim();
          if (pt) expanded.push(`- ${pt}`);
        }
      } else {
        expanded.push(t);
      }
    }
  }

  return expanded;
}

/**
 * Faz o parsing deterministico (sem IA) de conteudo programatico colado em texto.
 * Suporta listas com marcadores, numeracao hierarquica (1 / 1.1), texto corrido
 * numerado (Cebraspe/FGV), titulos em CAIXA ALTA, ponto-e-virgula e quebras de PDF.
 */
export function parseSyllabusText(rawText: string): ParsedSubjectBlock[] {
  const lines = normalizeSyllabusInput(rawText);
  const blocks: ParsedSubjectBlock[] = [];
  let currentSubject: ParsedSubjectBlock | null = null;
  let lastTopic: ParsedTopicItem | null = null;
  let expectingSubjectAfterBlank = true;

  const cleanText = (s: string) =>
    s
      .replace(/\s+/g, ' ')
      .replace(/[.;]+$/, '')
      .trim();

  const ensureSubject = (fallbackName: string) => {
    if (!currentSubject) {
      currentSubject = { name: fallbackName, topics: [] };
      blocks.push(currentSubject);
    }
    return currentSubject;
  };

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      expectingSubjectAfterBlank = true;
      continue;
    }

    const indent = rawLine.length - rawLine.trimStart().length;
    const bulletMatch = trimmed.match(/^([-*•–—])\s+(.*)$/);
    const subNumberMatch = trimmed.match(
      /^(\d+\.\d+(?:\.\d+)*)\s*[).:-]?\s+(.*)$/,
    );
    const topNumberMatch = trimmed.match(/^(\d+)\s*[).:-]?\s+(.*)$/);
    const letterSubMatch = trimmed.match(/^\(?([a-z])\)\s+(.*)$/);
    const romanMatch = trimmed.match(/^([IVXLCDM]+)\s*[-.)]\s+(.*)$/);
    const headingPrefixMatch = trimmed.match(/^#{1,4}\s+(.*)$/);

    // 1. Subtopico por indentacao, numeracao x.y ou letra a) b)
    if (
      lastTopic &&
      ((indent >= 2 && (bulletMatch || topNumberMatch)) ||
        subNumberMatch ||
        letterSubMatch)
    ) {
      const text = cleanText(
        subNumberMatch
          ? subNumberMatch[2]
          : letterSubMatch
            ? letterSubMatch[2]
            : bulletMatch
              ? bulletMatch[2]
              : topNumberMatch![2],
      );
      if (text) lastTopic.subtopics.push(text);
      expectingSubjectAfterBlank = false;
      continue;
    }

    // 2. Cabecalho explicito (# Disciplina, linha terminando em ":", ou CAIXA ALTA)
    const lettersOnly = trimmed.replace(/[^A-Za-zÀ-ÖØ-öø-ÿ]/g, '');
    const isAllCapsHeader =
      !bulletMatch &&
      !topNumberMatch &&
      !subNumberMatch &&
      !romanMatch &&
      lettersOnly.length >= 3 &&
      lettersOnly === lettersOnly.toUpperCase() &&
      trimmed.length <= 95 &&
      !/[.;!?]$/.test(trimmed);

    if (
      headingPrefixMatch ||
      isAllCapsHeader ||
      (!bulletMatch &&
        !topNumberMatch &&
        !subNumberMatch &&
        trimmed.endsWith(':') &&
        trimmed.length <= 95)
    ) {
      const name = cleanText(
        (headingPrefixMatch ? headingPrefixMatch[1] : trimmed).replace(/:$/, ''),
      );
      if (name) {
        currentSubject = { name, topics: [] };
        blocks.push(currentSubject);
        lastTopic = null;
        expectingSubjectAfterBlank = false;
      }
      continue;
    }

    // 3. Linha com "Disciplina: assunto1; assunto2"
    if (
      !bulletMatch &&
      !topNumberMatch &&
      !subNumberMatch &&
      trimmed.includes(':')
    ) {
      const colonIdx = trimmed.indexOf(':');
      const left = cleanText(trimmed.slice(0, colonIdx));
      const right = trimmed.slice(colonIdx + 1).trim();
      if (left && right && left.length <= 80 && !/^https?$/i.test(left)) {
        currentSubject = { name: left, topics: [] };
        blocks.push(currentSubject);
        lastTopic = null;
        const parts = right
          .split(/[;\n]/)
          .map((p) => cleanText(p.replace(/^[-*•\d.)]+\s*/, '')))
          .filter(Boolean);
        for (const p of parts) {
          const item: ParsedTopicItem = { title: p, subtopics: [] };
          currentSubject.topics.push(item);
          lastTopic = item;
        }
        expectingSubjectAfterBlank = false;
        continue;
      }
    }

    // 4. Item com marcador, numeracao (1 / 1.) ou algarismo romano -> assunto
    if (bulletMatch || topNumberMatch || romanMatch) {
      const subject = ensureSubject('Disciplina Geral');
      const title = cleanText(
        bulletMatch
          ? bulletMatch[2]
          : romanMatch
            ? romanMatch[2]
            : topNumberMatch![2],
      );
      if (title) {
        const item: ParsedTopicItem = { title, subtopics: [] };
        subject.topics.push(item);
        lastTopic = item;
      }
      expectingSubjectAfterBlank = false;
      continue;
    }

    // 5. Linha simples sem marcador: se veio apos linha em branco e a proxima linha e item, trata como disciplina
    const nextNonEmpty = lines
      .slice(i + 1)
      .find((l) => l.trim().length > 0)
      ?.trim();
    const nextIsBulletOrNumber = Boolean(
      nextNonEmpty &&
        (/^[-*•–—]\s+/.test(nextNonEmpty) || /^\d+[.)\s]/.test(nextNonEmpty)),
    );

    if (
      (!currentSubject || expectingSubjectAfterBlank) &&
      nextIsBulletOrNumber
    ) {
      currentSubject = { name: cleanText(trimmed), topics: [] };
      blocks.push(currentSubject);
      lastTopic = null;
      expectingSubjectAfterBlank = false;
      continue;
    }

    // Caso contrario, trata como assunto da disciplina atual
    const subject = ensureSubject('Disciplina Geral');
    const title = cleanText(trimmed);
    if (title) {
      const item: ParsedTopicItem = { title, subtopics: [] };
      subject.topics.push(item);
      lastTopic = item;
    }
    expectingSubjectAfterBlank = false;
  }

  return blocks.filter((b) => b.name.length > 0 && b.topics.length > 0);
}
