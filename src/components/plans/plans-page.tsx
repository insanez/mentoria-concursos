import { useCallback, useEffect, useState } from 'react';
import { Layers } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { isLocalDevMode } from '@/lib/api';
import { useMentoria } from '@/lib/mentoria-context';
import type { PlanDetail, PlanOverview } from '@/lib/plan-types';
import { plansApi } from '@/lib/plans-api';
import { useQuestionBlocks } from '@/lib/use-question-blocks';
import type { FlashcardList } from '@/lib/flashcard-types';
import { flashcardsApi } from '@/lib/flashcards-api';
import type { FlashcardFocus } from '@/components/flashcards/flashcards-page';
import { MockExamTutorial } from '@/components/shared/mock-exam-tutorial';
import { StudentRankCard } from '@/components/student/rank-card';
import { GeneralGuidelinesButton } from './general-guidelines';
import { PlanDetailView } from './plan-detail-view';
import { useStudyRegistered } from '@/lib/study-timer';
import { clearPlanFocus, currentPlanFocus, usePlanFocus } from '@/lib/plan-focus';

export function PlansPage({
  isMentor,
  onOpenFlashcards,
  onOpenQuestions,
  onOpenRanking,
  onChanged,
}: {
  isMentor: boolean;
  onOpenFlashcards?: (focus: FlashcardFocus) => void;
  /** Mentor: abre a tela Resolver no bloco (id do bloco do modelo). */
  onOpenQuestions?: (templateBlockId: string) => void;
  /** Aluno: abre a aba Ranking (tutorial do simulado). */
  onOpenRanking?: () => void;
  /** Mentor: avisa a ficha do aluno quando o plano muda (sessões, correções, liberações). */
  onChanged?: () => void;
}) {
  const { activeStudentId, students, settings, session, refreshData } = useMentoria();
  const [overview, setOverview] = useState<PlanOverview | null>(null);
  /** Aluno do overview carregado (o mentor pode ter acabado de trocar de aluno). */
  const [overviewFor, setOverviewFor] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<PlanDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const studentId = isMentor ? activeStudentId : null;
  const [flashcards, setFlashcards] = useState<FlashcardList | null>(null);
  const loadFlashcards = useCallback(async () => {
    if (isMentor || isLocalDevMode) return;
    try {
      setFlashcards(await flashcardsApi.list());
    } catch {
      setFlashcards(null); // os atalhos dos flashcards somem, o plano continua
    }
  }, [isMentor]);
  useEffect(() => {
    void loadFlashcards();
  }, [loadFlashcards]);
  const student = students.find((s) => s.id === activeStudentId);

  // Blocos com questões aprovadas no banco (para o aluno, só as do concurso dele).
  // Busca de novo a cada recarga do plano e na volta à aba: questão importada com a página aberta aparece.
  const { blocks: questionBlocks, refresh: refreshQuestionBlocks } = useQuestionBlocks(Boolean(onOpenQuestions) && !isLocalDevMode);

  const loadOverview = useCallback(async () => {
    const ov = await plansApi.overview(studentId);
    setOverview(ov);
    setOverviewFor(studentId);
    return ov;
  }, [studentId]);

  const loadDetail = useCallback(async (id: string | null) => {
    setDetail(id ? await plansApi.get(id) : null);
  }, []);

  useEffect(() => {
    if (isLocalDevMode) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setNotice(null);
    (async () => {
      try {
        const ov = await loadOverview();
        // Clique num aviso do sininho: abre o plano do aviso (pode ser um do histórico).
        const pending = currentPlanFocus();
        const focused = isMentor ? ov.assignments.find((a) => a.id === pending?.assignmentId) : undefined;
        if (pending && !focused) clearPlanFocus(pending.nonce); // plano de outro aluno ou apagado
        const active = focused ?? ov.assignments.find((a) => a.status === 'active') ?? ov.assignments[0] ?? null;
        if (cancelled) return;
        setSelectedId(active?.id ?? null);
        await loadDetail(active?.id ?? null);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadOverview, loadDetail, isMentor]);

  // Aviso clicado com a ficha já aberta no mesmo aluno: troca para o plano do aviso, se preciso.
  const focus = usePlanFocus();
  useEffect(() => {
    if (!isMentor || !focus || loading || focus.assignmentId === selectedId) return;
    // Overview de outro aluno: a carga do aluno novo (acima) cuida do pedido.
    if (!overview || overviewFor !== focus.studentId) return;
    if (!overview.assignments.some((a) => a.id === focus.assignmentId)) {
      clearPlanFocus(focus.nonce); // plano que não existe mais
      return;
    }
    setSelectedId(focus.assignmentId);
    loadDetail(focus.assignmentId).catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, [isMentor, focus, loading, selectedId, overview, overviewFor, loadDetail]);
  const planFocus = isMentor && focus && detail?.assignment.id === focus.assignmentId ? focus : null;

  const reload = useCallback(async () => {
    setError(null);
    // Aluno: o cartão do topo (rank, questões, dias seguidos) acompanha cada registro.
    refreshQuestionBlocks();
    await Promise.all([loadDetail(selectedId), isMentor ? null : refreshData()]);
    onChanged?.();
  }, [loadDetail, selectedId, onChanged, isMentor, refreshData, refreshQuestionBlocks]);

  // Registro feito pelo cronômetro do topo com o plano aberto.
  useStudyRegistered(() => {
    refreshQuestionBlocks();
    void loadDetail(selectedId).catch(() => {});
  });

  const run = async (fn: () => Promise<void>) => {
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  if (isLocalDevMode) {
    return (
      <div className="space-y-2">
        {!isMentor ? <StudentRankCard onStudyFlashcards={onOpenFlashcards ? () => onOpenFlashcards({ study: true }) : undefined} /> : null}
        <h1 className="text-lg font-semibold">{isMentor ? 'Planos semanais' : 'Meu plano semanal'}</h1>
        <p className="text-sm text-muted-foreground">
          Os planos semanais usam o banco D1. Rode <code>npm run cf:dev</code> para testá-los localmente.
        </p>
      </div>
    );
  }

  const assignments = overview?.assignments ?? [];

  return (
    <div className="space-y-4">
      {!isMentor ? <StudentRankCard onStudyFlashcards={onOpenFlashcards ? () => onOpenFlashcards({ study: true }) : undefined} /> : null}
      {!isMentor && onOpenRanking ? <MockExamTutorial onOpenRanking={onOpenRanking} /> : null}
      {!isMentor ? (
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold flex items-center gap-2">
            <Layers className="h-5 w-5" /> {isMentor ? 'Planos semanais' : 'Meu plano semanal'}
          </h1>
          <p className="text-xs text-muted-foreground">
            Estudo reverso por questões: meta-base de 1.050 questões por semana, todas as disciplinas em toda meta.
          </p>
        </div>
        {session ? <GeneralGuidelinesButton userId={session.profile.id} autoOpen={Boolean(detail)} /> : null}
      </div>
      ) : null}

      {!isMentor && settings.general_guidance ? (
        <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm whitespace-pre-line">
          <p className="text-[11px] font-medium text-muted-foreground mb-0.5">Orientação do mentor</p>
          {settings.general_guidance}
        </div>
      ) : null}
      {error ? (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300">
          {error}
        </div>
      ) : null}
      {notice ? (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/60 dark:text-emerald-300">
          {notice}
        </div>
      ) : null}

      {assignments.length > 1 ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted-foreground">Plano:</span>
          {assignments.map((a) => (
            <Button
              key={a.id}
              size="xs"
              variant={a.id === selectedId ? 'default' : 'outline'}
              onClick={() =>
                void run(async () => {
                  setSelectedId(a.id);
                  await loadDetail(a.id);
                })
              }
            >
              {a.name}
              {a.status === 'archived' ? <Badge variant="muted" className="ml-1">histórico</Badge> : null}
            </Button>
          ))}
        </div>
      ) : null}

      {loading ? (
        <p className="text-sm text-muted-foreground">Carregando plano...</p>
      ) : detail ? (
        <PlanDetailView
          key={detail.assignment.id}
          detail={detail}
          isMentor={isMentor}
          onReload={reload}
          onError={setError}
          flashcards={flashcards}
          onOpenFlashcards={onOpenFlashcards}
          questionBlocks={questionBlocks}
          onOpenQuestions={onOpenQuestions}
          onFlashcardsChanged={() => void loadFlashcards()}
          focus={planFocus}
          onFocusDone={clearPlanFocus}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          {isMentor
            ? student
              ? `${student.full_name} ainda não tem plano semanal. Use “Atribuir plano” acima.`
              : ''
            : 'Seu mentor ainda não atribuiu um plano semanal.'}
        </p>
      )}
    </div>
  );
}
