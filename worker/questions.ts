// Banco de Questões da Mentoria: leis, geração com IA, revisão, resolução e erros reportados.
// O mentor usa tudo. O aluno só resolve (STUDENT_QUESTION_METHODS), e só as questões das leis do
// concurso do plano ativo dele (studentScope). Os demais métodos mostram o gabarito: requireMentor().
import type {
  AnswerResult,
  GenerateResult,
  Question,
  QuestionAnswer,
  QuestionBlockOption,
  QuestionEdit,
  QuestionLaw,
  QuestionLawDetail,
  QuestionReport,
  SolveFilterOption,
  SolveQuestion,
  UndoResult,
} from '../src/lib/question-types';
import { DEFAULT_AI_MODEL, type AiBinding } from './ai';
import type { AuthUser } from './auth';
import { newId, nowIso, type Db } from './db';
import { HttpError } from './http';
import { PlanService } from './plans';
import { STUDENT_QUESTIONS_ENABLED } from '../src/lib/question-types';
import { askQuestions, normalizeText, QUESTIONS_PER_CALL, sanitizeQuestions, sliceLaw } from './question-ai';

export const QUESTION_RPC_METHODS = [
  'listQuestionLaws',
  'getQuestionLaw',
  'createQuestionLaw',
  'updateQuestionLaw',
  'listQuestionBlocks',
  'generateQuestions',
  'listQuestions',
  'updateQuestion',
  'setQuestionStatus',
  'listSolveFilters',
  'listSolveQuestions',
  'answerQuestion',
  'undoLastAnswer',
  'resetDisciplineAnswers',
  'reportQuestion',
  'listQuestionReports',
  'resolveQuestionReport',
] as const;
export type QuestionRpcMethod = (typeof QUESTION_RPC_METHODS)[number];
/** Métodos que o aluno pode chamar: nenhum devolve gabarito antes da resposta. */
export const STUDENT_QUESTION_METHODS: readonly QuestionRpcMethod[] = [
  'listSolveFilters',
  'listSolveQuestions',
  'answerQuestion',
  'undoLastAnswer',
  'resetDisciplineAnswers',
  'reportQuestion',
];

export const DEFAULT_QUESTION_COUNT = 10;
export const MAX_QUESTION_COUNT = 20;
/** Uma linha do D1 tem limite de 2 MB; a maior lei (CTB) fica bem abaixo disso. */
const MAX_LAW_CHARS = 900_000;

type Row = Record<string, unknown>;

export interface QuestionAiOptions {
  ai?: AiBinding;
  model?: string;
  /** Limite de uso da IA; lança 429 quando passa. */
  limit?: () => Promise<void>;
}

const LAW_COLUMNS = `l.id, l.name, l.reference, l.template_id, l.discipline_id, l.block_id, length(l.law_text) AS text_length,
  d.name AS discipline_name, b.topic AS block_topic,
  (SELECT COUNT(*) FROM questions q WHERE q.law_id = l.id AND q.status = 'approved') AS approved,
  (SELECT COUNT(*) FROM questions q WHERE q.law_id = l.id AND q.status = 'pending') AS pending,
  (SELECT COUNT(DISTINCT q.id) FROM questions q JOIN question_reports r ON r.question_id = q.id
    WHERE q.law_id = l.id AND q.status <> 'discarded' AND r.resolved = 0) AS reported`;
const LAW_FROM = `question_laws l
  LEFT JOIN plan_template_disciplines d ON d.id = l.discipline_id
  LEFT JOIN plan_template_blocks b ON b.id = l.block_id`;
const QUESTION_COLUMNS = 'q.*, l.name AS law_name, l.reference AS law_reference';
/** Questão sem bloco próprio vale também nos blocos extras da lei (question_law_blocks). */
const EXTRA_BLOCK = 'SELECT 1 FROM question_law_blocks lb WHERE q.block_id IS NULL AND lb.law_id = l.id AND lb.block_id';
/** Minha última resposta da questão, sem as reiniciadas (parâmetro: id do usuário). */
const LAST_ANSWER = `LEFT JOIN question_answers a ON a.id = (
  SELECT MAX(x.id) FROM question_answers x WHERE x.question_id = q.id AND x.user_id = ? AND x.reset_at IS NULL)`;

function text(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string' || !value.trim()) throw new HttpError(400, `Informe ${field}.`);
  if (value.length > max) throw new HttpError(400, `Texto muito longo: ${field}.`);
  return value.trim();
}

function optionalId(value: unknown, field: string): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || value.length > 200) throw new HttpError(400, `Campo inválido: ${field}.`);
  return value;
}

function numericId(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) throw new HttpError(400, 'Identificador inválido.');
  return value;
}

function record(value: unknown): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'Dados inválidos.');
  return value as Row;
}

function parseAnswer(value: unknown): QuestionAnswer {
  if (value !== 'C' && value !== 'E') throw new HttpError(400, 'Escolha Certo ou Errado.');
  return value;
}

export class QuestionBankService {
  private readonly db: Db;
  private readonly user: AuthUser;
  private readonly ai: QuestionAiOptions;

  constructor(db: Db, user: AuthUser, ai: QuestionAiOptions = {}) {
    this.db = db;
    this.user = user;
    this.ai = ai;
  }

  private requireMentor() {
    if (this.user.role !== 'mentor') throw new HttpError(403, 'Apenas o mentor usa o banco de questões.');
  }

  /**
   * Recorte do que o usuário pode resolver: o mentor vê tudo; o aluno, só as leis do concurso do
   * plano ativo dele (sem plano ativo, nada).
   */
  private studentScope(): { sql: string; values: unknown[] } {
    if (this.user.role === 'mentor') return { sql: '1 = 1', values: [] };
    if (STUDENT_QUESTIONS_ENABLED) {
      return {
        sql: `l.template_id IN (SELECT template_id FROM plan_assignments WHERE student_id = ? AND status = 'active')`,
        values: [this.user.id],
      };
    }
    // Banco desligado para o aluno: só os blocos liberados em que o mentor marcou "Questões do banco".
    const marked = `SELECT pb.template_block_id FROM plan_tasks t
        JOIN plan_blocks pb ON pb.id = t.block_id
        JOIN plan_assignments a ON a.id = t.assignment_id
        WHERE a.student_id = ? AND a.status = 'active' AND t.question_bank = 1 AND t.released = 1 AND t.ignored = 0`;
    return {
      sql: `(COALESCE(q.block_id, l.block_id) IN (${marked}) OR EXISTS (${EXTRA_BLOCK} IN (${marked})))`,
      values: [this.user.id, this.user.id],
    };
  }

  // --- Leis -----------------------------------------------------------------

  async listQuestionLaws(): Promise<QuestionLaw[]> {
    this.requireMentor();
    const { results } = await this.db.prepare(`SELECT ${LAW_COLUMNS} FROM ${LAW_FROM} ORDER BY l.name`).all<QuestionLaw>();
    return results ?? [];
  }

  async getQuestionLaw(lawId: unknown): Promise<QuestionLawDetail> {
    this.requireMentor();
    const law = await this.db
      .prepare(`SELECT ${LAW_COLUMNS}, l.law_text FROM ${LAW_FROM} WHERE l.id = ?`)
      .bind(text(lawId, 'a lei', 200))
      .first<QuestionLawDetail>();
    if (!law) throw new HttpError(404, 'Lei não encontrada.');
    return law;
  }

  async createQuestionLaw(input: unknown): Promise<QuestionLaw> {
    this.requireMentor();
    const v = await this.lawInput(input, null);
    const id = newId();
    const now = nowIso();
    await this.db
      .prepare(
        `INSERT INTO question_laws (id, name, reference, template_id, discipline_id, block_id, law_text, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(id, v.name, v.reference, v.template_id, v.discipline_id, v.block_id, v.law_text, now, now)
      .run();
    return this.lawSummary(id);
  }

  async updateQuestionLaw(lawId: unknown, input: unknown): Promise<QuestionLaw> {
    this.requireMentor();
    const current = await this.getQuestionLaw(lawId);
    const v = await this.lawInput(input, current);
    // Texto novo: a geração recomeça do primeiro trecho.
    await this.db
      .prepare(
        `UPDATE question_laws SET next_slice = CASE WHEN law_text = ? THEN next_slice ELSE 0 END,
           name = ?, reference = ?, template_id = ?, discipline_id = ?, block_id = ?, law_text = ?, updated_at = ? WHERE id = ?`,
      )
      .bind(v.law_text, v.name, v.reference, v.template_id, v.discipline_id, v.block_id, v.law_text, nowIso(), current.id)
      .run();
    return this.lawSummary(current.id);
  }

  /** Blocos de todos os modelos importados, para ligar a lei. */
  async listQuestionBlocks(): Promise<QuestionBlockOption[]> {
    this.requireMentor();
    const { results } = await this.db
      .prepare(
        `SELECT b.id, b.topic, d.name AS discipline_name, t.id AS template_id, t.name AS template_name
         FROM plan_template_blocks b JOIN plan_template_disciplines d ON d.id = b.discipline_id
         JOIN plan_templates t ON t.id = d.template_id ORDER BY t.name, d.position, b.position`,
      )
      .all<QuestionBlockOption>();
    return results ?? [];
  }

  private async lawSummary(id: string): Promise<QuestionLaw> {
    return (await this.db.prepare(`SELECT ${LAW_COLUMNS} FROM ${LAW_FROM} WHERE l.id = ?`).bind(id).first<QuestionLaw>())!;
  }

  private async lawInput(input: unknown, current: QuestionLawDetail | null) {
    const r = record(input);
    const reference = typeof r.reference === 'string' ? r.reference.trim() : '';
    const lawText = typeof r.law_text === 'string' ? r.law_text.trim() : '';
    if (reference.length > 200) throw new HttpError(400, 'Texto muito longo: a referência.');
    if (lawText.length > MAX_LAW_CHARS) throw new HttpError(400, 'Texto da lei muito longo.');
    const base = { name: text(r.name, 'o nome da lei', 200), reference, law_text: lawText };
    const templateId = optionalId(r.template_id, 'concurso');
    const blockId = optionalId(r.block_id, 'bloco');
    // Ligação que não mudou é mantida mesmo que o bloco ainda não tenha sido importado.
    if (current && current.template_id === templateId && current.block_id === blockId) {
      return { ...base, template_id: templateId, discipline_id: current.discipline_id, block_id: blockId };
    }
    if (blockId) {
      const block = await this.db
        .prepare(
          `SELECT d.id AS discipline_id, d.template_id FROM plan_template_blocks b
           JOIN plan_template_disciplines d ON d.id = b.discipline_id WHERE b.id = ?`,
        )
        .bind(blockId)
        .first<{ discipline_id: string; template_id: string }>();
      if (!block) throw new HttpError(400, 'Bloco não encontrado no modelo de plano.');
      return { ...base, template_id: block.template_id, discipline_id: block.discipline_id, block_id: blockId };
    }
    if (templateId) {
      const found = await this.db.prepare('SELECT id FROM plan_templates WHERE id = ?').bind(templateId).first();
      if (!found) throw new HttpError(400, 'Concurso não encontrado.');
    }
    return { ...base, template_id: templateId, discipline_id: null, block_id: null };
  }

  // --- Geração com IA -------------------------------------------------------

  /**
   * Gera questões como "pendentes". Cada chamada usa o trecho seguinte da lei, então gerar várias
   * vezes percorre o texto inteiro.
   */
  async generateQuestions(lawId: unknown, count: unknown = DEFAULT_QUESTION_COUNT): Promise<GenerateResult> {
    this.requireMentor();
    const wanted = count ?? DEFAULT_QUESTION_COUNT;
    if (typeof wanted !== 'number' || !Number.isInteger(wanted) || wanted < 1 || wanted > MAX_QUESTION_COUNT) {
      throw new HttpError(400, `Escolha de 1 a ${MAX_QUESTION_COUNT} questões.`);
    }
    const law = await this.getQuestionLaw(lawId);
    const slices = sliceLaw(law.law_text);
    if (slices.length === 0) throw new HttpError(400, 'Cole o texto da lei antes de gerar questões.');
    const { ai } = this.ai;
    if (!ai) throw new HttpError(501, 'Workers AI não está configurado neste Worker.');
    await this.ai.limit?.();

    const [{ results: existing }, cursor] = await Promise.all([
      this.db.prepare('SELECT statement FROM questions WHERE law_id = ? ORDER BY id DESC').bind(law.id).all<{ statement: string }>(),
      this.db.prepare('SELECT next_slice FROM question_laws WHERE id = ?').bind(law.id).first<{ next_slice: number }>(),
    ]);
    const statements = (existing ?? []).map((q) => q.statement);
    const start = Number(cursor?.next_slice ?? 0);
    const calls = Math.ceil(wanted / QUESTIONS_PER_CALL);
    const replies = await Promise.allSettled(
      Array.from({ length: calls }, (_, i) =>
        askQuestions(ai, this.ai.model || DEFAULT_AI_MODEL, {
          lawName: law.reference ? `${law.name} (${law.reference})` : law.name,
          slice: slices[(start + i) % slices.length],
          count: Math.min(QUESTIONS_PER_CALL, wanted - i * QUESTIONS_PER_CALL),
          avoid: statements.slice(0, 30),
        }),
      ),
    );
    // Com duas chamadas, uma falha não joga fora o que a outra trouxe.
    const done = replies.filter((r) => r.status === 'fulfilled');
    if (done.length === 0) throw (replies[0] as PromiseRejectedResult).reason;

    const seen = new Set(statements.map(normalizeText));
    const fresh: QuestionEdit[] = [];
    let rejected = 0;
    for (const reply of done) {
      const checked = sanitizeQuestions(reply.value, law.law_text);
      rejected += checked.rejected;
      for (const q of checked.valid) {
        const key = normalizeText(q.statement);
        if (seen.has(key)) rejected += 1;
        else if (fresh.length < wanted) {
          seen.add(key);
          fresh.push(q);
        }
      }
    }
    await this.db.batch([
      ...fresh.map((q) => this.insertQuestion(law.id, q)),
      this.db.prepare('UPDATE question_laws SET next_slice = ? WHERE id = ?').bind((start + calls) % slices.length, law.id),
    ]);
    return { created: fresh.length, rejected };
  }

  private insertQuestion(lawId: string, q: QuestionEdit) {
    const now = nowIso();
    return this.db
      .prepare(
        `INSERT INTO questions (law_id, article, intro, statement, answer, law_excerpt, explanation, status, source, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 'ai', ?, ?)`,
      )
      .bind(lawId, q.article, q.intro, q.statement, q.answer, q.law_excerpt, q.explanation, now, now);
  }

  // --- Revisão --------------------------------------------------------------

  /** Questões com gabarito. Filtros: status, law_id, block_id, discipline_id e scope (sobre as minhas respostas). */
  async listQuestions(filter: unknown = {}): Promise<Question[]> {
    this.requireMentor();
    const r = record(filter ?? {});
    const { where, values } = this.filterSql(r);
    if (r.status !== undefined && r.status !== null) {
      where.push('q.status = ?');
      values.push(this.status(r.status));
    }
    const { results } = await this.db
      .prepare(
        `SELECT ${QUESTION_COLUMNS} FROM questions q JOIN question_laws l ON l.id = q.law_id ${LAST_ANSWER}
         WHERE ${where.join(' AND ')} ORDER BY q.id`,
      )
      .bind(this.user.id, ...values)
      .all<Question>();
    return results ?? [];
  }

  async updateQuestion(questionId: unknown, patch: unknown): Promise<Question> {
    this.requireMentor();
    const id = numericId(questionId);
    const r = record(patch);
    await this.requireQuestion(id);
    await this.db
      .prepare(
        `UPDATE questions SET article = ?, intro = ?, statement = ?, answer = ?, law_excerpt = ?, explanation = ?, updated_at = ?
         WHERE id = ?`,
      )
      .bind(
        text(r.article, 'o artigo', 200),
        text(r.intro, 'o comando', 500),
        text(r.statement, 'o enunciado', 2000),
        parseAnswer(r.answer),
        text(r.law_excerpt, 'o trecho da lei', 5000),
        text(r.explanation, 'a explicação', 2000),
        nowIso(),
        id,
      )
      .run();
    return this.requireQuestion(id);
  }

  async setQuestionStatus(questionId: unknown, status: unknown): Promise<void> {
    this.requireMentor();
    const q = await this.requireQuestion(numericId(questionId));
    await this.db
      .prepare('UPDATE questions SET status = ?, updated_at = ? WHERE id = ?')
      .bind(this.status(status), nowIso(), q.id)
      .run();
  }

  private status(value: unknown) {
    if (value !== 'pending' && value !== 'approved' && value !== 'discarded') throw new HttpError(400, 'Situação inválida.');
    return value;
  }

  private async requireQuestion(id: number): Promise<Question> {
    const q = await this.db
      .prepare(`SELECT ${QUESTION_COLUMNS} FROM questions q JOIN question_laws l ON l.id = q.law_id WHERE q.id = ?`)
      .bind(id)
      .first<Question>();
    if (!q) throw new HttpError(404, 'Questão não encontrada.');
    return q;
  }

  private filterSql(r: Row): { where: string[]; values: unknown[] } {
    const where = ['1 = 1'];
    const values: unknown[] = [];
    const add = (sql: string, value: string | null, times = 1) => {
      if (!value) return;
      where.push(sql);
      for (let i = 0; i < times; i += 1) values.push(value);
    };
    add('q.law_id = ?', optionalId(r.law_id, 'lei'));
    add(`(COALESCE(q.block_id, l.block_id) = ? OR EXISTS (${EXTRA_BLOCK} = ?))`, optionalId(r.block_id, 'bloco'), 2);
    add('l.discipline_id = ?', optionalId(r.discipline_id, 'matéria'));
    if (r.scope === 'unanswered') where.push('a.id IS NULL');
    else if (r.scope === 'wrong') where.push('a.correct = 0');
    else if (r.scope !== undefined && r.scope !== null && r.scope !== 'all') throw new HttpError(400, 'Filtro inválido.');
    return { where, values };
  }

  // --- Resolver -------------------------------------------------------------

  /**
   * Opções do filtro da tela Resolver, com contagens das minhas respostas: uma linha por lei e bloco
   * com questão aprovada que eu posso resolver. `extra_blocks` são os outros blocos que mostram as mesmas
   * questões (numa linha só, para não contar em dobro).
   */
  async listSolveFilters(): Promise<SolveFilterOption[]> {
    const scope = this.studentScope();
    const { results } = await this.db
      .prepare(
        `SELECT l.id AS law_id, l.name AS law_name, l.discipline_id, d.name AS discipline_name,
           COALESCE(q.block_id, l.block_id) AS block_id, b.topic AS block_topic, q.block_id IS NULL AS shared,
           COUNT(*) AS total, COUNT(a.id) AS answered, COALESCE(SUM(CASE WHEN a.correct = 0 THEN 1 ELSE 0 END), 0) AS wrong
         FROM questions q JOIN question_laws l ON l.id = q.law_id
         LEFT JOIN plan_template_disciplines d ON d.id = l.discipline_id
         LEFT JOIN plan_template_blocks b ON b.id = COALESCE(q.block_id, l.block_id) ${LAST_ANSWER}
         WHERE q.status = 'approved' AND ${scope.sql}
         GROUP BY l.id, COALESCE(q.block_id, l.block_id), q.block_id IS NULL
         ORDER BY d.name IS NULL, COALESCE(d.position, 0), d.name, COALESCE(b.position, 0), l.name`,
      )
      .bind(this.user.id, ...scope.values)
      .all<Omit<SolveFilterOption, 'extra_blocks'> & { shared: number }>();
    const extras = await this.db
      .prepare(
        `SELECT lb.law_id, lb.block_id AS id, b.topic FROM question_law_blocks lb
         LEFT JOIN plan_template_blocks b ON b.id = lb.block_id ORDER BY COALESCE(b.position, 0), lb.block_id`,
      )
      .all<{ law_id: string; id: string; topic: string | null }>();
    return (results ?? []).map(({ shared, ...option }) => ({
      ...option,
      extra_blocks: shared
        ? (extras.results ?? []).filter((e) => e.law_id === option.law_id).map(({ id, topic }) => ({ id, topic }))
        : [],
    }));
  }

  /** Questão aprovada que o usuário pode resolver (aluno: do concurso do plano ativo). */
  private async requireSolvable(id: number): Promise<Question> {
    const scope = this.studentScope();
    const q = await this.db
      .prepare(`SELECT ${QUESTION_COLUMNS} FROM questions q JOIN question_laws l ON l.id = q.law_id WHERE q.id = ? AND ${scope.sql}`)
      .bind(id, ...scope.values)
      .first<Question>();
    if (!q) throw new HttpError(404, 'Questão não encontrada.');
    if (q.status !== 'approved') throw new HttpError(400, 'Esta questão não está aprovada.');
    return q;
  }

  /** Questões aprovadas do filtro, sem gabarito. */
  async listSolveQuestions(filter: unknown = {}): Promise<SolveQuestion[]> {
    const { where, values } = this.filterSql(record(filter ?? {}));
    const scope = this.studentScope();
    where.push(scope.sql);
    values.push(...scope.values);
    const { results } = await this.db
      .prepare(
        `SELECT q.id, q.law_id, COALESCE(q.block_id, l.block_id) AS block_id, l.discipline_id, d.name AS discipline_name,
           l.name AS law_name, l.reference AS law_reference, q.article, q.intro, q.statement, a.correct AS last_correct
         FROM questions q JOIN question_laws l ON l.id = q.law_id
         LEFT JOIN plan_template_disciplines d ON d.id = l.discipline_id ${LAST_ANSWER}
         WHERE q.status = 'approved' AND ${where.join(' AND ')} ORDER BY q.id`,
      )
      .bind(this.user.id, ...values)
      .all<SolveQuestion>();
    return results ?? [];
  }

  /** `fromBlock`: bloco em que a pessoa está resolvendo, para a resposta contar nele quando a lei tem mais de um. */
  async answerQuestion(questionId: unknown, answer: unknown, fromBlock?: unknown): Promise<AnswerResult> {
    const given = parseAnswer(answer);
    const preferred = optionalId(fromBlock, 'bloco');
    const q = await this.requireSolvable(numericId(questionId));
    const correct = given === q.answer;
    // Aluno: em bloco com "Questões do banco", a resposta também conta na meta do bloco.
    let sessionId: string | null = null;
    if (this.user.role === 'student') {
      const plans = new PlanService(this.db, this.user);
      // Uma resposta conta uma vez só: no bloco de onde ela veio ou, se ele não aceita mais, no próximo.
      for (const block of await this.questionBlocks(q.id, preferred)) {
        sessionId = await plans.recordBankAnswer(block, correct);
        if (sessionId) break;
      }
    }
    await this.db
      .prepare('INSERT INTO question_answers (user_id, question_id, answer, correct, created_at, session_id) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(this.user.id, q.id, given, correct ? 1 : 0, nowIso(), sessionId)
      .run();
    return {
      question_id: q.id,
      your_answer: given,
      correct,
      answer: q.answer,
      article: q.article,
      law_excerpt: q.law_excerpt,
      explanation: q.explanation,
    };
  }

  /** Blocos em que a questão aparece: o preferido primeiro, depois o bloco dela (ou da lei) e os extras. */
  private async questionBlocks(id: number, preferred: string | null): Promise<string[]> {
    const { results } = await this.db
      .prepare(
        `SELECT block_id FROM (
           SELECT COALESCE(q.block_id, l.block_id) AS block_id, 0 AS extra
             FROM questions q JOIN question_laws l ON l.id = q.law_id WHERE q.id = ?
           UNION ALL
           SELECT lb.block_id, 1 FROM questions q JOIN question_law_blocks lb ON lb.law_id = q.law_id
             WHERE q.id = ? AND q.block_id IS NULL)
         WHERE block_id IS NOT NULL ORDER BY block_id = ? DESC, extra, block_id`,
      )
      .bind(id, id, preferred)
      .all<{ block_id: string }>();
    return (results ?? []).map((r) => r.block_id);
  }

  /** Apaga a minha última resposta (as reiniciadas não voltam). null = não há o que desfazer. */
  async undoLastAnswer(): Promise<UndoResult | null> {
    const last = await this.db
      .prepare('SELECT id, question_id, correct, session_id FROM question_answers WHERE user_id = ? AND reset_at IS NULL ORDER BY id DESC LIMIT 1')
      .bind(this.user.id)
      .first<{ id: number; question_id: number; correct: number; session_id: string | null }>();
    if (!last) return null;
    await this.db.prepare('DELETE FROM question_answers WHERE id = ? AND user_id = ?').bind(last.id, this.user.id).run();
    if (last.session_id) await new PlanService(this.db, this.user).removeBankAnswer(last.session_id, last.correct === 1);
    const previous = await this.db
      .prepare('SELECT correct FROM question_answers WHERE user_id = ? AND question_id = ? AND reset_at IS NULL ORDER BY id DESC LIMIT 1')
      .bind(this.user.id, last.question_id)
      .first<{ correct: number }>();
    return { question_id: last.question_id, last_correct: previous ? previous.correct : null };
  }

  /**
   * Reinicia as minhas questões respondidas da matéria: voltam a "Não resolvidas" na tela Resolver. As
   * respostas continuam no banco, então estatísticas, ranking e metas não mudam. Devolve quantas questões.
   */
  /**
   * Reinicia as minhas respostas da matéria ou só de um assunto dela (`subject` = lei e/ou bloco do filtro).
   * Devolve quantas questões voltaram a "Não resolvidas".
   */
  async resetDisciplineAnswers(disciplineId: unknown, subject: unknown = {}): Promise<number> {
    const s = record(subject ?? {});
    const { where, values } = this.filterSql({ discipline_id: disciplineId, law_id: s.law_id, block_id: s.block_id });
    if (values.length === 0) throw new HttpError(400, 'Escolha a matéria ou o assunto.');
    const mine = `user_id = ? AND reset_at IS NULL AND question_id IN (
      SELECT q.id FROM questions q JOIN question_laws l ON l.id = q.law_id WHERE ${where.join(' AND ')})`;
    const row = await this.db
      .prepare(`SELECT COUNT(DISTINCT question_id) AS n FROM question_answers WHERE ${mine}`)
      .bind(this.user.id, ...values)
      .first<{ n: number }>();
    await this.db.prepare(`UPDATE question_answers SET reset_at = ? WHERE ${mine}`).bind(nowIso(), this.user.id, ...values).run();
    return Number(row?.n ?? 0);
  }

  // --- Erros reportados -----------------------------------------------------

  async reportQuestion(questionId: unknown, note: unknown): Promise<void> {
    const message = text(note, 'o que está errado', 1000);
    const q = await this.requireSolvable(numericId(questionId));
    await this.db
      .prepare('INSERT INTO question_reports (question_id, user_id, note, created_at) VALUES (?, ?, ?, ?)')
      .bind(q.id, this.user.id, message, nowIso())
      .run();
  }

  /** Erros ainda não resolvidos, do mais antigo ao mais novo. */
  async listQuestionReports(): Promise<QuestionReport[]> {
    this.requireMentor();
    const { results } = await this.db
      .prepare(
        `SELECT ${QUESTION_COLUMNS}, r.id AS report_id, r.note, r.created_at AS reported_at, r.resolved
         FROM question_reports r JOIN questions q ON q.id = r.question_id JOIN question_laws l ON l.id = q.law_id
         WHERE r.resolved = 0 AND q.status <> 'discarded' ORDER BY r.id`,
      )
      .all<Question & { report_id: number; note: string; reported_at: string; resolved: number }>();
    return (results ?? []).map(({ report_id, note, reported_at, resolved, ...question }) => ({
      id: report_id,
      note,
      created_at: reported_at,
      resolved,
      question,
    }));
  }

  async resolveQuestionReport(reportId: unknown): Promise<void> {
    this.requireMentor();
    const id = numericId(reportId);
    const found = await this.db.prepare('SELECT id FROM question_reports WHERE id = ?').bind(id).first();
    if (!found) throw new HttpError(404, 'Aviso não encontrado.');
    await this.db.prepare('UPDATE question_reports SET resolved = 1 WHERE id = ?').bind(id).run();
  }
}
