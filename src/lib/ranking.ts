// Ranking da mentoria: geral (desde o começo), disputa da semana (segunda a domingo) e troféus do
// mês, todos com os mesmos pontos: questões, horas de estudo, flashcards, redações e simulados.
// A % de acerto fica de fora de propósito, para não desanimar os alunos.
import { addDaysToKey, getWeekStart } from './domain';
import type { Rank } from './rank';

/** Pontos por questão resolvida. */
export const RANKING_POINTS_PER_QUESTION = 5;
/** Pontos por hora de estudo registrada nas sessões do plano. */
export const RANKING_POINTS_PER_HOUR = 10;
/** Pontos por flashcard estudado (cada card conta uma vez por dia). */
export const RANKING_POINTS_PER_FLASHCARD = 3;
/** Desde este momento (27/12/2026, 10h14 de Brasília) repetir o mesmo card no dia não soma; antes, cada resposta contava. */
export const FLASHCARD_ONCE_PER_DAY_FROM = '2026-12-27T13:14:00.000Z';

/** Pontos por redação entregue (marcada como entregue na meta do plano). */
export const RANKING_POINTS_PER_ESSAY = 500;
/** Pontos por simulado cadastrado, qualquer que seja a nota. */
export const RANKING_POINTS_PER_MOCK_EXAM = 500;

/** Questões + horas (proporcional aos minutos) + flashcards estudados + redações entregues + simulados. */
export function rankingPoints(questions: number, minutes: number, flashcards = 0, essays = 0, mockExams = 0): number {
  return (
    Math.max(0, questions) * RANKING_POINTS_PER_QUESTION +
    Math.round((Math.max(0, minutes) * RANKING_POINTS_PER_HOUR) / 60) +
    Math.max(0, flashcards) * RANKING_POINTS_PER_FLASHCARD +
    Math.max(0, essays) * RANKING_POINTS_PER_ESSAY +
    Math.max(0, mockExams) * RANKING_POINTS_PER_MOCK_EXAM
  );
}

/** Nome que os outros alunos veem: primeiro nome + inicial do sobrenome ("Israel S."). */
export function rankingShortName(fullName: string): string {
  const cap = (w: string) => (w ? w[0].toLocaleUpperCase('pt-BR') + w.slice(1) : w);
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Aluno';
  const first = cap(parts[0]);
  if (parts.length === 1) return first;
  return `${first} ${parts[parts.length - 1][0].toLocaleUpperCase('pt-BR')}.`;
}

/** Turma do aluno = sigla do modelo do plano ativo ("PMAL 2027 — Soldado" → "PMAL"). */
export function rankingGroup(templateName: string | null | undefined): string | null {
  const first = (templateName ?? '').trim().split(/\s+/)[0];
  return first ? first : null;
}

/** Troféus conquistados: [ouro, prata, bronze]. */
export type TrophyCount = [number, number, number];

export interface RankingRow {
  /** Só o mentor recebe o id do aluno. */
  student_id?: string;
  name: string;
  /** Turma (sigla do concurso do plano ativo); null sem plano ativo. */
  group: string | null;
  rank: Rank;
  /** Código da foto de perfil, para quem colocou uma. */
  photo?: string;
  questions: number;
  minutes: number;
  /** Flashcards estudados (cada card uma vez por dia; antes de 27/12/2026, 10h14, cada resposta). */
  flashcards: number;
  /** Redações entregues. */
  essays: number;
  /** Simulados cadastrados. */
  mock_exams: number;
  points: number;
  /** Posição (1 = primeiro); null para quem está fora do ranking. */
  position: number | null;
  is_me?: boolean;
  /** Só no ranking geral, para quem já ganhou algum troféu. */
  trophies?: TrophyCount;
  /** Só no ranking geral: semanas vencidas (coroas). */
  crowns?: number;
  /** Só na visão do mentor: aluno tirado do ranking. */
  hidden?: boolean;
}

/** Troféu de um mês: 1 = ouro, 2 = prata, 3 = bronze. */
export interface RankingTrophy {
  place: number;
  name: string;
  group: string | null;
  points: number;
  is_me?: boolean;
}

export interface RankingTrophyMonth {
  /** AAAA-MM. */
  month: string;
  /** false no dia 1º: o mês anterior ainda aceita os lançamentos do último dia. */
  final: boolean;
  winners: RankingTrophy[];
}

export interface RankingResult {
  /** Ranking geral, desde o começo da mentoria. */
  rows: RankingRow[];
  /** Hoje no fuso da mentoria (AAAA-MM-DD). */
  today: string;
  /** Disputa da semana atual (segunda a domingo) e quem venceu a anterior. */
  week: { start: string; end: string; rows: RankingRow[]; last_champion: RankingTrophy | null; /** false na segunda-feira: a semana passada ainda aceita lançamentos. */ last_final: boolean };
  /** Parcial do mês atual. */
  month: { month: string; end: string; rows: RankingRow[] };
  /** Meses encerrados, do mais recente para o mais antigo. */
  trophies: RankingTrophyMonth[];
  points_per_question: number;
  points_per_hour: number;
  points_per_flashcard: number;
  points_per_essay: number;
  points_per_mock_exam: number;
}

export interface RankingEntry {
  student_id: string;
  full_name: string;
  group: string | null;
  rank: Rank;
  questions: number;
  minutes: number;
  flashcards: number;
  /** Redações entregues. */
  essays: number;
  /** Simulados cadastrados. */
  mock_exams: number;
  hidden: boolean;
}

/**
 * Ordena por pontos (empate: mais questões, depois mais horas, depois mais flashcards, depois nome) e numera as posições.
 * Quem está fora do ranking vai para o fim, sem posição.
 */
export function buildRanking(entries: RankingEntry[]): (RankingEntry & { points: number; position: number | null })[] {
  const scored = entries.map((e) => ({ ...e, points: rankingPoints(e.questions, e.minutes, e.flashcards, e.essays, e.mock_exams) }));
  const cmp = (a: (typeof scored)[number], b: (typeof scored)[number]) =>
    b.points - a.points || b.questions - a.questions || b.minutes - a.minutes || b.flashcards - a.flashcards || a.full_name.localeCompare(b.full_name, 'pt-BR');
  const shown = scored.filter((e) => !e.hidden).sort(cmp).map((e, i) => ({ ...e, position: i + 1 as number | null }));
  const hidden = scored.filter((e) => e.hidden).sort(cmp).map((e) => ({ ...e, position: null }));
  return [...shown, ...hidden];
}

/** Primeiro mês com troféus. */
export const TROPHY_FIRST_MONTH = '2026-12';

/** Primeira semana (segunda-feira) que dá coroa. */
export const CROWN_FIRST_WEEK = '2026-12-14';

export interface DateRange {
  start: string;
  end: string;
}

/** Semana da disputa (segunda a domingo) que contém o dia. */
export function weekRange(day: string): DateRange {
  const start = getWeekStart(day);
  return { start, end: addDaysToKey(start, 6) };
}

/** Semanas com coroa já encerradas em `today` (segundas-feiras), da mais recente para a mais antiga. */
export function closedWeeks(today: string, first = CROWN_FIRST_WEEK): string[] {
  const out: string[] = [];
  for (let w = addDaysToKey(getWeekStart(today), -7); w >= first; w = addDaysToKey(w, -7)) out.push(w);
  return out;
}

/** A semana vira definitiva na terça: a segunda-feira é para lançar o estudo do domingo. */
export function isWeekFinal(weekStart: string, today: string): boolean {
  return today >= addDaysToKey(weekStart, 8);
}

/** Primeiro e último dia de um mês AAAA-MM. */
export function monthRange(month: string): DateRange {
  const start = `${month}-01`;
  return { start, end: addDaysToKey(`${addMonths(month, 1)}-01`, -1) };
}

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

/** Meses com troféu já encerrados em `today`, do mais recente para o mais antigo. */
export function closedMonths(today: string, first = TROPHY_FIRST_MONTH): string[] {
  const out: string[] = [];
  for (let m = addMonths(today.slice(0, 7), -1); m >= first; m = addMonths(m, -1)) out.push(m);
  return out;
}

/** O mês vira definitivo no dia 2 do mês seguinte: o dia 1º é para lançar o estudo do último dia. */
export function isMonthFinal(month: string, today: string): boolean {
  return today >= `${addMonths(month, 1)}-02`;
}

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** "2027-02" → "fevereiro". */
export function monthName(month: string): string {
  return MONTHS[Number(month.slice(5, 7)) - 1];
}

/** "15 a 21 de março" ou "28 de dezembro a 3 de janeiro". */
export function weekLabel({ start, end }: DateRange): string {
  const day = (d: string) => Number(d.slice(8, 10));
  if (start.slice(0, 7) === end.slice(0, 7)) return `${day(start)} a ${day(end)} de ${monthName(end)}`;
  return `${day(start)} de ${monthName(start)} a ${day(end)} de ${monthName(end)}`;
}
