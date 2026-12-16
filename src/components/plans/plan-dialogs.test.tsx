import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PlanBlock, PlanWeek } from '@/lib/plan-types';
import { ManualTaskDialog, SessionDialog } from './plan-dialogs';

describe('registrar sessão', () => {
  it('envia o tempo que o aluno levou em minutos', async () => {
    const onSave = vi.fn(async () => {});
    render(<SessionDialog open onOpenChange={vi.fn()} task={null} topic="Assunto" today="2026-12-12" onSave={onSave} />);
    fireEvent.change(screen.getByLabelText('Acertos'), { target: { value: '8' } });
    fireEvent.change(screen.getByLabelText('Erros'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Horas'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('Minutos'), { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar sessão' }));
    await vi.waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ correct: 8, wrong: 2, duration_minutes: 80 }));
  });
});

const week = (id: string, number: number): PlanWeek => ({
  id,
  assignment_id: 'a1',
  number,
  start_date: '2026-12-01',
  end_date: '2026-12-07',
  question_target: 100,
  essay_topic: null,
  essay_submitted_at: null,
  essay_notes: null,
  released: true,
});

const block: PlanBlock = {
  id: 'b1',
  assignment_id: 'a1',
  template_block_id: null,
  discipline_id: 'd1',
  discipline_name: 'Direito Penal',
  discipline_position: 1,
  position: 3,
  topic: 'Crimes contra a pessoa',
  article_range: null,
};

describe('enviar revisão pelo Desempenho', () => {
  it('abre preenchido com o assunto e envia na meta escolhida', async () => {
    const onSave = vi.fn(async () => {});
    const w4 = week('w4', 4);
    const w5 = week('w5', 5);
    render(
      <ManualTaskDialog
        open
        onOpenChange={vi.fn()}
        week={w4}
        weeks={[w5, w4]}
        weekHint={(w) => (w.id === 'w4' ? 'atual' : '')}
        blocks={[block]}
        baseTasks={[]}
        blockLabel={() => ''}
        heading="Enviar revisão para João"
        submitLabel="Enviar revisão"
        initial={{ kind: 'review', title: 'Revisão: Crimes contra a pessoa', question_target: 20, block_id: 'b1' }}
        onSave={onSave}
      />,
    );
    expect(screen.getByLabelText('Título')).toHaveProperty('value', 'Revisão: Crimes contra a pessoa');
    expect(screen.getByLabelText('Questões')).toHaveProperty('value', '20');
    expect(screen.getByLabelText('Entra na meta')).toHaveProperty('value', 'w4');
    expect(screen.queryByLabelText('Substitui parte de uma tarefa-base?')).toBeNull();
    fireEvent.change(screen.getByLabelText('Entra na meta'), { target: { value: 'w5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar revisão' }));
    await vi.waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'review', question_target: 20, block_id: 'b1', replaces_task_id: null }),
      'w5',
    );
  });
});
