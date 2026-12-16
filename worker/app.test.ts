// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { handleApi, type AppEnv } from './app';
import { hashPassword } from './crypto';
import { createTestDb } from './test/sqlite-d1';

const BASE = 'https://mentoria.example.com';
let env: AppEnv;
let db: ReturnType<typeof createTestDb>;

async function call(
  path: string,
  { body, cookie, method, headers = {} }: { body?: unknown; cookie?: string; method?: string; headers?: Record<string, string> } = {},
) {
  const res = await handleApi(
    new Request(`${BASE}${path}`, {
      method: method ?? (body === undefined ? 'GET' : 'POST'),
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(cookie ? { Cookie: cookie } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
  );
  const data = (await res.json()) as Record<string, unknown>;
  return { status: res.status, data, setCookie: res.headers.get('Set-Cookie') };
}

async function loginAs(email: string, password: string) {
  const res = await call('/api/auth/login', { body: { email, password } });
  expect(res.status).toBe(200);
  return res.setCookie!.split(';')[0];
}

const rpc = async (cookie: string, method: string, ...args: unknown[]) =>
  call('/api/rpc', { cookie, body: { method, args } });

beforeEach(async () => {
  db = createTestDb();
  env = { DB: db };
  db.raw
    .prepare("INSERT INTO users (id, role, full_name, email, password_hash) VALUES ('mentor-1', 'mentor', 'Mentor', 'mentor@x.com', ?)")
    .run(await hashPassword('senha-mentor'));
});

describe('autenticação', () => {
  it('recusa senha errada e e-mail inexistente com a mesma mensagem', async () => {
    const wrong = await call('/api/auth/login', { body: { email: 'mentor@x.com', password: 'errada' } });
    const missing = await call('/api/auth/login', { body: { email: 'ninguem@x.com', password: 'errada' } });
    expect(wrong.status).toBe(401);
    expect(missing.status).toBe(401);
    expect(wrong.data.error).toBe(missing.data.error);
  });

  it('cria sessão com cookie HttpOnly e Secure, e logout encerra a sessão', async () => {
    const res = await call('/api/auth/login', { body: { email: 'MENTOR@x.com', password: 'senha-mentor' } });
    expect(res.status).toBe(200);
    expect(res.setCookie).toMatch(/HttpOnly/);
    expect(res.setCookie).toMatch(/Secure/);
    expect(res.setCookie).toMatch(/SameSite=Lax/);
    const cookie = res.setCookie!.split(';')[0];

    const me = await call('/api/auth/me', { cookie });
    expect((me.data.profile as { role: string }).role).toBe('mentor');
    expect(JSON.stringify(me.data)).not.toContain('pbkdf2');

    await call('/api/auth/logout', { cookie, body: {} });
    const after = await call('/api/auth/me', { cookie });
    expect(after.data.profile).toBeNull();
  });

  it('exige login para a API de dados', async () => {
    const res = await rpc('mentoria_session=' + 'a'.repeat(64), 'fetchAllData');
    expect(res.status).toBe(401);
  });

  it('bloqueia CSRF: corpo que não é JSON e origem de outro site', async () => {
    const form = await call('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    expect(form.status).toBe(415);
    const foreign = await call('/api/auth/login', {
      body: { email: 'mentor@x.com', password: 'senha-mentor' },
      headers: { Origin: 'https://site-malicioso.com' },
    });
    expect(foreign.status).toBe(403);
  });

  it('aplica o limite de tentativas de login', async () => {
    let calls = 0;
    env.LOGIN_LIMITER = { limit: async () => ({ success: ++calls <= 2 }) };
    await call('/api/auth/login', { body: { email: 'mentor@x.com', password: 'x' } });
    await call('/api/auth/login', { body: { email: 'mentor@x.com', password: 'x' } });
    const third = await call('/api/auth/login', { body: { email: 'mentor@x.com', password: 'senha-mentor' } });
    expect(third.status).toBe(429);
  });

  it('recusa operações desconhecidas', async () => {
    const cookie = await loginAs('mentor@x.com', 'senha-mentor');
    const res = await rpc(cookie, 'constructor');
    expect(res.status).toBe(400);
  });
});

describe('regras de acesso entre mentor e alunos', () => {
  async function setup() {
    db.raw.exec(`INSERT INTO exams (id, name, organization) VALUES ('exam-outro', 'Outro concurso', 'Banca');
      INSERT INTO subjects (id, exam_id, name, sort_order) VALUES ('sub-outro', 'exam-outro', 'Matéria', 0);
      INSERT INTO topics (id, subject_id, title, sort_order) VALUES ('top-outro', 'sub-outro', 'Assunto', 0);`);
    const mentor = await loginAs('mentor@x.com', 'senha-mentor');
    const created = await rpc(mentor, 'createStudent', {
      fullName: 'Ana',
      email: 'ana@x.com',
      password: 'senha-ana-123',
      examId: 'seed-pcpe-2026',
    });
    expect(created.status).toBe(200);
    const anaId = (created.data.result as { id: string }).id;
    const bia = await rpc(mentor, 'createStudent', {
      fullName: 'Bia',
      email: 'bia@x.com',
      password: 'senha-bia-123',
      examId: 'exam-outro',
    });
    const biaId = (bia.data.result as { id: string }).id;
    const ana = await loginAs('ana@x.com', 'senha-ana-123');
    return { mentor, ana, anaId, biaId };
  }

  it('mentor cria aluno com plano; e-mail repetido e senha curta são recusados', async () => {
    const { mentor, anaId } = await setup();
    const data = (await rpc(mentor, 'fetchAllData')).data.result as {
      students: { id: string }[];
      plans: { student_id: string; exam_id: string }[];
    };
    expect(data.students.map((s) => s.id)).toContain(anaId);
    expect(data.plans.find((p) => p.student_id === anaId)?.exam_id).toBe('seed-pcpe-2026');

    const dup = await rpc(mentor, 'createStudent', { fullName: 'X', email: 'ANA@x.com', password: 'qualquer-123', examId: null });
    expect(dup.status).toBe(409);
    const short = await rpc(mentor, 'createStudent', { fullName: 'X', email: 'x@x.com', password: '123', examId: null });
    expect((await rpc(mentor, 'createStudent', { fullName: 'S', email: 's@x.com', password: '1234', examId: null })).status).toBe(200);
    expect(short.status).toBe(400);
  });

  it('só o mentor ajusta os critérios dos ranks; o aluno lê os mesmos números', async () => {
    const { mentor, ana } = await setup();
    const before = (await rpc(ana, 'fetchAllData')).data.result as { rankSettings: { windowDays: number; criteria: { S: { minQuestions: number } } } };
    expect(before.rankSettings.windowDays).toBe(30);
    expect(before.rankSettings.criteria.S.minQuestions).toBe(3500);

    const novo = { ...before.rankSettings, windowDays: 21, criteria: { ...before.rankSettings.criteria, S: { ...before.rankSettings.criteria.S, minQuestions: 4000 } } };
    expect((await rpc(ana, 'updateRankSettings', novo)).status).toBe(403);
    expect((await rpc(mentor, 'updateRankSettings', { ...novo, windowDays: 500 })).status).toBe(400);
    expect((await rpc(mentor, 'updateRankSettings', novo)).status).toBe(200);

    const after = (await rpc(ana, 'fetchAllData')).data.result as typeof before;
    expect(after.rankSettings.windowDays).toBe(21);
    expect(after.rankSettings.criteria.S.minQuestions).toBe(4000);
  });

  it('aluno vê só os próprios dados e o edital do seu concurso', async () => {
    const { mentor, ana, anaId, biaId } = await setup();
    const topics = (await rpc(mentor, 'fetchAllData')).data.result as { topics: { id: string; subject_id: string }[] };
    const pcalTopic = db.raw
      .prepare("SELECT t.id FROM topics t JOIN subjects s ON s.id = t.subject_id WHERE s.exam_id = 'exam-outro' LIMIT 1")
      .get() as { id: string };
    await rpc(mentor, 'createActivity', { student_id: biaId, topic_id: pcalTopic.id, activity_type: 'teoria', target_questions: null, links: [], guidance: '' });

    const mine = (await rpc(ana, 'fetchAllData')).data.result as {
      students: { id: string }[];
      exams: { id: string; is_active: boolean }[];
      activities: unknown[];
      topics: unknown[];
    };
    expect(mine.students.map((s) => s.id)).toEqual([anaId]);
    expect(mine.exams.map((e) => e.id)).toEqual(['seed-pcpe-2026']);
    expect(mine.exams[0].is_active).toBe(true);
    expect(mine.activities).toHaveLength(0);
    expect(mine.topics.length).toBeGreaterThan(0);
    expect(mine.topics.length).toBeLessThan(topics.topics.length);
  });

  it('aluno não altera o edital, outras metas nem registros de outros alunos', async () => {
    const { mentor, ana, anaId, biaId } = await setup();
    expect((await rpc(ana, 'createExam', { name: 'X', organization: '', exam_date: null })).status).toBe(403);
    expect((await rpc(ana, 'createStudent', { fullName: 'X', email: 'y@x.com', password: '12345678', examId: null })).status).toBe(403);

    const topicId = 'seed-pcpe-2026-s0-t0';
    const goal = (await rpc(mentor, 'createActivity', { student_id: anaId, topic_id: topicId, activity_type: 'questoes', target_questions: 20, links: [], guidance: 'Faça 20' })).data.result as { id: string; sort_order: number };
    expect(goal.sort_order).toBe(0);

    // Aluno conclui a meta (data automática), mas não muda a orientação.
    expect((await rpc(ana, 'updateActivity', goal.id, { is_completed: true, student_notes: 'feito' })).status).toBe(200);
    const after = db.raw.prepare('SELECT is_completed, completed_at FROM study_activities WHERE id = ?').get(goal.id) as { is_completed: number; completed_at: string };
    expect(after.is_completed).toBe(1);
    expect(after.completed_at).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect((await rpc(ana, 'updateActivity', goal.id, { guidance: 'hack' })).status).toBe(403);
    expect((await rpc(ana, 'reorderActivities', [goal.id])).status).toBe(403);

    // Registro em nome de outra aluna é recusado.
    const foreign = await rpc(ana, 'createStudyLog', { student_id: biaId, activity_id: null, topic_id: topicId, logged_date: '2026-12-11', total_questions: 10, wrong_questions: 1, blank_questions: 0, notes: '' });
    expect(foreign.status).toBe(403);
    const biaLog = (await rpc(mentor, 'createStudyLog', { student_id: biaId, activity_id: null, topic_id: 'top-outro', logged_date: '2026-12-11', total_questions: 5, wrong_questions: 1, blank_questions: 0, notes: '' })).data.result as { id: string };
    expect((await rpc(ana, 'deleteStudyLog', biaLog.id)).status).toBe(403);
    expect((await rpc(ana, 'updateStudyLog', biaLog.id, { notes: 'x' })).status).toBe(403);
  });

  it('registro de questões atualiza o progresso do edital do aluno', async () => {
    const { ana, anaId } = await setup();
    const topicId = 'seed-pcpe-2026-s0-t0-u0';
    const log = await rpc(ana, 'createStudyLog', { student_id: anaId, activity_id: null, topic_id: topicId, logged_date: '2026-12-11', total_questions: 10, wrong_questions: 2, blank_questions: 1, notes: '' });
    expect(log.status).toBe(200);
    expect((log.data.result as { marks_theory_done: boolean }).marks_theory_done).toBe(false);
    const progress = db.raw.prepare('SELECT status FROM student_topic_progress WHERE student_id = ? AND topic_id = ?').get(anaId, topicId) as { status: string };
    expect(progress.status).toBe('em_andamento');

    const bad = await rpc(ana, 'createStudyLog', { student_id: anaId, activity_id: null, topic_id: topicId, logged_date: '2026-12-11', total_questions: 2, wrong_questions: 2, blank_questions: 1, notes: '' });
    expect(bad.status).toBe(400);
  });
});

describe('edital e metas do mentor', () => {
  it('importa edital sem duplicar e de forma atômica', async () => {
    const mentor = await loginAs('mentor@x.com', 'senha-mentor');
    const exam = (await rpc(mentor, 'createExam', { name: 'Teste', organization: 'Banca', exam_date: null })).data.result as { id: string };
    await rpc(mentor, 'importSyllabus', exam.id, [{ name: 'Português', topics: [{ title: 'Crase', subtopics: ['A'] }] }]);
    const second = await rpc(mentor, 'importSyllabus', exam.id, [
      { name: ' português ', topics: [{ title: 'crase', subtopics: ['A', 'B'] }, { title: 'Regência', subtopics: [] }] },
    ]);
    expect(second.status).toBe(200);
    const rows = db.raw
      .prepare('SELECT t.title, t.parent_id IS NULL AS root, t.sort_order FROM topics t JOIN subjects s ON s.id = t.subject_id WHERE s.exam_id = ? ORDER BY root DESC, t.sort_order')
      .all(exam.id) as { title: string }[];
    expect(rows.map((r) => r.title)).toEqual(['Crase', 'Regência', 'A', 'B']);
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM subjects WHERE exam_id = ?').get(exam.id)).toEqual({ n: 1 });

    // Falha no meio do lote: nada é gravado.
    const before = (db.raw.prepare('SELECT COUNT(*) AS n FROM topics').get() as { n: number }).n;
    db.raw.exec("CREATE TRIGGER boom BEFORE INSERT ON topics WHEN NEW.title = 'Explode' BEGIN SELECT RAISE(ABORT, 'falha simulada'); END;");
    const failed = await rpc(mentor, 'importSyllabus', exam.id, [{ name: 'Nova', topics: [{ title: 'Ok', subtopics: ['Explode'] }] }]);
    expect(failed.status).toBe(500);
    expect((db.raw.prepare('SELECT COUNT(*) AS n FROM topics').get() as { n: number }).n).toBe(before);
    expect(db.raw.prepare("SELECT COUNT(*) AS n FROM subjects WHERE name = 'Nova'").get()).toEqual({ n: 0 });
  });

  it('reordena a fila de metas', async () => {
    const mentor = await loginAs('mentor@x.com', 'senha-mentor');
    const student = (await rpc(mentor, 'createStudent', { fullName: 'C', email: 'c@x.com', password: '12345678', examId: null })).data.result as { id: string };
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await rpc(mentor, 'createActivity', { student_id: student.id, topic_id: 'seed-pcpe-2026-s0-t0', activity_type: 'teoria', target_questions: null, links: [{ title: 'Aula', url: 'https://x.com' }], guidance: '' });
      ids.push((r.data.result as { id: string }).id);
    }
    await rpc(mentor, 'reorderActivities', [...ids].reverse());
    const order = db.raw.prepare('SELECT id FROM study_activities ORDER BY sort_order').all() as { id: string }[];
    expect(order.map((o) => o.id)).toEqual([...ids].reverse());
    const data = (await rpc(mentor, 'fetchAllData')).data.result as { activities: { links: unknown[] }[] };
    expect(data.activities[0].links).toEqual([{ title: 'Aula', url: 'https://x.com' }]);
  });
});

describe('importação com Workers AI', () => {
  it('só o mentor usa e o resultado é saneado', async () => {
    env.AI = {
      run: async () => ({
        response: { subjects: [{ name: ' Direito ', topics: [{ title: 'CF', subtopics: ['Art. 5º', ''] }, { title: '', subtopics: [] }] }] },
      }),
    };
    const mentor = await loginAs('mentor@x.com', 'senha-mentor');
    const ok = await call('/api/parse-syllabus', { cookie: mentor, body: { text: 'Direito: CF' } });
    expect(ok.status).toBe(200);
    expect(ok.data.subjects).toEqual([{ name: 'Direito', topics: [{ title: 'CF', subtopics: ['Art. 5º'] }] }]);

    await rpc(mentor, 'createStudent', { fullName: 'D', email: 'd@x.com', password: '12345678', examId: null });
    const student = await loginAs('d@x.com', '12345678');
    expect((await call('/api/parse-syllabus', { cookie: student, body: { text: 'x' } })).status).toBe(403);
    expect((await call('/api/parse-syllabus', { body: { text: 'x' } })).status).toBe(401);
  });

  it('aceita resposta em texto JSON e trata JSON inválido', async () => {
    const mentor = await loginAs('mentor@x.com', 'senha-mentor');
    env.AI = { run: async () => ({ response: JSON.stringify({ subjects: [{ name: 'A', topics: [{ title: 'B', subtopics: [] }] }] }) }) };
    expect((await call('/api/parse-syllabus', { cookie: mentor, body: { text: 'x' } })).status).toBe(200);
    env.AI = { run: async () => ({ response: 'não é json' }) };
    expect((await call('/api/parse-syllabus', { cookie: mentor, body: { text: 'x' } })).status).toBe(502);
  });
});

describe('primeiro acesso', () => {
  beforeEach(() => {
    db.raw.exec("DELETE FROM users");
    env.BOOTSTRAP_MENTOR_EMAIL = 'dono@x.com';
  });

  it('só o e-mail autorizado cria o mentor, uma única vez, e já entra logado', async () => {
    expect((await call('/api/auth/setup')).data.needsSetup).toBe(true);

    const other = await call('/api/auth/setup', { body: { email: 'intruso@x.com', fullName: 'X', password: '12345678' } });
    expect(other.status).toBe(403);
    const short = await call('/api/auth/setup', { body: { email: 'dono@x.com', fullName: 'Dono', password: '123' } });
    expect(short.status).toBe(400);

    const ok = await call('/api/auth/setup', { body: { email: 'DONO@x.com', fullName: 'Dono', password: 'senha-do-dono' } });
    expect(ok.status).toBe(200);
    expect((ok.data.profile as { role: string }).role).toBe('mentor');
    const cookie = ok.setCookie!.split(';')[0];
    expect(((await call('/api/auth/me', { cookie })).data.profile as { email: string }).email).toBe('dono@x.com');

    expect((await call('/api/auth/setup')).data.needsSetup).toBe(false);
    const again = await call('/api/auth/setup', { body: { email: 'dono@x.com', fullName: 'Outro', password: 'outra-senha-1' } });
    expect(again.status).toBe(409);
    expect((await call('/api/auth/login', { body: { email: 'dono@x.com', password: 'senha-do-dono' } })).status).toBe(200);
  });

  it('fica desligado sem BOOTSTRAP_MENTOR_EMAIL', async () => {
    env.BOOTSTRAP_MENTOR_EMAIL = undefined;
    expect((await call('/api/auth/setup')).data.needsSetup).toBe(false);
    expect((await call('/api/auth/setup', { body: { email: 'dono@x.com', fullName: 'D', password: '12345678' } })).status).toBe(404);
  });
});

describe('convites de alunos', () => {
  async function mentorWithStudentGoals() {
    const mentor = await loginAs('mentor@x.com', 'senha-mentor');
    const model = (await rpc(mentor, 'createStudent', { fullName: 'Modelo', email: 'modelo@x.com', password: '1234', examId: 'seed-pcpe-2026' })).data.result as { id: string };
    await rpc(mentor, 'createActivity', { student_id: model.id, topic_id: 'seed-pcpe-2026-s0-t0', activity_type: 'teoria', target_questions: null, links: [], guidance: 'Leia' });
    return { mentor, modelId: model.id };
  }

  it('aluno aceita o convite, cria a conta com senha simples e já entra', async () => {
    const { mentor, modelId } = await mentorWithStudentGoals();
    const created = await rpc(mentor, 'createInvite', { examId: 'seed-pcpe-2026', fullName: 'Carla', copyGoalsFromStudentId: modelId });
    expect(created.status).toBe(200);
    const { token } = created.data.result as { token: string };
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(db.raw.prepare('SELECT * FROM invites').all())).not.toContain(token);

    const info = await call(`/api/invites/${token}`);
    expect(info.status).toBe(200);
    expect(info.data.invite).toMatchObject({ fullName: 'Carla', examName: 'PCPE — Agente e Escrivão', mentorName: 'Mentor' });

    const short = await call(`/api/invites/${token}/accept`, { body: { fullName: 'Carla', email: 'carla@x.com', password: '123' } });
    expect(short.status).toBe(400);
    const ok = await call(`/api/invites/${token}/accept`, { body: { fullName: 'Carla', email: 'carla@x.com', password: '1234' } });
    expect(ok.status).toBe(200);
    const cookie = ok.setCookie!.split(';')[0];
    const data = (await rpc(cookie, 'fetchAllData')).data.result as { plans: { exam_id: string; mentor_id: string }[]; activities: { guidance: string }[] };
    expect(data.plans[0]).toMatchObject({ exam_id: 'seed-pcpe-2026', mentor_id: 'mentor-1' });
    expect(data.activities.map((a) => a.guidance)).toEqual(['Leia']);

    // Uso único.
    expect((await call(`/api/invites/${token}`)).status).toBe(410);
    expect((await call(`/api/invites/${token}/accept`, { body: { fullName: 'X', email: 'x2@x.com', password: '1234' } })).status).toBe(410);
    const list = (await rpc(mentor, 'listInvites')).data.result as { status: string }[];
    expect(list[0].status).toBe('usado');
  });

  it('respeita e-mail do convite, cancelamento, validade e só o mentor gera convites', async () => {
    const mentor = await loginAs('mentor@x.com', 'senha-mentor');
    const withEmail = (await rpc(mentor, 'createInvite', { examId: null, email: 'certo@x.com' })).data.result as { token: string; invite: { id: string } };
    expect((await call(`/api/invites/${withEmail.token}/accept`, { body: { fullName: 'X', email: 'errado@x.com', password: '1234' } })).status).toBe(403);

    await rpc(mentor, 'revokeInvite', withEmail.invite.id);
    expect((await call(`/api/invites/${withEmail.token}`)).status).toBe(410);

    const old = (await rpc(mentor, 'createInvite', { examId: null })).data.result as { token: string; invite: { id: string } };
    db.raw.prepare("UPDATE invites SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?").run(old.invite.id);
    expect((await call(`/api/invites/${old.token}`)).status).toBe(410);
    expect((await call('/api/invites/' + 'f'.repeat(64))).status).toBe(404);

    const st = (await rpc(mentor, 'createStudent', { fullName: 'E', email: 'e@x.com', password: '1234', examId: null })).data.result as { id: string };
    expect(st.id).toBeTruthy();
    const student = await loginAs('e@x.com', '1234');
    expect((await rpc(student, 'createInvite', { examId: null })).status).toBe(403);
    expect((await rpc(student, 'listInvites')).status).toBe(403);
  });
});
