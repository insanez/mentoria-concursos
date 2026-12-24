// Sininho do mentor: avisos de blocos e metas concluídos pelos alunos.
// Os avisos de conclusão são gravados pelo PlanService quando a sessão do aluno faz a tarefa atingir a meta de
// questões; os de aluno parado e acerto baixo (syncStudentAlerts) e os de flashcards estudados
// (syncFlashcardStudies), ao listar.
import type { MentorNotification, MentorNotificationList } from '../src/lib/notification-types';
import type { AuthUser } from './auth';
import { newId, nowIso, type Db } from './db';
import { HIT } from './flashcards';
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
  assignment_id: string | null;
  ref_id: string;
  title: string;
  detail?: string | null;
  resolved: number;
  correct: number;
  /** Quando aconteceu (padrão: agora). */
  created_at?: string;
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
      n.detail ?? null, n.resolved, n.correct, n.created_at ?? nowIso())
    .run();
}

/** Pausa sem responder que encerra um estudo de flashcards (e libera o aviso dele). */
export const FLASHCARD_PAUSE_MINUTES = 15;
/** Estudos mais antigos que isso não geram aviso (evita despejar o histórico no primeiro uso). */
export const FLASHCARD_LOOKBACK_DAYS = 3;

interface ReviewRow {
  student_id: string;
  assignment_id: string | null;
  card_id: string;
  subject: string;
  hit: number;
  reviewed_at: string;
}

/**
 * Um aviso por estudo de flashcards: respostas do aluno com menos de FLASHCARD_PAUSE_MINUTES entre uma e
 * outra. Só avisa depois da pausa, para não mandar um aviso por card. Cada consulta parte do fim do último
 * estudo avisado (created_at do aviso), então nada é contado duas vezes. O treino livre não grava respostas
 * e por isso não gera aviso.
 */
export async function syncFlashcardStudies(db: Db, now = new Date()): Promise<void> {
  const since = new Date(now.getTime() - FLASHCARD_LOOKBACK_DAYS * 86_400_000).toISOString();
  const { results } = await db
    .prepare(
      `SELECT u.id AS student_id, r.card_id, f.subject, ${HIT} AS hit, r.reviewed_at,
         (SELECT a.id FROM plan_assignments a WHERE a.student_id = u.id AND a.status = 'active' LIMIT 1) AS assignment_id
       FROM users u
       CROSS JOIN flashcard_reviews r ON r.student_id = u.id AND r.reviewed_at > MAX(?, COALESCE(
         (SELECT MAX(n.created_at) FROM mentor_notifications n WHERE n.student_id = u.id AND n.kind = 'flashcards'), ''))
       JOIN flashcards f ON f.id = r.card_id
       WHERE u.role = 'student'
       ORDER BY u.id, r.reviewed_at`,
    )
    .bind(since)
    .all<ReviewRow>();

  const pause = FLASHCARD_PAUSE_MINUTES * 60_000;
  const studies: ReviewRow[][] = [];
  for (const r of results) {
    const current = studies[studies.length - 1];
    const last = current?.[current.length - 1];
    if (last && last.student_id === r.student_id && Date.parse(r.reviewed_at) - Date.parse(last.reviewed_at) < pause) {
      current.push(r);
    } else studies.push([r]);
  }

  for (const study of studies) {
    const { student_id, assignment_id, reviewed_at: end } = study[study.length - 1];
    if (now.getTime() - Date.parse(end) < pause) continue; // ainda estudando
    const subjects = new Map<string, Set<string>>();
    for (const r of study) subjects.set(r.subject, (subjects.get(r.subject) ?? new Set()).add(r.card_id));
    const cards = new Set(study.map((r) => r.card_id)).size;
    await addNotification(db, {
      kind: 'flashcards',
      student_id,
      assignment_id,
      ref_id: `cards:${student_id}:${end}`,
      title: `${cards} ${cards === 1 ? 'flashcard' : 'flashcards'}`,
      detail: [...subjects]
        .sort((a, b) => b[1].size - a[1].size)
        .map(([subject, ids]) => (subjects.size > 1 ? `${subject} (${ids.size})` : subject))
        .join(', '),
      resolved: study.length,
      correct: study.filter((r) => Number(r.hit) === 1).length,
      created_at: end,
    });
  }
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
    await syncFlashcardStudies(this.db);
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
