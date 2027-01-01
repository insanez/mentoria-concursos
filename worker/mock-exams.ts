// Simulados feitos pelos alunos. O aluno cadastra os próprios; o mentor vê e cadastra os de qualquer aluno.
// Cada simulado vale pontos fixos no ranking (worker/ranking.ts); as questões dele não somam em outro lugar.
import { MOCK_EXAM_KINDS, type MockExam, type MockExamKind } from '../src/lib/mock-exams';
import { PLAN_TIMEZONE, todayInZone } from '../src/lib/plan-calc';
import type { AuthUser } from './auth';
import { newId, nowIso, type Db } from './db';
import { HttpError } from './http';
import { optionalMinutes } from './study-time';

export const MOCK_EXAM_RPC_METHODS = ['listMockExams', 'saveMockExam', 'deleteMockExam'] as const;
export type MockExamRpcMethod = (typeof MOCK_EXAM_RPC_METHODS)[number];

type Row = Record<string, unknown>;

const MAX_QUESTIONS = 1000;
const MAX_SCORE = 10_000;

function count(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > MAX_QUESTIONS) {
    throw new HttpError(400, `Valor inválido: ${field} (use um número inteiro não negativo).`);
  }
  return value;
}

function score(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > MAX_SCORE) {
    throw new HttpError(400, `Valor inválido: ${field}.`);
  }
  return Math.round(value * 100) / 100;
}

function mapMockExam(r: Row): MockExam {
  return {
    id: String(r.id),
    student_id: String(r.student_id),
    title: String(r.title),
    kind: String(r.kind) as MockExamKind,
    exam_date: String(r.exam_date),
    correct: Number(r.correct),
    wrong: Number(r.wrong),
    blank: Number(r.blank),
    score: Number(r.score),
    max_score: Number(r.max_score),
    duration_minutes: r.duration_minutes ? Number(r.duration_minutes) : null,
    created_by_mentor: Number(r.created_by_mentor) === 1,
  };
}

export class MockExamService {
  private readonly db: Db;
  private readonly user: AuthUser;

  constructor(db: Db, user: AuthUser) {
    this.db = db;
    this.user = user;
  }

  private get isMentor() {
    return this.user.role === 'mentor';
  }

  /** Aluno: sempre ele mesmo. Mentor: precisa dizer qual aluno. */
  private async targetStudent(studentId: unknown): Promise<string> {
    if (!this.isMentor) {
      if (studentId && studentId !== this.user.id) throw new HttpError(403, 'Você só acessa os seus simulados.');
      return this.user.id;
    }
    if (typeof studentId !== 'string' || !studentId) throw new HttpError(400, 'Escolha o aluno.');
    const st = await this.db.prepare("SELECT id FROM users WHERE id = ? AND role = 'student'").bind(studentId).first();
    if (!st) throw new HttpError(404, 'Aluno não encontrado.');
    return studentId;
  }

  /** Simulado que quem pede pode mudar: o aluno só mexe nos que ele mesmo cadastrou. */
  private async loadWritable(id: unknown): Promise<MockExam> {
    if (typeof id !== 'string' || !id) throw new HttpError(400, 'Simulado inválido.');
    const row = await this.db.prepare('SELECT * FROM mock_exams WHERE id = ?').bind(id).first<Row>();
    if (!row || (!this.isMentor && row.student_id !== this.user.id)) throw new HttpError(404, 'Simulado não encontrado.');
    const exam = mapMockExam(row);
    if (!this.isMentor && exam.created_by_mentor) throw new HttpError(403, 'Este simulado foi cadastrado pelo mentor.');
    return exam;
  }

  async listMockExams(studentId?: unknown): Promise<MockExam[]> {
    const student = await this.targetStudent(studentId);
    const { results } = await this.db
      .prepare('SELECT * FROM mock_exams WHERE student_id = ? ORDER BY exam_date DESC, created_at DESC')
      .bind(student)
      .all<Row>();
    return (results ?? []).map(mapMockExam);
  }

  async saveMockExam(input: unknown): Promise<void> {
    const data = (input && typeof input === 'object' ? input : {}) as Row;
    const current = data.id ? await this.loadWritable(data.id) : null;
    const student = current?.student_id ?? (await this.targetStudent(data.student_id));

    const title = typeof data.title === 'string' ? data.title.trim() : '';
    if (!title || title.length > 120) throw new HttpError(400, 'Informe o nome do simulado (até 120 letras).');
    const kind = data.kind as MockExamKind;
    if (!MOCK_EXAM_KINDS.includes(kind)) throw new HttpError(400, 'Escolha Certo/Errado ou múltipla escolha.');
    const examDate = data.exam_date;
    if (typeof examDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(examDate) || Number.isNaN(Date.parse(examDate))) {
      throw new HttpError(400, 'Data inválida.');
    }
    if (examDate > todayInZone(PLAN_TIMEZONE)) throw new HttpError(400, 'A data do simulado não pode ser no futuro.');
    const correct = count(data.correct, 'certas');
    const wrong = count(data.wrong, 'erradas');
    const blank = count(data.blank, 'em branco');
    if (correct + wrong === 0) throw new HttpError(400, 'Informe pelo menos uma questão certa ou errada.');
    const value = score(data.score, 'nota');
    const max = score(data.max_score, 'nota máxima');
    if (max <= 0) throw new HttpError(400, 'A nota máxima precisa ser maior que zero.');
    if (value > max) throw new HttpError(400, 'A nota não pode passar da nota máxima.');
    if (value < 0 && kind !== 'certo_errado') throw new HttpError(400, 'A nota não pode ser negativa em múltipla escolha.');

    // Sem o campo (página aberta antes da novidade), a edição mantém o tempo já informado.
    const duration = data.duration_minutes === undefined ? (current?.duration_minutes ?? null) : optionalMinutes(data.duration_minutes);

    const now = nowIso();
    if (current) {
      await this.db
        .prepare(
          `UPDATE mock_exams SET title = ?, kind = ?, exam_date = ?, correct = ?, wrong = ?, blank = ?, score = ?, max_score = ?, duration_minutes = ?, updated_at = ?
           WHERE id = ?`,
        )
        .bind(title, kind, examDate, correct, wrong, blank, value, max, duration, now, current.id)
        .run();
      return;
    }
    await this.db
      .prepare(
        `INSERT INTO mock_exams (id, student_id, title, kind, exam_date, correct, wrong, blank, score, max_score, duration_minutes, created_by_mentor, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(newId(), student, title, kind, examDate, correct, wrong, blank, value, max, duration, this.isMentor ? 1 : 0, now, now)
      .run();
  }

  async deleteMockExam(id: unknown): Promise<void> {
    const exam = await this.loadWritable(id);
    await this.db.prepare('DELETE FROM mock_exams WHERE id = ?').bind(exam.id).run();
  }
}
