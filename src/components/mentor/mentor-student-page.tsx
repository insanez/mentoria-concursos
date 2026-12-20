import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Eye, FileText, RefreshCw } from 'lucide-react';
import { PlansPage } from '@/components/plans/plans-page';
import { AssignPlanDialog } from '@/components/plans/assign-plan-dialog';
import { StudentRankCard } from '@/components/student/rank-card';
import { Button } from '@/components/ui/button';
import { isLocalDevMode } from '@/lib/api';
import { flashcardsApi } from '@/lib/flashcards-api';
import { useMentoria } from '@/lib/mentoria-context';
import { accuracy, computeTaskStats, currentWeek, isTaskComplete, summarizeWeek } from '@/lib/plan-calc';
import { useActivePlan } from '@/lib/use-active-plan';
import { NavLink } from '@/components/shared/nav-link';
import { studentSectionPath } from '@/lib/nav-url';
import { cn } from '@/lib/utils';
import { WeeklySummaryDialog } from './weekly-summary-dialog';

// Flashcards e desempenho só baixam quando a aba é aberta.
const MentorFlashcardsPage = lazy(() =>
  import('@/components/flashcards/mentor-flashcards-page').then((m) => ({ default: m.MentorFlashcardsPage })),
);
const PerformanceView = lazy(() =>
  import('@/components/shared/performance-view').then((m) => ({ default: m.PerformanceView })),
);

export type StudentSection = 'plan' | 'flashcards' | 'performance';

const SECTIONS: { id: StudentSection; label: string }[] = [
  { id: 'plan', label: 'Plano semanal' },
  { id: 'flashcards', label: 'Flashcards' },
  { id: 'performance', label: 'Desempenho' },
];

const pct = (v: number | null) => (v === null ? '—' : `${Math.round(v * 100)}%`);

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts[parts.length - 1][0] ?? '') : '')).toUpperCase();
}

/**
 * Mentor: ficha do aluno escolhido em "Aluno ativo", com plano, flashcards e
 * desempenho dele em abas. Deixa claro que é a visão do mentor.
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
  const { activeStudentId, students } = useMentoria();
  const student = students.find((s) => s.id === activeStudentId) ?? null;
  const { detail, reload } = useActivePlan(activeStudentId, true);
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
    return (
      <p className="text-sm text-muted-foreground">
        Cadastre ou selecione um aluno em “Aluno ativo”, no menu, para acompanhar o plano dele.
      </p>
    );
  }

  const lastLabel = kpis?.last
    ? new Date(kpis.last).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : null;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 rounded-md border border-primary/30 bg-accent/60 px-3 py-2 text-sm text-accent-foreground">
        <Eye className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <span>
          <strong>Visão do mentor.</strong> Você está acompanhando {student.full_name}. O aluno não vê esta tela.
        </span>
      </div>

      {/* O mesmo cartão de rank que o aluno vê no painel dele. */}
      <StudentRankCard studentName={student.full_name.split(' ')[0] || student.full_name} />

      <section className="space-y-3 rounded-lg border border-border bg-card p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/15 font-bold text-primary"
            aria-hidden="true"
          >
            {initials(student.full_name)}
          </div>
          <div className="min-w-48 flex-1">
            <h1 className="text-lg font-semibold">{student.full_name}</h1>
            <p className="text-xs text-muted-foreground">
              {detail ? detail.assignment.name : 'Sem plano semanal'}
              {kpis?.week ? ` · Meta ${kpis.week.number} de ${kpis.totalWeeks}` : ''}
              {lastLabel ? ` · último registro ${lastLabel}` : detail ? ' · nenhum registro ainda' : ''}
            </p>
          </div>
          {!isLocalDevMode ? (
            <Button size="sm" variant="outline" onClick={() => setSummaryOpen(true)}>
              <FileText className="h-3.5 w-3.5" /> Resumo da semana
            </Button>
          ) : null}
          <Button size="sm" variant="outline" onClick={() => setAssignOpen(true)}>
            <RefreshCw className="h-3.5 w-3.5" /> {detail ? 'Trocar plano' : 'Atribuir plano'}
          </Button>
        </div>
        {notice ? <p className="text-xs text-emerald-700 dark:text-emerald-400">{notice}</p> : null}
        {kpis?.summary ? (
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            <Kpi
              label={`Meta ${kpis.week?.number ?? ''}`}
              value={pct(kpis.summary.progress)}
              hint={`${kpis.summary.baseDone} de ${kpis.summary.baseTarget} questões`}
            />
            <Kpi label="Aproveitamento" value={pct(accuracy(kpis.summary.correct, kpis.summary.resolved))} hint="na meta atual" />
            <Kpi
              label="Flashcards para hoje"
              value={cardCounts ? String(cardCounts.today) : '—'}
              hint={cardCounts?.overdue ? `${cardCounts.overdue} atrasados` : 'nenhum atrasado'}
              warn={Boolean(cardCounts?.overdue)}
            />
            <Kpi label="Revisões pendentes" value={String(kpis.reviews)} hint="de todas as metas" warn={kpis.reviews >= 5} />
          </div>
        ) : null}
      </section>

      <div role="tablist" aria-label="Acompanhamento do aluno" className="flex gap-1 overflow-x-auto border-b border-border">
        {SECTIONS.map((s) => (
          <NavLink
            key={s.id}
            href={studentSectionPath(s.id)}
            role="tab"
            aria-selected={section === s.id}
            onNavigate={() => onSectionChange(s.id)}
            className={cn(
              '-mb-px shrink-0 cursor-pointer border-b-2 px-3.5 py-2 text-sm',
              section === s.id
                ? 'border-primary font-semibold text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {s.label}
          </NavLink>
        ))}
      </div>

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
        {section === 'performance' ? <PerformanceView isMentor /> : null}
      </Suspense>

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
    <div className="rounded-md border border-border px-3 py-2">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="text-xl font-bold tabular-nums">{value}</p>
      <p className={cn('text-[11px]', warn ? 'text-rose-600 dark:text-rose-400' : 'text-muted-foreground')}>{hint}</p>
    </div>
  );
}
