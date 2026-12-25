import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MentoriaApp } from './App';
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
} from './lib/api';
import { getTodayKey, type ParsedSubjectBlock } from './lib/domain';
import { DEFAULT_RANK_SETTINGS, type RankSettings } from './lib/rank';
import type {
  Exam,
  Profile,
  StudentPlan,
  StudentTopicProgress,
  StudyActivity,
  StudyLog,
  Subject,
  Topic,
} from './types/database';

/**
 * Implementacao em memoria usada exclusivamente para testar o fluxo ponta a ponta
 * reproduzindo as mesmas regras das triggers e politicas RLS multi-aluno do Supabase.
 */
class TestInMemoryMentoriaApi implements MentoriaApi {
  private currentUser: AuthSessionState | null = null;
  private listeners = new Set<() => void>();
  private seq = 1;

  private students: Profile[] = [
    {
      id: 'student-1',
      role: 'student',
      full_name: 'Aluno 1',
      email: 'aluno@teste.local',
      created_at: '2026-12-01T00:00:00Z',
    },
  ];
  private plans: StudentPlan[] = [
    {
      id: 'plan-1',
      student_id: 'student-1',
      mentor_id: 'mentor-1',
      exam_id: null,
      general_guidance: '',
      weekly_question_goal: 200,
      low_accuracy_threshold: 65,
      gamification_mode: 'rank_status',
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    },
  ];
  private topicProgress: StudentTopicProgress[] = [];
  private exams: Exam[] = [];
  private subjects: Subject[] = [];
  private topics: Topic[] = [];
  private activities: StudyActivity[] = [];
  private logs: StudyLog[] = [];

  private nextId(prefix: string) {
    return `${prefix}-${this.seq++}`;
  }

  private emit() {
    this.listeners.forEach((cb) => cb());
  }

  async getSessionProfile(): Promise<AuthSessionState | null> {
    return this.currentUser;
  }

  async signIn(email: string): Promise<AuthSessionState> {
    const clean = email.trim().toLowerCase();
    if (clean.includes('mentor')) {
      this.currentUser = {
        userId: 'mentor-1',
        email: clean,
        profile: {
          id: 'mentor-1',
          role: 'mentor',
          full_name: 'Mentor Teste',
          email: clean,
          created_at: '2026-12-01T00:00:00Z',
        },
      };
    } else {
      const student =
        this.students.find((s) => s.email?.toLowerCase() === clean) ??
        this.students[0];
      this.currentUser = {
        userId: student.id,
        email: student.email ?? clean,
        profile: student,
      };
    }
    this.emit();
    return this.currentUser;
  }

  async signOut(): Promise<void> {
    this.currentUser = null;
    this.emit();
  }

  onAuthChange(callback: () => void): () => void {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  private rankSettings: RankSettings = DEFAULT_RANK_SETTINGS;

  async updateRankSettings(settings: RankSettings): Promise<RankSettings> {
    this.rankSettings = settings;
    return settings;
  }

  async fetchAllData(): Promise<MentoriaDataset> {
    const isStudent = this.currentUser?.profile.role === 'student';
    const uid = this.currentUser?.userId;
    return {
      students: isStudent
        ? this.students.filter((s) => s.id === uid)
        : [...this.students],
      plans: isStudent
        ? this.plans.filter((p) => p.student_id === uid)
        : [...this.plans],
      topicProgress: isStudent
        ? this.topicProgress.filter((tp) => tp.student_id === uid)
        : [...this.topicProgress],
      exams: [...this.exams],
      subjects: [...this.subjects],
      topics: [...this.topics],
      activities: isStudent
        ? this.activities.filter((a) => a.student_id === uid)
        : [...this.activities],
      logs: isStudent
        ? this.logs.filter((l) => l.student_id === uid)
        : [...this.logs],
      rankSettings: this.rankSettings,
    };
  }

  async createStudent(input: CreateStudentInput): Promise<Profile> {
    const id = this.nextId('student');
    const now = new Date().toISOString();
    const profile: Profile = {
      id,
      role: 'student',
      full_name: input.fullName,
      email: input.email.toLowerCase(),
      created_at: now,
    };
    this.students.push(profile);
    this.plans.push({
      id: this.nextId('plan'),
      student_id: id,
      mentor_id: 'mentor-1',
      exam_id: input.examId,
      general_guidance: '',
      weekly_question_goal: 200,
      low_accuracy_threshold: 65,
      gamification_mode: 'rank_status',
      created_at: now,
      updated_at: now,
    });
    return profile;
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
    const now = new Date().toISOString();
    const existing = this.plans.find((p) => p.student_id === studentId);
    if (existing) {
      this.plans = this.plans.map((p) =>
        p.student_id === studentId ? { ...p, ...patch, updated_at: now } : p,
      );
    } else {
      this.plans.push({
        id: this.nextId('plan'),
        student_id: studentId,
        mentor_id: 'mentor-1',
        exam_id: patch.exam_id ?? null,
        general_guidance: patch.general_guidance ?? '',
        weekly_question_goal: patch.weekly_question_goal ?? 200,
        low_accuracy_threshold: patch.low_accuracy_threshold ?? 65,
        gamification_mode: patch.gamification_mode ?? 'rank_status',
        created_at: now,
        updated_at: now,
      });
    }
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
    const now = new Date().toISOString();
    const idx = this.topicProgress.findIndex(
      (tp) => tp.student_id === studentId && tp.topic_id === topicId,
    );
    if (idx >= 0) {
      this.topicProgress[idx] = {
        ...this.topicProgress[idx],
        ...patch,
        updated_at: now,
      };
    } else {
      this.topicProgress.push({
        student_id: studentId,
        topic_id: topicId,
        status: patch.status ?? 'nao_iniciado',
        manual_revisions: patch.manual_revisions ?? 0,
        manual_last_studied_at: patch.manual_last_studied_at ?? null,
        updated_at: now,
      });
    }
  }

  async createExam(input: {
    name: string;
    organization: string;
    exam_date: string | null;
  }): Promise<Exam> {
    const exam: Exam = {
      id: this.nextId('exam'),
      name: input.name,
      organization: input.organization,
      exam_date: input.exam_date,
      is_active: true,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    this.exams.push(exam);
    return exam;
  }

  async updateExam(
    id: string,
    patch: Partial<Pick<Exam, 'name' | 'organization' | 'exam_date' | 'is_active'>>,
  ): Promise<void> {
    this.exams = this.exams.map((e) => (e.id === id ? { ...e, ...patch } : e));
  }

  async deleteExam(id: string): Promise<void> {
    this.exams = this.exams.filter((e) => e.id !== id);
  }

  async createSubject(
    examId: string,
    name: string,
    sortOrder: number,
  ): Promise<Subject> {
    const sub: Subject = {
      id: this.nextId('sub'),
      exam_id: examId,
      name,
      sort_order: sortOrder,
      created_at: new Date().toISOString(),
    };
    this.subjects.push(sub);
    return sub;
  }

  async updateSubject(id: string, name: string): Promise<void> {
    this.subjects = this.subjects.map((s) =>
      s.id === id ? { ...s, name } : s,
    );
  }

  async deleteSubject(id: string): Promise<void> {
    this.subjects = this.subjects.filter((s) => s.id !== id);
  }

  async createTopic(input: CreateTopicInput): Promise<Topic> {
    const topic: Topic = {
      id: this.nextId('topic'),
      subject_id: input.subject_id,
      parent_id: input.parent_id ?? null,
      title: input.title,
      status: input.status ?? 'nao_iniciado',
      manual_revisions: input.manual_revisions ?? 0,
      manual_last_studied_at: input.manual_last_studied_at ?? null,
      links: input.links ?? [],
      notes: input.notes ?? '',
      sort_order: input.sort_order ?? 0,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    this.topics.push(topic);
    return topic;
  }

  async updateTopic(id: string, patch: UpdateTopicInput): Promise<void> {
    this.topics = this.topics.map((t) => (t.id === id ? { ...t, ...patch } : t));
  }

  async deleteTopic(id: string): Promise<void> {
    this.topics = this.topics.filter((t) => t.id !== id && t.parent_id !== id);
  }

  async importSyllabus(
    examId: string,
    blocks: ParsedSubjectBlock[],
  ): Promise<void> {
    for (const block of blocks) {
      const sub = await this.createSubject(
        examId,
        block.name,
        this.subjects.length,
      );
      for (let i = 0; i < block.topics.length; i++) {
        const parent = await this.createTopic({
          subject_id: sub.id,
          title: block.topics[i].title,
          sort_order: i,
        });
        for (let j = 0; j < block.topics[i].subtopics.length; j++) {
          await this.createTopic({
            subject_id: sub.id,
            parent_id: parent.id,
            title: block.topics[i].subtopics[j],
            sort_order: j,
          });
        }
      }
    }
  }

  async createActivity(input: CreateActivityInput): Promise<StudyActivity> {
    const act: StudyActivity = {
      id: this.nextId('act'),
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
      sort_order: input.sort_order ?? this.activities.length,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    this.activities.push(act);
    return act;
  }

  async updateActivity(id: string, patch: UpdateActivityInput): Promise<void> {
    const today = getTodayKey();
    for (let i = 0; i < this.activities.length; i++) {
      const a = this.activities[i];
      if (a.id !== id) continue;
      const nextCompletedAt =
        patch.is_completed === true
          ? (patch.completed_at ?? a.completed_at ?? today)
          : patch.is_completed === false
            ? null
            : (patch.completed_at ?? a.completed_at);
      const next = { ...a, ...patch, completed_at: nextCompletedAt };
      this.activities[i] = next;

      if (next.theory_marked_studied) {
        await this.upsertStudentTopicProgress(next.student_id, next.topic_id, {
          status: 'estudado',
        });
      } else if (next.is_completed) {
        const existing = this.topicProgress.find(
          (tp) => tp.student_id === next.student_id && tp.topic_id === next.topic_id,
        );
        if (!existing || existing.status === 'nao_iniciado') {
          await this.upsertStudentTopicProgress(next.student_id, next.topic_id, {
            status: 'em_andamento',
          });
        }
      }
    }
  }

  async deleteActivity(id: string): Promise<void> {
    this.activities = this.activities.filter((a) => a.id !== id);
  }

  async reorderActivities(orderedIds: string[]): Promise<void> {
    const orderMap = new Map(orderedIds.map((id, i) => [id, i]));
    this.activities = this.activities
      .map((a) =>
        orderMap.has(a.id) ? { ...a, sort_order: orderMap.get(a.id)! } : a,
      )
      .sort((a, b) => a.sort_order - b.sort_order);
  }

  async copyGoalsToStudent(
    sourceActivities: StudyActivity[],
    targetStudentId: string,
    existingTargetCount: number,
  ): Promise<number> {
    for (let i = 0; i < sourceActivities.length; i++) {
      const a = sourceActivities[i];
      await this.createActivity({
        student_id: targetStudentId,
        topic_id: a.topic_id,
        activity_type: a.activity_type,
        target_questions: a.target_questions,
        links: a.links,
        guidance: a.guidance,
        sort_order: existingTargetCount + i,
      });
    }
    return sourceActivities.length;
  }

  async createStudyLog(input: CreateStudyLogInput): Promise<StudyLog> {
    const log: StudyLog = {
      id: this.nextId('log'),
      student_id: input.student_id,
      activity_id: input.activity_id,
      topic_id: input.topic_id,
      logged_date: input.logged_date,
      total_questions: input.total_questions,
      wrong_questions: input.wrong_questions,
      blank_questions: input.blank_questions,
      notes: input.notes,
      marks_theory_done: input.marks_theory_done ?? false,
      created_by: this.currentUser?.userId ?? input.student_id,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    this.logs.unshift(log);

    if (log.marks_theory_done) {
      await this.upsertStudentTopicProgress(log.student_id, log.topic_id, {
        status: 'estudado',
      });
    } else if (log.total_questions > 0) {
      const existing = this.topicProgress.find(
        (tp) => tp.student_id === log.student_id && tp.topic_id === log.topic_id,
      );
      if (!existing || existing.status === 'nao_iniciado') {
        await this.upsertStudentTopicProgress(log.student_id, log.topic_id, {
          status: 'em_andamento',
        });
      }
    }
    return log;
  }

  async updateStudyLog(id: string, patch: UpdateStudyLogInput): Promise<void> {
    this.logs = this.logs.map((l) => (l.id === id ? { ...l, ...patch } : l));
  }

  async deleteStudyLog(id: string): Promise<void> {
    this.logs = this.logs.filter((l) => l.id !== id);
  }
}

describe('Navegação com planos semanais como padrão', () => {
  it('abre o plano semanal por padrão e não mostra mais as metas antigas', async () => {
    const api = new TestInMemoryMentoriaApi();
    await api.signIn('aluno@teste.local');
    render(<MentoriaApp api={api} />);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Meu plano semanal/ })).toBeInTheDocument();
    });
    expect(screen.queryByText('Meta atual')).not.toBeInTheDocument();
    expect(screen.queryByText('Todas as metas')).not.toBeInTheDocument();
  });

  it('mentor entra em Hoje, com o menu de 5 itens', async () => {
    const api = new TestInMemoryMentoriaApi();
    await api.signIn('mentor@teste.local');
    render(<MentoriaApp api={api} />);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Hoje' })).toBeInTheDocument();
    });
    const menu = screen.getByRole('navigation', { name: 'Menu principal' });
    expect(within(menu).getAllByRole('link').map((a) => a.textContent)).toEqual(['Hoje', 'Alunos', 'Ranking', 'Conteúdo', 'Ajustes']);
    // Da lista de alunos para a ficha, sem recarregar.
    fireEvent.click(within(menu).getByRole('link', { name: 'Alunos' }));
    fireEvent.click(await screen.findByRole('button', { name: /Aluno 1/ }));
    expect(screen.getByRole('heading', { name: 'Aluno 1' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/aluno');
    fireEvent.click(screen.getByRole('tab', { name: 'Ajustes' }));
    expect(screen.getByLabelText('Orientação geral')).toBeInTheDocument();
    // Conteúdo e Ajustes juntam as telas menos usadas.
    fireEvent.click(within(menu).getByRole('link', { name: 'Conteúdo' }));
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Modelos de plano', 'Edital', 'Banco de questões']);
    fireEvent.click(within(menu).getByRole('link', { name: 'Ajustes' }));
    expect(screen.getByText('Critérios dos ranks', { selector: '[data-slot], h1, h2, h3, div' })).toBeInTheDocument();
  });
});
