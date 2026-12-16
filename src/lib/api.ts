import type {
  Exam,
  Profile,
  StudentPlan,
  StudentTopicProgress,
  StudyActivity,
  StudyLog,
  Subject,
  Topic,
} from '@/types/database';
import type {
  AuthSessionState,
  CreateInviteInput,
  InvitePublicInfo,
  InviteSummary,
  CreateActivityInput,
  CreateStudentInput,
  CreateStudyLogInput,
  CreateTopicInput,
  MentoriaApi,
  MentoriaDataset,
  UpdateActivityInput,
  UpdateStudyLogInput,
  UpdateTopicInput,
} from './api-types';
import { type ParsedSubjectBlock } from './domain';
import type { RankSettings } from './rank';
import { LocalDevMentoriaApi } from './local-dev-api';

export type * from './api-types';

/** Erro devolvido pela API do Worker, com o status HTTP. */
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
  fetcher: typeof fetch = fetch,
): Promise<T> {
  const res = await fetcher(path, {
    method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
    credentials: 'same-origin',
    headers:
      init.body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const payload = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new ApiError(
      res.status,
      payload.error || `Erro de comunicação com o servidor (HTTP ${res.status}).`,
    );
  }
  return payload;
}

/** Primeiro acesso: true quando ainda não existe mentor e a tela está liberada. */
export async function fetchSetupStatus(): Promise<boolean> {
  const { needsSetup } = await request<{ needsSetup: boolean }>('/api/auth/setup');
  return needsSetup;
}

/** Cria a conta do mentor no primeiro acesso (só o e-mail autorizado no Worker). */
export async function setupFirstMentor(input: {
  email: string;
  fullName: string;
  password: string;
}): Promise<void> {
  await request('/api/auth/setup', { body: input });
}

export function rpcCall<T>(method: string, ...args: unknown[]): Promise<T> {
  return request<{ result: T }>('/api/rpc', { body: { method, args } }).then(
    (r) => r.result,
  );
}

/** Convites de alunos (só mentor). O token só é devolvido na criação. */
export const invitesApi = {
  create: (input: CreateInviteInput) =>
    rpcCall<{ token: string; invite: InviteSummary }>('createInvite', input),
  list: () => rpcCall<InviteSummary[]>('listInvites'),
  revoke: (id: string) => rpcCall<void>('revokeInvite', id),
};

export function inviteLink(token: string): string {
  return `${window.location.origin}/convite/${token}`;
}

/** Dados públicos do convite, para a tela do aluno. */
export async function fetchInvite(token: string): Promise<InvitePublicInfo> {
  const { invite } = await request<{ invite: InvitePublicInfo }>(
    `/api/invites/${encodeURIComponent(token)}`,
  );
  return invite;
}

export async function acceptInvite(
  token: string,
  input: { fullName: string; email: string; password: string },
): Promise<void> {
  await request(`/api/invites/${encodeURIComponent(token)}/accept`, {
    body: input,
  });
}

/**
 * Cliente da API do Worker da Cloudflare (worker/). O login usa cookie de
 * sessão HttpOnly; as operações de dados passam por POST /api/rpc.
 */
export class CloudflareMentoriaApi implements MentoriaApi {
  private readonly listeners = new Set<() => void>();
  private readonly fetcher: typeof fetch;

  constructor(fetcher: typeof fetch = (...args) => fetch(...args)) {
    this.fetcher = fetcher;
  }

  private rpc<T>(method: string, ...args: unknown[]): Promise<T> {
    return request<{ result: T }>(
      '/api/rpc',
      { body: { method, args } },
      this.fetcher,
    ).then((r) => r.result);
  }

  private notify() {
    for (const l of this.listeners) l();
  }

  async getSessionProfile(): Promise<AuthSessionState | null> {
    const { profile } = await request<{ profile: Profile | null }>(
      '/api/auth/me',
      {},
      this.fetcher,
    );
    return profile
      ? { userId: profile.id, email: profile.email ?? '', profile }
      : null;
  }

  async signIn(email: string, password: string): Promise<AuthSessionState> {
    const { profile } = await request<{ profile: Profile }>(
      '/api/auth/login',
      { body: { email, password } },
      this.fetcher,
    );
    return { userId: profile.id, email: profile.email ?? '', profile };
  }

  async signOut(): Promise<void> {
    await request('/api/auth/logout', { body: {} }, this.fetcher);
    this.notify();
  }

  onAuthChange(callback: () => void): () => void {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  fetchAllData(): Promise<MentoriaDataset> {
    return this.rpc('fetchAllData');
  }

  updateRankSettings(settings: RankSettings): Promise<RankSettings> {
    return this.rpc('updateRankSettings', settings);
  }

  createStudent(input: CreateStudentInput): Promise<Profile> {
    return this.rpc('createStudent', input);
  }

  updateStudentPlan(
    studentId: string,
    patch: Partial<
      Pick<
        StudentPlan,
        | 'exam_id'
        | 'general_guidance'
        | 'weekly_question_goal'
        | 'low_accuracy_threshold'
        | 'gamification_mode'
      >
    >,
  ): Promise<void> {
    return this.rpc('updateStudentPlan', studentId, patch);
  }

  upsertStudentTopicProgress(
    studentId: string,
    topicId: string,
    patch: Partial<
      Pick<
        StudentTopicProgress,
        'status' | 'manual_revisions' | 'manual_last_studied_at'
      >
    >,
  ): Promise<void> {
    return this.rpc('upsertStudentTopicProgress', studentId, topicId, patch);
  }

  createExam(input: {
    name: string;
    organization: string;
    exam_date: string | null;
  }): Promise<Exam> {
    return this.rpc('createExam', input);
  }

  updateExam(
    id: string,
    patch: Partial<Pick<Exam, 'name' | 'organization' | 'exam_date' | 'is_active'>>,
  ): Promise<void> {
    return this.rpc('updateExam', id, patch);
  }

  deleteExam(id: string): Promise<void> {
    return this.rpc('deleteExam', id);
  }

  createSubject(examId: string, name: string, sortOrder: number): Promise<Subject> {
    return this.rpc('createSubject', examId, name, sortOrder);
  }

  updateSubject(id: string, name: string): Promise<void> {
    return this.rpc('updateSubject', id, name);
  }

  deleteSubject(id: string): Promise<void> {
    return this.rpc('deleteSubject', id);
  }

  createTopic(input: CreateTopicInput): Promise<Topic> {
    return this.rpc('createTopic', input);
  }

  updateTopic(id: string, patch: UpdateTopicInput): Promise<void> {
    return this.rpc('updateTopic', id, patch);
  }

  deleteTopic(id: string): Promise<void> {
    return this.rpc('deleteTopic', id);
  }

  importSyllabus(examId: string, blocks: ParsedSubjectBlock[]): Promise<void> {
    return this.rpc('importSyllabus', examId, blocks);
  }

  createActivity(input: CreateActivityInput): Promise<StudyActivity> {
    return this.rpc('createActivity', input);
  }

  updateActivity(id: string, patch: UpdateActivityInput): Promise<void> {
    return this.rpc('updateActivity', id, patch);
  }

  deleteActivity(id: string): Promise<void> {
    return this.rpc('deleteActivity', id);
  }

  reorderActivities(orderedIds: string[]): Promise<void> {
    return this.rpc('reorderActivities', orderedIds);
  }

  copyGoalsToStudent(
    sourceActivities: StudyActivity[],
    targetStudentId: string,
    existingTargetCount: number,
  ): Promise<number> {
    return this.rpc(
      'copyGoalsToStudent',
      sourceActivities,
      targetStudentId,
      existingTargetCount,
    );
  }

  createStudyLog(input: CreateStudyLogInput): Promise<StudyLog> {
    return this.rpc('createStudyLog', input);
  }

  updateStudyLog(id: string, patch: UpdateStudyLogInput): Promise<void> {
    return this.rpc('updateStudyLog', id, patch);
  }

  deleteStudyLog(id: string): Promise<void> {
    return this.rpc('deleteStudyLog', id);
  }
}

/**
 * `npm run dev` (Vite puro) usa o modo de teste local em localStorage
 * (admin/admin, aluno/aluno). O build de produção e `npm run cf:dev` usam o
 * Worker. Defina VITE_API_MODE=cloudflare para forçar o Worker no dev.
 */
export const isLocalDevMode =
  import.meta.env.DEV && import.meta.env.VITE_API_MODE !== 'cloudflare';

export const defaultMentoriaApi: MentoriaApi = isLocalDevMode
  ? new LocalDevMentoriaApi()
  : new CloudflareMentoriaApi();
