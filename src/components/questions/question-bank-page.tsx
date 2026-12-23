import { useEffect, useRef } from 'react';
import { ArrowLeft, FileQuestion } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { isLocalDevMode } from '@/lib/api';
import { useMentoria } from '@/lib/mentoria-context';
import type { QuestionFilter } from '@/lib/question-types';
import { SolveView } from './solve-view';

/** Aluno: só a tela Resolver, com as questões do concurso do plano dele. */
export function StudentQuestionsPage({
  filter,
  onFilterChange,
  onBack,
}: {
  filter: QuestionFilter;
  onFilterChange: (f: QuestionFilter) => void;
  /** Volta ao plano (quando o aluno chega pelo bloco, sem a aba Questões no menu). */
  onBack?: () => void;
}) {
  // Ao sair, recarrega os números do aluno (total de questões, rank e dias seguidos contam o banco).
  const { refreshData } = useMentoria();
  const refresh = useRef(refreshData);
  useEffect(() => {
    refresh.current = refreshData;
  }, [refreshData]);
  useEffect(() => () => void refresh.current(), []);
  if (isLocalDevMode) return <LocalDevNotice title="Questões" />;
  return (
    <div className="space-y-3">
      {onBack ? (
        <Button size="sm" variant="ghost" className="-ml-2" onClick={onBack}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Voltar ao plano
        </Button>
      ) : null}
      <div>
        <h1 className="flex items-center gap-2 text-lg font-semibold">
          <FileQuestion className="h-5 w-5" aria-hidden="true" /> Questões
        </h1>
        <p className="text-xs text-muted-foreground">Escolha a matéria e o assunto. "Não resolvidas" mostra só o que você ainda não fez.</p>
      </div>
      <SolveView filter={filter} onFilterChange={onFilterChange} ranked />
    </div>
  );
}

function LocalDevNotice({ title }: { title: string }) {
  return (
    <div className="space-y-2">
      <h1 className="text-lg font-semibold">{title}</h1>
      <p className="text-sm text-muted-foreground">
        O banco de questões usa o banco D1. Rode <code>npm run cf:dev</code> para testá-lo localmente.
      </p>
    </div>
  );
}

/**
 * Mentor: o Banco de questões abre direto na tela Resolver (a lista de leis, geração com IA e revisão
 * saíram da tela, a pedido do Pedro). Sem filtro na URL, mostra todas as questões.
 */
export function QuestionsPage({
  solve,
  onSolveFilter,
}: {
  solve: QuestionFilter | null;
  onSolveFilter: (filter: QuestionFilter) => void;
}) {
  if (isLocalDevMode) return <LocalDevNotice title="Banco de questões" />;
  return <SolveView filter={solve ?? { scope: 'all' }} onFilterChange={onSolveFilter} />;
}
