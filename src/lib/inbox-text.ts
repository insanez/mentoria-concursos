// Textos dos sinais de cada aluno nas telas Hoje e Alunos.
import type { InboxItem } from './mentor-tools';
import type { ReleaseBacklog } from './plan-types';

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const pct = (correct: number, resolved: number) => `${Math.round((correct / Math.max(1, resolved)) * 100)}%`;

export function itemText(i: InboxItem): { text: string; tone: 'danger' | 'warning' | 'muted' } {
  switch (i.kind) {
    case 'no_open_task':
      return { text: 'Sem tarefa aberta', tone: 'danger' };
    case 'idle':
      return { text: `${i.days} dias sem registrar`, tone: 'danger' };
    case 'ready':
      return { text: plural(i.count, 'bloco pronto para liberar', 'blocos prontos para liberar'), tone: 'warning' };
    case 'low_accuracy':
      return {
        text: `Acerto baixo: ${i.disciplines
          .slice(0, 2)
          .map((d) => `${d.discipline} ${pct(d.correct, d.resolved)}`)
          .join(', ')}${i.disciplines.length > 2 ? '...' : ''}`,
        tone: 'danger',
      };
    case 'reviews':
      return { text: plural(i.count, 'revisão sugerida', 'revisões sugeridas'), tone: 'warning' };
    case 'no_caderno':
      return { text: plural(i.count, 'bloco sem caderno', 'blocos sem caderno'), tone: 'muted' };
    case 'unread':
      return { text: plural(i.count, 'aviso não lido', 'avisos não lidos'), tone: 'muted' };
  }
}

/** Progresso da meta atual do aluno, ou null quando ele ainda não vê nenhum bloco dela. */
export function currentWeekProgress(s: ReleaseBacklog) {
  const week = s.weeks.find((w) => w.number === s.current_week);
  if (!week || week.progress.blocks_total === 0) return null;
  const p = week.progress;
  return {
    number: week.number,
    share: p.questions_target > 0 ? p.questions_done / p.questions_target : 0,
    blocksDone: p.blocks_done,
    blocksTotal: p.blocks_total,
  };
}
