// Ranking da mentoria: um ranking geral (desde o começo), com questões, horas de estudo,
// flashcards, redações entregues e simulados.
// A % de acerto fica de fora de propósito, para não desanimar os alunos.
import type { Rank } from './rank';

/** Pontos por questão resolvida. */
export const RANKING_POINTS_PER_QUESTION = 5;
/** Pontos por hora de estudo registrada nas sessões do plano. */
export const RANKING_POINTS_PER_HOUR = 10;
/** Pontos por flashcard estudado (cada resposta numa sessão de estudo dos flashcards). */
export const RANKING_POINTS_PER_FLASHCARD = 3;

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

export interface RankingRow {
  /** Só o mentor recebe o id do aluno. */
  student_id?: string;
  name: string;
  /** Turma (sigla do concurso do plano ativo); null sem plano ativo. */
  group: string | null;
  rank: Rank;
  questions: number;
  minutes: number;
  /** Flashcards estudados (respostas registradas). */
  flashcards: number;
  /** Redações entregues. */
  essays: number;
  /** Simulados cadastrados. */
  mock_exams: number;
  points: number;
  /** Posição (1 = primeiro); null para quem está fora do ranking. */
  position: number | null;
  is_me?: boolean;
  /** Só na visão do mentor: aluno tirado do ranking. */
  hidden?: boolean;
}

export interface RankingResult {
  rows: RankingRow[];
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
