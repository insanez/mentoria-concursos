import { describe, expect, it } from 'vitest';
import type { MentorNotification } from './notification-types';
import { notificationHeadline, notificationNumbers, timeAgo } from './notification-text';

const base: MentorNotification = {
  id: 'n1',
  kind: 'task_done',
  task_kind: 'base',
  student_id: 'a',
  student_name: 'Ana Paula Souza',
  assignment_id: 'p',
  ref_id: 't',
  title: 'Direito Penal',
  detail: 'Crimes contra a pessoa',
  resolved: 40,
  correct: 31,
  created_at: '2026-12-14T12:00:00.000Z',
  read_at: null,
};

describe('texto dos avisos', () => {
  it('monta a frase do bloco e da meta', () => {
    expect(notificationHeadline(base)).toBe('Ana concluiu o bloco Direito Penal');
    expect(notificationHeadline({ ...base, task_kind: 'review' })).toBe('Ana concluiu a revisão Direito Penal');
    expect(notificationHeadline({ ...base, kind: 'week_done', task_kind: null, title: 'Meta 3' })).toBe('Ana concluiu a Meta 3');
  });

  it('questões e aproveitamento ponderado', () => {
    expect(notificationNumbers(base)).toBe('40 questões, 78%');
    expect(notificationNumbers({ ...base, resolved: 1, correct: 1 })).toBe('1 questão, 100%');
    expect(notificationNumbers({ ...base, resolved: 0, correct: 0 })).toBe('sem questões (teoria ou videoaula)');
  });

  it('flashcards estudados', () => {
    const cards: MentorNotification = { ...base, kind: 'flashcards', task_kind: null, title: '25 flashcards', resolved: 30, correct: 24 };
    expect(notificationHeadline(cards)).toBe('Ana estudou 25 flashcards');
    expect(notificationNumbers(cards)).toBe('30 respostas, 80%');
    expect(notificationNumbers({ ...cards, resolved: 1, correct: 0 })).toBe('1 resposta, 0%');
  });

  it('tempo relativo', () => {
    const now = new Date('2026-12-14T12:00:00.000Z');
    expect(timeAgo('2026-12-14T11:59:40.000Z', now)).toBe('agora');
    expect(timeAgo('2026-12-14T11:55:00.000Z', now)).toBe('há 5 min');
    expect(timeAgo('2026-12-14T09:00:00.000Z', now)).toBe('há 3 h');
    expect(timeAgo('2026-12-13T10:00:00.000Z', now)).toBe('ontem');
    expect(timeAgo('2026-12-10T10:00:00.000Z', now)).toBe('há 4 dias');
  });
});
