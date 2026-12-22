// Filtro da tela Resolver: opções de Matéria e Assunto e as contagens de Todas / Não resolvidas / Errei.
import type { QuestionFilter, SolveFilterOption, SolveScope } from './question-types';

export interface FilterChoice {
  id: string;
  name: string;
  count: number;
}

/** Blocos em que as questões da linha aparecem (o da lei ou questão e os extras). */
export function optionBlocks(row: SolveFilterOption): { id: string; topic: string | null }[] {
  return row.block_id ? [{ id: row.block_id, topic: row.block_topic }, ...row.extra_blocks] : row.extra_blocks;
}

/** Matérias com questão que já respondi (`count` = respondidas), para reiniciar. */
export function answeredDisciplines(rows: SolveFilterOption[]): FilterChoice[] {
  const map = new Map<string, FilterChoice>();
  for (const r of rows) {
    if (!r.discipline_id || r.answered === 0) continue;
    const c = map.get(r.discipline_id) ?? { id: r.discipline_id, name: r.discipline_name ?? 'Matéria', count: 0 };
    c.count += r.answered;
    map.set(r.discipline_id, c);
  }
  return [...map.values()];
}

/** Opções e contagens do filtro, a partir das linhas (lei + bloco) que posso resolver. */
export function filterCounts(rows: SolveFilterOption[], filter: QuestionFilter) {
  const sum = (list: SolveFilterOption[]) => list.reduce((n, r) => n + r.total, 0);
  const group = (list: SolveFilterOption[], key: (r: SolveFilterOption) => string | null, name: (r: SolveFilterOption) => string) => {
    const map = new Map<string, FilterChoice>();
    for (const r of list) {
      const id = key(r);
      if (!id) continue;
      const c = map.get(id) ?? { id, name: name(r), count: 0 };
      c.count += r.total;
      map.set(id, c);
    }
    return [...map.values()];
  };
  const inDiscipline = rows.filter((r) => !filter.discipline_id || r.discipline_id === filter.discipline_id);
  const selected = inDiscipline.filter(
    (r) => (!filter.law_id || r.law_id === filter.law_id) && (!filter.block_id || optionBlocks(r).some((b) => b.id === filter.block_id)),
  );
  const lawBlocks = new Map<string, Set<string>>();
  for (const r of rows) {
    for (const b of optionBlocks(r)) lawBlocks.set(r.law_id, (lawBlocks.get(r.law_id) ?? new Set()).add(b.id));
  }
  return {
    disciplines: group(rows, (r) => r.discipline_id, (r) => r.discipline_name ?? 'Matéria'),
    laws: group(inDiscipline, (r) => r.law_id, (r) => r.law_name),
    lawDiscipline: new Map(rows.map((r) => [r.law_id, r.discipline_id])),
    lawBlocks,
    blockName: rows.flatMap(optionBlocks).find((b) => b.id === filter.block_id)?.topic ?? null,
    counts: {
      all: sum(selected),
      unanswered: selected.reduce((n, r) => n + r.total - r.answered, 0),
      wrong: selected.reduce((n, r) => n + r.wrong, 0),
    } satisfies Record<SolveScope, number>,
  };
}
