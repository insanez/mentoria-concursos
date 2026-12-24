import { useCallback, useEffect, useState } from 'react';
import { BookCopy, Download, Layers } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { isLocalDevMode } from '@/lib/api';
import { formatDateBr } from '@/lib/domain';
import { useMentoria } from '@/lib/mentoria-context';
import type { PlanTemplateSummary } from '@/lib/plan-types';
import { plansApi } from '@/lib/plans-api';
import { TemplateCadernosCard } from './template-cadernos-card';

/** Mentor: modelos de plano (importar e consultar). Atribuir a um aluno fica na ficha do aluno. */
export function TemplatesPage() {
  const { refreshData } = useMentoria();
  const [templates, setTemplates] = useState<PlanTemplateSummary[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [cadernosOf, setCadernosOf] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (isLocalDevMode) return;
    try {
      setTemplates((await plansApi.overview(null)).templates);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const importTemplates = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const r = await plansApi.importTemplates();
      // Modelo novo cria concurso e edital: recarrega os dados do app para o convite já mostrar o concurso.
      await Promise.all([load(), refreshData()]);
      const students =
        r.studentTasksAdded > 0 || r.studentBlocksAdded > 0
          ? ` Disciplinas novas levadas aos planos ativos dos alunos: ${r.studentTasksAdded} tarefas.`
          : '';
      setNotice(
        r.inserted > 0 || r.updated > 0
          ? `Modelos importados: ${r.templates} planos, ${r.weeks} metas, ${r.tasks} tarefas e ${r.essays} redações ` +
              `(${r.inserted} itens novos, ${r.updated} atualizados).${students}`
          : `Os modelos já estavam importados. Nada foi duplicado nem alterado.${students}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold flex items-center gap-2">
          <Layers className="h-5 w-5" /> Modelos de plano
        </h1>
        <p className="text-xs text-muted-foreground">
          Estudo reverso por questões: meta-base de 1.050 questões por semana (1.140 no PCPE, que soma Arquivologia do Escrivão), todas as disciplinas em toda meta. Para dar
          um plano a um aluno, abra a ficha dele em Alunos e use “Atribuir plano”.
        </p>
      </div>
      {isLocalDevMode ? (
        <p className="text-sm text-muted-foreground">
          Os planos semanais usam o banco D1. Rode <code>npm run cf:dev</code> para testá-los localmente.
        </p>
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
      {!isLocalDevMode ? (
        <Card>
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-sm">Modelos</CardTitle>
              <Button size="xs" variant="outline" disabled={busy} onClick={() => void importTemplates()}>
                <Download className="h-3 w-3" /> Importar modelos
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {templates && templates.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Nenhum modelo ainda. Clique em “Importar modelos” para carregar PCPE, PPPE, PMPE e PMAL.
              </p>
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2">
                {templates?.map((t) => (
                  <li key={t.id} className="rounded-md border border-border p-2.5 text-xs space-y-0.5">
                    <p className="text-sm font-medium">{t.name}</p>
                    <p className="text-muted-foreground">
                      {t.weeks} metas · {t.disciplines} disciplinas · {t.total_question_target.toLocaleString('pt-BR')} questões-base
                    </p>
                    <p className="text-muted-foreground">
                      {formatDateBr(t.start_date)} a {formatDateBr(t.end_date)}
                      {t.exam_date ? ` · prova ${formatDateBr(t.exam_date)}` : ''}
                    </p>
                    <Button size="xs" variant="outline" className="mt-1.5" onClick={() => setCadernosOf(t.id)}>
                      <BookCopy className="h-3 w-3" /> Cadernos do modelo
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {templates?.[0]?.source_status ? (
              <p className="text-[11px] text-amber-700 dark:text-amber-400">
                Versão de trabalho, não verificada integralmente contra o edital: {templates[0].source_status}
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
      {cadernosOf && !isLocalDevMode ? <TemplateCadernosCard templateId={cadernosOf} onClose={() => setCadernosOf(null)} /> : null}
    </div>
  );
}
