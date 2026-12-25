import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MockExamDialog } from './mock-exams';

afterEach(cleanup);

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('cadastro de simulado', () => {
  it('calcula a nota pelo tipo de prova e aceita a nota digitada com vírgula', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<MockExamDialog open onOpenChange={() => {}} onSave={onSave} />);
    type('Nome do simulado', '1º simulado');
    type('Certas', '70');
    type('Erradas', '20');
    type('Em branco', '10');
    expect(screen.getByLabelText('Nota')).toHaveProperty('value', '50');
    expect(screen.getByLabelText('Nota máxima')).toHaveProperty('value', '100');
    type('Tipo de prova', 'multipla');
    expect(screen.getByLabelText('Nota')).toHaveProperty('value', '70');
    type('Nota', '72,5');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar simulado' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0]).toMatchObject({ title: '1º simulado', kind: 'multipla', correct: 70, wrong: 20, blank: 10, score: 72.5, max_score: 100 });
  });

  it('não salva sem questões', () => {
    const onSave = vi.fn();
    render(<MockExamDialog open onOpenChange={() => {}} onSave={onSave} />);
    type('Nome do simulado', 'Vazio');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar simulado' }));
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByText(/quantas questões acertou/)).toBeTruthy();
  });
});
