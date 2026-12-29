import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { FlashcardFocus } from '@/components/flashcards/flashcards-page';
import { MentorStudentPage, type StudentSection } from '@/components/mentor/mentor-student-page';
import { RankSettingsCard } from '@/components/mentor/rank-settings-card';
import { StudentsPage } from '@/components/mentor/students-page';
import { TodayPage } from '@/components/mentor/today-page';
import { TecTestPage } from '@/components/mentor/tec-test-page';
import { TemplatesPage } from '@/components/plans/templates-page';
import {
  AppShell,
  type MentorTab,
  type NavTab,
  type StudentTab,
} from '@/components/shared/app-shell';
import { SectionTabs } from '@/components/shared/section-tabs';
import { StudentSwitcher } from '@/components/shared/student-switcher';
import { InviteAcceptScreen } from '@/components/shared/invite-accept-screen';
import { LoginScreen } from '@/components/shared/login-screen';
import { PlansPage } from '@/components/plans/plans-page';
import { defaultMentoriaApi, type MentoriaApi } from '@/lib/api';
import { MentoriaProvider, useMentoria } from '@/lib/mentoria-context';
import { STUDENT_QUESTIONS_ENABLED, type QuestionFilter } from '@/lib/question-types';
import {
  mentorTabFromPath,
  mentorTabPath,
  rankingViewFromPath,
  rankingViewPath,
  studentSectionFromPath,
  studentSectionPath,
  studentTabFromPath,
  studentTabPath,
  type RankingView,
} from '@/lib/nav-url';
import { parseSolveUrl, solveUrl } from '@/lib/question-url';
import { ThemeProvider } from '@/lib/theme';

// Os flashcards (editor rico, estudo e estatísticas) só baixam quando a aba é aberta.
const LazyFlashcardsPage = lazy(() =>
  import('@/components/flashcards/flashcards-page').then((m) => ({ default: m.FlashcardsPage })),
);
function FlashcardsPage(props: React.ComponentProps<typeof LazyFlashcardsPage>) {
  return (
    <Suspense fallback={<TabLoading />}>
      <LazyFlashcardsPage {...props} />
    </Suspense>
  );
}

// Abas menos usadas também carregam sob demanda, deixando a primeira tela mais leve.
const LazyEditalView = lazy(() => import('@/components/shared/edital-view').then((m) => ({ default: m.EditalView })));
const LazyPerformanceView = lazy(() =>
  import('@/components/shared/performance-view').then((m) => ({ default: m.PerformanceView })),
);
function EditalView(props: React.ComponentProps<typeof LazyEditalView>) {
  return (
    <Suspense fallback={<TabLoading />}>
      <LazyEditalView {...props} />
    </Suspense>
  );
}
function PerformanceView(props: React.ComponentProps<typeof LazyPerformanceView>) {
  return (
    <Suspense fallback={<TabLoading />}>
      <LazyPerformanceView {...props} />
    </Suspense>
  );
}
// Tela Resolver do banco de questões (mentor e aluno).
const LazyQuestionsPage = lazy(() =>
  import('@/components/questions/question-bank-page').then((m) => ({ default: m.QuestionsPage })),
);
const LazyStudentQuestionsPage = lazy(() =>
  import('@/components/questions/question-bank-page').then((m) => ({ default: m.StudentQuestionsPage })),
);
// Ranking da mentoria (aluno e mentor).
const LazyRankingPage = lazy(() => import('@/components/ranking/ranking-page').then((m) => ({ default: m.RankingPage })));
function RankingPage(props: React.ComponentProps<typeof LazyRankingPage>) {
  return (
    <Suspense fallback={<TabLoading />}>
      <LazyRankingPage {...props} />
    </Suspense>
  );
}
function TabLoading() {
  return <p className="text-sm text-muted-foreground">Carregando...</p>;
}

type UrlState = { pathname: string; search: string };
const readUrl = (): UrlState => ({ pathname: window.location.pathname, search: window.location.search });

/**
 * Endereço atual. Cada aba tem endereço próprio (src/lib/nav-url.ts), então o menu é feito de links:
 * dá para abrir em nova aba, recarregar sem perder a tela e usar o Voltar do navegador.
 */
function useUrl() {
  const [url, setUrl] = useState<UrlState>(readUrl);
  useEffect(() => {
    const onPop = () => setUrl(readUrl());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const navigate = useCallback((to: string, replace = false) => {
    if (to !== window.location.pathname + window.location.search) {
      if (replace) window.history.replaceState(null, '', to);
      else window.history.pushState(null, '', to);
    }
    setUrl(readUrl());
  }, []);
  return { url, navigate };
}

/** Telas do item "Conteúdo" do menu do mentor. */
const CONTENT_TABS: { id: MentorTab; label: string }[] = [
  { id: 'templates', label: 'Modelos de plano' },
  { id: 'edital', label: 'Edital' },
  { id: 'questions', label: 'Banco de questões' },
];
/** Telas do item "Ajustes" do menu do mentor. */
const SETTINGS_TABS: { id: MentorTab; label: string }[] = [
  { id: 'settings', label: 'Critérios dos ranks' },
  { id: 'tec', label: 'TEC (teste)' },
];

function AuthenticatedRouter() {
  const { session, authLoading, setActiveStudentId, refreshData } = useMentoria();
  const { url, navigate } = useUrl();
  const solve = parseSolveUrl(url);
  const mentorTab: MentorTab = solve ? 'questions' : mentorTabFromPath(url.pathname);
  const studentSection: StudentSection = studentSectionFromPath(url.pathname);
  const studentTab: StudentTab = studentTabFromPath(url.pathname);
  // Ao sair dos flashcards, o quadro "Hoje" do aluno (estudados e quantos faltam) é atualizado.
  const isStudent = session?.profile.role === 'student';
  const previousTab = useRef(studentTab);
  useEffect(() => {
    const left = previousTab.current === 'flashcards' && studentTab !== 'flashcards';
    previousTab.current = studentTab;
    if (left && isStudent) void refreshData();
  }, [studentTab, isStudent, refreshData]);
  const rankingNav = {
    view: rankingViewFromPath(url.pathname),
    onViewChange: (view: RankingView) => navigate(rankingViewPath(view)),
  };
  const setMentorTab = (tab: MentorTab) => navigate(mentorTabPath(tab));
  const setStudentSection = (section: StudentSection) => navigate(studentSectionPath(section));
  const setStudentTab = useCallback((tab: StudentTab) => navigate(studentTabPath(tab)), [navigate]);
  const openStudent = (id: string, section: StudentSection = 'plan') => {
    setActiveStudentId(id);
    setStudentSection(section);
  };
  const openSolve = (filter: QuestionFilter) => navigate(solveUrl(filter));
  const changeSolve = (filter: QuestionFilter) => navigate(solveUrl(filter), true);
  const [flashFocus, setFlashFocus] = useState<FlashcardFocus | null>(null);
  const [studentSolve, setStudentSolve] = useState<QuestionFilter>({ scope: 'all' });
  const openStudentQuestions = useCallback((blockId: string) => {
    // Do bloco do plano: já filtrado no assunto e só com o que ele ainda não resolveu (pode trocar).
    setStudentSolve({ block_id: blockId, scope: 'unanswered' });
    setStudentTab('questions');
  }, [setStudentTab]);
  const clearFlashFocus = useCallback(() => setFlashFocus(null), []);
  const openFlashcards = useCallback((focus: FlashcardFocus) => {
    setFlashFocus(focus);
    setStudentTab('flashcards');
  }, [setStudentTab]);

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-sm text-muted-foreground">
        Carregando...
      </div>
    );
  }

  if (!session) {
    return <LoginScreen />;
  }

  const isMentor = session.profile.role === 'mentor';
  const activeTab: NavTab = isMentor ? mentorTab : studentTab;

  const tabHref = (tab: NavTab) =>
    isMentor ? mentorTabPath(tab as MentorTab) : studentTabPath(tab as StudentTab);

  const handleTabChange = (tab: NavTab) => {
    if (isMentor) {
      // O Banco de questões abre direto na tela Resolver (com endereço próprio).
      if (tab === 'questions') openSolve({ scope: 'all' });
      else setMentorTab(tab as MentorTab);
    } else {
      setStudentTab(tab as StudentTab);
    }
  };

  const groupTabs = [CONTENT_TABS, SETTINGS_TABS].find((g) => g.some((t) => t.id === mentorTab));

  return (
    <AppShell
      activeTab={activeTab}
      onTabChange={handleTabChange}
      tabHref={tabHref}
      onOpenStudentPerformance={() => setStudentSection('performance')}
      onOpenStudentFlashcards={() => setStudentSection('flashcards')}
    >
      {isMentor ? (
        <>
          {groupTabs ? (
            <div className="mb-4">
              <SectionTabs
                label={groupTabs === CONTENT_TABS ? 'Conteúdo' : 'Ajustes'}
                items={groupTabs}
                active={mentorTab}
                hrefOf={mentorTabPath}
                onSelect={handleTabChange}
              />
            </div>
          ) : null}
          {mentorTab === 'plans' ? (
            <StudentSwitcher back={{ href: mentorTabPath('students'), onNavigate: () => setMentorTab('students') }} />
          ) : null}
          {mentorTab === 'edital' || mentorTab === 'tec' ? <StudentSwitcher /> : null}
          {mentorTab === 'today' ? <TodayPage onOpenStudent={openStudent} /> : null}
          {mentorTab === 'students' ? <StudentsPage onOpenStudent={(id) => openStudent(id)} /> : null}
          {mentorTab === 'settings' ? <RankSettingsCard /> : null}
          {mentorTab === 'ranking' ? <RankingPage isMentor {...rankingNav} /> : null}
          {mentorTab === 'edital' ? <EditalView isMentor /> : null}
          {mentorTab === 'tec' ? <TecTestPage /> : null}
          {mentorTab === 'plans' ? (
            <MentorStudentPage
              section={studentSection}
              onSectionChange={setStudentSection}
              onOpenQuestions={(blockId) => openSolve({ block_id: blockId, scope: 'all' })}
            />
          ) : null}
          {mentorTab === 'templates' ? <TemplatesPage /> : null}
          {mentorTab === 'questions' ? (
            <Suspense fallback={<TabLoading />}>
              <LazyQuestionsPage solve={solve} onSolveFilter={changeSolve} />
            </Suspense>
          ) : null}
        </>
      ) : (
        <>
          {studentTab === 'plan' ? (
            <PlansPage
              isMentor={false}
              onOpenFlashcards={openFlashcards}
              onOpenQuestions={openStudentQuestions}
              onOpenRanking={() => setStudentTab('ranking')}
            />
          ) : null}
          {studentTab === 'flashcards' ? (
            <FlashcardsPage focus={flashFocus} onFocusHandled={clearFlashFocus} />
          ) : null}
          {studentTab === 'questions' ? (
            <Suspense fallback={<TabLoading />}>
              <LazyStudentQuestionsPage
                filter={studentSolve}
                onFilterChange={setStudentSolve}
                onBack={STUDENT_QUESTIONS_ENABLED ? undefined : () => setStudentTab('plan')}
              />
            </Suspense>
          ) : null}
          {studentTab === 'ranking' ? <RankingPage isMentor={false} {...rankingNav} /> : null}
          {studentTab === 'edital' ? <EditalView isMentor={false} /> : null}
          {studentTab === 'performance' ? (
            <PerformanceView isMentor={false} />
          ) : null}
        </>
      )}
    </AppShell>
  );
}

export function MentoriaApp({
  api = defaultMentoriaApi,
}: {
  api?: MentoriaApi;
}) {
  return (
    <ThemeProvider>
      <MentoriaProvider api={api}>
        <AuthenticatedRouter />
      </MentoriaProvider>
    </ThemeProvider>
  );
}

const INVITE_PATH = /^\/convite\/([0-9a-f]{64})\/?$/;

export default function App() {
  // Link de convite: o aluno cria a conta antes de qualquer login.
  const inviteToken = window.location.pathname.match(INVITE_PATH)?.[1];
  if (inviteToken) {
    return (
      <ThemeProvider>
        <InviteAcceptScreen token={inviteToken} />
      </ThemeProvider>
    );
  }
  return <MentoriaApp />;
}
