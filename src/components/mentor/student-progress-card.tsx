import { useMemo } from 'react';
import { MessageSquareText } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { formatDateBr } from '@/lib/domain';
import { computeTaskStats, planTotals } from '@/lib/plan-calc';
import type { PlanDetail } from '@/lib/plan-types';

const pct = (done: number, total: number) => (total > 0 ? Math.round((done / total) * 100) : 0);
const fmt = (n: number) => n.toLocaleString('pt-BR');

/** Mentor, aba Desempenho: ritmo no plano, tarefas atrasadas e o que o aluno escreveu nas sessões. */
export function StudentProgressCard({ detail }: { detail: PlanDetail }) {
  const { totals, notes } = useMemo(() => {
    const blocks = new Map(detail.blocks.map((b) => [b.id, b]));
    const tasks = new Map(detail.tasks.map((t) => [t.id, t]));
    return {
      totals: planTotals(detail, computeTaskStats(detail.tasks, detail.sessions)),
      notes: detail.sessions
        .filter((s) => s.notes?.trim())
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .slice(0, 6)
        .map((session) => {
          const task = tasks.get(session.task_id);
          const topic = (task?.block_id ? blocks.get(task.block_id)?.topic : undefined) ?? task?.title;
          return { session, label: [task?.discipline_name, topic].filter(Boolean).join(' · ') };
        }),
    };
  }, [detail]);

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Ritmo no plano</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          <p>
            <strong className="text-lg">{pct(totals.doneToDate, totals.targetToDate)}%</strong> do previsto até hoje
          </p>
          <Progress value={pct(totals.totalDone, totals.totalTarget)} aria-label="Progresso no plano todo" />
          <p className="text-muted-foreground">
            {fmt(totals.totalDone)} de {fmt(totals.totalTarget)} questões-base no plano todo
          </p>
          <p>
            <strong>{totals.overdueTasks}</strong> {totals.overdueTasks === 1 ? 'tarefa atrasada' : 'tarefas atrasadas'}
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-1.5 text-sm">
            <MessageSquareText className="h-4 w-4" /> Observações recentes do aluno
          </CardTitle>
        </CardHeader>
        <CardContent>
          {notes.length === 0 ? (
            <p className="text-xs text-muted-foreground">Nenhuma observação nas sessões.</p>
          ) : (
            <ul className="space-y-2 text-xs">
              {notes.map(({ session, label }) => (
                <li key={session.id}>
                  <p className="text-muted-foreground">
                    {formatDateBr(session.session_date)} · {label}
                  </p>
                  <p>{session.notes}</p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
