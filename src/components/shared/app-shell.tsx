import React, { useState } from 'react';
import {
  BarChart3,
  BookOpen,
  CalendarRange,
  FileQuestion,
  FlaskConical,
  Layers3,
  LayoutDashboard,
  LogOut,
  Moon,
  RefreshCw,
  Sun,
  Trophy,
  UserPlus,
  UserRound,
} from 'lucide-react';
import { BrandLogo, BrandMark, BrandWordmark } from '@/components/shared/brand';
import { NavLink } from '@/components/shared/nav-link';
import { NotificationBell } from '@/components/mentor/notification-bell';
import { requestPlanFocus } from '@/lib/plan-focus';
import { StudentManagerDialog } from '@/components/mentor/student-manager-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { RankBadge } from '@/components/shared/rank-badge';
import { getTodayKey } from '@/lib/domain';
import { STUDENT_QUESTIONS_ENABLED } from '@/lib/question-types';
import { useMentoria } from '@/lib/mentoria-context';
import { computeStudentRank, rankInput, type Rank } from '@/lib/rank';
import { useTheme } from '@/lib/theme';
import { cn } from '@/lib/utils';

export type MentorTab = 'plans' | 'overview' | 'ranking' | 'templates' | 'questions' | 'edital' | 'tec';
export type StudentTab = 'plan' | 'flashcards' | 'ranking' | 'questions' | 'edital' | 'performance';
export type NavTab = MentorTab | StudentTab;

interface NavItem {
  id: NavTab;
  label: string;
  /** Nome curto da barra de baixo do celular (6 abas em ~60px cada). */
  short: string;
  icon: React.ComponentType<{ className?: string }>;
}

const MENTOR_NAV: NavItem[] = [
  { id: 'plans', label: 'Acompanhar aluno', short: 'Aluno', icon: UserRound },
  { id: 'overview', label: 'Visão geral', short: 'Visão geral', icon: LayoutDashboard },
  { id: 'ranking', label: 'Ranking', short: 'Ranking', icon: Trophy },
  { id: 'templates', label: 'Modelos de plano', short: 'Modelos', icon: CalendarRange },
  { id: 'questions', label: 'Banco de questões', short: 'Banco', icon: FileQuestion },
  { id: 'edital', label: 'Edital', short: 'Edital', icon: BookOpen },
  // Teste do espelho do TEC (worker/tec-proxy.ts), só do mentor.
  { id: 'tec', label: 'TEC (teste)', short: 'TEC', icon: FlaskConical },
];

const STUDENT_NAV: NavItem[] = [
  { id: 'plan', label: 'Plano semanal', short: 'Plano', icon: CalendarRange },
  { id: 'flashcards', label: 'Flashcards', short: 'Flashcards', icon: Layers3 },
  { id: 'ranking', label: 'Ranking', short: 'Ranking', icon: Trophy },
  { id: 'questions', label: 'Questões', short: 'Questões', icon: FileQuestion },
  { id: 'edital', label: 'Meu edital', short: 'Edital', icon: BookOpen },
  { id: 'performance', label: 'Meu desempenho', short: 'Evolução', icon: BarChart3 },
].filter((item) => STUDENT_QUESTIONS_ENABLED || item.id !== 'questions') as NavItem[];

export function AppShell({
  activeTab,
  onTabChange,
  tabHref,
  onOpenStudentPerformance,
  children,
}: {
  activeTab: NavTab;
  onTabChange: (tab: NavTab) => void;
  /** Mentor: abre a aba Desempenho da ficha do aluno ativo (aviso de acerto baixo). */
  onOpenStudentPerformance?: () => void;
  /** Endereço de cada aba, para o menu funcionar como link (nova aba, clique do meio). */
  tabHref: (tab: NavTab) => string;
  children: React.ReactNode;
}) {
  const {
    session,
    students,
    activeStudentId,
    setActiveStudentId,
    activeExam,
    dataLoading,
    refreshData,
    signOut,
    error,
    clearError,
    allLogs,
    allActivities,
    allTopics,
    rankSettings,
    planStudy,
  } = useMentoria();
  const studentRanks = React.useMemo(() => {
    const today = getTodayKey();
    const map = new Map<string, Rank>();
    for (const st of students) {
      const study = rankInput(
        st.id,
        {
          logs: allLogs.filter((l) => l.student_id === st.id),
          activities: allActivities.filter((a) => a.student_id === st.id),
          topics: allTopics,
        },
        planStudy,
      );
      const r = computeStudentRank(
        study.logs,
        study.activities,
        study.topics,
        today,
        rankSettings,
      );
      map.set(st.id, r.rank);
    }
    return map;
  }, [students, allLogs, allActivities, allTopics, planStudy, rankSettings]);
  const { theme, toggleTheme } = useTheme();
  const [studentModalOpen, setStudentModalOpen] = useState(false);

  if (!session) return null;

  const isMentor = session.profile.role === 'mentor';
  const navItems = isMentor ? MENTOR_NAV : STUDENT_NAV;

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col md:flex-row">
      {/* Sidebar Desktop */}
      <aside className="hidden md:flex md:w-56 md:flex-col md:fixed md:inset-y-0 border-r border-border bg-card">
        <div className="flex h-14 items-center gap-2 border-b border-border px-4">
          <BrandLogo size="sm" subtitle={isMentor ? 'Painel do Mentor' : 'Painel do Aluno'} />
        </div>

        {isMentor ? (
          <div className="border-b border-border p-2.5 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-muted-foreground">
                Aluno ativo
              </span>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-6 w-6"
                title="Gerenciar ou adicionar aluno"
                aria-label="Gerenciar alunos"
                onClick={() => setStudentModalOpen(true)}
              >
                <UserPlus className="h-3.5 w-3.5" />
              </Button>
            </div>
            {students.length > 0 ? (
              <Select
                value={activeStudentId ?? ''}
                onValueChange={setActiveStudentId}
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue placeholder="Selecione o aluno" />
                </SelectTrigger>
                <SelectContent>
                  {students.map((st) => (
                    <SelectItem key={st.id} value={st.id}>
                      <span className="flex items-center gap-1.5">
                        {studentRanks.get(st.id) ? (
                          <RankBadge rank={studentRanks.get(st.id)!} size={24} />
                        ) : null}
                        {st.full_name}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="w-full"
                onClick={() => setStudentModalOpen(true)}
              >
                <UserPlus className="h-3 w-3" />
                Cadastrar aluno
              </Button>
            )}
          </div>
        ) : null}

        <nav className="flex-1 space-y-1 p-2.5" aria-label="Menu principal">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <NavLink
                key={item.id}
                href={tabHref(item.id)}
                onNavigate={() => onTabChange(item.id)}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors cursor-pointer',
                  active
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-border p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-xs font-medium">
              {session.profile.full_name}
            </span>
            <Badge variant={isMentor ? 'default' : 'secondary'}>
              {isMentor ? 'Mentor' : 'Aluno'}
            </Badge>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              className="flex-1"
              onClick={toggleTheme}
              title="Alternar tema"
            >
              {theme === 'dark' ? (
                <Sun className="h-3.5 w-3.5" />
              ) : (
                <Moon className="h-3.5 w-3.5" />
              )}
              {theme === 'dark' ? 'Claro' : 'Escuro'}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => void signOut()}
              title="Sair"
              aria-label="Sair"
            >
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 md:pl-56 flex flex-col min-h-screen pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0">
        <header className="sticky top-0 z-30 flex h-13 items-center justify-between gap-2 border-b border-border bg-card/95 backdrop-blur px-3 sm:px-6">
          <div className="flex items-center gap-2 min-w-0">
            <span className="md:hidden flex items-center gap-1.5 min-w-0">
              <BrandMark className="h-6 w-6" />
              <BrandWordmark className="hidden sm:block text-sm" />
            </span>
            {activeExam ? (
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="hidden md:inline text-xs text-muted-foreground">
                  Concurso:
                </span>
                <span className="truncate text-xs sm:text-sm font-medium">
                  {activeExam.name}
                </span>
                {activeExam.organization ? (
                  <Badge variant="outline" className="hidden sm:inline-flex">
                    {activeExam.organization}
                  </Badge>
                ) : null}
              </div>
            ) : (
              <span className="text-xs text-muted-foreground">
                Nenhum concurso vinculado
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isMentor ? (
              <NotificationBell
                onOpen={(n) => {
                  if (students.some((st) => st.id === n.student_id)) setActiveStudentId(n.student_id);
                  // Acerto baixo abre o Desempenho do aluno; aluno parado abre a ficha dele.
                  if (n.kind === 'low_accuracy' && onOpenStudentPerformance) {
                    onOpenStudentPerformance();
                    return;
                  }
                  if (n.kind === 'student_idle') {
                    onTabChange('plans');
                    return;
                  }
                  // Abre o pop-up do bloco (ou a meta) que o aviso descreve.
                  requestPlanFocus({
                    studentId: n.student_id,
                    assignmentId: n.assignment_id,
                    kind: n.kind === 'week_done' ? 'week' : 'task',
                    refId: n.ref_id,
                  });
                  onTabChange('plans');
                }}
              />
            ) : null}
            <Button
              variant="ghost"
              size="icon"
              onClick={() => void refreshData()}
              disabled={dataLoading}
              aria-label="Atualizar dados"
              title="Atualizar dados"
            >
              <RefreshCw
                className={cn('h-4 w-4', dataLoading && 'animate-spin')}
              />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              onClick={toggleTheme}
              aria-label="Alternar tema"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              onClick={() => void signOut()}
              aria-label="Sair"
            >
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </header>

        {/* Seletor de aluno compacto no mobile */}
        {isMentor ? (
          <div className="md:hidden flex items-center gap-2 border-b border-border bg-muted/30 px-3 py-2">
            <span className="text-[11px] font-medium text-muted-foreground shrink-0">
              Aluno:
            </span>
            {students.length > 0 ? (
              <Select
                value={activeStudentId ?? ''}
                onValueChange={setActiveStudentId}
              >
                <SelectTrigger className="h-7 text-xs flex-1">
                  <SelectValue placeholder="Selecione o aluno" />
                </SelectTrigger>
                <SelectContent>
                  {students.map((st) => (
                    <SelectItem key={st.id} value={st.id}>
                      <span className="flex items-center gap-1.5">
                        {studentRanks.get(st.id) ? (
                          <RankBadge rank={studentRanks.get(st.id)!} size={24} />
                        ) : null}
                        {st.full_name}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <span className="text-xs text-muted-foreground flex-1">
                Nenhum aluno
              </span>
            )}
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => setStudentModalOpen(true)}
            >
              <UserPlus className="h-3 w-3" />
              Alunos
            </Button>
          </div>
        ) : null}

        {error ? (
          <div className="mx-3 sm:mx-6 mt-3 flex items-center justify-between gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300">
            <span>{error}</span>
            <button
              type="button"
              onClick={clearError}
              className="font-semibold underline cursor-pointer"
            >
              Fechar
            </button>
          </div>
        ) : null}

        <main className="flex-1 min-w-0 p-3 sm:p-5 max-w-6xl w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Bottom Bar Mobile */}
      <nav
        className="md:hidden fixed bottom-0 inset-x-0 z-30 grid h-[calc(3.5rem+env(safe-area-inset-bottom))] border-t border-border bg-card pb-[env(safe-area-inset-bottom)]"
        style={{ gridTemplateColumns: `repeat(${navItems.length}, minmax(0, 1fr))` }}
        aria-label="Menu mobile"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <NavLink
              key={item.id}
              href={tabHref(item.id)}
              aria-label={item.label}
              title={item.label}
              aria-current={active ? 'page' : undefined}
              onNavigate={() => onTabChange(item.id)}
              className={cn(
                'flex flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium cursor-pointer',
                active
                  ? 'text-primary font-semibold'
                  : 'text-muted-foreground',
              )}
            >
              <Icon className="h-4 w-4" />
              <span className="truncate max-w-full px-0.5 tracking-tight">{item.short}</span>
            </NavLink>
          );
        })}
      </nav>

      {isMentor ? (
        <StudentManagerDialog
          open={studentModalOpen}
          onOpenChange={setStudentModalOpen}
        />
      ) : null}
    </div>
  );
}
