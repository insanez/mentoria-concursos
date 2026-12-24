import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Layers3,
  LayoutGrid,
  MonitorPlay,
  Lock,
  CalendarDays,
  CheckCircle2,
  ExternalLink,
  FileQuestion,
  GripVertical,
  EyeOff,
  NotebookPen,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { formatDateBr } from '@/lib/domain';
import { buildSuggestions, isStudyable, matchesFilter, practiceCards, type DeckFilter } from '@/lib/flashcard-deck';
import type { FlashcardList } from '@/lib/flashcard-types';
import type { CardDefaults } from '@/components/flashcards/card-editor-dialog';
import {
  accuracy,
  computeTaskStats,
  currentWeek,
  disciplineHistory,
  hasQuestionSource,
  isIgnored,
  isTaskComplete,
  lowAccuracyBlocks,
  queuedInPlan,
  revisitedTaskIds,
  formatMinutes,
  MIX_MODE_LABELS,
  MIX_MODES,
  mixOf,
  needsArticleRange,
  ownSessions,
  pendingFromPreviousWeeks,
  summarizeWeek,
  taskTopic,
  unlockedWeekNumber,
  type TaskStats,
} from '@/lib/plan-calc';
import type { PlanBlock, PlanDetail, PlanSession, PlanTask, PlanWeek } from '@/lib/plan-types';
import type { PlanFocus } from '@/lib/plan-focus';
import { STUDENT_QUESTIONS_ENABLED } from '@/lib/question-types';
import { plansApi } from '@/lib/plans-api';
import { RANKING_POINTS_PER_ESSAY } from '@/lib/ranking';
import { cn } from '@/lib/utils';
import { tecEmbedUrl } from '@/lib/tec-score';
import { ManualTaskDialog, SessionDialog, TaskEditDialog, WeekEditDialog } from './plan-dialogs';
import { PlanVolumeDialog } from './plan-volume-dialog';
import { TecTutorialCard, useTecTutorial } from './tec-tutorial';
import { TecFrameDialog } from './tec-frame-dialog';

// O editor de cards (com o editor de texto rico) só baixa quando o aluno vai criar um card.
const CardEditorDialog = lazy(() =>
  import('@/components/flashcards/card-editor-dialog').then((m) => ({ default: m.CardEditorDialog })),
);

const pct = (v: number | null) => (v === null ? '—' : `${Math.round(v * 100)}%`);
const shortDate = (d: string) => d.slice(8, 10) + '/' + d.slice(5, 7);


const MIX_MODE_HINTS: Record<string, string> = {
  shuffle: 'Ordem sorteada, nunca passando dos blocos seguidos de cada matéria.',
  weekly_shuffle: 'Um sorteio diferente a cada meta, com o mesmo limite de blocos seguidos.',
  rotation: 'As matérias se alternam sempre na mesma ordem (A, B, C, A, B, C…); a matéria com mais blocos sobra no fim.',
  balanced: 'A matéria com mais blocos restantes vem a seguir, espalhada pela meta.',
  performance: 'Matérias com pior acerto até a meta anterior aparecem primeiro.',
};

export function PlanDetailView({
  detail,
  isMentor,
  onReload,
  onError,
  flashcards,
  onOpenFlashcards,
  onFlashcardsChanged,
  questionBlocks,
  onOpenQuestions,
  lowAccuracyThreshold = 65,
  focus,
  onFocusDone,
}: {
  detail: PlanDetail;
  isMentor: boolean;
  /** Alerta de aproveitamento (%) definido pelo mentor, usado nos pontos de atenção. */
  lowAccuracyThreshold?: number;
  onReload: () => Promise<void>;
  onError: (message: string) => void;
  /** Cards do aluno (só no painel do aluno), para os atalhos de flashcards. */
  flashcards?: FlashcardList | null;
  onOpenFlashcards?: (focus: DeckFilter & { study?: boolean; practice?: boolean }) => void;
  onFlashcardsChanged?: () => void;
  /** Só mentor: blocos do modelo com questões aprovadas no banco, e como abri-las. */
  questionBlocks?: ReadonlySet<string>;
  onOpenQuestions?: (templateBlockId: string) => void;
  /** Só mentor: tarefa ou meta de um aviso do sininho, para abrir já no que o aviso descreve. */
  focus?: PlanFocus | null;
  onFocusDone?: (nonce: number) => void;
}) {
  const stats = useMemo(() => computeTaskStats(detail.tasks, detail.sessions), [detail]);
  const revisited = useMemo(() => revisitedTaskIds(detail.tasks, detail.sessions), [detail.tasks, detail.sessions]);
  const blocksById = useMemo(() => new Map(detail.blocks.map((b) => [b.id, b])), [detail.blocks]);
  const sortedWeeks = useMemo(() => [...detail.weeks].sort((a, b) => a.number - b.number), [detail.weeks]);
  // Para o aluno, a meta "atual" é a última liberada (as seguintes estão bloqueadas).
  const nowWeek = useMemo(
    () => (isMentor ? currentWeek(detail.weeks, detail.today) : (sortedWeeks[sortedWeeks.length - 1] ?? null)),
    [isMentor, detail.weeks, detail.today, sortedWeeks],
  );
  const [overviewOpen, setOverviewOpen] = useState(false);
  const [weekId, setWeekId] = useState<string | null>(null);
  const week = detail.weeks.find((w) => w.id === weekId) ?? nowWeek;
  const [view, setView] = useState<'week' | 'history' | 'blocks'>('week');

  const [sessionTask, setSessionTask] = useState<PlanTask | null>(null);
  /** Sessão já registrada que está sendo corrigida (abre o mesmo diálogo, preenchido). */
  const [editingSession, setEditingSession] = useState<PlanSession | null>(null);
  const [editTask, setEditTask] = useState<PlanTask | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [weekEditOpen, setWeekEditOpen] = useState(false);
  const [volumeOpen, setVolumeOpen] = useState(false);

  const canWrite = isMentor || detail.assignment.status === 'active';
  const topicOf = (t: PlanTask) => taskTopic(t, blocksById);
  const [cardPrompt, setCardPrompt] = useState<(CardDefaults & { wrong: number }) | null>(null);
  const [cardEditor, setCardEditor] = useState<CardDefaults | null>(null);
  const [cardsCreated, setCardsCreated] = useState(0);
  const cardSuggestions = useMemo(() => buildSuggestions(detail.blocks, flashcards?.cards ?? []), [detail.blocks, flashcards]);
  /** Matéria e assunto de uma tarefa, como os cards são agrupados. */
  const deckOf = (t: PlanTask): DeckFilter => {
    const block = t.block_id ? blocksById.get(t.block_id) : undefined;
    return { subject: t.discipline_name ?? block?.discipline_name ?? 'Geral', topic: block?.topic ?? t.title ?? null };
  };
  const cardsToday = (f: DeckFilter) =>
    flashcards ? flashcards.cards.filter((c) => matchesFilter(c, f) && isStudyable(c, flashcards.day_end)).length : 0;
  /** Cards do treino livre, quando os de hoje já estão em dia. */
  const cardsPractice = (f: DeckFilter) =>
    flashcards && cardsToday(f) === 0 ? practiceCards(flashcards.cards, f).length : 0;
  /** Do bloco, vai direto responder: os de hoje ou, se já estão em dia, o treino livre. */
  const openDeck = (f: DeckFilter) =>
    onOpenFlashcards?.({ ...f, ...(cardsToday(f) > 0 ? { study: true } : cardsPractice(f) > 0 ? { practice: true } : {}) });
  const cardsTotal = (f: DeckFilter) => (flashcards ? flashcards.cards.filter((c) => matchesFilter(c, f)).length : 0);

  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await onReload();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  };

  // Aviso do sininho: abre o pop-up da tarefa (com as sessões) ou mostra a meta concluída.
  const [focusTaskId, setFocusTaskId] = useState<string | null>(null);
  const [focusMissing, setFocusMissing] = useState(false);
  const weekCardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focus) return;
    const task = focus.kind === 'task' ? detail.tasks.find((t) => t.id === focus.refId) : undefined;
    const weekIdOf = focus.kind === 'week' ? focus.refId : task?.week_id;
    const found = detail.weeks.some((w) => w.id === weekIdOf);
    setFocusMissing(!found);
    if (found) {
      setWeekId(weekIdOf ?? null);
      setView('week');
      setOverviewOpen(false);
      setFocusTaskId(task?.id ?? null);
      if (!task) requestAnimationFrame(() => weekCardRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }));
    }
    onFocusDone?.(focus.nonce);
  }, [focus, detail.tasks, detail.weeks, onFocusDone]);
  const focusTask = focusTaskId ? (detail.tasks.find((t) => t.id === focusTaskId) ?? null) : null;
  const closeFocusThen = (fn: () => void) => () => {
    setFocusTaskId(null);
    fn();
  };

  if (!week) {
    return <p className="text-sm text-muted-foreground">Este plano não tem metas.</p>;
  }

  const mix = mixOf(detail);
  const summary = summarizeWeek(week, detail.tasks, stats, mix);
  const queued = isMentor ? queuedInPlan(detail.tasks, stats, detail.assignment.open_blocks ?? 0, mix) : new Set<string>();
  // Blocos da meta que o mentor ainda não preparou (sem caderno nem questões do banco): dá para ignorar de uma vez.
  const withoutCaderno = summary.baseTasks.filter((t) => !hasQuestionSource(t) && !isTaskComplete(t, stats.get(t.id)));
  const countedTasks = detail.tasks.filter((t) => t.week_id === week.id && !isIgnored(t, stats));
  const allReleased = week.released && countedTasks.every((t) => t.released);
  const pending = week.id === nowWeek?.id ? pendingFromPreviousWeeks(detail, week, stats) : [];
  const missingRanges = detail.blocks.filter(needsArticleRange).length;

  return (
    <div className="space-y-4">
      {detail.assignment.status === 'archived' ? (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/60 dark:text-amber-300">
          Plano no histórico (substituído em {formatDateBr(detail.assignment.archived_at?.slice(0, 10))}). Os dados ficam
          guardados para consulta.
        </div>
      ) : null}

      {focusMissing ? (
        <div className="flex items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/60 dark:text-amber-300">
          <span>O bloco ou a meta deste aviso não está mais no plano (foi apagado ou o plano foi reorganizado).</span>
          <Button size="xs" variant="ghost" onClick={() => setFocusMissing(false)}>
            Fechar
          </Button>
        </div>
      ) : null}

      {cardPrompt ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/30 bg-accent/60 px-3 py-2 text-sm">
          <span>
            ✓ Sessão registrada.{' '}
            {cardsCreated > 0 ? (
              <>
                <strong>{cardsCreated}</strong> {cardsCreated === 1 ? 'card criado' : 'cards criados'} de {cardPrompt.wrong}{' '}
                {cardPrompt.wrong === 1 ? 'erro' : 'erros'}.
              </>
            ) : (
              <>
                <strong>
                  {cardPrompt.wrong} {cardPrompt.wrong === 1 ? 'erro' : 'erros'}
                </strong>{' '}
                · já criar os flashcards?
              </>
            )}
          </span>
          <span className="flex gap-1.5">
            <Button size="sm" variant="ghost" onClick={() => setCardPrompt(null)}>
              {cardsCreated > 0 ? 'Fechar' : 'Agora não'}
            </Button>
            <Button size="sm" onClick={() => setCardEditor({ subject: cardPrompt.subject, topic: cardPrompt.topic, origin: 'wrong' })}>
              <Plus className="h-3.5 w-3.5" /> {cardsCreated > 0 ? 'Mais cards' : 'Criar cards'}
            </Button>
          </span>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-1.5">
        {(['week', 'history', ...(isMentor && view === 'blocks' ? ['blocks'] : [])] as const).map((v) => (
          <Button key={v} size="sm" variant={view === v ? 'default' : 'outline'} onClick={() => setView(v as typeof view)}>
            {v === 'week' ? 'Metas semanais' : v === 'history' ? 'Histórico e cobertura' : 'Blocos e artigos'}
            {v === 'blocks' && missingRanges > 0 ? (
              <Badge variant="warning" className="ml-1">
                {missingRanges}
              </Badge>
            ) : null}
          </Button>
        ))}
      </div>

      {view === 'week' ? (
        <>
          <WeekNavigator
            week={week}
            weeks={sortedWeeks}
            lockedWeeks={detail.locked_weeks}
            overviewOpen={overviewOpen}
            onToggleOverview={() => setOverviewOpen((v) => !v)}
            onSelect={(id) => setWeekId(id)}
          />
          {overviewOpen ? (
            <WeeksOverview
              weeks={sortedWeeks}
              tasks={detail.tasks}
              stats={stats}
              currentId={nowWeek?.id ?? null}
              selectedId={week.id}
              lockedWeeks={detail.locked_weeks}
              onSelect={(id) => {
                setWeekId(id);
                setOverviewOpen(false);
              }}
            />
          ) : null}
          {isMentor ? <AttentionCard detail={detail} stats={stats} threshold={lowAccuracyThreshold} /> : null}
          {isMentor ? (
          <Card className="border-primary/30">
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-sm text-primary">Metas do aluno</CardTitle>
                <span className="text-[11px] text-muted-foreground">
                  {unlockedWeekNumber(detail.weeks, detail.tasks, detail.sessions) > 0
                    ? `O aluno vê até a meta ${unlockedWeekNumber(detail.weeks, detail.tasks, detail.sessions)}.`
                    : 'O aluno ainda não vê nenhuma meta.'}
                </span>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
          <div className="flex gap-1 overflow-x-auto pb-1" role="tablist" aria-label="Metas">
            {[...detail.weeks]
              .sort((a, b) => a.number - b.number)
              .map((w) => {
                const s = summarizeWeek(w, detail.tasks, stats);
                return (
                  <button
                    key={w.id}
                    type="button"
                    role="tab"
                    aria-selected={w.id === week.id}
                    onClick={() => setWeekId(w.id)}
                    title={`${formatDateBr(w.start_date)} a ${formatDateBr(w.end_date)}`}
                    className={cn(
                      'shrink-0 rounded-md border px-2.5 py-1.5 text-xs font-medium cursor-pointer',
                      w.id === week.id ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-accent',
                      w.id === nowWeek?.id && w.id !== week.id && 'ring-2 ring-primary/40',
                    )}
                  >
                    M{w.number}
                    {s.allBaseComplete ? ' ✓' : ''}
                  </button>
                );
              })}
            {detail.locked_weeks > 0 ? (
              <span
                className="shrink-0 flex items-center gap-1 rounded-md border border-dashed border-border px-2.5 py-1.5 text-xs text-muted-foreground"
                title="As próximas metas são liberadas quando a meta atual for concluída"
              >
                <Lock className="h-3 w-3" /> +{detail.locked_weeks}
              </span>
            ) : null}
          </div>
              <div className="flex flex-wrap gap-1.5">
                <Button size="sm" onClick={() => setManualOpen(true)}>
                  <Plus className="h-3.5 w-3.5" /> Revisão ou complemento
                </Button>
                <Button size="sm" variant="outline" onClick={() => setWeekEditOpen(true)}>
                  <Pencil className="h-3.5 w-3.5" /> Prazo e redação
                </Button>
                {detail.assignment.status === 'active' ? (
                  <Button size="sm" variant="outline" onClick={() => setVolumeOpen(true)}>
                    Questões por bloco
                  </Button>
                ) : null}
                <Button size="sm" variant="outline" onClick={() => setView('blocks')}>
                  Blocos e artigos
                  {missingRanges > 0 ? (
                    <Badge variant="warning" className="ml-1">
                      {missingRanges}
                    </Badge>
                  ) : null}
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <label htmlFor="open-blocks" className="font-medium">
                  Blocos abertos por vez:
                </label>
                <select
                  id="open-blocks"
                  className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                  value={String(detail.assignment.open_blocks ?? 0)}
                  disabled={detail.assignment.status !== 'active'}
                  onChange={(e) => void act(() => plansApi.setOpenBlocks(detail.assignment.id, Number(e.target.value)))}
                >
                  {[2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                  <option value="0">Sem limite</option>
                </select>
                <span className="text-muted-foreground">
                  {detail.assignment.open_blocks > 0
                    ? `Fila móvel: o aluno vê ${detail.assignment.open_blocks} blocos da meta; concluiu um, o próximo abre.`
                    : 'O aluno vê todos os blocos liberados da meta.'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <label htmlFor="mix-mode" className="font-medium">
                  Mistura das matérias:
                </label>
                <select
                  id="mix-mode"
                  className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                  value={mix.mode}
                  disabled={detail.assignment.status !== 'active'}
                  onChange={(e) => void act(() => plansApi.setMix(detail.assignment.id, e.target.value))}
                >
                  {MIX_MODES.map((m) => (
                    <option key={m} value={m}>
                      {MIX_MODE_LABELS[m]}
                    </option>
                  ))}
                </select>
                {mix.mode === 'shuffle' || mix.mode === 'weekly_shuffle' ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    disabled={detail.assignment.status !== 'active'}
                    onClick={() => void act(() => plansApi.setMix(detail.assignment.id, mix.mode!, true))}
                  >
                    Embaralhar de novo
                  </Button>
                ) : null}
                <span className="text-muted-foreground">{MIX_MODE_HINTS[mix.mode ?? 'balanced']}</span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Ele só vê metas e blocos que você marcou como liberados, e a próxima meta só aparece depois que ele conclui
                a anterior. Os blocos seguidos de cada matéria ficam em “Questões por bloco”, e a ordem que você arrastar
                vale por cima da mistura.
              </p>
            </CardContent>
          </Card>
          ) : null}
          {!isMentor && detail.locked_weeks > 0 ? (
            <p className="text-[11px] text-muted-foreground -mt-2">
              A próxima meta é liberada quando você concluir todas as tarefas desta (registrar uma sessão em cada uma).
            </p>
          ) : null}

          <Card ref={weekCardRef} className="scroll-mt-4">
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <CardTitle className="text-base flex flex-wrap items-center gap-2">
                    Meta {week.number}
                    {week.id === nowWeek?.id ? <Badge>Atual</Badge> : null}
                    {summary.allBaseComplete ? (
                      <Badge variant="success">
                        <CheckCircle2 className="h-3 w-3 mr-0.5" /> Concluída
                      </Badge>
                    ) : null}
                    <span className="text-2xl font-bold tabular-nums">{pct(summary.progress)}</span>
                  </CardTitle>
                  <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                    <CalendarDays className="h-3.5 w-3.5" />
                    {formatDateBr(week.start_date)} a {formatDateBr(week.end_date)}
                  </p>
                </div>
                {isMentor ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <label className="flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs cursor-pointer">
                      <Checkbox
                        checked={week.released}
                        onCheckedChange={(v) => act(() => plansApi.setWeekReleased(week.id, v === true))}
                        aria-label="Meta liberada para o aluno"
                      />
                      Liberada para o aluno
                    </label>
                    <Button
                      size="xs"
                      variant={summary.baseTasks.every((t) => t.released) && week.released ? 'ghost' : 'default'}
                      onClick={() => void act(() => plansApi.setWeekReleased(week.id, !allReleased, true))}
                    >
                      {allReleased ? 'Recolher meta inteira' : 'Liberar meta inteira'}
                    </Button>
                    {withoutCaderno.length > 0 ? (
                      <Button
                        size="xs"
                        variant="outline"
                        title="Tira da conta desta meta os blocos sem caderno. Você pode reativar depois."
                        onClick={() => void act(() => plansApi.setTasksIgnored(withoutCaderno.map((t) => t.id), true))}
                      >
                        <Ban className="h-3 w-3" aria-hidden="true" /> Ignorar {withoutCaderno.length} sem caderno
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span>
                    Questões-base: <strong>{summary.baseDone}</strong> de {summary.baseTarget}
                  </span>
                  <span className="text-muted-foreground">
                    {summary.completedBase}/{summary.baseTasks.length} tarefas concluídas · {pct(summary.progress)}
                  </span>
                </div>
                <Progress value={summary.progress * 100} />
                <p className="text-[11px] text-muted-foreground">
                  Média de referência: 150 questões por dia, sem divisão fixa por matéria.
                  {summary.manualDone > 0 ? ` Revisões e complementos: ${summary.manualDone} questões (à parte).` : ''}
                  {summary.resolved > 0 ? ` Aproveitamento da semana: ${pct(accuracy(summary.correct, summary.resolved))}.` : ''}
                </p>
              </div>

              {summary.allBaseComplete ? (
                <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/60 dark:text-emerald-300">
                  Meta-base concluída em {formatDateBr(summary.baseCompletedOn)}.
                  {summary.extraSuggestion > 0
                    ? ` Sugestão: até ${summary.extraSuggestion} questões extras nos dias restantes (150 por dia). Total com extras: ${summary.baseTarget + summary.extraSuggestion}. A meta-base continua ${summary.baseTarget}.`
                    : ''}
                </div>
              ) : null}

              <EssayBox week={week} canWrite={canWrite} onToggle={(submitted) => act(() => plansApi.setEssay(week.id, submitted))} />
            </CardContent>
          </Card>

          <ReviewsCard
            reviews={detail.tasks.filter((t) => t.kind === 'review')}
            stats={stats}
            weekNumberOf={(t) => detail.weeks.find((w) => w.id === t.week_id)?.number}
            renderRow={(t, weekNumber) => <TaskRow key={t.id} task={t} weekNumber={weekNumber} {...rowProps(t)} />}
            renderExtra={
              !isMentor && onOpenFlashcards && flashcards
                ? (t) => {
                    const deck = deckOf(t);
                    const today = cardsToday(deck);
                    const total = cardsTotal(deck);
                    const practice = cardsPractice(deck);
                    return (
                      <div className="-mt-1 mb-1 flex flex-wrap items-center justify-end gap-2 px-1 text-[11px] text-muted-foreground">
                        <span>
                          Flashcards deste assunto:{' '}
                          {total === 0 ? 'nenhum card ainda' : today > 0 ? `${today} ${today === 1 ? 'card' : 'cards'} para hoje` : 'em dia ✓'}
                        </span>
                        <Button
                          size="xs"
                          variant="outline"
                          className="border-primary/30 text-primary"
                          onClick={() => openDeck(deck)}
                        >
                          {today > 0 ? 'Fazer flashcards deste assunto' : practice > 0 ? `Treinar de novo (${practice})` : 'Ver cards'}
                        </Button>
                      </div>
                    );
                  }
                : undefined
            }
          />

          {pending.length > 0 ? (
            <Card className="border-amber-300 dark:border-amber-900">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                  Pendências de metas anteriores ({pending.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {pending.map((t) => (
                  <TaskRow
                    key={t.id}
                    task={t}
                    weekNumber={detail.weeks.find((w) => w.id === t.week_id)?.number}
                    {...rowProps(t)}
                  />
                ))}
              </CardContent>
            </Card>
          ) : null}

          {isMentor ? (
            <>
            <MentorTaskGroups
              key={week.id}
              tasks={summary.baseTasks}
              isDone={(t) => isTaskComplete(t, stats.get(t.id))}
              onReorder={(ids) => act(() => plansApi.reorderWeek(week.id, ids))}
              render={(t) => <TaskRow key={t.id} task={t} queued={queued.has(t.id)} {...rowProps(t)} />}
            />
            {summary.ignoredTasks.length > 0 ? (
              <IgnoredTasks
                key={`ignorados-${week.id}`}
                tasks={summary.ignoredTasks}
                onRestoreAll={() => act(() => plansApi.setTasksIgnored(summary.ignoredTasks.map((t) => t.id), false))}
                render={(t) => <TaskRow key={t.id} task={t} {...rowProps(t)} />}
              />
            ) : null}
            </>
          ) : (
            <StudentTaskQueue
              tasks={summary.baseTasks}
              isDone={(t) => isTaskComplete(t, stats.get(t.id))}
              openBlocks={detail.assignment.open_blocks}
              topicOf={topicOf}
              render={(t) => <TaskRow key={t.id} task={t} {...rowProps(t)} />}
            />
          )}

          {summary.manualTasks.some((t) => t.kind !== 'review') ? (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold">Questões complementares</h3>
              {summary.manualTasks.filter((t) => t.kind !== 'review').map((t) => (
                <TaskRow key={t.id} task={t} {...rowProps(t)} />
              ))}
            </div>
          ) : null}
        </>
      ) : null}

      {view === 'history' ? <HistoryView detail={detail} stats={stats} /> : null}
      {view === 'blocks' && isMentor ? (
        <BlocksEditor blocks={detail.blocks} onSave={(id, patch) => act(() => plansApi.updateBlock(id, patch))} />
      ) : null}

      <SessionDialog
        open={sessionTask !== null}
        onOpenChange={(o) => {
          if (!o) {
            setSessionTask(null);
            setEditingSession(null);
          }
        }}
        task={sessionTask}
        session={editingSession}
        topic={sessionTask ? topicOf(sessionTask) : ''}
        today={detail.today}
        bankDone={
          sessionTask
            ? detail.sessions
                .filter((s) => s.task_id === sessionTask.id && s.from_question_bank && !editingSession)
                .reduce((n, s) => n + s.resolved, 0)
            : 0
        }
        onSave={async (input) => {
          const task = sessionTask!;
          if (editingSession) {
            await plansApi.updateSession(editingSession.id, input);
            await onReload();
            return;
          }
          await plansApi.createSession({ task_id: task.id, ...input });
          if (!isMentor && input.wrong > 0) {
            setCardsCreated(0);
            setCardPrompt({ ...deckOf(task), wrong: input.wrong });
          }
          await onReload();
        }}
      />
      {!isMentor && cardEditor !== null ? (
        <Suspense fallback={null}>
        <CardEditorDialog
          open={cardEditor !== null}
          onOpenChange={(o) => !o && setCardEditor(null)}
          card={null}
          defaults={cardEditor ?? undefined}
          suggestions={cardSuggestions}
          onSaved={() => {
            setCardsCreated((n) => n + 1);
            onFlashcardsChanged?.();
          }}
        />
        </Suspense>
      ) : null}
      {focusTask ? (
        <Dialog open onOpenChange={(o) => !o && setFocusTaskId(null)}>
          <DialogContent className="max-w-xl">
            <DialogTitle className="sr-only">{focusTask.discipline_name ?? 'Tarefa'}</DialogTitle>
            <DialogDescription className="sr-only">Tarefa do aviso: informações completas</DialogDescription>
            {(() => {
              const p = rowProps(focusTask);
              return (
                <TaskCard
                  task={focusTask}
                  weekNumber={detail.weeks.find((w) => w.id === focusTask.week_id)?.number}
                  {...p}
                  onLog={closeFocusThen(p.onLog)}
                  onEdit={closeFocusThen(p.onEdit)}
                  onQuestions={p.onQuestions ? closeFocusThen(p.onQuestions) : undefined}
                />
              );
            })()}
          </DialogContent>
        </Dialog>
      ) : null}
      <TaskEditDialog
        open={editTask !== null}
        onOpenChange={(o) => !o && setEditTask(null)}
        task={editTask}
        blocks={detail.blocks}
        weeks={detail.weeks}
        onSave={async (patch) => {
          await plansApi.updateTask(editTask!.id, patch);
          await onReload();
        }}
      />
      <ManualTaskDialog
        open={manualOpen}
        onOpenChange={setManualOpen}
        week={week}
        blocks={detail.blocks}
        baseTasks={summary.baseTasks}
        blockLabel={topicOf}
        onSave={async (input) => {
          await plansApi.createManualTask({ week_id: week.id, ...input });
          await onReload();
        }}
      />
      {isMentor ? (
        <PlanVolumeDialog
          open={volumeOpen}
          onOpenChange={setVolumeOpen}
          detail={detail}
          lowAccuracyThreshold={lowAccuracyThreshold}
          onSave={async (fromWeek, perBlock, runBlocks, weeklyTarget) => {
            await plansApi.regenerate(detail.assignment.id, {
              from_week: fromWeek,
              per_block: perBlock,
              run_blocks: runBlocks,
              weekly_target: weeklyTarget,
            });
            await onReload();
          }}
        />
      ) : null}
      <WeekEditDialog
        open={weekEditOpen}
        onOpenChange={setWeekEditOpen}
        week={week}
        onSave={async (patch) => {
          await plansApi.updateWeek(week.id, patch);
          await onReload();
        }}
      />
    </div>
  );

  /** Aviso automático em bloco já estudado: flashcards antes das questões. */
  function flashcardHint(t: PlanTask): FlashcardHint | undefined {
    if (!revisited.has(t.id) || taskState(t, stats.get(t.id), ownSessions(t.id, detail.sessions)).complete) return undefined;
    if (isMentor || !onOpenFlashcards || !flashcards) return {};
    const deck = deckOf(t);
    const today = cardsToday(deck);
    return { today, practice: cardsPractice(deck), total: cardsTotal(deck), onOpen: () => openDeck(deck) };
  }

  /**
   * Atalho para resolver as questões do bloco (o aluno não vê o de bloco ainda na fila). Com a aba
   * Questões desligada, o aluno só tem o atalho nos blocos com "Questões do banco".
   */
  function questionsLink(t: PlanTask): (() => void) | undefined {
    const blockId = t.block_id ? blocksById.get(t.block_id)?.template_block_id : null;
    if (!isMentor && (t.locked || (!STUDENT_QUESTIONS_ENABLED && !t.question_bank))) return undefined;
    if (!onOpenQuestions || !blockId || !questionBlocks?.has(blockId)) return undefined;
    return () => onOpenQuestions(blockId);
  }

  function rowProps(t: PlanTask) {
    return {
      onQuestions: questionsLink(t),
      flashcardHint: flashcardHint(t),
      topic: topicOf(t),
      stats: stats.get(t.id),
      sessions: ownSessions(t.id, detail.sessions),
      replaces: t.replaces_task_id ? detail.tasks.find((x) => x.id === t.replaces_task_id) : undefined,
      replacesTopic: t.replaces_task_id
        ? topicOf(detail.tasks.find((x) => x.id === t.replaces_task_id) ?? t)
        : undefined,
      block: t.block_id ? blocksById.get(t.block_id) : undefined,
      isMentor,
      canWrite,
      onLog: () => setSessionTask(t),
      onEdit: () => setEditTask(t),
      onDelete: () => act(() => plansApi.deleteManualTask(t.id)),
      onDeleteSession: (id: string) => act(() => plansApi.deleteSession(id)),
      onEditSession: (sessionId: string) => {
        setEditingSession(detail.sessions.find((s) => s.id === sessionId) ?? null);
        setSessionTask(t);
      },
      onRelease: (released: boolean) => act(() => plansApi.setTaskReleased(t.id, released)),
      onIgnore: (ignored: boolean) => act(() => plansApi.setTasksIgnored([t.id], ignored)),
    };
  }
}

// ---------------------------------------------------------------------------

function WeekNavigator({
  week,
  weeks,
  lockedWeeks,
  overviewOpen,
  onToggleOverview,
  onSelect,
}: {
  week: PlanWeek;
  weeks: PlanWeek[];
  lockedWeeks: number;
  overviewOpen: boolean;
  onToggleOverview: () => void;
  onSelect: (id: string) => void;
}) {
  const idx = weeks.findIndex((w) => w.id === week.id);
  const prev = idx > 0 ? weeks[idx - 1] : null;
  const next = idx >= 0 && idx < weeks.length - 1 ? weeks[idx + 1] : null;
  const total = weeks.length + lockedWeeks;
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-2 py-1.5">
      <Button size="sm" variant="ghost" disabled={!prev} onClick={() => prev && onSelect(prev.id)} aria-label="Meta anterior">
        <ChevronLeft className="h-4 w-4" /> <span className="hidden sm:inline">Anterior</span>
      </Button>
      <div className="flex flex-col items-center text-center">
        <span className="text-sm font-semibold">
          Meta {week.number} <span className="text-muted-foreground font-normal">de {total}</span>
        </span>
        <span className="text-[11px] text-muted-foreground">
          {formatDateBr(week.start_date)} a {formatDateBr(week.end_date)}
        </span>
      </div>
      <div className="flex items-center gap-1">
        <Button size="sm" variant={overviewOpen ? 'default' : 'outline'} onClick={onToggleOverview} aria-label="Visão geral das metas">
          <LayoutGrid className="h-4 w-4" /> <span className="hidden sm:inline">Todas</span>
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={!next}
          onClick={() => next && onSelect(next.id)}
          aria-label="Próxima meta"
          title={!next && lockedWeeks > 0 ? 'Conclua esta meta para liberar a próxima' : undefined}
        >
          <span className="hidden sm:inline">Próxima</span>
          {!next && lockedWeeks > 0 ? <Lock className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </Button>
      </div>
    </div>
  );
}

function WeeksOverview({
  weeks,
  tasks,
  stats,
  currentId,
  selectedId,
  lockedWeeks,
  onSelect,
}: {
  weeks: PlanWeek[];
  tasks: PlanTask[];
  stats: Map<string, TaskStats>;
  currentId: string | null;
  selectedId: string;
  lockedWeeks: number;
  onSelect: (id: string) => void;
}) {
  const lastNumber = weeks[weeks.length - 1]?.number ?? 0;
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
      {weeks.map((w) => {
        const s = summarizeWeek(w, tasks, stats);
        return (
          <button
            key={w.id}
            type="button"
            onClick={() => onSelect(w.id)}
            className={cn(
              'rounded-lg border p-2 text-left space-y-1 cursor-pointer hover:bg-accent',
              w.id === selectedId ? 'border-primary ring-2 ring-primary/30' : 'border-border bg-card',
              s.allBaseComplete && 'border-emerald-300 dark:border-emerald-900',
            )}
          >
            <div className="flex items-center justify-between text-xs font-semibold">
              <span>Meta {w.number}</span>
              {s.allBaseComplete ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              ) : w.id === currentId ? (
                <Badge className="px-1.5 py-0 text-[10px]">Atual</Badge>
              ) : null}
            </div>
            <p className="text-[10px] text-muted-foreground">
              {shortDate(w.start_date)}–{shortDate(w.end_date)}
            </p>
            <Progress value={s.progress * 100} className="h-1.5" />
            <p className="text-[10px] text-muted-foreground">
              {s.baseDone}/{s.baseTarget} · {pct(s.progress)}
              {w.released ? '' : ' · não liberada'}
            </p>
          </button>
        );
      })}
      {Array.from({ length: lockedWeeks }, (_, i) => (
        <div
          key={`locked-${i}`}
          className="rounded-lg border border-dashed border-border p-2 text-xs text-muted-foreground flex flex-col items-start gap-1 opacity-70"
        >
          <span className="font-semibold flex items-center gap-1">
            <Lock className="h-3 w-3" /> Meta {lastNumber + i + 1}
          </span>
          <span className="text-[10px]">Liberada ao concluir a anterior</span>
        </div>
      ))}
    </div>
  );
}

/** Só para o mentor: o que pede ação agora (assuntos com aproveitamento baixo). */
function AttentionCard({
  detail,
  stats,
  threshold,
}: {
  detail: PlanDetail;
  stats: Map<string, TaskStats>;
  threshold: number;
}) {
  const items = useMemo(() => {
    const out: string[] = [];
    for (const b of lowAccuracyBlocks(disciplineHistory(detail, stats), threshold).slice(0, 4)) {
      out.push(
        `${b.discipline}, bloco ${b.block.position}: aproveitamento de ${Math.round((b.correct / b.resolved) * 100)}%, abaixo do alerta de ${threshold}%.`,
      );
    }
    return out;
  }, [detail, stats, threshold]);
  if (items.length === 0) return null;
  return (
    <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 dark:border-amber-900/60 dark:bg-amber-950/40">
      <p className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-amber-800 dark:text-amber-300">
        <AlertTriangle className="h-4 w-4" /> Pontos de atenção
      </p>
      <ul className="space-y-0.5 text-xs text-amber-900 dark:text-amber-200">
        {items.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
    </div>
  );
}

/** Aluno: blocos liberados agora em cima; os da fila e os concluídos ficam recolhidos. */
function StudentTaskQueue({
  tasks,
  isDone,
  openBlocks,
  topicOf,
  render,
}: {
  tasks: PlanTask[];
  isDone: (t: PlanTask) => boolean;
  openBlocks: number;
  topicOf: (t: PlanTask) => string;
  render: (t: PlanTask) => React.ReactNode;
}) {
  const [showLocked, setShowLocked] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const done = tasks.filter(isDone);
  const locked = tasks.filter((t) => t.locked && !isDone(t));
  const open = tasks.filter((t) => !t.locked && !isDone(t));
  return (
    <div className="space-y-3">
      <div className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold">
            Liberados agora <span className="font-normal text-muted-foreground">({open.length})</span>
          </h3>
          <span className="text-[11px] text-muted-foreground">
            {done.length}/{tasks.length} concluídos
            {openBlocks > 0 && locked.length > 0 ? ' · concluiu um, o próximo abre' : ''}
          </span>
        </div>
        {open.length > 0 ? (
          <div className="space-y-1.5">{open.map(render)}</div>
        ) : (
          <p className="text-xs text-muted-foreground">
            {tasks.length > 0 && done.length === tasks.length ? 'Todos os blocos desta meta foram concluídos.' : 'Nenhum bloco liberado agora.'}
          </p>
        )}
      </div>
      {locked.length > 0 ? (
        <CollapsibleSection
          icon={<Lock className="h-4 w-4 text-muted-foreground" />}
          title="Na fila"
          info={`${locked.length} ${locked.length === 1 ? 'bloco' : 'blocos'} · abrem conforme você conclui os liberados`}
          open={showLocked}
          onToggle={() => setShowLocked((v) => !v)}
        >
          {locked.map((t) => (
            <div key={t.id} className="flex min-w-0 items-center gap-2.5 px-3 py-1.5 text-sm text-muted-foreground">
              <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">
                {t.discipline_name ? <strong className="font-medium">{t.discipline_name}</strong> : null}
                {t.discipline_name ? ' · ' : ''}
                {topicOf(t)}
              </span>
              <span className="shrink-0 text-xs tabular-nums">{t.question_target} q.</span>
            </div>
          ))}
        </CollapsibleSection>
      ) : null}
      {done.length > 0 ? (
        <CollapsibleSection
          icon={<CheckCircle2 className="h-4 w-4 text-emerald-600" />}
          title="Concluídos"
          info={`${done.length} ${done.length === 1 ? 'bloco' : 'blocos'}`}
          open={showDone}
          onToggle={() => setShowDone((v) => !v)}
        >
          <div className="space-y-1.5 p-1.5">{done.map(render)}</div>
        </CollapsibleSection>
      ) : null}
    </div>
  );
}

/** Mentor: blocos da meta agrupados por matéria, cada matéria recolhível. */
function MentorTaskGroups({
  tasks,
  isDone,
  render,
  onReorder,
}: {
  tasks: PlanTask[];
  isDone: (t: PlanTask) => boolean;
  render: (t: PlanTask) => React.ReactNode;
  onReorder: (taskIds: string[]) => Promise<void>;
}) {
  const [mode, setMode] = useState<'groups' | 'order'>('groups');
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const groups = useMemo(() => {
    const map = new Map<string, PlanTask[]>();
    for (const t of tasks) {
      const key = t.discipline_name ?? 'Outras';
      map.set(key, [...(map.get(key) ?? []), t]);
    }
    return [...map.entries()];
  }, [tasks]);
  const doneCount = tasks.filter(isDone).length;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">
          Tarefas da meta{' '}
          <span className="font-normal text-muted-foreground">
            ({doneCount}/{tasks.length} concluídas, {groups.length} {groups.length === 1 ? 'matéria' : 'matérias'})
          </span>
        </h3>
        <div className="flex gap-1" role="group" aria-label="Como mostrar as tarefas">
          <Button size="xs" variant={mode === 'groups' ? 'default' : 'outline'} onClick={() => setMode('groups')}>
            Por matéria
          </Button>
          <Button size="xs" variant={mode === 'order' ? 'default' : 'outline'} onClick={() => setMode('order')}>
            Ordem do aluno (arrastar)
          </Button>
        </div>
      </div>
      {mode === 'order' ? (
        <TaskOrderEditor tasks={tasks} render={render} onReorder={onReorder} />
      ) : (
      <div className="overflow-hidden rounded-md border border-border bg-card">
        {groups.map(([name, list]) => {
          const d = list.filter(isDone).length;
          const isOpen = open[name] ?? false;
          return (
            <div key={name} className="border-b border-border last:border-b-0">
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpen((o) => ({ ...o, [name]: !isOpen }))}
                className="flex w-full cursor-pointer items-center gap-2.5 px-3 py-2.5 text-left hover:bg-accent"
              >
                <ChevronRight className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', isOpen && 'rotate-90')} />
                <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                  {name}{' '}
                  <span className="font-normal text-xs text-muted-foreground">
                    · {list.length} {list.length === 1 ? 'bloco' : 'blocos'}
                  </span>
                </span>
                <Progress value={list.length ? (d / list.length) * 100 : 0} className="hidden h-1.5 w-28 shrink-0 sm:block" />
                <span className="shrink-0 text-xs text-muted-foreground">
                  {d} de {list.length}
                </span>
              </button>
              {isOpen ? <div className="space-y-1.5 px-2 pb-2">{list.map(render)}</div> : null}
            </div>
          );
        })}
      </div>
      )}
    </div>
  );
}

/** Mentor: blocos que ele ignorou nesta meta, recolhidos no fim, com como reativar. */
function IgnoredTasks({
  tasks,
  render,
  onRestoreAll,
}: {
  tasks: PlanTask[];
  render: (t: PlanTask) => React.ReactNode;
  onRestoreAll: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <CollapsibleSection
      icon={<Ban className="h-4 w-4 text-muted-foreground" />}
      title="Ignorados"
      info={`${tasks.length} ${tasks.length === 1 ? 'bloco' : 'blocos'} · fora da conta desta meta`}
      open={open}
      onToggle={() => setOpen((v) => !v)}
    >
      <div className="space-y-1.5 p-1.5">
        {tasks.map(render)}
        <Button size="xs" variant="outline" onClick={() => void onRestoreAll()}>
          Reativar todos
        </Button>
      </div>
    </CollapsibleSection>
  );
}

/**
 * Mentor: a ordem em que o aluno faz os blocos da meta. Arraste pela alça (ou
 * use as setas) para mudar; "Ordem automática" desfaz.
 */
function TaskOrderEditor({
  tasks,
  render,
  onReorder,
}: {
  tasks: PlanTask[];
  render: (t: PlanTask) => React.ReactNode;
  onReorder: (taskIds: string[]) => Promise<void>;
}) {
  const [order, setOrder] = useState<string[]>(() => tasks.map((t) => t.id));
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const key = tasks.map((t) => t.id).join(',');
  const [lastKey, setLastKey] = useState(key);
  if (key !== lastKey) {
    // A meta mudou no servidor (nova ordem, bloco novo): recomeça da ordem salva.
    setLastKey(key);
    setOrder(tasks.map((t) => t.id));
  }
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const list = order.map((id) => byId.get(id)).filter(Boolean) as PlanTask[];
  const manual = tasks.some((t) => t.manual_order !== null && t.manual_order !== undefined);

  const move = (from: number, to: number) => {
    if (to < 0 || to >= order.length || from === to) return;
    const next = [...order];
    const [id] = next.splice(from, 1);
    next.splice(to, 0, id);
    setOrder(next);
    void onReorder(next);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span>
          {manual ? 'Ordem escolhida por você.' : 'Ordem automática (intercalada).'} Arraste pela alça ou use as setas.
          A fila do aluno segue esta ordem.
        </span>
        {manual ? (
          <Button size="xs" variant="ghost" onClick={() => void onReorder([])}>
            Ordem automática
          </Button>
        ) : null}
      </div>
      <ol className="space-y-1.5">
        {list.map((t, i) => (
          <li
            key={t.id}
            draggable
            onDragStart={(e) => {
              setDragId(t.id);
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', t.id);
            }}
            onDragOver={(e) => {
              if (!dragId) return;
              e.preventDefault();
              setOverId(t.id);
            }}
            onDragLeave={() => setOverId((cur) => (cur === t.id ? null : cur))}
            onDrop={(e) => {
              e.preventDefault();
              const from = order.indexOf(dragId ?? '');
              setDragId(null);
              setOverId(null);
              if (from >= 0) move(from, i);
            }}
            onDragEnd={() => {
              setDragId(null);
              setOverId(null);
            }}
            className={cn(
              'flex items-center gap-1.5 rounded-md',
              dragId === t.id && 'opacity-50',
              overId === t.id && dragId !== t.id && 'ring-2 ring-primary/50',
            )}
          >
            <span className="w-6 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">{i + 1}</span>
            <span className="shrink-0 cursor-grab text-muted-foreground active:cursor-grabbing" aria-hidden="true" title="Arraste">
              <GripVertical className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">{render(t)}</div>
            <div className="flex shrink-0 flex-col">
              <button
                type="button"
                className="cursor-pointer rounded p-0.5 text-muted-foreground hover:bg-accent disabled:opacity-30"
                disabled={i === 0}
                onClick={() => move(i, i - 1)}
                aria-label={`Subir ${t.discipline_name ?? 'bloco'} (posição ${i + 1})`}
              >
                <ChevronUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                className="cursor-pointer rounded p-0.5 text-muted-foreground hover:bg-accent disabled:opacity-30"
                disabled={i === list.length - 1}
                onClick={() => move(i, i + 1)}
                aria-label={`Descer ${t.discipline_name ?? 'bloco'} (posição ${i + 1})`}
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

function CollapsibleSection({
  icon,
  title,
  info,
  open,
  onToggle,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  info: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-md border border-border bg-card">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full cursor-pointer items-center gap-2.5 rounded-md px-3 py-2.5 text-left hover:bg-accent"
      >
        {icon}
        <span className="text-sm font-semibold">{title}</span>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{info}</span>
        <span className="shrink-0 text-xs font-medium text-primary">{open ? 'Ocultar' : 'Ver lista'}</span>
      </button>
      {open ? <div className="border-t border-border py-1">{children}</div> : null}
    </div>
  );
}

/** Texto do botão do caderno: o título dado pelo mentor ou o site do link. */
function linkLabel(l: { title: string; url: string }): string {
  if (l.title && l.title !== l.url) return l.title;
  try {
    return `Abrir caderno · ${new URL(l.url).hostname.replace(/^www\./, '')}`;
  } catch {
    return 'Abrir caderno';
  }
}

/** Mais de 4 revisões pendentes: o card entra em destaque (definido pelo mentor). */
const REVIEW_ALERT = 5;

function ReviewsCard({
  reviews,
  stats,
  weekNumberOf,
  renderRow,
  renderExtra,
}: {
  reviews: PlanTask[];
  stats: Map<string, TaskStats>;
  weekNumberOf: (t: PlanTask) => number | undefined;
  renderRow: (t: PlanTask, weekNumber: number | undefined) => React.ReactNode;
  renderExtra?: (t: PlanTask) => React.ReactNode;
}) {
  const [showDone, setShowDone] = useState(false);
  if (reviews.length === 0) return null;
  const pendingReviews = reviews.filter((t) => !isTaskComplete(t, stats.get(t.id)));
  const done = reviews.filter((t) => isTaskComplete(t, stats.get(t.id)));
  const alert = pendingReviews.length >= REVIEW_ALERT;
  const byWeek = (a: PlanTask, b: PlanTask) => (weekNumberOf(a) ?? 0) - (weekNumberOf(b) ?? 0);

  return (
    <Card
      className={cn(
        alert && 'border-rose-400 dark:border-rose-800 bg-rose-50/40 dark:bg-rose-950/20',
      )}
    >
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-sm flex items-center gap-1.5">
            {alert ? <AlertTriangle className="h-4 w-4 text-rose-600" /> : null}
            Revisões
            <Badge variant={alert ? 'danger' : pendingReviews.length ? 'secondary' : 'success'}>
              {pendingReviews.length} {pendingReviews.length === 1 ? 'pendente' : 'pendentes'}
            </Badge>
          </CardTitle>
          {done.length > 0 ? (
            <Button size="xs" variant="ghost" onClick={() => setShowDone((v) => !v)}>
              {showDone ? 'Ocultar' : 'Ver'} {done.length} {done.length === 1 ? 'concluída' : 'concluídas'}
            </Button>
          ) : null}
        </div>
        {alert ? (
          <p className="text-xs text-rose-700 dark:text-rose-300">
            Revisões acumuladas! Faça os flashcards desses assuntos antes de seguir para novas questões.
          </p>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-2">
        {pendingReviews.length === 0 ? <p className="text-xs text-muted-foreground">Nenhuma revisão pendente.</p> : null}
        {[...pendingReviews].sort(byWeek).map((t) => (
          <React.Fragment key={t.id}>
            {renderRow(t, weekNumberOf(t))}
            {renderExtra?.(t)}
          </React.Fragment>
        ))}
        {showDone ? [...done].sort(byWeek).map((t) => renderRow(t, weekNumberOf(t))) : null}
      </CardContent>
    </Card>
  );
}

function EssayBox({ week, canWrite, onToggle }: { week: PlanWeek; canWrite: boolean; onToggle: (submitted: boolean) => void }) {
  if (!week.essay_topic) return null;
  const done = Boolean(week.essay_submitted_at);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2">
      <div className="flex items-start gap-2 min-w-0">
        <NotebookPen className="h-4 w-4 mt-0.5 shrink-0 text-muted-foreground" />
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">Redação da semana · {RANKING_POINTS_PER_ESSAY} pontos no ranking</p>
          <p className="text-sm font-medium">{week.essay_topic}</p>
        </div>
      </div>
      <label className="flex items-center gap-2 text-xs cursor-pointer">
        <Checkbox checked={done} disabled={!canWrite} onCheckedChange={(v) => onToggle(v === true)} />
        {done ? `Entregue em ${formatDateBr(week.essay_submitted_at!.slice(0, 10))}` : 'Marcar como entregue'}
      </label>
    </div>
  );
}

/** Sem `onOpen` (mentor), mostra só o aviso. */
type FlashcardHint = { today?: number; practice?: number; total?: number; onOpen?: () => void };

type TaskRowProps = {
  task: PlanTask;
  /** Bloco que o aluno já estudou antes: lembrar dos flashcards. */
  flashcardHint?: FlashcardHint;
  /** Mentor: bloco liberado, mas ainda na fila móvel do aluno. */
  queued?: boolean;
  topic: string;
  stats: TaskStats | undefined;
  sessions: {
    id: string;
    session_date: string;
    correct: number;
    wrong: number;
    blank: number;
    resolved: number;
    logged_by_mentor?: number;
    from_question_bank?: number;
    duration_minutes?: number | null;
  }[];
  replaces?: PlanTask;
  replacesTopic?: string;
  block?: PlanBlock;
  weekNumber?: number;
  isMentor: boolean;
  canWrite: boolean;
  onLog: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onDeleteSession: (id: string) => void;
  /** Abre a sessão já registrada para corrigir os números (questões, acertos, tempo). */
  onEditSession: (sessionId: string) => void;
  onRelease: (released: boolean) => void;
  /** Mentor: ignora o bloco nesta meta (ou reativa). */
  onIgnore: (ignored: boolean) => void;
  /** Abre as questões do banco para este bloco (só quando há questões aprovadas). */
  onQuestions?: () => void;
};

/** Situação da tarefa, usada na linha compacta e no pop-up. */
function taskState(task: PlanTask, stats: TaskStats | undefined, sessions: TaskRowProps['sessions']) {
  const done = stats?.done ?? 0;
  const ownDone = sessions.reduce((s, x) => s + x.resolved, 0);
  const counted = task.replaces_task_id ? ownDone : done;
  const complete = task.replaces_task_id ? false : isTaskComplete(task, stats);
  const progress = task.question_target > 0 ? Math.min(1, counted / task.question_target) : 0;
  const correct = task.replaces_task_id ? sessions.reduce((s, x) => s + x.correct, 0) : (stats?.correct ?? 0);
  return { counted, complete, progress, correct };
}

/** Uma tarefa em uma única linha. O clique abre o pop-up com as informações completas. */
function TaskRow(props: TaskRowProps) {
  const { task, topic, stats, sessions, block, weekNumber, isMentor } = props;
  const [open, setOpen] = useState(false);
  const { counted, complete, progress, correct } = taskState(task, stats, sessions);
  const topicText = task.title && block ? `${task.title} · ${block.topic}` : topic;
  const status = complete ? 'Concluída' : counted > 0 ? 'Em andamento' : 'Não iniciada';
  // Tarefa-base sem caderno não chega ao aluno (a não ser que ele já tenha lançado sessão nela).
  const noCaderno = isMentor && task.released && task.kind === 'base' && !hasQuestionSource(task) && sessions.length === 0;
  const hidden = isMentor && (!task.released || noCaderno || Boolean(task.ignored && !complete));
  const ignored = isMentor && Boolean(task.ignored) && !complete;
  const canIgnore = isMentor && task.kind === 'base' && counted === 0;
  // Fecha o pop-up antes de abrir outro diálogo (registrar sessão, editar).
  const closeThen = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };

  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`${task.discipline_name ?? 'Tarefa'}: ${topicText}. ${status}. ${counted} de ${task.question_target} questões${props.flashcardHint ? '. Estude os flashcards antes' : ''}`}
        className={cn(
          'flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-md border border-border bg-card px-3 py-2 text-left hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary',
          complete && 'border-emerald-300 dark:border-emerald-900',
          hidden && 'border-dashed bg-muted/40',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'h-3 w-3 shrink-0 rounded-full border-2',
            complete
              ? 'border-emerald-600 bg-emerald-600'
              : counted > 0
                ? 'border-primary'
                : 'border-muted-foreground/50',
          )}
        />
        {task.kind !== 'base' ? (
          <Badge variant="muted" className="shrink-0">{task.kind === 'review' ? 'Revisão' : 'Complemento'}</Badge>
        ) : block ? (
          <Badge variant="outline" className="hidden shrink-0 sm:inline-flex">Bloco {block.position}</Badge>
        ) : null}
        {weekNumber ? <Badge variant="warning" className="shrink-0">Meta {weekNumber}</Badge> : null}
        <span className="min-w-0 flex-1 truncate text-sm">
          {task.discipline_name ? <strong className="font-semibold">{task.discipline_name}</strong> : null}
          {task.discipline_name ? <span className="text-muted-foreground"> · </span> : null}
          <span className="text-muted-foreground">{topicText}</span>
        </span>
        {props.flashcardHint ? (
          <span className="flex shrink-0 items-center gap-1 text-[11px] text-primary" title="Antes das questões, estude os flashcards deste assunto">
            <Layers3 className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Flashcards antes</span>
          </span>
        ) : null}
        {isMentor ? (
          <span className="hidden w-20 shrink-0 text-right text-xs tabular-nums text-muted-foreground lg:inline">
            {counted > 0 ? `${pct(accuracy(correct, counted))} acerto` : '—'}
          </span>
        ) : null}
        {isMentor ? (
          <Badge variant={hidden ? 'muted' : props.queued ? 'outline' : 'success'} className="shrink-0">
            {ignored ? <Ban className="h-3 w-3 mr-0.5" aria-hidden="true" /> : null}
            {hidden && !ignored ? <EyeOff className="h-3 w-3 mr-0.5" aria-hidden="true" /> : null}
            {props.queued && !hidden ? <Lock className="h-3 w-3 mr-0.5" aria-hidden="true" /> : null}
            {ignored ? 'Ignorado' : noCaderno ? 'Sem caderno' : hidden ? 'Oculta' : props.queued ? 'Na fila' : 'Visível'}
          </Badge>
        ) : null}
        <Progress
          value={progress * 100}
          className="hidden h-1.5 w-24 shrink-0 md:block"
          indicatorClassName={complete ? 'bg-emerald-500' : undefined}
        />
        <span className="shrink-0 text-xs tabular-nums">
          <strong>{counted}</strong>
          <span className="text-muted-foreground">/{task.question_target}</span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>
      {props.onQuestions ? (
        <Button
          size="sm"
          variant="ghost"
          className="shrink-0 text-primary"
          title="Resolver as questões do banco deste bloco"
          aria-label={`Questões: ${topicText}`}
          onClick={props.onQuestions}
        >
          <FileQuestion className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Questões</span>
        </Button>
      ) : null}
      {canIgnore ? (
        <Button
          size="sm"
          variant="ghost"
          className={cn('shrink-0 text-muted-foreground', !ignored && 'hidden sm:inline-flex')}
          title={ignored ? 'Voltar a contar este bloco na meta' : 'Ignorar este bloco nesta meta (dá para reativar)'}
          aria-label={`${ignored ? 'Reativar' : 'Ignorar'}: ${topicText}`}
          onClick={() => props.onIgnore(!ignored)}
        >
          {ignored ? 'Reativar' : <Ban className="h-3.5 w-3.5" aria-hidden="true" />}
        </Button>
      ) : null}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-xl">
          <DialogTitle className="sr-only">{task.discipline_name ?? 'Tarefa'}</DialogTitle>
          <DialogDescription className="sr-only">Informações completas da tarefa</DialogDescription>
          <TaskCard
            {...props}
            onLog={closeThen(props.onLog)}
            onEdit={closeThen(props.onEdit)}
            onQuestions={props.onQuestions ? closeThen(props.onQuestions) : undefined}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Conteúdo completo da tarefa, mostrado no pop-up. */
function TaskCard({
  task,
  flashcardHint,
  topic,
  stats,
  sessions,
  replacesTopic,
  block,
  weekNumber,
  isMentor,
  canWrite,
  onLog,
  onEdit,
  onDelete,
  onDeleteSession,
  onEditSession,
  onRelease,
  onIgnore,
  onQuestions,
}: TaskRowProps) {
  // O mentor abre o pop-up para acompanhar: as sessões já aparecem abertas.
  const [showSessions, setShowSessions] = useState(isMentor);
  const [tecFrame, setTecFrame] = useState<{ src: string; url: string; label: string } | null>(null);
  const firstTec = task.links.find((l) => tecEmbedUrl(l.url));
  const tutorial = useTecTutorial(!isMentor && Boolean(firstTec));
  const openTec = (l: PlanTask['links'][number]) => {
    const embed = tecEmbedUrl(l.url);
    if (embed) setTecFrame({ src: embed, url: l.url, label: linkLabel(l) });
  };
  const { counted, complete, progress, correct } = taskState(task, stats, sessions);
  const ignored = Boolean(task.ignored) && !complete;
  const remaining = Math.max(0, task.question_target - counted);

  const topicText = task.title && block ? `${task.title} · ${block.topic}` : topic;

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {/* Cabeçalho: matéria e selos */}
      <div className="min-w-0 space-y-1">
        <div className="flex min-w-0 items-center gap-2 pr-6">
          <span className="text-base font-semibold">
            {task.discipline_name ?? (task.kind === 'review' ? 'Revisão' : 'Complemento')}
          </span>
          {complete ? (
            <Badge variant="success" className="shrink-0">
              <CheckCircle2 className="h-3 w-3 mr-0.5" /> Concluída
            </Badge>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {task.kind !== 'base' && task.discipline_name ? (
            <Badge variant="muted">{task.kind === 'review' ? 'Revisão' : 'Complemento'}</Badge>
          ) : null}
          {task.cycle ? <Badge variant="outline">Volta {task.cycle}</Badge> : null}
          {block && task.kind === 'base' ? <Badge variant="outline">Bloco {block.position}</Badge> : null}
          {weekNumber ? <Badge variant="warning">Meta {weekNumber}</Badge> : null}
        </div>
      </div>

      {/* Assunto */}
      <div className="min-w-0">
        <p className="break-words text-sm leading-snug">{topicText}</p>
        {block && needsArticleRange(block) ? (
          <p className="text-[11px] text-amber-700 dark:text-amber-400">Intervalo de artigos a definir pelo mentor.</p>
        ) : null}
        {replacesTopic ? (
          <p className="break-words text-[11px] text-muted-foreground">
            Substitui parte de: {replacesTopic} (conta lá, uma única vez)
          </p>
        ) : null}
        {task.instructions ? (
          <p className="mt-1 whitespace-pre-line break-words text-xs text-muted-foreground">{task.instructions}</p>
        ) : null}
      </div>

      {/* Bloco já estudado: flashcards antes das questões (automático; não altera as instruções do mentor) */}
      {flashcardHint ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/30 bg-accent/60 px-3 py-2 text-xs">
          <span className="flex min-w-0 items-center gap-1.5">
            <Layers3 className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span>
              {isMentor ? 'Aviso para o aluno: antes' : 'Antes'} das questões, estude seus flashcards deste assunto.
              {flashcardHint.total === 0 ? ' Você ainda não criou nenhum.' : ''}
              {flashcardHint.total && !flashcardHint.today ? ' Os de hoje já estão em dia ✓' : ''}
            </span>
          </span>
          {flashcardHint.onOpen && flashcardHint.total ? (
            <Button size="xs" variant="outline" className="border-primary/30 text-primary" onClick={flashcardHint.onOpen}>
              {flashcardHint.today
                ? `Fazer flashcards deste assunto (${flashcardHint.today})`
                : flashcardHint.practice
                  ? `Treinar de novo (${flashcardHint.practice})`
                  : 'Ver cards'}
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* Progresso */}
      <div className="space-y-1">
        <div className="flex items-baseline justify-between gap-2 text-xs">
          <span>
            <strong className="text-sm tabular-nums">{counted}</strong>
            <span className="text-muted-foreground"> / {task.question_target} questões</span>
          </span>
          <span className="shrink-0 text-muted-foreground">
            {remaining > 0 ? `faltam ${remaining}` : 'meta atingida'}
            {counted > 0 ? ` · ${pct(accuracy(correct, counted))}` : ''}
          </span>
        </div>
        <Progress value={progress * 100} className="h-1.5" indicatorClassName={complete ? 'bg-emerald-500' : undefined} />
        {complete && stats?.completedOn ? (
          <p className="text-[11px] text-emerald-700 dark:text-emerald-400">Concluída em {shortDate(stats.completedOn)}</p>
        ) : null}
      </div>

      {/* Primeira vez do aluno num bloco com caderno do TEC: mini tutorial do "Resolver aqui" */}
      {tutorial.open && firstTec ? (
        <TecTutorialCard
          onDismiss={tutorial.dismiss}
          onTry={() => { tutorial.dismiss(); openTec(firstTec); }}
        />
      ) : null}

      {/* Cadernos (os do TEC também abrem num quadro aqui dentro) */}
      {task.links.length > 0 ? (
        <div className="flex min-w-0 flex-col gap-1">
          {task.links.map((l) => {
            const embed = tecEmbedUrl(l.url);
            return (
              <div key={l.url} className="flex min-w-0 items-center gap-1.5">
                <a
                  href={l.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={l.url}
                  className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs hover:bg-accent"
                >
                  <ExternalLink className="h-3 w-3 shrink-0" />
                  <span className="truncate">{linkLabel(l)}</span>
                </a>
                {embed ? (
                  <Button
                    size="xs"
                    className={`shrink-0${tutorial.open && l === firstTec ? ' ring-2 ring-primary/40 ring-offset-1 ring-offset-background motion-safe:animate-pulse' : ''}`}
                    onClick={() => { if (tutorial.open) tutorial.dismiss(); openTec(l); }}
                  >
                    <MonitorPlay className="h-3 w-3" aria-hidden="true" /> Resolver aqui
                  </Button>
                ) : null}
              </div>
            );
          })}
          {firstTec && !isMentor && !tutorial.open ? (
            <button type="button" onClick={tutorial.show} className="self-end text-[11px] text-muted-foreground underline-offset-2 hover:underline">
              Como funciona o "Resolver aqui"?
            </button>
          ) : null}
        </div>
      ) : null}
      {tecFrame ? (
        <TecFrameDialog
          open
          onOpenChange={(v) => { if (!v) setTecFrame(null); }}
          src={tecFrame.src}
          external={tecFrame.url}
          title={`${task.discipline_name ?? tecFrame.label} · ${topicText}`}
          onLog={!isMentor && canWrite ? () => { setTecFrame(null); onLog(); } : undefined}
        />
      ) : null}

      {/* Ações */}
      {isMentor ? (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-3">
          {sessions.length > 0 ? (
            <Button size="xs" variant="ghost" onClick={() => setShowSessions((v) => !v)}>
              {showSessions ? 'Ocultar' : 'Ver'} {sessions.length} {sessions.length === 1 ? 'sessão' : 'sessões'}
            </Button>
          ) : (
            <span className="text-xs text-muted-foreground">Nenhuma sessão registrada ainda.</span>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-3">
          {onQuestions ? (
            <Button size="xs" onClick={onQuestions}>
              <FileQuestion className="h-3 w-3" aria-hidden="true" /> Resolver questões
            </Button>
          ) : null}
          {canWrite ? (
            <Button size="xs" variant={onQuestions ? 'outline' : 'default'} onClick={onLog}>
              <Plus className="h-3 w-3" /> Registrar sessão
            </Button>
          ) : null}
          {sessions.length > 0 ? (
            <Button size="xs" variant="ghost" onClick={() => setShowSessions((v) => !v)}>
              {sessions.length} {sessions.length === 1 ? 'sessão' : 'sessões'}
            </Button>
          ) : null}
        </div>
      )}

      {showSessions ? (
        <ul className="space-y-1 border-t border-border pt-2 text-xs">
          {sessions.map((s) => (
            <li key={s.id} className="flex items-start justify-between gap-2">
              <span className="min-w-0 break-words">
                {formatDateBr(s.session_date)}: {s.resolved} resolvidas · {s.correct} acertos · {s.wrong} erros
                {s.blank ? ` · ${s.blank} em branco` : ''}
                {s.duration_minutes ? ` · ${formatMinutes(s.duration_minutes)}` : ''}
                {s.logged_by_mentor ? (
                  <Badge variant="outline" className="ml-1.5">
                    lançada pelo mentor
                  </Badge>
                ) : null}
                {s.from_question_bank ? (
                  <Badge variant="outline" className="ml-1.5">
                    banco de questões
                  </Badge>
                ) : null}
              </span>
              {canWrite ? (
                <span className="flex shrink-0 items-center">
                  {s.from_question_bank ? null : (
                    <Button size="xs" variant="ghost" onClick={() => onEditSession(s.id)} aria-label="Editar sessão">
                      <Pencil className="h-3 w-3" />
                    </Button>
                  )}
                  <Button size="xs" variant="ghost" onClick={() => onDeleteSession(s.id)} aria-label="Apagar sessão">
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {isMentor ? (
        <div className="space-y-2 border-t border-border pt-3">
          <p className="text-xs font-semibold text-primary">Ações do mentor</p>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button size="sm" onClick={onEdit} aria-label="Editar tarefa">
              <Pencil className="h-3.5 w-3.5" /> Editar tarefa
            </Button>
            {onQuestions ? (
              <Button size="sm" variant="outline" onClick={onQuestions}>
                <FileQuestion className="h-3.5 w-3.5" aria-hidden="true" /> Resolver questões
              </Button>
            ) : null}
            {ignored ? null : (
              <label className="flex items-center gap-1.5 rounded-md border border-border px-2 py-1.5 text-xs cursor-pointer">
                <Checkbox checked={task.released} onCheckedChange={(v) => onRelease(v === true)} aria-label="Visível para o aluno" />
                Visível para o aluno
              </label>
            )}
            {task.kind === 'base' && counted === 0 ? (
              <Button size="sm" variant="outline" onClick={() => onIgnore(!ignored)}>
                <Ban className="h-3.5 w-3.5" aria-hidden="true" /> {ignored ? 'Reativar bloco' : 'Ignorar nesta meta'}
              </Button>
            ) : null}
            {task.kind !== 'base' && sessions.length === 0 ? (
              <Button size="sm" variant="ghost" onClick={onDelete} aria-label="Apagar atividade">
                <Trash2 className="h-3.5 w-3.5" /> Apagar
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              className="sm:ml-auto border-dashed border-amber-500 text-amber-800 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-950/40"
              onClick={onLog}
            >
              <Plus className="h-3.5 w-3.5" /> Lançar sessão pelo aluno
            </Button>
          </div>
          {ignored ? (
            <p className="text-[11px] text-muted-foreground">
              Bloco ignorado: o aluno não vê, ele não conta nesta meta e não segura a próxima.
            </p>
          ) : null}
          <p className="text-[11px] text-muted-foreground">Sessões lançadas aqui ficam marcadas como “lançada pelo mentor”.</p>
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------

function HistoryView({ detail, stats }: { detail: PlanDetail; stats: Map<string, TaskStats> }) {
  const history = useMemo(() => disciplineHistory(detail, stats), [detail, stats]);
  const weeks = [...detail.weeks].sort((a, b) => a.number - b.number);
  const [open, setOpen] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Metas</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-muted-foreground">
              <tr className="text-left">
                <th className="py-1 pr-2">Meta</th>
                <th className="py-1 pr-2">Período</th>
                <th className="py-1 pr-2">Questões-base</th>
                <th className="py-1 pr-2">Tarefas</th>
                <th className="py-1 pr-2">Aproveitamento</th>
                <th className="py-1">Redação</th>
              </tr>
            </thead>
            <tbody>
              {weeks.map((w) => {
                const s = summarizeWeek(w, detail.tasks, stats);
                return (
                  <tr key={w.id} className="border-t border-border">
                    <td className="py-1 pr-2 font-medium">M{w.number}</td>
                    <td className="py-1 pr-2">
                      {shortDate(w.start_date)}–{shortDate(w.end_date)}
                    </td>
                    <td className="py-1 pr-2">
                      {s.baseDone}/{s.baseTarget}
                    </td>
                    <td className="py-1 pr-2">
                      {s.completedBase}/{s.baseTasks.length}
                    </td>
                    <td className="py-1 pr-2">{pct(accuracy(s.correct, s.resolved))}</td>
                    <td className="py-1">{s.essaySubmitted ? 'Entregue' : w.essay_topic ? '—' : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Disciplinas</CardTitle>
          <p className="text-[11px] text-muted-foreground">
            Cobertura = blocos distintos concluídos na 1ª volta. Voltas = questões feitas sobre o previsto em cada volta.
          </p>
        </CardHeader>
        <CardContent className="space-y-2">
          {history.map((h) => (
            <div key={h.disciplineId} className="rounded-md border border-border">
              <button
                type="button"
                className="flex w-full flex-wrap items-center justify-between gap-2 px-3 py-2 text-left cursor-pointer"
                onClick={() => setOpen(open === h.disciplineId ? null : h.disciplineId)}
              >
                <span className="text-sm font-medium">{h.name}</span>
                <span className="flex flex-wrap gap-1.5 text-xs">
                  <Badge variant="outline">
                    Cobertura {h.firstCycleCovered}/{h.totalBlocks}
                  </Badge>
                  {h.cycles.map((c) => (
                    <Badge key={c.cycle} variant="muted">
                      V{c.cycle}: {c.done}/{c.target}
                    </Badge>
                  ))}
                  <Badge variant="secondary">{pct(accuracy(h.correct, h.resolved))}</Badge>
                </span>
              </button>
              {open === h.disciplineId ? (
                <table className="w-full border-t border-border text-xs">
                  <tbody>
                    {h.blocks.map((bp) => (
                      <tr key={bp.block.id} className="border-t border-border first:border-t-0">
                        <td className="px-3 py-1 w-8 text-muted-foreground">{bp.block.position}</td>
                        <td className="py-1 pr-2">
                          {bp.block.topic}
                          {bp.block.article_range ? ` (${bp.block.article_range})` : ''}
                        </td>
                        <td className="py-1 pr-2 whitespace-nowrap">
                          {bp.completedCycles.length > 0 ? `Concluído V${bp.completedCycles.sort().join(', V')}` : '—'}
                        </td>
                        <td className="py-1 pr-3 text-right whitespace-nowrap">
                          {bp.resolved > 0 ? `${bp.resolved} q · ${pct(accuracy(bp.correct, bp.resolved))}` : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------

function BlocksEditor({
  blocks,
  onSave,
}: {
  blocks: PlanBlock[];
  onSave: (id: string, patch: { topic: string; article_range: string | null }) => Promise<void>;
}) {
  const groups = useMemo(() => {
    const map = new Map<string, PlanBlock[]>();
    for (const b of blocks) map.set(b.discipline_name, [...(map.get(b.discipline_name) ?? []), b]);
    return [...map.entries()];
  }, [blocks]);

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">Blocos e intervalos de artigos</CardTitle>
        <p className="text-[11px] text-muted-foreground">
          Os assuntos vêm do plano de trabalho e não são um espelho certificado do edital: confira o edital e as
          retificações. Para usar só parte de uma lei, defina o intervalo de artigos. Vale só para este aluno.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {groups.map(([name, list]) => (
          <div key={name} className="space-y-1.5">
            <h4 className="text-xs font-semibold">{name}</h4>
            {list.map((b) => (
              <BlockRow key={b.id} block={b} onSave={onSave} />
            ))}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function BlockRow({
  block,
  onSave,
}: {
  block: PlanBlock;
  onSave: (id: string, patch: { topic: string; article_range: string | null }) => Promise<void>;
}) {
  const [topic, setTopic] = useState(block.topic);
  const [range, setRange] = useState(block.article_range ?? '');
  const dirty = topic !== block.topic || range !== (block.article_range ?? '');
  return (
    <div className="grid grid-cols-[1.5rem_1fr_10rem_auto] items-center gap-1.5">
      <span className="text-xs text-muted-foreground">{block.position}</span>
      <Input className="h-8 text-xs" value={topic} onChange={(e) => setTopic(e.target.value)} aria-label="Assunto" />
      <Input
        className={cn('h-8 text-xs', needsArticleRange(block) && !range && 'border-amber-400')}
        value={range}
        placeholder={/metade/i.test(block.topic) ? 'Ex.: arts. 1 a 60' : 'Artigos (opcional)'}
        onChange={(e) => setRange(e.target.value)}
        aria-label="Intervalo de artigos"
      />
      <Button
        size="xs"
        variant={dirty ? 'default' : 'ghost'}
        disabled={!dirty || !topic.trim()}
        onClick={() => void onSave(block.id, { topic: topic.trim(), article_range: range.trim() || null })}
      >
        Salvar
      </Button>
    </div>
  );
}
