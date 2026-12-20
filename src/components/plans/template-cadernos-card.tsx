// "Cadernos do modelo": o mentor guarda o caderno de cada bloco do modelo uma vez e todo aluno novo
// já recebe o plano com eles. Dá para levar aos planos ativos que ainda estão sem caderno no bloco.
import { useCallback, useEffect, useState } from 'react';
import { BookCopy, Download, Pencil } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { mentorToolsApi, type TemplateCadernos } from '@/lib/mentor-tools-api';
import { linksToText, textToLinks } from './plan-form-utils';

type Block = TemplateCadernos['disciplines'][number]['blocks'][number];

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function TemplateCadernosCard({ templateId, onClose }: { templateId: string; onClose: () => void }) {
  const [data, setData] = useState<TemplateCadernos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ block: Block; discipline: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await mentorToolsApi.templateCadernos(templateId));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível carregar os cadernos.');
    }
  }, [templateId]);
  useEffect(() => {
    setData(null);
    setNotice(null);
    void load();
  }, [load]);

  const pull = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const r = await mentorToolsApi.pullTemplateCadernos(templateId);
      setNotice(
        r.filled > 0
          ? `${plural(r.filled, 'bloco recebeu', 'blocos receberam')} o caderno que você já usa nos planos dos alunos.`
          : 'Nenhum bloco novo: os blocos sem caderno no modelo também estão sem caderno nos planos.',
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível puxar os cadernos.');
    } finally {
      setBusy(false);
    }
  };

  const blocks = data?.disciplines.flatMap((d) => d.blocks) ?? [];
  const withCaderno = blocks.filter((b) => b.links.length > 0).length;

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="text-sm flex items-center gap-1.5">
              <BookCopy className="h-4 w-4" /> Cadernos do modelo{data ? `: ${data.name}` : ''}
            </CardTitle>
            <CardDescription>
              O caderno de cada bloco fica guardado aqui. Todo aluno que receber este modelo já ganha o plano com eles.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button size="xs" variant="outline" disabled={busy} onClick={() => void pull()}>
              <Download className="h-3 w-3" /> Puxar dos planos dos alunos
            </Button>
            <Button size="xs" variant="ghost" onClick={onClose}>
              Fechar
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-2">
        {error ? <p className="text-xs text-rose-600">{error}</p> : null}
        {notice ? <p className="text-xs text-emerald-700 dark:text-emerald-400">{notice}</p> : null}
        {!data && !error ? <p className="text-xs text-muted-foreground">Carregando...</p> : null}
        {data ? (
          <p className="text-xs text-muted-foreground">
            {withCaderno} de {blocks.length} blocos com caderno · {plural(data.active_plans, 'aluno ativo', 'alunos ativos')} neste modelo
          </p>
        ) : null}
        {data?.disciplines.map((d) => {
          const done = d.blocks.filter((b) => b.links.length > 0).length;
          return (
            <details key={d.id} className="rounded-md border border-border">
              <summary className="flex cursor-pointer select-none items-center justify-between gap-2 px-3 py-2 text-sm">
                <span className="font-medium">{d.name}</span>
                <Badge variant={done === d.blocks.length ? 'success' : done === 0 ? 'outline' : 'warning'}>
                  {done}/{d.blocks.length}
                </Badge>
              </summary>
              <ul className="divide-y divide-border border-t border-border">
                {d.blocks.map((b) => (
                  <li key={b.id} className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs">
                    <span className="min-w-0">
                      <span className="block truncate" title={b.topic}>
                        {b.topic}
                      </span>
                      <span className="block text-[11px] text-muted-foreground">
                        {b.links.length > 0 ? plural(b.links.length, 'caderno', 'cadernos') : 'Sem caderno no modelo'}
                        {b.plans_missing > 0 ? ` · ${plural(b.plans_missing, 'aluno sem caderno', 'alunos sem caderno')} neste bloco` : ''}
                      </span>
                    </span>
                    <Button
                      size="xs"
                      variant="outline"
                      aria-label={`Editar caderno de ${b.topic}`}
                      onClick={() => setEditing({ block: b, discipline: d.name })}
                    >
                      <Pencil className="h-3 w-3" /> Editar
                    </Button>
                  </li>
                ))}
              </ul>
            </details>
          );
        })}
      </CardContent>
      <BlockLinksDialog
        target={editing}
        onClose={() => setEditing(null)}
        onSaved={async (msg) => {
          setNotice(msg);
          await load();
        }}
      />
    </Card>
  );
}

function BlockLinksDialog({
  target,
  onClose,
  onSaved,
}: {
  target: { block: Block; discipline: string } | null;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const [text, setText] = useState('');
  const [apply, setApply] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    setText(linksToText(target.block.links));
    setApply(true);
    setError(null);
  }, [target]);

  const save = async () => {
    if (!target) return;
    const links = textToLinks(text);
    if (text.trim() && links.length === 0) {
      setError('Nenhum link válido. Use uma linha por caderno: Título | https://...');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const r = await mentorToolsApi.setTemplateBlockLinks(target.block.id, links, apply && links.length > 0);
      await onSaved(
        links.length === 0
          ? `Caderno de “${target.block.topic}” tirado do modelo. Os planos dos alunos ficam como estão.`
          : `Caderno de “${target.block.topic}” salvo no modelo.${r.filled > 0 ? ` ${plural(r.filled, 'tarefa de aluno recebeu', 'tarefas de alunos receberam')} o caderno.` : ''}`,
      );
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={target !== null} onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Caderno do bloco no modelo</DialogTitle>
          <DialogDescription>
            {target ? `${target.discipline} · ${target.block.topic}` : ''}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="tc-links">Links (um por linha: Título | https://...)</Label>
            <Textarea id="tc-links" rows={4} value={text} onChange={(e) => setText(e.target.value)} />
          </div>
          <label className="flex items-start gap-2 text-xs">
            <Checkbox checked={apply} onCheckedChange={(v) => setApply(v === true)} className="mt-0.5" />
            <span>
              Pôr também nos alunos que já têm este modelo e estão sem caderno neste bloco
              {target && target.block.plans_missing > 0 ? ` (${plural(target.block.plans_missing, 'aluno', 'alunos')})` : ''}.
              Caderno que você já escolheu para um aluno não muda.
            </span>
          </label>
          {error ? <p className="text-xs text-rose-600">{error}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={saving} onClick={() => void save()}>
            {saving ? 'Salvando...' : 'Salvar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
