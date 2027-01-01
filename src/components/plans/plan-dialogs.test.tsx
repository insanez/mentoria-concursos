import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PlanBlock, PlanWeek } from '@/lib/plan-types';
import { blockNotebookLinks } from '@/lib/plan-calc';
import { EssayDialog, ManualTaskDialog, SessionDialog, WeekEditDialog } from './plan-dialogs';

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

describe('editar sessão', () => {
  it('abre preenchido com a sessão e envia os números corrigidos', async () => {
    const onSave = vi.fn(async () => {});
    const session = {
      id: 's1', task_id: 't1', student_id: 'a1', session_date: '2026-12-10', correct: 8, wrong: 2, blank: 0,
      resolved: 10, notes: 'obs', created_at: '2026-12-10T10:00:00Z', duration_minutes: 80,
    };
    render(<SessionDialog open onOpenChange={vi.fn()} task={null} topic="Assunto" today="2026-12-12" session={session} onSave={onSave} />);
    expect(screen.getByText('Editar sessão')).toBeTruthy();
    expect((screen.getByLabelText('Acertos') as HTMLInputElement).value).toBe('8');
    expect((screen.getByLabelText('Horas') as HTMLInputElement).value).toBe('1');
    expect((screen.getByLabelText('Minutos') as HTMLInputElement).value).toBe('20');
    fireEvent.change(screen.getByLabelText('Acertos'), { target: { value: '18' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));
    await vi.waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ correct: 18, wrong: 2, blank: 0, session_date: '2026-12-10', duration_minutes: 80, notes: 'obs' }),
    );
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
        initial={{
          kind: 'review',
          title: 'Revisão: Crimes contra a pessoa',
          question_target: 20,
          block_id: 'b1',
          links: [{ title: 'Caderno TEC', url: 'https://tec.example/c/1' }],
        }}
        onSave={onSave}
      />,
    );
    expect(screen.getByLabelText('Título')).toHaveProperty('value', 'Revisão: Crimes contra a pessoa');
    expect(screen.getByLabelText('Questões')).toHaveProperty('value', '20');
    expect(screen.getByLabelText('Entra na meta')).toHaveProperty('value', 'w4');
    expect(screen.getByLabelText(/^Links/)).toHaveProperty('value', 'Caderno TEC | https://tec.example/c/1');
    expect(screen.queryByLabelText('Substitui parte de uma tarefa-base?')).toBeNull();
    fireEvent.change(screen.getByLabelText('Entra na meta'), { target: { value: 'w5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar revisão' }));
    await vi.waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'review',
        question_target: 20,
        block_id: 'b1',
        replaces_task_id: null,
        links: [{ title: 'Caderno TEC', url: 'https://tec.example/c/1' }],
      }),
      'w5',
    );
  });
});

describe('caderno do bloco para a revisão', () => {
  const link = (url: string) => [{ title: url, url }];
  const tasks = [
    { id: 't1', block_id: 'b1', kind: 'base' as const, links: link('https://a') },
    { id: 't2', block_id: 'b1', kind: 'base' as const, links: link('https://b') },
    { id: 't3', block_id: 'b1', kind: 'review' as const, links: [] },
    { id: 't4', block_id: 'b2', kind: 'base' as const, links: link('https://c') },
  ];
  const session = (task_id: string, session_date: string) => ({ task_id, session_date, created_at: `${session_date}T10:00:00Z` });

  it('usa o caderno da tarefa com a sessão mais recente do bloco', () => {
    const sessions = [session('t1', '2026-12-01'), session('t2', '2026-12-10'), session('t3', '2026-12-15')];
    expect(blockNotebookLinks(tasks, sessions, 'b1')).toEqual(link('https://b'));
  });

  it('sem sessão com caderno, usa o da tarefa-base; sem caderno, nada', () => {
    expect(blockNotebookLinks(tasks, [], 'b1')).toEqual(link('https://a'));
    expect(blockNotebookLinks(tasks, [], 'b9')).toEqual([]);
  });
});

describe('redação com 3 perguntas', () => {
  const w = { ...week('w1', 1), essay_topic: 'Crimes cibernéticos', essay_questions: ['fatores', 'dificuldades', 'medidas'] };

  it('o aluno vê as perguntas junto do tema', () => {
    render(<EssayDialog open onOpenChange={vi.fn()} week={w} today="2026-12-12" submittedOn={null} onSave={vi.fn()} />);
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['fatores', 'dificuldades', 'medidas']);
  });

  it('o mentor edita as perguntas no "Editar meta"', async () => {
    const onSave = vi.fn(async () => {});
    render(<WeekEditDialog open onOpenChange={vi.fn()} week={w} onSave={onSave} />);
    fireEvent.change(screen.getByLabelText('Pergunta 2'), { target: { value: 'nova' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await vi.waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ essay_topic: 'Crimes cibernéticos', essay_questions: ['fatores', 'nova', 'medidas'] }));
  });
});
