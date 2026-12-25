// Ferramentas do mentor (liberar pronto, cadernos do modelo, fila, resumo semanal). Passam pelo /api/rpc.
import { rpcCall } from './api';
import type { MentorInbox, StudyHoursData, WeeklySummaryData } from './mentor-tools';
import type { ResourceLink } from '@/types/database';

export interface ReleaseReadyResult {
  tasks: number;
  weeks: number;
  students: number;
  waiting: {
    student_id: string;
    student_name: string;
    items: { week: number; discipline_name: string | null; topic: string | null }[];
  }[];
}

export interface TemplateCadernos {
  template_id: string;
  name: string;
  active_plans: number;
  disciplines: {
    id: string;
    name: string;
    blocks: { id: string; topic: string; links: ResourceLink[]; plans_missing: number }[];
  }[];
}

export const mentorToolsApi = {
  /** Sem plano, libera o que está pronto de todos os alunos. */
  releaseReady: (assignmentId?: string) => rpcCall<ReleaseReadyResult>('releaseReady', assignmentId ?? null),
  inbox: () => rpcCall<MentorInbox>('mentorInbox'),
  templateCadernos: (templateId: string) => rpcCall<TemplateCadernos>('templateCadernos', templateId),
  setTemplateBlockLinks: (templateBlockId: string, links: ResourceLink[], applyToActive: boolean) =>
    rpcCall<{ filled: number }>('setTemplateBlockLinks', templateBlockId, links, applyToActive),
  pullTemplateCadernos: (templateId: string) => rpcCall<{ filled: number }>('pullTemplateCadernos', templateId),
  weeklySummary: (studentId: string, start: string, end: string) =>
    rpcCall<WeeklySummaryData>('weeklySummary', studentId, start, end),
  studyHours: (start: string, end: string) => rpcCall<StudyHoursData>('studyHours', start, end),
  weeklySummaryComment: (studentId: string, start: string, end: string) =>
    rpcCall<{ comment: string }>('weeklySummaryComment', studentId, start, end),
};
