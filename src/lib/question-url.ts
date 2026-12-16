// Endereço da tela Resolver. O filtro vai na URL para a meta (e, no futuro, o aluno) abrir direto no assunto.
import type { QuestionFilter, SolveScope } from './question-types';

export const SOLVE_PATH = '/resolver';

const SCOPE_PARAM: Record<Exclude<SolveScope, 'all'>, string> = { unanswered: 'nao-resolvidas', wrong: 'errei' };

/** Ex.: /resolver?lei=pmal-estatuto&bloco=...&filtro=nao-resolvidas */
export function solveUrl(filter: QuestionFilter): string {
  const params = new URLSearchParams();
  if (filter.discipline_id) params.set('materia', filter.discipline_id);
  if (filter.law_id) params.set('lei', filter.law_id);
  if (filter.block_id) params.set('bloco', filter.block_id);
  if (filter.scope && filter.scope !== 'all') params.set('filtro', SCOPE_PARAM[filter.scope]);
  const query = params.toString();
  return query ? `${SOLVE_PATH}?${query}` : SOLVE_PATH;
}

/** Filtro da URL, ou null se não é a tela Resolver. */
export function parseSolveUrl(url: { pathname: string; search: string }): QuestionFilter | null {
  if (url.pathname.replace(/\/$/, '') !== SOLVE_PATH) return null;
  const params = new URLSearchParams(url.search);
  const scope = params.get('filtro');
  return {
    discipline_id: params.get('materia'),
    law_id: params.get('lei'),
    block_id: params.get('bloco'),
    scope: scope === SCOPE_PARAM.unanswered ? 'unanswered' : scope === SCOPE_PARAM.wrong ? 'wrong' : 'all',
  };
}
