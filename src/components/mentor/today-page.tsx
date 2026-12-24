import { useState } from 'react';
import { FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { isLocalDevMode } from '@/lib/api';
import { useMentoria } from '@/lib/mentoria-context';
import { StudyHoursCard } from './study-hours-card';
import { TodayCard } from './today-card';
import { WeeklySummaryDialog } from './weekly-summary-dialog';

/** Mentor: tela inicial, só com o que vale para todos os alunos. O que é de um aluno fica na ficha dele. */
export function TodayPage({ onOpenStudent }: { onOpenStudent: (studentId: string, section: 'plan' | 'performance') => void }) {
  const { students } = useMentoria();
  const [summaryFor, setSummaryFor] = useState<string | null | undefined>(undefined);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-semibold tracking-tight">Hoje</h1>
        <Button size="sm" variant="outline" onClick={() => setSummaryFor(null)} disabled={students.length === 0 || isLocalDevMode}>
          <FileText className="h-3.5 w-3.5" /> Resumo da semana
        </Button>
      </div>

      {isLocalDevMode ? (
        <p className="text-sm text-muted-foreground">
          Esta tela usa o banco D1. Rode <code>npm run cf:dev</code> para testá-la localmente.
        </p>
      ) : (
        <>
          <TodayCard
            onOpenPlan={(id) => onOpenStudent(id, 'plan')}
            onOpenPerformance={(id) => onOpenStudent(id, 'performance')}
            onOpenSummary={(id) => setSummaryFor(id)}
          />
          <StudyHoursCard onOpenStudent={(id) => onOpenStudent(id, 'performance')} />
        </>
      )}

      <WeeklySummaryDialog
        open={summaryFor !== undefined}
        onOpenChange={(o) => {
          if (!o) setSummaryFor(undefined);
        }}
        students={students}
        initialStudentId={summaryFor ?? null}
      />
    </div>
  );
}
