// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockExam } from '../src/lib/mock-exams';
import type { RankingResult } from '../src/lib/ranking';
import type { PlanDetail } from '../src/lib/plan-types';
import { handleApi, type AppEnv } from './app';
import { hashPassword } from './crypto';
import { createTestDb } from './test/sqlite-d1';

const BASE = 'https://mentoria.example.com';
let env: AppEnv;
let db: ReturnType<typeof createTestDb>;
let mentor: string;
let student: string;

async function call(path: string, body?: unknown, cookie?: string) {
  const res = await handleApi(
    new Request(`${BASE}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
  );
  return { status: res.status, data: (await res.json()) as Record<string, unknown>, setCookie: res.headers.get('Set-Cookie') };
}

async function loginAs(email: string, password: string) {
  const res = await call('/api/auth/login', { email, password });
  expect(res.status).toBe(200);
  return res.setCookie!.split(';')[0];
}

async function rpc<T = unknown>(cookie: string, method: string, ...args: unknown[]) {
  const res = await call('/api/rpc', { method, args }, cookie);
  return { status: res.status, result: res.data.result as T, error: res.data.error as string | undefined };
}

async function ok<T = unknown>(cookie: string, method: string, ...args: unknown[]): Promise<T> {
  const res = await rpc<T>(cookie, method, ...args);
  if (res.status !== 200) throw new Error(`${method}: ${res.status} ${res.error}`);
  return res.result;
}

const SIMULADO = { title: 'Simulado 1', kind: 'certo_errado', exam_date: '2026-01-10', correct: 70, wrong: 20, blank: 10, score: 50, max_score: 100 };

const CADERNO = JSON.stringify([{ title: 'Caderno', url: 'https://example.com/caderno' }]);

let other: string;

async function assign(studentId: string) {
  const a = await ok<{ id: string }>(mentor, 'assignPlan', studentId, 'pcpe-agente-2027');
  db.raw.prepare('UPDATE plan_weeks SET released = 1 WHERE assignment_id = ?').run(a.id);
  db.raw.prepare('UPDATE plan_tasks SET released = 1, links = ? WHERE assignment_id = ?').run(CADERNO, a.id);
  await ok(mentor, 'setPlanOpenBlocks', a.id, 0);
  return ok<PlanDetail>(mentor, 'getPlan', a.id);
}

beforeEach(async () => {
  db = createTestDb();
  env = { DB: db };
  const insert = db.raw.prepare('INSERT INTO users (id, role, full_name, email, password_hash) VALUES (?, ?, ?, ?, ?)');
  insert.run('mentor-1', 'mentor', 'Mentor', 'mentor@x.com', await hashPassword('senha-mentor'));
  insert.run('aluno-1', 'student', 'ana beatriz lima', 'aluno@x.com', await hashPassword('1234'));
  insert.run('aluno-2', 'student', 'Bruno Soares', 'bruno@x.com', await hashPassword('1234'));
  insert.run('aluno-3', 'student', 'Aluno Teste', 'teste@x.com', await hashPassword('1234'));
  mentor = await loginAs('mentor@x.com', 'senha-mentor');
  student = await loginAs('aluno@x.com', '1234');
  other = await loginAs('bruno@x.com', '1234');
  await ok(mentor, 'importPlanTemplates');
  const ana = await assign('aluno-1');
  const bruno = await assign('aluno-2');
  const base = (d: PlanDetail) => d.tasks.filter((t) => t.kind === 'base');
  // Ana: 30 questões em 60 min (150 + 10 = 160 pts). Bruno: 40 questões sem tempo (200 pts).
  await ok(student, 'createPlanSession', { task_id: base(ana)[0].id, correct: 10, wrong: 20, duration_minutes: 60 });
  await ok(other, 'createPlanSession', { task_id: base(bruno)[0].id, correct: 40, wrong: 0 });
});

describe('ranking da mentoria', () => {
  it('ordena por questões + horas, sem % de acerto', async () => {
    const r = await ok<RankingResult>(mentor, 'getRanking');
    expect(r.rows.map((x) => [x.name, x.points, x.position])).toEqual([
      ['Bruno Soares', 200, 1],
      ['ana beatriz lima', 160, 2],
      ['Aluno Teste', 0, 3],
    ]);
    expect(r.rows[1]).toMatchObject({ questions: 30, minutes: 60, student_id: 'aluno-1', group: 'PCPE' });
    expect(r.rows[2].group).toBeNull();
    expect(JSON.stringify(r)).not.toMatch(/accuracy|correct/);
  });

  it('editar a quantidade de questões de uma sessão já muda o ranking', async () => {
    const { id: assignmentId } = db.raw.prepare("SELECT id FROM plan_assignments WHERE student_id = 'aluno-1'").get() as { id: string };
    const ana = await ok<PlanDetail>(student, 'getPlan', assignmentId);
    const session = ana.sessions[0];
    // Ana: 50 questões em 60 min = 250 + 10 = 260 pts, passa o Bruno (200).
    await ok(student, 'updatePlanSession', session.id, { correct: 40, wrong: 10, duration_minutes: 60 });
    const r = await ok<RankingResult>(mentor, 'getRanking');
    expect(r.rows.map((x) => [x.name, x.questions, x.points, x.position]).slice(0, 2)).toEqual([
      ['ana beatriz lima', 50, 260, 1],
      ['Bruno Soares', 40, 200, 2],
    ]);
  });

  it('flashcards estudados (todo o histórico) valem 3 pontos cada', async () => {
    db.raw.prepare(
      `INSERT INTO flashcards (id, student_id, subject, topic, kind, front_html, back_html, due_at, created_at, updated_at)
       VALUES ('card-1', 'aluno-3', 'Português', 'Crase', 'open', 'F', 'V', '2026-01-02', '2026-01-01', '2026-01-01')`,
    ).run();
    const review = db.raw.prepare(
      `INSERT INTO flashcard_reviews (id, card_id, student_id, rating, prev_state, interval_days, reviewed_at)
       VALUES (?, 'card-1', 'aluno-3', 3, 'new', 1, '2026-01-01')`,
    );
    for (let i = 0; i < 70; i++) review.run(`rev-${i}`);
    const r = await ok<RankingResult>(mentor, 'getRanking');
    expect(r.points_per_flashcard).toBe(3);
    expect(r.rows.map((x) => [x.name, x.flashcards, x.points, x.position])).toEqual([
      ['Aluno Teste', 70, 210, 1],
      ['Bruno Soares', 0, 200, 2],
      ['ana beatriz lima', 0, 160, 3],
    ]);
  });

  it('redação entregue e simulado valem 500 pontos cada; desmarcar ou apagar tira', async () => {
    const { id: assignmentId } = db.raw.prepare("SELECT id FROM plan_assignments WHERE student_id = 'aluno-1'").get() as { id: string };
    const weekId = (await ok<PlanDetail>(student, 'getPlan', assignmentId)).weeks[0].id;
    await ok(student, 'setEssaySubmitted', weekId, true);
    await ok(student, 'setEssaySubmitted', weekId, true); // marcar de novo não soma outra vez
    await ok(other, 'saveMockExam', { ...SIMULADO });
    await ok(other, 'saveMockExam', { ...SIMULADO, title: 'Simulado 2', kind: 'multipla', score: 70 });
    const r = await ok<RankingResult>(mentor, 'getRanking');
    expect(r).toMatchObject({ points_per_essay: 500, points_per_mock_exam: 500 });
    expect(r.rows.map((x) => [x.name, x.questions, x.essays, x.mock_exams, x.points]).slice(0, 2)).toEqual([
      ['Bruno Soares', 40, 0, 2, 1200],
      ['ana beatriz lima', 30, 1, 0, 660],
    ]);
    await ok(student, 'setEssaySubmitted', weekId, false);
    const [mock] = await ok<MockExam[]>(other, 'listMockExams');
    await ok(other, 'deleteMockExam', mock.id);
    const after = await ok<RankingResult>(student, 'getRanking');
    expect(after.rows.map((x) => x.points).slice(0, 2)).toEqual([700, 160]);
  });

  it('o aluno vê os colegas só pelo nome curto, sem ids e sem quem foi tirado', async () => {
    await ok(mentor, 'setRankingHidden', 'aluno-3', true);
    const r = await ok<RankingResult>(other, 'getRanking');
    expect(r.rows.map((x) => [x.name, x.is_me])).toEqual([
      ['Bruno S.', true],
      ['Ana L.', false],
    ]);
    expect(JSON.stringify(r)).not.toMatch(/aluno-\d|student_id|hidden/);
    const m = await ok<RankingResult>(mentor, 'getRanking');
    expect(m.rows.find((x) => x.student_id === 'aluno-3')).toMatchObject({ hidden: true, position: null });
    await ok(mentor, 'setRankingHidden', 'aluno-3', false);
    expect((await ok<RankingResult>(other, 'getRanking')).rows).toHaveLength(3);
  });

  it('só o mentor tira aluno do ranking', async () => {
    const res = await rpc(student, 'setRankingHidden', 'aluno-2', true);
    expect(res.status).toBe(403);
    expect((await rpc(mentor, 'setRankingHidden', 'nao-existe', true)).status).toBe(404);
  });
});

describe('simulados', () => {
  it('aluno cadastra, corrige e apaga os próprios; nota pode ser negativa em Certo/Errado', async () => {
    await ok(student, 'saveMockExam', { ...SIMULADO, score: -3.5 });
    const [exam] = await ok<MockExam[]>(student, 'listMockExams');
    expect(exam).toMatchObject({ title: 'Simulado 1', score: -3.5, max_score: 100, student_id: 'aluno-1', created_by_mentor: false });
    await ok(student, 'saveMockExam', { ...SIMULADO, id: exam.id, title: 'Corrigido', score: 60 });
    expect(await ok<MockExam[]>(student, 'listMockExams')).toMatchObject([{ id: exam.id, title: 'Corrigido', score: 60 }]);
    await ok(student, 'deleteMockExam', exam.id);
    expect(await ok<MockExam[]>(student, 'listMockExams')).toEqual([]);
  });

  it('aluno não vê nem muda simulado de outro aluno', async () => {
    await ok(student, 'saveMockExam', SIMULADO);
    const [exam] = await ok<MockExam[]>(student, 'listMockExams');
    expect((await rpc(other, 'listMockExams', 'aluno-1')).status).toBe(403);
    expect((await rpc(other, 'saveMockExam', { ...SIMULADO, student_id: 'aluno-1' })).status).toBe(403);
    expect((await rpc(other, 'saveMockExam', { ...SIMULADO, id: exam.id })).status).toBe(404);
    expect((await rpc(other, 'deleteMockExam', exam.id)).status).toBe(404);
  });

  it('mentor cadastra pelo aluno, e o aluno vê mas não muda', async () => {
    await ok(mentor, 'saveMockExam', { ...SIMULADO, student_id: 'aluno-1' });
    const [exam] = await ok<MockExam[]>(student, 'listMockExams');
    expect(exam.created_by_mentor).toBe(true);
    expect((await rpc(student, 'deleteMockExam', exam.id)).status).toBe(403);
    expect((await rpc(student, 'saveMockExam', { ...SIMULADO, id: exam.id })).status).toBe(403);
    expect((await rpc(mentor, 'saveMockExam', SIMULADO)).status).toBe(400);
    await ok(mentor, 'deleteMockExam', exam.id);
  });

  it('recusa dados inválidos', async () => {
    for (const bad of [
      { title: ' ' },
      { kind: 'outro' },
      { exam_date: '2999-01-01' },
      { correct: 0, wrong: 0 },
      { correct: 1.5 },
      { score: 101 },
      { max_score: 0, score: 0 },
      { kind: 'multipla', score: -1 },
    ]) {
      expect((await rpc(student, 'saveMockExam', { ...SIMULADO, ...bad })).status, JSON.stringify(bad)).toBe(400);
    }
  });
});
