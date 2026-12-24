import { describe, expect, it } from 'vitest';
import { inboxItems, readyToRelease, suggestReviews, summaryPeriod, weeklySummaryText } from './mentor-tools';
import type { PlanBlock, PlanSession, PlanTask, ReleaseBacklog } from './plan-types';

const backlog: ReleaseBacklog = {
  open_tasks: 0,
  current_week: 1,
  weeks: [
    {
      id: 'w1',
      number: 1,
      start_date: '2026-12-14',
      end_date: '2026-12-20',
      released: false,
      hidden: [
        { id: 't1', discipline_name: 'Português', topic: 'Crase', ready: true },
        { id: 't2', discipline_name: 'Penal', topic: 'Furto', ready: false },
      ],
      no_caderno: [{ id: 't3', discipline_name: 'Civil', topic: 'Posse' }],
      ignored: 0,
      progress: { blocks_done: 0, blocks_total: 0, questions_done: 0, questions_target: 0 },
      open: [],
    },
  ],
};

describe('liberar o que está pronto', () => {
  it('pega só os blocos com caderno e abre a meta deles', () => {
    const r = readyToRelease(backlog);
    expect(r.taskIds).toEqual(['t1']);
    expect(r.weekIds).toEqual(['w1']);
    expect(r.waiting.map((w) => w.topic)).toEqual(['Furto', 'Posse']);
  });

  it('a fila põe sem tarefa aberta e aluno parado antes', () => {
    const items = inboxItems({
      backlog,
      signal: {
        student_id: 'a',
        student_name: 'Ana',
        assignment_id: 'p',
        last_activity: '2026-12-10',
        idle_days: 5,
        threshold: 65,
        low: [],
      },
      reviews: 2,
      unread: 1,
    });
    expect(items.map((i) => i.kind)).toEqual(['no_open_task', 'idle', 'ready', 'reviews', 'no_caderno', 'unread']);
  });
});

describe('revisões sugeridas', () => {
  const block: PlanBlock = {
    id: 'b1',
    assignment_id: 'p',
    template_block_id: null,
    discipline_id: 'd1',
    discipline_name: 'Português',
    discipline_position: 1,
    position: 1,
    topic: 'Crase',
    article_range: null,
  };
  const task = (id: string, kind: PlanTask['kind']): PlanTask => ({
    id,
    assignment_id: 'p',
    week_id: 'w1',
    kind,
    template_task_id: null,
    block_id: 'b1',
    discipline_id: 'd1',
    discipline_name: 'Português',
    cycle: 1,
    title: null,
    question_target: 20,
    links: [],
    instructions: null,
    replaces_task_id: null,
    position: 0,
    released: true,
  });
  const session = (taskId: string, correct: number, wrong: number, date = '2026-12-15'): PlanSession => ({
    id: `s-${taskId}-${date}`,
    task_id: taskId,
    student_id: 'a',
    session_date: date,
    correct,
    wrong,
    blank: 0,
    resolved: correct + wrong,
    notes: null,
    created_at: `${date}T10:00:00Z`,
  });

  it('sugere 30 questões abaixo de 50% e some com revisão pendente', () => {
    const base = task('t1', 'base');
    const plan = { blocks: [block], tasks: [base], sessions: [session('t1', 8, 22)] };
    const [s] = suggestReviews(plan, 65, '2026-12-20');
    expect(s).toMatchObject({ discipline: 'Português', questions: 30, resolved: 30, correct: 8 });
    expect(s.instructions).toContain('27%');
    const pending = { ...plan, tasks: [base, task('r1', 'review')] };
    expect(suggestReviews(pending, 65, '2026-12-20')).toHaveLength(0);
  });

  it('revisão concluída há poucos dias segura a sugestão', () => {
    const plan = {
      blocks: [block],
      tasks: [task('t1', 'base'), task('r1', 'review')],
      sessions: [session('t1', 12, 18), session('r1', 5, 5, '2026-12-18')],
    };
    expect(suggestReviews(plan, 65, '2026-12-20')).toHaveLength(0);
    expect(suggestReviews(plan, 65, '2026-12-30')).toHaveLength(1);
  });
});

describe('resumo semanal', () => {
  it('períodos: últimos 7 dias e semana passada de segunda a domingo', () => {
    expect(summaryPeriod('last7', '2026-12-20')).toEqual({ start: '2026-12-14', end: '2026-12-20' });
    // 20/12/2026 é domingo: a semana passada é de 07/12 a 13/12.
    expect(summaryPeriod('prevweek', '2026-12-20')).toEqual({ start: '2026-12-07', end: '2026-12-13' });
    expect(summaryPeriod('prevweek', '2026-12-21')).toEqual({ start: '2026-12-14', end: '2026-12-20' });
  });

  it('monta o texto do WhatsApp com totais, matérias, meta e comentário', () => {
    const text = weeklySummaryText(
      {
        student_name: 'Ana Souza',
        start: '2026-12-14',
        end: '2026-12-20',
        resolved: 400,
        correct: 300,
        minutes: 390,
        active_days: 5,
        flashcards: 0,
        disciplines: [
          { name: 'Penal', resolved: 100, correct: 50 },
          { name: 'Português', resolved: 300, correct: 250 },
        ],
        blocks_done: 3,
        week: { number: 2, progress: 0.654, blocks_done: 3, blocks_total: 8 },
      },
      'Boa semana!',
    );
    expect(text).toContain('*Resumo da semana de Ana* (14/12 a 20/12)');
    expect(text).toContain('400 questões · 75% de acerto');
    expect(text).toContain('6h30 de estudo · 5 dias com registro');
    expect(text.indexOf('Português')).toBeLessThan(text.indexOf('Penal'));
    expect(text).toContain('Meta 2: 65% (3 de 8 blocos)');
    expect(text.endsWith('Boa semana!')).toBe(true);
    expect(text).not.toContain('flashcards');
  });
});
