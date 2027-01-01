import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, RotateCcw, Send } from 'lucide-react';
import { ManualTaskDialog } from '@/components/plans/plan-dialogs';
import { MockExamsCard } from '@/components/shared/mock-exams';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { isLocalDevMode } from '@/lib/api';
import { formatDateBr } from '@/lib/domain';
import { suggestReviews, type ReviewSuggestion } from '@/lib/mentor-tools';
import { useMentoria } from '@/lib/mentoria-context';
import {
  accuracy,
  blockNotebookLinks,
  computeTaskStats,
  disciplineHistory,
  formatMinutes,
  isTaskComplete,
  lowAccuracyBlocks,
  sessionMinutes,
  planTotals,
  studentVisibleWeeks,
  summarizeWeek,
} from '@/lib/plan-calc';
import { STUDY_KIND_LABEL } from '@/lib/plan-types';
import type { PlanBlock } from '@/lib/plan-types';
import { plansApi } from '@/lib/plans-api';
import { bankTotals } from '@/lib/rank';
import { useActivePlan } from '@/lib/use-active-plan';

const pct = (v: number | null) => (v === null ? '—' : `${Math.round(v * 100)}%`);

/** Questões sugeridas numa revisão enviada pelo Desempenho (o mentor pode mudar). */
const REVIEW_DEFAULT_QUESTIONS = 20;

interface ReviewTarget {
  block: PlanBlock;
  discipline: string;
  resolved: number;
  correct: number;
  /** Vindo das revisões sugeridas: questões e orientação já preenchidas. */
  questions?: number;
  instructions?: string;
}

/** Desempenho calculado a partir das sessões do plano semanal. */
export function PerformanceView({ isMentor }: { isMentor: boolean }) {
  const { activeStudentId, activeStudent, settings, planStudy } = useMentoria();
  const bank = useMemo(() => bankTotals(planStudy, activeStudentId), [planStudy, activeStudentId]);
  const { detail, loading, error, reload } = useActivePlan(isMentor ? activeStudentId : null, isMentor);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [reviewTarget, setReviewTarget] = useState<ReviewTarget | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sending, setSending] = useState<string | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);

  const data = useMemo(() => {
    if (!detail) return null;
    const stats = computeTaskStats(detail.tasks, detail.sessions);
    const history = disciplineHistory(detail, stats);
    const weeks = [...detail.weeks]
      .sort((a, b) => a.number - b.number)
      .filter((w) => w.start_date <= detail.today)
      .map((w) => summarizeWeek(w, detail.tasks, stats));
    const blocksById = new Map(detail.blocks.map((b) => [b.id, b]));
    const tasksById = new Map(detail.tasks.map((t) => [t.id, t]));
    const sessions = [...detail.sessions]
      .sort((a, b) => b.session_date.localeCompare(a.session_date) || b.created_at.localeCompare(a.created_at))
      .slice(0, 30)
      .map((s) => {
        const task = tasksById.get(s.task_id);
        const block = task?.block_id ? blocksById.get(task.block_id) : undefined;
        return {
          s,
          discipline: task?.discipline_name ?? (task?.kind === 'review' ? 'Revisão' : 'Complemento'),
          topic: task?.title ?? block?.topic ?? '',
        };
      });
    const tasksOfWeek = new Map<string, Set<string>>();
    const tasksOfDiscipline = new Map<string, Set<string>>();
    for (const t of detail.tasks) {
      tasksOfWeek.set(t.week_id, (tasksOfWeek.get(t.week_id) ?? new Set()).add(t.id));
      if (t.discipline_id) tasksOfDiscipline.set(t.discipline_id, (tasksOfDiscipline.get(t.discipline_id) ?? new Set()).add(t.id));
    }
    const minutes = {
      // Com o tempo das redações do plano.
      total: sessionMinutes(detail.sessions) + detail.weeks.reduce((n, w) => n + (w.essay_minutes ?? 0), 0),
      week: (id: string) =>
        sessionMinutes(detail.sessions, tasksOfWeek.get(id) ?? new Set()) + (detail.weeks.find((w) => w.id === id)?.essay_minutes ?? 0),
      discipline: (id: string) => sessionMinutes(detail.sessions, tasksOfDiscipline.get(id) ?? new Set()),
    };
    // Revisões pendentes por assunto (para não mandar outra sem querer).
    const weekNumber = new Map(detail.weeks.map((w) => [w.id, w.number]));
    const pendingReview = new Map<string, number>();
    for (const t of detail.tasks) {
      if (t.kind !== 'review' || !t.block_id || isTaskComplete(t, stats.get(t.id))) continue;
      const n = weekNumber.get(t.week_id) ?? 0;
      pendingReview.set(t.block_id, Math.min(pendingReview.get(t.block_id) ?? n, n));
    }
    // Meta atual do aluno = a última que ele já vê; a revisão cai nela por padrão.
    const visible = studentVisibleWeeks(detail.weeks, detail.tasks, detail.sessions);
    const firstWeek = [...detail.weeks].sort((a, b) => a.number - b.number)[0] ?? null;
    const studentWeek = visible[visible.length - 1] ?? firstWeek;
    return {
      pendingReview,
      studentWeek,
      visibleWeekIds: new Set(visible.map((w) => w.id)),
      minutes,
      totals: planTotals(detail, stats),
      history,
      weeks,
      sessions,
      low: lowAccuracyBlocks(history, settings.low_accuracy_threshold),
      suggestions: suggestReviews(detail, settings.low_accuracy_threshold, detail.today),
    };
  }, [detail, settings.low_accuracy_threshold]);

  const canSendReview = isMentor && detail?.assignment.status === 'active' && Boolean(data?.studentWeek);

  const reviewAction = (t: ReviewTarget) => {
    if (!canSendReview || !data) return null;
    const pendingIn = data.pendingReview.get(t.block.id);
    if (pendingIn !== undefined) {
      return (
        <span className="whitespace-nowrap text-[11px] text-amber-700 dark:text-amber-400">
          revisão pendente (M{pendingIn})
        </span>
      );
    }
    return (
      <Button
        size="xs"
        variant="outline"
        onClick={() => {
          setNotice(null);
          setReviewTarget(t);
        }}
        aria-label={`Enviar revisão de ${t.block.topic}`}
      >
        <RotateCcw className="h-3 w-3" /> Enviar revisão
      </Button>
    );
  };

  /** Envia as revisões sugeridas como estão (meta atual do aluno, caderno que ele usou no bloco). */
  const sendSuggestions = async (list: ReviewSuggestion[]) => {
    if (!detail || !data?.studentWeek || list.length === 0) return;
    setConfirmAll(false);
    setNotice(null);
    setSending(list.length === 1 ? list[0].block.id : 'all');
    let sent = 0;
    try {
      for (const sug of list) {
        await plansApi.createManualTask({
          week_id: data.studentWeek.id,
          kind: 'review',
          title: 'Revisão de questões',
          question_target: sug.questions,
          block_id: sug.block.id,
          links: blockNotebookLinks(detail.tasks, detail.sessions, sug.block.id),
          instructions: sug.instructions,
        });
        sent += 1;
      }
      setNotice(
        sent === 1
          ? `Revisão de “${list[0].block.topic}” enviada na meta ${data.studentWeek.number}.`
          : `${sent} revisões enviadas na meta ${data.studentWeek.number}.`,
      );
    } catch (e) {
      setNotice(`${sent > 0 ? `${sent} enviadas. ` : ''}Erro: ${e instanceof Error ? e.message : 'não foi possível enviar.'}`);
    } finally {
      setSending(null);
      await reload();
    }
  };

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold tracking-tight">{isMentor ? 'Desempenho' : 'Meu desempenho'}</h1>
        <p className="text-xs text-muted-foreground">
          {isMentor && activeStudent ? `${activeStudent.full_name} · ` : ''}Calculado com as sessões do plano semanal e as respostas no banco de questões.
        </p>
      </div>

      {error ? <p className="text-xs text-rose-600">{error}</p> : null}
      {notice ? <p className="text-xs text-emerald-700 dark:text-emerald-400">{notice}</p> : null}
      {loading ? <p className="text-sm text-muted-foreground">Carregando...</p> : null}
      {!loading && !detail ? (
        <p className="text-sm text-muted-foreground">Ainda não há plano semanal para mostrar desempenho.</p>
      ) : null}

      {!isLocalDevMode && (!isMentor || activeStudentId) ? (
        <MockExamsCard key={activeStudentId ?? 'eu'} isMentor={isMentor} studentId={isMentor ? (activeStudentId ?? undefined) : undefined} />
      ) : null}

      {data ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <Kpi label="Horas de estudo" value={data.minutes.total > 0 ? formatMinutes(data.minutes.total) : '—'} />
            <Kpi
              label="Questões resolvidas"
              value={(data.totals.resolved + bank.resolved).toLocaleString('pt-BR')}
              hint={bank.resolved > 0 ? `${bank.resolved.toLocaleString('pt-BR')} no banco de questões` : undefined}
            />
            <Kpi
              label="Aproveitamento"
              value={pct(accuracy(data.totals.correct + bank.correct, data.totals.resolved + bank.resolved))}
              hint={bank.resolved > 0 ? 'plano + banco de questões' : undefined}
            />
            <Kpi label="Tarefas-base concluídas" value={`${data.totals.completedTasks}/${data.totals.baseTasks}`} />
            <Kpi label="Redações entregues" value={`${data.totals.essaysDelivered}/${data.totals.essaysDue}`} />
          </div>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Por meta</CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-muted-foreground">
                  <tr className="text-left">
                    <th className="py-1 pr-2">Meta</th>
                    <th className="py-1 pr-2 w-1/3">Questões-base</th>
                    <th className="py-1 pr-2">Extras</th>
                    <th className="py-1 pr-2">Aproveitamento</th>
                    <th className="py-1 pr-2">Tempo</th>
                    <th className="py-1">Redação</th>
                  </tr>
                </thead>
                <tbody>
                  {data.weeks.map((w) => (
                    <tr key={w.week.id} className="border-t border-border">
                      <td className="py-1.5 pr-2 font-medium whitespace-nowrap">
                        M{w.week.number} · {formatDateBr(w.week.start_date).slice(0, 5)}
                      </td>
                      <td className="py-1.5 pr-2">
                        <div className="flex items-center gap-2">
                          <Progress value={w.progress * 100} className="h-1.5" />
                          <span className="whitespace-nowrap">
                            {w.baseDone}/{w.baseTarget}
                          </span>
                        </div>
                      </td>
                      <td className="py-1.5 pr-2">{w.manualDone || '—'}</td>
                      <td className="py-1.5 pr-2">{pct(accuracy(w.correct, w.resolved))}</td>
                      <td className="py-1.5 pr-2 whitespace-nowrap">
                        {data.minutes.week(w.week.id) ? formatMinutes(data.minutes.week(w.week.id)) : '—'}
                      </td>
                      <td className="py-1.5">{w.essaySubmitted ? 'Entregue' : w.week.essay_topic ? 'Pendente' : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Por disciplina</CardTitle>
              <p className="text-[11px] text-muted-foreground">
                Cobertura = blocos distintos concluídos na 1ª volta.
                {canSendReview ? ' Clique na disciplina para ver o acerto por assunto e enviar uma revisão.' : ''}
              </p>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-muted-foreground">
                  <tr className="text-left">
                    <th className="py-1 pr-2">Disciplina</th>
                    <th className="py-1 pr-2">Resolvidas</th>
                    <th className="py-1 pr-2">Aproveitamento</th>
                    <th className="py-1 pr-2">Tempo</th>
                    <th className="py-1">Cobertura</th>
                    {canSendReview ? <th className="py-1" /> : null}
                  </tr>
                </thead>
                <tbody>
                  {data.history.map((h) => {
                    const acc = accuracy(h.correct, h.resolved);
                    const open = expanded.has(h.disciplineId);
                    const studied = h.blocks.filter((b) => b.resolved > 0);
                    return (
                      <React.Fragment key={h.disciplineId}>
                      <tr className="border-t border-border">
                        <td className="py-1.5 pr-2 font-medium">
                          {canSendReview ? (
                            <button
                              type="button"
                              className="flex cursor-pointer items-center gap-1 text-left hover:text-primary"
                              aria-expanded={open}
                              onClick={() => toggle(h.disciplineId)}
                            >
                              {open ? (
                                <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              )}
                              {h.name}
                            </button>
                          ) : (
                            h.name
                          )}
                        </td>
                        <td className="py-1.5 pr-2">{h.resolved}</td>
                        <td className="py-1.5 pr-2">
                          {acc === null ? (
                            '—'
                          ) : (
                            <Badge variant={acc * 100 < settings.low_accuracy_threshold ? 'danger' : 'success'}>{pct(acc)}</Badge>
                          )}
                        </td>
                        <td className="py-1.5 pr-2 whitespace-nowrap">
                          {data.minutes.discipline(h.disciplineId) ? formatMinutes(data.minutes.discipline(h.disciplineId)) : '—'}
                        </td>
                        <td className="py-1.5">
                          {h.firstCycleCovered}/{h.totalBlocks}
                        </td>
                        {canSendReview ? <td className="py-1.5" /> : null}
                      </tr>
                      {open && studied.length === 0 ? (
                        <tr className="bg-muted/40">
                          <td colSpan={6} className="py-1.5 pl-6 text-muted-foreground">
                            Nenhum assunto desta disciplina com questões resolvidas ainda.
                          </td>
                        </tr>
                      ) : null}
                      {open
                        ? studied.map((b) => {
                            const bAcc = accuracy(b.correct, b.resolved);
                            return (
                              <tr key={b.block.id} className="border-t border-border/60 bg-muted/40">
                                <td className="py-1.5 pr-2 pl-6">{b.block.topic}</td>
                                <td className="py-1.5 pr-2">{b.resolved}</td>
                                <td className="py-1.5 pr-2">
                                  {bAcc === null ? (
                                    '—'
                                  ) : (
                                    <Badge variant={bAcc * 100 < settings.low_accuracy_threshold ? 'danger' : 'success'}>
                                      {pct(bAcc)}
                                    </Badge>
                                  )}
                                </td>
                                <td className="py-1.5 pr-2" />
                                <td className="py-1.5" />
                                <td className="py-1.5 text-right">
                                  {reviewAction({ block: b.block, discipline: h.name, resolved: b.resolved, correct: b.correct })}
                                </td>
                              </tr>
                            );
                          })
                        : null}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </CardContent>
          </Card>

          {canSendReview && data.suggestions.length > 0 ? (
            <Card>
              <CardHeader className="pb-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-sm">Revisões sugeridas</CardTitle>
                    <p className="text-xs text-muted-foreground">
                      Assuntos abaixo de {settings.low_accuracy_threshold}% sem revisão pendente. Vão na meta{' '}
                      {data.studentWeek?.number} com o caderno que o aluno usou no bloco.
                    </p>
                  </div>
                  {data.suggestions.length > 1 ? (
                    confirmAll ? (
                      <span className="flex items-center gap-1.5 text-xs">
                        Enviar {data.suggestions.length} revisões?
                        <Button size="xs" disabled={sending !== null} onClick={() => void sendSuggestions(data.suggestions)}>
                          Confirmar
                        </Button>
                        <Button size="xs" variant="ghost" onClick={() => setConfirmAll(false)}>
                          Cancelar
                        </Button>
                      </span>
                    ) : (
                      <Button size="xs" disabled={sending !== null} onClick={() => setConfirmAll(true)}>
                        <Send className="h-3 w-3" /> {sending === 'all' ? 'Enviando...' : `Enviar todas (${data.suggestions.length})`}
                      </Button>
                    )
                  ) : null}
                </div>
              </CardHeader>
              <CardContent>
                <ul className="space-y-1.5 text-xs">
                  {data.suggestions.map((sug) => (
                    <li key={sug.block.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span className="min-w-0">
                        <strong>{sug.discipline}</strong> · {sug.block.topic}
                        <span className="block text-[11px] text-muted-foreground">
                          {sug.resolved} q · {pct(accuracy(sug.correct, sug.resolved))} de acerto · revisão de {sug.questions} questões
                        </span>
                      </span>
                      <span className="flex gap-1.5">
                        <Button
                          size="xs"
                          disabled={sending !== null}
                          onClick={() => void sendSuggestions([sug])}
                          aria-label={`Enviar revisão sugerida de ${sug.block.topic}`}
                        >
                          <Send className="h-3 w-3" /> {sending === sug.block.id ? 'Enviando...' : 'Enviar'}
                        </Button>
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => {
                            setNotice(null);
                            setReviewTarget({ ...sug });
                          }}
                        >
                          Ajustar
                        </Button>
                      </span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}

          {data.low.length > 0 && !canSendReview ? (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Assuntos para reforçar (abaixo de {settings.low_accuracy_threshold}%)</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-1.5 text-xs">
                  {data.low.map((b) => (
                    <li key={b.block.id} className="flex items-center justify-between gap-2">
                      <span>
                        <strong>{b.discipline}</strong> · {b.block.topic}
                      </span>
                      <span className="flex items-center gap-2 whitespace-nowrap">
                        {b.resolved} q · {pct(accuracy(b.correct, b.resolved))}
                        {reviewAction(b)}
                      </span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Últimas sessões</CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              {data.sessions.length === 0 ? (
                <p className="text-xs text-muted-foreground">Nenhuma sessão registrada ainda.</p>
              ) : (
                <table className="w-full text-xs">
                  <thead className="text-muted-foreground">
                    <tr className="text-left">
                      <th className="py-1 pr-2">Data</th>
                      <th className="py-1 pr-2">Disciplina</th>
                      <th className="py-1 pr-2">Assunto</th>
                      <th className="py-1 pr-2 text-right">Resolvidas</th>
                      <th className="py-1 pr-2 text-right">Acertos</th>
                      <th className="py-1 pr-2 text-right">%</th>
                      <th className="py-1 text-right">Tempo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.sessions.map(({ s, discipline, topic }) => (
                      <tr key={s.id} className="border-t border-border">
                        <td className="py-1 pr-2 whitespace-nowrap">{formatDateBr(s.session_date)}</td>
                        <td className="py-1 pr-2">{discipline}</td>
                        <td className="py-1 pr-2">{topic}</td>
                        <td className="py-1 pr-2 text-right">{s.study_kind && s.study_kind !== 'questoes' ? STUDY_KIND_LABEL[s.study_kind] : s.resolved}</td>
                        <td className="py-1 pr-2 text-right">{s.correct}</td>
                        <td className="py-1 pr-2 text-right">{pct(accuracy(s.correct, s.resolved))}</td>
                        <td className="py-1 text-right whitespace-nowrap">
                          {s.duration_minutes ? formatMinutes(s.duration_minutes) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}

      {detail && data?.studentWeek ? (
        <ManualTaskDialog
          open={reviewTarget !== null}
          onOpenChange={(o) => {
            if (!o) setReviewTarget(null);
          }}
          week={data.studentWeek}
          weeks={detail.weeks}
          weekHint={(w) =>
            w.id === data.studentWeek?.id ? 'atual' : data.visibleWeekIds.has(w.id) ? '' : 'o aluno ainda não vê'
          }
          blocks={detail.blocks}
          baseTasks={[]}
          blockLabel={() => ''}
          heading={`Enviar revisão${activeStudent ? ` para ${activeStudent.full_name}` : ''}`}
          description={
            reviewTarget
              ? `${reviewTarget.discipline} · ${reviewTarget.block.topic} · acerto ${pct(
                  accuracy(reviewTarget.correct, reviewTarget.resolved),
                )} em ${reviewTarget.resolved} questões. O aluno recebe na hora, no card “Revisões” do plano.`
              : ''
          }
          submitLabel="Enviar revisão"
          initial={
            reviewTarget
              ? {
                  kind: 'review',
                  title: 'Revisão de questões',
                  question_target: reviewTarget.questions ?? REVIEW_DEFAULT_QUESTIONS,
                  instructions: reviewTarget.instructions ?? null,
                  block_id: reviewTarget.block.id,
                  // Mesmo caderno que o aluno usou no bloco.
                  links: blockNotebookLinks(detail.tasks, detail.sessions, reviewTarget.block.id),
                }
              : undefined
          }
          onSave={async (input, weekId) => {
            const target = detail.weeks.find((w) => w.id === weekId) ?? data.studentWeek!;
            await plansApi.createManualTask({ week_id: target.id, ...input });
            setNotice(`Revisão “${input.title}” enviada na meta ${target.number}.`);
            await reload();
          }}
        />
      ) : null}
    </div>
  );
}

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="text-2xl font-bold">{value}</p>
        {hint ? <p className="text-[11px] text-muted-foreground">{hint}</p> : null}
      </CardHeader>
    </Card>
  );
}
