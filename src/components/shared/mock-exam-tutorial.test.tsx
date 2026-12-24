import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MockExamTutorial } from './mock-exam-tutorial';

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe('tutorial do simulado', () => {
  it('leva ao Ranking e não volta a aparecer', () => {
    const onOpenRanking = vi.fn();
    render(<MockExamTutorial onOpenRanking={onOpenRanking} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ir para o Ranking' }));
    expect(onOpenRanking).toHaveBeenCalledTimes(1);
    cleanup();
    render(<MockExamTutorial onOpenRanking={onOpenRanking} />);
    expect(screen.queryByText(/Fez um simulado/)).toBeNull();
  });
});
