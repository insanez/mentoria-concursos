// Tipos dos flashcards, compartilhados entre o app e o Worker.
import type { CardState, Rating } from './srs';

export type FlashcardKind = 'ce' | 'mc' | 'open';
export type FlashcardOrigin = 'wrong' | 'doubt';

export interface Flashcard {
  id: string;
  student_id: string;
  subject: string;
  topic: string | null;
  kind: FlashcardKind;
  front_html: string;
  back_html: string;
  comment_html: string;
  /** Alternativas (HTML) da múltipla escolha; vazio nos outros tipos. */
  options: string[];
  /** 'C' ou 'E' (ce), índice da correta em texto (mc), null (open). */
  answer: string | null;
  origin: FlashcardOrigin | null;
  suspended: boolean;
  state: CardState;
  step: number;
  ease: number;
  interval_days: number;
  due_at: string;
  reps: number;
  lapses: number;
  last_reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface FlashcardInput {
  subject: string;
  topic?: string | null;
  kind: FlashcardKind;
  front_html: string;
  back_html?: string;
  comment_html?: string;
  options?: string[];
  answer?: string | null;
  origin?: FlashcardOrigin | null;
}

export interface FlashcardList {
  cards: Flashcard[];
  /** Data da prova (YYYY-MM-DD) que limita os intervalos, se houver. */
  exam_date: string | null;
  /** Instante (ISO) em que termina o dia da prova: nenhum card fica agendado depois dele. */
  cap_at: string | null;
  /** Início e fim do dia de hoje no fuso do app (ISO, UTC). */
  day_start: string;
  day_end: string;
  server_now: string;
  reviewed_today: number;
}

/** Chips da lista do mentor. 'most_wrong' só muda a ordem; 'no_comment' = comentário vazio. */
export type MentorCardFilter = 'all' | FlashcardKind | 'most_wrong' | 'no_comment';

export interface MentorCardQuery {
  subject: string;
  /** Ausente = a matéria inteira; null = só os cards sem assunto. */
  topic?: string | null;
  filter?: MentorCardFilter;
  offset?: number;
}

/** Uma linha da lista do mentor: só o que aparece nela (o card completo vem no detalhe). */
export interface MentorCardRow {
  id: string;
  kind: FlashcardKind;
  origin: FlashcardOrigin | null;
  /** Enunciado em texto puro, cortado. */
  front: string;
  /** Respostas erradas do aluno neste card (todo o histórico). */
  errors: number;
  suspended: boolean;
  state: CardState;
  due_at: string;
}

export interface MentorCardPage {
  rows: MentorCardRow[];
  /** Total de cards no filtro, em todas as páginas. */
  total: number;
  /** De onde continuar em "Carregar mais"; null quando acabou. */
  next_offset: number | null;
  day_start: string;
  day_end: string;
}

export interface MentorCardDetail {
  card: Flashcard;
  answers: number;
  errors: number;
  day_start: string;
  day_end: string;
}

export interface ReviewFlashcardInput {
  rating: Rating;
  /** Se o aluno acertou a questão (ce/mc); null em pergunta aberta. */
  correct?: boolean | null;
}
