// Ferramentas para agilizar o mentor (funções puras, usadas na tela, no Worker e nos testes):
// liberar o que está pronto, fila "Precisa de você", revisões sugeridas e resumo semanal.
import {
  accuracy,
  computeTaskStats,
  daysBetween,
  disciplineHistory,
  isTaskComplete,
  lowAccuracyBlocks,
} from './plan-calc';
import type { PlanBlock, PlanDetail, PlanSession, PlanTask, ReleaseBacklog } from './plan-types';

// ---------------------------------------------------------------------------
// 1. Liberar tudo de uma vez
// ---------------------------------------------------------------------------

/** Dias sem registrar para o aluno virar alerta (sininho e "Precisa de você"). */
export const IDLE_ALERT_DAYS = 3;
/** Janela do alerta de acerto baixo por matéria. */
export const LOW_ACCURACY_WINDOW_DAYS = 14;
/** Mínimo de questões na janela para o alerta de acerto baixo não disparar à toa. */
export const LOW_ACCURACY_MIN_QUESTIONS = 30;

/**
 * O que dá para liberar de uma vez num plano: os blocos ocultos que já têm caderno (na meta atual e
 * nas próximas do "Progresso e liberações") e as metas fechadas que ganham bloco com isso.
 * Bloco sem caderno fica de fora (`waiting`), junto com os liberados que ainda estão sem caderno.
 */
export function readyToRelease(backlog: ReleaseBacklog) {
  const taskIds: string[] = [];
  const weekIds: string[] = [];
  const waiting: { week: number; discipline_name: string | null; topic: string | null }[] = [];
  for (const w of backlog.weeks) {
    const ready = w.hidden.filter((t) => t.ready);
    taskIds.push(...ready.map((t) => t.id));
    if (!w.released && ready.length > 0) weekIds.push(w.id);
    for (const t of [...w.hidden.filter((h) => !h.ready), ...w.no_caderno]) {
      waiting.push({ week: w.number, discipline_name: t.discipline_name, topic: t.topic });
    }
  }
  return { taskIds, weekIds, waiting };
}

// ---------------------------------------------------------------------------
// 6. Revisões sugeridas pelos erros
// ---------------------------------------------------------------------------

export interface ReviewSuggestion {
  block: PlanBlock;
  discipline: string;
  resolved: number;
  correct: number;
  /** Questões sugeridas para a revisão. */
  questions: number;
  /** Orientação que vai junto (o mentor pode mudar). */
  instructions: string;
}

/** Revisão concluída há menos que isso segura uma nova sugestão para o mesmo assunto. */
export const REVIEW_COOLDOWN_DAYS = 7;

const pctText = (v: number | null) => (v === null ? '—' : `${Math.round(v * 100)}%`);

/**
 * Assuntos com acerto abaixo do limite (mínimo de questões) que ainda não têm revisão pendente nem
 * revisão concluída nos últimos dias, do pior para o melhor. Abaixo de 50% sugere 30 questões; senão 20.
 */
export function suggestReviews(
  plan: Pick<PlanDetail, 'blocks' | 'tasks' | 'sessions'>,
  thresholdPercent: number,
  today: string,
  minQuestions = 20,
): ReviewSuggestion[] {
  const stats = computeTaskStats(plan.tasks, plan.sessions);
  const history = disciplineHistory(plan as PlanDetail, stats);
  const skip = new Set<string>();
  for (const t of plan.tasks) {
    if (t.kind !== 'review' || !t.block_id) continue;
    const st = stats.get(t.id);
    if (!isTaskComplete(t, st)) skip.add(t.block_id);
    else if (st?.completedOn && daysBetween(st.completedOn, today) < REVIEW_COOLDOWN_DAYS) skip.add(t.block_id);
  }
  return lowAccuracyBlocks(history, thresholdPercent, minQuestions)
    .filter((b) => !skip.has(b.block.id))
    .map((b) => {
      const acc = accuracy(b.correct, b.resolved);
      return {
        block: b.block,
        discipline: b.discipline,
        resolved: b.resolved,
        correct: b.correct,
        questions: acc !== null && acc < 0.5 ? 30 : 20,
        instructions:
          `Seu acerto em ${b.block.topic} está em ${pctText(acc)}. Refaça primeiro as questões que você errou ` +
          'no caderno, leia os comentários e só depois siga para as novas.',
      };
    });
}

// ---------------------------------------------------------------------------
// 3 e 4. Sinais de cada aluno e fila "Precisa de você"
// ---------------------------------------------------------------------------

export interface LowDiscipline {
  discipline: string;
  resolved: number;
  correct: number;
}

export interface StudentSignal {
  student_id: string;
  student_name: string;
  assignment_id: string;
  /** Último dia com registro (sessão, registro avulso, banco de questões ou flashcard). */
  last_activity: string | null;
  /** Dias desde o último registro (ou desde que recebeu o plano, se nunca registrou). */
  idle_days: number;
  /** Limite de acerto do aluno (%), o mesmo da aba Ajustes da ficha. */
  threshold: number;
  /** Matérias abaixo do limite nos últimos 14 dias. */
  low: LowDiscipline[];
}

export type InboxItem =
  | { kind: 'no_open_task' }
  | { kind: 'ready'; count: number }
  | { kind: 'no_caderno'; count: number }
  | { kind: 'idle'; days: number; last: string | null }
  | { kind: 'low_accuracy'; disciplines: LowDiscipline[]; threshold: number }
  | { kind: 'reviews'; count: number }
  | { kind: 'unread'; count: number };

export interface InboxStudent {
  student_id: string;
  student_name: string;
  assignment_id: string;
  plan_name: string;
  items: InboxItem[];
}

export interface MentorInbox {
  students: InboxStudent[];
  /** Alunos com plano ativo e nada pedindo ação. */
  ok: number;
}

/** Peso de cada item, para a fila mostrar primeiro o mais urgente. */
const WEIGHT: Record<InboxItem['kind'], number> = {
  no_open_task: 100,
  idle: 60,
  ready: 40,
  low_accuracy: 30,
  reviews: 20,
  no_caderno: 15,
  unread: 5,
};

export const inboxWeight = (s: Pick<InboxStudent, 'items'>) => s.items.reduce((n, i) => n + WEIGHT[i.kind], 0);

/** Itens da fila de um aluno a partir dos sinais, do que falta liberar, das revisões e dos avisos. */
export function inboxItems(input: {
  backlog: ReleaseBacklog;
  signal?: StudentSignal;
  reviews: number;
  unread: number;
  idleDays?: number;
}): InboxItem[] {
  const items: InboxItem[] = [];
  const { backlog, signal } = input;
  const { taskIds } = readyToRelease(backlog);
  if (backlog.open_tasks === 0) items.push({ kind: 'no_open_task' });
  if (signal && signal.idle_days >= (input.idleDays ?? IDLE_ALERT_DAYS)) {
    items.push({ kind: 'idle', days: signal.idle_days, last: signal.last_activity });
  }
  if (taskIds.length > 0) items.push({ kind: 'ready', count: taskIds.length });
  const waiting = backlog.weeks.reduce((n, w) => n + w.no_caderno.length + w.hidden.filter((t) => !t.ready).length, 0);
  if (signal && signal.low.length > 0) {
    items.push({ kind: 'low_accuracy', disciplines: signal.low, threshold: signal.threshold });
  }
  if (input.reviews > 0) items.push({ kind: 'reviews', count: input.reviews });
  if (waiting > 0) items.push({ kind: 'no_caderno', count: waiting });
  if (input.unread > 0) items.push({ kind: 'unread', count: input.unread });
  return items;
}

// ---------------------------------------------------------------------------
// 5. Resumo semanal pronto para copiar
// ---------------------------------------------------------------------------

export interface WeeklySummaryDiscipline {
  name: string;
  resolved: number;
  correct: number;
}

export interface WeeklySummaryData {
  student_name: string;
  start: string;
  end: string;
  resolved: number;
  correct: number;
  minutes: number;
  /** Dias com algum registro no período. */
  active_days: number;
  flashcards: number;
  disciplines: WeeklySummaryDiscipline[];
  /** Blocos do plano concluídos no período. */
  blocks_done: number;
  /** Meta atual do aluno (a última que ele vê) e o progresso dela. */
  week: { number: number; progress: number; blocks_done: number; blocks_total: number } | null;
}

/** Período do resumo: últimos 7 dias (até hoje) ou a semana passada (segunda a domingo). */
export function summaryPeriod(kind: 'last7' | 'prevweek', today: string): { start: string; end: string } {
  const at = (offset: number) => {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + offset);
    return d.toISOString().slice(0, 10);
  };
  if (kind === 'last7') return { start: at(-6), end: today };
  const weekday = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7; // 0 = segunda
  return { start: at(-weekday - 7), end: at(-weekday - 1) };
}

const fmt = (n: number) => n.toLocaleString('pt-BR');
const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** "6h30" / "45 min". */
function hours(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
}

/** Texto do resumo no formato do WhatsApp (*negrito*), pronto para colar. */
export function weeklySummaryText(d: WeeklySummaryData, comment?: string | null): string {
  const first = d.student_name.trim().split(/\s+/)[0] || d.student_name;
  const lines = [`*Resumo da semana de ${first}* (${dm(d.start)} a ${dm(d.end)})`, ''];
  if (d.resolved === 0 && d.flashcards === 0) {
    lines.push('Nenhum registro de estudo no período.');
  } else {
    lines.push(`✅ ${fmt(d.resolved)} ${d.resolved === 1 ? 'questão' : 'questões'}${d.resolved > 0 ? ` · ${pctText(accuracy(d.correct, d.resolved))} de acerto` : ''}`);
    const extra = [
      d.minutes > 0 ? `${hours(d.minutes)} de estudo` : null,
      `${d.active_days} ${d.active_days === 1 ? 'dia' : 'dias'} com registro`,
    ].filter(Boolean);
    lines.push(`⏱️ ${extra.join(' · ')}`);
    if (d.flashcards > 0) lines.push(`🃏 ${fmt(d.flashcards)} flashcards estudados`);
    if (d.blocks_done > 0) lines.push(`📦 ${d.blocks_done} ${d.blocks_done === 1 ? 'bloco concluído' : 'blocos concluídos'}`);
  }
  const subjects = [...d.disciplines].filter((x) => x.resolved > 0).sort((a, b) => b.resolved - a.resolved);
  if (subjects.length > 0) {
    lines.push('', '*Por matéria*');
    for (const s of subjects) lines.push(`• ${s.name}: ${fmt(s.resolved)} q · ${pctText(accuracy(s.correct, s.resolved))}`);
  }
  if (d.week) {
    lines.push(
      '',
      `🎯 Meta ${d.week.number}: ${Math.round(d.week.progress * 100)}% (${d.week.blocks_done} de ${d.week.blocks_total} blocos)`,
    );
  }
  const note = comment?.trim();
  if (note) lines.push('', note);
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Horas estudadas por dia
// ---------------------------------------------------------------------------

export interface StudyHoursStudent {
  student_id: string;
  student_name: string;
  /** Soma do período. */
  minutes: number;
  /** Só os dias com registro; `minutes` 0 = estudou, mas não informou o tempo. */
  days: { date: string; minutes: number }[];
}

export interface StudyHoursData {
  start: string;
  end: string;
  students: StudyHoursStudent[];
}

/** Sete dias seguidos: 0 = até hoje, 1 = os sete anteriores, e assim por diante. */
export function studyHoursDays(today: string, weeksBack: number): string[] {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - weeksBack * 7 - 6 + i);
    return d.toISOString().slice(0, 10);
  });
}

/** Tarefas e sessões mínimas para as funções acima (útil no Worker). */
export type PlanRaw = { blocks: PlanBlock[]; tasks: PlanTask[]; sessions: PlanSession[] };
