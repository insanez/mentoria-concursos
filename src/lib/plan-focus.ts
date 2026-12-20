// Pedido para abrir uma tarefa ou meta específica no plano do aluno (clique num aviso do sininho).
// Fica guardado até o plano certo carregar e abrir o que foi pedido.
import { useSyncExternalStore } from 'react';

export interface PlanFocus {
  /** Aluno do aviso. */
  studentId: string;
  /** Plano (atribuição) do aviso. */
  assignmentId: string;
  /** Tarefa: abre o pop-up dela. Meta: mostra a meta. */
  kind: 'task' | 'week';
  /** Id da tarefa ou da meta. */
  refId: string;
  /** Muda a cada pedido, para o mesmo aviso poder ser aberto de novo. */
  nonce: number;
}

let pending: PlanFocus | null = null;
let counter = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

export function requestPlanFocus(focus: Omit<PlanFocus, 'nonce'>): void {
  pending = { ...focus, nonce: ++counter };
  emit();
}

/** Tira o pedido depois de atendido (só se ainda for o mesmo). */
export function clearPlanFocus(nonce: number): void {
  if (pending?.nonce !== nonce) return;
  pending = null;
  emit();
}

export function currentPlanFocus(): PlanFocus | null {
  return pending;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePlanFocus(): PlanFocus | null {
  return useSyncExternalStore(subscribe, currentPlanFocus, currentPlanFocus);
}
