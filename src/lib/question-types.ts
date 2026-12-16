// Tipos do Banco de Questões (por enquanto só o mentor usa).

export type QuestionAnswer = 'C' | 'E';
export type QuestionStatus = 'pending' | 'approved' | 'discarded';
/** Recorte da tela Resolver: todas, sem resposta minha, ou com a última resposta errada. */
export type SolveScope = 'all' | 'unanswered' | 'wrong';

/** Uma lei com as contagens do banco. O texto só vem em `QuestionLawDetail`. */
export interface QuestionLaw {
  id: string;
  name: string;
  reference: string;
  template_id: string | null;
  discipline_id: string | null;
  block_id: string | null;
  discipline_name: string | null;
  block_topic: string | null;
  text_length: number;
  approved: number;
  pending: number;
  /** Questões com erro reportado e ainda não resolvido. */
  reported: number;
}

export interface QuestionLawDetail extends QuestionLaw {
  law_text: string;
}

export interface QuestionLawInput {
  name: string;
  reference: string;
  template_id: string | null;
  block_id: string | null;
  law_text: string;
}

/** Bloco de um modelo de plano, para ligar a lei. */
export interface QuestionBlockOption {
  id: string;
  topic: string;
  discipline_name: string;
  template_id: string;
  template_name: string;
}

export interface QuestionEdit {
  article: string;
  intro: string;
  statement: string;
  answer: QuestionAnswer;
  law_excerpt: string;
  explanation: string;
}

/** Questão completa, com gabarito (revisão do mentor). */
export interface Question extends QuestionEdit {
  id: number;
  law_id: string;
  block_id: string | null;
  status: QuestionStatus;
  source: 'ai' | 'manual';
  created_at: string;
  updated_at: string;
  law_name: string;
  law_reference: string;
}

export interface QuestionFilter {
  law_id?: string | null;
  block_id?: string | null;
  discipline_id?: string | null;
  scope?: SolveScope;
}

/** Questão na tela Resolver: sem gabarito, que só vem depois de responder. */
export interface SolveQuestion {
  id: number;
  law_id: string;
  block_id: string | null;
  discipline_id: string | null;
  discipline_name: string | null;
  law_name: string;
  law_reference: string;
  article: string;
  intro: string;
  statement: string;
  /** Minha última resposta: 1 certa, 0 errada, null nunca respondi. */
  last_correct: number | null;
}

export interface AnswerResult {
  question_id: number;
  your_answer: QuestionAnswer;
  correct: boolean;
  answer: QuestionAnswer;
  article: string;
  law_excerpt: string;
  explanation: string;
}

export interface UndoResult {
  question_id: number;
  /** Resposta que voltou a valer (a anterior), ou null se não havia. */
  last_correct: number | null;
}

export interface GenerateResult {
  created: number;
  /** Itens da IA recusados (campos faltando, gabarito inválido, trecho que não está na lei ou repetidos). */
  rejected: number;
}

export interface QuestionReport {
  id: number;
  note: string;
  created_at: string;
  resolved: number;
  question: Question;
}
