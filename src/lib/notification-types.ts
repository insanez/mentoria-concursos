// Avisos do sininho do mentor (tabela mentor_notifications). Compartilhado com o Worker.

/** task_done/week_done: conclusões; student_idle: aluno parado; low_accuracy: acerto baixo numa matéria. */
export type MentorNotificationKind = 'task_done' | 'week_done' | 'student_idle' | 'low_accuracy';

export interface MentorNotification {
  id: string;
  kind: MentorNotificationKind;
  /** Só em task_done: base (bloco), review (revisão) ou extra (complemento). */
  task_kind: 'base' | 'review' | 'extra' | null;
  student_id: string;
  student_name: string;
  assignment_id: string;
  ref_id: string;
  /** Matéria do bloco (task_done/low_accuracy), "Meta N" (week_done) ou "N dias sem registrar" (student_idle). */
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
