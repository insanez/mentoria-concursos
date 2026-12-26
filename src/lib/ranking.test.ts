import { describe, expect, it } from 'vitest';
import { buildRanking, closedMonths, closedWeeks, isMonthFinal, isWeekFinal, monthRange, rankingGroup, rankingPoints, rankingShortName, weekLabel, weekRange } from './ranking';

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

  it('semana de segunda a domingo, inclusive na virada do ano', () => {
    expect(weekRange('2027-03-21')).toEqual({ start: '2027-03-15', end: '2027-03-21' });
    expect(weekRange('2027-03-22').start).toBe('2027-03-22');
    expect(weekLabel(weekRange('2027-03-18'))).toBe('15 a 21 de março');
    expect(weekLabel(weekRange('2027-01-01'))).toBe('28 de dezembro a 3 de janeiro');
  });

  it('coroas: semanas encerradas desde a primeira e fechamento na terça', () => {
    expect(closedWeeks('2026-12-20')).toEqual([]);
    expect(closedWeeks('2026-12-26')).toEqual(['2026-12-14']);
    expect(closedWeeks('2026-12-28')).toEqual(['2026-12-21', '2026-12-14']);
    expect(isWeekFinal('2026-12-21', '2026-12-28')).toBe(false);
    expect(isWeekFinal('2026-12-21', '2026-12-29')).toBe(true);
  });

  it('meses: último dia, meses encerrados e fechamento no dia 2', () => {
    expect(monthRange('2026-12')).toEqual({ start: '2026-12-01', end: '2026-12-31' });
    expect(monthRange('2028-02').end).toBe('2028-02-29');
    expect(closedMonths('2026-12-26')).toEqual([]);
    expect(closedMonths('2027-02-01')).toEqual(['2027-01', '2026-12']);
    expect(isMonthFinal('2026-12', '2027-01-01')).toBe(false);
    expect(isMonthFinal('2026-12', '2027-01-02')).toBe(true);
  });
});
