import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import type { FlashcardFocus } from '@/components/flashcards/flashcards-page';
import { MentorOverviewPage } from '@/components/mentor/mentor-overview-page';
import { MentorStudentPage, type StudentSection } from '@/components/mentor/mentor-student-page';
import { TecTestPage } from '@/components/mentor/tec-test-page';
import { TemplatesPage } from '@/components/plans/templates-page';
import {
  AppShell,
  type MentorTab,
  type NavTab,
  type StudentTab,
} from '@/components/shared/app-shell';
import { InviteAcceptScreen } from '@/components/shared/invite-accept-screen';
import { LoginScreen } from '@/components/shared/login-screen';
import { PlansPage } from '@/components/plans/plans-page';
import { defaultMentoriaApi, type MentoriaApi } from '@/lib/api';
import { MentoriaProvider, useMentoria } from '@/lib/mentoria-context';
import { STUDENT_QUESTIONS_ENABLED, type QuestionFilter } from '@/lib/question-types';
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

/**
 * Aba do mentor e filtro da tela Resolver (null = fora dela). Só a tela Resolver tem endereço próprio
 * (/resolver?...); a aba de onde ele saiu fica no histórico, para o botão Voltar do navegador.
 */
function useMentorNavigation() {
  const [solve, setSolve] = useState<QuestionFilter | null>(() => parseSolveUrl(window.location));
  const [tab, setTab] = useState<MentorTab>(solve ? 'questions' : 'plans');

  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const filter = parseSolveUrl(window.location);
      const previous = (e.state as { mentorTab?: MentorTab } | null)?.mentorTab;
      setSolve(filter);
      if (filter) setTab('questions');
      else if (previous) setTab(previous);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const openTab = (next: MentorTab) => {
    if (solve) window.history.pushState({ mentorTab: next }, '', '/');
    setSolve(null);
    setTab(next);
  };
  const openSolve = (filter: QuestionFilter) => {
    window.history.replaceState({ mentorTab: tab }, '');
    window.history.pushState(null, '', solveUrl(filter));
    setSolve(filter);
    setTab('questions');
  };
  const changeSolve = (filter: QuestionFilter) => {
    window.history.replaceState(null, '', solveUrl(filter));
    setSolve(filter);
  };
  return { tab, openTab, solve, openSolve, changeSolve };
}

function AuthenticatedRouter() {
  const { session, authLoading } = useMentoria();
  const { tab: mentorTab, openTab: setMentorTab, solve, openSolve, changeSolve } = useMentorNavigation();
  const [studentTab, setStudentTab] = useState<StudentTab>('plan');
  const [studentSection, setStudentSection] = useState<StudentSection>('plan');
  const [flashFocus, setFlashFocus] = useState<FlashcardFocus | null>(null);
  const [studentSolve, setStudentSolve] = useState<QuestionFilter>({ scope: 'all' });
  const openStudentQuestions = useCallback((blockId: string) => {
    // Do bloco do plano: já filtrado no assunto e só com o que ele ainda não resolveu (pode trocar).
    setStudentSolve({ block_id: blockId, scope: 'unanswered' });
    setStudentTab('questions');
  }, []);
  const clearFlashFocus = useCallback(() => setFlashFocus(null), []);
  const openFlashcards = useCallback((focus: FlashcardFocus) => {
    setFlashFocus(focus);
    setStudentTab('flashcards');
  }, []);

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

  const handleTabChange = (tab: NavTab) => {
    if (isMentor) {
      // O Banco de questões abre direto na tela Resolver (com endereço próprio).
      if (tab === 'questions') openSolve({ scope: 'all' });
      else setMentorTab(tab as MentorTab);
    } else {
      setStudentTab(tab as StudentTab);
    }
  };

  return (
    <AppShell activeTab={activeTab} onTabChange={handleTabChange}>
      {isMentor ? (
        <>
          {mentorTab === 'overview' ? (
            <MentorOverviewPage
              onNavigateTab={(t) => {
                if (t === 'edital') {
                  setMentorTab('edital');
                } else {
                  setStudentSection(t === 'performance' ? 'performance' : 'plan');
                  setMentorTab('plans');
                }
              }}
            />
          ) : null}
          {mentorTab === 'ranking' ? <RankingPage isMentor /> : null}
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
            <PlansPage isMentor={false} onOpenFlashcards={openFlashcards} onOpenQuestions={openStudentQuestions}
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
          {studentTab === 'ranking' ? <RankingPage isMentor={false} /> : null}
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
