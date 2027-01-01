// Foto de perfil do aluno (aparece dentro do brasão). O aluno põe, troca e tira a própria; o mentor só tira.
import { PHOTO_MAX_BASE64 } from '../src/lib/photo';
import type { AuthUser } from './auth';
import { newId, nowIso, type Db } from './db';
import { HttpError } from './http';

export const PHOTO_RPC_METHODS = ['setProfilePhoto', 'removeProfilePhoto'] as const;
export type PhotoRpcMethod = (typeof PHOTO_RPC_METHODS)[number];

/** Código da foto de cada aluno que tem uma (ou só de `studentId`). */
export async function photoIds(db: Db, studentId: string | null): Promise<Record<string, string>> {
  const sql = 'SELECT student_id, photo_id FROM profile_photos';
  const query = studentId ? db.prepare(`${sql} WHERE student_id = ?`).bind(studentId) : db.prepare(sql);
  const { results } = await query.all<{ student_id: string; photo_id: string }>();
  return Object.fromEntries(results.map((r) => [r.student_id, r.photo_id]));
}

function decodeBase64(data: string): Uint8Array<ArrayBuffer> | null {
  try {
    return Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

/** Imagem em si: só para quem está logado; o aluno não abre a foto de quem está fora do ranking. */
export async function photoResponse(db: Db, user: AuthUser, photoId: string): Promise<Response> {
  const row = await db
    .prepare(
      `SELECT p.student_id, p.data, h.student_id AS hidden FROM profile_photos p
       LEFT JOIN ranking_hidden h ON h.student_id = p.student_id WHERE p.photo_id = ?`,
    )
    .bind(photoId)
    .first<{ student_id: string; data: string; hidden: string | null }>();
  const allowed = row && (user.role === 'mentor' || row.student_id === user.id || !row.hidden);
  const bytes = allowed ? decodeBase64(row.data) : null;
  if (!bytes) throw new HttpError(404, 'Foto não encontrada.');
  return new Response(bytes, {
    headers: {
      'Content-Type': 'image/jpeg',
      'X-Content-Type-Options': 'nosniff',
      // O código muda a cada envio, então a foto pode ficar guardada no aparelho.
      'Cache-Control': 'private, max-age=86400',
    },
  });
}

export class PhotoService {
  private readonly db: Db;
  private readonly user: AuthUser;

  constructor(db: Db, user: AuthUser) {
    this.db = db;
    this.user = user;
  }

  /** Recebe o JPEG em base64 (sem o prefixo data:). Substitui a foto anterior. */
  async setProfilePhoto(data: unknown): Promise<string> {
    if (this.user.role !== 'student') throw new HttpError(403, 'Só o aluno coloca a própria foto.');
    if (typeof data !== 'string' || !data) throw new HttpError(400, 'Envie uma foto.');
    if (data.length > PHOTO_MAX_BASE64) throw new HttpError(413, 'A foto ficou grande demais. Tente outra.');
    const bytes = decodeBase64(data);
    if (!bytes || bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
      throw new HttpError(400, 'Formato de foto inválido.');
    }
    const photoId = newId();
    await this.db
      .prepare(
        `INSERT INTO profile_photos (student_id, photo_id, data, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (student_id) DO UPDATE SET photo_id = excluded.photo_id, data = excluded.data, updated_at = excluded.updated_at`,
      )
      .bind(this.user.id, photoId, data, nowIso())
      .run();
    return photoId;
  }

  /** O aluno tira a própria foto; o mentor tira a de qualquer aluno. */
  async removeProfilePhoto(studentId?: unknown): Promise<void> {
    const target = this.user.role === 'mentor' ? studentId : (studentId ?? this.user.id);
    if (typeof target !== 'string' || !target) throw new HttpError(400, 'Aluno inválido.');
    if (this.user.role !== 'mentor' && target !== this.user.id) throw new HttpError(403, 'Você só pode tirar a própria foto.');
    await this.db.prepare('DELETE FROM profile_photos WHERE student_id = ?').bind(target).run();
  }
}
