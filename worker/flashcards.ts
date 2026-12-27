// Flashcards do aluno (estilo Anki). O aluno cria, edita, apaga e estuda os próprios cards;
// o mentor lê os cards e o resumo de cada aluno e pode corrigir o conteúdo de um card.
import { cardHtmlToText, cardRowText, sanitizeCardHtml } from '../src/lib/card-html';
import type {
  Flashcard,
  FlashcardInput,
  FlashcardKind,
  FlashcardList,
  FlashcardOrigin,
  MentorCardDetail,
  MentorCardFilter,
  MentorCardPage,
  MentorCardQuery,
  ReviewFlashcardInput,
} from '../src/lib/flashcard-types';
import { buildDecks, countCards, sameText, type DeckCard, type MentorDecks } from '../src/lib/flashcard-deck';
import { addDaysIso, examCapAt, schedule, SRS, startOfDayInZone, zoneOffsetMs, type Rating } from '../src/lib/srs';
import { PLAN_TIMEZONE, todayInZone } from '../src/lib/plan-calc';
import {
  computeFlashcardStats,
  DAILY_WINDOW,
  type FlashcardStats,
  type RateWindow,
  type ReviewAggregates,
  type ReviewRow,
} from '../src/lib/flashcard-stats';
import type { AuthUser } from './auth';
import { newId, nowIso, type Db } from './db';
import { HttpError } from './http';

type Row = Record<string, unknown>;

export const FLASHCARD_RPC_METHODS = [
  'listFlashcards',
  'createFlashcard',
  'updateFlashcard',
  'deleteFlashcard',
  'setFlashcardSuspended',
  'resetFlashcard',
  'reviewFlashcard',
  'flashcardStats',
  'mentorFlashcardDecks',
  'mentorFlashcardPage',
  'mentorFlashcardDetail',
  'mentorUpdateFlashcard',
] as const;
export type FlashcardRpcMethod = (typeof FLASHCARD_RPC_METHODS)[number];

const KINDS: FlashcardKind[] = ['ce', 'mc', 'open'];
const ORIGINS: FlashcardOrigin[] = ['wrong', 'doubt'];
const MAX_HTML = 20_000;
/** Igual ao limite do assunto do bloco (`updatePlanBlock`): o card copia esse texto, e o bloco único de Português passa de 300. */
const MAX_TOPIC = 2000;

/** Lista do mentor: linhas por página. */
const MENTOR_PAGE = 30;
const MENTOR_FILTERS: MentorCardFilter[] = ['all', 'ce', 'mc', 'open', 'most_wrong', 'no_comment'];

/** Acertou? Mesma regra de `isHit` (src/lib/flashcard-stats.ts). */
export const HIT = 'CASE WHEN correct IS NULL THEN rating > 1 ELSE correct = 1 END';
/** Comentário sem texto: vazio ou só com blocos e quebras de linha do editor. */
const NO_COMMENT = `TRIM(${['<p>', '</p>', '<div>', '</div>', '<br>', '&nbsp;'].reduce((sql, tag) => `REPLACE(${sql}, '${tag}', '')`, 'f.comment_html')}) = ''`;

function parseOptions(raw: unknown): string[] {
  if (typeof raw !== 'string') return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.map((o) => String(o)) : [];
  } catch {
    return [];
  }
}

export function mapFlashcard(r: Row): Flashcard {
  return {
    id: String(r.id),
    student_id: String(r.student_id),
    subject: String(r.subject),
    topic: r.topic == null ? null : String(r.topic),
    kind: r.kind as FlashcardKind,
    front_html: String(r.front_html ?? ''),
    back_html: String(r.back_html ?? ''),
    comment_html: String(r.comment_html ?? ''),
    options: parseOptions(r.options),
    answer: r.answer == null ? null : String(r.answer),
    origin: (r.origin ?? null) as FlashcardOrigin | null,
    suspended: r.suspended === 1 || r.suspended === true,
    state: r.state as Flashcard['state'],
    step: Number(r.step ?? 0),
    ease: Number(r.ease ?? SRS.startingEase),
    interval_days: Number(r.interval_days ?? 0),
    due_at: String(r.due_at),
    reps: Number(r.reps ?? 0),
    lapses: Number(r.lapses ?? 0),
    last_reviewed_at: r.last_reviewed_at == null ? null : String(r.last_reviewed_at),
    created_at: String(r.created_at),
    updated_at: String(r.updated_at),
  };
}

const bad = (msg: string): never => {
  throw new HttpError(400, msg);
};

function cleanText(value: unknown, max: number, label: string, required: boolean): string | null {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  if (!text) return required ? bad(`Informe ${label}.`) : null;
  if (text.length > max) bad(`${label[0].toUpperCase()}${label.slice(1)} passou do limite de ${max} caracteres.`);
  return text;
}

function cleanHtml(value: unknown, label: string, required: boolean): string {
  const html = sanitizeCardHtml(value);
  if (html.length > MAX_HTML) bad(`${label} muito longo.`);
  if (required && !cardHtmlToText(html)) bad(`Preencha ${label.toLowerCase()}.`);
  return html;
}

/** Confere e normaliza os dados de um card vindos do navegador. */
export function validateFlashcardInput(input: unknown) {
  if (!input || typeof input !== 'object') bad('Dados do card inválidos.');
  const i = input as FlashcardInput;
  const kind = i.kind;
  if (!KINDS.includes(kind)) bad('Tipo de card inválido.');
  const origin = i.origin == null ? null : i.origin;
  if (origin !== null && !ORIGINS.includes(origin)) bad('Origem do card inválida.');
  const subject = cleanText(i.subject, 120, 'a matéria', true)!;
  const topic = cleanText(i.topic, MAX_TOPIC, 'o assunto', false);
  const front_html = cleanHtml(i.front_html, 'O enunciado', true);
  const comment_html = cleanHtml(i.comment_html, 'O comentário', false);
  let back_html = '';
  let options: string[] = [];
  let answer: string | null = null;

  if (kind === 'ce') {
    answer = i.answer === 'C' || i.answer === 'E' ? i.answer : bad('Marque o gabarito: Certo ou Errado.');
  } else if (kind === 'mc') {
    const raw = Array.isArray(i.options) ? i.options : [];
    options = raw.map((o, idx) => cleanHtml(o, `A alternativa ${String.fromCharCode(65 + idx)}`, true));
    if (options.length < 2 || options.length > 5) bad('A múltipla escolha precisa de 2 a 5 alternativas.');
    const idx = Number(i.answer);
    if (!Number.isInteger(idx) || idx < 0 || idx >= options.length) bad('Marque a alternativa correta.');
    answer = String(idx);
  } else {
    back_html = cleanHtml(i.back_html, 'A resposta', true);
  }
  return { subject, topic, kind, front_html, back_html, comment_html, options, answer, origin };
}

export class FlashcardService {
  private readonly db: Db;
  private readonly user: AuthUser;
  private readonly timeZone: string;

  constructor(db: Db, user: AuthUser, timeZone = PLAN_TIMEZONE) {
    this.db = db;
    this.user = user;
    this.timeZone = timeZone;
  }

  private requireStudent() {
    if (this.user.role !== 'student') {
      throw new HttpError(403, 'Os flashcards são criados e estudados pelo próprio aluno.');
    }
  }

  private async loadOwn(id: unknown): Promise<Flashcard> {
    this.requireStudent();
    if (typeof id !== 'string' || !id) throw new HttpError(400, 'Card inválido.');
    const row = await this.db
      .prepare('SELECT * FROM flashcards WHERE id = ? AND student_id = ?')
      .bind(id, this.user.id)
      .first<Row>();
    if (!row) throw new HttpError(404, 'Card não encontrado.');
    return mapFlashcard(row);
  }

  private async reload(id: string): Promise<Flashcard> {
    const row = await this.db.prepare('SELECT * FROM flashcards WHERE id = ?').bind(id).first<Row>();
    return mapFlashcard(row!);
  }

  /** Data da prova do aluno: a do concurso vinculado; se não houver, a do plano ativo. */
  private async examDate(studentId: string): Promise<string | null> {
    const row = await this.db
      .prepare(
        `SELECT COALESCE(
           (SELECT e.exam_date FROM student_plans sp JOIN exams e ON e.id = sp.exam_id
             WHERE sp.student_id = ?1 AND e.exam_date IS NOT NULL AND e.exam_date <> ''),
           (SELECT t.exam_date FROM plan_assignments a JOIN plan_templates t ON t.id = a.template_id
             WHERE a.student_id = ?1 AND a.status = 'active' AND t.exam_date IS NOT NULL AND t.exam_date <> '')
         ) AS exam_date`,
      )
      .bind(studentId)
      .first<{ exam_date: string | null }>();
    const date = row?.exam_date?.slice(0, 10) ?? null;
    return date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
  }

  /** Aluno vê os próprios dados; mentor precisa escolher o aluno. */
  private targetStudent(studentId: unknown): string {
    if (this.user.role === 'mentor') {
      if (typeof studentId !== 'string' || !studentId) throw new HttpError(400, 'Escolha um aluno.');
      return studentId;
    }
    return this.user.id;
  }

  async flashcardStats(studentId?: unknown): Promise<FlashcardStats> {
    const target = this.targetStudent(studentId);
    const now = new Date();
    const today = todayInZone(this.timeZone, now);
    // Só 30 dias de respostas trafegam linha a linha; o resto vem somado pelo banco.
    const recentSince = startOfDayInZone(addDaysIso(today, -(DAILY_WINDOW - 1)), this.timeZone);
    const daysSince = startOfDayInZone(addDaysIso(today, -400), this.timeZone);
    const shift = `${Math.round(zoneOffsetMs(now, this.timeZone) / 60_000)} minutes`;
    const [cards, recent, perCard, days] = await Promise.all([
      this.db.prepare('SELECT * FROM flashcards WHERE student_id = ?').bind(target).all<Row>(),
      this.db
        .prepare('SELECT card_id, rating, correct, reviewed_at FROM flashcard_reviews WHERE student_id = ? AND reviewed_at >= ?')
        .bind(target, recentSince)
        .all<Row>(),
      this.db
        .prepare(`SELECT card_id, COUNT(*) AS answered, SUM(${HIT}) AS correct FROM flashcard_reviews WHERE student_id = ? GROUP BY card_id`)
        .bind(target)
        .all<Row>(),
      this.db
        .prepare('SELECT DISTINCT date(reviewed_at, ?) AS day FROM flashcard_reviews WHERE student_id = ? AND reviewed_at >= ?')
        .bind(shift, target, daysSince)
        .all<Row>(),
    ]);
    const rows: ReviewRow[] = recent.results.map((r) => ({
      card_id: String(r.card_id),
      rating: Number(r.rating),
      correct: r.correct === null || r.correct === undefined ? null : Number(r.correct),
      reviewed_at: String(r.reviewed_at),
    }));
    const per = new Map<string, RateWindow>();
    const allTime: RateWindow = { answered: 0, correct: 0 };
    for (const r of perCard.results) {
      const w = { answered: Number(r.answered), correct: Number(r.correct ?? 0) };
      per.set(String(r.card_id), w);
      allTime.answered += w.answered;
      allTime.correct += w.correct;
    }
    const agg: ReviewAggregates = { all_time: allTime, per_card: per, study_days: days.results.map((r) => String(r.day)) };
    return computeFlashcardStats(cards.results.map(mapFlashcard), rows, agg, today, this.timeZone);
  }

  async listFlashcards(studentId?: unknown): Promise<FlashcardList> {
    const target = this.targetStudent(studentId);
    const now = new Date();
    const today = todayInZone(this.timeZone, now);
    const dayStart = startOfDayInZone(today, this.timeZone);
    const dayEnd = startOfDayInZone(addDaysIso(today, 1), this.timeZone);
    const [cards, reviewed, examDate] = await Promise.all([
      this.db
        .prepare('SELECT * FROM flashcards WHERE student_id = ? ORDER BY subject, topic, created_at')
        .bind(target)
        .all<Row>(),
      this.db
        .prepare('SELECT COUNT(*) AS n FROM flashcard_reviews WHERE student_id = ? AND reviewed_at >= ?')
        .bind(target, dayStart)
        .first<{ n: number }>(),
      this.examDate(target),
    ]);
    return {
      cards: cards.results.map(mapFlashcard),
      exam_date: examDate,
      cap_at: examCapAt(examDate, this.timeZone),
      day_start: dayStart,
      day_end: dayEnd,
      server_now: now.toISOString(),
      reviewed_today: Number(reviewed?.n ?? 0),
    };
  }

  // ---------------------------- visão do mentor ----------------------------

  /**
   * Só mentor, e só aluno que não esteja vinculado a outro mentor. Aluno sem mentor registrado
   * (conta criada por scripts/create-user.mjs, por exemplo) continua visível.
   */
  private async mentorStudent(studentId: unknown): Promise<string> {
    if (this.user.role !== 'mentor') throw new HttpError(403, 'Apenas o mentor pode ver os cards dos alunos.');
    if (typeof studentId !== 'string' || !studentId) throw new HttpError(400, 'Escolha um aluno.');
    const row = await this.db
      .prepare(
        `SELECT u.id FROM users u LEFT JOIN student_plans sp ON sp.student_id = u.id
         WHERE u.id = ? AND u.role = 'student' AND (sp.mentor_id IS NULL OR sp.mentor_id = ?)`,
      )
      .bind(studentId, this.user.id)
      .first<Row>();
    if (!row) throw new HttpError(404, 'Aluno não encontrado.');
    return studentId;
  }

  private dayBounds() {
    const today = todayInZone(this.timeZone, new Date());
    return {
      day_start: startOfDayInZone(today, this.timeZone),
      day_end: startOfDayInZone(addDaysIso(today, 1), this.timeZone),
    };
  }

  /** Contagens por matéria e assunto, sem o conteúdo dos cards. */
  async mentorFlashcardDecks(studentId?: unknown): Promise<MentorDecks> {
    const target = await this.mentorStudent(studentId);
    const { day_start, day_end } = this.dayBounds();
    const [rows, reviewed, examDate] = await Promise.all([
      this.db
        .prepare('SELECT subject, topic, state, suspended, due_at FROM flashcards WHERE student_id = ? ORDER BY subject, topic, created_at')
        .bind(target)
        .all<Row>(),
      this.db
        .prepare('SELECT COUNT(*) AS n FROM flashcard_reviews WHERE student_id = ? AND reviewed_at >= ?')
        .bind(target, day_start)
        .first<{ n: number }>(),
      this.examDate(target),
    ]);
    const cards: DeckCard[] = rows.results.map((r) => ({
      subject: String(r.subject),
      topic: r.topic == null ? null : String(r.topic),
      state: r.state as DeckCard['state'],
      suspended: r.suspended === 1,
      due_at: String(r.due_at),
    }));
    return {
      decks: buildDecks(cards, day_start, day_end),
      totals: countCards(cards, day_start, day_end),
      exam_date: examDate,
      reviewed_today: Number(reviewed?.n ?? 0),
    };
  }

  /** Linhas de uma matéria ou assunto, 30 por vez. */
  async mentorFlashcardPage(studentId?: unknown, query?: unknown): Promise<MentorCardPage> {
    const target = await this.mentorStudent(studentId);
    const q = (query ?? {}) as MentorCardQuery;
    if (typeof q.subject !== 'string' || !q.subject.trim()) throw new HttpError(400, 'Escolha a matéria.');
    const filter = q.filter ?? 'all';
    if (!MENTOR_FILTERS.includes(filter)) throw new HttpError(400, 'Filtro inválido.');
    const offset = q.offset ?? 0;
    if (!Number.isInteger(offset) || offset < 0) throw new HttpError(400, 'Página inválida.');
    const { day_start, day_end } = this.dayBounds();

    // Os baralhos juntam "direito penal" e "Direito Penal"; o SQLite não ignora maiúsculas
    // acentuadas, então as grafias que existem são comparadas aqui.
    const { results: names } = await this.db
      .prepare('SELECT DISTINCT subject, topic FROM flashcards WHERE student_id = ?')
      .bind(target)
      .all<{ subject: string; topic: string | null }>();
    const decks = names.filter((n) => sameText(n.subject, q.subject) && (q.topic === undefined || sameText(n.topic, q.topic)));

    const where = [
      'f.student_id = ?1',
      "EXISTS (SELECT 1 FROM json_each(?2) d WHERE json_extract(d.value, '$.subject') = f.subject AND json_extract(d.value, '$.topic') IS f.topic)",
    ];
    if (filter === 'ce' || filter === 'mc' || filter === 'open') where.push(`f.kind = '${filter}'`);
    if (filter === 'no_comment') where.push(NO_COMMENT);
    const deckJson = JSON.stringify(decks);
    const [count, rows] = await Promise.all([
      this.db
        .prepare(`SELECT COUNT(*) AS n FROM flashcards f WHERE ${where.join(' AND ')}`)
        .bind(target, deckJson)
        .first<{ n: number }>(),
      this.db
        .prepare(
          `SELECT f.id, f.kind, f.origin, f.front_html, f.suspended, f.state, f.due_at, COALESCE(r.errors, 0) AS errors
           FROM flashcards f
           LEFT JOIN (SELECT card_id, SUM(NOT (${HIT})) AS errors FROM flashcard_reviews WHERE student_id = ?1 GROUP BY card_id) r
             ON r.card_id = f.id
           WHERE ${where.join(' AND ')}
           ORDER BY ${filter === 'most_wrong' ? 'errors DESC, ' : ''}f.topic, f.created_at, f.id
           LIMIT ${MENTOR_PAGE} OFFSET ?3`,
        )
        .bind(target, deckJson, offset)
        .all<Row>(),
    ]);
    const total = Number(count?.n ?? 0);
    const end = offset + rows.results.length;
    return {
      rows: rows.results.map((r) => ({
        id: String(r.id),
        kind: r.kind as FlashcardKind,
        origin: (r.origin ?? null) as FlashcardOrigin | null,
        front: cardRowText(String(r.front_html)),
        errors: Number(r.errors),
        suspended: r.suspended === 1,
        state: r.state as Flashcard['state'],
        due_at: String(r.due_at),
      })),
      total,
      next_offset: rows.results.length > 0 && end < total ? end : null,
      day_start,
      day_end,
    };
  }

  /** Card completo (frente, verso, alternativas e comentário), buscado ao abrir o pop-up. */
  async mentorFlashcardDetail(studentId?: unknown, id?: unknown): Promise<MentorCardDetail> {
    const target = await this.mentorStudent(studentId);
    if (typeof id !== 'string' || !id) throw new HttpError(400, 'Card inválido.');
    const [row, reviews] = await Promise.all([
      this.db.prepare('SELECT * FROM flashcards WHERE id = ? AND student_id = ?').bind(id, target).first<Row>(),
      this.db
        .prepare(`SELECT COUNT(*) AS answers, SUM(NOT (${HIT})) AS errors FROM flashcard_reviews WHERE student_id = ? AND card_id = ?`)
        .bind(target, id)
        .first<Row>(),
    ]);
    if (!row) throw new HttpError(404, 'Card não encontrado.');
    return {
      card: mapFlashcard(row),
      answers: Number(reviews?.answers ?? 0),
      errors: Number(reviews?.errors ?? 0),
      ...this.dayBounds(),
    };
  }

  /** Mentor corrige o conteúdo do card. Agendamento e histórico ficam como estão. */
  async mentorUpdateFlashcard(studentId?: unknown, id?: unknown, input?: unknown): Promise<Flashcard> {
    const target = await this.mentorStudent(studentId);
    if (typeof id !== 'string' || !id) throw new HttpError(400, 'Card inválido.');
    const row = await this.db.prepare('SELECT id FROM flashcards WHERE id = ? AND student_id = ?').bind(id, target).first<Row>();
    if (!row) throw new HttpError(404, 'Card não encontrado.');
    return this.saveContent(id, input);
  }

  async createFlashcard(input: unknown): Promise<Flashcard> {
    this.requireStudent();
    const c = validateFlashcardInput(input);
    const id = newId();
    const now = nowIso();
    await this.db
      .prepare(
        `INSERT INTO flashcards (id, student_id, subject, topic, kind, front_html, back_html, comment_html,
           options, answer, origin, state, step, ease, interval_days, due_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', 0, ?, 0, ?, ?, ?)`,
      )
      .bind(
        id,
        this.user.id,
        c.subject,
        c.topic,
        c.kind,
        c.front_html,
        c.back_html,
        c.comment_html,
        JSON.stringify(c.options),
        c.answer,
        c.origin,
        SRS.startingEase,
        now,
        now,
        now,
      )
      .run();
    return this.reload(id);
  }

  async updateFlashcard(id: unknown, input: unknown): Promise<Flashcard> {
    const card = await this.loadOwn(id);
    return this.saveContent(card.id, input);
  }

  /** Grava só o conteúdo (quem chama já conferiu o dono). Não toca no agendamento. */
  private async saveContent(id: string, input: unknown): Promise<Flashcard> {
    const c = validateFlashcardInput(input);
    await this.db
      .prepare(
        `UPDATE flashcards SET subject = ?, topic = ?, kind = ?, front_html = ?, back_html = ?, comment_html = ?,
           options = ?, answer = ?, origin = ?, updated_at = ? WHERE id = ?`,
      )
      .bind(
        c.subject,
        c.topic,
        c.kind,
        c.front_html,
        c.back_html,
        c.comment_html,
        JSON.stringify(c.options),
        c.answer,
        c.origin,
        nowIso(),
        id,
      )
      .run();
    return this.reload(id);
  }

  async deleteFlashcard(id: unknown): Promise<void> {
    const card = await this.loadOwn(id);
    await this.db.batch([
      this.db.prepare('DELETE FROM flashcard_reviews WHERE card_id = ?').bind(card.id),
      this.db.prepare('DELETE FROM flashcards WHERE id = ?').bind(card.id),
    ]);
  }

  async setFlashcardSuspended(id: unknown, suspended: unknown): Promise<Flashcard> {
    const card = await this.loadOwn(id);
    await this.db
      .prepare('UPDATE flashcards SET suspended = ?, updated_at = ? WHERE id = ?')
      .bind(suspended === true ? 1 : 0, nowIso(), card.id)
      .run();
    return this.reload(card.id);
  }

  /** Volta o card para "novo" (recomeça o aprendizado). */
  async resetFlashcard(id: unknown): Promise<Flashcard> {
    const card = await this.loadOwn(id);
    const now = nowIso();
    await this.db
      .prepare(
        `UPDATE flashcards SET state = 'new', step = 0, ease = ?, interval_days = 0, due_at = ?,
           reps = 0, lapses = 0, updated_at = ? WHERE id = ?`,
      )
      .bind(SRS.startingEase, now, now, card.id)
      .run();
    return this.reload(card.id);
  }

  async reviewFlashcard(id: unknown, input: unknown): Promise<Flashcard> {
    const card = await this.loadOwn(id);
    if (card.suspended) throw new HttpError(409, 'Este card está suspenso.');
    const i = (input ?? {}) as ReviewFlashcardInput;
    const rating = Number(i.rating);
    if (![1, 2, 3, 4].includes(rating)) throw new HttpError(400, 'Resposta inválida.');
    const correct = i.correct === true ? 1 : i.correct === false ? 0 : null;
    // Errou a questão: o card sempre volta como "Errei".
    const finalRating = (correct === 0 ? 1 : rating) as Rating;
    const now = new Date();
    const capAt = examCapAt(await this.examDate(this.user.id), this.timeZone);
    const next = schedule(card, finalRating, now, capAt);
    const nowStr = now.toISOString();
    await this.db.batch([
      this.db
        .prepare(
          `UPDATE flashcards SET state = ?, step = ?, ease = ?, interval_days = ?, due_at = ?, reps = ?, lapses = ?,
             last_reviewed_at = ?, updated_at = ? WHERE id = ?`,
        )
        .bind(next.state, next.step, next.ease, next.interval_days, next.due_at, next.reps, next.lapses, nowStr, nowStr, card.id),
      this.db
        .prepare(
          `INSERT INTO flashcard_reviews (id, card_id, student_id, rating, correct, prev_state, interval_days, reviewed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(newId(), card.id, this.user.id, finalRating, correct, card.state, next.interval_days, nowStr),
    ]);
    return this.reload(card.id);
  }
}
