// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import type { MentorInbox, StudyHoursData, WeeklySummaryData } from '../src/lib/mentor-tools';
import type { MentorNotificationList } from '../src/lib/notification-types';
import { todayInZone } from '../src/lib/plan-calc';
import type { PlanDetail } from '../src/lib/plan-types';
import { handleApi, type AppEnv } from './app';
import { hashPassword } from './crypto';
import { MENTOR_TOOLS_RPC_METHODS } from './mentor-tools';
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

const CADERNO = [{ title: 'Caderno', url: 'https://example.com/caderno' }];
const today = todayInZone();

async function assign(student = 'aluno-1') {
  await ok(mentor, 'importPlanTemplates');
  const a = await ok<{ id: string }>(mentor, 'assignPlan', student, 'pcpe-agente-2027');
  return ok<PlanDetail>(mentor, 'getPlan', a.id);
}

beforeEach(async () => {
  db = createTestDb();
  env = { DB: db };
  const insert = db.raw.prepare('INSERT INTO users (id, role, full_name, email, password_hash) VALUES (?, ?, ?, ?, ?)');
  insert.run('mentor-1', 'mentor', 'Mentor', 'mentor@x.com', await hashPassword('senha-mentor'));
  insert.run('aluno-1', 'student', 'Ana Souza', 'aluno@x.com', await hashPassword('1234'));
  mentor = await loginAs('mentor@x.com', 'senha-mentor');
  student = await loginAs('aluno@x.com', '1234');
});

describe('ferramentas do mentor', () => {
  it('o aluno não alcança nenhuma ferramenta do mentor', async () => {
    for (const method of MENTOR_TOOLS_RPC_METHODS) {
      expect((await rpc(student, method, 'x', today, today)).status, method).toBe(403);
    }
  });

  it('libera de uma vez os blocos com caderno e a meta deles, deixando os sem caderno de fora', async () => {
    const d = await assign();
    const week1 = d.tasks.filter((t) => t.kind === 'base' && t.week_id === d.weeks[0].id);
    const [withCaderno, without] = [week1.slice(0, 3), week1.slice(3)];
    db.raw.prepare('UPDATE plan_tasks SET links = ? WHERE id IN (?, ?, ?)').run(JSON.stringify(CADERNO), ...withCaderno.map((t) => t.id));

    const r = await ok<{ tasks: number; weeks: number; students: number; waiting: { items: unknown[] }[] }>(mentor, 'releaseReady');
    expect(r).toMatchObject({ tasks: 3, weeks: 1, students: 1 });
    expect(r.waiting[0].items.length).toBeGreaterThanOrEqual(without.length);

    const after = await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id);
    expect(after.weeks[0].released).toBe(true);
    const released = after.tasks.filter((t) => t.released).map((t) => t.id).sort();
    expect(released).toEqual(withCaderno.map((t) => t.id).sort());

    // Nada novo pronto: rodar de novo não muda nada.
    expect(await ok(mentor, 'releaseReady')).toMatchObject({ tasks: 0, weeks: 0 });
  });

  it('caderno do modelo: plano novo já nasce com ele e dá para levar aos planos ativos sem caderno', async () => {
    const d = await assign();
    const block = d.blocks[0];
    const tb = block.template_block_id!;
    const r = await ok<{ filled: number }>(mentor, 'setTemplateBlockLinks', tb, CADERNO, true);
    const inBlock = d.tasks.filter((t) => t.kind === 'base' && t.block_id === block.id);
    expect(r.filled).toBe(inBlock.length);
    const after = await ok<PlanDetail>(mentor, 'getPlan', d.assignment.id);
    expect(after.tasks.filter((t) => t.block_id === block.id).every((t) => t.links[0]?.url === CADERNO[0].url)).toBe(true);

    // Aluno novo: o plano já vem com o caderno do modelo nesse bloco (e só nele).
    db.raw.prepare('INSERT INTO users (id, role, full_name, email, password_hash) VALUES (?, ?, ?, ?, ?)').run(
      'aluno-2', 'student', 'Bia', 'bia@x.com', 'x',
    );
    const fresh = await assign('aluno-2');
    const freshBlock = fresh.blocks.find((b) => b.template_block_id === tb)!;
    const withLinks = fresh.tasks.filter((t) => t.links.length > 0);
    expect(withLinks.length).toBeGreaterThan(0);
    expect(withLinks.every((t) => t.block_id === freshBlock.id)).toBe(true);

    const list = await ok<{ disciplines: { blocks: { id: string; links: unknown[] }[] }[] }>(
      mentor, 'templateCadernos', 'pcpe-agente-2027',
    );
    const saved = list.disciplines.flatMap((x) => x.blocks).find((b) => b.id === tb)!;
    expect(saved.links).toHaveLength(1);

    // Lista vazia tira o caderno do modelo (os planos ficam como estão).
    await ok(mentor, 'setTemplateBlockLinks', tb, [], false);
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM plan_template_block_links').get()).toMatchObject({ n: 0 });
  });

  it('puxa para o modelo os cadernos que o mentor já pôs nos planos dos alunos', async () => {
    const d = await assign();
    const task = d.tasks.find((t) => t.kind === 'base')!;
    await ok(mentor, 'updatePlanTask', task.id, { links: CADERNO });
    const r = await ok<{ filled: number }>(mentor, 'pullTemplateCadernos', 'pcpe-agente-2027');
    expect(r.filled).toBe(1);
    expect(await ok(mentor, 'pullTemplateCadernos', 'pcpe-agente-2027')).toMatchObject({ filled: 0 });
  });

  it('sininho: avisa aluno parado e acerto baixo numa matéria, sem repetir', async () => {
    const d = await assign();
    db.raw.prepare("UPDATE plan_assignments SET assigned_at = '2020-01-01T10:00:00Z'").run();
    let list = await ok<MentorNotificationList>(mentor, 'listNotifications');
    const idle = list.items.filter((n) => n.kind === 'student_idle');
    expect(idle).toHaveLength(1);
    expect(idle[0].title).toMatch(/dias sem registrar/);

    // Registra hoje com acerto baixo: deixa de estar parado e dispara o alerta da matéria.
    const task = d.tasks.find((t) => t.kind === 'base')!;
    await ok(mentor, 'setTaskReleased', task.id, true);
    await ok(mentor, 'createPlanSession', { task_id: task.id, correct: 10, wrong: 30 });
    list = await ok<MentorNotificationList>(mentor, 'listNotifications');
    const low = list.items.filter((n) => n.kind === 'low_accuracy');
    expect(low).toHaveLength(1);
    expect(low[0]).toMatchObject({ title: task.discipline_name, resolved: 40, correct: 10 });
    expect(list.items.filter((n) => n.kind === 'student_idle')).toHaveLength(1);
    expect((await ok<MentorNotificationList>(mentor, 'listNotifications')).items).toHaveLength(list.items.length);
  });

  it('fila "Precisa de você": aluno sem tarefa aberta, com blocos prontos e acerto baixo', async () => {
    const d = await assign();
    const task = d.tasks.find((t) => t.kind === 'base' && t.week_id === d.weeks[0].id)!;
    db.raw.prepare('UPDATE plan_tasks SET links = ? WHERE id = ?').run(JSON.stringify(CADERNO), task.id);
    const inbox = await ok<MentorInbox>(mentor, 'mentorInbox');
    expect(inbox.students).toHaveLength(1);
    const kinds = inbox.students[0].items.map((i) => i.kind);
    expect(kinds).toContain('no_open_task');
    expect(kinds).toContain('ready');
    expect(kinds).toContain('no_caderno');
  });

  it('resumo semanal soma sessões, tempo e matérias do período', async () => {
    const d = await assign();
    const [a, b] = d.tasks.filter((t) => t.kind === 'base' && t.week_id === d.weeks[0].id);
    await ok(mentor, 'setWeekReleased', d.weeks[0].id, true, true);
    db.raw.prepare('UPDATE plan_tasks SET links = ? WHERE week_id = ?').run(JSON.stringify(CADERNO), d.weeks[0].id);
    await ok(mentor, 'createPlanSession', { task_id: a.id, correct: 30, wrong: 10, duration_minutes: 50 });
    await ok(mentor, 'createPlanSession', { task_id: b.id, correct: 5, wrong: 5, duration_minutes: 20 });
    const s = await ok<WeeklySummaryData>(mentor, 'weeklySummary', 'aluno-1', today, today);
    expect(s).toMatchObject({ resolved: 50, correct: 35, minutes: 70, active_days: 1, blocks_done: 2 });
    expect(s.disciplines.map((x) => x.name).sort()).toEqual([a.discipline_name, b.discipline_name].sort());
    expect(s.week?.number).toBe(1);
    expect((await rpc(mentor, 'weeklySummary', 'aluno-1', today, '2000-01-01')).status).toBe(400);
  });

  it('horas por dia: soma as sessões do dia, separa estudo sem tempo de dia sem registro', async () => {
    const d = await assign();
    const [a, b, c] = d.tasks.filter((t) => t.kind === 'base');
    await ok(mentor, 'createPlanSession', { task_id: a.id, correct: 3, wrong: 1, duration_minutes: 50, session_date: '2026-12-01' });
    await ok(mentor, 'createPlanSession', { task_id: b.id, correct: 3, wrong: 1, duration_minutes: 40, session_date: '2026-12-01' });
    await ok(mentor, 'createPlanSession', { task_id: b.id, correct: 3, wrong: 1, session_date: '2026-12-02' });
    await ok(mentor, 'createPlanSession', { task_id: c.id, correct: 3, wrong: 1, duration_minutes: 30, session_date: '2026-12-08' });
    db.raw.prepare("INSERT INTO users (id, role, full_name, email, password_hash) VALUES ('sem-plano', 'student', 'Bia', 'bia@x.com', 'x')").run();

    const r = await ok<StudyHoursData>(mentor, 'studyHours', '2026-12-01', '2026-12-07');
    expect(r.students).toEqual([
      {
        student_id: 'aluno-1',
        student_name: 'Ana Souza',
        minutes: 90,
        days: [
          { date: '2026-12-01', minutes: 90 },
          { date: '2026-12-02', minutes: 0 },
        ],
      },
    ]);
    expect((await rpc(mentor, 'studyHours', '2026-12-07', '2026-12-01')).status).toBe(400);
    expect((await rpc(mentor, 'studyHours', '2026-01-01', '2026-12-01')).status).toBe(400);
  });

  it('comentário do resumo usa a IA e devolve o texto', async () => {
    await assign();
    let prompt = '';
    env.AI = {
      run: async (_model, input) => {
        prompt = JSON.stringify(input);
        return { response: '  Boa semana, Ana! Foque em Português.  ' };
      },
    };
    const r = await ok<{ comment: string }>(mentor, 'weeklySummaryComment', 'aluno-1', today, today);
    expect(r.comment).toBe('Boa semana, Ana! Foque em Português.');
    expect(prompt).toContain('Ana');
    expect(prompt).not.toContain('aluno@x.com');
  });
});
