import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PlanDetail } from '@/lib/plan-types';
import { PlanVolumeDialog } from './plan-volume-dialog';

const blocks = [1, 2, 3].map((n) => ({
  id: `b${n}`,
  assignment_id: 'a1',
  template_block_id: null,
  discipline_id: 'd1',
  discipline_name: 'Estatística',
  discipline_position: 1,
  position: n,
  topic: `Assunto ${n}`,
  article_range: null,
}));
const weeks = [1, 2].map((n) => ({
  id: `w${n}`,
  assignment_id: 'a1',
  number: n,
  start_date: `2026-12-${String(n * 7).padStart(2, '0')}`,
  end_date: `2026-12-${String(n * 7 + 6).padStart(2, '0')}`,
  question_target: 120,
  essay_topic: null,
  essay_submitted_at: null,
  essay_notes: null,
  released: true,
}));
const detail: PlanDetail = {
  assignment: { id: 'a1', student_id: 's1', template_id: 't', name: 'P', status: 'active', assigned_at: '', archived_at: null, open_blocks: 3 },
  blocks,
  weeks,
  tasks: weeks.map((w, i) => ({
    id: `t${i}`,
    assignment_id: 'a1',
    week_id: w.id,
    kind: 'base' as const,
    template_task_id: null,
    block_id: `b${i + 1}`,
    discipline_id: 'd1',
    discipline_name: 'Estatística',
    cycle: 1,
    title: null,
    question_target: 120,
    links: [],
    instructions: null,
    replaces_task_id: null,
    position: 1,
    released: true,
  })),
  sessions: [
    { id: 's', task_id: 't0', student_id: 's1', session_date: '2026-12-08', correct: 30, wrong: 30, blank: 0, resolved: 60, notes: null, created_at: '' },
  ],
  locked_weeks: 0,
  disciplines: [{ discipline_id: 'd1', discipline_name: 'Estatística', discipline_position: 1, weekly_target: 120, per_block: 120, run_blocks: null }],
  today: '2026-12-01',
};

describe('ajustar questões por bloco', () => {
  it('questões por semana acompanham o tamanho do bloco e os blocos por semana', async () => {
    const onSave = vi.fn(async () => {});
    render(<PlanVolumeDialog open onOpenChange={vi.fn()} detail={detail} onSave={onSave} />);
    expect(screen.getByText('50%')).toBeTruthy();
    const perBlock = () => screen.getByLabelText('Questões por bloco de Estatística') as HTMLInputElement;
    const blocksWeek = () => screen.getByLabelText('Blocos por semana de Estatística') as HTMLInputElement;
    const weekly = () => screen.getByLabelText('Questões por semana de Estatística') as HTMLInputElement;

    // Bloco de 30 mantendo 1 bloco por semana: a semana cai para 30.
    fireEvent.change(perBlock(), { target: { value: '30' } });
    expect(weekly().value).toBe('30');
    expect(blocksWeek().value).toBe('1');
    // 4 blocos de 30: a semana sobe para 120. O bloco 1, já começado (60 feitas), fica com 60 e conta como um
    // dos 4 blocos da meta 1; a meta 2 faz a 2ª volta inteira e começa a 3ª.
    fireEvent.change(blocksWeek(), { target: { value: '4' } });
    expect(weekly().value).toBe('120');
    expect(perBlock().value).toBe('30');
    expect(blocksWeek().closest('tr')!.textContent).toContain('1 → 3');
    // Mudar o total da semana mantém o bloco e refaz os blocos.
    fireEvent.change(weekly(), { target: { value: '150' } });
    expect(blocksWeek().value).toBe('5');

    fireEvent.click(screen.getByRole('button', { name: 'Reorganizar metas' }));
    await vi.waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave).toHaveBeenCalledWith(1, { d1: 30 }, { d1: 2 }, { d1: 150 });
  });

  it('"Edital inteiro em cada meta" divide as questões da semana entre todos os assuntos', () => {
    render(<PlanVolumeDialog open onOpenChange={vi.fn()} detail={{ ...detail, sessions: [] }} onSave={vi.fn(async () => {})} />);
    const value = (label: string) => (screen.getByLabelText(`${label} de Estatística`) as HTMLInputElement).value;
    const button = screen.getByRole('button', { name: 'Edital inteiro em cada meta' });
    fireEvent.click(button);
    expect([value('Questões por semana'), value('Questões por bloco'), value('Blocos por semana')]).toEqual(['120', '40', '3']);
    // Com 100 questões para 3 assuntos, o total continua 100 (34 + 34 + 32).
    fireEvent.change(screen.getByLabelText('Questões por semana de Estatística'), { target: { value: '100' } });
    fireEvent.click(button);
    expect([value('Questões por semana'), value('Questões por bloco'), value('Blocos por semana')]).toEqual(['100', '34', '3']);
    // Com 4 questões não dá para dividir por 3 sem sobrar assunto: o total sobe para 6.
    fireEvent.change(screen.getByLabelText('Questões por semana de Estatística'), { target: { value: '4' } });
    fireEvent.click(button);
    expect([value('Questões por semana'), value('Questões por bloco'), value('Blocos por semana')]).toEqual(['6', '2', '3']);
  });
});
