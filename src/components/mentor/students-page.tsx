import { useMemo, useState } from 'react';
import { ChevronRight, Search, UserPlus, Users } from 'lucide-react';
import { RankBadge } from '@/components/shared/rank-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { isLocalDevMode } from '@/lib/api';
import { currentWeekProgress, itemText } from '@/lib/inbox-text';
import { useMentoria } from '@/lib/mentoria-context';
import { photoUrl } from '@/lib/photo';
import { rankingGroup } from '@/lib/ranking';
import { useMentorQueue } from '@/lib/use-mentor-queue';
import { useStudentRanks } from '@/lib/use-student-ranks';
import { BulkActionsDialog } from './bulk-actions-dialog';
import { StudentManagerDialog } from './student-manager-dialog';

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Mentor: todos os alunos, com busca, turma e situação. Tocar no nome abre a ficha. */
export function StudentsPage({ onOpenStudent }: { onOpenStudent: (studentId: string) => void }) {
  const { students, photos } = useMentoria();
  const ranks = useStudentRanks();
  const { data, error, reload } = useMentorQueue();
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState<string | null>(null);
  const [manageOpen, setManageOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);

  const rows = useMemo(() => {
    const plans = new Map(data?.backlog.map((s) => [s.student_id, s]));
    const items = new Map(data?.inbox.students.map((s) => [s.student_id, s.items]));
    return [...students]
      .sort((a, b) => a.full_name.localeCompare(b.full_name, 'pt-BR'))
      .map((student) => {
        const plan = plans.get(student.id);
        return { student, plan, items: items.get(student.id) ?? [], group: rankingGroup(plan?.plan_name) };
      });
  }, [students, data]);
  const groups = [...new Set(rows.flatMap((r) => (r.group ? [r.group] : [])))].sort();
  const shown = rows.filter((r) => fold(r.student.full_name).includes(fold(search.trim())) && (!group || r.group === group));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-semibold tracking-tight">Alunos</h1>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setBulkOpen(true)} disabled={students.length === 0 || isLocalDevMode}>
            <Users className="h-3.5 w-3.5" /> Ações em vários
          </Button>
          <Button size="sm" onClick={() => setManageOpen(true)}>
            <UserPlus className="h-3.5 w-3.5" /> Convidar ou gerenciar
          </Button>
        </div>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input className="pl-8" placeholder="Buscar aluno" aria-label="Buscar aluno" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {groups.length > 1 ? (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por turma">
          {[null, ...groups].map((g) => (
            <Button key={g ?? 'todos'} size="xs" variant={group === g ? 'default' : 'outline'} aria-pressed={group === g} onClick={() => setGroup(g)}>
              {g ?? 'Todos'}
            </Button>
          ))}
        </div>
      ) : null}
      {error ? <p className="text-xs text-rose-600">{error}</p> : null}

      {shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {students.length === 0 ? 'Nenhum aluno ainda. Use “Convidar ou gerenciar”.' : 'Nenhum aluno encontrado.'}
        </p>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          {shown.map(({ student, plan, items }) => {
            const p = plan ? currentWeekProgress(plan) : null;
            const rank = ranks.get(student.id);
            return (
              <li key={student.id}>
                <button
                  type="button"
                  onClick={() => onOpenStudent(student.id)}
                  className="flex w-full cursor-pointer items-center gap-3 px-3 py-2.5 text-left hover:bg-accent/50"
                >
                  {rank ? <RankBadge rank={rank} photo={photoUrl(photos[student.id])} size={44} /> : null}
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="block truncate text-sm font-medium">{student.full_name}</span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {plan
                        ? `${plan.plan_name}${p ? ` · Meta ${p.number} · ${Math.round(p.share * 100)}%` : ''}`
                        : data
                          ? 'Sem plano ativo'
                          : ' '}
                    </span>
                    {p ? <Progress value={p.share * 100} className="h-1.5" aria-label={`Progresso da meta ${p.number}`} /> : null}
                    {data && plan ? (
                      <span className="flex flex-wrap gap-1">
                        {items.length === 0 ? <Badge variant="success">Em dia</Badge> : null}
                        {items.slice(0, 2).map((i) => {
                          const { text, tone } = itemText(i);
                          return (
                            <Badge key={i.kind} variant={tone}>
                              {text}
                            </Badge>
                          );
                        })}
                        {items.length > 2 ? <Badge variant="muted">+{items.length - 2}</Badge> : null}
                      </span>
                    ) : null}
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <BulkActionsDialog
        open={bulkOpen}
        onOpenChange={(o) => {
          setBulkOpen(o);
          if (!o) void reload();
        }}
      />
      <StudentManagerDialog open={manageOpen} onOpenChange={setManageOpen} onOpenStudent={onOpenStudent} />
    </div>
  );
}
