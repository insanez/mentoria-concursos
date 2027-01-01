import type { PlanStudy, RankSettings } from './rank';
import type {
  ActivityType,
  Exam,
  Profile,
  ResourceLink,
  StudentPlan,
  StudentTopicProgress,
  StudyActivity,
  StudyLog,
  Subject,
  Topic,
  TopicStatus,
} from '../types/database';
import type { ParsedSubjectBlock } from './domain';

// Tipos compartilhados entre o app (src/) e o Worker (worker/).
// Não importe nada com efeito colateral aqui.

export interface AuthSessionState {
  userId: string;
  email: string;
  profile: Profile;
}

export interface MentoriaDataset {
  students: Profile[];
  plans: StudentPlan[];
  topicProgress: StudentTopicProgress[];
  exams: Exam[];
  subjects: Subject[];
  topics: Topic[];
  activities: StudyActivity[];
  logs: StudyLog[];
  rankSettings: RankSettings;
  /** Questões e blocos dos planos semanais, para o rank e os dias seguidos (só no Worker). */
  planStudy?: PlanStudy;
  /** Código da foto de perfil por aluno (só no Worker; o aluno recebe só a dele). */
  photos?: Record<string, string>;
}

export interface CreateStudentInput {
  fullName: string;
  email: string;
  password: string;
  examId: string | null;
}

export interface CreateTopicInput {
  subject_id: string;
  parent_id?: string | null;
  title: string;
  status?: TopicStatus;
  manual_revisions?: number;
  manual_last_studied_at?: string | null;
  links?: ResourceLink[];
  notes?: string;
  sort_order?: number;
}

export interface UpdateTopicInput {
  title?: string;
  status?: TopicStatus;
  manual_revisions?: number;
  manual_last_studied_at?: string | null;
  links?: ResourceLink[];
  notes?: string;
  sort_order?: number;
}

export interface CreateActivityInput {
  student_id: string;
  topic_id: string;
  scheduled_date?: string | null;
  activity_type: ActivityType;
  target_questions: number | null;
  links: ResourceLink[];
  guidance: string;
  sort_order?: number;
}

export interface UpdateActivityInput {
  topic_id?: string;
  scheduled_date?: string | null;
  activity_type?: ActivityType;
  target_questions?: number | null;
  links?: ResourceLink[];
  guidance?: string;
  is_completed?: boolean;
  completed_at?: string | null;
  theory_marked_studied?: boolean;
  student_notes?: string;
  sort_order?: number;
}

export interface CreateStudyLogInput {
  student_id: string;
  activity_id: string | null;
  topic_id: string;
  logged_date: string;
  total_questions: number;
  wrong_questions: number;
  blank_questions: number;
  notes: string;
  marks_theory_done?: boolean;
}

export interface UpdateStudyLogInput {
  total_questions?: number;
  wrong_questions?: number;
  blank_questions?: number;
  notes?: string;
  logged_date?: string;
  marks_theory_done?: boolean;
}

export interface MentoriaApi {
  getSessionProfile(): Promise<AuthSessionState | null>;
  signIn(email: string, password: string): Promise<AuthSessionState>;
  signOut(): Promise<void>;
  onAuthChange(callback: () => void): () => void;

  fetchAllData(): Promise<MentoriaDataset>;
  updateRankSettings(settings: RankSettings): Promise<RankSettings>;

  createStudent(input: CreateStudentInput): Promise<Profile>;
  updateStudentPlan(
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
  ): Promise<void>;
  upsertStudentTopicProgress(
    studentId: string,
    topicId: string,
    patch: Partial<
      Pick<
        StudentTopicProgress,
        'status' | 'manual_revisions' | 'manual_last_studied_at'
      >
    >,
  ): Promise<void>;

  createExam(input: {
    name: string;
    organization: string;
    exam_date: string | null;
  }): Promise<Exam>;
  updateExam(
    id: string,
    patch: Partial<Pick<Exam, 'name' | 'organization' | 'exam_date' | 'is_active'>>,
  ): Promise<void>;
  deleteExam(id: string): Promise<void>;

  createSubject(examId: string, name: string, sortOrder: number): Promise<Subject>;
  updateSubject(id: string, name: string): Promise<void>;
  deleteSubject(id: string): Promise<void>;

  createTopic(input: CreateTopicInput): Promise<Topic>;
  updateTopic(id: string, patch: UpdateTopicInput): Promise<void>;
  deleteTopic(id: string): Promise<void>;
  importSyllabus(examId: string, blocks: ParsedSubjectBlock[]): Promise<void>;

  createActivity(input: CreateActivityInput): Promise<StudyActivity>;
  updateActivity(id: string, patch: UpdateActivityInput): Promise<void>;
  deleteActivity(id: string): Promise<void>;
  reorderActivities(orderedIds: string[]): Promise<void>;
  copyGoalsToStudent(
    sourceActivities: StudyActivity[],
    targetStudentId: string,
    existingTargetCount: number,
  ): Promise<number>;

  createStudyLog(input: CreateStudyLogInput): Promise<StudyLog>;
  updateStudyLog(id: string, patch: UpdateStudyLogInput): Promise<void>;
  deleteStudyLog(id: string): Promise<void>;
}

export interface InviteSummary {
  id: string;
  exam_id: string | null;
  full_name: string | null;
  email: string | null;
  created_at: string;
  expires_at: string;
  used_at: string | null;
  used_by: string | null;
  status: 'pendente' | 'usado' | 'expirado' | 'cancelado';
}

export interface CreateInviteInput {
  examId: string | null;
  fullName?: string | null;
  email?: string | null;
  copyGoalsFromStudentId?: string | null;
  days?: number;
}

export interface InvitePublicInfo {
  fullName: string | null;
  email: string | null;
  examName: string | null;
  mentorName: string | null;
  expiresAt: string;
}
