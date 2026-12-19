import { describe, expect, it } from 'vitest';
import { parseTecScore, scoreDifference, tecEmbedUrl } from './tec-score';

describe('placar incorporado do TEC', () => {
  it('aceita links de cadernos, compartilhamento e o iframe oficial', () => {
    expect(tecEmbedUrl('https://www.tecconcursos.com.br/s/Ex4')).toBe('https://www.tecconcursos.com.br/caderno/Ex4');
    expect(tecEmbedUrl('<iframe title="Caderno" src="https://www.tecconcursos.com.br/caderno/Ex4"></iframe>'))
      .toBe('https://www.tecconcursos.com.br/caderno/Ex4');
    expect(tecEmbedUrl('https://www.tecconcursos.com.br/questoes/cadernos/123?questao=22'))
      .toBe('https://www.tecconcursos.com.br/questoes/cadernos/123');
    expect(tecEmbedUrl('https://www.tecconcursos.com.br/questoes/123')).toBeNull();
    expect(tecEmbedUrl('https://www.tecconcursos.com.br/questoes/cadernos/123/editar')).toBeNull();
    expect(tecEmbedUrl('https://www.tecconcursos.com.br.example.com/caderno/Ex4')).toBeNull();
  });

  it('lê o placar com espaçamento irregular e rejeita números inconsistentes', () => {
    expect(parseTecScore('Questão 2 de 91 ( 2 R esolvidas, 1 A certos e 1 E rros )'))
      .toEqual({ total: 2, correct: 1, wrong: 1 });
    expect(parseTecScore('0 Resolvidas, 0 Acertos e 0 Erros')).toEqual({ total: 0, correct: 0, wrong: 0 });
    expect(parseTecScore('Questão 3 de 91 (2 Resolvidas, 2 Acertos e 1 Erros)')).toBeNull();
    expect(parseTecScore('Questão 3 de 91')).toBeNull();
  });

  it('mede apenas a diferença em relação ao início e rejeita contadores que voltam', () => {
    const baseline = { total: 1, correct: 0, wrong: 1 };
    expect(scoreDifference(baseline, { total: 2, correct: 1, wrong: 1 }))
      .toEqual({ total: 1, correct: 1, wrong: 0 });
    expect(scoreDifference(baseline, { total: 1, correct: 1, wrong: 0 })).toBeNull();
  });
});
