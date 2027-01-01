// Cálculos dos planos semanais. Funções puras, usadas no navegador e no Worker.
import type {
  PlanBlock,
  PlanDetail,
  PlanSession,
  PlanTask,
  PlanWeek,
  ReleaseBacklog,
  ReleaseBacklogWeek,
} from './plan-types';

export const DAILY_EXTRA_SUGGESTION = 150;
export const PLAN_TIMEZONE = 'America/Maceio';

export interface TaskStats {
  /** Questões que contam para a meta da tarefa (sessões próprias + substitutas). */
  done: number;
  correct: number;
  wrong: number;
  blank: number;
  sessions: number;
  /** Data da sessão em que a tarefa atingiu a meta de questões (null = ainda não atingiu). */
  completedOn: string | null;
}

const emptyStats = (): TaskStats => ({ done: 0, correct: 0, wrong: 0, blank: 0, sessions: 0, completedOn: null });

export function todayInZone(timeZone = PLAN_TIMEZONE, now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Diferença em dias entre duas datas YYYY-MM-DD (b - a). */
export function daysBetween(a: string, b: string): number {
  const ms = Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

/** Aproveitamento = acertos / resolvidas, sem divisão por zero. */
export function accuracy(correct: number, resolved: number): number | null {
  return resolved > 0 ? correct / resolved : null;
}

/**
 * Soma as sessões de cada tarefa. Uma atividade manual que substitui parte de
 * uma tarefa-base tem suas sessões somadas à tarefa-base (e não como extra);
 * cada sessão entra em uma única conta.
 */
export function computeTaskStats(
  tasks: PlanTask[],
  sessions: PlanSession[],
): Map<string, TaskStats> {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const stats = new Map<string, TaskStats>(tasks.map((t) => [t.id, emptyStats()]));
  const inOrder = [...sessions].sort(
    (a, b) => a.session_date.localeCompare(b.session_date) || a.created_at.localeCompare(b.created_at),
  );
  for (const s of inOrder) {
    const task = byId.get(s.task_id);
    if (!task) continue;
    const target = (task.replaces_task_id && byId.get(task.replaces_task_id)) || task;
    const st = stats.get(target.id)!;
    st.done += s.resolved;
    st.correct += s.correct;
    st.wrong += s.wrong;
    st.blank += s.blank;
    st.sessions += 1;
    if (!st.completedOn && isTaskComplete(target, st)) st.completedOn = s.session_date;
  }
  return stats;
}

/** Sessões registradas diretamente na tarefa (sem somar as substitutas). */
export function ownSessions(taskId: string, sessions: PlanSession[]) {
  return sessions.filter((s) => s.task_id === taskId);
}

/**
 * A tarefa está concluída assim que o aluno registra uma sessão nela, mesmo com menos questões do que
 * a meta do bloco, ou só com teoria ou videoaula, sem questões (pedidos do Pedro). Registrar a sessão já quer dizer que o aluno
 * corrigiu: não existe confirmação à parte (a coluna `correction_confirmed` ficou no banco, mas não é
 * mais usada). A meta de questões continua valendo para o progresso de questões.
 */
export function isTaskComplete(_task: PlanTask, stats: TaskStats | undefined): boolean {
  return (stats?.sessions ?? 0) > 0;
}

/**
 * Bloco-base que o mentor ignorou nesta meta (pedido do Pedro): não conta na meta, no progresso, nas
 * pendências nem na fila, e não segura a próxima meta. Bloco com questões feitas conta normalmente.
 */
export const isIgnored = (t: PlanTask, stats: Map<string, TaskStats>): boolean =>
  t.kind === 'base' && Boolean(t.ignored) && !isTaskComplete(t, stats.get(t.id));

/** Meta em que o mentor ignorou todos os blocos: não há o que fazer nela, então não segura a seguinte. */
export function isWeekIgnored(weekId: string, tasks: PlanTask[], stats: Map<string, TaskStats>): boolean {
  const base = tasks.filter((t) => t.week_id === weekId && t.kind === 'base');
  return base.length > 0 && base.every((t) => isIgnored(t, stats));
}

/** Atividade que conta como volume próprio (revisão/complemento que não substitui nada). */
export const isStandaloneManual = (t: PlanTask) => t.kind !== 'base' && !t.replaces_task_id;

export interface WeekSummary {
  week: PlanWeek;
  /** Tarefas-base que contam (sem as ignoradas). */
  baseTasks: PlanTask[];
  /** Tarefas-base que o mentor ignorou nesta meta. */
  ignoredTasks: PlanTask[];
  manualTasks: PlanTask[];
  baseTarget: number;
  /** Soma de min(realizadas, meta) das tarefas-base. */
  baseDone: number;
  /** Fração de 0 a 1. */
  progress: number;
  completedBase: number;
  allBaseComplete: boolean;
  /** Data local em que a última tarefa-base foi concluída (se todas foram). */
  baseCompletedOn: string | null;
  /** Sugestão de questões extras (150 × dias restantes após concluir a meta-base). */
  extraSuggestion: number;
  /** Questões em revisões/complementos que não substituem tarefa-base. */
  manualDone: number;
  correct: number;
  resolved: number;
  essaySubmitted: boolean;
}

export function summarizeWeek(
  week: PlanWeek,
  tasks: PlanTask[],
  stats: Map<string, TaskStats>,
  mix?: InterleaveMix,
): WeekSummary {
  const weekTasks = tasks
    .filter((t) => t.week_id === week.id)
    .sort((a, b) => a.position - b.position);
  const ignoredTasks = weekTasks.filter((t) => isIgnored(t, stats));
  const baseTasks = interleaveTasks(
    weekTasks.filter((t) => t.kind === 'base' && !isIgnored(t, stats)),
    INTERLEAVE_CHUNK,
    mix,
  );
  const manualTasks = weekTasks.filter((t) => t.kind !== 'base');

  let baseTarget = 0;
  let baseDone = 0;
  let completedBase = 0;
  let correct = 0;
  let resolved = 0;
  let lastCompletion: string | null = null;
  for (const t of baseTasks) {
    const st = stats.get(t.id) ?? emptyStats();
    baseTarget += t.question_target;
    baseDone += Math.min(st.done, t.question_target);
    correct += st.correct;
    resolved += st.done;
    if (isTaskComplete(t, st)) {
      completedBase += 1;
      const on = st.completedOn;
      if (on && (!lastCompletion || on > lastCompletion)) lastCompletion = on;
    }
  }
  let manualDone = 0;
  for (const t of manualTasks) {
    if (!isStandaloneManual(t)) continue;
    const st = stats.get(t.id) ?? emptyStats();
    manualDone += st.done;
    correct += st.correct;
    resolved += st.done;
  }

  const allBaseComplete = baseTasks.length > 0 && completedBase === baseTasks.length;
  const baseCompletedOn = allBaseComplete ? lastCompletion : null;
  const extraSuggestion = baseCompletedOn
    ? DAILY_EXTRA_SUGGESTION * Math.max(0, daysBetween(baseCompletedOn, week.end_date))
    : 0;

  return {
    week,
    baseTasks,
    ignoredTasks,
    manualTasks,
    baseTarget,
    baseDone,
    progress: baseTarget > 0 ? baseDone / baseTarget : 0,
    completedBase,
    allBaseComplete,
    baseCompletedOn,
    extraSuggestion,
    manualDone,
    correct,
    resolved,
    essaySubmitted: Boolean(week.essay_submitted_at),
  };
}

/** Semana vigente: a que contém hoje; antes do início, a primeira; depois do fim, a última. */
export function currentWeek(weeks: PlanWeek[], today: string): PlanWeek | null {
  const sorted = [...weeks].sort((a, b) => a.number - b.number);
  if (sorted.length === 0) return null;
  const inside = sorted.find((w) => w.start_date <= today && today <= w.end_date);
  if (inside) return inside;
  if (today < sorted[0].start_date) return sorted[0];
  const past = sorted.filter((w) => w.end_date < today);
  return past[past.length - 1] ?? sorted[0];
}

/** Tarefas-base de semanas anteriores que ainda não foram concluídas. */
export function pendingFromPreviousWeeks(
  detail: PlanDetail,
  week: PlanWeek,
  stats: Map<string, TaskStats>,
): PlanTask[] {
  const earlier = new Set(
    detail.weeks.filter((w) => w.number < week.number).map((w) => w.id),
  );
  return detail.tasks.filter(
    (t) => t.kind === 'base' && earlier.has(t.week_id) && !t.ignored && !isTaskComplete(t, stats.get(t.id)),
  );
}

export interface CycleProgress {
  cycle: number;
  target: number;
  done: number;
  completedTasks: number;
  tasks: number;
}

export interface BlockPerformance {
  block: PlanBlock;
  resolved: number;
  correct: number;
  completedCycles: number[];
}

export interface DisciplineHistory {
  disciplineId: string;
  name: string;
  totalBlocks: number;
  /** Blocos distintos concluídos na primeira volta. */
  firstCycleCovered: number;
  cycles: CycleProgress[];
  blocks: BlockPerformance[];
  resolved: number;
  correct: number;
}

/** Cobertura, progresso por volta e aproveitamento por assunto, por disciplina. */
export function disciplineHistory(
  detail: PlanDetail,
  stats: Map<string, TaskStats>,
): DisciplineHistory[] {
  const disciplines = new Map<string, DisciplineHistory>();
  const blocksById = new Map(detail.blocks.map((b) => [b.id, b]));
  const ordered = [...detail.blocks].sort(
    (a, b) => a.discipline_position - b.discipline_position || a.position - b.position,
  );
  for (const b of ordered) {
    let d = disciplines.get(b.discipline_id);
    if (!d) {
      d = {
        disciplineId: b.discipline_id,
        name: b.discipline_name,
        totalBlocks: 0,
        firstCycleCovered: 0,
        cycles: [],
        blocks: [],
        resolved: 0,
        correct: 0,
      };
      disciplines.set(b.discipline_id, d);
    }
    d.totalBlocks += 1;
    d.blocks.push({ block: b, resolved: 0, correct: 0, completedCycles: [] });
  }

  const blockPerf = new Map<string, BlockPerformance>();
  for (const d of disciplines.values()) for (const bp of d.blocks) blockPerf.set(bp.block.id, bp);

  for (const t of detail.tasks) {
    if (t.kind !== 'base' || !t.block_id || isIgnored(t, stats)) continue;
    const block = blocksById.get(t.block_id);
    if (!block) continue;
    const d = disciplines.get(block.discipline_id)!;
    const st = stats.get(t.id) ?? emptyStats();
    const cycle = t.cycle ?? 1;
    let cp = d.cycles.find((c) => c.cycle === cycle);
    if (!cp) {
      cp = { cycle, target: 0, done: 0, completedTasks: 0, tasks: 0 };
      d.cycles.push(cp);
    }
    cp.target += t.question_target;
    cp.done += Math.min(st.done, t.question_target);
    cp.tasks += 1;
    const complete = isTaskComplete(t, st);
    if (complete) {
      cp.completedTasks += 1;
      const bp = blockPerf.get(block.id)!;
      if (!bp.completedCycles.includes(cycle)) bp.completedCycles.push(cycle);
    }
  }

  // Aproveitamento por assunto: cada sessão conta uma vez, no bloco da tarefa
  // em que foi registrada (ou no bloco da tarefa-base que ela substitui).
  const tasksById = new Map(detail.tasks.map((t) => [t.id, t]));
  for (const s of detail.sessions) {
    const own = tasksById.get(s.task_id);
    if (!own) continue;
    const counted = own.replaces_task_id ? tasksById.get(own.replaces_task_id) ?? own : own;
    const blockId = own.block_id ?? counted.block_id;
    const bp = blockId ? blockPerf.get(blockId) : undefined;
    if (!bp) continue;
    bp.resolved += s.resolved;
    bp.correct += s.correct;
    const d = disciplines.get(bp.block.discipline_id)!;
    d.resolved += s.resolved;
    d.correct += s.correct;
  }

  for (const d of disciplines.values()) {
    d.cycles.sort((a, b) => a.cycle - b.cycle);
    d.firstCycleCovered = d.blocks.filter((bp) => bp.completedCycles.includes(1)).length;
  }
  return [...disciplines.values()];
}

/** Rótulo do assunto de uma tarefa: título manual ou assunto do bloco (+ artigos). */
export function taskTopic(task: PlanTask, blocksById: Map<string, PlanBlock>): string {
  if (task.title) return task.title;
  const block = task.block_id ? blocksById.get(task.block_id) : undefined;
  if (!block) return 'Sem assunto';
  return block.article_range ? `${block.topic} (${block.article_range})` : block.topic;
}

/** Blocos de lei divididos em metades precisam que o mentor defina o intervalo de artigos. */
export const needsArticleRange = (b: PlanBlock) => /metade/i.test(b.topic) && !b.article_range;

export interface PlanTotals {
  /** Meta-base de todo o plano e quanto já foi feito dela. */
  totalTarget: number;
  totalDone: number;
  /** Meta-base das metas já iniciadas (até hoje). */
  targetToDate: number;
  doneToDate: number;
  completedTasks: number;
  baseTasks: number;
  /** Tarefas-base de metas já encerradas que continuam pendentes. */
  overdueTasks: number;
  essaysDelivered: number;
  essaysDue: number;
  resolved: number;
  correct: number;
  manualDone: number;
}

/** Números gerais do plano, para a visão geral e o desempenho. */
export function planTotals(detail: PlanDetail, stats: Map<string, TaskStats>): PlanTotals {
  const weekById = new Map(detail.weeks.map((w) => [w.id, w]));
  const totals: PlanTotals = {
    totalTarget: 0,
    totalDone: 0,
    targetToDate: 0,
    doneToDate: 0,
    completedTasks: 0,
    baseTasks: 0,
    overdueTasks: 0,
    essaysDelivered: 0,
    essaysDue: 0,
    resolved: 0,
    correct: 0,
    manualDone: 0,
  };
  for (const t of detail.tasks) {
    const st = stats.get(t.id) ?? emptyStats();
    const week = weekById.get(t.week_id);
    if (t.kind !== 'base') {
      if (isStandaloneManual(t)) totals.manualDone += st.done;
      continue;
    }
    if (isIgnored(t, stats)) continue;
    const counted = Math.min(st.done, t.question_target);
    totals.baseTasks += 1;
    totals.totalTarget += t.question_target;
    totals.totalDone += counted;
    if (week && week.start_date <= detail.today) {
      totals.targetToDate += t.question_target;
      totals.doneToDate += counted;
    }
    const complete = isTaskComplete(t, st);
    if (complete) totals.completedTasks += 1;
    else if (week && week.end_date < detail.today) totals.overdueTasks += 1;
  }
  for (const w of detail.weeks) {
    if (w.essay_submitted_at) totals.essaysDelivered += 1;
    if (w.essay_topic && w.start_date <= detail.today) totals.essaysDue += 1;
  }
  for (const s of detail.sessions) {
    totals.resolved += s.resolved;
    totals.correct += s.correct;
  }
  return totals;
}

/** Assuntos com aproveitamento abaixo do limite (com volume mínimo para não alarmar à toa). */
export function lowAccuracyBlocks(
  history: DisciplineHistory[],
  thresholdPercent: number,
  minQuestions = 20,
) {
  return history
    .flatMap((h) => h.blocks.map((bp) => ({ discipline: h.name, ...bp })))
    .filter((b) => b.resolved >= minQuestions && (b.correct / b.resolved) * 100 < thresholdPercent)
    .sort((a, b) => a.correct / a.resolved - b.correct / b.resolved);
}

// ---------------------------------------------------------------------------
// Reorganização: questões por bloco
// ---------------------------------------------------------------------------

export interface DisciplineVolume {
  discipline_id: string;
  discipline_name: string;
  discipline_position: number;
  /** Questões da disciplina por semana (padrão do plano). */
  weekly_target: number;
  /** Questões em cada bloco; menor que o semanal = mais blocos por semana. */
  per_block: number;
}

export interface RegeneratedTask {
  week_id: string;
  discipline_id: string;
  discipline_name: string;
  block_id: string;
  cycle: number;
  question_target: number;
  position: number;
  links: PlanTask['links'];
  question_bank?: boolean;
  instructions: string | null;
}

export interface RegenerationResult {
  deleteTaskIds: string[];
  creates: RegeneratedTask[];
  /**
   * Tarefas já começadas (com sessão) e não concluídas nas metas reorganizadas: ganham o tamanho novo
   * do bloco, para a meta ficar com o número de blocos combinado.
   */
  resizes: { task_id: string; question_target: number }[];
  /** Volta em que cada disciplina termina o plano. */
  finalCycle: Record<string, number>;
  /** Blocos por semana de cada disciplina. */
  blocksPerWeek: Record<string, number>;
}

/**
 * Blocos agrupados que foram divididos em uma lei ou um assunto por bloco (PPPE, migrations 0026 e 0027;
 * PCPE, 0043 e 0047): a reorganização não os programa de novo e, se a última tarefa mantida for um deles, continua depois da
 * última lei do grupo. Chave e valor são ids de bloco do modelo (`template_block_id`).
 */
const PPPE_LAW = 'pppe-policial-penal-2027:legislacao-especial';
const PCPE_PENAL = 'pcpe-agente-2027:penal';
const PCPE_STATE = 'pcpe-agente-2027:legislacao-estadual';
const PCPE_RLM = 'pcpe-agente-2027:rlm';
export const GROUPED_BLOCK_LAST_LAW: Record<string, string> = {
  [`${PPPE_LAW}:b01`]: `${PPPE_LAW}:b09`,
  [`${PPPE_LAW}:b01:agrupado`]: `${PPPE_LAW}:b09`,
  [`${PPPE_LAW}:b02:agrupado`]: `${PPPE_LAW}:b11`,
  [`${PPPE_LAW}:b03:agrupado`]: `${PPPE_LAW}:b13`,
  [`${PPPE_LAW}:b04:agrupado`]: `${PPPE_LAW}:b15`,
  [`${PPPE_LAW}:b05:agrupado`]: `${PPPE_LAW}:b18`,
  [`${PPPE_LAW}:b06:agrupado`]: `${PPPE_LAW}:b20`,
  [`${PCPE_PENAL}:b05:agrupado`]: `${PCPE_PENAL}:b11`,
  [`${PCPE_PENAL}:b06:agrupado`]: `${PCPE_PENAL}:b13`,
  [`${PCPE_PENAL}:b07:agrupado`]: `${PCPE_PENAL}:b15`,
  [`${PCPE_PENAL}:b08:agrupado`]: `${PCPE_PENAL}:b17`,
  [`${PCPE_STATE}:b06:agrupado`]: `${PCPE_STATE}:b07`,
  [`${PCPE_RLM}:b01:agrupado`]: `${PCPE_RLM}:b08`,
  [`${PCPE_RLM}:b02:agrupado`]: `${PCPE_RLM}:b11`,
  [`${PCPE_RLM}:b03:agrupado`]: `${PCPE_RLM}:b14`,
  [`${PCPE_RLM}:b04:agrupado`]: `${PCPE_RLM}:b16`,
  [`${PCPE_RLM}:b05:agrupado`]: `${PCPE_RLM}:b19`,
  [`${PCPE_RLM}:b06:agrupado`]: `${PCPE_RLM}:b23`,
};

/**
 * Refaz as tarefas-base a partir de uma meta. Mantém o volume semanal de cada
 * disciplina e divide em blocos de `per_block` questões, seguindo a sequência
 * de blocos de onde o aluno parou (com nova volta ao chegar ao fim). Tarefas
 * com sessões, concluídas ou usadas por atividades manuais nunca são apagadas.
 * Cada meta fica com no máximo ceil(semana / bloco) blocos da matéria: os que o
 * aluno já começou contam, e os não concluídos passam ao tamanho novo do bloco.
 * Se ele já concluiu blocos menores, a meta pode ficar com menos questões. Bloco que o mentor ignorou
 * continua ignorado e ocupa o lugar dele na meta, para não voltar como bloco novo.
 */
export function planRegeneration(
  detail: PlanDetail,
  fromWeekNumber: number,
  volumes: DisciplineVolume[],
): RegenerationResult {
  const weeks = [...detail.weeks].sort((a, b) => a.number - b.number);
  const fromWeeks = weeks.filter((w) => w.number >= fromWeekNumber);
  const fromWeekIds = new Set(fromWeeks.map((w) => w.id));
  const withSessions = new Set(detail.sessions.map((s) => s.task_id));
  const referenced = new Set(detail.tasks.map((t) => t.replaces_task_id).filter(Boolean) as string[]);
  const blocksByDiscipline = new Map<string, PlanBlock[]>();
  const isGrouped = (b: PlanBlock) => b.template_block_id !== null && b.template_block_id in GROUPED_BLOCK_LAST_LAW;
  // Só ignora o bloco agrupado se o plano já tiver a última lei do grupo (plano já dividido).
  const templateIds = new Set(detail.blocks.map((b) => b.template_block_id));
  const skipped = (b: PlanBlock) => isGrouped(b) && templateIds.has(GROUPED_BLOCK_LAST_LAW[b.template_block_id!]);
  for (const b of [...detail.blocks].sort((a, b) => a.position - b.position)) {
    if (skipped(b)) continue;
    blocksByDiscipline.set(b.discipline_id, [...(blocksByDiscipline.get(b.discipline_id) ?? []), b]);
  }
  const blockById = new Map(detail.blocks.map((b) => [b.id, b]));

  const deleteTaskIds: string[] = [];
  const kept: PlanTask[] = [];
  const reusable = new Map<string, { links: PlanTask['links']; instructions: string | null; question_bank: boolean }>();
  // Bloco com "Questões do banco" em alguma meta: a repetição criada agora também oferece as questões.
  const bankBlocks = new Set(detail.tasks.filter((t) => t.kind === 'base' && t.question_bank).map((t) => t.block_id));
  for (const t of detail.tasks) {
    if (t.kind !== 'base') continue;
    const removable =
      fromWeekIds.has(t.week_id) && !t.ignored && !withSessions.has(t.id) && !referenced.has(t.id);
    if (removable) {
      deleteTaskIds.push(t.id);
      if (t.block_id && (hasQuestionSource(t) || t.instructions) && !reusable.has(t.block_id)) {
        reusable.set(t.block_id, { links: t.links, instructions: t.instructions, question_bank: Boolean(t.question_bank) });
      }
    } else {
      kept.push(t);
    }
  }

  const creates: RegeneratedTask[] = [];
  const resizes: RegenerationResult['resizes'] = [];
  const stats = computeTaskStats(detail.tasks, detail.sessions);
  const finalCycle: Record<string, number> = {};
  const blocksPerWeek: Record<string, number> = {};
  for (const v of volumes) {
    const blocks = blocksByDiscipline.get(v.discipline_id) ?? [];
    if (blocks.length === 0) continue;
    const perBlock = Math.max(1, Math.min(v.per_block, Math.max(1, v.weekly_target)));
    blocksPerWeek[v.discipline_id] = Math.ceil(v.weekly_target / perBlock);

    // Ponto de partida: o último bloco programado nas metas anteriores à reorganização, na ordem
    // volta → bloco. Tarefas mantidas das metas reorganizadas (com sessão) não mudam esse ponto:
    // quando a sequência chega nelas, o bloco é pulado, para não repetir nem saltar leis.
    let lastIndex = -1;
    let cycle = 1;
    let lastKey = -1;
    const placed = new Set<number>();
    const placedInWeek = new Map<string, Set<number>>();
    for (const t of kept) {
      if (t.discipline_id !== v.discipline_id || !t.block_id) continue;
      let block = blockById.get(t.block_id);
      if (!block) continue;
      if (skipped(block)) {
        const last = GROUPED_BLOCK_LAST_LAW[block.template_block_id!];
        block = detail.blocks.find((b) => b.template_block_id === last);
        if (!block) continue;
      }
      const idx = blocks.findIndex((b) => b.id === block!.id);
      const key = (t.cycle ?? 1) * 10_000 + idx;
      if (fromWeekIds.has(t.week_id)) {
        placed.add(key);
        placedInWeek.set(t.week_id, (placedInWeek.get(t.week_id) ?? new Set()).add(idx));
        continue;
      }
      if (key > lastKey) {
        lastKey = key;
        lastIndex = idx;
        cycle = t.cycle ?? 1;
      }
    }
    // Pula o bloco que o aluno já tem nesta volta ou nesta mesma meta.
    const nextBlock = (weekId: string) => {
      const inWeek = placedInWeek.get(weekId);
      for (let guard = 0; guard <= blocks.length * 2; guard += 1) {
        lastIndex += 1;
        if (lastIndex >= blocks.length) {
          lastIndex = 0;
          cycle += 1;
        }
        if (!placed.has(cycle * 10_000 + lastIndex) && !inWeek?.has(lastIndex)) break;
      }
      return blocks[lastIndex];
    };

    let order = 0;
    for (const w of fromWeeks) {
      // Blocos que o aluno já começou nesta meta contam como blocos dela. Os que ainda não foram
      // concluídos passam a ter o tamanho novo do bloco (nunca menos do que ele já fez).
      const here = kept.filter((t) => t.week_id === w.id && t.discipline_id === v.discipline_id);
      let already = 0;
      for (const t of here) {
        const done = stats.get(t.id)?.done ?? 0;
        let target = t.question_target;
        if (!isTaskComplete(t, stats.get(t.id))) target = Math.max(perBlock, done);
        if (target !== t.question_target) resizes.push({ task_id: t.id, question_target: target });
        already += target;
      }
      let slots = Math.max(0, blocksPerWeek[v.discipline_id] - here.length);
      let remaining = Math.max(0, v.weekly_target - already);
      while (remaining > 0 && slots > 0) {
        const block = nextBlock(w.id);
        const target = Math.min(perBlock, remaining);
        const reuse = reusable.get(block.id);
        creates.push({
          week_id: w.id,
          discipline_id: v.discipline_id,
          discipline_name: v.discipline_name,
          block_id: block.id,
          cycle,
          question_target: target,
          position: v.discipline_position * 100 + (order % 100),
          links: reuse?.links ?? [],
          instructions: reuse?.instructions ?? null,
          question_bank: reuse?.question_bank ?? bankBlocks.has(block.id),
        });
        order += 1;
        slots -= 1;
        remaining -= target;
      }
    }
    finalCycle[v.discipline_id] = cycle;
  }
  return { deleteTaskIds, creates, resizes, finalCycle, blocksPerWeek };
}

// ---------------------------------------------------------------------------
// Ordem intercalada e liberação de metas
// ---------------------------------------------------------------------------

/** Blocos seguidos por matéria (discipline_id → n). Ausente ou 0 = automático. */
export type InterleaveRuns = Record<string, number>;

/** Padrão de intercalação: 2 blocos seguidos de cada matéria. */
export const DEFAULT_RUN_BLOCKS = 2;

/**
 * Intercalação definida pelo mentor, a partir dos ajustes de cada matéria do
 * plano: null = padrão (2 blocos), 0 = automático (~60 questões), n = n blocos.
 */
export function runsOf(disciplines: { discipline_id: string; run_blocks: number | null }[] | undefined): InterleaveRuns {
  const out: InterleaveRuns = {};
  for (const d of disciplines ?? []) {
    const n = d.run_blocks ?? DEFAULT_RUN_BLOCKS;
    if (n > 0) out[d.discipline_id] = n;
  }
  return out;
}

/**
 * Como o mentor quer misturar as matérias na meta de cada aluno:
 * - balanced: proporcional (a matéria com mais blocos restantes vem a seguir);
 * - rotation: rodízio fixo, na ordem das matérias (A, B, C, A, B, C…);
 * - shuffle: sorteio com limite de blocos seguidos, o mesmo sorteio em todas as metas;
 * - weekly_shuffle: sorteio com limite, refeito a cada meta;
 * - performance: matérias com pior aproveitamento (até a meta anterior) vêm antes.
 */
export const MIX_MODES = ['shuffle', 'weekly_shuffle', 'rotation', 'balanced', 'performance'] as const;
export type MixMode = (typeof MIX_MODES)[number];
export const DEFAULT_MIX_MODE: MixMode = 'balanced';
export const MIX_MODE_LABELS: Record<MixMode, string> = {
  shuffle: 'Sorteio com limite',
  weekly_shuffle: 'Novo sorteio a cada meta',
  rotation: 'Rodízio fixo',
  balanced: 'Proporcional aos blocos',
  performance: 'Pelo desempenho',
};

/** Configuração da intercalação de uma meta. */
export interface InterleaveMix {
  runs?: InterleaveRuns;
  mode?: MixMode;
  seed?: number;
  /** Aproveitamento (0–1) por matéria antes de cada meta: week_id → discipline_id → acerto. */
  accuracyBefore?: Map<string, Record<string, number>>;
}

export const isMixMode = (v: unknown): v is MixMode => typeof v === 'string' && (MIX_MODES as readonly string[]).includes(v);

/**
 * Intercalação do plano: blocos seguidos de cada matéria, modo de mistura e
 * sorteio escolhidos pelo mentor, e o aproveitamento usado no modo "pelo desempenho".
 */
export function mixOf(input: {
  assignment: { mix_mode?: string | null; mix_seed?: number | null };
  disciplines: { discipline_id: string; run_blocks: number | null }[] | undefined;
  weeks?: PlanWeek[];
  tasks?: PlanTask[];
  sessions?: { task_id: string; session_date: string; correct: number; resolved: number }[];
}): InterleaveMix {
  const mode = isMixMode(input.assignment.mix_mode) ? input.assignment.mix_mode : DEFAULT_MIX_MODE;
  const mix: InterleaveMix = { runs: runsOf(input.disciplines), mode, seed: Number(input.assignment.mix_seed ?? 0) };
  if (mode === 'performance' && input.weeks && input.tasks && input.sessions) {
    const discOf = new Map(input.tasks.map((t) => [t.id, t.discipline_id]));
    const acc = new Map<string, Record<string, number>>();
    for (const w of input.weeks) {
      const sum: Record<string, { c: number; r: number }> = {};
      for (const s of input.sessions) {
        const d = discOf.get(s.task_id);
        if (!d || s.session_date >= w.start_date) continue;
        sum[d] ??= { c: 0, r: 0 };
        sum[d].c += s.correct;
        sum[d].r += s.resolved;
      }
      acc.set(w.id, Object.fromEntries(Object.entries(sum).filter(([, v]) => v.r > 0).map(([k, v]) => [k, v.c / v.r])));
    }
    mix.accuracyBefore = acc;
  }
  return mix;
}

/** Gerador pseudoaleatório determinístico (mulberry32): o mesmo sorteio para o mentor e o aluno. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Minutos em texto curto: 45min, 2h, 1h 30min. */
export function formatMinutes(total: number): string {
  const m = Math.max(0, Math.round(total));
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h === 0) return `${rest}min`;
  return rest === 0 ? `${h}h` : `${h}h ${rest}min`;
}

/** Soma do tempo das sessões (minutos), opcionalmente só das tarefas indicadas. */
export function sessionMinutes(sessions: { task_id: string; duration_minutes?: number | null }[], taskIds?: Set<string>): number {
  let sum = 0;
  for (const s of sessions) if (!taskIds || taskIds.has(s.task_id)) sum += s.duration_minutes ?? 0;
  return sum;
}

/** Troca de matéria a cada ~60 questões dentro da meta. */
export const INTERLEAVE_CHUNK = 60;

/** Ordem da disciplina a partir da posição salva (modelo: 1..n; reorganizadas: n*100+i). */
const disciplineOrder = (t: PlanTask) => (t.position >= 100 ? Math.floor(t.position / 100) : t.position);

/**
 * Ordena as tarefas-base de uma meta alternando as matérias: pega cerca de
 * 60 questões de uma matéria (ao menos uma tarefa, sem passar muito de 60) e
 * segue para a próxima, em rodízio, até acabar. A sequência de blocos dentro
 * de cada matéria não muda.
 */
export function interleaveTasks(
  tasks: Pick<PlanTask, 'id' | 'discipline_id' | 'cycle' | 'position' | 'question_target'>[] & PlanTask[],
  chunk = INTERLEAVE_CHUNK,
  mix?: InterleaveMix,
): PlanTask[] {
  const runs = mix?.runs;
  const mode = mix ? (mix.mode ?? DEFAULT_MIX_MODE) : null;
  const queues = new Map<string, PlanTask[]>();
  const order: string[] = [];
  const sorted = [...tasks].sort(
    (a, b) => disciplineOrder(a) - disciplineOrder(b) || (a.cycle ?? 1) - (b.cycle ?? 1) || a.position - b.position,
  );
  for (const t of sorted) {
    const key = t.discipline_id ?? t.id;
    if (!queues.has(key)) {
      queues.set(key, []);
      order.push(key);
    }
    queues.get(key)!.push(t);
  }
  const limit = Math.round(chunk * 1.25);
  const out: PlanTask[] = [];
  const takeFrom = (key: string) => {
    const q = queues.get(key)!;
    const run = runs?.[key];
    if (run && run > 0) {
      // Número fixo de blocos seguidos definido pelo mentor.
      for (let i = 0; i < run && q.length > 0; i++) out.push(q.shift()!);
      return;
    }
    let taken = 0;
    while (q.length > 0 && (taken === 0 || taken + q[0].question_target <= limit) && taken < chunk) {
      const t = q.shift()!;
      taken += t.question_target;
      out.push(t);
    }
  };
  if (!mix || mode === 'rotation') {
    // Rodízio simples, na ordem das matérias.
    while (out.length < sorted.length) for (const key of order) takeFrom(key);
    return applyManualOrder(out);
  }
  // Com intercalação por blocos: a cada vez, a matéria com mais blocos restantes
  // (sem repetir a anterior, se houver outra). Assim uma matéria com muitos
  // blocos pequenos fica espalhada pela meta em vez de acumular no fim.
  const weekId = sorted[0]?.week_id ?? '';
  const random =
    mode === 'shuffle' || mode === 'weekly_shuffle'
      ? rng((mix?.seed ?? 0) ^ (mode === 'weekly_shuffle' ? hashString(weekId) : 0x9e3779b9))
      : null;
  const acc = mode === 'performance' ? (mix?.accuracyBefore?.get(weekId) ?? {}) : null;
  let last: string | null = null;
  while (out.length < sorted.length) {
    const open = order.filter((k) => queues.get(k)!.length > 0);
    const candidates = open.length > 1 ? open.filter((k) => k !== last) : open;
    if (random) {
      // Sorteio com peso pelos blocos restantes: nenhuma matéria sobra acumulada no fim.
      const total = candidates.reduce((s, k) => s + queues.get(k)!.length, 0);
      let r = random() * total;
      let pick = candidates[candidates.length - 1];
      for (const k of candidates) {
        r -= queues.get(k)!.length;
        if (r < 0) {
          pick = k;
          break;
        }
      }
      takeFrom(pick);
      last = pick;
      continue;
    }
    if (acc) {
      // Pior aproveitamento primeiro (sem dados = 65%); empate: mais blocos restantes.
      const score = (k: string) => acc[k] ?? 0.65;
      const pick = [...candidates].sort(
        (a, b) => score(a) - score(b) || queues.get(b)!.length - queues.get(a)!.length,
      )[0];
      takeFrom(pick);
      last = pick;
      continue;
    }
    let pick: string | null = null;
    for (const key of order) {
      const n = queues.get(key)!.length;
      if (n === 0) continue;
      if (pick === null) {
        pick = key;
        continue;
      }
      const best = queues.get(pick)!.length;
      if (pick === last && key !== last) pick = key;
      else if (key !== last && n > best) pick = key;
    }
    takeFrom(pick!);
    last = pick;
  }
  return applyManualOrder(out);
}

/**
 * Ordem manual do mentor: blocos que ele arrastou vêm primeiro, na ordem
 * escolhida; os demais (novos, por exemplo) seguem na ordem automática.
 */
function applyManualOrder(tasks: PlanTask[]): PlanTask[] {
  if (!tasks.some((t) => t.manual_order !== null && t.manual_order !== undefined)) return tasks;
  const manual = tasks
    .filter((t) => t.manual_order !== null && t.manual_order !== undefined)
    .sort((a, b) => (a.manual_order ?? 0) - (b.manual_order ?? 0));
  return [...manual, ...tasks.filter((t) => t.manual_order === null || t.manual_order === undefined)];
}

/**
 * Regra de liberação: a meta só aparece para o aluno se o mentor a marcou e,
 * além disso, se o aluno concluiu o que enxerga da meta anterior. Bloco sem caderno
 * não aparece para ele e por isso não segura a próxima. Meta que o aluno já abriu
 * (`opened_at`) continua aberta mesmo se a anterior ganhar bloco novo depois.
 */
export const RELEASE_REQUIRES_COMPLETION = true;

/**
 * O aluno vê a tarefa liberada e, se for tarefa-base, com caderno e não ignorada (ou em que já lançou sessão).
 * `worked` = ids das tarefas com sessão.
 */
export const studentSeesTask = (t: PlanTask, worked: Set<string>) =>
  t.released && (t.kind !== 'base' || worked.has(t.id) || (!t.ignored && hasQuestionSource(t)));

/** A tarefa tem de onde tirar as questões: caderno (link) ou o banco de questões do sistema. */
export const hasQuestionSource = (t: Pick<PlanTask, 'links' | 'question_bank'>) =>
  t.links.length > 0 || Boolean(t.question_bank);

/** Metas que o aluno pode ver, em ordem. */
export function studentVisibleWeeks(
  weeks: PlanWeek[],
  tasks: PlanTask[],
  sessions: PlanSession[],
): PlanWeek[] {
  const sorted = [...weeks].sort((a, b) => a.number - b.number);
  const stats = computeTaskStats(tasks, sessions);
  const worked = new Set(sessions.map((s) => s.task_id));
  const seenTasks = tasks.filter((t) => studentSeesTask(t, worked));
  const visible: PlanWeek[] = [];
  let previousDone = true;
  for (const w of sorted) {
    const ignored = isWeekIgnored(w.id, tasks, stats);
    if (!w.released) {
      // Meta toda ignorada não precisa ser liberada para a seguinte abrir.
      if (ignored) continue;
      if (RELEASE_REQUIRES_COMPLETION) break;
      continue;
    }
    if (RELEASE_REQUIRES_COMPLETION && !previousDone && !w.opened_at) break;
    visible.push(w);
    previousDone = (ignored && previousDone) || summarizeWeek(w, seenTasks, stats).allBaseComplete;
  }
  return visible;
}

/**
 * Fila móvel: dos blocos-base liberados de uma meta, em ordem, o aluno vê no
 * máximo `openBlocks` ainda não concluídos (0 = sem limite). Bloco já iniciado
 * continua aberto mesmo se o mentor diminuir o número depois.
 * Devolve os ids das tarefas-base que ficam na fila (bloqueadas para o aluno).
 */
export function queuedTaskIds(
  weekTasks: PlanTask[],
  stats: Map<string, TaskStats>,
  openBlocks: number,
  mix?: InterleaveMix,
): Set<string> {
  const queued = new Set<string>();
  if (!openBlocks || openBlocks <= 0) return queued;
  // Mesma ordem intercalada que o aluno vê na meta.
  const base = interleaveTasks(
    weekTasks.filter((t) => t.kind === 'base' && t.released && !isIgnored(t, stats)),
    INTERLEAVE_CHUNK,
    mix,
  );
  let open = 0;
  for (const t of base) {
    const st = stats.get(t.id);
    const done = st?.done ?? 0;
    if (isTaskComplete(t, st)) continue;
    if (open < openBlocks || done > 0) {
      open += 1;
      continue;
    }
    queued.add(t.id);
  }
  return queued;
}

/** Tarefas na fila em todas as metas do plano. */
export function queuedInPlan(
  tasks: PlanTask[],
  stats: Map<string, TaskStats>,
  openBlocks: number,
  mix?: InterleaveMix,
): Set<string> {
  const byWeek = new Map<string, PlanTask[]>();
  for (const t of tasks) byWeek.set(t.week_id, [...(byWeek.get(t.week_id) ?? []), t]);
  const out = new Set<string>();
  for (const list of byWeek.values()) for (const id of queuedTaskIds(list, stats, openBlocks, mix)) out.add(id);
  return out;
}

/**
 * Tarefas cujo bloco o aluno já estudou antes: há sessão em outra tarefa do mesmo bloco, anterior à
 * primeira sessão desta (ou esta ainda não começou). Vale mais que a volta (`cycle`), que também
 * cresce quando o bloco da meta anterior nem chegou ao aluno. Complemento que substitui parte de
 * uma tarefa conta como a própria tarefa.
 */
export function revisitedTaskIds(
  tasks: Pick<PlanTask, 'id' | 'block_id' | 'replaces_task_id'>[],
  sessions: Pick<PlanSession, 'task_id' | 'session_date' | 'created_at'>[],
): Set<string> {
  const rootOf = new Map(tasks.map((t) => [t.id, t.replaces_task_id ?? t.id]));
  const firstSession = new Map<string, string>();
  for (const s of sessions) {
    const root = rootOf.get(s.task_id);
    if (!root) continue;
    const at = `${s.session_date}|${s.created_at}`;
    const seen = firstSession.get(root);
    if (!seen || at < seen) firstSession.set(root, at);
  }
  const byBlock = new Map<string, Set<string>>();
  for (const t of tasks) {
    const root = t.replaces_task_id ?? t.id;
    if (!t.block_id || !firstSession.has(root)) continue;
    byBlock.set(t.block_id, (byBlock.get(t.block_id) ?? new Set()).add(root));
  }
  const out = new Set<string>();
  for (const t of tasks) {
    const root = t.replaces_task_id ?? t.id;
    const own = firstSession.get(root);
    for (const other of (t.block_id && byBlock.get(t.block_id)) || []) {
      if (other !== root && (!own || firstSession.get(other)! < own)) out.add(t.id);
    }
  }
  return out;
}

/**
 * Caderno (links) usado no bloco: o da tarefa do bloco com a sessão mais recente; sem sessão com
 * caderno, o da tarefa-base do bloco que tiver links. Serve para a revisão já ir com o caderno.
 */
export function blockNotebookLinks(
  tasks: Pick<PlanTask, 'id' | 'block_id' | 'kind' | 'links'>[],
  sessions: Pick<PlanSession, 'task_id' | 'session_date' | 'created_at'>[],
  blockId: string,
): PlanTask['links'] {
  const withLinks = tasks.filter((t) => t.block_id === blockId && (t.links?.length ?? 0) > 0);
  if (!withLinks.length) return [];
  const lastSession = new Map<string, string>();
  for (const s of sessions) {
    const at = `${s.session_date}|${s.created_at}`;
    const seen = lastSession.get(s.task_id);
    if (!seen || at > seen) lastSession.set(s.task_id, at);
  }
  let best: (typeof withLinks)[number] | null = null;
  let bestAt = '';
  for (const t of withLinks) {
    const at = lastSession.get(t.id);
    if (at && at > bestAt) {
      best = t;
      bestAt = at;
    }
  }
  best ??= withLinks.find((t) => t.kind === 'base') ?? withLinks[0];
  return best.links.map((l) => ({ ...l }));
}

/** Número da última meta que o aluno vê (0 = nenhuma liberada ainda). */
export function unlockedWeekNumber(
  weeks: PlanWeek[],
  tasks: PlanTask[],
  sessions: PlanSession[],
): number {
  const visible = studentVisibleWeeks(weeks, tasks, sessions);
  return visible[visible.length - 1]?.number ?? 0;
}

/**
 * O que falta o mentor liberar num plano: a meta atual do aluno e as `lookahead` seguintes
 * (mais as anteriores que ficaram com bloco liberado por concluir ou sem caderno),
 * com blocos-base ocultos (não liberados, não concluídos) e liberados sem caderno (o aluno não
 * vê), e o progresso do que o aluno já vê em cada meta (blocos concluídos e questões, com
 * min(feitas, meta) por bloco). Também diz quantos blocos o aluno tem abertos agora
 * (0 = está sem nada para fazer).
 */
export function releaseBacklog(
  weeks: PlanWeek[],
  tasks: PlanTask[],
  sessions: PlanSession[],
  blocks: Pick<PlanBlock, 'id' | 'topic'>[] = [],
  lookahead = 2,
): ReleaseBacklog {
  const stats = computeTaskStats(tasks, sessions);
  const worked = new Set(sessions.map((s) => s.task_id));
  const topics = new Map(blocks.map((b) => [b.id, b.topic]));
  const sorted = [...weeks].sort((a, b) => a.number - b.number);
  const visible = studentVisibleWeeks(sorted, tasks, sessions);
  const visibleIds = new Set(visible.map((w) => w.id));
  const hasCaderno = (t: PlanTask) => hasQuestionSource(t) || worked.has(t.id);
  const done = (t: PlanTask) => isTaskComplete(t, stats.get(t.id));
  const counts = (t: PlanTask) => t.kind === 'base' && !isIgnored(t, stats);

  const open_tasks = tasks.filter(
    (t) => counts(t) && visibleIds.has(t.week_id) && t.released && hasCaderno(t) && !done(t),
  ).length;
  const current = visible[visible.length - 1];
  const start = current ? sorted.indexOf(current) : 0;
  const label = (t: PlanTask) => ({
    id: t.id,
    discipline_name: t.discipline_name,
    topic: (t.block_id ? topics.get(t.block_id) : null) ?? t.title,
  });

  const out: ReleaseBacklogWeek[] = [];
  const leftBehind = sorted
    .slice(0, start)
    .filter((w) => tasks.some((t) => t.week_id === w.id && counts(t) && t.released && !done(t)));
  for (const w of [...leftBehind, ...sorted.slice(start, start + 1 + lookahead)]) {
    const all = tasks
      .filter((t) => t.week_id === w.id && counts(t))
      .sort((a, b) => a.position - b.position);
    const pendingBase = all.filter((t) => !done(t));
    // O que o aluno enxerga desta meta (liberado e com caderno), concluído ou não.
    const seen = w.released ? all.filter((t) => t.released && hasCaderno(t)) : [];
    let questions_done = 0;
    let questions_target = 0;
    for (const t of seen) {
      questions_done += Math.min(stats.get(t.id)?.done ?? 0, t.question_target);
      questions_target += t.question_target;
    }
    out.push({
      id: w.id,
      number: w.number,
      start_date: w.start_date,
      end_date: w.end_date,
      released: w.released,
      hidden: pendingBase.filter((t) => !t.released).map((t) => ({ ...label(t), ready: hasCaderno(t) })),
      no_caderno: pendingBase.filter((t) => t.released && !hasCaderno(t)).map(label),
      ignored: tasks.filter((t) => t.week_id === w.id && isIgnored(t, stats)).length,
      progress: {
        blocks_done: seen.filter(done).length,
        blocks_total: seen.length,
        questions_done,
        questions_target,
      },
      open: seen
        .filter((t) => !done(t))
        .map((t) => ({
          ...label(t),
          done: Math.min(stats.get(t.id)?.done ?? 0, t.question_target),
          target: t.question_target,
        })),
    });
  }
  return { open_tasks, current_week: current?.number ?? 0, weeks: out };
}
