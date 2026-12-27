// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

describe('disputa da semana e troféus do mês', () => {
  // Quinta-feira, 18/03/2027, meio-dia em Maceió. Só a data é falsa.
  const at = (iso: string) => vi.useFakeTimers({ toFake: ['Date'], now: new Date(iso) });
  const session = (studentId: string, day: string, questions: number, minutes = 0) => {
    const { id } = db.raw
      .prepare('SELECT t.id FROM plan_tasks t JOIN plan_assignments a ON a.id = t.assignment_id WHERE a.student_id = ? LIMIT 1')
      .get(studentId) as { id: string };
    db.raw
      .prepare(
        `INSERT INTO plan_sessions (id, task_id, student_id, session_date, correct, wrong, blank, resolved, created_at, duration_minutes)
         VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, ?)`,
      )
      .run(crypto.randomUUID(), id, studentId, day, questions, questions, `${day}T12:00:00Z`, minutes || null);
  };
  const get = async (cookie: string) => ok<RankingResult>(cookie, 'getRanking');
  const points = (rows: { name: string; points: number }[]) => rows.map((r) => [r.name, r.points]);
  let cookies: { mentor: string; ana: string; bruno: string };

  beforeEach(async () => {
    db.raw.exec('DELETE FROM plan_sessions');
    at('2027-03-18T15:00:00Z');
    cookies = {
      mentor: await loginAs('mentor@x.com', 'senha-mentor'),
      ana: await loginAs('aluno@x.com', '1234'),
      bruno: await loginAs('bruno@x.com', '1234'),
    };
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('a semana e o mês contam só o próprio período; o geral conta tudo', async () => {
    session('aluno-1', '2027-03-15', 20, 60); // segunda desta semana
    session('aluno-2', '2027-03-14', 50); // domingo da semana passada
    session('aluno-2', '2027-03-20', 90); // data futura: ainda não entra na semana nem no mês
    session('aluno-1', '2027-02-10', 10);
    db.raw
      .prepare(
        `INSERT INTO mock_exams (id, student_id, title, kind, exam_date, correct, wrong, blank, score, max_score, created_by_mentor, created_at, updated_at)
         VALUES ('m1', 'aluno-3', 'S', 'multipla', '2027-03-16', 1, 0, 0, 1, 10, 0, '2027-03-16', '2027-03-16')`,
      )
      .run();
    const r = await get(cookies.mentor);
    expect(r.today).toBe('2027-03-18');
    expect(r.week).toMatchObject({ start: '2027-03-15', end: '2027-03-21' });
    expect(points(r.week.rows)).toEqual([['Aluno Teste', 500], ['ana beatriz lima', 110], ['Bruno Soares', 0]]);
    expect(r.week.last_champion).toMatchObject({ name: 'Bruno Soares', points: 250 });
    expect(r.month).toMatchObject({ month: '2027-03', end: '2027-03-31' });
    expect(points(r.month.rows)).toEqual([['Aluno Teste', 500], ['Bruno Soares', 250], ['ana beatriz lima', 110]]);
    expect(points(r.rows)).toEqual([['Bruno Soares', 700], ['Aluno Teste', 500], ['ana beatriz lima', 160]]);
  });

  it('domingo à noite ainda é a mesma semana (horário de Maceió), e o flashcard entra no dia local', async () => {
    db.raw.exec(
      `INSERT INTO flashcards (id, student_id, subject, topic, kind, front_html, back_html, due_at, created_at, updated_at)
       VALUES ('c1', 'aluno-1', 'P', 'C', 'open', 'F', 'V', '2027-01-02', '2027-01-01', '2027-01-01');
       INSERT INTO flashcard_reviews (id, card_id, student_id, rating, prev_state, interval_days, reviewed_at)
       VALUES ('r1', 'c1', 'aluno-1', 3, 'new', 1, '2027-03-22T01:30:00.000Z');`,
    );
    at('2027-03-22T02:00:00Z'); // domingo, 23h em Maceió
    const r = await get(cookies.ana);
    expect(r.week.end).toBe('2027-03-21');
    expect(r.week.rows[0]).toMatchObject({ name: 'Ana L.', points: 3, is_me: true });
  });

  it('o mesmo flashcard conta uma vez por dia desde 27/12/2026, 10h14; antes, cada resposta contava', async () => {
    db.raw.exec(
      `INSERT INTO flashcards (id, student_id, subject, topic, kind, front_html, back_html, due_at, created_at, updated_at)
       VALUES ('c1', 'aluno-1', 'P', 'C', 'open', 'F', 'V', '2027-01-02', '2026-12-01', '2026-12-01'),
              ('c2', 'aluno-1', 'P', 'C', 'open', 'F', 'V', '2027-01-02', '2026-12-01', '2026-12-01')`,
    );
    const review = db.raw.prepare(
      `INSERT INTO flashcard_reviews (id, card_id, student_id, rating, prev_state, interval_days, reviewed_at)
       VALUES (?, ?, 'aluno-1', 1, 'learning', 0, ?)`,
    );
    const add = (id: string, card: string, when: string) => review.run(id, card, when);
    add('a1', 'c1', '2026-12-25T15:00:00.000Z'); // regra antiga: 4
    add('a2', 'c1', '2026-12-25T15:01:00.000Z');
    add('a3', 'c1', '2026-12-27T13:12:00.000Z');
    add('a4', 'c1', '2026-12-27T13:13:59.999Z');
    add('b1', 'c1', '2026-12-27T13:14:00.000Z'); // regra nova: c1 e c2 = 2
    add('b2', 'c1', '2026-12-27T15:00:00.000Z');
    add('b3', 'c2', '2026-12-28T02:00:00.000Z'); // ainda domingo em Maceió
    add('b4', 'c1', '2026-12-28T15:00:00.000Z'); // outro dia: conta de novo
    at('2026-12-28T16:00:00Z');
    const r = await get(cookies.ana);
    expect(r.week.last_champion).toMatchObject({ name: 'Ana L.', points: 18 });
    expect(r.week.rows[0]).toMatchObject({ name: 'Ana L.', flashcards: 1, points: 3 });
    expect(r.rows[0]).toMatchObject({ flashcards: 7, points: 21 });
  });

  it('o troféu do mês fecha no dia 2 e não muda depois', async () => {
    session('aluno-1', '2027-03-10', 30);
    session('aluno-2', '2027-03-10', 40);
    expect((await get(cookies.ana)).trophies).toEqual([]);

    at('2027-04-01T15:00:00Z');
    expect((await get(cookies.ana)).trophies[0]).toMatchObject({ month: '2027-03', final: false });
    session('aluno-1', '2027-03-31', 30); // lançada no dia 1º: ainda conta

    at('2027-04-02T15:00:00Z');
    const [march] = (await get(cookies.ana)).trophies;
    expect(march).toEqual({
      month: '2027-03',
      final: true,
      winners: [
        { place: 1, name: 'Ana L.', group: 'PCPE', points: 300, is_me: true },
        { place: 2, name: 'Bruno S.', group: 'PCPE', points: 200, is_me: false },
      ],
    });
    const [ana, bruno] = (await get(cookies.ana)).rows;
    expect([ana.trophies, bruno.trophies]).toEqual([[1, 0, 0], [0, 1, 0]]); // ao lado do nome no geral
    session('aluno-2', '2027-03-20', 900); // data antiga depois do fechamento
    db.raw.exec("DELETE FROM plan_sessions WHERE student_id = 'aluno-1'");
    expect((await get(cookies.ana)).trophies[0]).toEqual(march);
  });

  it('quem vence a semana ganha coroa na terça, ao lado do nome no geral, e ela não muda depois', async () => {
    session('aluno-1', '2027-03-10', 30); // semana de 8/3
    session('aluno-1', '2027-03-16', 40); // semana de 15/3
    session('aluno-2', '2027-03-17', 30);
    const crowns = async (c = cookies.ana) => Object.fromEntries((await get(c)).rows.map((x) => [x.name, x.crowns ?? 0]));
    expect(await crowns()).toEqual({ 'Ana L.': 1, 'Bruno S.': 0, 'Aluno T.': 0 });

    at('2027-03-22T15:00:00Z'); // segunda: a semana passada ainda aceita lançamentos
    expect((await get(cookies.ana)).week).toMatchObject({ last_final: false, last_champion: { name: 'Ana L.', points: 200 } });
    expect((await crowns())['Ana L.']).toBe(1);
    session('aluno-2', '2027-03-21', 20);

    at('2027-03-23T15:00:00Z');
    expect(await crowns()).toEqual({ 'Ana L.': 1, 'Bruno S.': 1, 'Aluno T.': 0 });
    session('aluno-1', '2027-03-18', 900); // data antiga depois do fechamento
    const r = await get(cookies.ana);
    expect(r.week).toMatchObject({ last_final: true, last_champion: { name: 'Bruno S.', points: 250 } });
    expect(r.rows.find((x) => x.name === 'Bruno S.')?.crowns).toBe(1);

    await ok(cookies.mentor, 'setRankingHidden', 'aluno-2', true);
    expect((await get(cookies.ana)).week.last_champion).toBeNull();
    expect((await get(cookies.mentor)).week.last_champion?.name).toBe('Bruno Soares');
  });

  it('quem está fora do ranking não ganha troféu nem aparece para os alunos', async () => {
    session('aluno-1', '2027-03-10', 30);
    session('aluno-2', '2027-03-10', 40);
    await ok(cookies.mentor, 'setRankingHidden', 'aluno-2', true);
    at('2027-04-05T15:00:00Z');
    const r = await get(cookies.ana);
    expect(r.trophies[0].winners.map((w) => [w.place, w.name])).toEqual([[1, 'Ana L.']]);
    expect(JSON.stringify(r)).not.toMatch(/Bruno|aluno-\d|student_id|hidden/);
    // Tirado depois de ganhar: some para os alunos, o mentor continua vendo.
    await ok(cookies.mentor, 'setRankingHidden', 'aluno-1', true);
    await ok(cookies.mentor, 'setRankingHidden', 'aluno-2', false);
    expect((await get(cookies.bruno)).trophies).toEqual([]);
    expect((await get(cookies.mentor)).trophies[0].winners[0].name).toBe('ana beatriz lima');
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
