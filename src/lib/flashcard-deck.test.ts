import { describe, expect, it } from 'vitest';
import { dueLabel, sortDecks } from './flashcard-deck';

const START = '2026-12-16T03:00:00.000Z';
const END = '2026-12-17T03:00:00.000Z';
const label = (due_at: string, over: object = {}) => dueLabel({ state: 'review', suspended: false, due_at, ...over }, START, END);

describe('dueLabel', () => {
  it('mostra quando o card volta, em dias do calendário', () => {
    expect(label('2026-12-16T20:00:00.000Z').text).toBe('hoje');
    expect(label(END).text).toBe('1 dia');
    expect(label('2026-12-19T10:00:00.000Z').text).toBe('3 dias');
    expect(label('2027-02-14T03:00:00.000Z').text).toBe('2 meses');
  });

  it('atraso só em revisão, como no quadro "Atrasados"', () => {
    expect(label('2026-12-16T02:59:00.000Z')).toEqual({ text: 'atrasado 1 dia', overdue: true });
    expect(label('2026-12-14T12:00:00.000Z')).toEqual({ text: 'atrasado 2 dias', overdue: true });
    expect(label('2026-12-14T12:00:00.000Z', { state: 'learning' })).toEqual({ text: 'hoje', overdue: false });
  });

  it('novo e suspenso', () => {
    expect(label(START, { state: 'new' }).text).toBe('novo');
    expect(label(START, { suspended: true }).text).toBe('suspenso');
  });
});

it('sortDecks: matérias do plano primeiro, resto em ordem alfabética', () => {
  const decks = ['Zoologia', 'Álgebra', 'Penal', 'Português'].map((subject) => ({ subject }));
  expect(sortDecks(decks, ['PORTUGUÊS', 'penal']).map((d) => d.subject)).toEqual(['Português', 'Penal', 'Álgebra', 'Zoologia']);
});
