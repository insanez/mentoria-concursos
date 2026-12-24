import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  accuracy,
  computeTaskStats,
  currentWeek,
  DEFAULT_RUN_BLOCKS,
  disciplineHistory,
  interleaveTasks,
  planRegeneration,
  mixOf,
} from '@/lib/plan-calc';
import { cn } from '@/lib/utils';
import type { PlanDetail, PlanTask } from '@/lib/plan-types';
import { selectClass } from './plan-form-utils';

/**
 * Ajuste de volume por matéria: questões por bloco, blocos por semana e
 * questões por semana andam juntos (semana = bloco × blocos). Mudar o tamanho
 * do bloco ou a quantidade de blocos muda o total da semana; mudar o total da
 * semana mantém o tamanho do bloco e refaz a quantidade de blocos.
 */
/** No celular a tabela vira um cartão por matéria: cada célula mostra o nome da coluna em cima. */
const MOBILE_CELL =
  'py-1.5 pr-2 max-sm:flex max-sm:flex-col max-sm:gap-0.5 max-sm:p-0 max-sm:before:text-[11px] max-sm:before:text-muted-foreground max-sm:before:content-[attr(data-label)]';

export function PlanVolumeDialog({
  open,
  onOpenChange,
  detail,
  onSave,
  lowAccuracyThreshold = 65,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  detail: PlanDetail;
  /** Alerta de aproveitamento (%) do mentor, para destacar matérias fracas. */
  lowAccuracyThreshold?: number;
  onSave: (
    fromWeek: number,
    perBlock: Record<string, number>,
    runBlocks: Record<string, number>,
    weeklyTarget: Record<string, number>,
  ) => Promise<void>;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [weekly, setWeekly] = useState<Record<string, string>>({});
  const [runs, setRuns] = useState<Record<string, number>>({});
  const [all, setAll] = useState('');
  const [fromWeek, setFromWeek] = useState(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setValues(Object.fromEntries(detail.disciplines.map((d) => [d.discipline_id, String(d.per_block)])));
    setWeekly(Object.fromEntries(detail.disciplines.map((d) => [d.discipline_id, String(d.weekly_target)])));
    setRuns(Object.fromEntries(detail.disciplines.map((d) => [d.discipline_id, d.run_blocks ?? DEFAULT_RUN_BLOCKS])));
    setAll('');
    setError(null);
    setFromWeek(currentWeek(detail.weeks, detail.today)?.number ?? 1);
  }, [open, detail]);

  const parsed = useMemo(
    () =>
      detail.disciplines.map((d) => {
        const n = Number(values[d.discipline_id]);
        const w = Number(weekly[d.discipline_id] ?? d.weekly_target);
        const validN = Number.isInteger(n) && n >= 1;
        const validW = Number.isInteger(w) && w >= 1;
        const weeklyTarget = validW ? w : d.weekly_target;
        return {
          ...d,
          weekly_target: weeklyTarget,
          per_block: validN ? Math.min(n, weeklyTarget) : Math.min(d.per_block, weeklyTarget),
          run_blocks: runs[d.discipline_id] ?? d.run_blocks,
          valid: validN && validW,
        };
      }),
    [detail.disciplines, values, weekly, runs],
  );

  const preview = useMemo(() => planRegeneration(detail, fromWeek, parsed), [detail, fromWeek, parsed]);
  const current = useMemo(() => planRegeneration(detail, fromWeek, detail.disciplines), [detail, fromWeek]);
  const lastWeek = Math.max(...detail.weeks.map((w) => w.number));

  // Desempenho do aluno em cada matéria, para decidir onde dar mais voltas.
  const performance = useMemo(() => {
    const hist = disciplineHistory(detail, computeTaskStats(detail.tasks, detail.sessions));
    return new Map(hist.map((h) => [h.disciplineId, { resolved: h.resolved, acc: accuracy(h.correct, h.resolved) }]));
  }, [detail]);

  const parsedById = new Map(parsed.map((p) => [p.discipline_id, p]));
  const blocksOf = (id: string) => {
    const p = parsedById.get(id);
    return p ? Math.max(1, Math.ceil(p.weekly_target / p.per_block)) : 1;
  };

  /** Questões por bloco: mantém os blocos da semana e o total da semana acompanha. */
  const setPerBlock = (disciplineId: string, raw: string) => {
    const blocks = blocksOf(disciplineId);
    setValues((v) => ({ ...v, [disciplineId]: raw }));
    const n = Number(raw);
    if (Number.isInteger(n) && n >= 1) setWeekly((w) => ({ ...w, [disciplineId]: String(n * blocks) }));
  };

  /** Blocos por semana: mantém o tamanho do bloco e o total da semana acompanha. */
  const setBlocksPerWeek = (disciplineId: string, raw: string) => {
    const n = Number(raw);
    const p = parsedById.get(disciplineId);
    if (!p || !Number.isInteger(n) || n < 1) return;
    setWeekly((w) => ({ ...w, [disciplineId]: String(p.per_block * n) }));
  };

  /**
   * Edital inteiro em cada meta: todos os assuntos de cada matéria, dividindo o total da semana entre
   * eles. O total só muda quando não divide (poucas questões para muitos assuntos).
   */
  const applyFullSyllabus = () => {
    const nextPerBlock: Record<string, string> = {};
    const nextWeekly: Record<string, string> = {};
    for (const p of parsed) {
      const topics = Math.max(1, detail.blocks.filter((b) => b.discipline_id === p.discipline_id).length);
      const perBlock = Math.ceil(p.weekly_target / topics);
      const total = Math.ceil(p.weekly_target / perBlock) === topics ? p.weekly_target : perBlock * topics;
      nextPerBlock[p.discipline_id] = String(perBlock);
      nextWeekly[p.discipline_id] = String(total);
    }
    setValues(nextPerBlock);
    setWeekly(nextWeekly);
  };

  const applyAll = () => {
    const raw = all.trim();
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1) {
      setValues(Object.fromEntries(detail.disciplines.map((d) => [d.discipline_id, raw])));
      return;
    }
    const blocks = new Map(detail.disciplines.map((d) => [d.discipline_id, blocksOf(d.discipline_id)]));
    setValues(Object.fromEntries(detail.disciplines.map((d) => [d.discipline_id, raw])));
    setWeekly(Object.fromEntries(detail.disciplines.map((d) => [d.discipline_id, String(n * (blocks.get(d.discipline_id) ?? 1))])));
  };
  const totalWeekly = parsed.reduce((s, p) => s + p.weekly_target, 0);
  const totalBefore = detail.disciplines.reduce((s, d) => s + d.weekly_target, 0);

  // Prévia da ordem na meta escolhida, com as novas questões por bloco e a intercalação.
  const order = useMemo(() => {
    const week = detail.weeks.find((w) => w.number === fromWeek);
    if (!week) return [];
    const removed = new Set(preview.deleteTaskIds);
    const resized = new Map(preview.resizes.map((r) => [r.task_id, r.question_target]));
    const kept = detail.tasks
      .filter((t) => t.week_id === week.id && t.kind === 'base' && !t.ignored && !removed.has(t.id))
      .map((t) => (resized.has(t.id) ? { ...t, question_target: resized.get(t.id)! } : t));
    const created = preview.creates
      .filter((c) => c.week_id === week.id)
      .map((c, i) => ({ ...c, id: `novo-${i}`, kind: 'base' }) as unknown as PlanTask);
    return interleaveTasks([...kept, ...created], undefined, mixOf({ ...detail, disciplines: parsed }));
  }, [detail, fromWeek, preview, parsed]);
  const short = (name: string | null) => (name ?? '?').split(/\s+/).filter((w) => w.length > 2)[0]?.slice(0, 5) ?? '?';

  const submit = async () => {
    if (parsed.some((p) => !p.valid)) {
      setError('Use números inteiros a partir de 1.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(
        fromWeek,
        Object.fromEntries(parsed.map((p) => [p.discipline_id, p.per_block])),
        Object.fromEntries(parsed.map((p) => [p.discipline_id, p.run_blocks ?? DEFAULT_RUN_BLOCKS])),
        Object.fromEntries(parsed.map((p) => [p.discipline_id, p.weekly_target])),
      );
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Ajustar questões por bloco</DialogTitle>
          <DialogDescription>
            Questões por semana = questões por bloco × blocos por semana. Ao mudar o bloco ou a quantidade de blocos, o
            total da semana acompanha; ao mudar o total da semana, o bloco fica e a quantidade de blocos muda. As voltas
            até a meta {lastWeek} são recalculadas na hora. Tarefas concluídas não mudam e as já começadas ficam com o tamanho novo do bloco; as demais, a
            partir da meta escolhida, são refeitas seguindo a sequência de blocos de onde o aluno parou.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor="vol-from">Reorganizar a partir da</Label>
            <select id="vol-from" className={selectClass} value={fromWeek} onChange={(e) => setFromWeek(Number(e.target.value))}>
              {[...detail.weeks]
                .sort((a, b) => a.number - b.number)
                .map((w) => (
                  <option key={w.id} value={w.number}>
                    Meta {w.number}
                  </option>
                ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="vol-all">Mesmo valor para todas</Label>
            <div className="flex gap-1.5">
              <Input id="vol-all" className="w-24" inputMode="numeric" value={all} onChange={(e) => setAll(e.target.value)} placeholder="Ex.: 30" />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!all.trim()}
                onClick={applyAll}
              >
                Aplicar
              </Button>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={applyFullSyllabus}
            title="Coloca todos os assuntos de todas as matérias em cada meta, dividindo as questões da semana entre eles"
          >
            Edital inteiro em cada meta
          </Button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs max-sm:block">
            <thead className="text-muted-foreground max-sm:hidden">
              <tr className="text-left">
                <th className="py-1 pr-2">Matéria</th>
                <th className="py-1 pr-2">Desempenho</th>
                <th className="py-1 pr-2">Por semana</th>
                <th className="py-1 pr-2">Questões por bloco</th>
                <th className="py-1 pr-2">Blocos/semana</th>
                <th className="py-1 pr-2">Blocos seguidos</th>
                <th className="py-1">Voltas até o fim (calculado)</th>
              </tr>
            </thead>
            <tbody className="max-sm:block">
              {parsed.map((d) => (
                <tr key={d.discipline_id} className="border-t border-border max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-3 max-sm:gap-y-2 max-sm:py-2.5">
                  <td className="py-1.5 pr-2 font-medium max-sm:col-span-2 max-sm:p-0 max-sm:text-sm">{d.discipline_name}</td>
                  <td className="py-1.5 pr-2 whitespace-nowrap max-sm:col-span-2 max-sm:-mt-1.5 max-sm:p-0">
                    {(() => {
                      const p = performance.get(d.discipline_id);
                      if (!p || p.resolved === 0 || p.acc === null) return <span className="text-muted-foreground">sem questões</span>;
                      const low = p.acc * 100 < lowAccuracyThreshold;
                      return (
                        <span className={cn(low ? 'font-semibold text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400')}>
                          {Math.round(p.acc * 100)}%
                          <span className="font-normal text-muted-foreground"> · {p.resolved} q.</span>
                        </span>
                      );
                    })()}
                  </td>
                  <td className={MOBILE_CELL} data-label="Por semana">
                    <Input
                      className="h-8 w-20 text-xs"
                      inputMode="numeric"
                      aria-label={`Questões por semana de ${d.discipline_name}`}
                      value={weekly[d.discipline_id] ?? ''}
                      onChange={(e) => setWeekly((w) => ({ ...w, [d.discipline_id]: e.target.value }))}
                    />
                  </td>
                  <td className={MOBILE_CELL} data-label="Questões por bloco">
                    <Input
                      className="h-8 w-20 text-xs"
                      inputMode="numeric"
                      aria-label={`Questões por bloco de ${d.discipline_name}`}
                      value={values[d.discipline_id] ?? ''}
                      onChange={(e) => setPerBlock(d.discipline_id, e.target.value)}
                    />
                  </td>
                  <td className={MOBILE_CELL} data-label="Blocos/semana">
                    <Input
                      className="h-8 w-16 text-xs"
                      type="number"
                      min={1}
                      aria-label={`Blocos por semana de ${d.discipline_name}`}
                      value={preview.blocksPerWeek[d.discipline_id] ?? ''}
                      onChange={(e) => setBlocksPerWeek(d.discipline_id, e.target.value)}
                    />
                  </td>
                  <td className={MOBILE_CELL} data-label="Blocos seguidos">
                    <select
                      className="h-8 rounded-md border border-input bg-background px-1.5 text-xs"
                      aria-label={`Blocos seguidos de ${d.discipline_name}`}
                      value={String(runs[d.discipline_id] ?? DEFAULT_RUN_BLOCKS)}
                      onChange={(e) => setRuns((r) => ({ ...r, [d.discipline_id]: Number(e.target.value) }))}
                    >
                      {[1, 2, 3, 4, 5].map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                      <option value="0">Auto (~60 q.)</option>
                    </select>
                  </td>
                  <td className={cn(MOBILE_CELL, 'max-sm:col-span-2')} data-label="Voltas até o fim">
                    {current.finalCycle[d.discipline_id] ?? '—'}
                    {preview.finalCycle[d.discipline_id] !== current.finalCycle[d.discipline_id]
                      ? ` → ${preview.finalCycle[d.discipline_id]}`
                      : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs">
          Total da semana: <span className="font-semibold">{totalWeekly} questões</span>
          {totalWeekly !== totalBefore ? <span className="text-muted-foreground"> (antes {totalBefore})</span> : null}
        </p>
        <div className="space-y-1">
          <p className="text-xs font-medium">Ordem na meta {fromWeek}</p>
          <div className="flex flex-wrap gap-1">
            {order.map((t, i) => (
              <span
                key={t.id}
                title={`${i + 1}. ${t.discipline_name ?? ''} · ${t.question_target} questões`}
                className="rounded border border-border bg-muted/40 px-1.5 py-0.5 text-[11px]"
              >
                {short(t.discipline_name)} {t.question_target}
              </span>
            ))}
          </div>
          <p className="text-[11px] text-muted-foreground">
            “Blocos seguidos” é quantos blocos da mesma matéria aparecem em sequência antes de passar para a próxima.
            Padrão: 2.
          </p>
        </div>
        <p className="text-[11px] text-muted-foreground">
          Serão refeitas {preview.deleteTaskIds.length} tarefas e criadas {preview.creates.length}.
          {preview.resizes.length > 0
            ? ` ${preview.resizes.length} bloco(s) que o aluno já começou passam a ter o tamanho novo.`
            : ''}{' '}
          Blocos já começados contam no número de blocos da meta. Links e instruções que você já colocou num bloco são
          levados para as novas tarefas do mesmo bloco.
        </p>
        {error ? <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p> : null}
        <DialogFooter>
          <Button type="button" onClick={() => void submit()} disabled={saving}>
            {saving ? 'Reorganizando...' : 'Reorganizar metas'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
