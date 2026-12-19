// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { handleApi, type AppEnv } from './app';
import { hashPassword } from './crypto';
import { handleTecProxy, rewriteSetCookie, tecCookieHeader, toProxyUrl } from './tec-proxy';
import { createTestDb } from './test/sqlite-d1';

const BASE = 'https://mentoria.example.com';
let env: AppEnv;
let db: ReturnType<typeof createTestDb>;

async function loginAs(email: string, password: string) {
  const res = await handleApi(
    new Request(`${BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    }),
    env,
  );
  expect(res.status).toBe(200);
  return res.headers.get('Set-Cookie')!.split(';')[0];
}

beforeEach(async () => {
  db = createTestDb();
  env = { DB: db };
  const insert = db.raw.prepare('INSERT INTO users (id, role, full_name, email, password_hash) VALUES (?, ?, ?, ?, ?)');
  insert.run('mentor-1', 'mentor', 'Mentor', 'mentor@x.com', await hashPassword('senha-mentor'));
  insert.run('aluno-1', 'student', 'Aluno', 'aluno@x.com', await hashPassword('senha-aluno'));
});

describe('endereços do espelho do TEC', () => {
  it('leva links do TEC para /tec e deixa os de outros sites', () => {
    expect(toProxyUrl('https://www.tecconcursos.com.br/questoes/cadernos/1?x=2')).toBe('/tec/questoes/cadernos/1?x=2');
    expect(toProxyUrl('//www.tecconcursos.com.br/login')).toBe('/tec/login');
    expect(toProxyUrl('/js/app.js')).toBe('/tec/js/app.js');
    expect(toProxyUrl('/tec/login')).toBe('/tec/login');
    expect(toProxyUrl('https://cdn.tecconcursos.com.br/js/a.js')).toBe('https://cdn.tecconcursos.com.br/js/a.js');
    expect(toProxyUrl('relativo.html')).toBe('relativo.html');
  });

  it('prende os cookies do TEC em /tec/ e nunca manda o cookie da Mentoria', () => {
    expect(rewriteSetCookie('JSESSIONID=abc; Domain=.tecconcursos.com.br; Path=/; Secure; HttpOnly')).toBe(
      'JSESSIONID=abc; Path=/tec/; Secure; HttpOnly',
    );
    expect(tecCookieHeader(`mentoria_session=${'a'.repeat(64)}; JSESSIONID=abc`)).toBe('JSESSIONID=abc');
    expect(tecCookieHeader(`mentoria_session=${'a'.repeat(64)}`)).toBeNull();
  });
});

describe('espelho do TEC', () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fakeTec = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const headers = new Headers({ 'Content-Type': 'application/json', Location: 'https://www.tecconcursos.com.br/login' });
    headers.append('Set-Cookie', 'JSESSIONID=xyz; Path=/; Domain=.tecconcursos.com.br; HttpOnly');
    return new Response('{"acertou":true}', { status: 302, headers });
  }) as unknown as typeof fetch;

  beforeEach(() => {
    calls.length = 0;
  });

  it('recusa quem não é mentor (sem login e aluno) sem chamar o TEC', async () => {
    const anon = await handleTecProxy(new Request(`${BASE}/tec/`), db, fakeTec);
    expect(anon.status).toBe(403);
    const student = await loginAs('aluno@x.com', 'senha-aluno');
    const res = await handleTecProxy(new Request(`${BASE}/tec/`, { headers: { Cookie: student } }), db, fakeTec);
    expect(res.status).toBe(403);
    expect(calls).toHaveLength(0);
  });

  it('busca no TEC para o mentor, sem o cookie da Mentoria, e reescreve cookie e redirecionamento', async () => {
    const mentor = await loginAs('mentor@x.com', 'senha-mentor');
    const res = await handleTecProxy(
      new Request(`${BASE}/tec/questoes/responder?id=9`, {
        method: 'POST',
        headers: { Cookie: `${mentor}; JSESSIONID=old`, 'Content-Type': 'application/json', Referer: `${BASE}/tec/questoes/cadernos/1` },
        body: '{"alternativa":"C"}',
      }),
      db,
      fakeTec,
    );
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://www.tecconcursos.com.br/questoes/responder?id=9');
    const sent = new Headers(calls[0].init.headers);
    expect(sent.get('cookie')).toBe('JSESSIONID=old');
    expect(sent.get('origin')).toBe('https://www.tecconcursos.com.br');
    expect(sent.get('referer')).toBe('https://www.tecconcursos.com.br/questoes/cadernos/1');
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe('/tec/login');
    expect(res.headers.get('Set-Cookie')).toBe('JSESSIONID=xyz; Path=/tec/; HttpOnly');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });
});

describe('CSP do espelho', () => {
  it('libera o login do TEC (reCAPTCHA) sem abrir a API da Mentoria', async () => {
    const { proxiedCsp } = await import('./tec-proxy');
    const csp = proxiedCsp(BASE);
    expect(csp).toContain(`connect-src ${BASE}/tec/ `);
    expect(csp).toContain('https://www.google.com');
    expect(csp).not.toMatch(new RegExp(`${BASE.replace(/\./g, '\\.')}(/api|\\s|;)`));
  });
});
