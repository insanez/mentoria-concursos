import {
  clearedSessionCookie,
  createFirstMentor,
  getSessionUser,
  login,
  logout,
  needsFirstMentor,
  requireUser,
  sessionCookie,
  toProfile,
} from './auth';
import { acceptInvite, getInvitePublic } from './invites';
import { DEFAULT_AI_MODEL, parseSyllabusWithWorkersAi, type AiBinding } from './ai';
import type { Db } from './db';
import { FLASHCARD_RPC_METHODS, FlashcardService, type FlashcardRpcMethod } from './flashcards';
import { HttpError, json, readJson } from './http';
import { MENTOR_TOOLS_RPC_METHODS, MentorToolsService, type MentorToolsRpcMethod } from './mentor-tools';
import { MOCK_EXAM_RPC_METHODS, MockExamService, type MockExamRpcMethod } from './mock-exams';
import { NOTIFICATION_RPC_METHODS, NotificationService, type NotificationRpcMethod } from './notifications';
import { PHOTO_RPC_METHODS, photoResponse, PhotoService, type PhotoRpcMethod } from './photos';
import { PLAN_RPC_METHODS, PlanService, type PlanRpcMethod } from './plans';
import { RANKING_RPC_METHODS, RankingService, type RankingRpcMethod } from './ranking';
import { STUDY_TIME_RPC_METHODS, StudyTimeService, type StudyTimeRpcMethod } from './study-time';
import { QUESTION_RPC_METHODS, QuestionBankService, STUDENT_QUESTION_METHODS, type QuestionRpcMethod } from './questions';
import { MentoriaService, RPC_METHODS, type RpcMethod } from './service';

/** Binding de Rate Limiting do Workers (opcional). */
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface AppEnv {
  DB: Db;
  AI?: AiBinding;
  LOGIN_LIMITER?: RateLimiter;
  AI_LIMITER?: RateLimiter;
  AI_MODEL?: string;
  APP_TIMEZONE?: string;
  /** E-mail autorizado a criar a conta do mentor no primeiro acesso. */
  BOOTSTRAP_MENTOR_EMAIL?: string;
}

/**
 * Proteção contra CSRF: toda escrita precisa vir como JSON e, quando o
 * navegador informar a origem, ela precisa ser o próprio site.
 */
function assertSameOriginJson(request: Request) {
  const contentType = request.headers.get('Content-Type') ?? '';
  if (!contentType.toLowerCase().startsWith('application/json')) {
    throw new HttpError(415, 'Envie os dados como JSON.');
  }
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) {
    throw new HttpError(403, 'Origem não permitida.');
  }
}

async function rateLimit(limiter: RateLimiter | undefined, key: string, message: string) {
  if (!limiter) return;
  const { success } = await limiter.limit({ key });
  if (!success) throw new HttpError(429, message);
}

export async function handleApi(request: Request, env: AppEnv): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  try {
    if (request.method === 'POST') assertSameOriginJson(request);

    if (path === '/api/auth/me' && request.method === 'GET') {
      const user = await getSessionUser(env.DB, request);
      return json({ profile: user ? toProfile(user) : null });
    }

    if (path === '/api/auth/login' && request.method === 'POST') {
      const body = await readJson<{ email?: unknown; password?: unknown }>(request);
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      const password = typeof body.password === 'string' ? body.password : '';
      if (!email || !password) throw new HttpError(400, 'Informe e-mail e senha.');
      const ip = request.headers.get('CF-Connecting-IP') ?? 'local';
      await rateLimit(env.LOGIN_LIMITER, `${ip}:${email}`, 'Muitas tentativas de login. Aguarde um minuto e tente de novo.');
      const { user, token } = await login(env.DB, email, password);
      return json({ profile: toProfile(user) }, 200, { 'Set-Cookie': sessionCookie(token, request) });
    }

    if (path === '/api/auth/setup' && request.method === 'GET') {
      return json({ needsSetup: await needsFirstMentor(env.DB, env.BOOTSTRAP_MENTOR_EMAIL) });
    }

    if (path === '/api/auth/setup' && request.method === 'POST') {
      const body = await readJson<{ email?: unknown; fullName?: unknown; password?: unknown }>(request);
      const ip = request.headers.get('CF-Connecting-IP') ?? 'local';
      await rateLimit(env.LOGIN_LIMITER, `setup:${ip}`, 'Muitas tentativas. Aguarde um minuto e tente de novo.');
      const { user, token } = await createFirstMentor(env.DB, env.BOOTSTRAP_MENTOR_EMAIL, {
        email: typeof body.email === 'string' ? body.email : '',
        fullName: typeof body.fullName === 'string' ? body.fullName : '',
        password: typeof body.password === 'string' ? body.password : '',
      });
      return json({ profile: toProfile(user) }, 200, { 'Set-Cookie': sessionCookie(token, request) });
    }

    const inviteMatch = path.match(/^\/api\/invites\/([^/]+)(\/accept)?$/);
    if (inviteMatch && request.method === 'GET' && !inviteMatch[2]) {
      return json({ invite: await getInvitePublic(env.DB, inviteMatch[1]) });
    }
    if (inviteMatch && request.method === 'POST' && inviteMatch[2]) {
      const ip = request.headers.get('CF-Connecting-IP') ?? 'local';
      await rateLimit(env.LOGIN_LIMITER, `invite:${ip}`, 'Muitas tentativas. Aguarde um minuto e tente de novo.');
      const body = await readJson<{ fullName?: unknown; email?: unknown; password?: unknown }>(request);
      const { user, token } = await acceptInvite(env.DB, inviteMatch[1], body);
      return json({ profile: toProfile(user) }, 200, { 'Set-Cookie': sessionCookie(token, request) });
    }

    if (path === '/api/auth/logout' && request.method === 'POST') {
      await logout(env.DB, request);
      return json({ ok: true }, 200, { 'Set-Cookie': clearedSessionCookie(request) });
    }

    const photoMatch = path.match(/^\/api\/photos\/([0-9a-f-]{36})$/);
    if (photoMatch && request.method === 'GET') {
      return await photoResponse(env.DB, await requireUser(env.DB, request), photoMatch[1]);
    }

    if (path === '/api/rpc' && request.method === 'POST') {
      const user = await requireUser(env.DB, request);
      const body = await readJson<{ method?: unknown; args?: unknown }>(request);
      const args = Array.isArray(body.args) ? body.args : [];
      if (typeof body.method === 'string' && (FLASHCARD_RPC_METHODS as readonly string[]).includes(body.method)) {
        const cards = new FlashcardService(env.DB, user, env.APP_TIMEZONE || undefined);
        const cardFn = cards[body.method as FlashcardRpcMethod] as (...a: unknown[]) => Promise<unknown>;
        const result = await cardFn.apply(cards, args);
        return json({ result: result ?? null });
      }
      if (typeof body.method === 'string' && (NOTIFICATION_RPC_METHODS as readonly string[]).includes(body.method)) {
        const notes = new NotificationService(env.DB, user);
        const noteFn = notes[body.method as NotificationRpcMethod] as (...a: unknown[]) => Promise<unknown>;
        const result = await noteFn.apply(notes, args);
        return json({ result: result ?? null });
      }
      if (typeof body.method === 'string' && (MENTOR_TOOLS_RPC_METHODS as readonly string[]).includes(body.method)) {
        const tools = new MentorToolsService(env.DB, user, {
          ai: env.AI,
          model: env.AI_MODEL,
          limit: () => rateLimit(env.AI_LIMITER, user.id, 'Muitas sugestões seguidas. Aguarde um minuto.'),
        });
        const toolsFn = tools[body.method as MentorToolsRpcMethod] as (...a: unknown[]) => Promise<unknown>;
        const result = await toolsFn.apply(tools, args);
        return json({ result: result ?? null });
      }
      if (typeof body.method === 'string' && (RANKING_RPC_METHODS as readonly string[]).includes(body.method)) {
        const ranking = new RankingService(env.DB, user);
        const rankingFn = ranking[body.method as RankingRpcMethod] as (...a: unknown[]) => Promise<unknown>;
        const result = await rankingFn.apply(ranking, args);
        return json({ result: result ?? null });
      }
      if (typeof body.method === 'string' && (MOCK_EXAM_RPC_METHODS as readonly string[]).includes(body.method)) {
        const mocks = new MockExamService(env.DB, user);
        const mockFn = mocks[body.method as MockExamRpcMethod] as (...a: unknown[]) => Promise<unknown>;
        const result = await mockFn.apply(mocks, args);
        return json({ result: result ?? null });
      }
      if (typeof body.method === 'string' && (STUDY_TIME_RPC_METHODS as readonly string[]).includes(body.method)) {
        const mocks = new StudyTimeService(env.DB, user);
        const mockFn = mocks[body.method as StudyTimeRpcMethod] as (...a: unknown[]) => Promise<unknown>;
        const result = await mockFn.apply(mocks, args);
        return json({ result: result ?? null });
      }
      if (typeof body.method === 'string' && (PHOTO_RPC_METHODS as readonly string[]).includes(body.method)) {
        const photos = new PhotoService(env.DB, user);
        const photoFn = photos[body.method as PhotoRpcMethod] as (...a: unknown[]) => Promise<unknown>;
        const result = await photoFn.apply(photos, args);
        return json({ result: result ?? null });
      }
      if (typeof body.method === 'string' && (PLAN_RPC_METHODS as readonly string[]).includes(body.method)) {
        const plans = new PlanService(env.DB, user);
        const planFn = plans[body.method as PlanRpcMethod] as (...a: unknown[]) => Promise<unknown>;
        const result = await planFn.apply(plans, args);
        return json({ result: result ?? null });
      }
      if (typeof body.method === 'string' && (QUESTION_RPC_METHODS as readonly string[]).includes(body.method)) {
        // Segunda trava: o serviço também confere o papel em cada método. Com a aba Questões desligada
        // (STUDENT_QUESTIONS_ENABLED), o aluno só alcança os blocos com "Questões do banco" (studentScope).
        if (user.role !== 'mentor' && !STUDENT_QUESTION_METHODS.includes(body.method as QuestionRpcMethod)) {
          throw new HttpError(403, 'Apenas o mentor usa o banco de questões.');
        }
        const bank = new QuestionBankService(env.DB, user, {
          ai: env.AI,
          model: env.AI_MODEL,
          limit: () => rateLimit(env.AI_LIMITER, user.id, 'Muitas gerações seguidas. Aguarde um minuto.'),
        });
        const bankFn = bank[body.method as QuestionRpcMethod] as (...a: unknown[]) => Promise<unknown>;
        const result = await bankFn.apply(bank, args);
        return json({ result: result ?? null });
      }
      const method = body.method as RpcMethod;
      if (typeof method !== 'string' || !(RPC_METHODS as readonly string[]).includes(method)) {
        throw new HttpError(400, 'Operação desconhecida.');
      }
      const service = new MentoriaService(env.DB, user, env.APP_TIMEZONE || undefined);
      const fn = service[method] as (...a: unknown[]) => Promise<unknown>;
      const result = await fn.apply(service, args);
      return json({ result: result ?? null });
    }

    if (path === '/api/parse-syllabus' && request.method === 'POST') {
      const user = await requireUser(env.DB, request);
      if (user.role !== 'mentor') {
        throw new HttpError(403, 'Apenas o mentor pode utilizar a importação inteligente.');
      }
      if (!env.AI) throw new HttpError(501, 'Workers AI não está configurado neste Worker.');
      await rateLimit(env.AI_LIMITER, user.id, 'Muitas importações seguidas. Aguarde um minuto.');
      const body = await readJson<{ text?: unknown }>(request);
      const subjects = await parseSyllabusWithWorkersAi(
        env.AI,
        typeof body.text === 'string' ? body.text : '',
        env.AI_MODEL || DEFAULT_AI_MODEL,
      );
      return json({ subjects });
    }

    throw new HttpError(404, 'Rota não encontrada.');
  } catch (err) {
    if (err instanceof HttpError) return json({ error: err.message }, err.status);
    const message = err instanceof Error ? err.message : String(err);
    // Violações de UNIQUE/CHECK/FOREIGN KEY do SQLite viram erro 400 legível.
    if (/UNIQUE constraint/i.test(message)) return json({ error: 'Registro duplicado.' }, 409);
    if (/(CHECK|FOREIGN KEY) constraint/i.test(message)) {
      return json({ error: 'Dados inválidos ou referência inexistente.' }, 400);
    }
    console.error('Erro inesperado na API', message);
    return json({ error: 'Erro interno. Tente novamente.' }, 500);
  }
}
