import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, FileText, MessageSquareText, Save, Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { isLocalDevMode } from '@/lib/api';
import { formatDateBr } from '@/lib/domain';
import { useMentoria } from '@/lib/mentoria-context';
import {
  accuracy,
  computeTaskStats,
  currentWeek,
  disciplineHistory,
  lowAccuracyBlocks,
  planTotals,
  summarizeWeek,
} from '@/lib/plan-calc';
import { bankTotals } from '@/lib/rank';
import { useActivePlan } from '@/lib/use-active-plan';
import { BulkActionsDialog } from './bulk-actions-dialog';
import { MentorInboxCard } from './mentor-inbox-card';
import { RankSettingsCard } from './rank-settings-card';
import { ReleaseBacklogCard } from './release-backlog-card';
import { StudyHoursCard } from './study-hours-card';
import { WeeklySummaryDialog } from './weekly-summary-dialog';

const pct = (v: number | null) => (v === null ? '—' : `${Math.round(v * 100)}%`);

export function MentorOverviewPage({
  onNavigateTab,
}: {
  onNavigateTab: (tab: 'edital' | 'plans' | 'performance') => void;
}) {
  const { activeStudent, activeStudentId, setActiveStudentId, settings, updateSettings, planStudy, students } = useMentoria();
  const [bulkOpen, setBulkOpen] = useState(false);
  const [summaryFor, setSummaryFor] = useState<string | null | undefined>(undefined);
  const [inboxKey, setInboxKey] = useState(0);
  const openStudent = (id: string, tab: 'plans' | 'performance') => {
    setActiveStudentId(id);
    onNavigateTab(tab);
  };
  const bank = useMemo(() => bankTotals(planStudy, activeStudentId), [planStudy, activeStudentId]);
  const { detail, loading, error } = useActivePlan(activeStudentId, true);

  const [guidance, setGuidance] = useState(settings.general_guidance);
  const [lowThreshold, setLowThreshold] = useState(String(settings.low_accuracy_threshold));
  const [saving, setSaving] = useState(false);
  const [savedFlag, setSavedFlag] = useState(false);

  useEffect(() => {
    setGuidance(settings.general_guidance);
    setLowThreshold(String(settings.low_accuracy_threshold));
  }, [settings]);

  const computed = useMemo(() => {
    if (!detail) return null;
    const stats = computeTaskStats(detail.tasks, detail.sessions);
    const week = currentWeek(detail.weeks, detail.today);
    const history = disciplineHistory(detail, stats);
    const blocksById = new Map(detail.blocks.map((b) => [b.id, b]));
    const tasksById = new Map(detail.tasks.map((t) => [t.id, t]));
    const notes = [...detail.sessions]
      .filter((s) => s.notes && s.notes.trim())
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 6)
      .map((s) => {
        const task = tasksById.get(s.task_id);
        const block = task?.block_id ? blocksById.get(task.block_id) : undefined;
        return { session: s, discipline: task?.discipline_name ?? task?.title ?? '', topic: block?.topic ?? task?.title ?? '' };
      });
    return {
      totals: planTotals(detail, stats),
      week: week ? summarizeWeek(week, detail.tasks, stats) : null,
      low: lowAccuracyBlocks(history, settings.low_accuracy_threshold),
      notes,
    };
  }, [detail, settings.low_accuracy_threshold]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedFlag(false);
    try {
      await updateSettings({
        general_guidance: guidance.trim(),
        low_accuracy_threshold: Math.min(100, Math.max(0, Number.parseInt(lowThreshold || '65', 10) || 65)),
      });
      setSavedFlag(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">Visão geral</h1>
          <p className="text-xs text-muted-foreground">
            {activeStudent ? `Acompanhamento de ${activeStudent.full_name}` : 'Cadastre ou selecione um aluno na barra lateral'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setSummaryFor(activeStudentId)} disabled={students.length === 0 || isLocalDevMode}>
            <FileText className="h-3.5 w-3.5" /> Resumo da semana
          </Button>
          <Button size="sm" variant="outline" onClick={() => setBulkOpen(true)} disabled={students.length === 0 || isLocalDevMode}>
            <Users className="h-3.5 w-3.5" /> Ações em vários alunos
          </Button>
          <Button size="sm" variant="outline" onClick={() => onNavigateTab('performance')}>
            Desempenho
          </Button>
          <Button size="sm" onClick={() => onNavigateTab('plans')}>
            Planos semanais
          </Button>
        </div>
      </div>

      {/* Sem Worker (npm run dev) não há fila: ela lê os planos no D1. */}
      {!isLocalDevMode ? (
        <MentorInboxCard
          refreshKey={inboxKey}
          onOpenPlan={(id) => openStudent(id, 'plans')}
          onOpenPerformance={(id) => openStudent(id, 'performance')}
          onOpenSummary={(id) => setSummaryFor(id)}
        />
      ) : null}

      {!isLocalDevMode ? <StudyHoursCard onOpenStudent={(id) => openStudent(id, 'performance')} /> : null}

      <ReleaseBacklogCard onOpenStudent={(id) => openStudent(id, 'plans')} onChanged={() => setInboxKey((k) => k + 1)} />

      <BulkActionsDialog open={bulkOpen} onOpenChange={setBulkOpen} />
      <WeeklySummaryDialog
        open={summaryFor !== undefined}
        onOpenChange={(o) => {
          if (!o) setSummaryFor(undefined);
        }}
        students={students}
        initialStudentId={summaryFor ?? null}
      />

      {error ? <p className="text-xs text-rose-600">{error}</p> : null}
      {loading ?<p className="text-sm text-muted-foreground">Carregando...</p> : null}

      {!loading && activeStudent && !detail ? (
        <Card>
          <CardContent className="py-4 text-sm text-muted-foreground">
            {activeStudent.full_name} ainda não tem plano semanal. Atribua um em “Planos semanais”.
          </CardContent>
        </Card>
      ) : null}

      {detail && computed ? (
        <>
          <p className="text-xs text-muted-foreground">
            Plano: <strong className="text-foreground">{detail.assignment.name}</strong>
            {detail.assignment.status === 'archived' ? ' (histórico)' : ''}
          </p>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Card>
              <CardHeader className="pb-1">
                <CardDescription>
                  {computed.week ? `Meta ${computed.week.week.number} (atual)` : 'Meta atual'}
                </CardDescription>
                <CardTitle className="text-2xl font-bold">{pct(computed.week?.progress ?? 0)}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1.5">
                <Progress value={(computed.week?.progress ?? 0) * 100} />
                <p className="text-[11px] text-muted-foreground">
                  {computed.week
                    ? `${computed.week.baseDone} de ${computed.week.baseTarget} questões · ${formatDateBr(computed.week.week.start_date)} a ${formatDateBr(computed.week.week.end_date)}`
                    : ''}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription>Plano até hoje</CardDescription>
                <CardTitle className="text-2xl font-bold">
                  {pct(computed.totals.targetToDate > 0 ? computed.totals.doneToDate / computed.totals.targetToDate : 0)}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-1.5">
                <Progress value={computed.totals.totalTarget > 0 ? (computed.totals.totalDone / computed.totals.totalTarget) * 100 : 0} />
                <p className="text-[11px] text-muted-foreground">
                  {computed.totals.totalDone.toLocaleString('pt-BR')} de {computed.totals.totalTarget.toLocaleString('pt-BR')} questões-base no plano todo
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription>Aproveitamento</CardDescription>
                <CardTitle className="text-2xl font-bold">
                  {pct(accuracy(computed.totals.correct + bank.correct, computed.totals.resolved + bank.resolved))}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-[11px] text-muted-foreground">
                  {(computed.totals.resolved + bank.resolved).toLocaleString('pt-BR')} questões resolvidas
                  {computed.totals.manualDone > 0 ? ` (${computed.totals.manualDone} em revisões/complementos)` : ''}
                  {bank.resolved > 0 ? ` · ${bank.resolved.toLocaleString('pt-BR')} no banco de questões` : ''}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription>Pendências e redações</CardDescription>
                <CardTitle className="text-2xl font-bold">{computed.totals.overdueTasks}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-[11px] text-muted-foreground">
                  tarefas atrasadas · {computed.totals.essaysDelivered}/{computed.totals.essaysDue} redações entregues
                </p>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                  Assuntos abaixo de {settings.low_accuracy_threshold}%
                </CardTitle>
              </CardHeader>
              <CardContent>
                {computed.low.length === 0 ? (
                  <p className="text-xs text-muted-foreground">Nenhum assunto abaixo do limite (mínimo de 20 questões).</p>
                ) : (
                  <ul className="space-y-1.5 text-xs">
                    {computed.low.slice(0, 8).map((b) => (
                      <li key={b.block.id} className="flex items-start justify-between gap-2">
                        <span>
                          <strong>{b.discipline}</strong> · {b.block.topic}
                        </span>
                        <Badge variant="danger">{pct(accuracy(b.correct, b.resolved))}</Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-1.5">
                  <MessageSquareText className="h-4 w-4" />
                  Observações recentes do aluno
                </CardTitle>
              </CardHeader>
              <CardContent>
                {computed.notes.length === 0 ? (
                  <p className="text-xs text-muted-foreground">Nenhuma observação nas sessões.</p>
                ) : (
                  <ul className="space-y-2 text-xs">
                    {computed.notes.map(({ session, discipline, topic }) => (
                      <li key={session.id}>
                        <p className="text-muted-foreground">
                          {formatDateBr(session.session_date)} · {discipline} · {topic}
                        </p>
                        <p>{session.notes}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      ) : null}

      {activeStudent ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Orientação geral</CardTitle>
            <CardDescription>O aluno vê este texto no topo do plano semanal.</CardDescription>
          </CardHeader>
          <CardContent>
            <form className="space-y-3" onSubmit={handleSaveSettings}>
              <Textarea rows={3} value={guidance} onChange={(e) => setGuidance(e.target.value)} aria-label="Orientação geral" />
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1 w-48">
                  <Label htmlFor="low-threshold">Alerta de aproveitamento abaixo de (%)</Label>
                  <Input id="low-threshold" inputMode="numeric" value={lowThreshold} onChange={(e) => setLowThreshold(e.target.value)} />
                </div>
                <Button type="submit" size="sm" disabled={saving}>
                  <Save className="h-3.5 w-3.5" />
                  {saving ? 'Salvando...' : 'Salvar'}
                </Button>
                {savedFlag ? <span className="text-xs text-emerald-600">Salvo.</span> : null}
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <RankSettingsCard />
    </div>
  );
}
