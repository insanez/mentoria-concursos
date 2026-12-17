import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MentorCardDetail, MentorCardPage, MentorCardRow } from '@/lib/flashcard-types';
import { flashcardsApi } from '@/lib/flashcards-api';
import { MentorCardList } from './mentor-card-list';

vi.mock('@/lib/flashcards-api', () => ({ flashcardsApi: { mentorCards: vi.fn(), mentorCard: vi.fn(), mentorUpdate: vi.fn(), update: vi.fn() } }));
const cards = vi.mocked(flashcardsApi.mentorCards);
const card = vi.mocked(flashcardsApi.mentorCard);
const update = vi.mocked(flashcardsApi.mentorUpdate);
const onMoved = vi.fn();

const START = '2026-12-16T03:00:00.000Z';
const END = '2026-12-17T03:00:00.000Z';
const row = (i: number, over: Partial<MentorCardRow> = {}): MentorCardRow => ({
  id: `c${i}`, kind: 'ce', origin: 'wrong', front: `Enunciado ${i}`, errors: 0, suspended: false, state: 'new', due_at: START, ...over,
});
const page = (rows: MentorCardRow[], total = rows.length, next_offset: number | null = null): MentorCardPage => ({
  rows, total, next_offset, day_start: START, day_end: END,
});
const detail = (id: string, over: Partial<MentorCardDetail['card']> = {}): MentorCardDetail => ({
  card: {
    id, student_id: 's1', subject: 'Direito Penal', topic: 'Peculato', kind: 'mc', front_html: `Frente <b>completa</b> ${id}`, back_html: '',
    comment_html: '', options: ['Alfa', 'Beta'], answer: '1', origin: 'doubt', suspended: false, state: 'review', step: 0, ease: 2.5,
    interval_days: 3, due_at: '2026-12-19T10:00:00.000Z', reps: 4, lapses: 1, last_reviewed_at: null, created_at: '2026-12-10T12:00:00.000Z',
    updated_at: '2026-12-10T12:00:00.000Z', ...over,
  },
  answers: 4, errors: 1, day_start: START, day_end: END,
});

beforeEach(() => {
  cards.mockReset();
  card.mockReset();
  update.mockReset();
  onMoved.mockReset();
  update.mockImplementation(async (_s, id, input) => ({ ...detail(id).card, ...input }) as MentorCardDetail['card']);
  card.mockImplementation(async (_s, id) => detail(id));
});
const show = () => render(<MentorCardList studentId="s1" subject="Direito Penal" topic="Peculato" suggestions={[]} onMoved={onMoved} />);

describe('MentorCardList', () => {
  it('mostra uma linha por card, sem buscar o card completo', async () => {
    cards.mockResolvedValue(page([row(1, { errors: 3, origin: 'doubt', state: 'review', due_at: '2026-12-14T12:00:00.000Z' }), row(2)]));
    show();
    const first = (await screen.findByText('Enunciado 1')).closest('button')!;
    expect(first).toHaveTextContent('acertou com dúvida');
    expect(first).toHaveTextContent('errou 3×');
    expect(first).toHaveTextContent('atrasado 2 dias');
    expect(screen.getByText('Mostrando 2 de 2')).toBeInTheDocument();
    expect(screen.queryByText('Carregar mais 30')).toBeNull();
    expect(card).not.toHaveBeenCalled();
  });

  it('carrega mais, sem repetir card, e troca de filtro do começo', async () => {
    cards.mockResolvedValueOnce(page([row(1), row(2)], 3, 2)).mockResolvedValueOnce(page([row(2), row(3)], 3));
    show();
    fireEvent.click(await screen.findByText('Carregar mais 30'));
    expect(await screen.findByText('Mostrando 3 de 3')).toBeInTheDocument();
    expect(cards.mock.calls[1][1]).toMatchObject({ offset: 2, filter: 'all', topic: 'Peculato' });
    cards.mockResolvedValueOnce(page([]));
    fireEvent.click(screen.getByText('Sem comentário'));
    expect(await screen.findByText('Nenhum card neste filtro.')).toBeInTheDocument();
    expect(cards.mock.calls[2][1]).toMatchObject({ offset: 0, filter: 'no_comment' });
  });

  it('ignora a resposta atrasada de um filtro antigo', async () => {
    let late!: (p: MentorCardPage) => void;
    cards.mockReturnValueOnce(new Promise((r) => { late = r; })).mockResolvedValueOnce(page([row(9)]));
    show();
    fireEvent.click(screen.getByText('Aberta'));
    await screen.findByText('Enunciado 9');
    late(page([row(1)]));
    await waitFor(() => expect(screen.queryByText('Enunciado 1')).toBeNull());
    expect(screen.getByText('Enunciado 9')).toBeInTheDocument();
  });

  it('pop-up mostra o card completo e navega pelas setas, buscando a página seguinte', async () => {
    cards.mockResolvedValueOnce(page([row(1), row(2)], 3, 2)).mockResolvedValueOnce(page([row(3)], 3));
    show();
    fireEvent.click(await screen.findByText('Enunciado 1'));
    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByText('completa')).toBeInTheDocument();
    expect(within(dialog).getByText('Direito Penal › Peculato')).toBeInTheDocument();
    expect(within(dialog).getByText('Beta').closest('li')).toHaveTextContent('correta');
    expect(within(dialog).getByText('Alfa').closest('li')).not.toHaveTextContent('correta');
    expect(within(dialog).getByText('sem comentário')).toBeInTheDocument();
    for (const t of ['acertou com dúvida', 'criado em 10/12', '4 revisões', '1 erro', 'próxima revisão: 3 dias']) {
      expect(within(dialog).getByText(t)).toBeInTheDocument();
    }
    expect(within(dialog).getByRole('button', { name: 'Anterior' })).toBeDisabled();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(await within(dialog).findByText('2 de 3')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(await within(dialog).findByText('3 de 3')).toBeInTheDocument();
    await waitFor(() => expect(card).toHaveBeenLastCalledWith('s1', 'c3'));
    expect(within(dialog).getByRole('button', { name: 'Próximo' })).toBeDisabled();
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(await within(dialog).findByText('2 de 3')).toBeInTheDocument();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  const openEditor = async (text = 'Enunciado 1') => {
    fireEvent.click(await screen.findByText(text));
    await screen.findByText('completa');
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    expect(screen.getByText('Editar card')).toBeInTheDocument();
  };

  it('Editar abre o editor do aluno preenchido; salvar atualiza o pop-up e a linha', async () => {
    cards.mockResolvedValue(page([row(1), row(2)]));
    show();
    await openEditor();
    expect(screen.getByLabelText('Matéria')).toHaveValue('Direito Penal');
    expect(screen.getByRole('button', { name: 'Marcar B como correta' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.keyDown(window, { key: 'ArrowRight' }); // as setas não trocam de card durante a edição
    const front = screen.getByRole('textbox', { name: 'Enunciado' });
    front.innerHTML = 'Frente <b>corrigida</b>';
    fireEvent.input(front);
    fireEvent.click(screen.getByRole('button', { name: 'Marcar A como correta' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar card' }));
    expect(await screen.findByText('1 de 2')).toBeInTheDocument();
    expect(update).toHaveBeenCalledWith('s1', 'c1', expect.objectContaining({ front_html: 'Frente <b>corrigida</b>', answer: '0', kind: 'mc' }));
    expect(flashcardsApi.update).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('corrigida')).toBeInTheDocument();
    expect(within(dialog).getByText('Alfa').closest('li')).toHaveTextContent('correta');
    expect(within(dialog).getByText('próxima revisão: 3 dias')).toBeInTheDocument();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect((await screen.findByText('Frente corrigida')).closest('button')).toHaveTextContent('Múltipla');
    expect(cards).toHaveBeenCalledTimes(1);
    expect(onMoved).not.toHaveBeenCalled();
  });

  it('Cancelar volta ao pop-up sem gravar', async () => {
    cards.mockResolvedValue(page([row(1)]));
    show();
    await openEditor();
    fireEvent.change(screen.getByLabelText('Matéria'), { target: { value: 'Outra' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(await screen.findByText('Direito Penal › Peculato')).toBeInTheDocument();
    expect(update).not.toHaveBeenCalled();
  });

  it('erro ao salvar mantém o editor aberto', async () => {
    cards.mockResolvedValue(page([row(1)]));
    update.mockRejectedValue(new Error('Card não encontrado.'));
    show();
    await openEditor();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar card' }));
    expect(await screen.findByText('Card não encontrado.')).toBeInTheDocument();
    expect(screen.getByText('Editar card')).toBeInTheDocument();
  });

  it('mudar o assunto refaz a lista e as contagens ao fechar, e a página seguinte não pula card', async () => {
    cards.mockResolvedValueOnce(page([row(1), row(2)], 3, 2)).mockResolvedValueOnce(page([row(2), row(3)], 2)).mockResolvedValueOnce(page([row(2), row(3)], 2));
    show();
    await openEditor('Enunciado 2');
    fireEvent.change(screen.getByLabelText('Assunto (opcional)'), { target: { value: 'Concussão' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar card' }));
    expect(await screen.findByText('Direito Penal › Concussão')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Próximo' }));
    await waitFor(() => expect(card).toHaveBeenLastCalledWith('s1', 'c3'));
    expect(cards.mock.calls[1][1]).toMatchObject({ offset: 1 });
    expect(onMoved).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(onMoved).toHaveBeenCalledTimes(1));
    expect(cards.mock.calls[2][1]).toMatchObject({ offset: 0 });
  });

  it('card C/E mostra o gabarito e card aberto mostra a resposta no verso', async () => {
    cards.mockResolvedValue(page([row(1), row(2, { kind: 'open' })]));
    card.mockImplementation(async (_s, id) =>
      id === 'c1' ? detail(id, { kind: 'ce', answer: 'E', options: [] }) : detail(id, { kind: 'open', answer: null, options: [], back_html: 'Resposta aberta' }),
    );
    show();
    fireEvent.click(await screen.findByText('Enunciado 1'));
    expect(await screen.findByText('Errado')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Próximo' }));
    expect(await screen.findByText('Resposta aberta')).toBeInTheDocument();
  });
});
