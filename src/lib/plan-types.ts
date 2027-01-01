// Tipos dos planos semanais (modelos PCPE/PPPE e instâncias por aluno).
import type { ResourceLink } from '@/types/database';

export type PlanTaskKind = 'base' | 'review' | 'extra';

export interface PlanTemplateSummary {
  id: string;
  name: string;
  role: string | null;
  exam_date: string | null;
  start_date: string;
  end_date: string;
  official_notice_page: string | null;
  weekly_question_target: number;
  total_question_target: number;
  source_status: string | null;
  weeks: number;
  disciplines: number;
  tasks: number;
}

export interface PlanAssignment {
  id: string;
  student_id: string;
  template_id: string;
  name: string;
  status: 'active' | 'archived';
  assigned_at: string;
  archived_at: string | null;
  /** Fila móvel: blocos-base abertos por vez para o aluno (0 = sem limite). */
  open_blocks: number;
  /** Mistura das matérias nas metas (ver MIX_MODES em plan-calc). */
  mix_mode?: string;
  mix_seed?: number;
}

export interface PlanBlock {
  id: string;
  assignment_id: string;
  template_block_id: string | null;
  discipline_id: string;
  discipline_name: string;
  discipline_position: number;
  position: number;
  topic: string;
  article_range: string | null;
}

/** Toda proposta do Cebraspe pede três aspectos. */
export const ESSAY_QUESTION_COUNT = 3;

export interface PlanWeek {
  id: string;
  assignment_id: string;
  number: number;
  start_date: string;
  end_date: string;
  question_target: number;
  essay_topic: string | null;
  /** Perguntas (aspectos) para desenvolver sobre o tema, no padrão do Cebraspe; vazio = só o tema. */
  essay_questions?: string[];
  essay_submitted_at: string | null;
  essay_notes: string | null;
  /** Tempo que levou a redação, em minutos. */
  essay_minutes?: number | null;
  /** Liberada pelo mentor para o aluno. */
  released: boolean;
  /** Quando o aluno viu a meta pela primeira vez; depois disso ela não volta a fechar. */
  opened_at?: string | null;
}

export interface PlanTask {
  id: string;
  assignment_id: string;
  week_id: string;
  kind: PlanTaskKind;
  template_task_id: string | null;
  block_id: string | null;
  discipline_id: string | null;
  discipline_name: string | null;
  cycle: number | null;
  title: string | null;
  question_target: number;
  links: ResourceLink[];
  instructions: string | null;
  replaces_task_id: string | null;
  position: number;
  /** Liberada pelo mentor para o aluno. */
  released: boolean;
  /**
   * Questões do banco do sistema: vale como caderno, o aluno resolve no app e as respostas
   * contam na meta de questões do bloco (sessão automática do dia).
   */
  question_bank?: boolean;
  /** Tarefa-base que o mentor ignorou nesta meta: não chega ao aluno, não conta e não segura a próxima. */
  ignored?: boolean;
  /** Posição escolhida pelo mentor ao arrastar (null = ordem automática). */
  manual_order?: number | null;
  /** Só para o aluno: bloco na fila (abre quando ele concluir os anteriores). */
  locked?: boolean;
}

export interface PlanSession {
  id: string;
  task_id: string;
  student_id: string;
  session_date: string;
  correct: number;
  wrong: number;
  blank: number;
  resolved: number;
  notes: string | null;
  created_at: string;
  /** 1 quando o mentor lançou a sessão em nome do aluno. */
  logged_by_mentor?: number;
  /** Tempo da sessão em minutos (opcional). */
  duration_minutes?: number | null;
  /** O que foi feito; teoria e videoaula não têm questões (resolved = 0). Ausente = questões. */
  study_kind?: StudyKind;
  /** 1 quando a sessão vem das respostas no banco de questões (uma por dia e tarefa). */
  from_question_bank?: number;
}

/** Tudo de uma instância de plano, como o servidor devolve. */
export interface PlanDetail {
  assignment: PlanAssignment;
  blocks: PlanBlock[];
  weeks: PlanWeek[];
  tasks: PlanTask[];
  sessions: PlanSession[];
  /** Metas ainda bloqueadas para o aluno (só aparecem depois de concluir a atual). */
  locked_weeks: number;
  /** Volume semanal e questões por bloco de cada disciplina deste plano. */
  disciplines: PlanDisciplineVolume[];
  /** Data de hoje no fuso do plano (America/Maceio), formato YYYY-MM-DD. */
  today: string;
}

export interface PlanOverview {
  templates: PlanTemplateSummary[];
  assignments: PlanAssignment[];
}

/** Um bloco que o aluno ainda não vê (para a visão "Falta liberar"). */
export interface ReleaseBacklogTask {
  id: string;
  discipline_name: string | null;
  topic: string | null;
  /** Só nos ocultos: já tem caderno (ou questões do banco), então pode ser liberado. */
  ready?: boolean;
}

/** Meta atual ou próxima: o que falta liberar (meta, blocos ocultos, sem caderno) e o progresso do aluno nela. */
export interface ReleaseBacklogWeek {
  id: string;
  number: number;
  start_date: string;
  end_date: string;
  released: boolean;
  /** Blocos-base não liberados e ainda não concluídos. */
  hidden: ReleaseBacklogTask[];
  /** Blocos-base liberados, sem caderno e sem sessão: o aluno não vê. */
  no_caderno: ReleaseBacklogTask[];
  /** Quantos blocos-base o mentor ignorou nesta meta (ficam fora das outras listas e do progresso). */
  ignored: number;
  /** Progresso do que o aluno vê nesta meta (blocos-base liberados com caderno). */
  progress: {
    blocks_done: number;
    blocks_total: number;
    /** Σ min(feitas, meta) dos blocos vistos. */
    questions_done: number;
    questions_target: number;
  };
  /** Blocos que o aluno vê e ainda não concluiu, com quantas questões já fez. */
  open: Array<ReleaseBacklogTask & { done: number; target: number }>;
}

export interface ReleaseBacklog {
  /** Blocos-base que o aluno vê e ainda não concluiu. 0 = aluno sem nada para fazer. */
  open_tasks: number;
  /** Número da meta atual do aluno (0 = nenhuma liberada). */
  current_week: number;
  weeks: ReleaseBacklogWeek[];
}

export interface StudentReleaseBacklog extends ReleaseBacklog {
  student_id: string;
  student_name: string;
  assignment_id: string;
  plan_name: string;
}

export interface PlanImportResult {
  templates: number;
  weeks: number;
  tasks: number;
  essays: number;
  inserted: number;
  /** Linhas dos modelos que já existiam e mudaram no arquivo. */
  updated: number;
  /** Disciplinas novas do modelo levadas aos planos ativos dos alunos. */
  studentBlocksAdded: number;
  studentTasksAdded: number;
}

export interface UpdatePlanTaskInput {
  question_target?: number;
  links?: ResourceLink[];
  instructions?: string | null;
  title?: string | null;
  block_id?: string | null;
  cycle?: number | null;
  week_id?: string;
  question_bank?: boolean;
}

export interface CreateManualTaskInput {
  week_id: string;
  kind: 'review' | 'extra';
  title: string;
  question_target: number;
  discipline_id?: string | null;
  block_id?: string | null;
  links?: ResourceLink[];
  instructions?: string | null;
  replaces_task_id?: string | null;
}

/** Tempo de flashcards registrado pelo cronômetro. */
export interface FlashcardTimeEntry {
  id: string;
  minutes: number;
}

/** O que o aluno fez no bloco: questões (padrão), só teoria ou videoaula. */
export const STUDY_KINDS = ['questoes', 'teoria', 'videoaula'] as const;
export type StudyKind = (typeof STUDY_KINDS)[number];
export const STUDY_KIND_LABEL: Record<StudyKind, string> = { questoes: 'Questões', teoria: 'Só teoria', videoaula: 'Videoaula' };

export interface CreatePlanSessionInput {
  task_id: string;
  session_date?: string;
  correct: number;
  wrong: number;
  blank?: number;
  notes?: string | null;
  /** Tempo que levou, em minutos (opcional). */
  duration_minutes?: number | null;
  /** Ausente = questões. Em teoria e videoaula os acertos e erros são ignorados e o tempo é obrigatório. */
  study_kind?: StudyKind;
}

export interface PlanDisciplineVolume {
  discipline_id: string;
  discipline_name: string;
  discipline_position: number;
  weekly_target: number;
  per_block: number;
  /** Blocos seguidos da matéria antes de passar para a próxima (null = padrão 2, 0 = automático ~60 questões). */
  run_blocks: number | null;
}

export interface RegeneratePlanInput {
  /** Número da meta a partir da qual as tarefas são refeitas. */
  from_week: number;
  /** Questões por bloco, por disciplina. */
  per_block: Record<string, number>;
  /** Blocos seguidos por matéria na intercalação (0 = automático, ~60 questões). */
  run_blocks?: Record<string, number>;
  /** Questões por semana, por disciplina (padrão: o valor atual). */
  weekly_target?: Record<string, number>;
}

export interface RegeneratePlanResult {
  removed: number;
  created: number;
  finalCycle: Record<string, number>;
}
