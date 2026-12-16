import type { InvitePublicInfo, InviteSummary } from '../src/lib/api-types';
import { login, type AuthUser } from './auth';
import { hashPassword, randomToken, sha256Hex } from './crypto';
import { newId, nowIso, type Db } from './db';
import { HttpError } from './http';

const DEFAULT_DAYS = 7;
const MAX_DAYS = 30;

interface InviteRow {
  id: string;
  exam_id: string | null;
  full_name: string | null;
  email: string | null;
  copy_goals_from: string | null;
  created_by: string;
  created_at: string;
  expires_at: string;
  used_at: string | null;
  used_by: string | null;
  revoked_at: string | null;
}

function statusOf(row: InviteRow): InviteSummary['status'] {
  if (row.used_at) return 'usado';
  if (row.revoked_at) return 'cancelado';
  if (row.expires_at <= nowIso()) return 'expirado';
  return 'pendente';
}

function toSummary(row: InviteRow): InviteSummary {
  return {
    id: row.id,
    exam_id: row.exam_id,
    full_name: row.full_name,
    email: row.email,
    created_at: row.created_at,
    expires_at: row.expires_at,
    used_at: row.used_at,
    used_by: row.used_by,
    status: statusOf(row),
  };
}

/** Alunos podem usar senhas simples; o limite de tentativas de login protege. */
export const STUDENT_MIN_PASSWORD = 4;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cleanOptional(value: unknown, max = 200): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim().slice(0, max);
  return v || null;
}

// ------------------------------- mentor -------------------------------

export async function createInvite(
  db: Db,
  mentor: AuthUser,
  input: {
    examId?: unknown;
    fullName?: unknown;
    email?: unknown;
    copyGoalsFromStudentId?: unknown;
    days?: unknown;
  },
): Promise<{ token: string; invite: InviteSummary }> {
  const examId = cleanOptional(input?.examId);
  const fullName = cleanOptional(input?.fullName);
  const email = cleanOptional(input?.email)?.toLowerCase() ?? null;
  const copyFrom = cleanOptional(input?.copyGoalsFromStudentId);
  const daysRaw = Number(input?.days ?? DEFAULT_DAYS);
  const days = Number.isInteger(daysRaw) && daysRaw >= 1 && daysRaw <= MAX_DAYS ? daysRaw : DEFAULT_DAYS;

  if (email && !EMAIL_RE.test(email)) throw new HttpError(400, 'Informe um e-mail válido.');
  if (email) {
    const exists = await db.prepare('SELECT 1 AS ok FROM users WHERE email = ?').bind(email).first();
    if (exists) throw new HttpError(409, 'Já existe uma conta com este e-mail.');
  }
  if (examId) {
    const exam = await db.prepare('SELECT 1 AS ok FROM exams WHERE id = ?').bind(examId).first();
    if (!exam) throw new HttpError(404, 'Concurso não encontrado.');
  }
  if (copyFrom) {
    const st = await db.prepare("SELECT 1 AS ok FROM users WHERE id = ? AND role = 'student'").bind(copyFrom).first();
    if (!st) throw new HttpError(404, 'Aluno para copiar as metas não encontrado.');
  }

  const token = randomToken();
  const id = newId();
  const createdAt = nowIso();
  const expiresAt = new Date(Date.now() + days * 86400_000).toISOString();
  await db
    .prepare(
      `INSERT INTO invites (id, token_hash, exam_id, full_name, email, copy_goals_from, created_by, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(id, await sha256Hex(token), examId, fullName, email, copyFrom, mentor.id, createdAt, expiresAt)
    .run();

  const row = await db.prepare('SELECT * FROM invites WHERE id = ?').bind(id).first<InviteRow>();
  return { token, invite: toSummary(row!) };
}

export async function listInvites(db: Db): Promise<InviteSummary[]> {
  const { results } = await db
    .prepare('SELECT * FROM invites ORDER BY created_at DESC LIMIT 200')
    .all<InviteRow>();
  return results.map(toSummary);
}

export async function revokeInvite(db: Db, id: string): Promise<void> {
  await db
    .prepare('UPDATE invites SET revoked_at = ? WHERE id = ? AND used_at IS NULL AND revoked_at IS NULL')
    .bind(nowIso(), id)
    .run();
}

// ------------------------------- aluno (público) -------------------------------

async function findUsableInvite(db: Db, token: string): Promise<InviteRow> {
  if (!/^[0-9a-f]{64}$/.test(token)) throw new HttpError(404, 'Convite não encontrado.');
  const row = await db
    .prepare('SELECT * FROM invites WHERE token_hash = ?')
    .bind(await sha256Hex(token))
    .first<InviteRow>();
  if (!row) throw new HttpError(404, 'Convite não encontrado.');
  const status = statusOf(row);
  if (status === 'usado') throw new HttpError(410, 'Este convite já foi usado. Entre com o seu e-mail e senha.');
  if (status === 'cancelado') throw new HttpError(410, 'Este convite foi cancelado. Peça um novo ao seu mentor.');
  if (status === 'expirado') throw new HttpError(410, 'Este convite expirou. Peça um novo ao seu mentor.');
  return row;
}

export async function getInvitePublic(db: Db, token: string): Promise<InvitePublicInfo> {
  const row = await findUsableInvite(db, token);
  const exam = row.exam_id
    ? await db.prepare('SELECT name FROM exams WHERE id = ?').bind(row.exam_id).first<{ name: string }>()
    : null;
  const mentor = await db.prepare('SELECT full_name FROM users WHERE id = ?').bind(row.created_by).first<{ full_name: string }>();
  return {
    fullName: row.full_name,
    email: row.email,
    examName: exam?.name ?? null,
    mentorName: mentor?.full_name ?? null,
    expiresAt: row.expires_at,
  };
}

export async function acceptInvite(
  db: Db,
  token: string,
  input: { fullName?: unknown; email?: unknown; password?: unknown },
): Promise<{ user: AuthUser; token: string }> {
  const invite = await findUsableInvite(db, token);
  const fullName = cleanOptional(input?.fullName) ?? '';
  const email = (cleanOptional(input?.email) ?? '').toLowerCase();
  const password = typeof input?.password === 'string' ? input.password : '';

  if (!fullName) throw new HttpError(400, 'Informe o seu nome.');
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Informe um e-mail válido.');
  if (invite.email && invite.email.toLowerCase() !== email) {
    throw new HttpError(403, 'Este convite foi feito para outro e-mail.');
  }
  if (password.length < STUDENT_MIN_PASSWORD) {
    throw new HttpError(400, `A senha precisa ter ao menos ${STUDENT_MIN_PASSWORD} caracteres.`);
  }
  const exists = await db.prepare('SELECT 1 AS ok FROM users WHERE email = ?').bind(email).first();
  if (exists) throw new HttpError(409, 'Já existe uma conta com este e-mail. Entre com a sua senha.');

  const userId = newId();
  const now = nowIso();
  const valid = 'id = ? AND used_at IS NULL AND revoked_at IS NULL AND expires_at > ?';

  // Tudo numa transação. Cada comando confere de novo se o convite ainda vale,
  // então dois aceites ao mesmo tempo nunca criam duas contas.
  await db.batch([
    db
      .prepare(
        `INSERT INTO users (id, role, full_name, email, password_hash, created_at)
         SELECT ?, 'student', ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM invites WHERE ${valid})`,
      )
      .bind(userId, fullName, email, await hashPassword(password), now, invite.id, now),
    db
      .prepare(
        `INSERT INTO student_plans (id, student_id, mentor_id, exam_id)
         SELECT ?, ?, created_by, exam_id FROM invites
         WHERE ${valid} AND EXISTS (SELECT 1 FROM users WHERE id = ?)`,
      )
      .bind(newId(), userId, invite.id, now, userId),
    db
      .prepare(
        `INSERT INTO study_activities (id, student_id, topic_id, activity_type, target_questions, links, guidance, sort_order, created_at, updated_at)
         SELECT lower(hex(randomblob(16))), ?, a.topic_id, a.activity_type, a.target_questions, a.links, a.guidance, a.sort_order, ?, ?
         FROM study_activities a
         WHERE a.student_id = (SELECT copy_goals_from FROM invites WHERE ${valid})
           AND EXISTS (SELECT 1 FROM users WHERE id = ?)`,
      )
      .bind(userId, now, now, invite.id, now, userId),
    db
      .prepare(`UPDATE invites SET used_at = ?, used_by = ? WHERE ${valid} AND EXISTS (SELECT 1 FROM users WHERE id = ?)`)
      .bind(now, userId, invite.id, now, userId),
  ]);

  const created = await db.prepare('SELECT 1 AS ok FROM users WHERE id = ?').bind(userId).first();
  if (!created) throw new HttpError(410, 'Este convite não é mais válido. Peça um novo ao seu mentor.');

  return login(db, email, password);
}
