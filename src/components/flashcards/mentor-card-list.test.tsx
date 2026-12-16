import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MentorCardDetail, MentorCardPage, MentorCardRow } from '@/lib/flashcard-types';
import { flashcardsApi } from '@/lib/flashcards-api';
import { MentorCardList } from './mentor-card-list';

vi.mock('@/lib/flashcards-api', () => ({ flashcardsApi: { mentorCards: vi.fn(), mentorCard: vi.fn() } }));
const cards = vi.mocked(flashcardsApi.mentorCards);
const card = vi.mocked(flashcardsApi.mentorCard);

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
  card.mockImplementation(async (_s, id) => detail(id));
});
const show = () => render(<MentorCardList studentId="s1" subject="Direito Penal" topic="Peculato" />);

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
