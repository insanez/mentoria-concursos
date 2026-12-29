// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import type { MentorDecks } from '../src/lib/flashcard-deck';
import type { Flashcard, FlashcardList, MentorCardDetail, MentorCardPage } from '../src/lib/flashcard-types';
import { handleApi, type AppEnv } from './app';
import { hashPassword } from './crypto';
import plans from './data/planos_mentoria_pcpe_pppe.json';
import { createTestDb } from './test/sqlite-d1';

const BASE = 'https://mentoria.example.com';
let env: AppEnv;
let db: ReturnType<typeof createTestDb>;
let mentor: string;
let student: string;
let other: string;

async function call(path: string, body?: unknown, cookie?: string) {
  const res = await handleApi(
    new Request(`${BASE}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
  );
  return { status: res.status, data: (await res.json()) as Record<string, unknown>, setCookie: res.headers.get('Set-Cookie') };
}

async function loginAs(email: string, password: string) {
  const res = await call('/api/auth/login', { email, password });
  expect(res.status).toBe(200);
  return res.setCookie!.split(';')[0];
}

async function rpc<T = unknown>(cookie: string, method: string, ...args: unknown[]) {
  const res = await call('/api/rpc', { method, args }, cookie);
  return { status: res.status, result: res.data.result as T, error: res.data.error as string | undefined };
}

async function ok<T = unknown>(cookie: string, method: string, ...args: unknown[]): Promise<T> {
  const res = await rpc<T>(cookie, method, ...args);
  if (res.status !== 200) throw new Error(`${method}: ${res.status} ${res.error}`);
  return res.result;
}

const ceCard = {
  subject: 'Direito Penal',
  topic: 'Crimes contra a administração pública',
  kind: 'ce',
  front_html: 'O funcionário que se apropria <b>comete peculato-furto</b>.<script>alert(1)</script>',
  comment_html: '<span style="background-color: rgb(187, 247, 208)">peculato-apropriação</span>',
  answer: 'E',
  origin: 'wrong',
};

beforeEach(async () => {
  db = createTestDb();
  env = { DB: db };
  const insert = db.raw.prepare('INSERT INTO users (id, role, full_name, email, password_hash) VALUES (?, ?, ?, ?, ?)');
  insert.run('mentor-1', 'mentor', 'Mentor', 'mentor@x.com', await hashPassword('senha-mentor'));
  insert.run('aluno-1', 'student', 'Aluno', 'aluno@x.com', await hashPassword('1234'));
  insert.run('aluno-2', 'student', 'Outro', 'outro@x.com', await hashPassword('1234'));
  mentor = await loginAs('mentor@x.com', 'senha-mentor');
  student = await loginAs('aluno@x.com', '1234');
  other = await loginAs('outro@x.com', '1234');
});

describe('flashcards', () => {
  it('aluno cria um card certo/errado com HTML higienizado', async () => {
    const card = await ok<Flashcard>(student, 'createFlashcard', ceCard);
    expect(card).toMatchObject({ kind: 'ce', answer: 'E', state: 'new', student_id: 'aluno-1', origin: 'wrong' });
    expect(card.front_html).toBe('O funcionário que se apropria <b>comete peculato-furto</b>.');
    expect(card.comment_html).toBe('<span style="background-color:#bbf7d0">peculato-apropriação</span>');
    const list = await ok<FlashcardList>(student, 'listFlashcards');
    expect(list.cards).toHaveLength(1);
    expect(Date.parse(list.day_end) - Date.parse(list.day_start)).toBe(86_400_000);
  });

  it('valida múltipla escolha e pergunta aberta', async () => {
    const mc = await ok<Flashcard>(student, 'createFlashcard', {
      subject: 'Processo Penal',
      kind: 'mc',
      front_html: 'Prazo do inquérito com indiciado preso:',
      options: ['5 dias', '10 dias', '15 dias'],
      answer: 1,
    });
    expect(mc.options).toEqual(['5 dias', '10 dias', '15 dias']);
    expect(mc.answer).toBe('1');
    expect((await rpc(student, 'createFlashcard', { ...ceCard, kind: 'mc', options: ['só uma'], answer: 0 })).status).toBe(400);
    expect((await rpc(student, 'createFlashcard', { ...ceCard, kind: 'mc', options: ['a', ''], answer: 0 })).status).toBe(400);
    expect((await rpc(student, 'createFlashcard', { ...ceCard, answer: 'X' })).status).toBe(400);
    expect((await rpc(student, 'createFlashcard', { ...ceCard, front_html: '<b> </b>' })).status).toBe(400);
    expect((await rpc(student, 'createFlashcard', { ...ceCard, kind: 'open', back_html: '' })).status).toBe(400);
    const open = await ok<Flashcard>(student, 'createFlashcard', { ...ceCard, kind: 'open', back_html: 'Peculato-apropriação' });
    expect(open.answer).toBeNull();
  });

  it('aceita como assunto o nome de qualquer bloco dos modelos, mesmo o bloco único de Português', async () => {
    const topics = plans.plans.flatMap((p) => p.disciplines.flatMap((d) => d.blocks.map((b) => b.topic)));
    const longest = topics.reduce((a, b) => (b.length > a.length ? b : a));
    expect(longest.length).toBeGreaterThan(200);
    const card = await ok<Flashcard>(student, 'createFlashcard', { ...ceCard, topic: longest, origin: 'doubt' });
    expect(card.topic).toBe(longest);

    const res = await rpc(student, 'createFlashcard', { ...ceCard, topic: 'x'.repeat(2001) });
    expect(res.status).toBe(400);
    expect(res.error).toBe('O assunto passou do limite de 2000 caracteres.');
  });

  it('revisão segue o SM-2 e erro vira "Errei"', async () => {
    const card = await ok<Flashcard>(student, 'createFlashcard', ceCard);
    const easy = await ok<Flashcard>(student, 'reviewFlashcard', card.id, { rating: 4, correct: true });
    expect(easy).toMatchObject({ state: 'review', interval_days: 4, reps: 1 });
    const wrong = await ok<Flashcard>(student, 'reviewFlashcard', card.id, { rating: 3, correct: false });
    expect(wrong).toMatchObject({ state: 'relearning', lapses: 1, ease: 2.3 });
    const list = await ok<FlashcardList>(student, 'listFlashcards');
    expect(list.reviewed_today).toBe(2);
  });

  it('intervalo limitado à data da prova do concurso', async () => {
    const examDate = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    db.raw.prepare("INSERT INTO exams (id, name, exam_date) VALUES ('ex-1', 'PCPE', ?)").run(examDate);
    db.raw.prepare("INSERT INTO student_plans (id, student_id, exam_id) VALUES ('sp-1', 'aluno-1', 'ex-1')").run();
    const card = await ok<Flashcard>(student, 'createFlashcard', ceCard);
    db.raw.prepare("UPDATE flashcards SET state = 'review', interval_days = 30 WHERE id = ?").run(card.id);
    const next = await ok<Flashcard>(student, 'reviewFlashcard', card.id, { rating: 3, correct: true });
    const list = await ok<FlashcardList>(student, 'listFlashcards');
    expect(list.exam_date).toBe(examDate);
    expect(next.due_at).toBe(list.cap_at);
    expect(next.interval_days).toBeLessThanOrEqual(4);
  });

  it('aluno não mexe nos cards de outro aluno; mentor só lê', async () => {
    const card = await ok<Flashcard>(student, 'createFlashcard', ceCard);
    expect((await rpc(other, 'updateFlashcard', card.id, ceCard)).status).toBe(404);
    expect((await rpc(other, 'reviewFlashcard', card.id, { rating: 3 })).status).toBe(404);
    expect((await rpc(other, 'deleteFlashcard', card.id)).status).toBe(404);
    expect((await ok<FlashcardList>(other, 'listFlashcards', 'aluno-1')).cards).toHaveLength(0);
    expect((await rpc(mentor, 'createFlashcard', ceCard)).status).toBe(403);
    expect((await rpc(mentor, 'reviewFlashcard', card.id, { rating: 3 })).status).toBe(403);
    expect((await ok<FlashcardList>(mentor, 'listFlashcards', 'aluno-1')).cards).toHaveLength(1);
    expect((await rpc(mentor, 'listFlashcards')).status).toBe(400);
  });

  it('edita, suspende, reinicia e apaga', async () => {
    const card = await ok<Flashcard>(student, 'createFlashcard', ceCard);
    await ok(student, 'reviewFlashcard', card.id, { rating: 4, correct: true });
    const edited = await ok<Flashcard>(student, 'updateFlashcard', card.id, { ...ceCard, answer: 'C', topic: '' });
    expect(edited).toMatchObject({ answer: 'C', topic: null, state: 'review' });
    expect((await ok<Flashcard>(student, 'setFlashcardSuspended', card.id, true)).suspended).toBe(true);
    expect((await rpc(student, 'reviewFlashcard', card.id, { rating: 3 })).status).toBe(409);
    const reset = await ok<Flashcard>(student, 'resetFlashcard', card.id);
    expect(reset).toMatchObject({ state: 'new', reps: 0, interval_days: 0 });
    await ok(student, 'deleteFlashcard', card.id);
    expect((await ok<FlashcardList>(student, 'listFlashcards')).cards).toHaveLength(0);
  });

  it('estatísticas: acertos, por matéria, permissões', async () => {
    const a = await ok<Flashcard>(student, 'createFlashcard', ceCard);
    const b = await ok<Flashcard>(student, 'createFlashcard', { ...ceCard, subject: 'Processo Penal', answer: 'C' });
    await ok(student, 'reviewFlashcard', a.id, { rating: 3, correct: false });
    await ok(student, 'reviewFlashcard', a.id, { rating: 3, correct: true });
    await ok(student, 'reviewFlashcard', b.id, { rating: 4, correct: true });
    const stats = await ok<import('../src/lib/flashcard-stats').FlashcardStats>(student, 'flashcardStats');
    expect(stats.today_stats).toEqual({ answered: 3, correct: 2 });
    expect(stats.streak).toBe(1);
    expect(stats.daily).toHaveLength(30);
    expect(stats.daily[29]).toMatchObject({ date: stats.today, total: 3, correct: 2 });
    expect(stats.subjects.map((s) => [s.subject, s.answered, s.correct])).toEqual([
      ['Direito Penal', 2, 1],
      ['Processo Penal', 1, 1],
    ]);
    expect(stats.hardest.map((h) => h.id)).toEqual([a.id]);
    expect(stats.ratings_month).toEqual({ again: 1, hard: 0, good: 1, easy: 1 });
    const fromMentor = await ok<import('../src/lib/flashcard-stats').FlashcardStats>(mentor, 'flashcardStats', 'aluno-1');
    expect(fromMentor.today_stats.answered).toBe(3);
    expect((await rpc(mentor, 'flashcardStats')).status).toBe(400);
    expect((await ok<import('../src/lib/flashcard-stats').FlashcardStats>(other, 'flashcardStats')).all_time.answered).toBe(0);
  });
});

describe('visão do mentor', () => {
  const DAY = 86_400_000;
  const page = (query: object, studentId = 'aluno-1') => ok<MentorCardPage>(mentor, 'mentorFlashcardPage', studentId, query);

  /** Insere direto no banco: `n` cards com created_at crescente. */
  function seed(n: number, over: Partial<Record<string, string | number | null>> = {}, prefix = 'c') {
    const stmt = db.raw.prepare(
      `INSERT INTO flashcards (id, student_id, subject, topic, kind, front_html, comment_html, origin, state, due_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (let i = 0; i < n; i += 1) {
      const at = new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString();
      const c = { student_id: 'aluno-1', subject: 'Direito Penal', topic: 'Peculato', kind: 'ce', front_html: `Card <b>${i}</b>`, comment_html: 'x', origin: 'wrong', state: 'new', due_at: at, ...over };
      stmt.run(`${prefix}${i}`, c.student_id, c.subject, c.topic, c.kind, c.front_html, c.comment_html, c.origin, c.state, c.due_at, at, at);
    }
  }
  function review(cardId: string, rating: number, correct: number | null, studentId = 'aluno-1') {
    db.raw
      .prepare("INSERT INTO flashcard_reviews (id, card_id, student_id, rating, correct, prev_state, interval_days, reviewed_at) VALUES (?, ?, ?, ?, ?, 'new', 0, ?)")
      .run(crypto.randomUUID(), cardId, studentId, rating, correct, new Date().toISOString());
  }

  it('pagina de 30 em 30 sem repetir nem pular, só com os dados da linha', async () => {
    seed(65);
    const a = await page({ subject: 'Direito Penal' });
    expect([a.rows.length, a.total, a.next_offset]).toEqual([30, 65, 30]);
    expect(Object.keys(a.rows[0]).sort()).toEqual(['due_at', 'errors', 'front', 'id', 'kind', 'origin', 'state', 'suspended']);
    expect(a.rows[0].front).toBe('Card 0');
    const b = await page({ subject: 'Direito Penal', offset: a.next_offset });
    const c = await page({ subject: 'Direito Penal', offset: b.next_offset });
    expect([c.rows.length, c.next_offset]).toEqual([5, null]);
    expect(new Set([...a.rows, ...b.rows, ...c.rows].map((r) => r.id)).size).toBe(65);
    expect((await page({ subject: 'Direito Penal', offset: 500 })).next_offset).toBeNull();
  });

  it('corta o enunciado longo em texto puro', async () => {
    seed(1, { front_html: `<p><b>${'a'.repeat(5000)}</b></p>` });
    expect((await page({ subject: 'Direito Penal' })).rows[0].front).toBe('a'.repeat(200));
  });

  it('separa matéria, assunto e "sem assunto", ignorando maiúsculas acentuadas', async () => {
    seed(2, { subject: 'LEGISLAÇÃO', topic: 'Ética' }, 'a');
    seed(1, { subject: 'Legislação', topic: 'ÉTICA' }, 'b');
    seed(1, { subject: 'Legislação', topic: null }, 'n');
    seed(1, { subject: 'Português', topic: 'Ética' }, 'p');
    expect((await page({ subject: 'legislação' })).total).toBe(4);
    expect((await page({ subject: 'Legislação', topic: 'Ética' })).total).toBe(3);
    expect((await page({ subject: 'Legislação', topic: null })).rows.map((r) => r.id)).toEqual(['n0']);
    expect((await page({ subject: 'Inexistente' })).total).toBe(0);
  });

  it('filtra por tipo, sem comentário e mais errados', async () => {
    seed(2, { kind: 'ce' }, 'ce');
    seed(1, { kind: 'mc', comment_html: '' }, 'mc');
    seed(1, { kind: 'open', comment_html: '<div><br></div><p>&nbsp;</p>' }, 'op');
    review('ce1', 1, 0);
    review('ce1', 3, 1);
    review('op0', 1, null);
    review('op0', 1, null);
    const ids = async (filter: string) => (await page({ subject: 'Direito Penal', filter })).rows.map((r) => r.id);
    expect((await ids('ce')).sort()).toEqual(['ce0', 'ce1']);
    expect(await ids('mc')).toEqual(['mc0']);
    expect(await ids('open')).toEqual(['op0']);
    expect((await ids('no_comment')).sort()).toEqual(['mc0', 'op0']);
    const wrong = await page({ subject: 'Direito Penal', filter: 'most_wrong' });
    expect(wrong.rows.map((r) => r.errors)).toEqual([2, 1, 0, 0]);
    expect(wrong.rows.slice(0, 2).map((r) => r.id)).toEqual(['op0', 'ce1']);
    expect((await rpc(mentor, 'mentorFlashcardPage', 'aluno-1', { subject: 'Direito Penal', filter: "ce' OR 1=1" })).status).toBe(400);
    expect((await rpc(mentor, 'mentorFlashcardPage', 'aluno-1', { subject: 'Direito Penal', offset: -1 })).status).toBe(400);
    expect((await rpc(mentor, 'mentorFlashcardPage', 'aluno-1', {})).status).toBe(400);
  });

  it('detalhe traz o card completo com revisões e erros', async () => {
    const card = await ok<Flashcard>(student, 'createFlashcard', { ...ceCard, kind: 'mc', options: ['<b>a</b>', 'b'], answer: 1 });
    await ok(student, 'reviewFlashcard', card.id, { rating: 3, correct: false });
    await ok(student, 'reviewFlashcard', card.id, { rating: 3, correct: true });
    const d = await ok<MentorCardDetail>(mentor, 'mentorFlashcardDetail', 'aluno-1', card.id);
    expect(d).toMatchObject({ answers: 2, errors: 1 });
    expect(d.card).toMatchObject({ id: card.id, options: ['<b>a</b>', 'b'], answer: '1', comment_html: card.comment_html, reps: 2 });
    expect(Date.parse(d.day_end) - Date.parse(d.day_start)).toBe(DAY);
  });

  it('baralhos vêm só com contagens, iguais às da lista do aluno', async () => {
    seed(3);
    seed(1, { state: 'review', due_at: new Date(Date.now() - 3 * DAY).toISOString(), topic: null }, 'r');
    const d = await ok<MentorDecks>(mentor, 'mentorFlashcardDecks', 'aluno-1');
    expect(d.totals).toEqual({ total: 4, fresh: 3, due: 1, overdue: 1, learned: 1 });
    expect(d.decks.map((x) => [x.subject, x.topics.map((t) => [t.topic, t.total])])).toEqual([['Direito Penal', [['Peculato', 3], [null, 1]]]]);
    expect(JSON.stringify(d)).not.toContain('front_html');
  });

  it('aluno recebe 403, até para os próprios cards', async () => {
    seed(1);
    for (const who of [student, other]) {
      expect((await rpc(who, 'mentorFlashcardDecks', 'aluno-1')).status).toBe(403);
      expect((await rpc(who, 'mentorFlashcardPage', 'aluno-1', { subject: 'Direito Penal' })).status).toBe(403);
      expect((await rpc(who, 'mentorFlashcardDetail', 'aluno-1', 'c0')).status).toBe(403);
    }
  });

  it('só o mentor do aluno vê; aluno sem mentor registrado continua visível', async () => {
    seed(1);
    db.raw.prepare('INSERT INTO users (id, role, full_name, email, password_hash) VALUES (?, ?, ?, ?, ?)').run('mentor-2', 'mentor', 'Outro', 'm2@x.com', await hashPassword('senha-mentor'));
    const mentor2 = await loginAs('m2@x.com', 'senha-mentor');
    const statuses = async (cookie: string) => [
      (await rpc(cookie, 'mentorFlashcardDecks', 'aluno-1')).status,
      (await rpc(cookie, 'mentorFlashcardPage', 'aluno-1', { subject: 'Direito Penal' })).status,
      (await rpc(cookie, 'mentorFlashcardDetail', 'aluno-1', 'c0')).status,
      (await rpc(cookie, 'mentorUpdateFlashcard', 'aluno-1', 'c0', ceCard)).status,
    ];
    expect(await statuses(mentor)).toEqual([200, 200, 200, 200]); // sem student_plans
    db.raw.prepare("INSERT INTO student_plans (id, student_id, mentor_id) VALUES ('sp-1', 'aluno-1', NULL)").run();
    expect(await statuses(mentor)).toEqual([200, 200, 200, 200]);
    db.raw.prepare("UPDATE student_plans SET mentor_id = 'mentor-1'").run();
    expect(await statuses(mentor)).toEqual([200, 200, 200, 200]);
    expect(await statuses(mentor2)).toEqual([404, 404, 404, 404]);
  });

  it('mentor edita o conteúdo sem mexer no agendamento nem no histórico', async () => {
    const card = await ok<Flashcard>(student, 'createFlashcard', ceCard);
    await ok(student, 'reviewFlashcard', card.id, { rating: 4, correct: true });
    await ok(student, 'reviewFlashcard', card.id, { rating: 3, correct: false });
    const before = await ok<MentorCardDetail>(mentor, 'mentorFlashcardDetail', 'aluno-1', card.id);
    const saved = await ok<Flashcard>(mentor, 'mentorUpdateFlashcard', 'aluno-1', card.id, {
      subject: 'Processo Penal', topic: 'Inquérito', kind: 'mc', front_html: 'Novo <b>enunciado</b><script>x</script>', options: ['a', 'b'], answer: 0,
      comment_html: 'Comentário do mentor', origin: 'doubt',
    });
    const content = {
      subject: 'Processo Penal', topic: 'Inquérito', kind: 'mc', front_html: 'Novo <b>enunciado</b>', options: ['a', 'b'], answer: '0',
      comment_html: 'Comentário do mentor', origin: 'doubt',
    };
    expect(saved).toEqual({ ...before.card, ...content, updated_at: saved.updated_at });
    const after = await ok<MentorCardDetail>(mentor, 'mentorFlashcardDetail', 'aluno-1', card.id);
    expect(after).toMatchObject({ answers: 2, errors: 1, card: content });
    expect((await ok<FlashcardList>(student, 'listFlashcards')).cards).toEqual([saved]);
  });

  it('edição do mentor: valida como a do aluno e respeita o dono do card', async () => {
    seed(1);
    const edit = async (who: string, studentId: unknown, id: unknown, input: unknown) => (await rpc(who, 'mentorUpdateFlashcard', studentId, id, input)).status;
    expect(await edit(student, 'aluno-1', 'c0', ceCard)).toBe(403);
    expect(await edit(other, 'aluno-1', 'c0', ceCard)).toBe(403);
    expect(await edit(mentor, 'aluno-2', 'c0', ceCard)).toBe(404);
    expect(await edit(mentor, 'aluno-1', 'nada', ceCard)).toBe(404);
    expect(await edit(mentor, undefined, 'c0', ceCard)).toBe(400);
    expect(await edit(mentor, 'aluno-1', 'c0', { ...ceCard, answer: 'X' })).toBe(400);
    expect(await edit(mentor, 'aluno-1', 'c0', { ...ceCard, front_html: '<b> </b>' })).toBe(400);
    expect(await edit(mentor, 'aluno-1', 'c0', undefined)).toBe(400);
    expect((await page({ subject: 'Direito Penal' })).rows[0].front).toBe('Card 0');
    for (const method of ['deleteFlashcard', 'resetFlashcard', 'updateFlashcard']) {
      expect((await rpc(mentor, method, 'c0', ceCard)).status).toBe(403);
    }
  });

  it('card precisa ser do aluno informado; aluno inexistente dá 404', async () => {
    seed(1);
    expect((await rpc(mentor, 'mentorFlashcardDetail', 'aluno-2', 'c0')).status).toBe(404);
    expect((await rpc(mentor, 'mentorFlashcardDetail', 'aluno-1', 'nada')).status).toBe(404);
    expect((await rpc(mentor, 'mentorFlashcardDecks', 'mentor-1')).status).toBe(404);
    expect((await rpc(mentor, 'mentorFlashcardDecks')).status).toBe(400);
  });

  it('quadro Hoje: cards diferentes por dia e quantos faltam, para o aluno e o mentor', async () => {
    const a = await ok<Flashcard>(student, 'createFlashcard', ceCard);
    const b = await ok<Flashcard>(student, 'createFlashcard', ceCard);
    await ok<Flashcard>(student, 'createFlashcard', ceCard);
    const now = Date.now();
    const review = (cardId: string, at: number) =>
      db
        .prepare(
          `INSERT INTO flashcard_reviews (id, card_id, student_id, rating, correct, prev_state, interval_days, reviewed_at)
           VALUES (?, ?, 'aluno-1', 3, 1, 'new', 1, ?)`,
        )
        .bind(crypto.randomUUID(), cardId, new Date(at).toISOString())
        .run();
    // Repetir o mesmo card no dia conta uma vez; antes dos 7 dias não entra.
    await review(a.id, now);
    await review(a.id, now);
    await review(b.id, now);
    await review(b.id, now - 10 * 86_400_000);
    await db.prepare("UPDATE flashcards SET state = 'review', due_at = ? WHERE id IN (?, ?)")
      .bind(new Date(now + 3 * 86_400_000).toISOString(), a.id, b.id).run();
    type Data = { planStudy: { cards: unknown[]; cardsDue: unknown[] } };
    const mine = (await ok<Data>(student, 'fetchAllData')).planStudy;
    const today = new Date(now - 3 * 3_600_000).toISOString().slice(0, 10);
    expect(mine.cards).toEqual([{ student_id: 'aluno-1', date: today, count: 2 }]);
    expect(mine.cardsDue).toEqual([{ student_id: 'aluno-1', count: 1 }]);
    const all = (await ok<Data>(mentor, 'fetchAllData')).planStudy;
    expect(all.cards).toEqual(mine.cards);
    expect(all.cardsDue).toEqual(mine.cardsDue);
    const outro = (await ok<Data>(other, 'fetchAllData')).planStudy;
    expect(outro).toMatchObject({ cards: [], cardsDue: [] });
  });
});
