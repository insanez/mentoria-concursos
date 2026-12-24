import { ArrowLeft } from 'lucide-react';
import { NavLink } from '@/components/shared/nav-link';
import { RankBadge } from '@/components/shared/rank-badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useMentoria } from '@/lib/mentoria-context';
import { useStudentRanks } from '@/lib/use-student-ranks';

/** Mentor: troca de aluno nas telas que são de um aluno só (ficha, com volta para a lista; edital e teste do TEC). */
export function StudentSwitcher({ back }: { back?: { href: string; onNavigate: () => void } }) {
  const { students, activeStudentId, setActiveStudentId } = useMentoria();
  const ranks = useStudentRanks();
  if (students.length === 0) return null;
  return (
    <div className="mb-3 flex items-center gap-2">
      {back ? (
        <NavLink
          {...back}
          className="flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Alunos
        </NavLink>
      ) : (
        <span className="text-sm text-muted-foreground">Aluno:</span>
      )}
      <Select value={activeStudentId ?? ''} onValueChange={setActiveStudentId}>
        <SelectTrigger className="h-9 min-w-0 flex-1 text-sm sm:max-w-xs" aria-label="Aluno">
          <SelectValue placeholder="Selecione o aluno" />
        </SelectTrigger>
        <SelectContent>
          {students.map((st) => (
            <SelectItem key={st.id} value={st.id}>
              <span className="flex items-center gap-1.5">
                {ranks.get(st.id) ? <RankBadge rank={ranks.get(st.id)!} size={24} /> : null}
                {st.full_name}
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
