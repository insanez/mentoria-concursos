// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { PHOTO_MAX_BASE64 } from '../src/lib/photo';
import type { RankingResult } from '../src/lib/ranking';
import { handleApi, type AppEnv } from './app';
import { hashPassword } from './crypto';
import { createTestDb } from './test/sqlite-d1';

const BASE = 'https://m.example.com';
const JPEG = btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4));
const PNG = btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4));
let env: AppEnv;
let db: ReturnType<typeof createTestDb>;
let mentor: string;
let ana: string;
let bruno: string;

const post = (path: string, body: unknown, cookie = '') =>
  handleApi(
    new Request(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(body) }),
    env,
  );
const login = async (email: string, password: string) => (await post('/api/auth/login', { email, password })).headers.get('Set-Cookie')!.split(';')[0];
const status = async (cookie: string, method: string, ...args: unknown[]) => (await post('/api/rpc', { method, args }, cookie)).status;
async function ok<T>(cookie: string, method: string, ...args: unknown[]): Promise<T> {
  const res = await post('/api/rpc', { method, args }, cookie);
  expect(res.status).toBe(200);
  return ((await res.json()) as { result: T }).result;
}
const image = (id: string, cookie = '') => handleApi(new Request(`${BASE}/api/photos/${id}`, { headers: { Cookie: cookie } }), env);
type Data = { photos: Record<string, string> };

beforeEach(async () => {
  db = createTestDb();
  env = { DB: db };
  const insert = db.raw.prepare('INSERT INTO users (id, role, full_name, email, password_hash) VALUES (?, ?, ?, ?, ?)');
  insert.run('mentor-1', 'mentor', 'Mentor', 'mentor@x.com', await hashPassword('senha-mentor'));
  insert.run('aluno-1', 'student', 'Ana Lima', 'ana@x.com', await hashPassword('1234'));
  insert.run('aluno-2', 'student', 'Bruno Soares', 'bruno@x.com', await hashPassword('1234'));
  mentor = await login('mentor@x.com', 'senha-mentor');
  ana = await login('ana@x.com', '1234');
  bruno = await login('bruno@x.com', '1234');
});

describe('foto de perfil', () => {
  it('aluno coloca a foto, e colegas e mentor a veem sem o id dele no ranking', async () => {
    const id = await ok<string>(ana, 'setProfilePhoto', JPEG);
    const res = await image(id, bruno);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/jpeg');
    expect(new Uint8Array(await res.arrayBuffer())).toHaveLength(8);

    const r = await ok<RankingResult>(bruno, 'getRanking');
    for (const rows of [r.rows, r.week.rows, r.month.rows]) {
      expect(rows.find((x) => x.name === 'Ana L.')?.photo).toBe(id);
      expect(rows.find((x) => x.is_me)?.photo).toBeUndefined();
    }
    expect(JSON.stringify(r)).not.toContain('aluno-1');
    expect((await ok<Data>(mentor, 'fetchAllData')).photos).toEqual({ 'aluno-1': id });
    expect((await ok<Data>(ana, 'fetchAllData')).photos).toEqual({ 'aluno-1': id });
    expect((await ok<Data>(bruno, 'fetchAllData')).photos).toEqual({});
  });

  it('trocar a foto muda o endereço e apaga a anterior', async () => {
    const first = await ok<string>(ana, 'setProfilePhoto', JPEG);
    const second = await ok<string>(ana, 'setProfilePhoto', JPEG);
    expect(second).not.toBe(first);
    expect((await image(first, ana)).status).toBe(404);
    expect((await image(second, ana)).status).toBe(200);
  });

  it('exige login, e a foto de quem está fora do ranking só abre para o dono e o mentor', async () => {
    const id = await ok<string>(ana, 'setProfilePhoto', JPEG);
    expect((await image(id)).status).toBe(401);
    await ok(mentor, 'setRankingHidden', 'aluno-1', true);
    expect((await image(id, bruno)).status).toBe(404);
    expect((await image(id, ana)).status).toBe(200);
    expect((await image(id, mentor)).status).toBe(200);
  });

  it('recusa arquivo que não é JPEG, grande demais ou enviado pelo mentor', async () => {
    expect(await status(ana, 'setProfilePhoto', PNG)).toBe(400);
    expect(await status(ana, 'setProfilePhoto', '<svg onload=alert(1)>')).toBe(400);
    expect(await status(ana, 'setProfilePhoto', null)).toBe(400);
    expect(await status(ana, 'setProfilePhoto', JPEG + 'A'.repeat(PHOTO_MAX_BASE64))).toBe(413);
    expect(await status(mentor, 'setProfilePhoto', JPEG)).toBe(403);
    expect(await status('', 'setProfilePhoto', JPEG)).toBe(401);
  });

  it('cada aluno tira só a própria foto; o mentor tira a de qualquer um', async () => {
    const id = await ok<string>(ana, 'setProfilePhoto', JPEG);
    expect(await status(bruno, 'removeProfilePhoto', 'aluno-1')).toBe(403);
    expect((await image(id, ana)).status).toBe(200);
    await ok(ana, 'removeProfilePhoto');
    expect((await image(id, ana)).status).toBe(404);
    await ok(ana, 'setProfilePhoto', JPEG);
    expect(await status(mentor, 'removeProfilePhoto')).toBe(400);
    await ok(mentor, 'removeProfilePhoto', 'aluno-1');
    expect((await ok<Data>(ana, 'fetchAllData')).photos).toEqual({});
  });
});
