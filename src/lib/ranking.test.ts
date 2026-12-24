import { describe, expect, it } from 'vitest';
import { buildRanking, rankingGroup, rankingPoints, rankingShortName } from './ranking';

describe('ranking', () => {
  it('pontos = 5 por questão + 10 por hora', () => {
    expect(rankingPoints(317, 478)).toBe(1665);
    expect(rankingPoints(40, 0)).toBe(200);
  });

  it('cada flashcard estudado vale 3 pontos', () => {
    expect(rankingPoints(0, 0, 7)).toBe(21);
    expect(rankingPoints(40, 0, 10)).toBe(230);
  });

  it('cada redação e cada simulado valem 500 pontos', () => {
    expect(rankingPoints(0, 0, 0, 1)).toBe(500);
    expect(rankingPoints(0, 0, 0, 0, 2)).toBe(1000);
    expect(rankingPoints(40, 60, 10, 1, 1)).toBe(1240);
  });

  it('turma = sigla do modelo do plano', () => {
    expect(rankingGroup('PMAL 2027 — Soldado')).toBe('PMAL');
    expect(rankingGroup(null)).toBeNull();
  });

  it('nome curto com inicial do sobrenome', () => {
    expect(rankingShortName('israel de lima silva')).toBe('Israel S.');
    expect(rankingShortName('Nychollas')).toBe('Nychollas');
    expect(rankingShortName('  ')).toBe('Aluno');
  });

  it('empate desempata por questões; fora do ranking vai para o fim sem posição', () => {
    const r = buildRanking([
      { student_id: 'a', full_name: 'A', group: null, rank: 'E', questions: 20, minutes: 60, flashcards: 0, essays: 0, mock_exams: 0, hidden: false },
      { student_id: 'b', full_name: 'B', group: null, rank: 'E', questions: 40, minutes: 0, flashcards: 0, essays: 0, mock_exams: 0, hidden: false },
      { student_id: 'c', full_name: 'C', group: null, rank: 'E', questions: 999, minutes: 0, flashcards: 0, essays: 0, mock_exams: 0, hidden: true },
    ]);
    expect(r.map((x) => [x.student_id, x.position])).toEqual([
      ['b', 1],
      ['a', 2],
      ['c', null],
    ]);
  });
});
