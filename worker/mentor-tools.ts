// Ferramentas para agilizar o mentor (pedido do Pedro): liberar o que está pronto de uma vez, cadernos
// no modelo, fila "Precisa de você", alertas de aluno parado ou com acerto baixo no sininho e resumo
// semanal (com comentário sugerido pela IA). Tudo só do mentor.
import {
  IDLE_ALERT_DAYS,
  LOW_ACCURACY_MIN_QUESTIONS,
  LOW_ACCURACY_WINDOW_DAYS,
  inboxItems,
  inboxWeight,
  readyToRelease,
  suggestReviews,
  type InboxStudent,
  type MentorInbox,
  type StudentSignal,
  type StudyHoursData,
  type WeeklySummaryData,
} from '../src/lib/mentor-tools';
import {
  PLAN_TIMEZONE,
  computeTaskStats,
  daysBetween,
  isTaskComplete,
  releaseBacklog,
  studentVisibleWeeks,
  summarizeWeek,
  todayInZone,
} from '../src/lib/plan-calc';
import type { PlanBlock, PlanSession } from '../src/lib/plan-types';
import type { ResourceLink } from '../src/types/database';
import { DEFAULT_AI_MODEL, type AiBinding } from './ai';
import type { AuthUser } from './auth';
import { nowIso, type Db, type DbStatement } from './db';
import { HttpError } from './http';
import { addNotification } from './notifications';
import { OTHER_TIME_SQL } from './study-time';
import { mapTask, mapWeek, parseLinks, studentView } from './plans';

export const MENTOR_TOOLS_RPC_METHODS = [
  'releaseReady',
  'mentorInbox',
  'templateCadernos',
  'setTemplateBlockLinks',
  'pullTemplateCadernos',
  'weeklySummary',
  'weeklySummaryComment',
  'studyHours',
] as const;
export type MentorToolsRpcMethod = (typeof MENTOR_TOOLS_RPC_METHODS)[number];

type Row = Record<string, unknown>;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_LINKS = 20;

function shiftDate(day: string, offset: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

/** Segunda-feira da semana do dia (para o alerta de acerto baixo não repetir na mesma semana). */
function mondayOf(day: string): string {
  const weekday = (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
  return shiftDate(day, -weekday);
}

/**
 * Sinais de cada aluno com plano ativo: último dia com registro (sessão, registro avulso, banco de
 * questões ou flashcard), dias parado e matérias abaixo do limite de acerto nos últimos 14 dias.
 */
export async function studentSignals(db: Db, today = todayInZone(PLAN_TIMEZONE)): Promise<StudentSignal[]> {
  const all = async (sql: string, ...binds: unknown[]) => (await db.prepare(sql).bind(...binds).all<Row>()).results ?? [];
  const since = shiftDate(today, -(LOW_ACCURACY_WINDOW_DAYS - 1));
  const [students, last, low] = await Promise.all([
    all(
      `SELECT a.id AS assignment_id, a.student_id, a.assigned_at, u.full_name,
         COALESCE(sp.low_accuracy_threshold, 65) AS threshold
       FROM plan_assignments a JOIN users u ON u.id = a.student_id
       LEFT JOIN student_plans sp ON sp.student_id = a.student_id
       WHERE a.status = 'active' ORDER BY u.full_name`,
    ),
    // Horário de Maceió (UTC-3, sem horário de verão) nas datas gravadas em UTC.
    all(
      `SELECT student_id, MAX(d) AS last FROM (
         SELECT student_id, session_date AS d FROM plan_sessions
         UNION ALL SELECT student_id, logged_date FROM study_logs
         UNION ALL SELECT user_id, date(created_at, '-3 hours') FROM question_answers
         UNION ALL SELECT student_id, date(reviewed_at, '-3 hours') FROM flashcard_reviews
       ) WHERE d <= ? GROUP BY student_id`,
      today,
    ),
    all(
      `SELECT a.student_id, t.discipline_name AS discipline, SUM(s.resolved) AS resolved, SUM(s.correct) AS correct
       FROM plan_sessions s JOIN plan_tasks t ON t.id = s.task_id
       JOIN plan_assignments a ON a.id = t.assignment_id AND a.status = 'active'
       WHERE s.session_date >= ? AND s.session_date <= ? AND t.discipline_name IS NOT NULL
       GROUP BY a.student_id, t.discipline_name`,
      since,
      today,
    ),
  ]);
  const lastOf = new Map(last.map((r) => [String(r.student_id), r.last ? String(r.last) : null]));
  return students.map((s) => {
    const id = String(s.student_id);
    const lastActivity = lastOf.get(id) ?? null;
    const from = lastActivity ?? String(s.assigned_at).slice(0, 10);
    const threshold = Number(s.threshold);
    return {
      student_id: id,
      student_name: String(s.full_name),
      assignment_id: String(s.assignment_id),
      last_activity: lastActivity,
      idle_days: Math.max(0, daysBetween(from, today)),
      threshold,
      low: low
        .filter((r) => String(r.student_id) === id)
        .map((r) => ({ discipline: String(r.discipline), resolved: Number(r.resolved), correct: Number(r.correct) }))
        .filter((r) => r.resolved >= LOW_ACCURACY_MIN_QUESTIONS && (r.correct / r.resolved) * 100 < threshold)
        .sort((a, b) => a.correct / a.resolved - b.correct / b.resolved),
    };
  });
}

/**
 * Grava no sininho os alertas de aluno parado (um por período parado) e de acerto baixo numa matéria
 * (um por matéria e semana). Roda quando o mentor abre/atualiza os avisos; o UNIQUE não deixa repetir.
 */
export async function syncStudentAlerts(db: Db, today = todayInZone(PLAN_TIMEZONE)): Promise<void> {
  const signals = await studentSignals(db, today);
  const monday = mondayOf(today);
  for (const s of signals) {
    if (s.idle_days >= IDLE_ALERT_DAYS) {
      const from = s.last_activity ?? 'nunca';
      await addNotification(db, {
        kind: 'student_idle',
        student_id: s.student_id,
        assignment_id: s.assignment_id,
        ref_id: `idle:${s.student_id}:${from}`,
        title: `${s.idle_days} dias sem registrar`,
        detail: s.last_activity
          ? `Último registro em ${s.last_activity.slice(8, 10)}/${s.last_activity.slice(5, 7)}`
          : 'Nenhum registro desde que recebeu o plano',
        resolved: 0,
        correct: 0,
      });
    }
    for (const d of s.low) {
      await addNotification(db, {
        kind: 'low_accuracy',
        student_id: s.student_id,
        assignment_id: s.assignment_id,
        ref_id: `low:${s.student_id}:${d.discipline}:${monday}`,
        title: d.discipline,
        detail: `Abaixo de ${s.threshold}% nos últimos ${LOW_ACCURACY_WINDOW_DAYS} dias`,
        resolved: d.resolved,
        correct: d.correct,
      });
    }
  }
}

export class MentorToolsService {
  private readonly db: Db;
  private readonly user: AuthUser;
  private readonly ai: { ai?: AiBinding; model?: string; limit?: () => Promise<void> };

  constructor(db: Db, user: AuthUser, ai: { ai?: AiBinding; model?: string; limit?: () => Promise<void> } = {}) {
    this.db = db;
    this.user = user;
    this.ai = ai;
  }

  private requireMentor() {
    if (this.user.role !== 'mentor') throw new HttpError(403, 'Apenas o mentor pode fazer isso.');
  }

  private async all(sql: string, ...binds: unknown[]): Promise<Row[]> {
    return (await this.db.prepare(sql).bind(...binds).all<Row>()).results ?? [];
  }

  private first(sql: string, ...binds: unknown[]): Promise<Row | null> {
    return this.db.prepare(sql).bind(...binds).first<Row>();
  }

  /** Planos ativos com tudo o que os cálculos precisam (metas, tarefas, sessões e blocos). */
  private async activePlans(assignmentId?: string) {
    const filter = assignmentId ? 'AND a.id = ?' : '';
    const binds = assignmentId ? [assignmentId] : [];
    const [assignments, weeks, tasks, sessions, blocks] = await Promise.all([
      this.all(
        `SELECT a.id, a.name, a.student_id, u.full_name FROM plan_assignments a JOIN users u ON u.id = a.student_id
         WHERE a.status = 'active' ${filter} ORDER BY u.full_name, a.assigned_at`,
        ...binds,
      ),
      this.all(`SELECT w.* FROM plan_weeks w JOIN plan_assignments a ON a.id = w.assignment_id WHERE a.status = 'active' ${filter} ORDER BY w.number`, ...binds),
      this.all(
        `SELECT t.* FROM plan_tasks t JOIN plan_assignments a ON a.id = t.assignment_id WHERE a.status = 'active' ${filter}
         ORDER BY t.position, t.created_at`,
        ...binds,
      ),
      this.all(
        `SELECT s.* FROM plan_sessions s JOIN plan_tasks t ON t.id = s.task_id
         JOIN plan_assignments a ON a.id = t.assignment_id WHERE a.status = 'active' ${filter}
         ORDER BY s.session_date, s.created_at`,
        ...binds,
      ),
      this.all(`SELECT b.* FROM plan_blocks b JOIN plan_assignments a ON a.id = b.assignment_id WHERE a.status = 'active' ${filter}`, ...binds),
    ]);
    const mappedTasks = tasks.map(mapTask);
    const taskAssignment = new Map(mappedTasks.map((t) => [t.id, t.assignment_id]));
    return assignments.map((a) => {
      const id = String(a.id);
      return {
        assignment_id: id,
        plan_name: String(a.name),
        student_id: String(a.student_id),
        student_name: String(a.full_name),
        weeks: weeks.filter((w) => w.assignment_id === id).map(mapWeek),
        tasks: mappedTasks.filter((t) => t.assignment_id === id),
        sessions: (sessions as unknown as PlanSession[]).filter((s) => taskAssignment.get(s.task_id) === id),
        blocks: blocks.filter((b) => b.assignment_id === id) as unknown as PlanBlock[],
      };
    });
  }

  // ---- 1. Liberar tudo de uma vez ---------------------------------------

  /**
   * Libera, de uma vez, os blocos ocultos que já têm caderno (meta atual e próximas de cada aluno) e as
   * metas fechadas que ganham bloco com isso. Sem `assignmentId`, vale para todos os alunos.
   * Bloco sem caderno fica de fora e volta na lista `waiting`.
   */
  async releaseReady(assignmentId?: unknown) {
    this.requireMentor();
    if (assignmentId !== undefined && assignmentId !== null && typeof assignmentId !== 'string') {
      throw new HttpError(400, 'Plano inválido.');
    }
    const plans = await this.activePlans(typeof assignmentId === 'string' ? assignmentId : undefined);
    const now = nowIso();
    const stmts: DbStatement[] = [];
    let tasks = 0;
    let weeks = 0;
    let students = 0;
    const waiting: { student_id: string; student_name: string; items: ReturnType<typeof readyToRelease>['waiting'] }[] = [];
    for (const p of plans) {
      const ready = readyToRelease(releaseBacklog(p.weeks, p.tasks, p.sessions, p.blocks));
      if (ready.taskIds.length > 0) students += 1;
      tasks += ready.taskIds.length;
      weeks += ready.weekIds.length;
      for (const id of ready.taskIds) {
        stmts.push(this.db.prepare('UPDATE plan_tasks SET released = 1, updated_at = ? WHERE id = ?').bind(now, id));
      }
      for (const id of ready.weekIds) stmts.push(this.db.prepare('UPDATE plan_weeks SET released = 1 WHERE id = ?').bind(id));
      if (ready.waiting.length > 0) waiting.push({ student_id: p.student_id, student_name: p.student_name, items: ready.waiting });
    }
    if (stmts.length > 0) await this.db.batch(stmts);
    return { tasks, weeks, students, waiting };
  }

  // ---- 3. Fila "Precisa de você" ----------------------------------------

  async mentorInbox(): Promise<MentorInbox> {
    this.requireMentor();
    const today = todayInZone(PLAN_TIMEZONE);
    const [plans, signals, unread] = await Promise.all([
      this.activePlans(),
      studentSignals(this.db, today),
      this.all('SELECT student_id, COUNT(*) AS n FROM mentor_notifications WHERE read_at IS NULL GROUP BY student_id'),
    ]);
    const signalOf = new Map(signals.map((s) => [s.assignment_id, s]));
    const unreadOf = new Map(unread.map((r) => [String(r.student_id), Number(r.n)]));
    const students: InboxStudent[] = [];
    let ok = 0;
    for (const p of plans) {
      const signal = signalOf.get(p.assignment_id);
      const items = inboxItems({
        backlog: releaseBacklog(p.weeks, p.tasks, p.sessions, p.blocks),
        signal,
        reviews: suggestReviews(p, signal?.threshold ?? 65, today).length,
        unread: unreadOf.get(p.student_id) ?? 0,
      });
      if (items.length === 0) {
        ok += 1;
        continue;
      }
      students.push({
        student_id: p.student_id,
        student_name: p.student_name,
        assignment_id: p.assignment_id,
        plan_name: p.plan_name,
        items,
      });
    }
    students.sort((a, b) => inboxWeight(b) - inboxWeight(a) || a.student_name.localeCompare(b.student_name, 'pt-BR'));
    return { students, ok };
  }

  // ---- 2. Cadernos no modelo -------------------------------------------

  /** Blocos do modelo com o caderno guardado e quantos planos ativos estão sem caderno em cada um. */
  async templateCadernos(templateId: unknown) {
    this.requireMentor();
    if (typeof templateId !== 'string' || !templateId) throw new HttpError(400, 'Modelo inválido.');
    const template = await this.first('SELECT id, name FROM plan_templates WHERE id = ?', templateId);
    if (!template) throw new HttpError(404, 'Modelo não encontrado.');
    const [blocks, missing, plans] = await Promise.all([
      this.all(
        `SELECT b.id, b.topic, b.position, d.id AS discipline_id, d.name AS discipline_name, d.position AS discipline_position,
           m.links, m.updated_at
         FROM plan_template_blocks b JOIN plan_template_disciplines d ON d.id = b.discipline_id
         LEFT JOIN plan_template_block_links m ON m.template_block_id = b.id
         WHERE d.template_id = ? ORDER BY d.position, b.position`,
        templateId,
      ),
      // Planos ativos deste modelo com alguma tarefa-base do bloco ainda sem caderno (e sem sessão).
      this.all(
        `SELECT pb.template_block_id, COUNT(DISTINCT pb.assignment_id) AS n FROM plan_blocks pb
         JOIN plan_assignments a ON a.id = pb.assignment_id AND a.status = 'active' AND a.template_id = ?
         JOIN plan_tasks t ON t.block_id = pb.id AND t.kind = 'base'
         WHERE COALESCE(t.links, '[]') IN ('[]', '') AND COALESCE(t.question_bank, 0) = 0 AND t.ignored = 0
           AND NOT EXISTS (SELECT 1 FROM plan_sessions s WHERE s.task_id = t.id)
         GROUP BY pb.template_block_id`,
        templateId,
      ),
      this.first("SELECT COUNT(*) AS n FROM plan_assignments WHERE status = 'active' AND template_id = ?", templateId),
    ]);
    const missingOf = new Map(missing.map((r) => [String(r.template_block_id), Number(r.n)]));
    const disciplines: {
      id: string;
      name: string;
      blocks: { id: string; topic: string; links: ResourceLink[]; plans_missing: number }[];
    }[] = [];
    for (const b of blocks) {
      let d = disciplines.find((x) => x.id === b.discipline_id);
      if (!d) {
        d = { id: String(b.discipline_id), name: String(b.discipline_name), blocks: [] };
        disciplines.push(d);
      }
      d.blocks.push({
        id: String(b.id),
        topic: String(b.topic),
        links: parseLinks(b.links),
        plans_missing: missingOf.get(String(b.id)) ?? 0,
      });
    }
    return { template_id: String(template.id), name: String(template.name), active_plans: Number(plans?.n ?? 0), disciplines };
  }

  /**
   * Guarda o caderno de um bloco do modelo (lista vazia apaga). Com `applyToActive`, também põe nos
   * planos ativos as tarefas-base desse bloco que estão sem caderno e sem sessão. Plano novo já nasce com ele.
   */
  async setTemplateBlockLinks(templateBlockId: unknown, links: unknown, applyToActive: unknown = false) {
    this.requireMentor();
    if (typeof templateBlockId !== 'string' || !templateBlockId) throw new HttpError(400, 'Bloco inválido.');
    const block = await this.first('SELECT id FROM plan_template_blocks WHERE id = ?', templateBlockId);
    if (!block) throw new HttpError(404, 'Bloco do modelo não encontrado.');
    if (!Array.isArray(links)) throw new HttpError(400, 'Lista de cadernos inválida.');
    const clean = parseLinks(links);
    if (clean.length > MAX_LINKS) throw new HttpError(400, `Use no máximo ${MAX_LINKS} cadernos por bloco.`);
    const now = nowIso();
    if (clean.length === 0) {
      await this.db.prepare('DELETE FROM plan_template_block_links WHERE template_block_id = ?').bind(templateBlockId).run();
      return { filled: 0 };
    }
    const json = JSON.stringify(clean);
    await this.db
      .prepare(
        `INSERT INTO plan_template_block_links (template_block_id, links, updated_by, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (template_block_id) DO UPDATE SET links = excluded.links, updated_by = excluded.updated_by,
           updated_at = excluded.updated_at`,
      )
      .bind(templateBlockId, json, this.user.id, now)
      .run();
    if (applyToActive !== true) return { filled: 0 };
    const result = await this.db
      .prepare(
        `UPDATE plan_tasks SET links = ?, updated_at = ?
         WHERE kind = 'base' AND COALESCE(links, '[]') IN ('[]', '') AND COALESCE(question_bank, 0) = 0
           AND NOT EXISTS (SELECT 1 FROM plan_sessions s WHERE s.task_id = plan_tasks.id)
           AND block_id IN (
             SELECT pb.id FROM plan_blocks pb JOIN plan_assignments a ON a.id = pb.assignment_id
             WHERE a.status = 'active' AND pb.template_block_id = ?)`,
      )
      .bind(json, now, templateBlockId)
      .run();
    return { filled: changes(result) };
  }

  /**
   * Preenche o caderno dos blocos do modelo que ainda não têm, com o caderno mais recente usado nesse
   * bloco nos planos dos alunos. Não mexe nos blocos que já têm caderno no modelo.
   */
  async pullTemplateCadernos(templateId: unknown) {
    this.requireMentor();
    if (typeof templateId !== 'string' || !templateId) throw new HttpError(400, 'Modelo inválido.');
    const latest = `(SELECT t.links FROM plan_tasks t JOIN plan_blocks pb ON pb.id = t.block_id
        WHERE pb.template_block_id = b.id AND t.kind = 'base' AND COALESCE(t.links, '[]') NOT IN ('[]', '')
        ORDER BY t.updated_at DESC, t.id LIMIT 1)`;
    const result = await this.db
      .prepare(
        `INSERT INTO plan_template_block_links (template_block_id, links, updated_by, updated_at)
         SELECT b.id, ${latest}, ?, ? FROM plan_template_blocks b
         JOIN plan_template_disciplines d ON d.id = b.discipline_id
         WHERE d.template_id = ? AND ${latest} IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM plan_template_block_links m WHERE m.template_block_id = b.id)`,
      )
      .bind(this.user.id, nowIso(), templateId)
      .run();
    return { filled: changes(result) };
  }

  // ---- 5. Resumo semanal -----------------------------------------------

  async weeklySummary(studentId: unknown, start: unknown, end: unknown): Promise<WeeklySummaryData> {
    this.requireMentor();
    if (typeof studentId !== 'string' || !studentId) throw new HttpError(400, 'Aluno inválido.');
    if (typeof start !== 'string' || typeof end !== 'string' || !DATE.test(start) || !DATE.test(end) || end < start) {
      throw new HttpError(400, 'Período inválido.');
    }
    if (daysBetween(start, end) > 31) throw new HttpError(400, 'Use um período de até 31 dias.');
    const student = await this.first("SELECT id, full_name FROM users WHERE id = ? AND role = 'student'", studentId);
    if (!student) throw new HttpError(404, 'Aluno não encontrado.');

    const [otherTime, sessions, logs, bank, cards, days] = await Promise.all([
      // Tempo de simulado, redação e flashcards.
      this.first(`SELECT SUM(minutes) AS n FROM (${OTHER_TIME_SQL}) WHERE student_id = ? AND day BETWEEN ? AND ?`, studentId, start, end),
      this.all(
        `SELECT COALESCE(t.discipline_name, pb.discipline_name, 'Revisões e complementos') AS name,
           SUM(s.resolved) AS resolved, SUM(s.correct) AS correct, SUM(COALESCE(s.duration_minutes, 0)) AS minutes
         FROM plan_sessions s JOIN plan_tasks t ON t.id = s.task_id
         LEFT JOIN plan_blocks pb ON pb.id = t.block_id
         WHERE s.student_id = ? AND s.session_date BETWEEN ? AND ?
         GROUP BY 1`,
        studentId,
        start,
        end,
      ),
      this.all(
        `SELECT COALESCE(sub.name, 'Registros avulsos') AS name, SUM(l.total_questions) AS resolved,
           SUM(l.total_questions - l.wrong_questions - l.blank_questions) AS correct
         FROM study_logs l LEFT JOIN topics tp ON tp.id = l.topic_id LEFT JOIN subjects sub ON sub.id = tp.subject_id
         WHERE l.student_id = ? AND l.logged_date BETWEEN ? AND ? GROUP BY 1`,
        studentId,
        start,
        end,
      ),
      // Respostas no banco que não entraram numa sessão do plano (as outras já estão nas sessões).
      this.all(
        `SELECT COALESCE(d.name, 'Banco de questões') AS name, COUNT(*) AS resolved, SUM(qa.correct) AS correct
         FROM question_answers qa JOIN questions q ON q.id = qa.question_id JOIN question_laws l ON l.id = q.law_id
         LEFT JOIN plan_template_disciplines d ON d.id = l.discipline_id
         WHERE qa.user_id = ? AND qa.session_id IS NULL AND date(qa.created_at, '-3 hours') BETWEEN ? AND ?
         GROUP BY 1`,
        studentId,
        start,
        end,
      ),
      this.first(
        `SELECT COUNT(*) AS n FROM flashcard_reviews WHERE student_id = ? AND date(reviewed_at, '-3 hours') BETWEEN ? AND ?`,
        studentId,
        start,
        end,
      ),
      this.first(
        `SELECT COUNT(DISTINCT d) AS n FROM (
           SELECT session_date AS d FROM plan_sessions WHERE student_id = ?
           UNION ALL SELECT day FROM (${OTHER_TIME_SQL}) WHERE student_id = ?
           UNION ALL SELECT logged_date FROM study_logs WHERE student_id = ?
           UNION ALL SELECT date(created_at, '-3 hours') FROM question_answers WHERE user_id = ?
           UNION ALL SELECT date(reviewed_at, '-3 hours') FROM flashcard_reviews WHERE student_id = ?
         ) WHERE d BETWEEN ? AND ?`,
        studentId,
        studentId,
        studentId,
        studentId,
        studentId,
        start,
        end,
      ),
    ]);

    const byName = new Map<string, { name: string; resolved: number; correct: number }>();
    let minutes = Number(otherTime?.n ?? 0);
    for (const r of [...sessions, ...logs, ...bank]) {
      const name = String(r.name);
      const cur = byName.get(name) ?? { name, resolved: 0, correct: 0 };
      cur.resolved += Number(r.resolved ?? 0);
      cur.correct += Number(r.correct ?? 0);
      byName.set(name, cur);
      minutes += Number(r.minutes ?? 0);
    }
    const disciplines = [...byName.values()];

    // Plano ativo: blocos concluídos no período e a meta atual (a última que o aluno vê).
    let blocksDone = 0;
    let week: WeeklySummaryData['week'] = null;
    const active = await this.first("SELECT id FROM plan_assignments WHERE student_id = ? AND status = 'active'", studentId);
    if (active) {
      const [plan] = await this.activePlans(String(active.id));
      if (plan) {
        const stats = computeTaskStats(plan.tasks, plan.sessions);
        blocksDone = plan.tasks.filter((t) => {
          const on = stats.get(t.id)?.completedOn;
          return t.kind === 'base' && on !== null && on !== undefined && on >= start && on <= end;
        }).length;
        const visible = studentVisibleWeeks(plan.weeks, plan.tasks, plan.sessions);
        const current = visible[visible.length - 1];
        if (current) {
          const seen = studentView(plan.weeks, plan.tasks, plan.sessions).tasks;
          const summary = summarizeWeek(current, seen, stats);
          const base = seen.filter((t) => t.week_id === current.id && t.kind === 'base');
          week = {
            number: current.number,
            progress: summary.progress,
            blocks_done: base.filter((t) => isTaskComplete(t, stats.get(t.id))).length,
            blocks_total: base.length,
          };
        }
      }
    }

    return {
      student_name: String(student.full_name),
      start,
      end,
      resolved: disciplines.reduce((n, d) => n + d.resolved, 0),
      correct: disciplines.reduce((n, d) => n + d.correct, 0),
      minutes,
      active_days: Number(days?.n ?? 0),
      flashcards: Number(cards?.n ?? 0),
      disciplines,
      blocks_done: blocksDone,
      week,
    };
  }

  // ---- Horas estudadas por dia ------------------------------------------

  /**
   * Tempo informado nas sessões, por aluno e dia, em todos os planos dele. Entram os alunos com plano
   * ativo e os que têm registro no período. Dia com estudo e sem nenhum tempo informado (sessão sem
   * tempo, registro avulso, banco de questões ou flashcard) volta com `minutes` 0.
   */
  async studyHours(start: unknown, end: unknown): Promise<StudyHoursData> {
    this.requireMentor();
    if (typeof start !== 'string' || typeof end !== 'string' || !DATE.test(start) || !DATE.test(end) || end < start) {
      throw new HttpError(400, 'Período inválido.');
    }
    if (daysBetween(start, end) > 31) throw new HttpError(400, 'Use um período de até 31 dias.');
    const [students, days] = await Promise.all([
      this.all(
        `SELECT u.id, u.full_name,
           EXISTS (SELECT 1 FROM plan_assignments a WHERE a.student_id = u.id AND a.status = 'active') AS active
         FROM users u WHERE u.role = 'student'`,
      ),
      // Horário de Maceió (UTC-3, sem horário de verão) nas datas gravadas em UTC.
      this.all(
        `SELECT student_id, d, SUM(minutes) AS minutes FROM (
           SELECT student_id, session_date AS d, COALESCE(duration_minutes, 0) AS minutes FROM plan_sessions
           UNION ALL SELECT student_id, day, minutes FROM (${OTHER_TIME_SQL})
           UNION ALL SELECT student_id, logged_date, 0 FROM study_logs
           UNION ALL SELECT user_id, date(created_at, '-3 hours'), 0 FROM question_answers
           UNION ALL SELECT student_id, date(reviewed_at, '-3 hours'), 0 FROM flashcard_reviews
         ) WHERE d BETWEEN ? AND ? GROUP BY student_id, d ORDER BY d`,
        start,
        end,
      ),
    ]);
    return {
      start,
      end,
      students: students
        .map((s) => {
          const own = days
            .filter((r) => r.student_id === s.id)
            .map((r) => ({ date: String(r.d), minutes: Number(r.minutes) }));
          return {
            student_id: String(s.id),
            student_name: String(s.full_name),
            active: Boolean(s.active),
            minutes: own.reduce((n, d) => n + d.minutes, 0),
            days: own,
          };
        })
        .filter((s) => s.active || s.days.length > 0)
        .map(({ active: _active, ...s }) => s)
        .sort((a, b) => a.student_name.localeCompare(b.student_name, 'pt-BR')),
    };
  }

  /** Comentário curto sugerido pela IA para o resumo (o mentor revisa antes de mandar). */
  async weeklySummaryComment(studentId: unknown, start: unknown, end: unknown): Promise<{ comment: string }> {
    this.requireMentor();
    const data = await this.weeklySummary(studentId, start, end);
    const { ai } = this.ai;
    if (!ai) throw new HttpError(501, 'Workers AI não está configurado neste Worker.');
    await this.ai.limit?.();
    const first = data.student_name.trim().split(/\s+/)[0] || 'aluno';
    const facts = {
      periodo: `${data.start} a ${data.end}`,
      questoes: data.resolved,
      acerto_percentual: data.resolved > 0 ? Math.round((data.correct / data.resolved) * 100) : null,
      minutos_de_estudo: data.minutes,
      dias_com_registro: data.active_days,
      flashcards: data.flashcards,
      blocos_concluidos: data.blocks_done,
      meta_atual: data.week ? { numero: data.week.number, progresso_percentual: Math.round(data.week.progress * 100) } : null,
      por_materia: data.disciplines
        .filter((d) => d.resolved > 0)
        .map((d) => ({ materia: d.name, questoes: d.resolved, acerto_percentual: Math.round((d.correct / d.resolved) * 100) })),
    };
    let output: unknown;
    try {
      output = await ai.run(this.ai.model || DEFAULT_AI_MODEL, {
        messages: [
          {
            role: 'system',
            content:
              'Você é mentor de alunos de concursos públicos no Brasil. Escreva um comentário curto (2 a 4 frases) para ' +
              'mandar ao aluno no WhatsApp sobre a semana dele, em português do Brasil, tom direto e encorajador. ' +
              'Cite um ponto forte e um ponto a melhorar, usando só os números informados (não invente nada). ' +
              'Sem saudação longa, sem emojis em excesso, sem markdown. Responda só com o comentário.',
          },
          { role: 'user', content: `Aluno: ${first}\nDados da semana (JSON): ${JSON.stringify(facts)}` },
        ],
        temperature: 0.5,
        max_tokens: 400,
      });
    } catch (err) {
      throw new HttpError(502, `Falha no Workers AI: ${err instanceof Error ? err.message.slice(0, 200) : 'erro desconhecido'}`);
    }
    const response = (output as { response?: unknown } | null)?.response ?? output;
    const comment = typeof response === 'string' ? response.trim() : '';
    if (!comment) throw new HttpError(502, 'A IA não devolveu um comentário. Tente de novo.');
    return { comment: comment.slice(0, 1500) };
  }
}

function changes(result: unknown): number {
  const r = result as { meta?: { changes?: number }; changes?: number | bigint } | null;
  return Number(r?.meta?.changes ?? r?.changes ?? 0);
}
