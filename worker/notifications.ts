// Sininho do mentor: avisos de blocos e metas concluídos pelos alunos.
// Os avisos de conclusão são gravados pelo PlanService quando a sessão do aluno faz a tarefa atingir a meta de
// questões; os de aluno parado e acerto baixo, por syncStudentAlerts ao listar.
import type { MentorNotification, MentorNotificationList } from '../src/lib/notification-types';
import type { AuthUser } from './auth';
import { newId, nowIso, type Db } from './db';
import { HttpError } from './http';
import { syncStudentAlerts } from './mentor-tools';

export const NOTIFICATION_RPC_METHODS = ['listNotifications', 'markNotificationsRead'] as const;
export type NotificationRpcMethod = (typeof NOTIFICATION_RPC_METHODS)[number];

/** Quantos avisos a lista mostra (os mais recentes). */
export const NOTIFICATION_LIST_LIMIT = 30;

export interface NewNotification {
  kind: MentorNotification['kind'];
  task_kind?: MentorNotification['task_kind'];
  student_id: string;
  assignment_id: string;
  ref_id: string;
  title: string;
  detail?: string | null;
  resolved: number;
  correct: number;
}

/** Grava um aviso; se já existe um para a mesma tarefa/meta, não repete. */
export async function addNotification(db: Db, n: NewNotification): Promise<void> {
  await db
    .prepare(
      `INSERT OR IGNORE INTO mentor_notifications
         (id, kind, task_kind, student_id, assignment_id, ref_id, title, detail, resolved, correct, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(newId(), n.kind, n.task_kind ?? null, n.student_id, n.assignment_id, n.ref_id, n.title,
      n.detail ?? null, n.resolved, n.correct, nowIso())
    .run();
}

export class NotificationService {
  private readonly db: Db;
  private readonly user: AuthUser;

  constructor(db: Db, user: AuthUser) {
    this.db = db;
    this.user = user;
  }

  private requireMentor() {
    if (this.user.role !== 'mentor') throw new HttpError(403, 'Apenas o mentor vê os avisos.');
  }

  async listNotifications(): Promise<MentorNotificationList> {
    this.requireMentor();
    // Alertas de aluno parado e de acerto baixo: calculados na hora, sem repetir (UNIQUE).
    await syncStudentAlerts(this.db);
    const rows = await this.db
      .prepare(
        `SELECT n.*, u.full_name AS student_name FROM mentor_notifications n
         JOIN users u ON u.id = n.student_id
         ORDER BY n.created_at DESC, n.id DESC LIMIT ?`,
      )
      .bind(NOTIFICATION_LIST_LIMIT)
      .all<MentorNotification>();
    const unread = await this.db
      .prepare('SELECT COUNT(*) AS n FROM mentor_notifications WHERE read_at IS NULL')
      .first<{ n: number }>();
    return {
      items: (rows.results ?? []).map((r) => ({
        ...r,
        resolved: Number(r.resolved),
        correct: Number(r.correct),
      })),
      unread: Number(unread?.n ?? 0),
    };
  }

  /** Marca como lidos os avisos informados; sem lista, marca todos. */
  async markNotificationsRead(ids?: unknown): Promise<void> {
    this.requireMentor();
    const now = nowIso();
    if (ids === undefined || ids === null) {
      await this.db.prepare('UPDATE mentor_notifications SET read_at = ? WHERE read_at IS NULL').bind(now).run();
      return;
    }
    if (!Array.isArray(ids) || ids.some((i) => typeof i !== 'string') || ids.length > 200) {
      throw new HttpError(400, 'Lista de avisos inválida.');
    }
    if (ids.length === 0) return;
    await this.db.batch(
      ids.map((i) =>
        this.db.prepare('UPDATE mentor_notifications SET read_at = ? WHERE id = ? AND read_at IS NULL').bind(now, i),
      ),
    );
  }
}
