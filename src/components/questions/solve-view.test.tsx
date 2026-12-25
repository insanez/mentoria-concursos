import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SolveFilterOption, SolveQuestion } from '@/lib/question-types';
import { questionsApi } from '@/lib/questions-api';
import { filterCounts } from '@/lib/solve-filter';
import { SolveView } from './solve-view';

vi.mock('@/lib/questions-api', () => ({
  questionsApi: { solveFilters: vi.fn(), solveList: vi.fn(), answer: vi.fn(), undo: vi.fn(), resetDiscipline: vi.fn(), report: vi.fn() },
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
const row = (over: Partial<SolveFilterOption> = {}): SolveFilterOption => ({
  law_id: 'lei-1', law_name: 'Estatuto', discipline_id: 'd1', discipline_name: 'Legislação', block_id: 'b1',
  block_topic: 'Estatuto (bloco)', extra_blocks: [], total: 3, answered: 1, wrong: 0, ...over,
});
const rows = [
  row(),
  row({ law_id: 'lei-2', law_name: 'Regulamento', block_id: 'b2', block_topic: 'RDPM', total: 5, answered: 4, wrong: 2 }),
  row({ law_id: 'lei-3', law_name: 'Crase', discipline_id: 'd2', discipline_name: 'Português', block_id: 'b3', total: 10, answered: 0 }),
];

beforeEach(() => {
  vi.clearAllMocks();
  api.solveFilters.mockResolvedValue(rows);
  api.solveList.mockResolvedValue([question(1), question(2, { last_correct: 1 }), question(3)]);
  api.answer.mockImplementation(async (id, answer) => ({
    question_id: id, your_answer: answer, correct: answer === 'C', answer: 'C', article: 'art. 31',
    law_excerpt: 'Trecho literal', explanation: 'Porque sim.',
  }));
});

async function show(onFilterChange = vi.fn(), ranked = false) {
  render(<SolveView filter={{ law_id: 'lei-1', scope: 'all' }} onFilterChange={onFilterChange} ranked={ranked} />);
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
    expect(api.answer).toHaveBeenCalledWith(1, 'E', null);
    expect(title()).toContain('2 Resolvidas, 1 Acertos e 1 Erros');
    // Vai e volta: o gabarito continua aberto.
    press('Próxima');
    expect(screen.queryByText(/Gabarito/)).toBeNull();
    press('Anterior');
    expect(screen.getByText(/Gabarito: Certo/)).toBeInTheDocument();
  });

  it('questão já resolvida: avisa antes e depois de responder que o total de Resolvidas não aumenta', async () => {
    await show();
    expect(screen.queryByText(/Você já resolveu esta questão/)).toBeNull();
    press('Próxima');
    const before = title();
    expect(before).toContain('1 Resolvidas, 1 Acertos e 0 Erros');
    expect(screen.getByText(/Você já resolveu esta questão e acertou/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: /Certo/ }));
    press('RESOLVER QUESTÃO');
    await screen.findByText(/Você acertou/);
    expect(title()).toBe(before);
    expect(screen.getByText(/Resposta gravada\. Você já tinha resolvido/)).toBeInTheDocument();
    // Questão nova soma no total e não mostra o aviso.
    press('Próxima');
    fireEvent.click(screen.getByRole('radio', { name: /Certo/ }));
    press('RESOLVER QUESTÃO');
    await screen.findByText(/Você acertou/);
    expect(title()).toContain('2 Resolvidas, 2 Acertos');
    expect(screen.queryByText(/já tinha resolvido/)).toBeNull();
  });

  it('questão já resolvida: ao aluno, diz que ela conta de novo no ranking', async () => {
    await show(vi.fn(), true);
    press('Próxima');
    expect(screen.getByText(/ela conta de novo no ranking, mas o total de Resolvidas não aumenta/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: /Certo/ }));
    press('RESOLVER QUESTÃO');
    expect(await screen.findByText(/Resposta gravada e contada no ranking/)).toBeInTheDocument();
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

  it('troca o filtro pelos botões, com contagens, e pelos links do cabeçalho', async () => {
    const onFilterChange = await show();
    expect(await screen.findByRole('button', { name: 'Não resolvidas 2' })).toBeInTheDocument();
    press(/^Errei/);
    expect(onFilterChange).toHaveBeenLastCalledWith({ law_id: 'lei-1', scope: 'wrong' });
    press('Legislação');
    expect(onFilterChange).toHaveBeenLastCalledWith({ scope: 'all', discipline_id: 'd1' });
    press('Estatuto');
    expect(onFilterChange).toHaveBeenLastCalledWith({ scope: 'all', discipline_id: 'd1', law_id: 'lei-1' });
  });

  it('atualiza as contagens depois de responder', async () => {
    await show();
    expect(api.solveFilters).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('radio', { name: /Certo/ }));
    press('RESOLVER QUESTÃO');
    await screen.findByText(/Você acertou/);
    expect(api.solveFilters).toHaveBeenCalledTimes(2);
  });

  it('reinicia a matéria escolhida só depois de confirmar e busca as questões de novo', async () => {
    const onFilterChange = vi.fn();
    render(<SolveView filter={{ scope: 'all' }} onFilterChange={onFilterChange} />);
    await screen.findByText('Enunciado 1');
    press('Reiniciar matéria');
    // Já vem na matéria da questão aberta, com as respondidas dela somadas (1 + 4).
    expect(screen.getByRole('combobox', { name: 'O que reiniciar' })).toHaveTextContent('Matéria inteira: Legislação (5 respondidas)');
    press('Cancelar');
    expect(api.resetDiscipline).not.toHaveBeenCalled();
    api.resetDiscipline.mockResolvedValue(5);
    press('Reiniciar matéria');
    press('Reiniciar 5 questões');
    expect(await screen.findByText(/Legislação: 5 questões para resolver de novo/)).toBeInTheDocument();
    expect(api.resetDiscipline).toHaveBeenCalledWith('d1');
    expect(onFilterChange).toHaveBeenLastCalledWith({ scope: 'all', discipline_id: 'd1' });
    expect(api.solveList).toHaveBeenCalledTimes(2);
    expect(api.solveFilters).toHaveBeenCalledTimes(2);
  });

  it('com um assunto no filtro, reinicia só ele e continua no mesmo filtro', async () => {
    const onFilterChange = await show();
    press('Reiniciar assunto');
    expect(screen.getByRole('combobox', { name: 'O que reiniciar' })).toHaveTextContent('Só este assunto: Estatuto (1 respondida)');
    api.resetDiscipline.mockResolvedValue(1);
    press('Reiniciar 1 questão');
    expect(await screen.findByText(/Estatuto: 1 questão para resolver de novo/)).toBeInTheDocument();
    expect(api.resetDiscipline).toHaveBeenCalledWith('d1', { law_id: 'lei-1', block_id: null });
    expect(onFilterChange).toHaveBeenLastCalledWith({ scope: 'all', discipline_id: null, law_id: 'lei-1', block_id: null });
  });

  it('sem questão respondida, não mostra o botão de reiniciar', async () => {
    api.solveFilters.mockResolvedValue([row({ answered: 0 })]);
    await show();
    await screen.findByRole('button', { name: 'Não resolvidas 3' });
    expect(screen.queryByRole('button', { name: 'Reiniciar matéria' })).toBeNull();
  });

  it('avisa quando já resolveu tudo do filtro', async () => {
    api.solveList.mockResolvedValue([]);
    render(<SolveView filter={{ law_id: 'lei-1', scope: 'unanswered' }} onFilterChange={vi.fn()} />);
    expect(await screen.findByText(/Você já resolveu todas as questões deste filtro/)).toBeInTheDocument();
  });
});

describe('contagens do filtro', () => {
  it('soma por matéria e assunto, e respeita o filtro escolhido', () => {
    const all = filterCounts(rows, {});
    expect(all.disciplines).toEqual([
      { id: 'd1', name: 'Legislação', count: 8 },
      { id: 'd2', name: 'Português', count: 10 },
    ]);
    expect(all.laws.map((l) => l.id)).toEqual(['lei-1', 'lei-2', 'lei-3']);
    expect(all.counts).toEqual({ all: 18, unanswered: 13, wrong: 2 });
    const legis = filterCounts(rows, { discipline_id: 'd1' });
    expect(legis.laws.map((l) => l.name)).toEqual(['Estatuto', 'Regulamento']);
    expect(legis.counts).toEqual({ all: 8, unanswered: 3, wrong: 2 });
    expect(filterCounts(rows, { block_id: 'b2' }).counts).toEqual({ all: 5, unanswered: 1, wrong: 2 });
    expect(filterCounts(rows, { block_id: 'b2' }).blockName).toBe('RDPM');
    // Lei em dois blocos: inteira nos dois, sem contar em dobro no total.
    const shared = [row({ extra_blocks: [{ id: 'b9', topic: 'Segunda metade' }] }), rows[1]];
    expect(filterCounts(shared, { block_id: 'b1' }).counts.all).toBe(3);
    expect(filterCounts(shared, { block_id: 'b9' }).counts).toEqual({ all: 3, unanswered: 2, wrong: 0 });
    expect(filterCounts(shared, { block_id: 'b9' }).blockName).toBe('Segunda metade');
    expect(filterCounts(shared, {}).counts.all).toBe(8);
  });
});
