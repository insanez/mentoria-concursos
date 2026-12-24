// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import type { MentorNotificationList } from '../src/lib/notification-types';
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

const CADERNO = JSON.stringify([{ title: 'Caderno', url: 'https://example.com/caderno' }]);

async function assign() {
  await ok(mentor, 'importPlanTemplates');
  const a = await ok<{ id: string }>(mentor, 'assignPlan', 'aluno-1', 'pcpe-agente-2027');
  db.raw.prepare('UPDATE plan_weeks SET released = 1 WHERE assignment_id = ?').run(a.id);
  db.raw.prepare('UPDATE plan_tasks SET released = 1, links = ? WHERE assignment_id = ?').run(CADERNO, a.id);
  await ok(mentor, 'setPlanOpenBlocks', a.id, 0);
  return ok<PlanDetail>(mentor, 'getPlan', a.id);
}

/** O aluno faz a tarefa inteira, com `correct` acertos e o resto em erros. */
async function finish(task: PlanDetail['tasks'][number], correct: number, who = student) {
  return ok<{ id: string }>(who, 'createPlanSession', { task_id: task.id, correct, wrong: task.question_target - correct });
}

beforeEach(async () => {
  db = createTestDb();
  env = { DB: db };
  const insert = db.raw.prepare('INSERT INTO users (id, role, full_name, email, password_hash) VALUES (?, ?, ?, ?, ?)');
  insert.run('mentor-1', 'mentor', 'Mentor', 'mentor@x.com', await hashPassword('senha-mentor'));
  insert.run('aluno-1', 'student', 'Ana', 'aluno@x.com', await hashPassword('1234'));
  // Limite de acerto 0: aqui só interessam os avisos de conclusão (alertas em mentor-tools.test.ts).
  db.raw.prepare("INSERT INTO student_plans (id, student_id, low_accuracy_threshold) VALUES ('sp-1', 'aluno-1', 0)").run();
  mentor = await loginAs('mentor@x.com', 'senha-mentor');
  student = await loginAs('aluno@x.com', '1234');
});

describe('sininho do mentor', () => {
  it('avisa quando o aluno conclui um bloco, só quando atinge as questões e sem repetir ao apagar e registrar de novo', async () => {
    const d = await assign();
    const task = d.tasks.find((t) => t.kind === 'base' && t.week_id === d.weeks[0].id)!;
    const block = d.blocks.find((b) => b.id === task.block_id)!;
    const part = await ok<{ id: string }>(student, 'createPlanSession', { task_id: task.id, correct: 1, wrong: 0 });
    expect((await ok<MentorNotificationList>(mentor, 'listNotifications')).items).toHaveLength(0);
    await ok(student, 'deletePlanSession', part.id);
    const done = await finish(task, task.question_target - 10);
    await ok(student, 'deletePlanSession', done.id);
    await finish(task, task.question_target - 10);
    await ok(student, 'createPlanSession', { task_id: task.id, correct: 1, wrong: 0 });

    const list = await ok<MentorNotificationList>(mentor, 'listNotifications');
    expect(list.unread).toBe(1);
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).toMatchObject({
      kind: 'task_done',
      task_kind: 'base',
      student_id: 'aluno-1',
      student_name: 'Ana',
      title: task.discipline_name,
      detail: block.topic,
      resolved: task.question_target,
      correct: task.question_target - 10,
      read_at: null,
    });
  });

  it('avisa a meta inteira quando o último bloco-base é concluído', async () => {
    const d = await assign();
    const week1 = d.tasks.filter((t) => t.kind === 'base' && t.week_id === d.weeks[0].id);
    for (const t of week1) await finish(t, t.question_target);
    const list = await ok<MentorNotificationList>(mentor, 'listNotifications');
    const weekNote = list.items.filter((n) => n.kind === 'week_done');
    expect(weekNote).toHaveLength(1);
    expect(weekNote[0]).toMatchObject({ title: 'Meta 1', ref_id: d.weeks[0].id });
    expect(weekNote[0].resolved).toBe(week1.reduce((s, t) => s + t.question_target, 0));
    expect(list.unread).toBe(week1.length + 1);
  });

  it('o que o mentor lança em nome do aluno não vira aviso', async () => {
    const d = await assign();
    await finish(d.tasks.find((t) => t.kind === 'base')!, 10, mentor);
    expect((await ok<MentorNotificationList>(mentor, 'listNotifications')).items).toHaveLength(0);
  });

  it('só o mentor lê e marca como lido', async () => {
    const d = await assign();
    const [a, b] = d.tasks.filter((t) => t.kind === 'base' && t.week_id === d.weeks[0].id);
    await finish(a, 10);
    await finish(b, 10);
    expect((await rpc(student, 'listNotifications')).status).toBe(403);
    expect((await rpc(student, 'markNotificationsRead')).status).toBe(403);
    expect((await rpc(mentor, 'markNotificationsRead', 'x')).status).toBe(400);

    const before = await ok<MentorNotificationList>(mentor, 'listNotifications');
    await ok(mentor, 'markNotificationsRead', [before.items[0].id]);
    expect((await ok<MentorNotificationList>(mentor, 'listNotifications')).unread).toBe(1);
    await ok(mentor, 'markNotificationsRead');
    const after = await ok<MentorNotificationList>(mentor, 'listNotifications');
    expect(after.unread).toBe(0);
    expect(after.items.every((n) => n.read_at)).toBe(true);
  });

  describe('flashcards estudados', () => {
    const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
    let n = 0;
    function card(subject: string) {
      const id = `card-${++n}`;
      db.raw
        .prepare("INSERT INTO flashcards (id, student_id, subject, kind, front_html, answer, due_at, created_at, updated_at) VALUES (?, 'aluno-1', ?, 'ce', 'x', 'C', ?, ?, ?)")
        .run(id, subject, at(0), at(0), at(0));
      return id;
    }
    function review(cardId: string, minutesAgo: number, hit = true) {
      db.raw
        .prepare("INSERT INTO flashcard_reviews (id, card_id, student_id, rating, correct, prev_state, interval_days, reviewed_at) VALUES (?, ?, 'aluno-1', ?, ?, 'new', 1, ?)")
        .run(`r-${++n}`, cardId, hit ? 3 : 1, hit ? 1 : 0, at(minutesAgo));
    }
    const notes = async () =>
      (await ok<MentorNotificationList>(mentor, 'listNotifications')).items.filter((i) => i.kind === 'flashcards');

    it('junta o estudo num aviso só, com cards, matérias e acerto', async () => {
      const d = await assign();
      const [a, b, c] = [card('Direito Penal'), card('Direito Penal'), card('Português')];
      review(a, 40, false);
      review(b, 38);
      review(c, 30);
      review(a, 28);
      const list = await notes();
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({
        title: '3 flashcards',
        detail: 'Direito Penal (2), Português (1)',
        resolved: 4,
        correct: 3,
        student_name: 'Ana',
        assignment_id: d.assignment.id,
        read_at: null,
      });
      expect(await notes()).toHaveLength(1);
    });

    it('espera o aluno parar de estudar e separa estudos com pausa longa', async () => {
      const a = card('Português');
      review(a, 120);
      review(a, 5);
      const first = await notes();
      expect(first.map((i) => i.resolved)).toEqual([1]);
      expect(first[0]).toMatchObject({ title: '1 flashcard', detail: 'Português', assignment_id: null });
      db.raw.prepare('UPDATE flashcard_reviews SET reviewed_at = ? WHERE reviewed_at > ?').run(at(16), at(10));
      expect(await notes()).toHaveLength(2);
    });

    it('não avisa estudo antigo nem repete depois que um card é apagado', async () => {
      const [a, b] = [card('Português'), card('Português')];
      review(a, 60 * 24 * 5);
      expect(await notes()).toHaveLength(0);
      review(a, 60);
      review(b, 58);
      expect(await notes()).toHaveLength(1);
      await ok(student, 'deleteFlashcard', b);
      expect(await notes()).toHaveLength(1);
    });

    it('resposta dada pelo app, no dia a dia, entra no aviso depois da pausa', async () => {
      const created = await ok<{ id: string }>(student, 'createFlashcard', {
        subject: 'Informática', topic: null, kind: 'ce', front_html: 'x', answer: 'C',
      });
      await ok(student, 'reviewFlashcard', created.id, { rating: 3, correct: true });
      expect(await notes()).toHaveLength(0);
      db.raw.prepare('UPDATE flashcard_reviews SET reviewed_at = ?').run(at(20));
      expect(await notes()).toHaveLength(1);
    });
  });
});
