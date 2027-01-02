import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockExamsApi } from '@/lib/mock-exams-api';
import type { PlanDetail } from '@/lib/plan-types';
import { plansApi } from '@/lib/plans-api';
import { flashcardTimeApi, formatClock, timerKey } from '@/lib/study-timer';
import { StudyTimer } from './study-timer';

const task = (id: string, over = {}) => ({
  id, assignment_id: 'a1', week_id: 'w1', kind: 'base', template_task_id: null, block_id: `b-${id}`, discipline_id: `d-${id}`,
  discipline_name: `Matéria ${id}`, cycle: 1, title: null, question_target: 20, links: [], instructions: null, replaces_task_id: null,
  position: 1, released: true, ...over,
});
const detail = {
  assignment: { id: 'a1', student_id: 's1', status: 'active', open_blocks: 0 },
  blocks: [],
  weeks: [{ id: 'w1', assignment_id: 'a1', number: 1, start_date: '2026-12-28', end_date: '2027-01-03', question_target: 60, essay_topic: 'Tema X', essay_submitted_at: null, essay_notes: null, released: true }],
  tasks: [task('1'), task('2', { locked: true }), task('3')],
  sessions: [{ id: 's', task_id: '3', student_id: 's1', session_date: '2026-12-28', correct: 1, wrong: 0, blank: 0, resolved: 1, notes: null, created_at: '2026-12-28' }],
  locked_weeks: 0, disciplines: [], today: '2027-01-01',
} as unknown as PlanDetail;

const onRegistered = vi.fn();
const mount = () => render(<StudyTimer userId="s1" onRegistered={onRegistered} />);
/** Cronômetro rodando há tantos minutos. */
const runningFor = (min: number) => window.localStorage.setItem(timerKey('s1'), JSON.stringify({ startedAt: Date.now() - min * 60_000, elapsed: 0 }));
const openDialog = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Pausar' }));
  return screen.findByRole('radio', { name: /Matéria 1/ });
};

beforeEach(() => {
  window.localStorage.clear();
  onRegistered.mockClear();
  vi.spyOn(plansApi, 'overview').mockResolvedValue({ templates: [], assignments: [{ id: 'a1', status: 'active' }] } as never);
  vi.spyOn(plansApi, 'get').mockResolvedValue(detail);
  vi.spyOn(plansApi, 'createSession').mockResolvedValue({} as never);
  vi.spyOn(plansApi, 'setEssay').mockResolvedValue(undefined);
  vi.spyOn(mockExamsApi, 'save').mockResolvedValue(undefined);
  vi.spyOn(flashcardTimeApi, 'today').mockResolvedValue([]);
  vi.spyOn(flashcardTimeApi, 'add').mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('cronômetro de estudo', () => {
  it('formata o relógio', () => {
    expect([0, 2_535_000, 5_140_000].map(formatClock)).toEqual(['00:00', '42:15', '1:25:40']);
  });

  it('continua contando depois de sair da página e voltar', () => {
    vi.useFakeTimers();
    const { unmount } = mount();
    fireEvent.click(screen.getByRole('button', { name: 'Iniciar o cronômetro' }));
    act(() => void vi.advanceTimersByTime(5_000));
    expect(screen.getByRole('timer').textContent).toBe('00:05');
    unmount();
    vi.advanceTimersByTime(60_000);
    mount();
    expect(screen.getByRole('timer').textContent).toBe('01:05');
  });

  it('ao pausar, mostra só o que está disponível e registra questões com o tempo corrigido', async () => {
    runningFor(42);
    mount();
    fireEvent.click(await openDialog());
    expect(screen.queryByRole('radio', { name: /Matéria 2|Matéria 3/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Questões' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Registrar e concluir bloco' }));
    expect(screen.getByRole('alert').textContent).toMatch(/acertos e erros/);
    expect(plansApi.createSession).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Minutos'), { target: { value: '40' } });
    fireEvent.change(screen.getByLabelText('Acertos'), { target: { value: '15' } });
    fireEvent.change(screen.getByLabelText('Erros'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Registrar e concluir bloco' }));
    await waitFor(() => expect(onRegistered).toHaveBeenCalled());
    expect(plansApi.createSession).toHaveBeenCalledWith({ task_id: '1', study_kind: 'questoes', correct: 15, wrong: 5, blank: 0, duration_minutes: 40 });
    expect(screen.getByRole('timer').textContent).toBe('00:00');
  });

  it('videoaula dispensa acertos e erros', async () => {
    runningFor(42);
    mount();
    fireEvent.click(await openDialog());
    fireEvent.click(screen.getByRole('button', { name: 'Videoaula' }));
    expect(screen.queryByLabelText('Acertos')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Registrar e concluir bloco' }));
    await waitFor(() => expect(plansApi.createSession).toHaveBeenCalledWith(expect.objectContaining({ study_kind: 'videoaula', duration_minutes: 42 })));
  });

  it('registra redação, flashcards e simulado com o tempo', async () => {
    runningFor(70);
    mount();
    await openDialog();
    fireEvent.click(screen.getByRole('radio', { name: /Redação da meta 1/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Registrar redação' }));
    await waitFor(() => expect(plansApi.setEssay).toHaveBeenCalledWith('w1', true, { minutes: 70 }));
    cleanup();

    runningFor(30);
    mount();
    await openDialog();
    fireEvent.click(screen.getByRole('radio', { name: /Flashcards/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Registrar tempo' }));
    await waitFor(() => expect(flashcardTimeApi.add).toHaveBeenCalledWith(30));
    cleanup();

    runningFor(200);
    mount();
    await openDialog();
    fireEvent.click(screen.getByRole('radio', { name: /Simulado/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    fireEvent.change(await screen.findByLabelText('Nome do simulado'), { target: { value: 'S1' } });
    fireEvent.change(screen.getByLabelText('Certas'), { target: { value: '70' } });
    expect(screen.getByLabelText('Minutos')).toHaveProperty('value', '20');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar simulado' }));
    await waitFor(() => expect(mockExamsApi.save).toHaveBeenCalledWith(expect.objectContaining({ title: 'S1', duration_minutes: 200 })));
  });

  it('redação já entregue hoje aparece, avisa e troca o tempo em vez de somar', async () => {
    const week = detail.weeks[0];
    vi.mocked(plansApi.get).mockResolvedValue({
      ...detail,
      weeks: [
        { ...week, essay_submitted_at: '2027-01-01T09:13:04.000Z', essay_minutes: 86 },
        { ...week, id: 'w2', number: 2, essay_topic: 'Tema Y' },
        // Entregue em outro dia: não aparece.
        { ...week, id: 'w3', number: 3, essay_topic: 'Tema Z', essay_submitted_at: '2026-12-30T09:00:00.000Z' },
      ],
    });
    runningFor(87);
    mount();
    await openDialog();
    expect(screen.queryByRole('radio', { name: /Redação da meta 3/ })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: /Redação da meta 2/ }));
    expect(screen.getByRole('note').textContent).toMatch(/já entregou hoje a redação da meta 1/);
    fireEvent.click(screen.getByRole('radio', { name: /Redação da meta 1 \(entregue hoje\)/ }));
    expect(screen.getByText(/já está registrada com 1h 26min/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Trocar o tempo da redação' }));
    await waitFor(() => expect(plansApi.setEssay).toHaveBeenCalledWith('w1', true, { minutes: 87 }));
  });

  it('falha ao registrar mantém o tempo; continuar usa o tempo corrigido', async () => {
    vi.mocked(flashcardTimeApi.add).mockRejectedValue(new Error('Sem conexão'));
    runningFor(30);
    mount();
    await openDialog();
    fireEvent.click(screen.getByRole('radio', { name: /Flashcards/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Registrar tempo' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Sem conexão');
    expect(onRegistered).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Minutos'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: /Continuar contando/ }));
    expect(screen.getByRole('timer').textContent).toBe('10:00');
  });
});
