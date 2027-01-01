// Chamadas dos planos semanais (PCPE/PPPE). Passam pelo mesmo /api/rpc do Worker.
import { rpcCall } from './api';
import type {
  CreateManualTaskInput,
  CreatePlanSessionInput,
  PlanAssignment,
  PlanDetail,
  PlanImportResult,
  PlanOverview,
  PlanSession,
  PlanTask,
  RegeneratePlanInput,
  RegeneratePlanResult,
  StudentReleaseBacklog,
  UpdatePlanTaskInput,
} from './plan-types';

export const plansApi = {
  overview: (studentId?: string | null) => rpcCall<PlanOverview>('planOverview', studentId ?? null),
  importTemplates: () => rpcCall<PlanImportResult>('importPlanTemplates'),
  assign: (studentId: string, templateId: string) =>
    rpcCall<PlanAssignment>('assignPlan', studentId, templateId),
  get: (assignmentId: string) => rpcCall<PlanDetail>('getPlan', assignmentId),
  updateWeek: (
    weekId: string,
    patch: { start_date?: string; end_date?: string; essay_topic?: string | null; essay_questions?: string[] },
  ) => rpcCall<void>('updatePlanWeek', weekId, patch),
  updateBlock: (blockId: string, patch: { topic?: string; article_range?: string | null }) =>
    rpcCall<void>('updatePlanBlock', blockId, patch),
  updateTask: (taskId: string, patch: UpdatePlanTaskInput) =>
    rpcCall<void>('updatePlanTask', taskId, patch),
  createManualTask: (input: CreateManualTaskInput) => rpcCall<PlanTask>('createManualTask', input),
  deleteManualTask: (taskId: string) => rpcCall<void>('deleteManualTask', taskId),
  createSession: (input: CreatePlanSessionInput) => rpcCall<PlanSession>('createPlanSession', input),
  updateSession: (sessionId: string, input: Omit<CreatePlanSessionInput, 'task_id'>) =>
    rpcCall<PlanSession>('updatePlanSession', sessionId, input),
  deleteSession: (sessionId: string) => rpcCall<void>('deletePlanSession', sessionId),
  /** `extra`: tempo que levou (minutos) e data da entrega (padrão: hoje). */
  setEssay: (weekId: string, submitted: boolean, extra?: { minutes?: number | null; date?: string }) =>
    rpcCall<void>('setEssaySubmitted', weekId, submitted, null, extra ?? null),
  setWeekReleased: (weekId: string, released: boolean, withTasks = false) =>
    rpcCall<void>('setWeekReleased', weekId, released, withTasks),
  setTaskReleased: (taskId: string, released: boolean) => rpcCall<void>('setTaskReleased', taskId, released),
  /** Ignora (ou reativa) blocos-base: saem da conta da meta e o aluno não os vê. */
  setTasksIgnored: (taskIds: string[], ignored: boolean) => rpcCall<number>('setTasksIgnored', taskIds, ignored),
  reorderWeek: (weekId: string, taskIds: string[]) => rpcCall<void>('reorderWeekTasks', weekId, taskIds),
  setOpenBlocks: (assignmentId: string, openBlocks: number) => rpcCall<void>('setPlanOpenBlocks', assignmentId, openBlocks),
  /** Modo de mistura das matérias; reshuffle = sortear de novo. */
  setMix: (assignmentId: string, mode: string, reshuffle = false) =>
    rpcCall<void>('setPlanMix', assignmentId, mode, reshuffle),
  /** Só mentor: o que falta liberar para cada aluno. */
  releaseBacklog: () => rpcCall<StudentReleaseBacklog[]>('releaseBacklog'),
  regenerate: (assignmentId: string, input: RegeneratePlanInput) =>
    rpcCall<RegeneratePlanResult>('regeneratePlan', assignmentId, input),
};
