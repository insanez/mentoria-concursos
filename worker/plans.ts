// Planos semanais (PCPE/PPPE): importação idempotente dos modelos, atribuição
// a alunos como instâncias independentes, sessões de questões e redações.
import type {
  CreateManualTaskInput,
  CreatePlanSessionInput,
  PlanAssignment,
  PlanBlock,
  PlanDetail,
  PlanImportResult,
  PlanOverview,
  PlanSession,
  PlanTask,
  PlanDisciplineVolume,
  PlanTemplateSummary,
  PlanWeek,
  RegeneratePlanInput,
  RegeneratePlanResult,
  StudentReleaseBacklog,
  UpdatePlanTaskInput,
  StudyKind,
} from '../src/lib/plan-types';
import { ESSAY_QUESTION_COUNT, STUDY_KINDS } from '../src/lib/plan-types';
import {
  computeTaskStats,
  releaseBacklog,
  PLAN_TIMEZONE,
  isTaskComplete,
  planRegeneration,
  todayInZone,
  studentSeesTask,
  studentVisibleWeeks,
  isMixMode,
  mixOf,
  queuedInPlan,
  summarizeWeek,
} from '../src/lib/plan-calc';
import { addDaysIso, startOfDayInZone } from '../src/lib/srs';
import { STUDENT_QUESTIONS_ENABLED } from '../src/lib/question-types';
import type { PlanStudy, PlanStudyGoals } from '../src/lib/rank';
import type { ResourceLink } from '../src/types/database';
import type { AuthUser } from './auth';
import { newId, nowIso, type Db, type DbStatement } from './db';
import { HttpError } from './http';
import { addNotification } from './notifications';
import { optionalMinutes, OTHER_TIME_SQL } from './study-time';
import plansData from './data/planos_mentoria_pcpe_pppe.json';

type Row = Record<string, unknown>;

// ---------------------------------------------------------------------------
// Formato do arquivo planos_mentoria_pcpe_pppe.json
// ---------------------------------------------------------------------------

interface PlanFileTask {
  id: string;
  disciplineId: string;
  blockId: string;
  cycle: number;
  questionTarget: number;
  questionLinks?: unknown[];
}

interface PlanFileWeek {
  id: string;
  number: number;
  startDate: string;
  endDate: string;
  questionTarget: number;
  tasks: PlanFileTask[];
  /** `questions`: as 3 perguntas da proposta, no padrão do Cebraspe (sem elas, só o tema). */
  essay?: { id: string; topic: string; questions?: string[] } | null;
}

interface PlanFilePlan {
  id: string;
  name: string;
  role?: string;
  examDate?: string;
  startDate: string;
  endDate: string;
  officialNoticePage?: string;
  weeklyQuestionTarget: number;
  totalQuestionTarget: number;
  disciplines: { id: string; name: string; weeklyQuestionTarget: number; blocks: { id: string; order: number; topic: string }[] }[];
  weeks: PlanFileWeek[];
}

export interface PlanFile {
  schemaVersion: number;
  sourceStatus?: string;
  plans: PlanFilePlan[];
}

export const BUNDLED_PLANS = plansData as unknown as PlanFile;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function fail(msg: string): never {
  throw new HttpError(400, `Arquivo de planos inválido: ${msg}`);
}

/** Confere a consistência do arquivo antes de gravar qualquer coisa. */
export function validatePlanFile(file: PlanFile): void {
  if (!file || file.schemaVersion !== 1 || !Array.isArray(file.plans)) fail('versão ou lista de planos.');
  for (const p of file.plans) {
    if (!p.id || !p.name || !DATE.test(p.startDate) || !DATE.test(p.endDate)) fail(`plano ${p.id}.`);
    const blocks = new Map<string, string>();
    for (const d of p.disciplines) {
      if (!d.id || !d.name || !Array.isArray(d.blocks) || d.blocks.length === 0) fail(`disciplina ${d.id}.`);
      for (const b of d.blocks) {
        if (!b.id || !b.topic || !Number.isInteger(b.order)) fail(`bloco ${b.id}.`);
        blocks.set(b.id, d.id);
      }
    }
    for (const w of p.weeks) {
      if (!w.id || !Number.isInteger(w.number) || !DATE.test(w.startDate) || !DATE.test(w.endDate)) fail(`meta ${w.id}.`);
      for (const t of w.tasks) {
        if (!t.id || blocks.get(t.blockId) !== t.disciplineId) fail(`tarefa ${t.id}.`);
        if (!Number.isInteger(t.cycle) || t.cycle < 1) fail(`volta da tarefa ${t.id}.`);
        if (!Number.isInteger(t.questionTarget) || t.questionTarget < 0) fail(`quantidade da tarefa ${t.id}.`);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Conversões e validação de entradas
// ---------------------------------------------------------------------------

const bool = (v: unknown) => v === 1 || v === true || v === '1';

export function parseLinks(raw: unknown): ResourceLink[] {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  return value
    .filter((i): i is Row => typeof i === 'object' && i !== null)
    .map((i) => ({
      title: String(i.title ?? '').trim() || String(i.url ?? '').trim(),
      url: String(i.url ?? '').trim(),
    }))
    .filter((l) => /^https?:\/\//i.test(l.url));
}

export const mapTask = (r: Row): PlanTask => ({
  ...(r as unknown as PlanTask),
  links: parseLinks(r.links),
  released: bool(r.released),
  question_bank: bool(r.question_bank),
  ignored: bool(r.ignored),
});

export const mapWeek = (r: Row): PlanWeek => ({
  ...(r as unknown as PlanWeek),
  released: bool(r.released),
  essay_questions: parseEssayQuestions(r.essay_questions),
});

function int(value: unknown, field: string, max = 100_000): number {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > max) {
    throw new HttpError(400, `Valor inválido: ${field} (use um número inteiro não negativo).`);
  }
  return n;
}

function text(value: unknown, field: string, { optional = false, max = 2000 } = {}): string | null {
  if (value === null || value === undefined || (typeof value === 'string' && value.trim() === '')) {
    if (optional) return null;
    throw new HttpError(400, `Informe ${field}.`);
  }
  if (typeof value !== 'string' || value.length > max) throw new HttpError(400, `Campo inválido: ${field}.`);
  return value.trim();
}

/** Perguntas da redação guardadas em JSON no banco. */
function parseEssayQuestions(value: unknown): string[] {
  try {
    const list: unknown = typeof value === 'string' ? JSON.parse(value) : value;
    return Array.isArray(list) ? list.filter((q): q is string => typeof q === 'string') : [];
  } catch {
    return [];
  }
}

/** Perguntas digitadas pelo mentor: as vazias saem. */
function essayQuestions(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > ESSAY_QUESTION_COUNT) throw new HttpError(400, 'Campo inválido: perguntas da redação.');
  return value.map((q) => text(q, 'pergunta da redação', { optional: true, max: 500 })).filter((q) => q !== null);
}

function date(value: unknown, field: string): string {
  if (typeof value !== 'string' || !DATE.test(value) || Number.isNaN(Date.parse(value))) {
    throw new HttpError(400, `Data inválida: ${field}.`);
  }
  return value;
}

function id(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value) throw new HttpError(400, `Campo inválido: ${field}.`);
  return value;
}

// ---------------------------------------------------------------------------
// Importação dos modelos (idempotente: insere o que falta e atualiza o que mudou
// no arquivo, sempre pelos mesmos IDs; nunca apaga nem duplica)
// ---------------------------------------------------------------------------

/**
 * Concurso (tabela `exams`) que corresponde a cada modelo de plano. Por padrão é o próprio id do
 * modelo; o PCPE já existia como concurso do edital semeado (0002), então reaproveita aquele.
 */
export const TEMPLATE_EXAM_IDS: Record<string, string> = {
  'pcpe-agente-2027': 'seed-pcpe-2026',
};

function examOrganization(noticePage: string | undefined): string {
  if (!noticePage) return '';
  if (noticePage.includes('cebraspe')) return 'Cebraspe';
  if (noticePage.includes('institutoaocp')) return 'Instituto AOCP';
  return '';
}

/** Linhas alteradas por um comando (D1 devolve em meta.changes; o SQLite do Node, em changes). */
function changesOf(result: unknown): number {
  const r = result as { meta?: { changes?: number }; changes?: number | bigint } | null;
  return Number(r?.meta?.changes ?? r?.changes ?? 0);
}

/**
 * Leva aos planos ATIVOS dos alunos as disciplinas que entraram no modelo depois da
 * atribuição (ex.: Arquivologia no PCPE). Só age em disciplina que o plano do aluno
 * ainda não tem (nenhum bloco dela), então não reapresenta tarefas que o mentor
 * reorganizou e não mexe no que já existe. Tarefas só nas metas que ainda não
 * terminaram; a liberação segue a da meta. Planos no histórico ficam como estão.
 */
function syncNewDisciplinesStatements(db: Db, today: string, now: string): DbStatement[] {
  return [
    db
      .prepare(
        `INSERT OR IGNORE INTO plan_blocks (id, assignment_id, template_block_id, discipline_id, discipline_name,
           discipline_position, position, topic)
         SELECT lower(hex(randomblob(16))), a.id, b.id, d.id, d.name, d.position, b.position, b.topic
         FROM plan_assignments a
         JOIN plan_template_disciplines d ON d.template_id = a.template_id
         JOIN plan_template_blocks b ON b.discipline_id = d.id
         WHERE a.status = 'active'
           AND NOT EXISTS (SELECT 1 FROM plan_blocks x WHERE x.assignment_id = a.id AND x.discipline_id = d.id)`,
      ),
    db
      .prepare(
        `INSERT OR IGNORE INTO plan_tasks (id, assignment_id, week_id, kind, template_task_id, block_id, discipline_id,
           discipline_name, cycle, question_target, links, position, created_by, created_at, updated_at, released)
         SELECT lower(hex(randomblob(16))), a.id, w.id, 'base', k.id, pb.id, d.id, d.name, k.cycle, k.question_target,
           CASE WHEN COALESCE(k.links, '[]') IN ('[]', '')
             THEN COALESCE((SELECT m.links FROM plan_template_block_links m WHERE m.template_block_id = k.block_id), '[]')
             ELSE k.links END,
           d.position, a.assigned_by, ?, ?, w.released
         FROM plan_assignments a
         JOIN plan_template_weeks tw ON tw.template_id = a.template_id
         JOIN plan_template_tasks k ON k.week_id = tw.id
         JOIN plan_template_disciplines d ON d.id = k.discipline_id
         JOIN plan_weeks w ON w.assignment_id = a.id AND w.template_week_id = tw.id
         JOIN plan_blocks pb ON pb.assignment_id = a.id AND pb.template_block_id = k.block_id
         WHERE a.status = 'active' AND w.end_date >= ?
           AND NOT EXISTS (
             SELECT 1 FROM plan_tasks x WHERE x.assignment_id = a.id AND x.discipline_id = d.id AND x.kind = 'base'
           )`,
      )
      .bind(now, now, today),
  ];
}

/**
 * O que o aluno enxerga do plano: metas liberadas (e abertas pela conclusão da anterior) e, nelas,
 * só as tarefas que o mentor liberou e, nas tarefas-base, que já têm caderno de questões. Tarefa em que o aluno já
 * lançou sessão continua visível, para não sumir o que ele fez.
 */
export function studentView(weeks: PlanWeek[], tasks: PlanTask[], sessions: PlanSession[]) {
  const visible = new Set(studentVisibleWeeks(weeks, tasks, sessions).map((w) => w.id));
  const worked = new Set(sessions.map((s) => s.task_id));
  return {
    weeks: weeks.filter((w) => visible.has(w.id)),
    tasks: tasks.filter((t) => visible.has(t.week_id) && studentSeesTask(t, worked)),
  };
}

/**
 * Assuntos do edital vindos do plano ('edital:<bloco>') que o aluno pode ver: os dos blocos das
 * tarefas que ele enxerga no plano ativo (`studentView`). O resto do edital do plano fica oculto.
 */
export async function studentEditalTopicIds(db: Db, studentId: string): Promise<Set<string>> {
  const ids = new Set<string>();
  const { results: assignments } = await db
    .prepare("SELECT id FROM plan_assignments WHERE student_id = ? AND status = 'active'")
    .bind(studentId)
    .all<Row>();
  for (const a of assignments ?? []) {
    const assignmentId = String(a.id);
    const [weeks, tasks, sessions, blocks] = await Promise.all([
      db.prepare('SELECT * FROM plan_weeks WHERE assignment_id = ?').bind(assignmentId).all<Row>(),
      db.prepare('SELECT * FROM plan_tasks WHERE assignment_id = ?').bind(assignmentId).all<Row>(),
      db
        .prepare('SELECT s.* FROM plan_sessions s JOIN plan_tasks t ON t.id = s.task_id WHERE t.assignment_id = ?')
        .bind(assignmentId)
        .all<Row>(),
      db.prepare('SELECT id, template_block_id FROM plan_blocks WHERE assignment_id = ?').bind(assignmentId).all<Row>(),
    ]);
    const seen = studentView(
      (weeks.results ?? []).map(mapWeek),
      (tasks.results ?? []).map(mapTask),
      (sessions.results ?? []) as unknown as PlanSession[],
    );
    const templateBlock = new Map((blocks.results ?? []).map((b) => [String(b.id), b.template_block_id]));
    for (const t of seen.tasks) {
      const tb = t.block_id ? templateBlock.get(t.block_id) : null;
      if (tb) ids.add(`edital:${String(tb)}`);
    }
  }
  return ids;
}

/**
 * Questões e blocos dos planos semanais para o rank e os dias seguidos: todas as sessões (inclusive
 * de planos do histórico) e, no plano ativo, os blocos-base que o aluno enxerga e já concluiu.
 * `studentId` null = todos os alunos (só o mentor).
 */
export async function planStudy(db: Db, studentId: string | null): Promise<PlanStudy> {
  const all = async (sql: string) =>
    (await (studentId ? db.prepare(sql).bind(studentId) : db.prepare(sql)).all<Row>()).results ?? [];
  const mine = studentId ? 'AND a.student_id = ?' : '';
  const [assignments, weeks, tasks, sessions, bank, times] = await Promise.all([
    all(`SELECT a.id, a.student_id FROM plan_assignments a WHERE a.status = 'active' ${mine}`),
    all(`SELECT w.* FROM plan_weeks w JOIN plan_assignments a ON a.id = w.assignment_id WHERE a.status = 'active' ${mine}`),
    all(`SELECT t.* FROM plan_tasks t JOIN plan_assignments a ON a.id = t.assignment_id WHERE a.status = 'active' ${mine}`),
    all(
      `SELECT s.*, t.assignment_id, t.discipline_id, a.student_id AS owner_id FROM plan_sessions s
       JOIN plan_tasks t ON t.id = s.task_id JOIN plan_assignments a ON a.id = t.assignment_id WHERE 1 = 1 ${mine}`,
    ),
    // Respostas do aluno no banco de questões: cada resposta conta como uma questão resolvida
    // (como no plano, refazer conta de novo; desfazer apaga). Agrupadas por dia (horário de
    // Maceió, UTC-3 sem horário de verão) e matéria da lei. As que entraram numa sessão do plano
    // (bloco com "Questões do banco", session_id) já estão nas sessões acima.
    all(
      `SELECT qa.user_id AS owner_id, l.discipline_id, date(qa.created_at, '-3 hours') AS session_date,
         COUNT(*) AS resolved, SUM(1 - qa.correct) AS wrong
       FROM question_answers qa JOIN users u ON u.id = qa.user_id
       JOIN questions q ON q.id = qa.question_id JOIN question_laws l ON l.id = q.law_id
       WHERE u.role = 'student' AND qa.session_id IS NULL ${studentId ? 'AND qa.user_id = ?' : ''}
       GROUP BY qa.user_id, l.discipline_id, date(qa.created_at, '-3 hours')`,
    ),
    all(`SELECT a.student_id, a.day, a.minutes FROM (${OTHER_TIME_SQL}) a WHERE 1 = 1 ${mine}`),
  ]);
  const goals = assignments.map((a): PlanStudyGoals => {
    const own = (r: Row) => r.assignment_id === a.id;
    const planTasks = tasks.filter(own).map(mapTask);
    const planSessions = sessions.filter(own) as unknown as PlanSession[];
    const stats = computeTaskStats(planTasks, planSessions);
    const seen = studentView(weeks.filter(own).map(mapWeek), planTasks, planSessions).tasks.filter((t) => t.kind === 'base');
    return {
      student_id: String(a.student_id),
      done: seen.filter((t) => isTaskComplete(t, stats.get(t.id))).length,
      total: seen.length,
    };
  });
  return {
    goals,
    sessions: sessions.map((s) => ({
      student_id: String(s.owner_id),
      discipline_id: s.discipline_id ? String(s.discipline_id) : null,
      session_date: String(s.session_date),
      resolved: Number(s.resolved),
      wrong: Number(s.wrong),
      blank: Number(s.blank),
      minutes: s.duration_minutes ? Number(s.duration_minutes) : 0,
    })),
    bank: bank.map((b) => ({
      student_id: String(b.owner_id),
      discipline_id: b.discipline_id ? String(b.discipline_id) : null,
      session_date: String(b.session_date),
      resolved: Number(b.resolved),
      wrong: Number(b.wrong),
      blank: 0,
    })),
    times: times.map((t) => ({ student_id: String(t.student_id), date: String(t.day), minutes: Number(t.minutes) })),
  };
}

/**
 * Flashcards do quadro "Hoje" (cartão do topo): cards diferentes estudados em cada um dos últimos
 * 7 dias (horário de Maceió) e quantos estão para hoje. `studentId` nulo = todos (mentor).
 */
export async function cardStudy(db: Db, studentId: string | null, now: Date = new Date()): Promise<Pick<PlanStudy, 'cards' | 'cardsDue'>> {
  const today = todayInZone(PLAN_TIMEZONE, now);
  const since = startOfDayInZone(addDaysIso(today, -6), PLAN_TIMEZONE);
  const dayEnd = startOfDayInZone(addDaysIso(today, 1), PLAN_TIMEZONE);
  const mine = studentId ? 'AND student_id = ?' : '';
  const all = async (sql: string, first: string) =>
    (await db.prepare(sql).bind(...(studentId ? [first, studentId] : [first])).all<Row>()).results ?? [];
  const [days, due] = await Promise.all([
    all(
      `SELECT student_id, date(reviewed_at, '-3 hours') AS day, COUNT(DISTINCT card_id) AS n
       FROM flashcard_reviews WHERE reviewed_at >= ? ${mine} GROUP BY 1, 2`,
      since,
    ),
    all(
      `SELECT student_id, COUNT(*) AS n FROM flashcards
       WHERE suspended = 0 AND (state = 'new' OR due_at < ?) ${mine} GROUP BY student_id`,
      dayEnd,
    ),
  ]);
  return {
    cards: days.map((r) => ({ student_id: String(r.student_id), date: String(r.day), count: Number(r.n) })),
    cardsDue: due.map((r) => ({ student_id: String(r.student_id), count: Number(r.n) })),
  };
}

/** Expressão SQL com o id do concurso de um modelo (`TEMPLATE_EXAM_IDS`, senão o próprio id). */
function templateExamIdSql(column: string): string {
  const cases = Object.entries(TEMPLATE_EXAM_IDS)
    .map(([templateId, examId]) => `WHEN '${templateId}' THEN '${examId}'`)
    .join(' ');
  return cases ? `CASE ${column} ${cases} ELSE ${column} END` : column;
}

/**
 * Leva ao edital (subjects/topics) de cada concurso as disciplinas e os blocos dos modelos de
 * plano: disciplina vira disciplina do edital ('edital:<id da disciplina>') e cada bloco vira um
 * assunto ('edital:<id do bloco>'). Só insere o que falta: não renomeia nem apaga nada, então o
 * que o mentor editou no edital fica como está. O mesmo SQL está em migrations/0017_edital_from_plans.sql.
 */
export function syncEditalStatements(db: Db): DbStatement[] {
  return [
    db.prepare(
      `INSERT OR IGNORE INTO subjects (id, exam_id, name, sort_order)
       SELECT 'edital:' || d.id, e.id, d.name, d.position
       FROM plan_template_disciplines d
       JOIN exams e ON e.id = ${templateExamIdSql('d.template_id')}`,
    ),
    db.prepare(
      `INSERT OR IGNORE INTO topics (id, subject_id, parent_id, title, sort_order)
       SELECT 'edital:' || b.id, s.id, NULL, rtrim(trim(b.topic), '.'), b.position
       FROM plan_template_blocks b
       JOIN subjects s ON s.id = 'edital:' || b.discipline_id`,
    ),
  ];
}

export async function importPlanTemplates(
  db: Db,
  file: PlanFile = BUNDLED_PLANS,
  today: string = todayInZone(PLAN_TIMEZONE),
): Promise<PlanImportResult> {
  validatePlanFile(file);
  const before = await countTemplateRows(db);
  const now = nowIso();
  const stmts: DbStatement[] = [];
  for (const p of file.plans) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO plan_templates (id, name, role, exam_date, start_date, end_date, official_notice_page,
             weekly_question_target, total_question_target, source_status, imported_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET name = excluded.name, role = excluded.role, exam_date = excluded.exam_date,
             start_date = excluded.start_date, end_date = excluded.end_date,
             official_notice_page = excluded.official_notice_page,
             weekly_question_target = excluded.weekly_question_target,
             total_question_target = excluded.total_question_target, source_status = excluded.source_status
           WHERE (name, role, exam_date, start_date, end_date, official_notice_page, weekly_question_target,
                  total_question_target, source_status)
             IS NOT (excluded.name, excluded.role, excluded.exam_date, excluded.start_date, excluded.end_date,
                  excluded.official_notice_page, excluded.weekly_question_target, excluded.total_question_target,
                  excluded.source_status)`,
        )
        .bind(
          p.id,
          p.role ? `${p.name} — ${p.role}` : p.name,
          p.role ?? null,
          p.examDate ?? null,
          p.startDate,
          p.endDate,
          p.officialNoticePage ?? null,
          p.weeklyQuestionTarget,
          p.totalQuestionTarget,
          file.sourceStatus ?? null,
          now,
        ),
    );
    // Garante o concurso do modelo (aparece no seletor de concurso dos convites). Não mexe
    // em concurso que já existe.
    const examId = TEMPLATE_EXAM_IDS[p.id] ?? p.id;
    stmts.push(
      db
        .prepare(
          `INSERT INTO exams (id, name, organization, exam_date, created_at, updated_at)
           SELECT ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM exams WHERE id = ?)`,
        )
        .bind(
          examId,
          p.role ? `${p.name} — ${p.role}` : p.name,
          examOrganization(p.officialNoticePage),
          p.examDate ?? null,
          now,
          now,
          examId,
        ),
    );
    p.disciplines.forEach((d, di) => {
      stmts.push(
        db
          .prepare(
            `INSERT INTO plan_template_disciplines (id, template_id, name, position, weekly_question_target)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT (id) DO UPDATE SET name = excluded.name, position = excluded.position,
               weekly_question_target = excluded.weekly_question_target
             WHERE (name, position, weekly_question_target)
               IS NOT (excluded.name, excluded.position, excluded.weekly_question_target)`,
          )
          .bind(d.id, p.id, d.name, di + 1, d.weeklyQuestionTarget),
      );
      for (const b of d.blocks) {
        stmts.push(
          db
            .prepare(
              `INSERT INTO plan_template_blocks (id, discipline_id, position, topic) VALUES (?, ?, ?, ?)
               ON CONFLICT (id) DO UPDATE SET position = excluded.position, topic = excluded.topic
               WHERE (position, topic) IS NOT (excluded.position, excluded.topic)`,
            )
            .bind(b.id, d.id, b.order, b.topic),
        );
      }
    });
    for (const w of p.weeks) {
      stmts.push(
        db
          .prepare(
            `INSERT INTO plan_template_weeks (id, template_id, number, start_date, end_date, question_target, essay_id, essay_topic, essay_questions)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (id) DO UPDATE SET start_date = excluded.start_date, end_date = excluded.end_date,
               question_target = excluded.question_target, essay_id = excluded.essay_id, essay_topic = excluded.essay_topic,
               essay_questions = excluded.essay_questions
             WHERE (start_date, end_date, question_target, essay_id, essay_topic, essay_questions)
               IS NOT (excluded.start_date, excluded.end_date, excluded.question_target, excluded.essay_id,
                  excluded.essay_topic, excluded.essay_questions)`,
          )
          .bind(w.id, p.id, w.number, w.startDate, w.endDate, w.questionTarget, w.essay?.id ?? null, w.essay?.topic ?? null,
            JSON.stringify(w.essay?.questions ?? [])),
      );
      for (const t of w.tasks) {
        stmts.push(
          db
            .prepare(
              `INSERT INTO plan_template_tasks (id, week_id, discipline_id, block_id, cycle, question_target, links)
               VALUES (?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT (id) DO UPDATE SET discipline_id = excluded.discipline_id, block_id = excluded.block_id,
                 cycle = excluded.cycle, question_target = excluded.question_target, links = excluded.links
               WHERE (discipline_id, block_id, cycle, question_target, links)
                 IS NOT (excluded.discipline_id, excluded.block_id, excluded.cycle, excluded.question_target,
                    excluded.links)`,
            )
            .bind(t.id, w.id, t.disciplineId, t.blockId, t.cycle, t.questionTarget, JSON.stringify(parseLinks(t.questionLinks ?? []))),
        );
      }
    }
  }
  const templateStmts = stmts.length;
  stmts.push(...syncNewDisciplinesStatements(db, today, now));
  stmts.push(...syncEditalStatements(db));
  const results = await db.batch(stmts);
  const after = await countTemplateRows(db);
  const inserted = after.total - before.total;
  // O lote dos modelos não insere concurso novo nem linha de sincronização: o que mudou além do
  // que foi inserido foi atualizado. (Concursos criados entram na soma, por isso o max.)
  const templateChanges = results.slice(0, templateStmts).reduce<number>((n, r) => n + changesOf(r), 0);
  const [blocksAdded, tasksAdded] = results.slice(templateStmts).map(changesOf);
  return {
    templates: after.templates,
    weeks: after.weeks,
    tasks: after.tasks,
    essays: after.essays,
    inserted,
    updated: Math.max(0, templateChanges - inserted - (after.exams - before.exams)),
    studentBlocksAdded: blocksAdded ?? 0,
    studentTasksAdded: tasksAdded ?? 0,
  };
}

async function countTemplateRows(db: Db) {
  const row = await db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM plan_templates) AS templates,
              (SELECT COUNT(*) FROM plan_template_weeks) AS weeks,
              (SELECT COUNT(*) FROM plan_template_tasks) AS tasks,
              (SELECT COUNT(*) FROM plan_template_weeks WHERE essay_topic IS NOT NULL) AS essays,
              (SELECT COUNT(*) FROM exams) AS exams,
              (SELECT COUNT(*) FROM plan_template_disciplines) + (SELECT COUNT(*) FROM plan_template_blocks) AS extra`,
    )
    .first<Row>();
  const n = (k: string) => Number(row?.[k] ?? 0);
  return {
    templates: n('templates'),
    weeks: n('weeks'),
    tasks: n('tasks'),
    essays: n('essays'),
    exams: n('exams'),
    total: n('templates') + n('weeks') + n('tasks') + n('extra'),
  };
}

// ---------------------------------------------------------------------------
// Serviço com as regras de acesso
// ---------------------------------------------------------------------------

/** Tarefa-base sem caderno recebe os cadernos do mesmo bloco em outra meta (o mais recente editado). Mesmo SQL da 0030. */
const FILL_SIBLING_LINKS_SQL = `
  UPDATE plan_tasks SET links = (
    SELECT s.links FROM plan_tasks s
    WHERE s.assignment_id = plan_tasks.assignment_id AND s.block_id = plan_tasks.block_id AND s.kind = 'base'
      AND s.id <> plan_tasks.id AND COALESCE(s.links, '[]') NOT IN ('[]', '')
    ORDER BY s.updated_at DESC, s.id LIMIT 1)
  WHERE assignment_id = ? AND kind = 'base' AND block_id IS NOT NULL AND COALESCE(links, '[]') IN ('[]', '')
    AND EXISTS (
      SELECT 1 FROM plan_tasks s
      WHERE s.assignment_id = plan_tasks.assignment_id AND s.block_id = plan_tasks.block_id AND s.kind = 'base'
        AND s.id <> plan_tasks.id AND COALESCE(s.links, '[]') NOT IN ('[]', ''))`;

export const PLAN_RPC_METHODS = [
  'planOverview',
  'importPlanTemplates',
  'assignPlan',
  'getPlan',
  'updatePlanWeek',
  'updatePlanBlock',
  'updatePlanTask',
  'createManualTask',
  'deleteManualTask',
  'createPlanSession',
  'updatePlanSession',
  'deletePlanSession',
  'setEssaySubmitted',
  'regeneratePlan',
  'setWeekReleased',
  'setTaskReleased',
  'setTasksIgnored',
  'setPlanOpenBlocks',
  'setPlanMix',
  'reorderWeekTasks',
  'releaseBacklog',
] as const;

export type PlanRpcMethod = (typeof PLAN_RPC_METHODS)[number];

interface TaskContext extends PlanTask {
  student_id: string;
  status: string;
}

export class PlanService {
  private readonly db: Db;
  private readonly user: AuthUser;

  constructor(db: Db, user: AuthUser) {
    this.db = db;
    this.user = user;
  }

  private get isMentor() {
    return this.user.role === 'mentor';
  }

  private requireMentor() {
    if (!this.isMentor) throw new HttpError(403, 'Apenas o mentor pode fazer esta alteração.');
  }

  private today() {
    return todayInZone(PLAN_TIMEZONE);
  }

  private async all(sql: string, ...binds: unknown[]): Promise<Row[]> {
    return (await this.db.prepare(sql).bind(...binds).all<Row>()).results;
  }

  private first(sql: string, ...binds: unknown[]): Promise<Row | null> {
    return this.db.prepare(sql).bind(...binds).first<Row>();
  }

  /** Aluno só lê os próprios planos; para escrever, o plano precisa estar ativo. */
  private assertAccess(studentId: string, status: string, { write = false } = {}) {
    if (this.isMentor) return;
    if (studentId !== this.user.id) throw new HttpError(404, 'Plano não encontrado.');
    if (write && status !== 'active') {
      throw new HttpError(409, 'Este plano está no histórico e não aceita novos registros.');
    }
  }

  private async loadAssignment(assignmentId: string): Promise<PlanAssignment> {
    const row = await this.first('SELECT * FROM plan_assignments WHERE id = ?', assignmentId);
    if (!row) throw new HttpError(404, 'Plano não encontrado.');
    return row as unknown as PlanAssignment;
  }

  private async loadTask(taskId: unknown, opts: { write?: boolean } = {}): Promise<TaskContext> {
    const row = await this.first(
      `SELECT t.*, a.student_id, a.status FROM plan_tasks t
       JOIN plan_assignments a ON a.id = t.assignment_id WHERE t.id = ?`,
      id(taskId, 'tarefa'),
    );
    if (!row) throw new HttpError(404, 'Tarefa não encontrada.');
    const task = { ...mapTask(row), student_id: String(row.student_id), status: String(row.status) };
    this.assertAccess(task.student_id, task.status, opts);
    if (opts.write) await this.assertWeekUnlocked(task.assignment_id, task.week_id, task.id);
    return task;
  }

  private async loadWeek(weekId: unknown, opts: { write?: boolean } = {}) {
    const row = await this.first(
      `SELECT w.*, a.student_id, a.status FROM plan_weeks w
       JOIN plan_assignments a ON a.id = w.assignment_id WHERE w.id = ?`,
      id(weekId, 'meta'),
    );
    if (!row) throw new HttpError(404, 'Meta não encontrada.');
    this.assertAccess(String(row.student_id), String(row.status), opts);
    if (opts.write) await this.assertWeekUnlocked(String(row.assignment_id), String(row.id));
    return row as unknown as PlanWeek & { student_id: string; status: string };
  }

  private async loadRaw(assignmentId: string) {
    const [weeks, tasks, sessions] = await Promise.all([
      this.all('SELECT * FROM plan_weeks WHERE assignment_id = ? ORDER BY number', assignmentId),
      this.all('SELECT * FROM plan_tasks WHERE assignment_id = ? ORDER BY position, created_at', assignmentId),
      this.all(
        `SELECT s.* FROM plan_sessions s JOIN plan_tasks t ON t.id = s.task_id
         WHERE t.assignment_id = ? ORDER BY s.session_date, s.created_at`,
        assignmentId,
      ),
    ]);
    return {
      weeks: weeks.map(mapWeek),
      tasks: tasks.map(mapTask),
      sessions: sessions as unknown as PlanSession[],
    };
  }

  /** O aluno só registra em metas e blocos liberados (pelo mentor e pela conclusão). */
  private async assertWeekUnlocked(assignmentId: string, weekId: string, taskId?: string) {
    if (this.isMentor) return;
    const raw = await this.loadRaw(assignmentId);
    const stats = computeTaskStats(raw.tasks, raw.sessions);
    const seen = studentView(raw.weeks, raw.tasks, raw.sessions);
    const ok = seen.weeks.some((w) => w.id === weekId) && (!taskId || seen.tasks.some((t) => t.id === taskId));
    if (ok && taskId) {
      const assignment = await this.loadAssignment(assignmentId);
      const mix = mixOf({ assignment, disciplines: await this.disciplineVolumes(assignment), ...raw });
      if (queuedInPlan(seen.tasks, stats, Number(assignment.open_blocks ?? 0), mix).has(taskId)) {
        throw new HttpError(403, 'Este bloco ainda está na fila. Faça as questões de um dos blocos liberados para abrir o próximo.');
      }
    }
    if (!ok && seen.weeks.some((w) => w.id === weekId)) {
      throw new HttpError(403, 'Este bloco ainda não foi liberado pelo mentor.');
    }
    if (!ok) {
      const last = seen.weeks[seen.weeks.length - 1];
      throw new HttpError(
        403,
        last
          ? `Esta meta ainda está bloqueada. Conclua a meta ${last.number} e aguarde a liberação do mentor.`
          : 'Esta meta ainda não foi liberada pelo mentor.',
      );
    }
  }

  /** Questões que contam para a tarefa (sessões dela e das atividades que a substituem). */
  private async taskDone(taskId: string): Promise<number> {
    const row = await this.first(
      `SELECT COALESCE(SUM(s.resolved), 0) AS done FROM plan_sessions s
       JOIN plan_tasks t ON t.id = s.task_id
       WHERE t.id = ? OR t.replaces_task_id = ?`,
      taskId,
      taskId,
    );
    return Number(row?.done ?? 0);
  }

  // ---- Leitura ----------------------------------------------------------

  async planOverview(studentId?: unknown): Promise<PlanOverview> {
    let templates: PlanTemplateSummary[] = [];
    if (this.isMentor) {
      templates = (await this.all(
        `SELECT t.*,
           (SELECT COUNT(*) FROM plan_template_weeks w WHERE w.template_id = t.id) AS weeks,
           (SELECT COUNT(*) FROM plan_template_disciplines d WHERE d.template_id = t.id) AS disciplines,
           (SELECT COUNT(*) FROM plan_template_tasks k JOIN plan_template_weeks w ON w.id = k.week_id
              WHERE w.template_id = t.id) AS tasks
         FROM plan_templates t ORDER BY t.name`,
      )) as unknown as PlanTemplateSummary[];
    }
    const target = this.isMentor ? (typeof studentId === 'string' ? studentId : null) : this.user.id;
    const assignments = (target
      ? await this.all('SELECT * FROM plan_assignments WHERE student_id = ? ORDER BY assigned_at DESC', target)
      : this.isMentor
        ? await this.all('SELECT * FROM plan_assignments ORDER BY assigned_at DESC')
        : []) as unknown as PlanAssignment[];
    return { templates, assignments };
  }

  async getPlan(assignmentId: unknown): Promise<PlanDetail> {
    const assignment = await this.loadAssignment(id(assignmentId, 'plano'));
    this.assertAccess(assignment.student_id, assignment.status);
    const [allBlocks, raw, disciplines] = await Promise.all([
      this.all('SELECT * FROM plan_blocks WHERE assignment_id = ? ORDER BY discipline_position, position', assignment.id),
      this.loadRaw(assignment.id),
      this.disciplineVolumes(assignment),
    ]);
    let { weeks, tasks, sessions } = raw;
    let blocks = allBlocks;
    let lockedWeeks = 0;
    if (!this.isMentor) {
      // O aluno só recebe as metas e tarefas liberadas e com caderno; o resto nem chega ao navegador.
      const seen = studentView(weeks, tasks, sessions);
      const lastSeen = Math.max(0, ...seen.weeks.map((w) => w.number));
      lockedWeeks = weeks.filter((w) => w.number > lastSeen).length;
      weeks = seen.weeks;
      if (assignment.status === 'active') await this.markWeeksOpened(weeks);
      tasks = seen.tasks;
      // Assuntos do plano: só os das tarefas que o aluno vê (o histórico não antecipa o resto).
      const seenBlocks = new Set(tasks.map((t) => t.block_id));
      blocks = blocks.filter((b) => seenBlocks.has(String(b.id)));
      // Fila móvel: os blocos ainda na fila chegam só com matéria e assunto, sem cadernos nem instruções.
      const queued = queuedInPlan(
        tasks,
        computeTaskStats(tasks, sessions),
        Number(assignment.open_blocks ?? 0),
        mixOf({ assignment, disciplines, ...raw }),
      );
      tasks = tasks.map((t) => (queued.has(t.id) ? { ...t, locked: true, links: [], instructions: null } : t));
      const taskIds = new Set(tasks.map((t) => t.id));
      sessions = sessions.filter((s) => taskIds.has(s.task_id));
    }
    return {
      assignment,
      disciplines,
      locked_weeks: lockedWeeks,
      blocks: blocks as unknown as PlanBlock[],
      weeks,
      tasks,
      sessions,
      today: this.today(),
    };
  }

  /**
   * Guarda a primeira vez que o aluno viu cada meta: ela não fecha mais se a anterior ganhar bloco
   * depois. Sem a coluna (migration 0019 pendente) o valor vem `undefined` e nada é gravado.
   */
  private async markWeeksOpened(weeks: PlanWeek[]) {
    const fresh = weeks.filter((w) => w.opened_at === null);
    if (fresh.length === 0) return;
    const now = nowIso();
    await this.db.batch(
      fresh.map((w) =>
        this.db.prepare('UPDATE plan_weeks SET opened_at = ? WHERE id = ? AND opened_at IS NULL').bind(now, w.id),
      ),
    );
  }

  private async disciplineVolumes(assignment: PlanAssignment): Promise<PlanDisciplineVolume[]> {
    const rows = await this.all(
      `SELECT d.id AS discipline_id, d.name AS discipline_name, d.position AS discipline_position,
              COALESCE(s.weekly_target, d.weekly_question_target) AS weekly_target,
              COALESCE(s.per_block, (SELECT MAX(k.question_target) FROM plan_template_tasks k WHERE k.discipline_id = d.id),
                d.weekly_question_target) AS per_block,
              s.run_blocks AS run_blocks
       FROM plan_template_disciplines d
       LEFT JOIN plan_discipline_settings s ON s.assignment_id = ? AND s.discipline_id = d.id
       WHERE d.template_id = ? ORDER BY d.position`,
      assignment.id,
      assignment.template_id,
    );
    return rows.map((r) => ({
      discipline_id: String(r.discipline_id),
      discipline_name: String(r.discipline_name),
      discipline_position: Number(r.discipline_position),
      weekly_target: Number(r.weekly_target),
      per_block: Math.max(1, Number(r.per_block)),
      run_blocks: r.run_blocks === null || r.run_blocks === undefined ? null : Number(r.run_blocks),
    }));
  }

  // ---- Mentor -----------------------------------------------------------

  /**
   * Reorganiza as metas a partir de uma semana com nova quantidade de questões
   * por bloco. O volume semanal de cada disciplina não muda; com blocos
   * menores o aluno percorre mais blocos por semana e faz mais voltas até a
   * prova. O que já tem sessão ou foi concluído fica como está.
   */
  async regeneratePlan(assignmentId: unknown, input: RegeneratePlanInput): Promise<RegeneratePlanResult> {
    this.requireMentor();
    const detail = await this.getPlan(assignmentId);
    if (detail.assignment.status !== 'active') {
      throw new HttpError(409, 'Só é possível reorganizar o plano ativo do aluno.');
    }
    const fromWeek = int(input?.from_week, 'meta inicial', 1000);
    if (!detail.weeks.some((w) => w.number === fromWeek)) throw new HttpError(400, 'Meta inicial inválida.');
    const perBlock = (input?.per_block ?? {}) as Record<string, unknown>;
    const runBlocks = (input?.run_blocks ?? {}) as Record<string, unknown>;
    const weeklyTargets = (input?.weekly_target ?? {}) as Record<string, unknown>;
    const volumes = detail.disciplines.map((d) => {
      const rawWeekly = weeklyTargets[d.discipline_id];
      const weekly =
        rawWeekly === undefined ? d.weekly_target : int(rawWeekly, `questões por semana (${d.discipline_name})`, 100_000);
      if (weekly < 1) throw new HttpError(400, `Questões por semana precisa ser pelo menos 1 (${d.discipline_name}).`);
      const raw = perBlock[d.discipline_id];
      const value = raw === undefined ? d.per_block : int(raw, `questões por bloco (${d.discipline_name})`, 100_000);
      if (value < 1) throw new HttpError(400, `Questões por bloco precisa ser pelo menos 1 (${d.discipline_name}).`);
      const rawRun = runBlocks[d.discipline_id];
      const run = rawRun === undefined ? d.run_blocks : int(rawRun, `blocos seguidos (${d.discipline_name})`, 20);
      return { ...d, weekly_target: weekly, per_block: Math.min(value, weekly), run_blocks: run };
    });

    const plan = planRegeneration(detail, fromWeek, volumes);
    const now = nowIso();
    const stmts: DbStatement[] = [];
    for (const taskId of plan.deleteTaskIds) {
      stmts.push(
        this.db
          .prepare(
            `DELETE FROM plan_tasks WHERE id = ? AND kind = 'base'
               AND NOT EXISTS (SELECT 1 FROM plan_sessions WHERE task_id = plan_tasks.id)
               AND NOT EXISTS (SELECT 1 FROM plan_tasks m WHERE m.replaces_task_id = plan_tasks.id)`,
          )
          .bind(taskId),
      );
    }
    for (const t of plan.creates) {
      stmts.push(
        this.db
          .prepare(
            `INSERT INTO plan_tasks (id, assignment_id, week_id, kind, block_id, discipline_id, discipline_name, cycle,
               question_target, links, instructions, position, created_by, created_at, updated_at, released, question_bank)
             VALUES (?, ?, ?, 'base', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
               COALESCE((SELECT released FROM plan_weeks WHERE id = ?), 0), ?)`,
          )
          .bind(newId(), detail.assignment.id, t.week_id, t.block_id, t.discipline_id, t.discipline_name, t.cycle,
            t.question_target, JSON.stringify(t.links), t.instructions, t.position, this.user.id, now, now, t.week_id,
            t.question_bank ? 1 : 0),
      );
    }
    for (const r of plan.resizes) {
      stmts.push(
        this.db
          .prepare("UPDATE plan_tasks SET question_target = ?, updated_at = ? WHERE id = ? AND kind = 'base'")
          .bind(r.question_target, now, r.task_id),
      );
    }
    // A ordem é refeita a partir da meta escolhida: a ordem manual dessas metas volta ao automático.
    for (const w of detail.weeks.filter((x) => x.number >= fromWeek)) {
      stmts.push(this.db.prepare("UPDATE plan_tasks SET manual_order = NULL WHERE week_id = ? AND kind = 'base'").bind(w.id));
    }
    for (const v of volumes) {
      stmts.push(
        this.db
          .prepare(
            `INSERT INTO plan_discipline_settings (assignment_id, discipline_id, weekly_target, per_block, run_blocks, updated_at)
             VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT (assignment_id, discipline_id) DO UPDATE SET
               weekly_target = excluded.weekly_target, per_block = excluded.per_block,
               run_blocks = excluded.run_blocks, updated_at = excluded.updated_at`,
          )
          .bind(detail.assignment.id, v.discipline_id, v.weekly_target, v.per_block, v.run_blocks, now),
      );
    }
    await this.db.batch(stmts);
    return { removed: plan.deleteTaskIds.length, created: plan.creates.length, finalCycle: plan.finalCycle };
  }


  async importPlanTemplates(): Promise<PlanImportResult> {
    this.requireMentor();
    return importPlanTemplates(this.db);
  }

  /**
   * Cria uma instância independente do modelo para o aluno. O plano ativo
   * anterior, se houver, vai para o histórico (nada é apagado).
   */
  async assignPlan(studentId: unknown, templateId: unknown): Promise<PlanAssignment> {
    this.requireMentor();
    const student = await this.first("SELECT id FROM users WHERE id = ? AND role = 'student'", id(studentId, 'aluno'));
    if (!student) throw new HttpError(404, 'Aluno não encontrado.');
    const template = await this.first('SELECT * FROM plan_templates WHERE id = ?', id(templateId, 'modelo'));
    if (!template) throw new HttpError(404, 'Modelo de plano não encontrado. Importe os modelos primeiro.');

    const [disciplines, blocks, weeks, tasks, modelLinks] = await Promise.all([
      this.all('SELECT * FROM plan_template_disciplines WHERE template_id = ? ORDER BY position', template.id),
      this.all(
        `SELECT b.* FROM plan_template_blocks b JOIN plan_template_disciplines d ON d.id = b.discipline_id
         WHERE d.template_id = ? ORDER BY d.position, b.position`,
        template.id,
      ),
      this.all('SELECT * FROM plan_template_weeks WHERE template_id = ? ORDER BY number', template.id),
      this.all(
        `SELECT k.* FROM plan_template_tasks k JOIN plan_template_weeks w ON w.id = k.week_id
         WHERE w.template_id = ?`,
        template.id,
      ),
      // Cadernos do modelo (tela "Modelos de plano"): valem onde o arquivo do modelo não traz caderno.
      this.all(
        `SELECT m.template_block_id, m.links FROM plan_template_block_links m
         JOIN plan_template_blocks b ON b.id = m.template_block_id
         JOIN plan_template_disciplines d ON d.id = b.discipline_id WHERE d.template_id = ?`,
        template.id,
      ),
    ]);
    const modelLinksOf = new Map(modelLinks.map((m) => [String(m.template_block_id), String(m.links)]));

    const now = nowIso();
    const assignmentId = newId();
    const disciplineById = new Map(disciplines.map((d) => [String(d.id), d]));
    const blockPosition = new Map(blocks.map((b) => [String(b.id), Number(b.position)]));
    const blockIds = new Map<string, string>();
    const weekIds = new Map<string, string>();
    const stmts: DbStatement[] = [
      this.db
        .prepare("UPDATE plan_assignments SET status = 'archived', archived_at = ? WHERE student_id = ? AND status = 'active'")
        .bind(now, student.id),
      this.db
        .prepare(
          `INSERT INTO plan_assignments (id, student_id, template_id, name, status, assigned_by, assigned_at)
           VALUES (?, ?, ?, ?, 'active', ?, ?)`,
        )
        .bind(assignmentId, student.id, template.id, template.name, this.user.id, now),
    ];
    for (const b of blocks) {
      const d = disciplineById.get(String(b.discipline_id))!;
      const blockId = newId();
      blockIds.set(String(b.id), blockId);
      stmts.push(
        this.db
          .prepare(
            `INSERT INTO plan_blocks (id, assignment_id, template_block_id, discipline_id, discipline_name,
               discipline_position, position, topic) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(blockId, assignmentId, b.id, d.id, d.name, d.position, b.position, b.topic),
      );
    }
    for (const w of weeks) {
      const weekId = newId();
      weekIds.set(String(w.id), weekId);
      stmts.push(
        this.db
          .prepare(
            `INSERT INTO plan_weeks (id, assignment_id, template_week_id, number, start_date, end_date, question_target, essay_topic, essay_questions)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(weekId, assignmentId, w.id, w.number, w.start_date, w.end_date, w.question_target, w.essay_topic, w.essay_questions ?? '[]'),
      );
    }
    for (const t of tasks) {
      const d = disciplineById.get(String(t.discipline_id))!;
      stmts.push(
        this.db
          .prepare(
            `INSERT INTO plan_tasks (id, assignment_id, week_id, kind, template_task_id, block_id, discipline_id,
               discipline_name, cycle, question_target, links, position, created_by, created_at, updated_at)
             VALUES (?, ?, ?, 'base', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            newId(),
            assignmentId,
            weekIds.get(String(t.week_id)),
            t.id,
            blockIds.get(String(t.block_id)),
            d.id,
            d.name,
            t.cycle,
            t.question_target,
            parseLinks(t.links).length > 0 ? t.links : (modelLinksOf.get(String(t.block_id)) ?? '[]'),
            // Mesmo formato da reorganização: matéria * 100 + bloco (uma meta pode ter vários blocos da matéria).
            Number(d.position) * 100 + (blockPosition.get(String(t.block_id)) ?? 0),
            this.user.id,
            now,
            now,
          ),
      );
    }
    await this.db.batch(stmts);
    // Plano novo: bloco sem caderno no modelo pega o do mesmo bloco em outra meta.
    await this.db.prepare(FILL_SIBLING_LINKS_SQL).bind(assignmentId).run();
    return this.loadAssignment(assignmentId);
  }

  async updatePlanWeek(weekId: unknown, patch: Row = {}): Promise<void> {
    this.requireMentor();
    const week = await this.loadWeek(weekId);
    const start = patch.start_date !== undefined ? date(patch.start_date, 'início') : week.start_date;
    const end = patch.end_date !== undefined ? date(patch.end_date, 'fim') : week.end_date;
    if (end < start) throw new HttpError(400, 'O fim da meta precisa ser depois do início.');
    const essay = patch.essay_topic !== undefined ? text(patch.essay_topic, 'tema da redação', { optional: true }) : week.essay_topic;
    // Sem tema não há proposta; tema trocado sem mandar as perguntas não fica com as do tema antigo.
    const questions =
      essay === null
        ? []
        : patch.essay_questions !== undefined
          ? essayQuestions(patch.essay_questions)
          : essay === week.essay_topic
            ? parseEssayQuestions(week.essay_questions)
            : [];
    await this.db
      .prepare('UPDATE plan_weeks SET start_date = ?, end_date = ?, essay_topic = ?, essay_questions = ? WHERE id = ?')
      .bind(start, end, essay, JSON.stringify(questions), week.id)
      .run();
  }

  async updatePlanBlock(blockId: unknown, patch: Row = {}): Promise<void> {
    this.requireMentor();
    const block = await this.first('SELECT * FROM plan_blocks WHERE id = ?', id(blockId, 'bloco'));
    if (!block) throw new HttpError(404, 'Bloco não encontrado.');
    const topic = patch.topic !== undefined ? text(patch.topic, 'assunto') : block.topic;
    const range =
      patch.article_range !== undefined
        ? text(patch.article_range, 'intervalo de artigos', { optional: true, max: 200 })
        : block.article_range;
    await this.db
      .prepare('UPDATE plan_blocks SET topic = ?, article_range = ? WHERE id = ?')
      .bind(topic, range ?? null, block.id)
      .run();
  }

  async updatePlanTask(taskId: unknown, input: UpdatePlanTaskInput = {}): Promise<void> {
    this.requireMentor();
    const task = await this.loadTask(taskId);
    const sets: string[] = [];
    const values: unknown[] = [];
    const set = (col: string, v: unknown) => {
      sets.push(`${col} = ?`);
      values.push(v);
    };
    if (input.question_target !== undefined) set('question_target', int(input.question_target, 'quantidade de questões'));
    if (input.links !== undefined) set('links', JSON.stringify(parseLinks(input.links)));
    if (input.instructions !== undefined) set('instructions', text(input.instructions, 'instruções', { optional: true }));
    if (input.title !== undefined) set('title', text(input.title, 'título', { optional: true, max: 300 }));
    if (input.question_bank !== undefined) {
      if (typeof input.question_bank !== 'boolean') throw new HttpError(400, 'Valor inválido: questões do banco.');
      set('question_bank', input.question_bank ? 1 : 0);
    }
    if (input.cycle !== undefined) {
      set('cycle', input.cycle === null ? null : Math.max(1, int(input.cycle, 'volta', 1000)));
    }
    if (input.block_id !== undefined) {
      if (input.block_id === null) {
        if (task.kind === 'base') throw new HttpError(400, 'Tarefa-base precisa de um bloco.');
        set('block_id', null);
      } else {
        const block = await this.first('SELECT * FROM plan_blocks WHERE id = ? AND assignment_id = ?', input.block_id, task.assignment_id);
        if (!block) throw new HttpError(400, 'Bloco não pertence a este plano.');
        if (task.kind === 'base' && block.discipline_id !== task.discipline_id) {
          throw new HttpError(400, 'O bloco precisa ser da mesma disciplina da tarefa.');
        }
        set('block_id', block.id);
      }
    }
    if (input.week_id !== undefined) {
      const week = await this.first('SELECT id FROM plan_weeks WHERE id = ? AND assignment_id = ?', input.week_id, task.assignment_id);
      if (!week) throw new HttpError(400, 'Meta não pertence a este plano.');
      set('week_id', week.id);
    }
    if (sets.length === 0) return;
    set('updated_at', nowIso());
    const stmts = [this.db.prepare(`UPDATE plan_tasks SET ${sets.join(', ')} WHERE id = ?`).bind(...values, task.id)];
    const newLinks = input.links !== undefined ? parseLinks(input.links) : [];
    if (newLinks.length > 0 && task.kind === 'base' && task.block_id) {
      // O mesmo bloco em outras metas recebe os cadernos novos: as tarefas sem caderno e as que
      // tinham os mesmos cadernos desta. Caderno diferente, escolhido pelo mentor, fica.
      // Tirar o caderno (lista vazia) vale só para esta tarefa (pedido do Pedro).
      const old = await this.first('SELECT links FROM plan_tasks WHERE id = ?', task.id);
      stmts.push(
        this.db
          .prepare(
            `UPDATE plan_tasks SET links = ?
             WHERE assignment_id = ? AND block_id = ? AND kind = 'base' AND id <> ?
               AND (COALESCE(links, '[]') IN ('[]', '') OR links = ?)`,
          )
          .bind(JSON.stringify(newLinks), task.assignment_id, task.block_id, task.id, old?.links ?? '[]'),
      );
    }
    if (input.question_bank === true && !bool(task.question_bank) && task.kind === 'base' && task.block_id) {
      // Marcou "Questões do banco": o mesmo bloco nas outras metas também fica marcado, mantendo os
      // cadernos. Só na hora de marcar, para não desfazer o que o mentor desmarcou depois; desmarcar
      // vale só para esta tarefa (pedido do Pedro).
      stmts.push(
        this.db
          .prepare(
            `UPDATE plan_tasks SET question_bank = 1
             WHERE assignment_id = ? AND block_id = ? AND kind = 'base' AND id <> ?`,
          )
          .bind(task.assignment_id, input.block_id ?? task.block_id, task.id),
      );
    }
    await this.db.batch(stmts);
  }

  /** Revisões e complementos: só o mentor cria; não avançam a sequência de blocos. */
  async createManualTask(input: CreateManualTaskInput): Promise<PlanTask> {
    this.requireMentor();
    if (!input || (input.kind !== 'review' && input.kind !== 'extra')) {
      throw new HttpError(400, 'Tipo inválido: use revisão ou complemento.');
    }
    const week = await this.loadWeek(input.week_id);
    let block: Row | null = null;
    if (input.block_id) {
      block = await this.first('SELECT * FROM plan_blocks WHERE id = ? AND assignment_id = ?', input.block_id, week.assignment_id);
      if (!block) throw new HttpError(400, 'Bloco não pertence a este plano.');
    }
    let replaces: Row | null = null;
    if (input.replaces_task_id) {
      replaces = await this.first(
        "SELECT * FROM plan_tasks WHERE id = ? AND assignment_id = ? AND kind = 'base'",
        input.replaces_task_id,
        week.assignment_id,
      );
      if (!replaces) throw new HttpError(400, 'A tarefa substituída precisa ser uma tarefa-base deste plano.');
    }
    const disciplineSource = block ?? replaces;
    const now = nowIso();
    const taskId = newId();
    await this.db
      .prepare(
        `INSERT INTO plan_tasks (id, assignment_id, week_id, kind, block_id, discipline_id, discipline_name, title,
           question_target, links, instructions, replaces_task_id, position, created_by, created_at, updated_at, released)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1000, ?, ?, ?, 1)`,
      )
      .bind(
        taskId,
        week.assignment_id,
        week.id,
        input.kind,
        block?.id ?? replaces?.block_id ?? null,
        disciplineSource?.discipline_id ?? null,
        disciplineSource?.discipline_name ?? null,
        text(input.title, 'título', { max: 300 }),
        int(input.question_target, 'quantidade de questões'),
        JSON.stringify(parseLinks(input.links ?? [])),
        text(input.instructions, 'instruções', { optional: true }),
        replaces?.id ?? null,
        this.user.id,
        now,
        now,
      )
      .run();
    const row = await this.first('SELECT * FROM plan_tasks WHERE id = ?', taskId);
    return mapTask(row!);
  }

  async deleteManualTask(taskId: unknown): Promise<void> {
    this.requireMentor();
    const task = await this.loadTask(taskId);
    if (task.kind === 'base') throw new HttpError(400, 'Tarefas-base não podem ser apagadas; ajuste a quantidade ou o bloco.');
    const used = await this.first('SELECT COUNT(*) AS n FROM plan_sessions WHERE task_id = ?', task.id);
    if (Number(used?.n ?? 0) > 0) {
      throw new HttpError(409, 'Esta atividade já tem sessões registradas e não pode ser apagada.');
    }
    await this.db.prepare('DELETE FROM plan_tasks WHERE id = ?').bind(task.id).run();
  }

  /** Libera (ou recolhe) uma meta para o aluno; com withTasks, vale para todos os blocos dela. */
  async setWeekReleased(weekId: unknown, released: unknown, withTasks: unknown = false): Promise<void> {
    this.requireMentor();
    const week = await this.loadWeek(weekId);
    const flag = released === true ? 1 : 0;
    const stmts = [this.db.prepare('UPDATE plan_weeks SET released = ? WHERE id = ?').bind(flag, week.id)];
    if (withTasks === true) {
      stmts.push(this.db.prepare('UPDATE plan_tasks SET released = ?, updated_at = ? WHERE week_id = ?').bind(flag, nowIso(), week.id));
    }
    await this.db.batch(stmts);
  }

  /**
   * Ordem manual dos blocos-base de uma meta (o mentor arrasta). Lista vazia
   * volta para a ordem automática. Só aceita tarefas-base daquela meta.
   */
  async reorderWeekTasks(weekId: unknown, taskIds: unknown): Promise<void> {
    this.requireMentor();
    const week = await this.loadWeek(weekId);
    if (!Array.isArray(taskIds) || taskIds.some((t) => typeof t !== 'string')) {
      throw new HttpError(400, 'Lista de blocos inválida.');
    }
    const ids = taskIds as string[];
    if (new Set(ids).size !== ids.length) throw new HttpError(400, 'Bloco repetido na lista.');
    const rows = await this.all("SELECT id FROM plan_tasks WHERE week_id = ? AND kind = 'base'", week.id);
    const valid = new Set(rows.map((r) => String(r.id)));
    if (ids.some((t) => !valid.has(t))) throw new HttpError(400, 'Só dá para ordenar blocos desta meta.');
    const now = nowIso();
    const stmts: DbStatement[] = [
      this.db.prepare("UPDATE plan_tasks SET manual_order = NULL WHERE week_id = ? AND kind = 'base'").bind(week.id),
      ...ids.map((t, i) =>
        this.db.prepare('UPDATE plan_tasks SET manual_order = ?, updated_at = ? WHERE id = ?').bind(i, now, t),
      ),
    ];
    await this.db.batch(stmts);
  }

  /** Fila móvel: quantos blocos-base ficam abertos por vez para o aluno (0 = sem limite). */
  async setPlanOpenBlocks(assignmentId: unknown, openBlocks: unknown): Promise<void> {
    this.requireMentor();
    const assignment = await this.loadAssignment(id(assignmentId, 'plano'));
    const n = int(openBlocks, 'blocos abertos');
    if (n > 20) throw new HttpError(400, 'Use no máximo 20 blocos abertos por vez (ou 0 para sem limite).');
    await this.db.prepare('UPDATE plan_assignments SET open_blocks = ? WHERE id = ?').bind(n, assignment.id).run();
  }

  /** Modo de mistura das matérias nas metas do aluno; reshuffle sorteia de novo. */
  async setPlanMix(assignmentId: unknown, mode: unknown, reshuffle: unknown): Promise<void> {
    this.requireMentor();
    const assignment = await this.loadAssignment(id(assignmentId, 'plano'));
    if (!isMixMode(mode)) throw new HttpError(400, 'Modo de mistura inválido.');
    const seed =
      reshuffle === true || (mode !== assignment.mix_mode && Number(assignment.mix_seed ?? 0) === 0)
        ? Math.floor(Math.random() * 2_000_000_000) + 1
        : Number(assignment.mix_seed ?? 0);
    await this.db
      .prepare('UPDATE plan_assignments SET mix_mode = ?, mix_seed = ? WHERE id = ?')
      .bind(mode, seed, assignment.id)
      .run();
  }

  /**
   * Só mentor: por aluno com plano ativo, o que falta liberar na meta atual e nas próximas
   * (metas não liberadas, blocos ocultos e blocos liberados sem caderno).
   */
  async releaseBacklog(): Promise<StudentReleaseBacklog[]> {
    this.requireMentor();
    const assignments = await this.all(
      `SELECT a.id, a.name, a.student_id, u.full_name FROM plan_assignments a
       JOIN users u ON u.id = a.student_id
       WHERE a.status = 'active' ORDER BY u.full_name, a.assigned_at`,
    );
    return Promise.all(
      assignments.map(async (a) => {
        const assignmentId = String(a.id);
        const [raw, blocks] = await Promise.all([
          this.loadRaw(assignmentId),
          this.all('SELECT id, topic FROM plan_blocks WHERE assignment_id = ?', assignmentId),
        ]);
        return {
          student_id: String(a.student_id),
          student_name: String(a.full_name),
          assignment_id: assignmentId,
          plan_name: String(a.name),
          ...releaseBacklog(raw.weeks, raw.tasks, raw.sessions, blocks as unknown as PlanBlock[]),
        };
      }),
    );
  }

  /** Libera (ou recolhe) um bloco para o aluno. Liberar um bloco libera também a meta dele. */
  async setTaskReleased(taskId: unknown, released: unknown): Promise<void> {
    this.requireMentor();
    const task = await this.loadTask(taskId);
    const flag = released === true ? 1 : 0;
    const stmts = [this.db.prepare('UPDATE plan_tasks SET released = ?, updated_at = ? WHERE id = ?').bind(flag, nowIso(), task.id)];
    if (flag === 1) stmts.push(this.db.prepare('UPDATE plan_weeks SET released = 1 WHERE id = ?').bind(task.week_id));
    await this.db.batch(stmts);
  }

  /**
   * Ignora (ou reativa) blocos-base na meta em que estão: o aluno não os vê, eles saem da conta da meta e
   * não seguram a próxima. O mesmo bloco nas outras metas não muda. Caderno, instruções e liberação ficam
   * guardados para quando reativar. Bloco com questões feitas não pode ser ignorado. Devolve quantos mudaram.
   */
  async setTasksIgnored(taskIds: unknown, ignored: unknown): Promise<number> {
    this.requireMentor();
    if (!Array.isArray(taskIds) || taskIds.length === 0 || taskIds.length > 500 || taskIds.some((t) => typeof t !== 'string')) {
      throw new HttpError(400, 'Lista de blocos inválida.');
    }
    if (typeof ignored !== 'boolean') throw new HttpError(400, 'Valor inválido: ignorar.');
    const ids = [...new Set(taskIds as string[])];
    const rows = await this.all(
      `SELECT t.id, t.kind, t.ignored,
         EXISTS (SELECT 1 FROM plan_sessions s JOIN plan_tasks x ON x.id = s.task_id
                 WHERE x.id = t.id OR x.replaces_task_id = t.id) AS worked
       FROM plan_tasks t WHERE t.id IN (SELECT value FROM json_each(?))`,
      JSON.stringify(ids),
    );
    if (rows.length !== ids.length) throw new HttpError(404, 'Tarefa não encontrada.');
    if (rows.some((r) => r.kind !== 'base')) {
      throw new HttpError(400, 'Só dá para ignorar blocos da meta; revisões e complementos podem ser apagados.');
    }
    if (ignored && rows.some((r) => bool(r.worked))) {
      throw new HttpError(409, 'O aluno já fez questões neste bloco, então ele não pode ser ignorado.');
    }
    const change = rows.filter((r) => bool(r.ignored) !== ignored).map((r) => String(r.id));
    if (change.length > 0) {
      await this.db
        .prepare('UPDATE plan_tasks SET ignored = ? WHERE id IN (SELECT value FROM json_each(?))')
        .bind(ignored ? 1 : 0, JSON.stringify(change))
        .run();
    }
    return change.length;
  }

  // ---- Aluno (e mentor, em nome do aluno) -------------------------------

  /** Valida os números de uma sessão (registro novo ou edição). */
  private sessionFields(input: Omit<CreatePlanSessionInput, 'task_id'>) {
    const kind: StudyKind = input.study_kind ?? 'questoes';
    if (!STUDY_KINDS.includes(kind)) throw new HttpError(400, 'Escolha questões, só teoria ou videoaula.');
    const withQuestions = kind === 'questoes';
    const correct = withQuestions ? int(input.correct, 'acertos') : 0;
    const wrong = withQuestions ? int(input.wrong, 'erros') : 0;
    const blank = !withQuestions || input.blank === undefined || input.blank === null ? 0 : int(input.blank, 'em branco');
    const resolved = correct + wrong + blank;
    if (withQuestions && resolved === 0) throw new HttpError(400, 'Registre pelo menos uma questão.');
    if (resolved > 2000) throw new HttpError(400, 'Sessão grande demais: divida em mais de um registro.');
    const sessionDate = input.session_date ? date(input.session_date, 'data da sessão') : this.today();
    const rawDuration = input.duration_minutes;
    const duration =
      rawDuration === undefined || rawDuration === null || rawDuration === 0
        ? null
        : int(rawDuration, 'tempo da sessão (minutos)', 1440);
    if (!withQuestions && !duration) throw new HttpError(400, 'Informe o tempo de teoria ou videoaula.');
    const notes = text(input.notes, 'observações', { optional: true, max: 1000 });
    return { kind, correct, wrong, blank, resolved, sessionDate, duration, notes };
  }

  async createPlanSession(input: CreatePlanSessionInput): Promise<PlanSession> {
    const task = await this.loadTask(input?.task_id, { write: true });
    const { kind, correct, wrong, blank, resolved, sessionDate, duration, notes } = this.sessionFields(input);
    // A sessão conta na tarefa-base quando a atividade substitui parte dela.
    const countedId = task.replaces_task_id ?? task.id;
    const before = await this.taskDone(countedId);
    const sessionId = newId();
    await this.db
      .prepare(
        `INSERT INTO plan_sessions (id, task_id, student_id, session_date, correct, wrong, blank, resolved, notes, created_at,
           logged_by_mentor, duration_minutes, study_kind)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(sessionId, task.id, task.student_id, sessionDate, correct, wrong, blank, resolved,
        notes, nowIso(), this.isMentor ? 1 : 0, duration, kind)
      .run();
    if (!this.isMentor) await this.notifyCompletion(countedId, before, before + resolved, kind !== 'questoes');
    return (await this.first('SELECT * FROM plan_sessions WHERE id = ?', sessionId)) as unknown as PlanSession;
  }

  /**
   * Corrige uma sessão já registrada (acertos, erros, em branco, data, tempo e observações).
   * Quem pode apagar a sessão pode editá-la. Sessões do banco de questões não são editadas:
   * os números delas vêm das respostas no banco. Ranking, rank e metas leem as sessões,
   * então já mudam com a edição.
   */
  async updatePlanSession(sessionId: unknown, input: Omit<CreatePlanSessionInput, 'task_id'>): Promise<PlanSession> {
    const sid = id(sessionId, 'sessão');
    const row = await this.first('SELECT task_id, from_question_bank FROM plan_sessions WHERE id = ?', sid);
    if (!row) throw new HttpError(404, 'Sessão não encontrada.');
    const task = await this.loadTask(row.task_id, { write: true }); // confere dono, plano ativo e bloco aberto
    if (Number(row.from_question_bank ?? 0) === 1) {
      throw new HttpError(400, 'Esta sessão vem do banco de questões e se atualiza sozinha com as respostas.');
    }
    const { kind, correct, wrong, blank, resolved, sessionDate, duration, notes } = this.sessionFields({ ...input });
    const countedId = task.replaces_task_id ?? task.id;
    const before = await this.taskDone(countedId);
    await this.db
      .prepare(
        `UPDATE plan_sessions SET session_date = ?, correct = ?, wrong = ?, blank = ?, resolved = ?, notes = ?, duration_minutes = ?, study_kind = ?
         WHERE id = ?`,
      )
      .bind(sessionDate, correct, wrong, blank, resolved, notes, duration, kind, sid)
      .run();
    if (!this.isMentor) await this.notifyCompletion(countedId, before, await this.taskDone(countedId));
    return (await this.first('SELECT * FROM plan_sessions WHERE id = ?', sid)) as unknown as PlanSession;
  }

  async deletePlanSession(sessionId: unknown): Promise<void> {
    const row = await this.first('SELECT task_id FROM plan_sessions WHERE id = ?', id(sessionId, 'sessão'));
    if (!row) throw new HttpError(404, 'Sessão não encontrada.');
    await this.loadTask(row.task_id, { write: true }); // confere dono, plano ativo e bloco aberto
    await this.db.prepare('DELETE FROM plan_sessions WHERE id = ?').bind(sessionId).run();
  }

  // ---- Banco de questões --------------------------------------------------

  /**
   * Resposta do aluno no banco de questões: entra na sessão automática do dia da primeira tarefa
   * com "Questões do banco" deste bloco (`template_block_id`) que ele enxerga, fora da fila e com
   * questões ainda abaixo da meta do bloco (meta mais antiga primeiro). Devolve o id da sessão, ou null quando nenhuma tarefa
   * recebe a resposta (aí ela conta só no total geral do aluno).
   */
  async recordBankAnswer(templateBlockId: string | null, correct: boolean): Promise<string | null> {
    if (this.isMentor || !templateBlockId) return null;
    const assignment = (await this.first(
      "SELECT * FROM plan_assignments WHERE student_id = ? AND status = 'active' ORDER BY assigned_at DESC LIMIT 1",
      this.user.id,
    )) as unknown as PlanAssignment | null;
    if (!assignment) return null;
    const [raw, blocks, disciplines] = await Promise.all([
      this.loadRaw(assignment.id),
      this.all('SELECT id FROM plan_blocks WHERE assignment_id = ? AND template_block_id = ?', assignment.id, templateBlockId),
      this.disciplineVolumes(assignment),
    ]);
    const blockIds = new Set(blocks.map((b) => String(b.id)));
    if (blockIds.size === 0) return null;
    const stats = computeTaskStats(raw.tasks, raw.sessions);
    const seen = studentView(raw.weeks, raw.tasks, raw.sessions);
    const queued = queuedInPlan(seen.tasks, stats, Number(assignment.open_blocks ?? 0), mixOf({ assignment, disciplines, ...raw }));
    const weekNumber = new Map(seen.weeks.map((w) => [w.id, w.number]));
    const task = seen.tasks
      .filter(
        (t) =>
          // Com a aba Questões ligada, vale para todo bloco; desligada, só para os marcados.
          (STUDENT_QUESTIONS_ENABLED || t.question_bank) &&
          t.block_id !== null &&
          blockIds.has(t.block_id) &&
          !queued.has(t.id) &&
          // Preenche o bloco até a meta de questões (com uma sessão ele já conta como concluído).
          (stats.get(t.id)?.done ?? 0) < t.question_target,
      )
      .sort((a, b) => (weekNumber.get(a.week_id) ?? 0) - (weekNumber.get(b.week_id) ?? 0) || a.position - b.position)[0];
    if (!task) return null;
    const countedId = task.replaces_task_id ?? task.id;
    const before = await this.taskDone(countedId);
    const today = this.today();
    const ok = correct ? 1 : 0;
    const existing = raw.sessions.find(
      (s) => s.task_id === task.id && s.session_date === today && Number(s.from_question_bank) === 1,
    );
    let sessionId: string;
    if (existing) {
      sessionId = existing.id;
      await this.db
        .prepare('UPDATE plan_sessions SET correct = correct + ?, wrong = wrong + ?, resolved = resolved + 1 WHERE id = ?')
        .bind(ok, 1 - ok, sessionId)
        .run();
    } else {
      sessionId = newId();
      await this.db
        .prepare(
          `INSERT INTO plan_sessions (id, task_id, student_id, session_date, correct, wrong, blank, resolved, notes, created_at,
             logged_by_mentor, from_question_bank)
           VALUES (?, ?, ?, ?, ?, ?, 0, 1, NULL, ?, 0, 1)`,
        )
        .bind(sessionId, task.id, this.user.id, today, ok, 1 - ok, nowIso())
        .run();
    }
    await this.notifyCompletion(countedId, before, before + 1);
    return sessionId;
  }

  /** Desfaz uma resposta do banco na sessão automática (a sessão some quando fica vazia). */
  async removeBankAnswer(sessionId: string, correct: boolean): Promise<void> {
    const ok = correct ? 1 : 0;
    await this.db.batch([
      this.db
        .prepare(
          `UPDATE plan_sessions SET correct = MAX(0, correct - ?), wrong = MAX(0, wrong - ?), resolved = MAX(0, resolved - 1)
           WHERE id = ? AND student_id = ? AND from_question_bank = 1`,
        )
        .bind(ok, 1 - ok, sessionId, this.user.id),
      this.db
        .prepare('DELETE FROM plan_sessions WHERE id = ? AND student_id = ? AND from_question_bank = 1 AND resolved = 0')
        .bind(sessionId, this.user.id),
    ]);
  }

  /**
   * Avisa o mentor (sininho) quando a sessão fez a tarefa atingir a meta de questões e, se for a
   * última tarefa-base, da meta inteira. Sessão só de teoria ou videoaula conclui o bloco sem questões,
   * então avisa na hora (o aviso não se repete: UNIQUE (kind, ref_id)).
   */
  private async notifyCompletion(taskId: string, before: number, after: number, withoutQuestions = false) {
    const task = await this.loadTask(taskId);
    if (!withoutQuestions && (after < task.question_target || (before > 0 && before >= task.question_target))) return;
    const raw = await this.loadRaw(task.assignment_id);
    const stats = computeTaskStats(raw.tasks, raw.sessions);
    const st = stats.get(task.id);
    const block = task.block_id ? await this.first('SELECT topic FROM plan_blocks WHERE id = ?', task.block_id) : null;
    const title = task.discipline_name || task.title || 'Atividade';
    const topic = block ? String(block.topic) : task.title;
    await addNotification(this.db, {
      kind: 'task_done',
      task_kind: task.kind,
      student_id: task.student_id,
      assignment_id: task.assignment_id,
      ref_id: task.id,
      title,
      detail: topic && topic !== title ? topic : null,
      resolved: st?.done ?? 0,
      correct: st?.correct ?? 0,
    });
    if (task.kind !== 'base') return;
    const week = raw.weeks.find((w) => w.id === task.week_id);
    if (!week) return;
    const summary = summarizeWeek(week, raw.tasks, stats);
    if (!summary.allBaseComplete) return;
    await addNotification(this.db, {
      kind: 'week_done',
      student_id: task.student_id,
      assignment_id: task.assignment_id,
      ref_id: week.id,
      title: `Meta ${week.number}`,
      resolved: summary.resolved,
      correct: summary.correct,
    });
  }

  async setEssaySubmitted(weekId: unknown, submitted: unknown, notes?: unknown, extra?: unknown): Promise<void> {
    const week = await this.loadWeek(weekId, { write: true });
    const { minutes, date: day } = (extra && typeof extra === 'object' ? extra : {}) as { minutes?: unknown; date?: unknown };
    let at = week.essay_submitted_at ?? nowIso();
    if (day) {
      const chosen = date(day, 'data da redação');
      if (chosen > this.today()) throw new HttpError(400, 'A data da redação não pode ser no futuro.');
      // Mantém a hora quando o dia não muda; em outro dia, grava o meio-dia de Maceió.
      if (chosen !== todayInZone(PLAN_TIMEZONE, new Date(at))) at = `${chosen}T15:00:00.000Z`;
    }
    const spent = minutes === undefined ? (week.essay_minutes ?? null) : optionalMinutes(minutes);
    await this.db
      .prepare('UPDATE plan_weeks SET essay_submitted_at = ?, essay_minutes = ?, essay_notes = ? WHERE id = ?')
      .bind(
        submitted === true ? at : null,
        submitted === true ? spent : null,
        notes === undefined ? week.essay_notes : text(notes, 'observações', { optional: true, max: 1000 }),
        week.id,
      )
      .run();
  }
}
