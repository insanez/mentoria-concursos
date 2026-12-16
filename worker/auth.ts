import type { Profile, UserRole } from '../src/types/database';
import { hashPassword, randomToken, sha256Hex, verifyPassword } from './crypto';
import { nowIso, type Db } from './db';
import { HttpError } from './http';

export const SESSION_COOKIE = 'mentoria_session';
const SESSION_DAYS = 30;

export interface AuthUser {
  id: string;
  role: UserRole;
  full_name: string;
  email: string;
  created_at: string;
}

interface UserRow extends AuthUser {
  password_hash: string;
}

export function toProfile(user: AuthUser): Profile {
  return {
    id: user.id,
    role: user.role,
    full_name: user.full_name,
    email: user.email,
    created_at: user.created_at,
  };
}

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('Cookie') ?? '';
  for (const part of header.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return rest.join('=') || null;
  }
  return null;
}

export function sessionCookie(token: string, request: Request): string {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}${secure}`;
}

export function clearedSessionCookie(request: Request): string {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`;
}

export async function getSessionUser(
  db: Db,
  request: Request,
): Promise<AuthUser | null> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  const tokenHash = await sha256Hex(token);
  const row = await db
    .prepare(
      `SELECT u.id, u.role, u.full_name, u.email, u.created_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .bind(tokenHash, nowIso())
    .first<AuthUser>();
  return row ?? null;
}

export async function requireUser(db: Db, request: Request): Promise<AuthUser> {
  const user = await getSessionUser(db, request);
  if (!user) throw new HttpError(401, 'Sessão expirada. Entre novamente.');
  return user;
}

// Hash fixo para gastar o mesmo tempo quando o e-mail não existe (evita
// descobrir quais e-mails estão cadastrados pelo tempo de resposta).
let dummyHash: Promise<string> | null = null;

export async function login(
  db: Db,
  email: string,
  password: string,
): Promise<{ user: AuthUser; token: string }> {
  const normalized = email.trim().toLowerCase();
  const row = await db
    .prepare(
      'SELECT id, role, full_name, email, created_at, password_hash FROM users WHERE email = ?',
    )
    .bind(normalized)
    .first<UserRow>();

  if (!row) {
    dummyHash ??= hashPassword('senha-inexistente');
    await verifyPassword(password, await dummyHash);
    throw new HttpError(401, 'E-mail ou senha inválidos.');
  }
  if (!(await verifyPassword(password, row.password_hash))) {
    throw new HttpError(401, 'E-mail ou senha inválidos.');
  }

  const token = randomToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000).toISOString();
  await db.batch([
    // Limpa sessões vencidas deste usuário a cada login.
    db
      .prepare('DELETE FROM sessions WHERE user_id = ? AND expires_at <= ?')
      .bind(row.id, nowIso()),
    db
      .prepare(
        'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)',
      )
      .bind(await sha256Hex(token), row.id, expires),
  ]);

  const { password_hash: _ignored, ...user } = row;
  void _ignored;
  return { user, token };
}

/**
 * Primeiro acesso: cria a conta do mentor quando ainda não existe nenhum mentor.
 * Só funciona para o e-mail configurado em BOOTSTRAP_MENTOR_EMAIL.
 */
export async function needsFirstMentor(db: Db, bootstrapEmail: string | undefined): Promise<boolean> {
  if (!bootstrapEmail?.trim()) return false;
  const row = await db.prepare("SELECT 1 AS ok FROM users WHERE role = 'mentor' LIMIT 1").first();
  return !row;
}

export async function createFirstMentor(
  db: Db,
  bootstrapEmail: string | undefined,
  input: { email: string; fullName: string; password: string },
): Promise<{ user: AuthUser; token: string }> {
  const allowed = bootstrapEmail?.trim().toLowerCase();
  const email = input.email.trim().toLowerCase();
  const fullName = input.fullName.trim();
  if (!allowed) throw new HttpError(404, 'Primeiro acesso desativado.');
  if (!(await needsFirstMentor(db, allowed))) {
    throw new HttpError(409, 'O mentor já foi cadastrado. Entre com e-mail e senha.');
  }
  if (email !== allowed) {
    throw new HttpError(403, 'Este e-mail não está autorizado a fazer o primeiro acesso.');
  }
  if (!fullName) throw new HttpError(400, 'Informe o seu nome.');
  if (input.password.length < 8) throw new HttpError(400, 'A senha precisa ter ao menos 8 caracteres.');

  // O WHERE NOT EXISTS garante que só um mentor é criado, mesmo com dois envios simultâneos.
  await db
    .prepare(
      `INSERT INTO users (id, role, full_name, email, password_hash)
       SELECT ?, 'mentor', ?, ?, ?
       WHERE NOT EXISTS (SELECT 1 FROM users WHERE role = 'mentor')`,
    )
    .bind(crypto.randomUUID(), fullName, email, await hashPassword(input.password))
    .run();

  return login(db, email, input.password);
}

export async function logout(db: Db, request: Request): Promise<void> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return;
  await db
    .prepare('DELETE FROM sessions WHERE token_hash = ?')
    .bind(await sha256Hex(token))
    .run();
}
