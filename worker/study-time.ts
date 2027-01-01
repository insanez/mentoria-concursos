// Tempo de estudo fora das sessões do plano: simulado, redação e flashcards.
// Soma nas horas do aluno (quadro "Hoje", horas em 30 dias) e no ranking, junto com as sessões.
import type { FlashcardTimeEntry } from '../src/lib/plan-types';
import { PLAN_TIMEZONE, todayInZone } from '../src/lib/plan-calc';
import type { AuthUser } from './auth';
import { newId, nowIso, type Db } from './db';
import { HttpError } from './http';

/** Linhas (student_id, day, minutes) de todo o tempo fora das sessões; a redação conta no dia da entrega. */
export const OTHER_TIME_SQL = `
  SELECT student_id, exam_date AS day, duration_minutes AS minutes FROM mock_exams WHERE duration_minutes > 0
  UNION ALL SELECT pa.student_id, date(w.essay_submitted_at, '-3 hours'), w.essay_minutes
    FROM plan_weeks w JOIN plan_assignments pa ON pa.id = w.assignment_id
    WHERE w.essay_minutes > 0 AND w.essay_submitted_at IS NOT NULL AND w.essay_topic IS NOT NULL
  UNION ALL SELECT student_id, study_date, minutes FROM flashcard_time`;

/** Minutos opcionais de uma atividade: vazio ou 0 = não informado. */
export function optionalMinutes(value: unknown): number | null {
  if (value === undefined || value === null || value === 0) return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 1440) {
    throw new HttpError(400, 'Tempo inválido: use minutos inteiros, até 24 horas.');
  }
  return value;
}

export const STUDY_TIME_RPC_METHODS = ['addFlashcardTime', 'todayFlashcardTime', 'deleteFlashcardTime'] as const;
export type StudyTimeRpcMethod = (typeof STUDY_TIME_RPC_METHODS)[number];

/** Tempo de flashcards: só o próprio aluno registra, vê e apaga o dele. */
export class StudyTimeService {
  private readonly db: Db;
  private readonly user: AuthUser;

  constructor(db: Db, user: AuthUser) {
    this.db = db;
    this.user = user;
  }

  private requireStudent() {
    if (this.user.role !== 'student') throw new HttpError(403, 'Só o aluno registra o próprio tempo.');
  }

  async addFlashcardTime(minutes: unknown): Promise<void> {
    this.requireStudent();
    const value = optionalMinutes(minutes);
    if (!value) throw new HttpError(400, 'Informe o tempo.');
    await this.db
      .prepare('INSERT INTO flashcard_time (id, student_id, study_date, minutes, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(newId(), this.user.id, todayInZone(PLAN_TIMEZONE), value, nowIso())
      .run();
  }

  async todayFlashcardTime(): Promise<FlashcardTimeEntry[]> {
    this.requireStudent();
    const { results } = await this.db
      .prepare('SELECT id, minutes FROM flashcard_time WHERE student_id = ? AND study_date = ? ORDER BY created_at')
      .bind(this.user.id, todayInZone(PLAN_TIMEZONE))
      .all<Record<string, unknown>>();
    return (results ?? []).map((r) => ({ id: String(r.id), minutes: Number(r.minutes) }));
  }

  async deleteFlashcardTime(id: unknown): Promise<void> {
    this.requireStudent();
    if (typeof id !== 'string' || !id) throw new HttpError(400, 'Registro inválido.');
    const row = await this.db.prepare('SELECT id FROM flashcard_time WHERE id = ? AND student_id = ?').bind(id, this.user.id).first();
    if (!row) throw new HttpError(404, 'Registro não encontrado.');
    await this.db.prepare('DELETE FROM flashcard_time WHERE id = ?').bind(id).run();
  }
}
