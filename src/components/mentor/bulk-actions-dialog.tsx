// Ações em vários alunos: o mentor marca os alunos e aplica a mesma mudança a todos (fila de blocos
// abertos, modo de mistura, orientação geral, limite de alerta de acerto ou troca de plano).
// Usa as mesmas operações da ficha do aluno, uma por aluno, então valem as mesmas regras do Worker.
import { useEffect, useMemo, useState } from 'react';
import { Users } from 'lucide-react';
import { selectClass } from '@/components/plans/plan-form-utils';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { rpcCall } from '@/lib/api';
import { useMentoria } from '@/lib/mentoria-context';
import { DEFAULT_MIX_MODE, MIX_MODES, MIX_MODE_LABELS, type MixMode } from '@/lib/plan-calc';
import type { PlanAssignment, PlanTemplateSummary } from '@/lib/plan-types';
import { plansApi } from '@/lib/plans-api';

type Action = 'open_blocks' | 'mix' | 'guidance' | 'threshold' | 'assign';

const ACTIONS: { id: Action; label: string }[] = [
  { id: 'open_blocks', label: 'Blocos abertos por vez (fila)' },
  { id: 'mix', label: 'Mistura das matérias' },
  { id: 'guidance', label: 'Orientação geral' },
  { id: 'threshold', label: 'Alerta de acerto abaixo de (%)' },
  { id: 'assign', label: 'Trocar plano (novo modelo)' },
];

/** Ações que mexem no plano ativo: só alunos com plano. */
const NEEDS_PLAN: Action[] = ['open_blocks', 'mix'];

export function BulkActionsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { students, refreshData } = useMentoria();
  const [assignments, setAssignments] = useState<PlanAssignment[]>([]);
  const [templates, setTemplates] = useState<PlanTemplateSummary[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [action, setAction] = useState<Action>('open_blocks');
  const [openBlocks, setOpenBlocks] = useState('3');
  const [mix, setMix] = useState<MixMode>(DEFAULT_MIX_MODE);
  const [guidance, setGuidance] = useState('');
  const [threshold, setThreshold] = useState('65');
  const [templateId, setTemplateId] = useState('');
  const [confirmAssign, setConfirmAssign] = useState(false);
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<{ ok: number; failed: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelected(new Set());
    setReport(null);
    setError(null);
    setConfirmAssign(false);
    plansApi
      .overview(null)
      .then((o) => {
        setAssignments(o.assignments.filter((a) => a.status === 'active'));
        setTemplates(o.templates);
        setTemplateId((cur) => cur || o.templates[0]?.id || '');
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Não foi possível carregar os planos.'));
  }, [open]);

  const activeOf = useMemo(() => new Map(assignments.map((a) => [a.student_id, a])), [assignments]);
  const eligible = students.filter((s) => !NEEDS_PLAN.includes(action) || activeOf.has(s.id));
  const chosen = eligible.filter((s) => selected.has(s.id));
  const allChosen = eligible.length > 0 && chosen.length === eligible.length;

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const validate = (): string | null => {
    if (chosen.length === 0) return 'Marque pelo menos um aluno.';
    if (action === 'open_blocks') {
      const n = Number(openBlocks);
      if (!Number.isInteger(n) || n < 0 || n > 20) return 'Use de 0 a 20 blocos (0 = sem limite).';
    }
    if (action === 'threshold') {
      const n = Number(threshold);
      if (!Number.isInteger(n) || n < 0 || n > 100) return 'Use um número de 0 a 100.';
    }
    if (action === 'assign' && !templateId) return 'Escolha o modelo.';
    return null;
  };

  const runOne = async (studentId: string) => {
    const a = activeOf.get(studentId);
    switch (action) {
      case 'open_blocks':
        return plansApi.setOpenBlocks(a!.id, Number(openBlocks));
      case 'mix':
        return plansApi.setMix(a!.id, mix, false);
      case 'guidance':
        return rpcCall<void>('updateStudentPlan', studentId, { general_guidance: guidance.trim() });
      case 'threshold':
        return rpcCall<void>('updateStudentPlan', studentId, { low_accuracy_threshold: Number(threshold) });
      case 'assign':
        await plansApi.assign(studentId, templateId);
    }
  };

  const apply = async () => {
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    if (action === 'assign' && !confirmAssign) {
      setConfirmAssign(true);
      return;
    }
    setRunning(true);
    setError(null);
    setReport(null);
    let ok = 0;
    const failed: string[] = [];
    for (const s of chosen) {
      try {
        await runOne(s.id);
        ok += 1;
      } catch (e) {
        failed.push(`${s.full_name}: ${e instanceof Error ? e.message : 'erro'}`);
      }
    }
    setReport({ ok, failed });
    setConfirmAssign(false);
    setRunning(false);
    await refreshData().catch(() => undefined);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Users className="h-4 w-4" /> Ações em vários alunos
          </DialogTitle>
          <DialogDescription>Marque os alunos e aplique a mesma mudança a todos de uma vez.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="bulk-action">O que mudar</Label>
            <select
              id="bulk-action"
              className={selectClass}
              value={action}
              onChange={(e) => {
                setAction(e.target.value as Action);
                setConfirmAssign(false);
                setReport(null);
              }}
            >
              {ACTIONS.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </div>

          {action === 'open_blocks' ? (
            <div className="space-y-1">
              <Label htmlFor="bulk-open">Blocos abertos por vez (0 = sem limite)</Label>
              <Input id="bulk-open" inputMode="numeric" value={openBlocks} onChange={(e) => setOpenBlocks(e.target.value)} />
            </div>
          ) : null}
          {action === 'mix' ? (
            <div className="space-y-1">
              <Label htmlFor="bulk-mix">Mistura</Label>
              <select id="bulk-mix" className={selectClass} value={mix} onChange={(e) => setMix(e.target.value as MixMode)}>
                {MIX_MODES.map((m) => (
                  <option key={m} value={m}>
                    {MIX_MODE_LABELS[m]}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          {action === 'guidance' ? (
            <div className="space-y-1">
              <Label htmlFor="bulk-guidance">Orientação geral (substitui a de cada aluno marcado)</Label>
              <Textarea id="bulk-guidance" rows={3} value={guidance} onChange={(e) => setGuidance(e.target.value)} />
            </div>
          ) : null}
          {action === 'threshold' ? (
            <div className="space-y-1">
              <Label htmlFor="bulk-threshold">Alerta de acerto abaixo de (%)</Label>
              <Input id="bulk-threshold" inputMode="numeric" value={threshold} onChange={(e) => setThreshold(e.target.value)} />
            </div>
          ) : null}
          {action === 'assign' ? (
            <div className="space-y-1">
              <Label htmlFor="bulk-template">Novo modelo</Label>
              <select id="bulk-template" className={selectClass} value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-amber-700 dark:text-amber-400">
                O plano ativo de cada aluno marcado vai para o histórico e ele começa o novo do zero. Nada é apagado.
              </p>
            </div>
          ) : null}

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <Label>Alunos ({chosen.length} de {eligible.length})</Label>
              <button
                type="button"
                className="text-xs underline"
                onClick={() => setSelected(allChosen ? new Set() : new Set(eligible.map((s) => s.id)))}
              >
                {allChosen ? 'Desmarcar todos' : 'Marcar todos'}
              </button>
            </div>
            <ul className="max-h-56 space-y-1 overflow-y-auto rounded-md border border-border p-2">
              {eligible.length === 0 ? (
                <li className="text-xs text-muted-foreground">Nenhum aluno com plano ativo.</li>
              ) : null}
              {eligible.map((s) => (
                <li key={s.id}>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox checked={selected.has(s.id)} onCheckedChange={() => toggle(s.id)} />
                    <span className="min-w-0 flex-1 truncate">{s.full_name}</span>
                    <span className="text-[11px] text-muted-foreground">{activeOf.get(s.id)?.name ?? 'sem plano'}</span>
                  </label>
                </li>
              ))}
            </ul>
          </div>

          {error ? <p className="text-xs text-rose-600">{error}</p> : null}
          {confirmAssign ? (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              Confirme: trocar o plano de {chosen.length === 1 ? '1 aluno' : `${chosen.length} alunos`}. Clique de novo em Aplicar.
            </p>
          ) : null}
          {report ? (
            <div className="text-xs">
              <p className="text-emerald-700 dark:text-emerald-400">
                Aplicado em {report.ok === 1 ? '1 aluno' : `${report.ok} alunos`}.
              </p>
              {report.failed.map((f) => (
                <p key={f} className="text-rose-600">
                  {f}
                </p>
              ))}
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Fechar
          </Button>
          <Button disabled={running} onClick={() => void apply()}>
            {running ? 'Aplicando...' : confirmAssign ? 'Aplicar (confirmar)' : 'Aplicar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
