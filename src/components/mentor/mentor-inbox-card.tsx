// "Precisa de você": numa lista só, os alunos com algo pedindo ação do mentor (sem tarefa aberta,
// parado, blocos prontos para liberar, acerto baixo, revisões sugeridas, sem caderno, avisos não lidos),
// com o botão da ação ao lado.
import { useCallback, useEffect, useState } from 'react';
import { BellRing, FileText, Inbox, Zap } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { InboxItem, InboxStudent, MentorInbox } from '@/lib/mentor-tools';
import { mentorToolsApi } from '@/lib/mentor-tools-api';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const pct = (correct: number, resolved: number) => `${Math.round((correct / Math.max(1, resolved)) * 100)}%`;

function itemText(i: InboxItem): { text: string; tone: 'danger' | 'warning' | 'muted' } {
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

export function MentorInboxCard({
  onOpenPlan,
  onOpenPerformance,
  onOpenSummary,
  refreshKey = 0,
}: {
  onOpenPlan: (studentId: string) => void;
  onOpenPerformance: (studentId: string) => void;
  onOpenSummary: (studentId: string) => void;
  /** Muda quando outra parte da tela libera algo, para recarregar. */
  refreshKey?: number;
}) {
  const [data, setData] = useState<MentorInbox | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await mentorToolsApi.inbox());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível carregar.');
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const release = async (s: InboxStudent) => {
    setBusy(s.assignment_id);
    setNotice(null);
    try {
      const r = await mentorToolsApi.releaseReady(s.assignment_id);
      setNotice(`${s.student_name}: ${plural(r.tasks, 'bloco liberado', 'blocos liberados')}.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível liberar.');
    } finally {
      setBusy(null);
    }
  };

  if (!data && !error) return null;
  const students = data?.students ?? [];

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="text-sm flex items-center gap-1.5">
              <Inbox className="h-4 w-4" /> Precisa de você
            </CardTitle>
            <CardDescription>O que pede ação agora, do mais urgente para o menos.</CardDescription>
          </div>
          {data ? (
            <div className="flex flex-wrap gap-1.5">
              {students.length > 0 ? <Badge variant="warning">{plural(students.length, 'aluno', 'alunos')}</Badge> : null}
              {data.ok > 0 ? <Badge variant="success">{data.ok} em dia</Badge> : null}
            </div>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="space-y-2">
        {error ? <p className="text-xs text-rose-600">{error}</p> : null}
        {notice ? <p className="text-xs text-emerald-700 dark:text-emerald-400">{notice}</p> : null}
        {data && students.length === 0 ? (
          <p className="text-xs text-muted-foreground">Nada pendente. Todos os alunos com plano estão em dia.</p>
        ) : null}
        <ul className="space-y-2">
          {students.map((s) => {
            const kinds = new Set(s.items.map((i) => i.kind));
            return (
              <li key={s.assignment_id} className="rounded-md border border-border px-3 py-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{s.student_name}</span>
                    <span className="block text-[11px] text-muted-foreground">{s.plan_name}</span>
                  </span>
                  <span className="flex flex-wrap gap-1.5">
                    {kinds.has('ready') ? (
                      <Button size="xs" disabled={busy !== null} onClick={() => void release(s)}>
                        <Zap className="h-3 w-3" /> {busy === s.assignment_id ? 'Liberando...' : 'Liberar pronto'}
                      </Button>
                    ) : null}
                    {kinds.has('low_accuracy') || kinds.has('reviews') ? (
                      <Button size="xs" variant="outline" onClick={() => onOpenPerformance(s.student_id)}>
                        Revisões
                      </Button>
                    ) : null}
                    {kinds.has('idle') ? (
                      <Button size="xs" variant="outline" onClick={() => onOpenSummary(s.student_id)}>
                        <FileText className="h-3 w-3" /> Resumo
                      </Button>
                    ) : null}
                    <Button size="xs" variant="outline" onClick={() => onOpenPlan(s.student_id)}>
                      Abrir plano
                    </Button>
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {s.items.map((i) => {
                    const { text, tone } = itemText(i);
                    return (
                      <Badge key={i.kind} variant={tone}>
                        {i.kind === 'unread' ? <BellRing className="mr-1 h-3 w-3" /> : null}
                        {text}
                      </Badge>
                    );
                  })}
                </div>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
