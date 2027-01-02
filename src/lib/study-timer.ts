// Cronômetro de estudo do topo (só do aluno). O estado fica no aparelho e guarda a hora em que
// começou, não um contador: continua certo ao trocar de página, recarregar ou fechar o site.
import { useCallback, useEffect, useRef, useState } from 'react';
import { rpcCall } from './api';
import { computeTaskStats, isTaskComplete, mixOf, ownSessions, PLAN_TIMEZONE, summarizeWeek, todayInZone } from './plan-calc';
import type { FlashcardTimeEntry, PlanDetail, PlanTask, PlanWeek } from './plan-types';

export interface TimerState {
  /** Momento (ms) em que voltou a contar; null = parado ou pausado. */
  startedAt: number | null;
  /** Tempo já contado antes disso (ms). */
  elapsed: number;
}

export type TimerStatus = 'idle' | 'running' | 'paused';

export const EMPTY_TIMER: TimerState = { startedAt: null, elapsed: 0 };
export const timerKey = (userId: string) => `mentoria:cronometro:${userId}`;

export const timerMs = (s: TimerState, now: number) => s.elapsed + (s.startedAt === null ? 0 : Math.max(0, now - s.startedAt));
export const timerStatus = (s: TimerState): TimerStatus => (s.startedAt !== null ? 'running' : s.elapsed > 0 ? 'paused' : 'idle');

/** Minutos para registrar: arredonda, com mínimo de 1 e máximo de 24 horas. */
export const timerMinutes = (ms: number) => Math.min(1440, Math.max(1, Math.round(ms / 60_000)));

/** "42:15" ou "1:25:40". */
export function formatClock(ms: number): string {
  const total = Math.floor(ms / 1000);
  const two = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(total / 3600);
  return `${h > 0 ? `${h}:` : ''}${two(Math.floor((total % 3600) / 60))}:${two(total % 60)}`;
}

export function readTimer(key: string): TimerState {
  try {
    const raw = JSON.parse(window.localStorage.getItem(key) ?? 'null') as Partial<TimerState> | null;
    if (!raw || typeof raw.elapsed !== 'number' || !(raw.elapsed >= 0)) return EMPTY_TIMER;
    return { elapsed: raw.elapsed, startedAt: typeof raw.startedAt === 'number' ? raw.startedAt : null };
  } catch {
    return EMPTY_TIMER;
  }
}

export function useStudyTimer(userId: string) {
  const key = timerKey(userId);
  const [state, setState] = useState<TimerState>(() => readTimer(key));
  const [now, setNow] = useState(() => Date.now());
  const running = state.startedAt !== null;

  useEffect(() => {
    if (!running) return;
    const tick = () => setNow(Date.now());
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [running]);

  // Outra aba do site começou, pausou ou registrou: as duas mostram o mesmo cronômetro.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === key || e.key === null) setState(readTimer(key));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [key]);

  const save = useCallback(
    (next: TimerState) => {
      setState(next);
      setNow(Date.now());
      try {
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // sem armazenamento no aparelho: conta só enquanto a página estiver aberta
      }
    },
    [key],
  );

  return {
    status: timerStatus(state),
    ms: timerMs(state, now),
    /** Começa ou continua; `fromMs` troca o tempo já contado (corrigido pelo aluno). */
    play: (fromMs?: number) => save({ elapsed: fromMs ?? timerMs(state, Date.now()), startedAt: Date.now() }),
    /** Pausa e devolve o tempo contado até aqui. */
    pause: () => {
      const elapsed = timerMs(state, Date.now());
      save({ elapsed, startedAt: null });
      return elapsed;
    },
    reset: () => save(EMPTY_TIMER),
  };
}

// ---- O que dá para registrar ------------------------------------------------

/** Blocos abertos e ainda não concluídos, na ordem que o aluno vê (revisões e complementos primeiro). */
export function availableTasks(detail: PlanDetail): PlanTask[] {
  const stats = computeTaskStats(detail.tasks, detail.sessions);
  const mix = mixOf(detail);
  const open = (t: PlanTask) =>
    !t.locked && (t.replaces_task_id ? ownSessions(t.id, detail.sessions).length === 0 : !isTaskComplete(t, stats.get(t.id)));
  return [...detail.weeks]
    .sort((a, b) => a.number - b.number)
    .flatMap((w) => {
      const s = summarizeWeek(w, detail.tasks, stats, mix);
      return [...s.manualTasks, ...s.baseTasks].filter(open);
    });
}

/** Redações com tema, ainda não entregues. */
export const availableEssays = (detail: PlanDetail): PlanWeek[] =>
  [...detail.weeks].sort((a, b) => a.number - b.number).filter((w) => w.essay_topic && !w.essay_submitted_at);

/** Redações já entregues hoje: o cronômetro as mostra para o aluno não registrar o mesmo tempo em outra. */
export const essaysDoneToday = (detail: PlanDetail): PlanWeek[] =>
  detail.weeks.filter(
    (w) => w.essay_topic && w.essay_submitted_at && todayInZone(PLAN_TIMEZONE, new Date(w.essay_submitted_at)) === detail.today,
  );

// ---- Flashcards -------------------------------------------------------------

export const flashcardTimeApi = {
  add: (minutes: number) => rpcCall<void>('addFlashcardTime', minutes),
  today: () => rpcCall<FlashcardTimeEntry[]>('todayFlashcardTime'),
  remove: (id: string) => rpcCall<void>('deleteFlashcardTime', id),
};

// ---- Aviso para as telas abertas ----------------------------------------------

const REGISTERED = 'mentoria:estudo-registrado';

/** O cronômetro registrou algo: a tela aberta (plano, ranking, desempenho) busca os dados de novo. */
export const announceStudy = () => window.dispatchEvent(new Event(REGISTERED));

export function useStudyRegistered(onRegistered: () => unknown) {
  const ref = useRef(onRegistered);
  useEffect(() => {
    ref.current = onRegistered;
  });
  useEffect(() => {
    const run = () => void ref.current();
    window.addEventListener(REGISTERED, run);
    return () => window.removeEventListener(REGISTERED, run);
  }, []);
}
