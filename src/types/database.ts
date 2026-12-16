export type UserRole = 'mentor' | 'student';

export type TopicStatus = 'nao_iniciado' | 'em_andamento' | 'estudado';

export type ActivityType = 'teoria' | 'questoes' | 'revisao' | 'simulado';

export type GamificationMode =
  | 'padrao'
  | 'rank_status'
  | 'sistema'
  | 'trilha_ranks';

export interface ResourceLink {
  title: string;
  url: string;
}

export interface Profile {
  id: string;
  role: UserRole;
  full_name: string;
  email?: string;
  created_at: string;
}

export interface MentorshipSettings {
  id: number;
  general_guidance: string;
  weekly_question_goal: number;
  low_accuracy_threshold: number;
  gamification_mode: GamificationMode;
  updated_at: string;
}

export interface StudentPlan {
  id: string;
  student_id: string;
  mentor_id: string | null;
  exam_id: string | null;
  general_guidance: string;
  weekly_question_goal: number;
  low_accuracy_threshold: number;
  gamification_mode: GamificationMode;
  created_at: string;
  updated_at: string;
}

export interface StudentTopicProgress {
  student_id: string;
  topic_id: string;
  status: TopicStatus;
  manual_revisions: number;
  manual_last_studied_at: string | null;
  updated_at: string;
}

export interface Exam {
  id: string;
  name: string;
  organization: string;
  exam_date: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Subject {
  id: string;
  exam_id: string;
  name: string;
  sort_order: number;
  created_at: string;
}

export interface Topic {
  id: string;
  subject_id: string;
  parent_id: string | null;
  title: string;
  status: TopicStatus;
  manual_revisions: number;
  manual_last_studied_at: string | null;
  links: ResourceLink[];
  notes: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface StudyActivity {
  id: string;
  student_id: string;
  topic_id: string;
  scheduled_date: string | null;
  activity_type: ActivityType;
  target_questions: number | null;
  links: ResourceLink[];
  guidance: string;
  is_completed: boolean;
  completed_at: string | null;
  theory_marked_studied: boolean;
  student_notes: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface StudyLog {
  id: string;
  student_id: string;
  activity_id: string | null;
  topic_id: string;
  logged_date: string; // YYYY-MM-DD
  total_questions: number;
  wrong_questions: number;
  blank_questions: number;
  notes: string;
  marks_theory_done: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface TopicMetrics {
  topicId: string;
  totalQuestions: number;
  wrongQuestions: number;
  blankQuestions: number;
  correctQuestions: number;
  accuracyPercent: number | null; // null when 0 questions
  revisions: number;
  lastStudiedAt: string | null;
}

export interface SubjectMetrics {
  subjectId: string;
  totalTopics: number;
  studiedTopics: number;
  inProgressTopics: number;
  notStartedTopics: number;
  completionPercent: number;
  totalQuestions: number;
  wrongQuestions: number;
  blankQuestions: number;
  correctQuestions: number;
  accuracyPercent: number | null;
}

export interface WeeklyEvolutionPoint {
  weekStart: string; // YYYY-MM-DD (Monday)
  weekLabel: string; // DD/MM
  totalQuestions: number;
  correctQuestions: number;
  wrongQuestions: number;
  accuracyPercent: number;
}
