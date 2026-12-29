import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { FileText, RefreshCw } from 'lucide-react';
import { PlansPage } from '@/components/plans/plans-page';
import { AssignPlanDialog } from '@/components/plans/assign-plan-dialog';
import { StudentRankCard } from '@/components/student/rank-card';
import { Button } from '@/components/ui/button';
import { isLocalDevMode } from '@/lib/api';
import { flashcardsApi } from '@/lib/flashcards-api';
import { useMentoria } from '@/lib/mentoria-context';
import { accuracy, computeTaskStats, currentWeek, isTaskComplete, summarizeWeek } from '@/lib/plan-calc';
import { useActivePlan } from '@/lib/use-active-plan';
import { PlanSettings } from '@/components/plans/plan-settings';
import { SectionTabs } from '@/components/shared/section-tabs';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { studentSectionPath } from '@/lib/nav-url';
import { cn } from '@/lib/utils';
import { StudentGuidanceCard } from './student-guidance-card';
import { StudentProgressCard } from './student-progress-card';
import { WeeklySummaryDialog } from './weekly-summary-dialog';

// Flashcards e desempenho só baixam quando a aba é aberta.
const MentorFlashcardsPage = lazy(() =>
  import('@/components/flashcards/mentor-flashcards-page').then((m) => ({ default: m.MentorFlashcardsPage })),
);
const PerformanceView = lazy(() =>
  import('@/components/shared/performance-view').then((m) => ({ default: m.PerformanceView })),
);

export type StudentSection = 'plan' | 'performance' | 'flashcards' | 'settings';

const SECTIONS: { id: StudentSection; label: string }[] = [
  { id: 'plan', label: 'Plano' },
  { id: 'performance', label: 'Desempenho' },
  { id: 'flashcards', label: 'Flashcards' },
  { id: 'settings', label: 'Ajustes' },
];

const pct = (v: number | null) => (v === null ? '—' : `${Math.round(v * 100)}%`);

/**
 * Mentor: ficha de um aluno, com o plano, o desempenho, os flashcards e os ajustes dele em abas.
 * A troca de aluno fica logo acima (`StudentSwitcher`).
 */
export function MentorStudentPage({
  section,
  onSectionChange,
  onOpenQuestions,
}: {
  section: StudentSection;
  onSectionChange: (s: StudentSection) => void;
  /** Abre a tela Resolver no bloco (id do bloco do modelo). */
  onOpenQuestions?: (templateBlockId: string) => void;
}) {
  const { activeStudentId, students, settings, refreshData } = useMentoria();
  // Ao abrir o Desempenho, busca de novo: o quadro "Hoje" muda enquanto o aluno estuda.
  useEffect(() => {
    if (section === 'performance') void refreshData();
  }, [section, activeStudentId, refreshData]);
  const student = students.find((s) => s.id === activeStudentId) ?? null;
  const { detail: loaded, loading, reload } = useActivePlan(activeStudentId, true);
  // Ao trocar de aluno, o plano do anterior não pode aparecer (nem ser ajustado) enquanto o novo carrega.
  const detail = loaded?.assignment.student_id === activeStudentId ? loaded : null;
  const waiting = loading && !detail;
  const [planVersion, setPlanVersion] = useState(0);
  const [assignOpen, setAssignOpen] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [cardCounts, setCardCounts] = useState<{ today: number; overdue: number } | null>(null);

  const loadCards = useCallback(async () => {
    if (isLocalDevMode || !activeStudentId) {
      setCardCounts(null);
      return;
    }
    try {
      const { totals } = await flashcardsApi.mentorDecks(activeStudentId);
      setCardCounts({ today: totals.fresh + totals.due, overdue: totals.overdue });
    } catch {
      setCardCounts(null);
    }
  }, [activeStudentId]);
  useEffect(() => {
    void loadCards();
  }, [loadCards]);
  useEffect(() => setNotice(null), [activeStudentId]);

  const kpis = useMemo(() => {
    if (!detail) return null;
    const stats = computeTaskStats(detail.tasks, detail.sessions);
    const week = currentWeek(detail.weeks, detail.today);
    const summary = week ? summarizeWeek(week, detail.tasks, stats) : null;
    const reviews = detail.tasks.filter((t) => t.kind === 'review' && !isTaskComplete(t, stats.get(t.id))).length;
    const last = detail.sessions.reduce<string | null>((m, s) => (m === null || s.created_at > m ? s.created_at : m), null);
    return { week, summary, reviews, last, totalWeeks: detail.weeks.length };
  }, [detail]);

  if (!student) {
    return <p className="text-sm text-muted-foreground">Nenhum aluno ainda. Convide o primeiro na tela Alunos.</p>;
  }

  const lastLabel = kpis?.last
    ? new Date(kpis.last).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : null;
  const planButton = (
    <Button size="sm" variant="outline" onClick={() => setAssignOpen(true)}>
      <RefreshCw className="h-3.5 w-3.5" /> {detail ? 'Trocar plano' : 'Atribuir plano'}
    </Button>
  );

  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-lg border border-border bg-card p-3 sm:p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            {/* O nome já aparece na troca de aluno, logo acima. */}
            <h1 className="sr-only">{student.full_name}</h1>
            <p className="text-xs text-muted-foreground">
              {detail ? <strong className="text-sm text-foreground">{detail.assignment.name}</strong> : waiting ? 'Carregando...' : 'Sem plano semanal'}
              {kpis?.week ? ` · Meta ${kpis.week.number} de ${kpis.totalWeeks}` : ''}
              {lastLabel ? ` · último registro ${lastLabel}` : detail ? ' · nenhum registro ainda' : ''}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap justify-end gap-2">
            {!isLocalDevMode ? (
              <Button size="sm" variant="outline" onClick={() => setSummaryOpen(true)}>
                <FileText className="h-3.5 w-3.5" /> Resumo<span className="hidden sm:inline"> da semana</span>
              </Button>
            ) : null}
            {!detail && !waiting ? planButton : null}
          </div>
        </div>
        {notice ? <p className="text-xs text-emerald-700 dark:text-emerald-400">{notice}</p> : null}
        {kpis?.summary ? (
          <div className="grid grid-cols-4 gap-2">
            <Kpi
              label={`Meta ${kpis.week?.number ?? ''}`}
              value={pct(kpis.summary.progress)}
              hint={`${kpis.summary.baseDone} de ${kpis.summary.baseTarget} questões`}
            />
            <Kpi label="Acerto" value={pct(accuracy(kpis.summary.correct, kpis.summary.resolved))} hint="na meta atual" />
            <Kpi label="Revisões" value={String(kpis.reviews)} hint="pendentes" warn={kpis.reviews >= 5} />
            <Kpi
              label="Cards hoje"
              value={cardCounts ? String(cardCounts.today) : '—'}
              hint={cardCounts?.overdue ? `${cardCounts.overdue} atrasados` : 'nenhum atrasado'}
              warn={Boolean(cardCounts?.overdue)}
            />
          </div>
        ) : null}
      </section>

      <SectionTabs label="Acompanhamento do aluno" items={SECTIONS} active={section} hrefOf={studentSectionPath} onSelect={onSectionChange} />

      {section === 'plan' ? (
        <PlansPage
          key={`${activeStudentId}-${planVersion}`}
          isMentor
          onOpenQuestions={onOpenQuestions}
          onChanged={() => {
            void reload();
          }}
        />
      ) : null}
      <Suspense fallback={<p className="text-sm text-muted-foreground">Carregando...</p>}>
        {section === 'flashcards' ? <MentorFlashcardsPage key={activeStudentId} /> : null}
        {section === 'performance' ? (
          <div className="space-y-4">
            {/* O mesmo cartão de rank que o aluno vê no painel dele. */}
            <StudentRankCard studentName={student.full_name.split(' ')[0] || student.full_name} />
            {detail ? <StudentProgressCard detail={detail} /> : null}
            <PerformanceView isMentor />
          </div>
        ) : null}
      </Suspense>
      {section === 'settings' ? (
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Plano do aluno</CardTitle>
              <CardDescription>
                {detail ? detail.assignment.name : waiting ? 'Carregando...' : 'Sem plano semanal.'}
                {detail ? ' · ao trocar, este plano vai para o histórico.' : ''}
              </CardDescription>
            </CardHeader>
            <CardContent>{waiting ? null : planButton}</CardContent>
          </Card>
          <StudentGuidanceCard key={activeStudentId} />
          {detail ? (
            <PlanSettings
              key={detail.assignment.id}
              detail={detail}
              onReload={reload}
              lowAccuracyThreshold={settings.low_accuracy_threshold}
            />
          ) : null}
        </div>
      ) : null}

      <WeeklySummaryDialog
        open={summaryOpen}
        onOpenChange={setSummaryOpen}
        students={students}
        initialStudentId={student.id}
      />
      <AssignPlanDialog
        open={assignOpen}
        onOpenChange={setAssignOpen}
        student={student}
        onAssigned={(msg) => {
          setNotice(msg);
          setPlanVersion((v) => v + 1);
          void reload();
        }}
      />
    </div>
  );
}

function Kpi({ label, value, hint, warn }: { label: string; value: string; hint: string; warn?: boolean }) {
  return (
    <div className="min-w-0 rounded-md border border-border px-2 py-1.5 sm:px-3 sm:py-2">
      <p className="truncate text-[11px] text-muted-foreground">{label}</p>
      <p className={cn('text-lg font-bold tabular-nums sm:text-xl', warn && 'text-rose-600 dark:text-rose-400')}>{value}</p>
      <p className={cn('hidden text-[11px] sm:block', warn ? 'text-rose-600 dark:text-rose-400' : 'text-muted-foreground')}>{hint}</p>
    </div>
  );
}
