import { describe, expect, it } from 'vitest';
import { examCapAt, formatInterval, previewAll, schedule, startOfDayInZone, type SrsFields } from './srs';

const NOW = new Date('2026-12-12T15:00:00.000Z');
const fresh = (): SrsFields => ({
  state: 'new',
  step: 0,
  ease: 2.5,
  interval_days: 0,
  due_at: NOW.toISOString(),
  reps: 0,
  lapses: 0,
});
const label = (c: SrsFields) => formatInterval(NOW, c.due_at);

describe('schedule (SM-2)', () => {
  it('card novo: Errei 1 min, Difícil 6 min, Bom 10 min, Fácil 4 dias', () => {
    const p = previewAll(fresh(), NOW);
    expect([label(p[1]), label(p[2]), label(p[3]), label(p[4])]).toEqual(['1 min', '6 min', '10 min', '4 dias']);
    expect(p[4].state).toBe('review');
    expect(p[3]).toMatchObject({ state: 'learning', step: 1 });
  });

  it('Bom no último passo forma o card com 1 dia', () => {
    const learning = { ...fresh(), state: 'learning' as const, step: 1 };
    const next = schedule(learning, 3, NOW);
    expect(next).toMatchObject({ state: 'review', interval_days: 1 });
    expect(label(next)).toBe('1 dia');
  });

  it('revisão multiplica pela facilidade; Difícil e Fácil ajustam a facilidade', () => {
    const review: SrsFields = { ...fresh(), state: 'review', interval_days: 3 };
    const p = previewAll(review, NOW);
    expect(p[2].interval_days).toBe(4);
    expect(p[2].ease).toBe(2.35);
    expect(p[3].interval_days).toBe(8);
    expect(p[4].interval_days).toBe(10);
    expect(p[4].ease).toBe(2.65);
  });

  it('erro numa revisão: reaprende em 10 min, facilidade cai e intervalo recomeça', () => {
    const review: SrsFields = { ...fresh(), state: 'review', interval_days: 20, ease: 2.5 };
    const lapsed = schedule(review, 1, NOW);
    expect(lapsed).toMatchObject({ state: 'relearning', ease: 2.3, lapses: 1, interval_days: 1 });
    expect(label(lapsed)).toBe('10 min');
    const back = schedule(lapsed, 3, new Date(Date.parse(lapsed.due_at)));
    expect(back).toMatchObject({ state: 'review', interval_days: 1 });
  });

  it('facilidade nunca fica abaixo de 1,3', () => {
    const review: SrsFields = { ...fresh(), state: 'review', interval_days: 5, ease: 1.35 };
    expect(schedule(review, 1, NOW).ease).toBe(1.3);
    expect(schedule(review, 2, NOW).ease).toBe(1.3);
  });

  it('nenhum intervalo passa do fim do dia da prova', () => {
    const cap = examCapAt('2026-12-20', 'America/Sao_Paulo')!;
    expect(cap).toBe('2026-12-21T03:00:00.000Z');
    const review: SrsFields = { ...fresh(), state: 'review', interval_days: 30 };
    const next = schedule(review, 3, NOW, cap);
    expect(next.due_at).toBe(cap);
    expect(next.interval_days).toBe(9);
    // Prova já passou: sem limite.
    const past = schedule(review, 3, NOW, '2026-01-01T03:00:00.000Z');
    expect(past.interval_days).toBe(75);
  });
});

describe('datas', () => {
  it('início do dia em São Paulo', () => {
    expect(startOfDayInZone('2026-12-12', 'America/Sao_Paulo')).toBe('2026-12-12T03:00:00.000Z');
  });

  it('formata intervalos', () => {
    const at = (ms: number) => new Date(NOW.getTime() + ms).toISOString();
    expect(formatInterval(NOW, at(90 * 86_400_000))).toBe('3 meses');
    expect(formatInterval(NOW, at(400 * 86_400_000))).toBe('1,1 anos');
    expect(formatInterval(NOW, at(3 * 3_600_000))).toBe('3 h');
  });
});
