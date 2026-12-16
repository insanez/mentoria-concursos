// Avisos do sininho do mentor (tabela mentor_notifications). Compartilhado com o Worker.

export type MentorNotificationKind = 'task_done' | 'week_done';

export interface MentorNotification {
  id: string;
  kind: MentorNotificationKind;
  /** Só em task_done: base (bloco), review (revisão) ou extra (complemento). */
  task_kind: 'base' | 'review' | 'extra' | null;
  student_id: string;
  student_name: string;
  assignment_id: string;
  ref_id: string;
  /** Matéria do bloco (task_done) ou "Meta N" (week_done). */
  title: string;
  /** Assunto do bloco, quando houver. */
  detail: string | null;
  resolved: number;
  correct: number;
  created_at: string;
  read_at: string | null;
}

export interface MentorNotificationList {
  items: MentorNotification[];
  unread: number;
}
