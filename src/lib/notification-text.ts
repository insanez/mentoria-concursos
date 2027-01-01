// Texto dos avisos do sininho (função pura, usada na tela e nos testes).
import type { MentorNotification } from './notification-types';

const ACTION: Record<string, string> = {
  base: 'concluiu o bloco',
  review: 'concluiu a revisão',
  extra: 'concluiu o complemento',
};

/** Primeiro nome do aluno ("Ana Paula Souza" vira "Ana"). */
export function firstName(full: string): string {
  return full.trim().split(/\s+/)[0] || full;
}

/** "Ana concluiu o bloco Direito Penal" / "Ana concluiu a Meta 3" / "Ana está há 3 dias sem registrar". */
export function notificationHeadline(n: MentorNotification): string {
  const who = firstName(n.student_name);
  if (n.kind === 'student_idle') return `${who} está há ${n.title}`;
  if (n.kind === 'low_accuracy') return `${who} está com acerto baixo em ${n.title}`;
  if (n.kind === 'flashcards') return `${who} estudou ${n.title}`;
  if (n.kind === 'week_done') return `${who} concluiu a ${n.title}`;
  return `${who} ${ACTION[n.task_kind ?? 'base'] ?? ACTION.base} ${n.title}`;
}

/** "40 questões, 78%" (aproveitamento ponderado, arredondado). */
export function notificationNumbers(n: MentorNotification): string {
  if (n.kind === 'student_idle') return 'Mande uma mensagem';
  const [one, many] = n.kind === 'flashcards' ? ['resposta', 'respostas'] : ['questão', 'questões'];
  const q = `${n.resolved.toLocaleString('pt-BR')} ${n.resolved === 1 ? one : many}`;
  if (n.resolved <= 0) return n.kind === 'task_done' || n.kind === 'week_done' ? 'sem questões (teoria ou videoaula)' : q;
  return `${q}, ${Math.round((n.correct / n.resolved) * 100)}%`;
}

/** "agora", "há 5 min", "há 3 h", "ontem", "há 4 dias" ou a data. */
export function timeAgo(iso: string, now = new Date()): string {
  const diff = Math.max(0, now.getTime() - Date.parse(iso));
  const min = Math.floor(diff / 60_000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.floor(h / 24);
  if (d === 1) return 'ontem';
  if (d < 7) return `há ${d} dias`;
  return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}
