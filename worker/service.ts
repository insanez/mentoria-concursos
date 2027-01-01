import type {
  CreateActivityInput,
  CreateStudentInput,
  CreateStudyLogInput,
  CreateTopicInput,
  MentoriaDataset,
  UpdateActivityInput,
  UpdateStudyLogInput,
  UpdateTopicInput,
} from '../src/lib/api-types';
import type { ParsedSubjectBlock } from '../src/lib/domain';
import { normalizeRankSettings, type RankSettings } from '../src/lib/rank';
import type {
  Exam,
  Profile,
  ResourceLink,
  StudentPlan,
  StudentTopicProgress,
  StudyActivity,
  StudyLog,
  Subject,
  Topic,
} from '../src/types/database';
import { toProfile, type AuthUser } from './auth';
import { hashPassword } from './crypto';
import { createInvite, listInvites, revokeInvite, STUDENT_MIN_PASSWORD } from './invites';
import { newId, nowIso, type Db, type DbStatement } from './db';
import { HttpError } from './http';
import { photoIds } from './photos';
import { cardStudy, planStudy, studentEditalTopicIds } from './plans';

type Row = Record<string, unknown>;

// ---------------------------------------------------------------------------
// Conversão de linhas do SQLite (0/1, JSON em texto) para os tipos do app
// ---------------------------------------------------------------------------

function parseLinks(raw: unknown): ResourceLink[] {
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
    .filter((l) => l.url.length > 0);
}

const bool = (v: unknown) => v === 1 || v === true || v === '1';

const mapExam = (r: Row): Exam => ({ ...(r as unknown as Exam), is_active: bool(r.is_active) });
const mapTopic = (r: Row): Topic => ({ ...(r as unknown as Topic), links: parseLinks(r.links) });
const mapActivity = (r: Row): StudyActivity => ({
  ...(r as unknown as StudyActivity),
  links: parseLinks(r.links),
  is_completed: bool(r.is_completed),
  theory_marked_studied: bool(r.theory_marked_studied),
});
const mapLog = (r: Row): StudyLog => ({
  ...(r as unknown as StudyLog),
  marks_theory_done: bool(r.marks_theory_done),
});

// ---------------------------------------------------------------------------
// Validação de entradas
// ---------------------------------------------------------------------------

function str(value: unknown, field: string, { allowEmpty = false } = {}): string {
  if (typeof value !== 'string') throw new HttpError(400, `Campo inválido: ${field}.`);
  const v = value.trim();
  if (!allowEmpty && !v) throw new HttpError(400, `Informe ${field}.`);
  return v;
}

function optStr(value: unknown, field: string): string | null {
  if (value === null || value === undefined || value === '') return null;
  return str(value, field);
}

function int(value: unknown, field: string, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}): number {
  const n = typeof value === 'string' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max) {
    throw new HttpError(400, `Valor inválido: ${field}.`);
  }
  return n;
}

function optInt(value: unknown, field: string): number | null {
  if (value === null || value === undefined || value === '') return null;
  return int(value, field);
}

function dateKey(value: unknown, field: string): string | null {
  const v = optStr(value, field);
  if (v !== null && !/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    throw new HttpError(400, `Data inválida: ${field}.`);
  }
  return v;
}

function linksJson(value: unknown): string {
  return JSON.stringify(parseLinks(value ?? []));
}

function idList(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) {
    throw new HttpError(400, `Lista inválida: ${field}.`);
  }
  return value as string[];
}

/** Monta um UPDATE só com os campos permitidos que vieram no patch. */
function buildUpdate(
  db: Db,
  table: string,
  id: string,
  patch: Row,
  fields: Record<string, (v: unknown) => unknown>,
  { touchUpdatedAt = true } = {},
): DbStatement | null {
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const [key, convert] of Object.entries(fields)) {
    if (key in patch && patch[key] !== undefined) {
      sets.push(`${key} = ?`);
      values.push(convert(patch[key]));
    }
  }
  if (sets.length === 0) return null;
  if (touchUpdatedAt) {
    sets.push('updated_at = ?');
    values.push(nowIso());
  }
  return db
    .prepare(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`)
    .bind(...values, id);
}

const TOPIC_STATUSES = ['nao_iniciado', 'em_andamento', 'estudado'];
const ACTIVITY_TYPES = ['teoria', 'questoes', 'revisao', 'simulado'];
const GAMIFICATION_MODES = ['padrao', 'rank_status', 'sistema', 'trilha_ranks'];

function oneOf(list: string[], field: string) {
  return (v: unknown) => {
    if (typeof v !== 'string' || !list.includes(v)) {
      throw new HttpError(400, `Valor inválido: ${field}.`);
    }
    return v;
  };
}

// ---------------------------------------------------------------------------
// Serviço: mesmas regras de acesso que o RLS do Supabase aplicava
// ---------------------------------------------------------------------------

export class MentoriaService {
  private readonly db: Db;
  private readonly user: AuthUser;
  private readonly timeZone: string;

  constructor(db: Db, user: AuthUser, timeZone = 'America/Sao_Paulo') {
    this.db = db;
    this.user = user;
    this.timeZone = timeZone;
  }

  private get isMentor() {
    return this.user.role === 'mentor';
  }

  private requireMentor() {
    if (!this.isMentor) {
      throw new HttpError(403, 'Apenas o mentor pode fazer esta alteração.');
    }
  }

  private todayKey(): string {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: this.timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  }

  private async all(sql: string, ...binds: unknown[]): Promise<Row[]> {
    const { results } = await this.db.prepare(sql).bind(...binds).all<Row>();
    return results;
  }

  private async first(sql: string, ...binds: unknown[]): Promise<Row | null> {
    return this.db.prepare(sql).bind(...binds).first<Row>();
  }

  private async requireStudent(studentId: string): Promise<void> {
    const row = await this.first(
      "SELECT id FROM users WHERE id = ? AND role = 'student'",
      studentId,
    );
    if (!row) throw new HttpError(404, 'Aluno não encontrado.');
  }

  /** Aluno só mexe no que é dele; mentor em tudo. */
  private assertOwner(studentId: unknown) {
    if (!this.isMentor && studentId !== this.user.id) {
      throw new HttpError(403, 'Você só pode alterar os seus próprios registros.');
    }
  }

  // ---------------------------- leitura ----------------------------

  private async loadRankSettings(): Promise<RankSettings> {
    const row = await this.first('SELECT config FROM rank_settings WHERE id = 1');
    if (!row) return normalizeRankSettings(null);
    try {
      return normalizeRankSettings(JSON.parse(String(row.config)));
    } catch {
      return normalizeRankSettings(null);
    }
  }

  async updateRankSettings(raw: unknown): Promise<RankSettings> {
    this.requireMentor();
    let settings: RankSettings;
    try {
      settings = normalizeRankSettings(raw);
    } catch (err) {
      throw new HttpError(400, err instanceof Error ? err.message : 'Critérios inválidos.');
    }
    await this.db
      .prepare(
        `INSERT INTO rank_settings (id, config, updated_at) VALUES (1, ?, ?)
         ON CONFLICT (id) DO UPDATE SET config = excluded.config, updated_at = excluded.updated_at`,
      )
      .bind(JSON.stringify(settings), nowIso())
      .run();
    return settings;
  }

  async fetchAllData(): Promise<MentoriaDataset> {
    const rankSettings = await this.loadRankSettings();
    if (this.isMentor) {
      const [students, plans, progress, exams, subjects, topics, activities, logs] =
        await Promise.all([
          this.all("SELECT id, role, full_name, email, created_at FROM users WHERE role = 'student' ORDER BY created_at, id"),
          this.all('SELECT * FROM student_plans'),
          this.all('SELECT * FROM student_topic_progress'),
          this.all('SELECT * FROM exams ORDER BY created_at, id'),
          this.all('SELECT * FROM subjects ORDER BY sort_order, created_at, id'),
          this.all('SELECT * FROM topics ORDER BY sort_order, created_at, id'),
          this.all('SELECT * FROM study_activities ORDER BY sort_order, created_at, id'),
          this.all('SELECT * FROM study_logs ORDER BY logged_date DESC, created_at DESC, id DESC'),
        ]);
      return {
        students: students as unknown as Profile[],
        plans: plans as unknown as StudentPlan[],
        topicProgress: progress as unknown as StudentTopicProgress[],
        exams: exams.map(mapExam),
        subjects: subjects as unknown as Subject[],
        topics: topics.map(mapTopic),
        activities: activities.map(mapActivity),
        logs: logs.map(mapLog),
        rankSettings,
        planStudy: { ...(await planStudy(this.db, null)), ...(await cardStudy(this.db, null)) },
        photos: await photoIds(this.db, null),
      };
    }

    // Aluno: só o próprio perfil, plano, progresso, metas, registros e o edital
    // do concurso ao qual está vinculado.
    const me = this.user.id;
    const examFilter = 'SELECT exam_id FROM student_plans WHERE student_id = ?';
    const [plans, progress, exams, subjects, topics, activities, logs] =
      await Promise.all([
        this.all('SELECT * FROM student_plans WHERE student_id = ?', me),
        this.all('SELECT * FROM student_topic_progress WHERE student_id = ?', me),
        this.all(`SELECT * FROM exams WHERE id IN (${examFilter}) ORDER BY created_at, id`, me),
        this.all(`SELECT * FROM subjects WHERE exam_id IN (${examFilter}) ORDER BY sort_order, created_at, id`, me),
        this.all(
          `SELECT t.* FROM topics t JOIN subjects s ON s.id = t.subject_id
           WHERE s.exam_id IN (${examFilter}) ORDER BY t.sort_order, t.created_at, t.id`,
          me,
        ),
        this.all('SELECT * FROM study_activities WHERE student_id = ? ORDER BY sort_order, created_at, id', me),
        this.all('SELECT * FROM study_logs WHERE student_id = ? ORDER BY logged_date DESC, created_at DESC, id DESC', me),
      ]);
    // Assuntos que vieram do plano ('edital:...') só aparecem quando o mentor já liberou a tarefa
    // com caderno para este aluno; disciplina do plano sem nenhum assunto visível também some.
    const fromPlan = (row: { id?: unknown }) => String(row.id).startsWith('edital:');
    const allowed = topics.some(fromPlan) ? await studentEditalTopicIds(this.db, me) : new Set<string>();
    const visibleTopics = topics.filter((t) => !fromPlan(t) || allowed.has(String(t.id)));
    const subjectsWithTopics = new Set(visibleTopics.map((t) => String(t.subject_id)));
    const visibleSubjects = subjects.filter((s) => !fromPlan(s) || subjectsWithTopics.has(String(s.id)));
    return {
      students: [toProfile(this.user)],
      plans: plans as unknown as StudentPlan[],
      topicProgress: progress as unknown as StudentTopicProgress[],
      exams: exams.map(mapExam),
      subjects: visibleSubjects as unknown as Subject[],
      topics: visibleTopics.map(mapTopic),
      activities: activities.map(mapActivity),
      logs: logs.map(mapLog),
      rankSettings,
      planStudy: { ...(await planStudy(this.db, me)), ...(await cardStudy(this.db, me)) },
      photos: await photoIds(this.db, me),
    };
  }

  // ---------------------------- alunos e planos ----------------------------

  async createStudent(input: CreateStudentInput): Promise<Profile> {
    this.requireMentor();
    const fullName = str(input?.fullName, 'o nome');
    const email = str(input?.email, 'o e-mail').toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new HttpError(400, 'Informe um e-mail válido.');
    }
    const password = typeof input?.password === 'string' ? input.password : '';
    if (password.length < STUDENT_MIN_PASSWORD) {
      throw new HttpError(400, `A senha precisa ter ao menos ${STUDENT_MIN_PASSWORD} caracteres.`);
    }
    const examId = optStr(input?.examId, 'o concurso');

    const existing = await this.first('SELECT id FROM users WHERE email = ?', email);
    if (existing) throw new HttpError(409, 'Já existe uma conta com este e-mail.');

    const id = newId();
    const createdAt = nowIso();
    // Usuário + plano na mesma transação.
    await this.db.batch([
      this.db
        .prepare(
          "INSERT INTO users (id, role, full_name, email, password_hash, created_at) VALUES (?, 'student', ?, ?, ?, ?)",
        )
        .bind(id, fullName, email, await hashPassword(password), createdAt),
      this.db
        .prepare('INSERT INTO student_plans (id, student_id, mentor_id, exam_id) VALUES (?, ?, ?, ?)')
        .bind(newId(), id, this.user.id, examId),
    ]);
    return { id, role: 'student', full_name: fullName, email, created_at: createdAt };
  }

  async updateStudentPlan(studentId: string, patch: Row): Promise<void> {
    this.requireMentor();
    await this.requireStudent(studentId);
    const existing = await this.first('SELECT id FROM student_plans WHERE student_id = ?', studentId);
    let planId = existing?.id as string | undefined;
    if (!planId) {
      planId = newId();
      await this.db
        .prepare('INSERT INTO student_plans (id, student_id, mentor_id) VALUES (?, ?, ?)')
        .bind(planId, studentId, this.user.id)
        .run();
    }
    const stmt = buildUpdate(this.db, 'student_plans', planId, { ...patch, mentor_id: this.user.id }, {
      exam_id: (v) => optStr(v, 'o concurso'),
      general_guidance: (v) => str(v, 'a orientação', { allowEmpty: true }),
      weekly_question_goal: (v) => int(v, 'a meta semanal'),
      low_accuracy_threshold: (v) => int(v, 'o limite de aproveitamento', { max: 100 }),
      gamification_mode: oneOf(GAMIFICATION_MODES, 'o modo visual'),
      mentor_id: (v) => v,
    });
    if (stmt) await stmt.run();
  }

  async upsertStudentTopicProgress(studentId: string, topicId: string, patch: Row): Promise<void> {
    this.requireMentor();
    const status = patch.status === undefined ? undefined : oneOf(TOPIC_STATUSES, 'o status')(patch.status);
    const revisions = patch.manual_revisions === undefined ? undefined : int(patch.manual_revisions, 'as revisões');
    const lastStudied = patch.manual_last_studied_at === undefined ? undefined : dateKey(patch.manual_last_studied_at, 'a data de estudo');

    await this.db
      .prepare(
        `INSERT INTO student_topic_progress (student_id, topic_id, status, manual_revisions, manual_last_studied_at, updated_at)
         VALUES (?, ?, COALESCE(?, 'nao_iniciado'), COALESCE(?, 0), ?, ?)
         ON CONFLICT (student_id, topic_id) DO UPDATE SET
           status = COALESCE(?, status),
           manual_revisions = COALESCE(?, manual_revisions),
           manual_last_studied_at = CASE WHEN ? THEN ? ELSE manual_last_studied_at END,
           updated_at = excluded.updated_at`,
      )
      .bind(
        studentId,
        topicId,
        status ?? null,
        revisions ?? null,
        lastStudied ?? null,
        nowIso(),
        status ?? null,
        revisions ?? null,
        lastStudied === undefined ? 0 : 1,
        lastStudied ?? null,
      )
      .run();
  }

  // ---------------------------- convites ----------------------------

  async createInvite(input: Row) {
    this.requireMentor();
    return createInvite(this.db, this.user, input ?? {});
  }

  async listInvites() {
    this.requireMentor();
    return listInvites(this.db);
  }

  async revokeInvite(id: string): Promise<void> {
    this.requireMentor();
    await revokeInvite(this.db, str(id, 'o convite'));
  }

  // ---------------------------- concursos e edital ----------------------------

  async createExam(input: Row): Promise<Exam> {
    this.requireMentor();
    const id = newId();
    const now = nowIso();
    await this.db
      .prepare('INSERT INTO exams (id, name, organization, exam_date, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)')
      .bind(id, str(input?.name, 'o nome do concurso'), str(input?.organization ?? '', 'a banca', { allowEmpty: true }), dateKey(input?.exam_date, 'a data da prova'), now, now)
      .run();
    return mapExam((await this.first('SELECT * FROM exams WHERE id = ?', id))!);
  }

  async updateExam(id: string, patch: Row): Promise<void> {
    this.requireMentor();
    const stmt = buildUpdate(this.db, 'exams', id, patch, {
      name: (v) => str(v, 'o nome do concurso'),
      organization: (v) => str(v, 'a banca', { allowEmpty: true }),
      exam_date: (v) => dateKey(v, 'a data da prova'),
      is_active: (v) => (bool(v) ? 1 : 0),
    });
    if (stmt) await stmt.run();
  }

  async deleteExam(id: string): Promise<void> {
    this.requireMentor();
    await this.db.prepare('DELETE FROM exams WHERE id = ?').bind(id).run();
  }

  async createSubject(examId: string, name: string, sortOrder: number): Promise<Subject> {
    this.requireMentor();
    const id = newId();
    await this.db
      .prepare('INSERT INTO subjects (id, exam_id, name, sort_order) VALUES (?, ?, ?, ?)')
      .bind(id, str(examId, 'o concurso'), str(name, 'o nome da disciplina'), int(sortOrder ?? 0, 'a ordem'))
      .run();
    return (await this.first('SELECT * FROM subjects WHERE id = ?', id)) as unknown as Subject;
  }

  async updateSubject(id: string, name: string): Promise<void> {
    this.requireMentor();
    await this.db.prepare('UPDATE subjects SET name = ? WHERE id = ?').bind(str(name, 'o nome da disciplina'), id).run();
  }

  async deleteSubject(id: string): Promise<void> {
    this.requireMentor();
    await this.db.prepare('DELETE FROM subjects WHERE id = ?').bind(id).run();
  }

  async createTopic(input: CreateTopicInput): Promise<Topic> {
    this.requireMentor();
    const id = newId();
    const now = nowIso();
    await this.db
      .prepare(
        `INSERT INTO topics (id, subject_id, parent_id, title, status, manual_revisions, manual_last_studied_at, links, notes, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        str(input?.subject_id, 'a disciplina'),
        optStr(input?.parent_id, 'o assunto pai'),
        str(input?.title, 'o título'),
        oneOf(TOPIC_STATUSES, 'o status')(input?.status ?? 'nao_iniciado'),
        int(input?.manual_revisions ?? 0, 'as revisões'),
        dateKey(input?.manual_last_studied_at, 'a data de estudo'),
        linksJson(input?.links),
        str(input?.notes ?? '', 'as notas', { allowEmpty: true }),
        int(input?.sort_order ?? 0, 'a ordem'),
        now,
        now,
      )
      .run();
    return mapTopic((await this.first('SELECT * FROM topics WHERE id = ?', id))!);
  }

  async updateTopic(id: string, patch: UpdateTopicInput): Promise<void> {
    this.requireMentor();
    const stmt = buildUpdate(this.db, 'topics', id, patch as Row, {
      title: (v) => str(v, 'o título'),
      status: oneOf(TOPIC_STATUSES, 'o status'),
      manual_revisions: (v) => int(v, 'as revisões'),
      manual_last_studied_at: (v) => dateKey(v, 'a data de estudo'),
      links: linksJson,
      notes: (v) => str(v, 'as notas', { allowEmpty: true }),
      sort_order: (v) => int(v, 'a ordem'),
    });
    if (stmt) await stmt.run();
  }

  async deleteTopic(id: string): Promise<void> {
    this.requireMentor();
    await this.db.prepare('DELETE FROM topics WHERE id = ?').bind(id).run();
  }

  /**
   * Importa o edital numa única transação. Disciplinas, assuntos e subtópicos
   * já existentes (mesmo nome, sem diferenciar maiúsculas) não são duplicados.
   */
  async importSyllabus(examId: string, blocks: ParsedSubjectBlock[]): Promise<void> {
    this.requireMentor();
    if (!Array.isArray(blocks)) throw new HttpError(400, 'Edital inválido.');
    const exam = await this.first('SELECT id FROM exams WHERE id = ?', examId);
    if (!exam) throw new HttpError(404, 'Concurso não encontrado.');

    const key = (s: string) => s.trim().toLowerCase();
    const subjects = (await this.all('SELECT id, name, sort_order FROM subjects WHERE exam_id = ?', examId)) as {
      id: string;
      name: string;
      sort_order: number;
    }[];
    const topics = (await this.all(
      'SELECT t.id, t.subject_id, t.parent_id, t.title, t.sort_order FROM topics t JOIN subjects s ON s.id = t.subject_id WHERE s.exam_id = ?',
      examId,
    )) as { id: string; subject_id: string; parent_id: string | null; title: string; sort_order: number }[];

    const statements: DbStatement[] = [];
    const now = nowIso();
    let nextSubjectOrder = subjects.reduce((m, s) => Math.max(m, s.sort_order + 1), 0);
    const nextOrder = (items: { sort_order: number }[]) => items.reduce((m, t) => Math.max(m, t.sort_order + 1), 0);

    for (const block of blocks) {
      const name = typeof block?.name === 'string' ? block.name.trim() : '';
      if (!name) continue;
      let subject = subjects.find((s) => key(s.name) === key(name));
      if (!subject) {
        subject = { id: newId(), name, sort_order: nextSubjectOrder++ };
        subjects.push(subject);
        statements.push(
          this.db.prepare('INSERT INTO subjects (id, exam_id, name, sort_order, created_at) VALUES (?, ?, ?, ?, ?)').bind(subject.id, examId, name, subject.sort_order, now),
        );
      }

      for (const item of Array.isArray(block.topics) ? block.topics : []) {
        const title = typeof item?.title === 'string' ? item.title.trim() : '';
        if (!title) continue;
        const roots = topics.filter((t) => t.subject_id === subject.id && t.parent_id === null);
        let parent = roots.find((t) => key(t.title) === key(title));
        if (!parent) {
          parent = { id: newId(), subject_id: subject.id, parent_id: null, title, sort_order: nextOrder(roots) };
          topics.push(parent);
          statements.push(
            this.db
              .prepare('INSERT INTO topics (id, subject_id, parent_id, title, sort_order, created_at, updated_at) VALUES (?, ?, NULL, ?, ?, ?, ?)')
              .bind(parent.id, subject.id, title, parent.sort_order, now, now),
          );
        }

        for (const rawSub of Array.isArray(item.subtopics) ? item.subtopics : []) {
          const subTitle = typeof rawSub === 'string' ? rawSub.trim() : '';
          if (!subTitle) continue;
          const children = topics.filter((t) => t.parent_id === parent.id);
          if (children.some((t) => key(t.title) === key(subTitle))) continue;
          const child = { id: newId(), subject_id: subject.id, parent_id: parent.id, title: subTitle, sort_order: nextOrder(children) };
          topics.push(child);
          statements.push(
            this.db
              .prepare('INSERT INTO topics (id, subject_id, parent_id, title, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
              .bind(child.id, subject.id, parent.id, subTitle, child.sort_order, now, now),
          );
        }
      }
    }

    if (statements.length > 0) await this.db.batch(statements);
  }

  // ---------------------------- metas ----------------------------

  async createActivity(input: CreateActivityInput): Promise<StudyActivity> {
    this.requireMentor();
    const studentId = str(input?.student_id, 'o aluno');
    await this.requireStudent(studentId);
    let sortOrder = input?.sort_order;
    if (sortOrder === undefined || sortOrder === null) {
      const row = await this.first('SELECT COALESCE(MAX(sort_order) + 1, 0) AS next FROM study_activities WHERE student_id = ?', studentId);
      sortOrder = Number(row?.next ?? 0);
    }
    const id = newId();
    const now = nowIso();
    await this.db
      .prepare(
        `INSERT INTO study_activities (id, student_id, topic_id, scheduled_date, activity_type, target_questions, links, guidance, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        studentId,
        str(input?.topic_id, 'o assunto'),
        dateKey(input?.scheduled_date, 'a data'),
        oneOf(ACTIVITY_TYPES, 'o tipo de meta')(input?.activity_type),
        optInt(input?.target_questions, 'a meta de questões'),
        linksJson(input?.links),
        str(input?.guidance ?? '', 'a orientação', { allowEmpty: true }),
        int(sortOrder, 'a ordem'),
        now,
        now,
      )
      .run();
    return mapActivity((await this.first('SELECT * FROM study_activities WHERE id = ?', id))!);
  }

  async updateActivity(id: string, patch: UpdateActivityInput): Promise<void> {
    const current = await this.first('SELECT student_id, is_completed FROM study_activities WHERE id = ?', id);
    if (!current) throw new HttpError(404, 'Meta não encontrada.');
    this.assertOwner(current.student_id);

    const studentFields: Record<string, (v: unknown) => unknown> = {
      is_completed: (v) => (bool(v) ? 1 : 0),
      completed_at: (v) => dateKey(v, 'a data de conclusão'),
      theory_marked_studied: (v) => (bool(v) ? 1 : 0),
      student_notes: (v) => str(v, 'as observações', { allowEmpty: true }),
    };
    const mentorFields: Record<string, (v: unknown) => unknown> = {
      ...studentFields,
      topic_id: (v) => str(v, 'o assunto'),
      scheduled_date: (v) => dateKey(v, 'a data'),
      activity_type: oneOf(ACTIVITY_TYPES, 'o tipo de meta'),
      target_questions: (v) => optInt(v, 'a meta de questões'),
      links: linksJson,
      guidance: (v) => str(v, 'a orientação', { allowEmpty: true }),
      sort_order: (v) => int(v, 'a ordem'),
    };

    const p = { ...(patch as Row) };
    if (!this.isMentor) {
      const blocked = Object.keys(p).filter((k) => p[k] !== undefined && !(k in studentFields));
      if (blocked.length > 0) {
        throw new HttpError(403, 'Aluno só pode atualizar conclusão, status de teoria e observações da meta.');
      }
    }
    // Mesma regra da antiga trigger: data de conclusão automática.
    if (p.is_completed !== undefined) {
      if (bool(p.is_completed)) {
        if (!bool(current.is_completed) && !p.completed_at) p.completed_at = this.todayKey();
      } else {
        p.completed_at = null;
      }
    }

    const stmt = buildUpdate(this.db, 'study_activities', id, p, this.isMentor ? mentorFields : studentFields);
    if (stmt) await stmt.run();
  }

  async deleteActivity(id: string): Promise<void> {
    this.requireMentor();
    await this.db.prepare('DELETE FROM study_activities WHERE id = ?').bind(id).run();
  }

  async reorderActivities(orderedIds: string[]): Promise<void> {
    this.requireMentor();
    const ids = idList(orderedIds, 'metas');
    if (ids.length === 0) return;
    const now = nowIso();
    await this.db.batch(
      ids.map((id, index) =>
        this.db.prepare('UPDATE study_activities SET sort_order = ?, updated_at = ? WHERE id = ?').bind(index, now, id),
      ),
    );
  }

  async copyGoalsToStudent(sourceActivities: StudyActivity[], targetStudentId: string, existingTargetCount: number): Promise<number> {
    this.requireMentor();
    if (!Array.isArray(sourceActivities) || sourceActivities.length === 0) return 0;
    await this.requireStudent(targetStudentId);
    const start = int(existingTargetCount ?? 0, 'a quantidade de metas');
    const now = nowIso();
    await this.db.batch(
      sourceActivities.map((a, idx) =>
        this.db
          .prepare(
            `INSERT INTO study_activities (id, student_id, topic_id, scheduled_date, activity_type, target_questions, links, guidance, sort_order, created_at, updated_at)
             VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            newId(),
            targetStudentId,
            str(a?.topic_id, 'o assunto'),
            oneOf(ACTIVITY_TYPES, 'o tipo de meta')(a?.activity_type),
            optInt(a?.target_questions, 'a meta de questões'),
            linksJson(a?.links),
            str(a?.guidance ?? '', 'a orientação', { allowEmpty: true }),
            start + idx,
            now,
            now,
          ),
      ),
    );
    return sourceActivities.length;
  }

  // ---------------------------- registros de estudo ----------------------------

  async createStudyLog(input: CreateStudyLogInput): Promise<StudyLog> {
    const studentId = str(input?.student_id, 'o aluno');
    this.assertOwner(studentId);
    if (this.isMentor) await this.requireStudent(studentId);
    const activityId = optStr(input?.activity_id, 'a meta');
    if (activityId) {
      const act = await this.first('SELECT student_id FROM study_activities WHERE id = ?', activityId);
      if (!act || act.student_id !== studentId) throw new HttpError(400, 'Meta inválida para este aluno.');
    }
    const total = int(input?.total_questions ?? 0, 'o total de questões');
    const wrong = int(input?.wrong_questions ?? 0, 'os erros');
    const blank = int(input?.blank_questions ?? 0, 'as questões em branco');
    if (wrong + blank > total) throw new HttpError(400, 'Erros + em branco não podem passar do total de questões.');

    const id = newId();
    const now = nowIso();
    await this.db
      .prepare(
        `INSERT INTO study_logs (id, student_id, activity_id, topic_id, logged_date, total_questions, wrong_questions, blank_questions, notes, marks_theory_done, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        studentId,
        activityId,
        str(input?.topic_id, 'o assunto'),
        dateKey(input?.logged_date, 'a data') ?? this.todayKey(),
        total,
        wrong,
        blank,
        str(input?.notes ?? '', 'as notas', { allowEmpty: true }),
        input?.marks_theory_done ? 1 : 0,
        this.user.id,
        now,
        now,
      )
      .run();
    return mapLog((await this.first('SELECT * FROM study_logs WHERE id = ?', id))!);
  }

  async updateStudyLog(id: string, patch: UpdateStudyLogInput): Promise<void> {
    const current = await this.first('SELECT student_id, total_questions, wrong_questions, blank_questions FROM study_logs WHERE id = ?', id);
    if (!current) throw new HttpError(404, 'Registro não encontrado.');
    this.assertOwner(current.student_id);
    const p = patch as Row;
    const total = p.total_questions !== undefined ? int(p.total_questions, 'o total de questões') : Number(current.total_questions);
    const wrong = p.wrong_questions !== undefined ? int(p.wrong_questions, 'os erros') : Number(current.wrong_questions);
    const blank = p.blank_questions !== undefined ? int(p.blank_questions, 'as questões em branco') : Number(current.blank_questions);
    if (wrong + blank > total) throw new HttpError(400, 'Erros + em branco não podem passar do total de questões.');

    const stmt = buildUpdate(this.db, 'study_logs', id, p, {
      total_questions: (v) => int(v, 'o total de questões'),
      wrong_questions: (v) => int(v, 'os erros'),
      blank_questions: (v) => int(v, 'as questões em branco'),
      notes: (v) => str(v, 'as notas', { allowEmpty: true }),
      logged_date: (v) => dateKey(v, 'a data'),
      marks_theory_done: (v) => (bool(v) ? 1 : 0),
    });
    if (stmt) await stmt.run();
  }

  async deleteStudyLog(id: string): Promise<void> {
    const current = await this.first('SELECT student_id FROM study_logs WHERE id = ?', id);
    if (!current) return;
    this.assertOwner(current.student_id);
    await this.db.prepare('DELETE FROM study_logs WHERE id = ?').bind(id).run();
  }
}

/** Métodos expostos em POST /api/rpc. Qualquer outro nome é recusado. */
export const RPC_METHODS = [
  'fetchAllData',
  'updateRankSettings',
  'createStudent',
  'updateStudentPlan',
  'upsertStudentTopicProgress',
  'createExam',
  'updateExam',
  'deleteExam',
  'createSubject',
  'updateSubject',
  'deleteSubject',
  'createTopic',
  'updateTopic',
  'deleteTopic',
  'importSyllabus',
  'createActivity',
  'updateActivity',
  'deleteActivity',
  'reorderActivities',
  'copyGoalsToStudent',
  'createStudyLog',
  'updateStudyLog',
  'deleteStudyLog',
  'createInvite',
  'listInvites',
  'revokeInvite',
] as const;

export type RpcMethod = (typeof RPC_METHODS)[number];
