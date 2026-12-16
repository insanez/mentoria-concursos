import { getTodayKey, type ParsedSubjectBlock } from './domain';
import { PRESET_EDITAIS } from './preset-editais';
import { normalizeRankSettings, type RankSettings } from './rank';
import type {
  AuthSessionState,
  CreateActivityInput,
  CreateStudentInput,
  CreateStudyLogInput,
  CreateTopicInput,
  MentoriaApi,
  MentoriaDataset,
  UpdateActivityInput,
  UpdateStudyLogInput,
  UpdateTopicInput,
} from './api';
import type {
  Exam,
  Profile,
  StudentPlan,
  StudentTopicProgress,
  StudyActivity,
  StudyLog,
  Subject,
  Topic,
} from '@/types/database';

const DB_STORAGE_KEY = 'mentoria-local-dev-db-v2';
const SESSION_STORAGE_KEY = 'mentoria-local-dev-session-v2';
const ACCOUNTS_STORAGE_KEY = 'mentoria-local-dev-accounts-v1';
const DEMO_SEEDED_KEY = 'mentoria-local-dev-demo-seeded-v1';

interface LocalAccountRecord {
  userId: string;
  username: string;
  password: string;
  role: 'mentor' | 'student';
  full_name: string;
  created_at: string;
}

const DEFAULT_ACCOUNTS: LocalAccountRecord[] = [
  {
    userId: 'local-admin',
    username: 'admin',
    password: 'admin',
    role: 'mentor',
    full_name: 'Mentor (admin)',
    created_at: '2026-12-01T00:00:00Z',
  },
  {
    userId: 'local-aluno',
    username: 'aluno',
    password: 'aluno',
    role: 'student',
    full_name: 'Aluno (aluno)',
    created_at: '2026-12-01T00:00:00Z',
  },
];

function readAccounts(): LocalAccountRecord[] {
  if (typeof window === 'undefined') return [...DEFAULT_ACCOUNTS];
  try {
    const raw = window.localStorage.getItem(ACCOUNTS_STORAGE_KEY);
    if (!raw) {
      window.localStorage.setItem(
        ACCOUNTS_STORAGE_KEY,
        JSON.stringify(DEFAULT_ACCOUNTS),
      );
      return [...DEFAULT_ACCOUNTS];
    }
    const parsed = JSON.parse(raw) as LocalAccountRecord[];
    return Array.isArray(parsed) && parsed.length > 0
      ? parsed
      : [...DEFAULT_ACCOUNTS];
  } catch {
    return [...DEFAULT_ACCOUNTS];
  }
}

function writeAccounts(accounts: LocalAccountRecord[]): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(ACCOUNTS_STORAGE_KEY, JSON.stringify(accounts));
}

function accountToProfile(acc: LocalAccountRecord): Profile {
  return {
    id: acc.userId,
    role: acc.role,
    full_name: acc.full_name,
    email: acc.username,
    created_at: acc.created_at,
  };
}

function ensurePresetEditais(db: MentoriaDataset): boolean {
  const now = new Date().toISOString();
  let changed = false;

  for (const preset of PRESET_EDITAIS) {
    const exists = db.exams.some(
      (e) => e.name.trim().toLowerCase() === preset.name.trim().toLowerCase(),
    );
    if (exists) continue;

    changed = true;
    const examId = `preset-${preset.key}`;
    db.exams.push({
      id: examId,
      name: preset.name,
      organization: preset.organization,
      exam_date: preset.examDate,
      is_active: true,
      created_at: now,
      updated_at: now,
    });

    preset.subjects.forEach((subj, sIdx) => {
      const subjectId = `${examId}-sub-${sIdx + 1}`;
      db.subjects.push({
        id: subjectId,
        exam_id: examId,
        name: subj.name,
        sort_order: sIdx,
        created_at: now,
      });

      subj.topics.forEach((topic, tIdx) => {
        const topicId = `${subjectId}-t-${tIdx + 1}`;
        db.topics.push({
          id: topicId,
          subject_id: subjectId,
          parent_id: null,
          title: topic.title,
          status: 'nao_iniciado',
          manual_revisions: 0,
          manual_last_studied_at: null,
          links: [],
          notes: '',
          sort_order: tIdx,
          created_at: now,
          updated_at: now,
        });

        topic.subtopics.forEach((subTitle, subIdx) => {
          db.topics.push({
            id: `${topicId}-s-${subIdx + 1}`,
            subject_id: subjectId,
            parent_id: topicId,
            title: subTitle,
            status: 'nao_iniciado',
            manual_revisions: 0,
            manual_last_studied_at: null,
            links: [],
            notes: '',
            sort_order: subIdx,
            created_at: now,
            updated_at: now,
          });
        });
      });
    });
  }

  return changed;
}

export function seedSampleGoalsIntoDb(db: MentoriaDataset): boolean {
  const studentId =
    db.students.find((s) => s.id === 'local-aluno')?.id ?? db.students[0]?.id;
  if (!studentId) return false;

  const pcpeExam =
    db.exams.find((e) => e.name.includes('PCPE')) ?? db.exams[0];
  if (!pcpeExam) return false;

  const findTopicId = (titleFragment: string): string | null => {
    const t = db.topics.find((item) =>
      item.title.toLowerCase().includes(titleFragment.toLowerCase()),
    );
    return t?.id ?? null;
  };

  const today = getTodayKey();
  const now = new Date().toISOString();

  // Garante vinculo com PCPE e orientacao geral de demonstracao
  const plan = db.plans.find((p) => p.student_id === studentId);
  if (plan) {
    plan.exam_id = pcpeExam.id;
    if (!plan.general_guidance) {
      plan.general_guidance =
        'Siga a fila de metas na ordem definida. Ao finalizar cada bateria de questões, anote no campo de observações os pontos em que teve dúvida para ajustarmos as revisões.';
    }
    plan.updated_at = now;
  }

  const samples: {
    topicFragment: string;
    type: StudyActivity['activity_type'];
    target: number | null;
    guidance: string;
    links: { title: string; url: string }[];
    completed: boolean;
    theoryStudied: boolean;
    log?: { total: number; wrong: number; blank: number; notes: string };
  }[] = [
    {
      topicFragment: 'Compreensão de textos de gêneros variados',
      type: 'teoria',
      target: null,
      guidance: 'Ler a aula introdutória e mapear os conectivos argumentativos.',
      links: [],
      completed: true,
      theoryStudied: true,
    },
    {
      topicFragment: 'Fato típico e tipicidade',
      type: 'questoes',
      target: 40,
      guidance: 'Resolver bateria Cebraspe e revisar os erros ao final.',
      links: [{ title: 'TEC Concursos', url: 'https://www.tecconcursos.com.br' }],
      completed: true,
      theoryStudied: false,
      log: {
        total: 45,
        wrong: 6,
        blank: 0,
        notes: 'Errei questões sobre nexo causal e teoria da equivalência.',
      },
    },
    {
      topicFragment: 'Direitos e deveres individuais e coletivos',
      type: 'questoes',
      target: 50,
      guidance: 'Focar nos incisos do Art. 5º da CF/88 mais cobrados pelo Cebraspe.',
      links: [
        {
          title: 'CF/88 — Planalto',
          url: 'https://www.planalto.gov.br/ccivil_03/constituicao/constituicao.htm',
        },
      ],
      completed: false,
      theoryStudied: false,
      log: {
        total: 20,
        wrong: 5,
        blank: 0,
        notes: 'Registro parcial da manhã — faltam 30 questões.',
      },
    },
    {
      topicFragment: 'Atos administrativos: conceito, requisitos',
      type: 'teoria',
      target: null,
      guidance: 'Estudar atributos (PATI), requisitos (COFIFOMOB) e anulação/revogação.',
      links: [],
      completed: false,
      theoryStudied: false,
    },
    {
      topicFragment: 'Lei penal no tempo e no espaço',
      type: 'revisao',
      target: 25,
      guidance: 'Revisar resumo de tempo/lugar do crime + 25 questões de fixação.',
      links: [],
      completed: false,
      theoryStudied: false,
    },
    {
      topicFragment: 'Criptografia, assinaturas digitais',
      type: 'questoes',
      target: 30,
      guidance: 'Diferenciar criptografia simétrica, assimétrica e função hash.',
      links: [],
      completed: false,
      theoryStudied: false,
    },
    {
      topicFragment: 'Equivalências e implicações lógicas',
      type: 'teoria',
      target: null,
      guidance: 'Fixar as duas equivalências da condicional (Se... então).',
      links: [],
      completed: false,
      theoryStudied: false,
    },
    {
      topicFragment: 'Prisão em flagrante',
      type: 'simulado',
      target: 60,
      guidance: 'Simulado cronometrado de 1h30 sobre prisões e inquérito policial.',
      links: [],
      completed: false,
      theoryStudied: false,
    },
  ];

  let added = 0;
  let nextOrder =
    db.activities.filter((a) => a.student_id === studentId).length;

  for (const item of samples) {
    const topicId = findTopicId(item.topicFragment);
    if (!topicId) continue;

    const actId = makeId('act');
    db.activities.push({
      id: actId,
      student_id: studentId,
      topic_id: topicId,
      scheduled_date: null,
      activity_type: item.type,
      target_questions: item.target,
      links: item.links,
      guidance: item.guidance,
      is_completed: item.completed,
      completed_at: item.completed ? today : null,
      theory_marked_studied: item.theoryStudied,
      student_notes: '',
      sort_order: nextOrder++,
      created_at: now,
      updated_at: now,
    });
    added += 1;

    if (item.log) {
      db.logs.unshift({
        id: makeId('log'),
        student_id: studentId,
        activity_id: actId,
        topic_id: topicId,
        logged_date: today,
        total_questions: item.log.total,
        wrong_questions: item.log.wrong,
        blank_questions: item.log.blank,
        notes: item.log.notes,
        marks_theory_done: false,
        created_by: studentId,
        created_at: now,
        updated_at: now,
      });
    }

    const status: 'estudado' | 'em_andamento' | null = item.theoryStudied
      ? 'estudado'
      : item.log || item.completed
        ? 'em_andamento'
        : null;

    if (status) {
      const existingProg = db.topicProgress.find(
        (tp) => tp.student_id === studentId && tp.topic_id === topicId,
      );
      if (existingProg) {
        existingProg.status = status;
        existingProg.updated_at = now;
      } else {
        db.topicProgress.push({
          student_id: studentId,
          topic_id: topicId,
          status,
          manual_revisions: 0,
          manual_last_studied_at: null,
          updated_at: now,
        });
      }
    }
  }

  return added > 0;
}

function makeEmptyDb(): MentoriaDataset {
  const students = readAccounts()
    .filter((a) => a.role === 'student')
    .map(accountToProfile);
  const db: MentoriaDataset = {
    students,
    plans: [],
    topicProgress: [],
    exams: [],
    subjects: [],
    topics: [],
    activities: [],
    logs: [],
    rankSettings: normalizeRankSettings(null),
  };
  ensurePresetEditais(db);
  db.plans = students.map((s) => ({
    id: `plan-${s.id}`,
    student_id: s.id,
    mentor_id: 'local-admin',
    exam_id: db.exams[0]?.id ?? null,
    general_guidance: '',
    weekly_question_goal: 200,
    low_accuracy_threshold: 65,
    gamification_mode: 'rank_status',
    created_at: s.created_at,
    updated_at: s.created_at,
  }));
  if (typeof window !== 'undefined' && !window.localStorage.getItem(DEMO_SEEDED_KEY)) {
    seedSampleGoalsIntoDb(db);
    window.localStorage.setItem(DEMO_SEEDED_KEY, '1');
  }
  return db;
}

function readDb(): MentoriaDataset {
  if (typeof window === 'undefined') return makeEmptyDb();
  const accounts = readAccounts();
  const studentProfiles = accounts
    .filter((a) => a.role === 'student')
    .map(accountToProfile);
  try {
    const raw = window.localStorage.getItem(DB_STORAGE_KEY);
    if (!raw) {
      const initial = makeEmptyDb();
      writeDb(initial);
      return initial;
    }
    const parsed = JSON.parse(raw) as Partial<MentoriaDataset>;
    const db: MentoriaDataset = {
      students: studentProfiles,
      plans: parsed.plans ?? [],
      topicProgress: parsed.topicProgress ?? [],
      exams: parsed.exams ?? [],
      subjects: parsed.subjects ?? [],
      topics: parsed.topics ?? [],
      activities: parsed.activities ?? [],
      logs: parsed.logs ?? [],
      rankSettings: safeRankSettings(parsed.rankSettings),
    };
    const presetsAdded = ensurePresetEditais(db);
    let plansUpdated = false;
    for (const s of studentProfiles) {
      const existingPlan = db.plans.find((p) => p.student_id === s.id);
      if (!existingPlan) {
        plansUpdated = true;
        db.plans.push({
          id: `plan-${s.id}`,
          student_id: s.id,
          mentor_id: 'local-admin',
          exam_id: db.exams[0]?.id ?? null,
          general_guidance: '',
          weekly_question_goal: 200,
          low_accuracy_threshold: 65,
          gamification_mode: 'rank_status',
          created_at: s.created_at,
          updated_at: s.created_at,
        });
      } else if (!existingPlan.exam_id && db.exams.length > 0 && presetsAdded) {
        existingPlan.exam_id = db.exams[0].id;
        plansUpdated = true;
      }
    }
    let demoSeeded = false;
    if (
      db.activities.length === 0 &&
      !window.localStorage.getItem(DEMO_SEEDED_KEY)
    ) {
      demoSeeded = seedSampleGoalsIntoDb(db);
      window.localStorage.setItem(DEMO_SEEDED_KEY, '1');
    }
    if (presetsAdded || plansUpdated || demoSeeded) {
      writeDb(db);
    }
    return db;
  } catch {
    return makeEmptyDb();
  }
}

function safeRankSettings(raw: unknown): RankSettings {
  try {
    return normalizeRankSettings(raw);
  } catch {
    return normalizeRankSettings(null);
  }
}

function writeDb(db: MentoriaDataset): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(db));
}

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Adaptador exclusivamente para desenvolvimento local (import.meta.env.DEV)
 * no servidor de desenvolvimento do Vite (npm run dev), sem o Worker.
 * Contas iniciais: admin/admin (mentor) e aluno/aluno (student), com suporte a novos alunos.
 */
export class LocalDevMentoriaApi implements MentoriaApi {
  private listeners = new Set<() => void>();

  private emit() {
    this.listeners.forEach((cb) => cb());
  }

  private buildSession(acc: LocalAccountRecord): AuthSessionState {
    return {
      userId: acc.userId,
      email: acc.username,
      profile: accountToProfile(acc),
    };
  }

  async getSessionProfile(): Promise<AuthSessionState | null> {
    if (typeof window === 'undefined') return null;
    const savedId = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!savedId) return null;
    const acc = readAccounts().find((a) => a.userId === savedId);
    return acc ? this.buildSession(acc) : null;
  }

  async signIn(usernameOrEmail: string, password: string): Promise<AuthSessionState> {
    const login = usernameOrEmail.trim().toLowerCase();
    const acc = readAccounts().find(
      (a) => a.username.toLowerCase() === login && a.password === password,
    );
    if (!acc) {
      throw new Error(
        'Credenciais inválidas. No modo de teste local, use admin/admin ou aluno/aluno (ou o usuário de um aluno criado).',
      );
    }
    window.localStorage.setItem(SESSION_STORAGE_KEY, acc.userId);
    this.emit();
    return this.buildSession(acc);
  }

  async signOut(): Promise<void> {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
    }
    this.emit();
  }

  onAuthChange(callback: () => void): () => void {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  async fetchAllData(): Promise<MentoriaDataset> {
    return readDb();
  }

  async updateRankSettings(raw: RankSettings): Promise<RankSettings> {
    const settings = normalizeRankSettings(raw);
    const db = readDb();
    db.rankSettings = settings;
    writeDb(db);
    return settings;
  }

  async createStudent(input: CreateStudentInput): Promise<Profile> {
    const username = input.email.trim().toLowerCase();
    if (!username || !input.password || !input.fullName.trim()) {
      throw new Error('Preencha nome, usuário/e-mail e senha do aluno.');
    }
    const accounts = readAccounts();
    if (accounts.some((a) => a.username.toLowerCase() === username)) {
      throw new Error('Já existe uma conta com este usuário/e-mail.');
    }
    const now = new Date().toISOString();
    const record: LocalAccountRecord = {
      userId: makeId('student'),
      username,
      password: input.password,
      role: 'student',
      full_name: input.fullName.trim(),
      created_at: now,
    };
    accounts.push(record);
    writeAccounts(accounts);

    const db = readDb();
    db.plans.push({
      id: makeId('plan'),
      student_id: record.userId,
      mentor_id: 'local-admin',
      exam_id: input.examId,
      general_guidance: '',
      weekly_question_goal: 200,
      low_accuracy_threshold: 65,
      gamification_mode: 'rank_status',
      created_at: now,
      updated_at: now,
    });
    writeDb(db);
    return accountToProfile(record);
  }

  async updateStudentPlan(
    studentId: string,
    patch: Partial<
      Pick<
        StudentPlan,
        | 'exam_id'
        | 'general_guidance'
        | 'weekly_question_goal'
        | 'low_accuracy_threshold'
        | 'gamification_mode'
      >
    >,
  ): Promise<void> {
    const db = readDb();
    const now = new Date().toISOString();
    const existing = db.plans.find((p) => p.student_id === studentId);
    if (existing) {
      db.plans = db.plans.map((p) =>
        p.student_id === studentId ? { ...p, ...patch, updated_at: now } : p,
      );
    } else {
      db.plans.push({
        id: makeId('plan'),
        student_id: studentId,
        mentor_id: 'local-admin',
        exam_id: patch.exam_id ?? null,
        general_guidance: patch.general_guidance ?? '',
        weekly_question_goal: patch.weekly_question_goal ?? 200,
        low_accuracy_threshold: patch.low_accuracy_threshold ?? 65,
        gamification_mode: patch.gamification_mode ?? 'rank_status',
        created_at: now,
        updated_at: now,
      });
    }
    writeDb(db);
  }

  async upsertStudentTopicProgress(
    studentId: string,
    topicId: string,
    patch: Partial<
      Pick<
        StudentTopicProgress,
        'status' | 'manual_revisions' | 'manual_last_studied_at'
      >
    >,
  ): Promise<void> {
    const db = readDb();
    const now = new Date().toISOString();
    const idx = db.topicProgress.findIndex(
      (tp) => tp.student_id === studentId && tp.topic_id === topicId,
    );
    if (idx >= 0) {
      db.topicProgress[idx] = {
        ...db.topicProgress[idx],
        ...patch,
        updated_at: now,
      };
    } else {
      db.topicProgress.push({
        student_id: studentId,
        topic_id: topicId,
        status: patch.status ?? 'nao_iniciado',
        manual_revisions: patch.manual_revisions ?? 0,
        manual_last_studied_at: patch.manual_last_studied_at ?? null,
        updated_at: now,
      });
    }
    writeDb(db);
  }

  async createExam(input: {
    name: string;
    organization: string;
    exam_date: string | null;
  }): Promise<Exam> {
    const db = readDb();
    const now = new Date().toISOString();
    const exam: Exam = {
      id: makeId('exam'),
      name: input.name,
      organization: input.organization,
      exam_date: input.exam_date || null,
      is_active: true,
      created_at: now,
      updated_at: now,
    };
    db.exams.push(exam);
    writeDb(db);
    return exam;
  }

  async updateExam(
    id: string,
    patch: Partial<Pick<Exam, 'name' | 'organization' | 'exam_date' | 'is_active'>>,
  ): Promise<void> {
    const db = readDb();
    db.exams = db.exams.map((e) =>
      e.id === id ? { ...e, ...patch, updated_at: new Date().toISOString() } : e,
    );
    writeDb(db);
  }

  async deleteExam(id: string): Promise<void> {
    const db = readDb();
    const subjectIds = new Set(
      db.subjects.filter((s) => s.exam_id === id).map((s) => s.id),
    );
    const topicIds = new Set(
      db.topics.filter((t) => subjectIds.has(t.subject_id)).map((t) => t.id),
    );
    db.exams = db.exams.filter((e) => e.id !== id);
    db.subjects = db.subjects.filter((s) => s.exam_id !== id);
    db.topics = db.topics.filter((t) => !topicIds.has(t.id));
    db.topicProgress = db.topicProgress.filter((tp) => !topicIds.has(tp.topic_id));
    db.activities = db.activities.filter((a) => !topicIds.has(a.topic_id));
    db.logs = db.logs.filter((l) => !topicIds.has(l.topic_id));
    db.plans = db.plans.map((p) =>
      p.exam_id === id ? { ...p, exam_id: null } : p,
    );
    writeDb(db);
  }

  async createSubject(
    examId: string,
    name: string,
    sortOrder: number,
  ): Promise<Subject> {
    const db = readDb();
    const subject: Subject = {
      id: makeId('sub'),
      exam_id: examId,
      name,
      sort_order: sortOrder,
      created_at: new Date().toISOString(),
    };
    db.subjects.push(subject);
    writeDb(db);
    return subject;
  }

  async updateSubject(id: string, name: string): Promise<void> {
    const db = readDb();
    db.subjects = db.subjects.map((s) => (s.id === id ? { ...s, name } : s));
    writeDb(db);
  }

  async deleteSubject(id: string): Promise<void> {
    const db = readDb();
    const topicIds = new Set(
      db.topics.filter((t) => t.subject_id === id).map((t) => t.id),
    );
    db.subjects = db.subjects.filter((s) => s.id !== id);
    db.topics = db.topics.filter((t) => t.subject_id !== id);
    db.topicProgress = db.topicProgress.filter((tp) => !topicIds.has(tp.topic_id));
    db.activities = db.activities.filter((a) => !topicIds.has(a.topic_id));
    db.logs = db.logs.filter((l) => !topicIds.has(l.topic_id));
    writeDb(db);
  }

  async createTopic(input: CreateTopicInput): Promise<Topic> {
    const db = readDb();
    const now = new Date().toISOString();
    const topic: Topic = {
      id: makeId('topic'),
      subject_id: input.subject_id,
      parent_id: input.parent_id ?? null,
      title: input.title,
      status: input.status ?? 'nao_iniciado',
      manual_revisions: input.manual_revisions ?? 0,
      manual_last_studied_at: input.manual_last_studied_at ?? null,
      links: input.links ?? [],
      notes: input.notes ?? '',
      sort_order: input.sort_order ?? 0,
      created_at: now,
      updated_at: now,
    };
    db.topics.push(topic);
    writeDb(db);
    return topic;
  }

  async updateTopic(id: string, patch: UpdateTopicInput): Promise<void> {
    const db = readDb();
    db.topics = db.topics.map((t) =>
      t.id === id ? { ...t, ...patch, updated_at: new Date().toISOString() } : t,
    );
    writeDb(db);
  }

  async deleteTopic(id: string): Promise<void> {
    const db = readDb();
    const removedIds = new Set(
      db.topics
        .filter((t) => t.id === id || t.parent_id === id)
        .map((t) => t.id),
    );
    db.topics = db.topics.filter((t) => !removedIds.has(t.id));
    db.topicProgress = db.topicProgress.filter(
      (tp) => !removedIds.has(tp.topic_id),
    );
    db.activities = db.activities.filter((a) => !removedIds.has(a.topic_id));
    db.logs = db.logs.filter((l) => !removedIds.has(l.topic_id));
    writeDb(db);
  }

  async importSyllabus(
    examId: string,
    blocks: ParsedSubjectBlock[],
  ): Promise<void> {
    const db = readDb();
    const existingForExam = db.subjects.filter((s) => s.exam_id === examId);
    let nextSubjectOrder =
      existingForExam.length > 0
        ? Math.max(...existingForExam.map((s) => s.sort_order)) + 1
        : 0;
    const now = new Date().toISOString();

    for (const block of blocks) {
      let subject = existingForExam.find(
        (s) => s.name.trim().toLowerCase() === block.name.trim().toLowerCase(),
      );
      if (!subject) {
        subject = {
          id: makeId('sub'),
          exam_id: examId,
          name: block.name,
          sort_order: nextSubjectOrder++,
          created_at: now,
        };
        db.subjects.push(subject);
        existingForExam.push(subject);
      }

      // Mesmo comportamento da RPC import_syllabus: não duplica assuntos nem
      // subtópicos já existentes e acrescenta os novos ao fim da lista.
      const sameTitle = (a: string, b: string) =>
        a.trim().toLowerCase() === b.trim().toLowerCase();
      const nextOrder = (items: Topic[]) =>
        items.length > 0 ? Math.max(...items.map((t) => t.sort_order)) + 1 : 0;
      const subjectId = subject.id;

      for (const item of block.topics) {
        if (!item.title.trim()) continue;
        const rootTopics = db.topics.filter(
          (t) => t.subject_id === subjectId && t.parent_id === null,
        );
        let parent = rootTopics.find((t) => sameTitle(t.title, item.title));
        if (!parent) {
          parent = {
            id: makeId('topic'),
            subject_id: subjectId,
            parent_id: null,
            title: item.title.trim(),
            status: 'nao_iniciado',
            manual_revisions: 0,
            manual_last_studied_at: null,
            links: [],
            notes: '',
            sort_order: nextOrder(rootTopics),
            created_at: now,
            updated_at: now,
          };
          db.topics.push(parent);
        }

        const parentId = parent.id;
        for (const subTitle of item.subtopics) {
          if (!subTitle.trim()) continue;
          const children = db.topics.filter((t) => t.parent_id === parentId);
          if (children.some((t) => sameTitle(t.title, subTitle))) continue;
          db.topics.push({
            id: makeId('topic'),
            subject_id: subjectId,
            parent_id: parentId,
            title: subTitle.trim(),
            status: 'nao_iniciado',
            manual_revisions: 0,
            manual_last_studied_at: null,
            links: [],
            notes: '',
            sort_order: nextOrder(children),
            created_at: now,
            updated_at: now,
          });
        }
      }
    }
    writeDb(db);
  }

  async createActivity(input: CreateActivityInput): Promise<StudyActivity> {
    const db = readDb();
    const now = new Date().toISOString();
    const studentActs = db.activities.filter(
      (a) => a.student_id === input.student_id,
    );
    const act: StudyActivity = {
      id: makeId('act'),
      student_id: input.student_id,
      topic_id: input.topic_id,
      scheduled_date: input.scheduled_date ?? null,
      activity_type: input.activity_type,
      target_questions: input.target_questions,
      links: input.links,
      guidance: input.guidance,
      is_completed: false,
      completed_at: null,
      theory_marked_studied: false,
      student_notes: '',
      sort_order: input.sort_order ?? studentActs.length,
      created_at: now,
      updated_at: now,
    };
    db.activities.push(act);
    db.activities.sort(
      (a, b) =>
        a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at),
    );
    writeDb(db);
    return act;
  }

  private setProgressStatus(
    db: MentoriaDataset,
    studentId: string,
    topicId: string,
    mode: 'estudado' | 'em_andamento_if_unstarted',
    now: string,
  ) {
    const idx = db.topicProgress.findIndex(
      (tp) => tp.student_id === studentId && tp.topic_id === topicId,
    );
    if (idx >= 0) {
      if (mode === 'estudado') {
        db.topicProgress[idx].status = 'estudado';
        db.topicProgress[idx].updated_at = now;
      } else if (db.topicProgress[idx].status === 'nao_iniciado') {
        db.topicProgress[idx].status = 'em_andamento';
        db.topicProgress[idx].updated_at = now;
      }
    } else {
      db.topicProgress.push({
        student_id: studentId,
        topic_id: topicId,
        status: mode === 'estudado' ? 'estudado' : 'em_andamento',
        manual_revisions: 0,
        manual_last_studied_at: null,
        updated_at: now,
      });
    }
  }

  async updateActivity(id: string, patch: UpdateActivityInput): Promise<void> {
    const db = readDb();
    const now = new Date().toISOString();
    const today = getTodayKey();
    db.activities = db.activities.map((a) => {
      if (a.id !== id) return a;
      const nextCompletedAt =
        patch.is_completed === true
          ? (patch.completed_at ?? a.completed_at ?? today)
          : patch.is_completed === false
            ? null
            : (patch.completed_at ?? a.completed_at);
      const next = {
        ...a,
        ...patch,
        completed_at: nextCompletedAt,
        updated_at: now,
      };
      if (next.theory_marked_studied) {
        this.setProgressStatus(db, next.student_id, next.topic_id, 'estudado', now);
      } else if (next.is_completed) {
        this.setProgressStatus(
          db,
          next.student_id,
          next.topic_id,
          'em_andamento_if_unstarted',
          now,
        );
      }
      return next;
    });
    writeDb(db);
  }

  async deleteActivity(id: string): Promise<void> {
    const db = readDb();
    db.activities = db.activities.filter((a) => a.id !== id);
    db.logs = db.logs.map((l) =>
      l.activity_id === id ? { ...l, activity_id: null } : l,
    );
    writeDb(db);
  }

  async reorderActivities(orderedIds: string[]): Promise<void> {
    const db = readDb();
    const orderMap = new Map(orderedIds.map((id, index) => [id, index]));
    db.activities = db.activities
      .map((a) =>
        orderMap.has(a.id) ? { ...a, sort_order: orderMap.get(a.id)! } : a,
      )
      .sort(
        (a, b) =>
          a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at),
      );
    writeDb(db);
  }

  async copyGoalsToStudent(
    sourceActivities: StudyActivity[],
    targetStudentId: string,
    existingTargetCount: number,
  ): Promise<number> {
    const db = readDb();
    const now = new Date().toISOString();
    for (let i = 0; i < sourceActivities.length; i++) {
      const a = sourceActivities[i];
      db.activities.push({
        id: makeId('act'),
        student_id: targetStudentId,
        topic_id: a.topic_id,
        scheduled_date: null,
        activity_type: a.activity_type,
        target_questions: a.target_questions,
        links: a.links,
        guidance: a.guidance,
        is_completed: false,
        completed_at: null,
        theory_marked_studied: false,
        student_notes: '',
        sort_order: existingTargetCount + i,
        created_at: now,
        updated_at: now,
      });
    }
    writeDb(db);
    return sourceActivities.length;
  }

  async createStudyLog(input: CreateStudyLogInput): Promise<StudyLog> {
    const db = readDb();
    const now = new Date().toISOString();
    const current = await this.getSessionProfile();
    const log: StudyLog = {
      id: makeId('log'),
      student_id: input.student_id,
      activity_id: input.activity_id,
      topic_id: input.topic_id,
      logged_date: input.logged_date,
      total_questions: input.total_questions,
      wrong_questions: input.wrong_questions,
      blank_questions: input.blank_questions,
      notes: input.notes,
      marks_theory_done: input.marks_theory_done ?? false,
      created_by: current?.userId ?? input.student_id,
      created_at: now,
      updated_at: now,
    };
    db.logs.unshift(log);

    if (log.marks_theory_done) {
      this.setProgressStatus(db, log.student_id, log.topic_id, 'estudado', now);
    } else if (log.total_questions > 0) {
      this.setProgressStatus(
        db,
        log.student_id,
        log.topic_id,
        'em_andamento_if_unstarted',
        now,
      );
    }
    writeDb(db);
    return log;
  }

  async updateStudyLog(id: string, patch: UpdateStudyLogInput): Promise<void> {
    const db = readDb();
    const now = new Date().toISOString();
    db.logs = db.logs.map((l) => {
      if (l.id !== id) return l;
      const next = { ...l, ...patch, updated_at: now };
      if (next.marks_theory_done) {
        this.setProgressStatus(db, next.student_id, next.topic_id, 'estudado', now);
      } else if (next.total_questions > 0) {
        this.setProgressStatus(
          db,
          next.student_id,
          next.topic_id,
          'em_andamento_if_unstarted',
          now,
        );
      }
      return next;
    });
    writeDb(db);
  }

  async deleteStudyLog(id: string): Promise<void> {
    const db = readDb();
    db.logs = db.logs.filter((l) => l.id !== id);
    writeDb(db);
  }
}
