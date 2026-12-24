import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { PlanAssignment, PlanTemplateSummary } from '@/lib/plan-types';
import { plansApi } from '@/lib/plans-api';
import { selectClass } from './plan-form-utils';

/** Mentor: atribui (ou troca) o plano semanal de um aluno a partir de um modelo. */
export function AssignPlanDialog({
  open,
  onOpenChange,
  student,
  onAssigned,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  student: { id: string; full_name: string };
  onAssigned: (message: string) => void;
}) {
  const [templates, setTemplates] = useState<PlanTemplateSummary[] | null>(null);
  const [active, setActive] = useState<PlanAssignment | null>(null);
  const [templateId, setTemplateId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setError(null);
    plansApi
      .overview(student.id)
      .then((ov) => {
        if (cancelled) return;
        setTemplates(ov.templates);
        setActive(ov.assignments.find((a) => a.status === 'active') ?? null);
        setTemplateId((cur) => cur || ov.templates[0]?.id || '');
      })
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : String(err)));
    return () => {
      cancelled = true;
    };
  }, [open, student.id]);

  const assign = async () => {
    setBusy(true);
    setError(null);
    try {
      await plansApi.assign(student.id, templateId);
      onAssigned(`Plano atribuído a ${student.full_name}.`);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{active ? 'Trocar plano' : 'Atribuir plano'}</DialogTitle>
          <DialogDescription>
            {active
              ? `${student.full_name} está no plano “${active.name}”. Ele vai para o histórico (nada é apagado).`
              : `Escolha o modelo para ${student.full_name}.`}
          </DialogDescription>
        </DialogHeader>
        {templates && templates.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum modelo ainda. Importe em Conteúdo, “Modelos de plano”.</p>
        ) : (
          <div className="space-y-1">
            <label htmlFor="assign-template" className="text-xs font-medium">
              Modelo
            </label>
            <select id="assign-template" className={selectClass} value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
              {templates?.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        )}
        {error ? <p className="text-xs text-rose-600">{error}</p> : null}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button disabled={busy || !templateId} onClick={() => void assign()}>
            {active ? 'Trocar plano' : 'Atribuir plano'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
