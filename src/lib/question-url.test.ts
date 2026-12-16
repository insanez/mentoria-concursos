import { describe, expect, it } from 'vitest';
import { parseSolveUrl, solveUrl } from './question-url';

const parse = (path: string) => parseSolveUrl(new URL(path, 'https://x.com'));

describe('endereço da tela Resolver', () => {
  it('vai e volta com o mesmo filtro', () => {
    const filter = { discipline_id: null, law_id: 'pmal-estatuto', block_id: 'pmal:leg:b01', scope: 'wrong' as const };
    expect(solveUrl(filter)).toBe('/resolver?lei=pmal-estatuto&bloco=pmal%3Aleg%3Ab01&filtro=errei');
    expect(parse(solveUrl(filter))).toEqual(filter);
    expect(solveUrl({ scope: 'all' })).toBe('/resolver');
  });

  it('ignora outros endereços e filtro desconhecido', () => {
    expect(parse('/')).toBeNull();
    expect(parse('/convite/abc')).toBeNull();
    expect(parse('/resolver/?filtro=xyz')).toMatchObject({ scope: 'all', law_id: null });
  });
});
