// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import type {
  AnswerResult,
  GenerateResult,
  Question,
  QuestionBlockOption,
  QuestionLaw,
  QuestionLawDetail,
  QuestionReport,
  SolveFilterOption,
  SolveQuestion,
  UndoResult,
} from '../src/lib/question-types';
import { handleApi, type AppEnv } from './app';
import { hashPassword } from './crypto';
import { sanitizeQuestions, sliceLaw } from './question-ai';
import type { PlanStudy } from '../src/lib/rank';
import { STUDENT_QUESTIONS_ENABLED } from '../src/lib/question-types';
import { QUESTION_RPC_METHODS, QuestionBankService, STUDENT_QUESTION_METHODS } from './questions';
import { createTestDb } from './test/sqlite-d1';

const BASE = 'https://mentoria.example.com';
const LAW = 'pmal-estatuto';
const BLOCK = 'pmal-soldado-2027:legislacao-pmal:b01';
const LAW_TEXT = `LEI DE TESTE
Art. 1º Este Estatuto regula a situação, os deveres e os direitos dos policiais militares.
Art. 2º A carreira policial militar é caracterizada por atividade contínua.
§ 1º   A carreira é privativa do pessoal
da ativa.`;

let env: AppEnv;
let db: ReturnType<typeof createTestDb>;
let mentor: string;
let student: string;
let prompts: string[];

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

const item = (over: Record<string, unknown> = {}) => ({
  article: 'art. 2º, § 1º',
  intro: 'Acerca do Estatuto, julgue o item a seguir.',
  statement: 'A carreira policial militar é privativa do pessoal da ativa.',
  answer: 'C',
  law_excerpt: 'A carreira é privativa do pessoal da ativa.',
  explanation: 'É o que diz o § 1º do art. 2º.',
  ...over,
});

/** A IA de mentira devolve estes itens, uma lista por chamada (a última se repete). */
function fakeAi(...replies: unknown[]) {
  let n = 0;
  env.AI = {
    run: async (_model, input) => {
      prompts.push(JSON.stringify(input.messages));
      const reply = replies[Math.min(n++, replies.length - 1)];
      if (reply instanceof Error) throw reply;
      return { response: reply };
    },
  };
}

const lawInput = async (over: Record<string, unknown> = {}) => {
  const l = await ok<QuestionLawDetail>(mentor, 'getQuestionLaw', LAW);
  return { name: l.name, reference: l.reference, template_id: l.template_id, block_id: l.block_id, law_text: LAW_TEXT, ...over };
};

/** Grava questões direto no banco e devolve os ids. */
function seed(rows: { answer?: string; status?: string; law?: string }[]): number[] {
  return rows.map((r, i) =>
    Number(
      db.raw
        .prepare(
          `INSERT INTO questions (law_id, article, intro, statement, answer, law_excerpt, explanation, status, created_at, updated_at)
           VALUES (?, 'art. 1º', 'Julgue o item.', ?, ?, 'trecho da lei', 'explicação', ?, '', '')`,
        )
        .run(r.law ?? LAW, `Enunciado ${i}`, r.answer ?? 'C', r.status ?? 'approved').lastInsertRowid,
    ),
  );
}

/**
 * Marca "Questões do banco" (e libera) as tarefas do bloco no plano do aluno: com a aba Questões
 * desligada, o aluno só alcança o banco por esses blocos.
 */
function bankBlock(block = BLOCK) {
  db.raw
    .prepare('UPDATE plan_tasks SET question_bank = 1, released = 1 WHERE block_id IN (SELECT id FROM plan_blocks WHERE template_block_id = ?)')
    .run(block);
  db.raw.prepare('UPDATE plan_weeks SET released = 1').run();
}

/**
 * O aluno direto no serviço: a tela dele pode estar desligada na API (STUDENT_QUESTIONS_ENABLED),
 * mas o recorte por concurso já fica testado para quando for ligada.
 */
const studentBank = () =>
  new QuestionBankService(db, { id: 'aluno-1', role: 'student', full_name: 'Ana', email: 'aluno@x.com', created_at: '' });
async function studentOk<T = unknown>(method: string, ...args: unknown[]): Promise<T> {
  const fn = studentBank()[method as 'listSolveFilters'] as (...a: unknown[]) => Promise<unknown>;
  return (await fn.apply(studentBank(), args)) as T;
}
/** Status HTTP que o serviço daria ao aluno (200 quando dá certo). */
async function asStudent(method: string, ...args: unknown[]): Promise<number> {
  try {
    await studentOk(method, ...args);
    return 200;
  } catch (err) {
    return (err as { status?: number }).status ?? 500;
  }
}

beforeEach(async () => {
  db = createTestDb();
  env = { DB: db };
  prompts = [];
  const insert = db.raw.prepare('INSERT INTO users (id, role, full_name, email, password_hash) VALUES (?, ?, ?, ?, ?)');
  insert.run('mentor-1', 'mentor', 'Mentor', 'mentor@x.com', await hashPassword('senha-mentor'));
  insert.run('aluno-1', 'student', 'Ana', 'aluno@x.com', await hashPassword('1234'));
  mentor = await loginAs('mentor@x.com', 'senha-mentor');
  student = await loginAs('aluno@x.com', '1234');
});

describe('acesso ao banco de questões', () => {
  it('recusa ao aluno os métodos do mentor, sem gravar nada', async () => {
    const [id] = seed([{}]);
    const args: Record<string, unknown[]> = {
      getQuestionLaw: [LAW],
      createQuestionLaw: [{ name: 'Lei' }],
      updateQuestionLaw: [LAW, { name: 'Outra' }],
      generateQuestions: [LAW, 5],
      updateQuestion: [id, item()],
      setQuestionStatus: [id, 'discarded'],
      answerQuestion: [id, 'C'],
      reportQuestion: [id, 'erro'],
      resolveQuestionReport: [1],
    };
    for (const method of QUESTION_RPC_METHODS) {
      if (STUDENT_QUESTION_METHODS.includes(method)) continue;
      const res = await rpc(student, method, ...(args[method] ?? []));
      expect([method, res.status]).toEqual([method, 403]);
    }
    // Os do aluno passam, mas sem bloco liberado com "Questões do banco" não há o que resolver.
    expect((await rpc(student, 'answerQuestion', id, 'C')).status).toBe(404);
    expect((await rpc<unknown[]>(student, 'listSolveQuestions', {})).result).toEqual([]);
    const count = (table: string) => (db.raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
    expect(count('question_laws')).toBe(3);
    expect(db.raw.prepare("SELECT status FROM questions WHERE id = ?").get(id)).toEqual({ status: 'approved' });
  });

  it('aluno sem plano ativo não vê, não responde e não reporta nenhuma questão', async () => {
    const [id] = seed([{}]);
    expect(await studentOk('listSolveFilters')).toEqual([]);
    expect(await studentOk('listSolveQuestions', {})).toEqual([]);
    expect(await asStudent('answerQuestion', id, 'C')).toBe(404);
    expect(await asStudent('reportQuestion', id, 'erro')).toBe(404);
    const count = (table: string) => (db.raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
    expect(count('question_answers')).toBe(0);
    expect(count('question_reports')).toBe(0);
  });

  it('aluno resolve só as questões do concurso do plano ativo, sem ver o gabarito antes', async () => {
    await ok(mentor, 'importPlanTemplates');
    db.raw.prepare("INSERT INTO question_laws (id, name, template_id, created_at, updated_at) VALUES ('outra', 'Lei de outro concurso', 'pcpe-agente-2027', '', '')").run();
    const [mine, pending, other] = seed([{}, { status: 'pending' }, { law: 'outra' }]);
    await ok(mentor, 'assignPlan', 'aluno-1', 'pmal-soldado-2027');
    bankBlock();
    const list = await studentOk<SolveQuestion[]>('listSolveQuestions', {});
    expect(list.map((q) => q.id)).toEqual([mine]);
    expect(JSON.stringify(list)).not.toContain('explanation');
    expect(await asStudent('answerQuestion', other, 'C')).toBe(404);
    expect(await asStudent('answerQuestion', pending, 'C')).toBe(400);
    expect((await studentOk<AnswerResult>('answerQuestion', mine, 'E')).correct).toBe(false);
    await studentOk('reportQuestion', mine, 'Gabarito errado');
    expect((await ok<QuestionReport[]>(mentor, 'listQuestionReports')).map((r) => r.note)).toEqual(['Gabarito errado']);
    // A resposta do aluno é só dele: não aparece para o mentor.
    expect((await ok<SolveQuestion[]>(mentor, 'listSolveQuestions', { scope: 'unanswered' })).map((q) => q.id)).toEqual([mine, other]);
    expect(await studentOk<UndoResult>('undoLastAnswer')).toEqual({ question_id: mine, last_correct: null });
  });

  it('exige login', async () => {
    expect((await rpc('', 'listQuestionLaws')).status).toBe(401);
  });
});

describe('respostas do aluno no plano e no total de questões', () => {
  type Session = { task_id: string; session_date: string; resolved: number; correct: number; wrong: number; from_question_bank: number };
  const bankSessions = () =>
    db.raw.prepare('SELECT * FROM plan_sessions WHERE from_question_bank = 1').all() as unknown as Session[];

  it('no bloco com "Questões do banco", cada resposta conta na meta do bloco (sessão do dia) e desfazer tira', async () => {
    await ok(mentor, 'importPlanTemplates');
    await ok(mentor, 'assignPlan', 'aluno-1', 'pmal-soldado-2027');
    bankBlock();
    const [a, b] = seed([{ answer: 'C' }, { answer: 'C' }]);
    await ok(student, 'answerQuestion', a, 'C');
    await ok(student, 'answerQuestion', b, 'E');
    const [session] = bankSessions();
    expect(bankSessions()).toHaveLength(1);
    expect(session).toMatchObject({ resolved: 2, correct: 1, wrong: 1 });
    // A tarefa é a do bloco na primeira meta.
    const task = db.raw
      .prepare('SELECT w.number, pb.template_block_id FROM plan_tasks t JOIN plan_weeks w ON w.id = t.week_id JOIN plan_blocks pb ON pb.id = t.block_id WHERE t.id = ?')
      .get(session.task_id);
    expect(task).toEqual({ number: 1, template_block_id: BLOCK });
    // Já entraram na sessão: não contam de novo no total do banco.
    const data = await ok<{ planStudy: PlanStudy }>(student, 'fetchAllData');
    expect(data.planStudy.bank).toEqual([]);
    expect(data.planStudy.sessions).toEqual([expect.objectContaining({ resolved: 2, wrong: 1 })]);

    await ok(student, 'undoLastAnswer');
    expect(bankSessions()[0]).toMatchObject({ resolved: 1, correct: 1, wrong: 0 });
    await ok(student, 'undoLastAnswer');
    expect(bankSessions()).toEqual([]);
  });

  it('com a aba Questões ligada, a resposta conta na meta de qualquer bloco visível (sem marcar)', async () => {
    if (!STUDENT_QUESTIONS_ENABLED) return;
    await ok(mentor, 'importPlanTemplates');
    await ok(mentor, 'assignPlan', 'aluno-1', 'pmal-soldado-2027');
    db.raw
      .prepare(
        `UPDATE plan_tasks SET question_bank = 0, released = 1, links = '[{"title":"Caderno","url":"https://example.com/c"}]'
         WHERE block_id IN (SELECT id FROM plan_blocks WHERE template_block_id = ?)`,
      )
      .run(BLOCK);
    db.raw.prepare('UPDATE plan_weeks SET released = 1').run();
    const [a] = seed([{ answer: 'C' }]);
    await ok(student, 'answerQuestion', a, 'C');
    expect(bankSessions()).toEqual([expect.objectContaining({ resolved: 1, correct: 1 })]);
  });

  it('refazer a mesma questão soma de novo no ranking: bloco aberto, bloco cheio, fora do plano e depois de reiniciar', async () => {
    await ok(mentor, 'importPlanTemplates');
    await ok(mentor, 'assignPlan', 'aluno-1', 'pmal-soldado-2027');
    bankBlock();
    // Cada tarefa do bloco aceita 1 questão: a primeira resposta enche a da meta 1 e as seguintes passam adiante.
    db.raw.prepare('UPDATE plan_tasks SET question_target = 1').run();
    db.raw
      .prepare("INSERT INTO question_laws (id, name, template_id, discipline_id, created_at, updated_at) VALUES ('solta', 'Lei solta', 'pmal-soldado-2027', 'pmal-soldado-2027:legislacao-pmal', '', '')")
      .run();
    const [a, loose] = seed([{}, { law: 'solta' }]);
    type Row = { is_me: boolean; questions: number; points: number };
    const me = async () => (await ok<{ rows: Row[] }>(student, 'getRanking')).rows.find((r) => r.is_me)!;

    for (let n = 1; n <= 8; n++) {
      await ok(student, 'answerQuestion', a, n % 3 === 0 ? 'E' : 'C');
      expect(await me()).toMatchObject({ questions: n, points: n * 5 });
    }
    // Passou pelos dois caminhos: sessões do plano e, com o bloco cheio, respostas soltas do banco.
    const inSession = Number((db.raw.prepare('SELECT COUNT(session_id) AS n FROM question_answers').get() as { n: number }).n);
    expect(inSession).toBeGreaterThan(0);
    expect(inSession).toBeLessThan(8);

    await ok(student, 'answerQuestion', loose, 'C');
    await ok(student, 'answerQuestion', loose, 'C');
    expect(await me()).toMatchObject({ questions: 10, points: 50 });

    await ok(student, 'resetDisciplineAnswers', 'pmal-soldado-2027:legislacao-pmal');
    await ok(student, 'answerQuestion', a, 'C');
    expect(await me()).toMatchObject({ questions: 11, points: 55 });
  });

  it('o mentor resolvendo não lança nada no plano do aluno', async () => {
    await ok(mentor, 'importPlanTemplates');
    await ok(mentor, 'assignPlan', 'aluno-1', 'pmal-soldado-2027');
    bankBlock();
    const [a] = seed([{}]);
    await ok(mentor, 'answerQuestion', a, 'C');
    expect(bankSessions()).toEqual([]);
    expect((await ok<{ planStudy: PlanStudy }>(mentor, 'fetchAllData')).planStudy.bank).toEqual([]);
  });

  it('resposta fora de bloco do plano entra no total do aluno, por dia (Maceió) e matéria da lei', async () => {
    await ok(mentor, 'importPlanTemplates');
    const [a, b] = seed([{}, {}]);
    const answer = db.raw.prepare(
      "INSERT INTO question_answers (user_id, question_id, answer, correct, created_at) VALUES ('aluno-1', ?, 'C', ?, ?)",
    );
    answer.run(a, 1, '2026-12-17T02:30:00.000Z'); // 23h30 do dia 16 em Maceió
    answer.run(b, 0, '2026-12-16T15:00:00.000Z');
    answer.run(a, 1, '2026-12-17T12:00:00.000Z');
    const { bank } = (await ok<{ planStudy: PlanStudy }>(student, 'fetchAllData')).planStudy;
    const discipline = 'pmal-soldado-2027:legislacao-pmal';
    expect(bank).toEqual([
      { student_id: 'aluno-1', discipline_id: discipline, session_date: '2026-12-16', resolved: 2, wrong: 1, blank: 0 },
      { student_id: 'aluno-1', discipline_id: discipline, session_date: '2026-12-17', resolved: 1, wrong: 0, blank: 0 },
    ]);
  });
});

describe('leis', () => {
  it('traz as três leis da PMAL sem texto, ligadas aos blocos do modelo', async () => {
    await ok(mentor, 'importPlanTemplates');
    const laws = await ok<QuestionLaw[]>(mentor, 'listQuestionLaws');
    expect(laws.map((l) => l.reference).sort()).toEqual(['Decreto 37.042/1996', 'Lei 14.751/2023', 'Lei 5.346/1992']);
    for (const l of laws) {
      expect(l.text_length).toBe(0);
      expect(l.block_topic).toContain(l.reference);
      expect(l.discipline_name).toMatch(/Legislação/);
    }
  });

  it('cola o texto, cria lei ligada a um bloco e recusa bloco inexistente', async () => {
    await ok(mentor, 'importPlanTemplates');
    const saved = await ok<QuestionLaw>(mentor, 'updateQuestionLaw', LAW, await lawInput());
    expect(saved.text_length).toBe(LAW_TEXT.length);
    const blocks = await ok<QuestionBlockOption[]>(mentor, 'listQuestionBlocks');
    const target = blocks.find((b) => b.template_id === 'pcpe-agente-2027')!;
    const created = await ok<QuestionLaw>(mentor, 'createQuestionLaw', { name: ' Lei X ', block_id: target.id });
    expect(created).toMatchObject({ name: 'Lei X', template_id: 'pcpe-agente-2027', discipline_name: target.discipline_name });
    expect((await rpc(mentor, 'createQuestionLaw', { name: 'Y', block_id: 'nao-existe' })).status).toBe(400);
    expect((await rpc(mentor, 'createQuestionLaw', { name: ' ' })).status).toBe(400);
  });

  it('mantém a ligação da lei mesmo antes de o modelo ser importado', async () => {
    const saved = await ok<QuestionLaw>(mentor, 'updateQuestionLaw', LAW, await lawInput());
    expect(saved.block_id).toBe(BLOCK);
  });
});

describe('geração com IA', () => {
  it('grava só os itens válidos, como pendentes', async () => {
    await ok(mentor, 'updateQuestionLaw', LAW, await lawInput());
    fakeAi({
      questions: [
        item({ law_excerpt: 'a CARREIRA é  privativa do pessoal da ativa.' }),
        item({ statement: 'Sem trecho na lei.', law_excerpt: 'Trecho inventado que não existe na lei.' }),
        item({ statement: 'Gabarito inválido.', answer: 'X' }),
        item({ statement: 'Sem explicação.', explanation: '' }),
        item(), // repetido
      ],
    });
    expect(await ok<GenerateResult>(mentor, 'generateQuestions', LAW)).toEqual({ created: 1, rejected: 4 });
    const pending = await ok<Question[]>(mentor, 'listQuestions', { status: 'pending', law_id: LAW });
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ source: 'ai', answer: 'C', article: 'art. 2º, § 1º' });
    // De novo: já existe no banco.
    expect((await ok<GenerateResult>(mentor, 'generateQuestions', LAW)).created).toBe(0);
    expect(await ok<SolveQuestion[]>(mentor, 'listSolveQuestions', {})).toEqual([]);
  });

  it('percorre a lei um trecho por vez e recomeça quando o texto muda', async () => {
    const art = (n: number) => `Art. ${n} ${`palavra${n} `.repeat(1200)}`;
    await ok(mentor, 'updateQuestionLaw', LAW, await lawInput({ law_text: [1, 2, 3].map(art).join('\n') }));
    fakeAi({ questions: [] });
    await ok(mentor, 'generateQuestions', LAW, 20);
    await ok(mentor, 'generateQuestions', LAW, 10);
    expect(prompts.map((p) => [1, 2, 3].filter((n) => p.includes(`palavra${n} `)))).toEqual([[1], [2], [3]]);
    await ok(mentor, 'updateQuestionLaw', LAW, await lawInput());
    await ok(mentor, 'generateQuestions', LAW, 10);
    expect(prompts[3]).toContain('LEI DE TESTE');
  });

  it('aproveita a chamada que deu certo e relata erro quando todas falham', async () => {
    await ok(mentor, 'updateQuestionLaw', LAW, await lawInput());
    fakeAi(new Error('fora do ar'), { questions: [item()] });
    expect((await ok<GenerateResult>(mentor, 'generateQuestions', LAW, 20)).created).toBe(1);
    fakeAi(new Error('fora do ar'));
    expect((await rpc(mentor, 'generateQuestions', LAW, 5)).status).toBe(502);
  });

  it('valida quantidade, texto, binding e limite de uso', async () => {
    fakeAi({ questions: [item()] });
    expect((await rpc(mentor, 'generateQuestions', LAW, 5)).error).toMatch(/Cole o texto/);
    await ok(mentor, 'updateQuestionLaw', LAW, await lawInput());
    expect((await rpc(mentor, 'generateQuestions', LAW, 21)).status).toBe(400);
    expect((await rpc(mentor, 'generateQuestions', LAW, 0)).status).toBe(400);
    env.AI_LIMITER = { limit: async () => ({ success: false }) };
    expect((await rpc(mentor, 'generateQuestions', LAW, 5)).status).toBe(429);
    env.AI = undefined;
    expect((await rpc(mentor, 'generateQuestions', LAW, 5)).status).toBe(501);
    expect(prompts).toHaveLength(0);
  });

  it('corrige o artigo quando o trecho é de outro e não corta artigo no meio', () => {
    const { valid } = sanitizeQuestions({ questions: [item({ article: 'art. 9º' })] }, LAW_TEXT);
    expect(valid[0].article).toBe('art. 2º');
    expect(sliceLaw(LAW_TEXT, 150).map((s) => s.slice(0, 7))).toEqual(['LEI DE ', 'Art. 2º']);
    expect(sliceLaw('  ')).toEqual([]);
  });
});

describe('revisão e resolução', () => {
  it('edita, aprova e descarta; só a aprovada aparece para resolver, sem gabarito', async () => {
    const [a, b] = seed([{ status: 'pending' }, { status: 'pending' }]);
    const edited = await ok<Question>(mentor, 'updateQuestion', a, item({ answer: 'E' }));
    expect(edited).toMatchObject({ answer: 'E', status: 'pending' });
    expect((await rpc(mentor, 'updateQuestion', a, item({ answer: 'X' }))).status).toBe(400);
    expect((await rpc(mentor, 'answerQuestion', a, 'C')).status).toBe(400);
    await ok(mentor, 'setQuestionStatus', a, 'approved');
    await ok(mentor, 'setQuestionStatus', b, 'discarded');
    expect((await rpc(mentor, 'setQuestionStatus', a, 'outra')).status).toBe(400);
    const list = await ok<SolveQuestion[]>(mentor, 'listSolveQuestions', { block_id: BLOCK });
    expect(list.map((q) => q.id)).toEqual([a]);
    expect(Object.keys(list[0])).not.toEqual(expect.arrayContaining(['answer']));
    expect(JSON.stringify(list)).not.toContain('explanation');
    const law = (await ok<QuestionLaw[]>(mentor, 'listQuestionLaws')).find((l) => l.id === LAW)!;
    expect(law).toMatchObject({ approved: 1, pending: 0, reported: 0 });
  });

  it('responde, filtra não resolvidas e erradas, e desfaz a última resposta', async () => {
    const [a, b, c] = seed([{ answer: 'C' }, { answer: 'E' }, { law: 'pmal-regulamento-disciplinar' }]);
    const ids = async (filter: unknown) => (await ok<SolveQuestion[]>(mentor, 'listSolveQuestions', filter)).map((q) => q.id);
    expect(await ok<AnswerResult>(mentor, 'answerQuestion', a, 'C')).toMatchObject({
      correct: true, answer: 'C', law_excerpt: 'trecho da lei', article: 'art. 1º', explanation: 'explicação',
    });
    expect((await ok<AnswerResult>(mentor, 'answerQuestion', b, 'C')).correct).toBe(false);
    expect((await rpc(mentor, 'answerQuestion', a, 'talvez')).status).toBe(400);
    expect(await ids({ scope: 'unanswered' })).toEqual([c]);
    expect(await ids({ scope: 'wrong' })).toEqual([b]);
    expect(await ids({ law_id: LAW, scope: 'all' })).toEqual([a, b]);
    // Vale a última resposta: acertou depois, sai das erradas; desfazer traz de volta.
    await ok(mentor, 'answerQuestion', b, 'E');
    expect(await ids({ scope: 'wrong' })).toEqual([]);
    expect(await ok<UndoResult>(mentor, 'undoLastAnswer')).toEqual({ question_id: b, last_correct: 0 });
    expect(await ids({ scope: 'wrong' })).toEqual([b]);
    expect(await ok<UndoResult>(mentor, 'undoLastAnswer')).toEqual({ question_id: b, last_correct: null });
    expect(await ok<UndoResult>(mentor, 'undoLastAnswer')).toEqual({ question_id: a, last_correct: null });
    expect(await ok(mentor, 'undoLastAnswer')).toBeNull();
  });

  it('filtro: uma linha por lei e bloco, com total, respondidas e erradas de quem pergunta', async () => {
    await ok(mentor, 'importPlanTemplates');
    const [a, b] = seed([{ answer: 'C' }, { answer: 'C' }, {}, { law: 'pmal-regulamento-disciplinar' }, { status: 'pending' }]);
    await ok(mentor, 'answerQuestion', a, 'C');
    await ok(mentor, 'answerQuestion', b, 'E');
    const rows = await ok<SolveFilterOption[]>(mentor, 'listSolveFilters');
    expect(rows).toHaveLength(2);
    const estatuto = rows.find((r) => r.law_id === LAW)!;
    expect(estatuto).toMatchObject({ block_id: BLOCK, total: 3, answered: 2, wrong: 1 });
    expect(estatuto.discipline_name).toMatch(/Legislação/);
    expect(estatuto.block_topic).toContain('5.346');
    expect(rows.find((r) => r.law_id !== LAW)).toMatchObject({ total: 1, answered: 0, wrong: 0 });
    // As contagens são de quem pergunta: o aluno (com plano) começa do zero.
    await ok(mentor, 'assignPlan', 'aluno-1', 'pmal-soldado-2027');
    bankBlock();
    expect((await studentOk<SolveFilterOption[]>('listSolveFilters')).find((r) => r.law_id === LAW)).toMatchObject({ total: 3, answered: 0, wrong: 0 });
  });

  it('lei em dois blocos: as questões aparecem inteiras nos dois e cada resposta conta uma vez, no bloco aberto', async () => {
    const second = 'pmal-soldado-2027:legislacao-pmal:b02';
    await ok(mentor, 'importPlanTemplates');
    await ok(mentor, 'assignPlan', 'aluno-1', 'pmal-soldado-2027');
    bankBlock();
    bankBlock(second);
    const [a, b, own] = seed([{}, {}, {}]);
    db.raw.prepare('INSERT INTO question_law_blocks (law_id, block_id) VALUES (?, ?)').run(LAW, second);
    // Questão com bloco próprio continua só nele.
    db.raw.prepare('UPDATE questions SET block_id = ? WHERE id = ?').run(BLOCK, own);
    for (const list of [ok.bind(null, mentor), studentOk] as (<T>(m: string, ...args: unknown[]) => Promise<T>)[]) {
      const ids = async (block_id?: string) => (await list<SolveQuestion[]>('listSolveQuestions', { block_id })).map((q) => q.id);
      expect(await ids(BLOCK)).toEqual([a, b, own]);
      expect(await ids(second)).toEqual([a, b]);
      expect(await ids()).toEqual([a, b, own]);
      const rows = (await list<SolveFilterOption[]>('listSolveFilters')).filter((r) => r.law_id === LAW);
      expect(rows.reduce((n, r) => n + r.total, 0)).toBe(3);
      expect(rows.find((r) => r.total === 2)!.extra_blocks).toEqual([{ id: second, topic: expect.any(String) }]);
      expect(rows.find((r) => r.total === 1)!.extra_blocks).toEqual([]);
    }
    const sessionBlocks = () =>
      db.raw
        .prepare(
          `SELECT pb.template_block_id AS block, s.resolved FROM plan_sessions s JOIN plan_tasks t ON t.id = s.task_id
           JOIN plan_blocks pb ON pb.id = t.block_id ORDER BY block`,
        )
        .all();
    await studentOk('answerQuestion', a, 'C', second);
    expect(sessionBlocks()).toEqual([{ block: second, resolved: 1 }]);
    await studentOk('answerQuestion', b, 'C');
    expect(sessionBlocks()).toEqual([{ block: BLOCK, resolved: 1 }, { block: second, resolved: 1 }]);
    // Bloco que não é da questão é ignorado.
    await studentOk('answerQuestion', own, 'C', second);
    expect(sessionBlocks()).toEqual([{ block: BLOCK, resolved: 2 }, { block: second, resolved: 1 }]);
  });

  it('reiniciar a matéria devolve as questões a "Não resolvidas" sem mudar nenhuma estatística', async () => {
    await ok(mentor, 'importPlanTemplates');
    await ok(mentor, 'assignPlan', 'aluno-1', 'pmal-soldado-2027');
    bankBlock();
    db.raw
      .prepare("INSERT INTO question_laws (id, name, template_id, discipline_id, created_at, updated_at) VALUES ('port', 'Crase', 'pmal-soldado-2027', 'outra-materia', '', '')")
      .run();
    // `a` e `b` entram na sessão do bloco; `loose` (sem bloco no plano) só no total do banco.
    db.raw
      .prepare("INSERT INTO question_laws (id, name, template_id, discipline_id, created_at, updated_at) VALUES ('solta', 'Lei solta', 'pmal-soldado-2027', 'pmal-soldado-2027:legislacao-pmal', '', '')")
      .run();
    const [a, b, loose, other] = seed([{}, {}, { law: 'solta' }, { law: 'port' }]);
    await ok(student, 'answerQuestion', a, 'C');
    await ok(student, 'answerQuestion', a, 'E');
    await ok(student, 'answerQuestion', b, 'C');
    await ok(student, 'answerQuestion', loose, 'E');
    await ok(student, 'answerQuestion', other, 'C');
    await ok(mentor, 'answerQuestion', a, 'C');
    const ids = async (cookie: string, scope: string) => (await ok<SolveQuestion[]>(cookie, 'listSolveQuestions', { scope })).map((q) => q.id);
    const stats = async () => [
      (await ok<{ planStudy: PlanStudy }>(student, 'fetchAllData')).planStudy,
      await ok(student, 'getRanking'),
      db.raw.prepare('SELECT * FROM plan_sessions ORDER BY id').all(),
    ];
    const before = await stats();
    expect(await ids(student, 'unanswered')).toEqual([]);

    // Três questões (a respondida duas vezes conta uma).
    expect(await ok(student, 'resetDisciplineAnswers', 'pmal-soldado-2027:legislacao-pmal')).toBe(3);
    expect(await ids(student, 'unanswered')).toEqual([a, b, loose]);
    expect(await ids(student, 'wrong')).toEqual([]);
    expect(await stats()).toEqual(before);
    // Só a matéria escolhida e só as minhas respostas.
    expect(await ids(mentor, 'unanswered')).toEqual([b, loose, other]);
    // Desfazer não alcança o que foi reiniciado.
    expect(await ok<UndoResult>(student, 'undoLastAnswer')).toEqual({ question_id: other, last_correct: null });
    expect(await ok(student, 'undoLastAnswer')).toBeNull();
    // Responder de novo soma mais uma no total.
    await ok(student, 'answerQuestion', a, 'C');
    expect(await ids(student, 'unanswered')).toEqual([b, loose, other]);
    expect(db.raw.prepare('SELECT SUM(resolved) AS n FROM plan_sessions').get()).toEqual({ n: 4 });

    expect(await ok(student, 'resetDisciplineAnswers', 'nao-existe')).toBe(0);
    expect((await rpc(student, 'resetDisciplineAnswers', '')).status).toBe(400);
    expect((await rpc(student, 'resetDisciplineAnswers', null, {})).status).toBe(400);
  });

  it('reiniciar só um assunto (lei) deixa os outros assuntos da matéria como estão', async () => {
    await ok(mentor, 'importPlanTemplates');
    await ok(mentor, 'assignPlan', 'aluno-1', 'pmal-soldado-2027');
    bankBlock();
    db.raw
      .prepare("INSERT INTO question_laws (id, name, template_id, discipline_id, created_at, updated_at) VALUES ('solta', 'Lei solta', 'pmal-soldado-2027', 'pmal-soldado-2027:legislacao-pmal', '', '')")
      .run();
    const [a, b, loose] = seed([{}, {}, { law: 'solta' }]);
    for (const id of [a, b, loose]) await ok(student, 'answerQuestion', id, 'C');
    const ids = async (scope: string) => (await ok<SolveQuestion[]>(student, 'listSolveQuestions', { scope })).map((q) => q.id);
    const total = () => db.raw.prepare('SELECT COUNT(*) AS n FROM question_answers').get();
    const before = total();

    expect(await ok(student, 'resetDisciplineAnswers', null, { law_id: 'solta' })).toBe(1);
    expect(await ids('unanswered')).toEqual([loose]);
    expect(total()).toEqual(before);
    // De novo no mesmo assunto: nada mais a reiniciar.
    expect(await ok(student, 'resetDisciplineAnswers', 'pmal-soldado-2027:legislacao-pmal', { law_id: 'solta' })).toBe(0);
    // Matéria certa, assunto de outra matéria: nada.
    expect(await ok(student, 'resetDisciplineAnswers', 'outra-materia', { law_id: LAW })).toBe(0);
    expect(await ok(student, 'resetDisciplineAnswers', null, { law_id: LAW })).toBe(2);
    expect(await ids('unanswered')).toEqual([a, b, loose]);
  });

  it('desfazer não apaga resposta de outra pessoa', async () => {
    const [a] = seed([{}]);
    db.raw.prepare("INSERT INTO question_answers (user_id, question_id, answer, correct, created_at) VALUES ('aluno-1', ?, 'C', 1, '')").run(a);
    expect(await ok(mentor, 'undoLastAnswer')).toBeNull();
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM question_answers').get()).toEqual({ n: 1 });
  });

  it('reporta erro, conta uma vez por questão e resolve', async () => {
    const [a] = seed([{}]);
    expect((await rpc(mentor, 'reportQuestion', a, ' ')).status).toBe(400);
    await ok(mentor, 'reportQuestion', a, 'Gabarito errado');
    await ok(mentor, 'reportQuestion', a, 'Artigo errado');
    const reported = async () => (await ok<QuestionLaw[]>(mentor, 'listQuestionLaws')).find((l) => l.id === LAW)!.reported;
    expect(await reported()).toBe(1);
    const reports = await ok<QuestionReport[]>(mentor, 'listQuestionReports');
    expect(reports.map((r) => r.note)).toEqual(['Gabarito errado', 'Artigo errado']);
    expect(reports[0].question.id).toBe(a);
    for (const r of reports) await ok(mentor, 'resolveQuestionReport', r.id);
    expect(await reported()).toBe(0);
    expect((await rpc(mentor, 'resolveQuestionReport', 999)).status).toBe(404);
  });
});
