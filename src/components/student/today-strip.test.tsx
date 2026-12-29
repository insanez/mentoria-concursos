import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeDailyStudy } from '@/lib/daily-study';
import { TodayStrip } from './today-strip';

afterEach(cleanup);

const daily = computeDailyStudy(
  'st',
  [{ logged_date: '2027-01-02', total_questions: 45 }, { logged_date: '2027-01-01', total_questions: 30 }],
  { goals: [], sessions: [], cards: [{ student_id: 'st', date: '2027-01-02', count: 18 }], cardsDue: [{ student_id: 'st', count: 12 }] },
  '2027-01-02',
);

describe('quadro Hoje', () => {
  it('troca o gráfico ao tocar e abre os flashcards de hoje', () => {
    const onStudy = vi.fn();
    render(<TodayStrip daily={daily} onStudyFlashcards={onStudy} />);
    expect(screen.getByRole('list', { name: 'Últimos 7 dias, questões' }).textContent).toContain('30');
    fireEvent.click(screen.getByRole('button', { name: /18\s*flashcards/ }));
    expect(screen.getByRole('list', { name: 'Últimos 7 dias, flashcards' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Estudar' }));
    expect(onStudy).toHaveBeenCalledTimes(1);
  });

  it('o mentor vê quantos faltam, sem o atalho', () => {
    render(<TodayStrip daily={daily} />);
    expect(screen.getByText('12 flashcards')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Estudar' })).toBeNull();
  });
});
