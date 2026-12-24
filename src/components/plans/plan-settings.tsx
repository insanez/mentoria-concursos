// Mentor: como o plano do aluno funciona (blocos abertos, mistura, questões por bloco e intervalos de artigos).
// Fica na aba "Ajustes" da ficha do aluno.
import { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { MIX_MODE_LABELS, MIX_MODES, mixOf, needsArticleRange } from '@/lib/plan-calc';
import type { PlanBlock, PlanDetail } from '@/lib/plan-types';
import { plansApi } from '@/lib/plans-api';
import { cn } from '@/lib/utils';
import { PlanVolumeDialog } from './plan-volume-dialog';

const MIX_MODE_HINTS: Record<string, string> = {
  shuffle: 'Ordem sorteada, nunca passando dos blocos seguidos de cada matéria.',
  weekly_shuffle: 'Um sorteio diferente a cada meta, com o mesmo limite de blocos seguidos.',
  rotation: 'As matérias se alternam sempre na mesma ordem (A, B, C, A, B, C…); a matéria com mais blocos sobra no fim.',
  balanced: 'A matéria com mais blocos restantes vem a seguir, espalhada pela meta.',
  performance: 'Matérias com pior acerto até a meta anterior aparecem primeiro.',
};

export function PlanSettings({
  detail,
  onReload,
  lowAccuracyThreshold,
}: {
  detail: PlanDetail;
  onReload: () => Promise<void>;
  lowAccuracyThreshold: number;
}) {
  const [volumeOpen, setVolumeOpen] = useState(false);
  const [blocksOpen, setBlocksOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = detail.assignment.status === 'active';
  const mix = mixOf(detail);
  const missingRanges = detail.blocks.filter(needsArticleRange).length;

  const act = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      await onReload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Como o plano funciona</CardTitle>
          <CardDescription>
            {active ? 'O que muda aqui vale só para este aluno.' : 'Este plano está no histórico e não pode mais ser ajustado.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error ? <p className="text-xs text-rose-600">{error}</p> : null}
          <div className="space-y-1 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="open-blocks" className="font-medium">
                Blocos abertos por vez:
              </label>
              <select
                id="open-blocks"
                className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                value={String(detail.assignment.open_blocks ?? 0)}
                disabled={!active}
                onChange={(e) => void act(() => plansApi.setOpenBlocks(detail.assignment.id, Number(e.target.value)))}
              >
                {[2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
                <option value="0">Sem limite</option>
              </select>
            </div>
            <p className="text-muted-foreground">
              {detail.assignment.open_blocks > 0
                ? `Fila móvel: o aluno vê ${detail.assignment.open_blocks} blocos da meta; concluiu um, o próximo abre.`
                : 'O aluno vê todos os blocos liberados da meta.'}
            </p>
          </div>
          <div className="space-y-1 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="mix-mode" className="font-medium">
                Mistura das matérias:
              </label>
              <select
                id="mix-mode"
                className="h-8 max-w-full rounded-md border border-input bg-background px-2 text-xs"
                value={mix.mode}
                disabled={!active}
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
                  disabled={!active}
                  onClick={() => void act(() => plansApi.setMix(detail.assignment.id, mix.mode!, true))}
                >
                  Embaralhar de novo
                </Button>
              ) : null}
            </div>
            <p className="text-muted-foreground">
              {MIX_MODE_HINTS[mix.mode ?? 'balanced']} A ordem que você arrastar na meta vale por cima da mistura.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {active ? (
              <Button size="sm" variant="outline" onClick={() => setVolumeOpen(true)}>
                Questões por bloco
              </Button>
            ) : null}
            <Button size="sm" variant="outline" aria-expanded={blocksOpen} onClick={() => setBlocksOpen((v) => !v)}>
              Blocos e artigos
              {missingRanges > 0 ? <Badge variant="warning">{missingRanges}</Badge> : null}
              <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', blocksOpen && 'rotate-180')} />
            </Button>
          </div>
        </CardContent>
      </Card>

      {blocksOpen ? (
        <BlocksEditor blocks={detail.blocks} onSave={(id, patch) => act(() => plansApi.updateBlock(id, patch))} />
      ) : null}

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
    </>
  );
}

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
