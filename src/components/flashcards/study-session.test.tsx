import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Flashcard } from '@/lib/flashcard-types';
import { StudySession } from './study-session';

const card = (over: Partial<Flashcard>): Flashcard => ({
  id: 'c1', student_id: 's1', subject: 'Processual Penal', topic: 'Ação penal', kind: 'ce',
  front_html: 'Primeiro card', back_html: '', comment_html: '', options: [], answer: 'C', origin: null,
  suspended: false, state: 'review', step: 0, ease: 2.5, interval_days: 1, due_at: '2099-01-02T12:00:00.000Z',
  reps: 1, lapses: 0, last_reviewed_at: null, created_at: '2026-12-01', updated_at: '2026-12-01',
  ...over,
});

describe('treino livre', () => {
  it('responde cards que só voltam outro dia, repete o errado no fim e não grava nada', () => {
    const onReview = vi.fn();
    render(
      <StudySession
        practice
        initialQueue={[card({}), card({ id: 'c2', kind: 'open', front_html: 'Segundo card', back_html: 'Resposta', answer: null })]}
        filter={null}
        capAt={null}
        examDate={null}
        dayEnd="2026-12-23T03:00:00.000Z"
        onReview={onReview}
        onEdit={vi.fn()}
        onExit={vi.fn()}
      />,
    );
    expect(screen.getByText('Primeiro card')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Errado' }));
    fireEvent.click(screen.getByRole('button', { name: /volta no fim do treino/ }));

    expect(screen.getByText('Segundo card')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar resposta' }));
    fireEvent.click(screen.getByRole('button', { name: 'Acertei' }));

    expect(screen.getByText('Primeiro card')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Certo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Próximo' }));

    expect(screen.getByText('Treino concluído!')).toBeTruthy();
    expect(onReview).not.toHaveBeenCalled();
  });
});
