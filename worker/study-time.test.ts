// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import type { StudyHoursData } from '../src/lib/mentor-tools';
import type { MockExam } from '../src/lib/mock-exams';
import { PLAN_TIMEZONE, todayInZone } from '../src/lib/plan-calc';
import type { FlashcardTimeEntry, PlanDetail } from '../src/lib/plan-types';
import type { PlanStudy } from '../src/lib/rank';
import type { RankingResult } from '../src/lib/ranking';
import { handleApi, type AppEnv } from './app';
import { hashPassword } from './crypto';
import { createTestDb } from './test/sqlite-d1';

let env: AppEnv;
let db: ReturnType<typeof createTestDb>;
let mentor: string;
let ana: string;
let bruno: string;
let planId: string;
const today = todayInZone(PLAN_TIMEZONE);

async function call(path: string, body: unknown, cookie?: string) {
  const res = await handleApi(
    new Request(`https://m.example.com${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
      body: JSON.stringify(body),
    }),
    env,
  );
  return { status: res.status, data: (await res.json()) as Record<string, unknown>, cookie: res.headers.get('Set-Cookie')?.split(';')[0] ?? '' };
}
const status = async (cookie: string, method: string, ...args: unknown[]) => (await call('/api/rpc', { method, args }, cookie)).status;
async function ok<T = unknown>(cookie: string, method: string, ...args: unknown[]): Promise<T> {
  const res = await call('/api/rpc', { method, args }, cookie);
  if (res.status !== 200) throw new Error(`${method}: ${res.status} ${String(res.data.error)}`);
  return res.data.result as T;
}
const plan = () => ok<PlanDetail>(ana, 'getPlan', planId);
const me = async () => (await ok<RankingResult>(ana, 'getRanking')).rows.find((r) => r.is_me)!;

beforeEach(async () => {
  db = createTestDb();
  env = { DB: db };
  const insert = db.raw.prepare('INSERT INTO users (id, role, full_name, email, password_hash) VALUES (?, ?, ?, ?, ?)');
  insert.run('m', 'mentor', 'Mentor', 'm@x.com', await hashPassword('senha-mentor'));
  insert.run('a', 'student', 'Ana Lima', 'a@x.com', await hashPassword('1234'));
  insert.run('b', 'student', 'Bruno Reis', 'b@x.com', await hashPassword('1234'));
  mentor = (await call('/api/auth/login', { email: 'm@x.com', password: 'senha-mentor' })).cookie;
  ana = (await call('/api/auth/login', { email: 'a@x.com', password: '1234' })).cookie;
  bruno = (await call('/api/auth/login', { email: 'b@x.com', password: '1234' })).cookie;
  await ok(mentor, 'importPlanTemplates');
  planId = (await ok<{ id: string }>(mentor, 'assignPlan', 'a', 'pcpe-agente-2027')).id;
  db.raw.prepare('UPDATE plan_weeks SET released = 1 WHERE assignment_id = ?').run(planId);
  db.raw.prepare(`UPDATE plan_tasks SET released = 1, links = '[{"title":"C","url":"https://example.com/c"}]' WHERE assignment_id = ?`).run(planId);
});

describe('tempo de simulado, redação e flashcards', () => {
  const exam = { title: 'S1', kind: 'certo_errado', exam_date: today, correct: 70, wrong: 20, blank: 10, score: 50, max_score: 100 };

  it('soma 10 pontos por hora no ranking, no quadro do aluno, nas horas por dia e no resumo', async () => {
    const week = (await plan()).weeks[0];
    await ok(ana, 'saveMockExam', { ...exam, duration_minutes: 200 });
    await ok(ana, 'setEssaySubmitted', week.id, true, null, { minutes: 70 });
    await ok(ana, 'addFlashcardTime', 30);
    // 500 + 500 + 300 min = 50 pontos.
    expect(await me()).toMatchObject({ minutes: 300, points: 1050, essays: 1, mock_exams: 1, flashcards: 0 });

    const data = await ok<{ planStudy: PlanStudy }>(ana, 'fetchAllData');
    expect(data.planStudy.times!.map((t) => [t.date, t.minutes]).sort()).toEqual([[today, 200], [today, 30], [today, 70]].sort());
    const hours = await ok<StudyHoursData>(mentor, 'studyHours', today, today);
    expect(hours.students.find((s) => s.student_id === 'a')).toMatchObject({ minutes: 300 });
    expect(await ok(mentor, 'weeklySummary', 'a', today, today)).toMatchObject({ minutes: 300, active_days: 1 });
  });

  it('desmarcar a redação tira o tempo; corrigir muda tempo e data', async () => {
    const week = (await plan()).weeks[0];
    await ok(ana, 'setEssaySubmitted', week.id, true, null, { minutes: 60, date: '2026-12-20' });
    let saved = (await plan()).weeks[0];
    expect(saved).toMatchObject({ essay_minutes: 60, essay_submitted_at: '2026-12-20T15:00:00.000Z' });
    await ok(ana, 'setEssaySubmitted', week.id, true, null, { minutes: 90, date: '2026-12-20' });
    saved = (await plan()).weeks[0];
    expect(saved).toMatchObject({ essay_minutes: 90, essay_submitted_at: '2026-12-20T15:00:00.000Z' });
    expect(await status(ana, 'setEssaySubmitted', week.id, true, null, { date: '2099-01-01' })).toBe(400);
    expect(await status(ana, 'setEssaySubmitted', week.id, true, null, { minutes: 1441 })).toBe(400);
    await ok(ana, 'setEssaySubmitted', week.id, false);
    expect((await me()).minutes).toBe(0);
    expect((await plan()).weeks[0].essay_minutes).toBeNull();
  });

  it('simulado: tempo opcional, e editar sem o campo mantém o que havia', async () => {
    await ok(ana, 'saveMockExam', { ...exam, duration_minutes: 200 });
    const [saved] = await ok<MockExam[]>(ana, 'listMockExams');
    await ok(ana, 'saveMockExam', { ...exam, id: saved.id, title: 'S1b' });
    expect((await ok<MockExam[]>(ana, 'listMockExams'))[0]).toMatchObject({ title: 'S1b', duration_minutes: 200 });
    await ok(ana, 'saveMockExam', { ...exam, id: saved.id, duration_minutes: null });
    expect((await ok<MockExam[]>(ana, 'listMockExams'))[0].duration_minutes).toBeNull();
    expect(await status(ana, 'saveMockExam', { ...exam, duration_minutes: 1.5 })).toBe(400);
  });

  it('flashcards: só o próprio aluno registra, vê e apaga', async () => {
    await ok(ana, 'addFlashcardTime', 30);
    const [entry] = await ok<FlashcardTimeEntry[]>(ana, 'todayFlashcardTime');
    expect(entry.minutes).toBe(30);
    expect(await ok(bruno, 'todayFlashcardTime')).toEqual([]);
    expect(await status(bruno, 'deleteFlashcardTime', entry.id)).toBe(404);
    expect(await status(mentor, 'addFlashcardTime', 30)).toBe(403);
    for (const bad of [0, -5, 1441, '30', null]) expect(await status(ana, 'addFlashcardTime', bad)).toBe(400);
    await ok(ana, 'deleteFlashcardTime', entry.id);
    expect((await me()).minutes).toBe(0);
  });
});

describe('bloco só com teoria ou videoaula', () => {
  it('conclui o bloco sem acertos e erros, com tempo obrigatório, e avisa o mentor', async () => {
    const task = (await plan()).tasks.find((t) => t.kind === 'base' && !t.locked)!;
    expect(await status(ana, 'createPlanSession', { task_id: task.id, correct: 0, wrong: 0, duration_minutes: 30 })).toBe(400);
    expect(await status(ana, 'createPlanSession', { task_id: task.id, study_kind: 'teoria', correct: 0, wrong: 0 })).toBe(400);
    expect(await status(ana, 'createPlanSession', { task_id: task.id, study_kind: 'outro', correct: 1, wrong: 0, duration_minutes: 30 })).toBe(400);
    // Números enviados junto com videoaula não contam.
    await ok(ana, 'createPlanSession', { task_id: task.id, study_kind: 'videoaula', correct: 9, wrong: 1, duration_minutes: 60 });
    const session = (await plan()).sessions[0];
    expect(session).toMatchObject({ study_kind: 'videoaula', resolved: 0, duration_minutes: 60 });
    expect(await me()).toMatchObject({ questions: 0, minutes: 60, points: 10 });
    const data = await ok<{ planStudy: PlanStudy }>(ana, 'fetchAllData');
    expect(data.planStudy.goals[0].done).toBe(1);
    const row = db.raw.prepare("SELECT resolved FROM mentor_notifications WHERE kind = 'task_done' AND ref_id = ?").get(task.id);
    expect(row).toMatchObject({ resolved: 0 });
    // Corrigir para questões.
    await ok(ana, 'updatePlanSession', session.id, { correct: 9, wrong: 1, duration_minutes: 60 });
    expect((await plan()).sessions[0]).toMatchObject({ study_kind: 'questoes', resolved: 10 });
  });
});
