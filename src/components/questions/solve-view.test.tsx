import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuestionLaw, SolveQuestion } from '@/lib/question-types';
import { questionsApi } from '@/lib/questions-api';
import { SolveView } from './solve-view';

vi.mock('@/lib/questions-api', () => ({
  questionsApi: { laws: vi.fn(), solveList: vi.fn(), answer: vi.fn(), undo: vi.fn(), report: vi.fn() },
}));
const api = vi.mocked(questionsApi);

const question = (id: number, over: Partial<SolveQuestion> = {}): SolveQuestion => ({
  id,
  law_id: 'lei-1',
  block_id: 'b1',
  discipline_id: 'd1',
  discipline_name: 'Legislação',
  law_name: 'Estatuto',
  law_reference: 'Lei 5.346/1992',
  article: 'art. 31',
  intro: 'Julgue o item.',
  statement: `Enunciado ${id}`,
  last_correct: null,
  ...over,
});
const law: QuestionLaw = {
  id: 'lei-1', name: 'Estatuto', reference: 'Lei 5.346/1992', template_id: 't', discipline_id: 'd1', block_id: 'b1',
  discipline_name: 'Legislação', block_topic: 'Estatuto (bloco)', text_length: 10, approved: 3, pending: 0, reported: 0,
};

beforeEach(() => {
  vi.clearAllMocks();
  api.laws.mockResolvedValue([law]);
  api.solveList.mockResolvedValue([question(1), question(2, { last_correct: 1 }), question(3)]);
  api.answer.mockImplementation(async (id, answer) => ({
    question_id: id, your_answer: answer, correct: answer === 'C', answer: 'C', article: 'art. 31',
    law_excerpt: 'Trecho literal', explanation: 'Porque sim.',
  }));
});

async function show(onFilterChange = vi.fn()) {
  render(<SolveView filter={{ law_id: 'lei-1', scope: 'all' }} onFilterChange={onFilterChange} />);
  await screen.findByText('Enunciado 1');
  return onFilterChange;
}
const title = () => screen.getByRole('heading', { level: 1 }).textContent;
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

describe('tela Resolver', () => {
  it('mostra o cabeçalho e só os quatro botões na barra de baixo', async () => {
    await show();
    expect(title()).toBe('Questão 1 de 3 (1 Resolvidas, 1 Acertos e 0 Erros)');
    expect(screen.getByText(/Banco da Mentoria · Estilo Cebraspe/)).toHaveTextContent('#1 · Banco da Mentoria · Estilo Cebraspe · Lei 5.346/1992, art. 31');
    const bar = within(screen.getByRole('contentinfo'));
    expect(bar.getAllByRole('button').map((b) => b.textContent?.trim()).sort()).toEqual(
      ['Aleatório', 'Anterior', 'Desfazer última ação', 'Próxima'].sort(),
    );
  });

  it('só resolve depois de escolher e mostra gabarito, trecho e artigo', async () => {
    await show();
    expect(screen.getByRole('button', { name: 'RESOLVER QUESTÃO' })).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: /Errado/ }));
    press('RESOLVER QUESTÃO');
    expect(await screen.findByText(/Você errou\. Gabarito: Certo/)).toBeInTheDocument();
    expect(screen.getByText(/Trecho literal/)).toBeInTheDocument();
    expect(api.answer).toHaveBeenCalledWith(1, 'E');
    expect(title()).toContain('2 Resolvidas, 1 Acertos e 1 Erros');
    // Vai e volta: o gabarito continua aberto.
    press('Próxima');
    expect(screen.queryByText(/Gabarito/)).toBeNull();
    press('Anterior');
    expect(screen.getByText(/Gabarito: Certo/)).toBeInTheDocument();
  });

  it('desfaz a última resposta e volta para aquela questão', async () => {
    await show();
    fireEvent.click(screen.getByRole('radio', { name: /Certo/ }));
    press('RESOLVER QUESTÃO');
    await screen.findByText(/Você acertou/);
    press('Próxima');
    press('Próxima');
    api.undo.mockResolvedValue({ question_id: 1, last_correct: null });
    press('Desfazer última ação');
    await screen.findByText('Resposta da questão #1 desfeita.');
    expect(title()).toBe('Questão 1 de 3 (1 Resolvidas, 1 Acertos e 0 Erros)');
    expect(screen.getByRole('button', { name: 'RESOLVER QUESTÃO' })).toBeInTheDocument();
  });

  it('avisa quando não há o que desfazer e abre todas quando a questão está fora do filtro', async () => {
    const onFilterChange = await show();
    api.undo.mockResolvedValue(null);
    press('Desfazer última ação');
    expect(await screen.findByText('Não há resposta para desfazer.')).toBeInTheDocument();
    api.undo.mockResolvedValue({ question_id: 99, last_correct: null });
    press('Desfazer última ação');
    await waitFor(() => expect(onFilterChange).toHaveBeenCalledWith({ scope: 'all' }));
  });

  it('aleatório sempre muda de questão', async () => {
    await show();
    for (let i = 0; i < 8; i++) {
      const before = title();
      press('Aleatório');
      expect(title()).not.toBe(before);
    }
  });

  it('troca o filtro pelos chips e pelos links do cabeçalho', async () => {
    const onFilterChange = await show();
    press('Errei');
    expect(onFilterChange).toHaveBeenLastCalledWith({ law_id: 'lei-1', scope: 'wrong' });
    press('Legislação');
    expect(onFilterChange).toHaveBeenLastCalledWith({ scope: 'all', discipline_id: 'd1' });
  });
});
