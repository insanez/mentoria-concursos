// Agendamento dos flashcards no estilo do Anki (SM-2), puro e usado no Worker e no navegador.
//
// Card novo / aprendendo: passos de 1 min e 10 min. Errei volta ao 1º passo; Difícil repete
// o passo; Bom avança (depois do último passo o card "forma" com 1 dia); Fácil forma com 4 dias.
// Card em revisão: Bom multiplica o intervalo pela facilidade (começa em 2,5), Difícil por 1,2
// (e a facilidade cai 0,15), Fácil pela facilidade × 1,3 (e ela sobe 0,15). Errei faz o card
// reaprender (passo de 10 min), a facilidade cai 0,2 e o intervalo recomeça em 1 dia.
// Nenhum intervalo passa do fim do dia da prova (capAt), se ele ainda não passou.

export type CardState = 'new' | 'learning' | 'review' | 'relearning';
/** 1 = Errei, 2 = Difícil, 3 = Bom, 4 = Fácil. */
export type Rating = 1 | 2 | 3 | 4;

export interface SrsFields {
  state: CardState;
  step: number;
  ease: number;
  interval_days: number;
  due_at: string;
  reps: number;
  lapses: number;
}

export const SRS = {
  learningSteps: [1, 10],
  relearningSteps: [10],
  graduatingInterval: 1,
  easyInterval: 4,
  startingEase: 2.5,
  minEase: 1.3,
  hardMultiplier: 1.2,
  easyBonus: 1.3,
  maxInterval: 36500,
} as const;

const MINUTE = 60_000;
const DAY = 86_400_000;

export const RATING_LABELS: Record<Rating, string> = { 1: 'Errei', 2: 'Difícil', 3: 'Bom', 4: 'Fácil' };

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Próximo estado do card depois da resposta. */
export function schedule(
  card: SrsFields,
  rating: Rating,
  now: Date,
  capAt?: string | null,
): SrsFields {
  const t = now.getTime();
  const next: SrsFields = { ...card, reps: card.reps + 1 };
  const inMinutes = (min: number) => new Date(t + min * MINUTE).toISOString();
  const inDays = (days: number) => {
    let ivl = Math.min(SRS.maxInterval, Math.max(1, Math.round(days)));
    let due = t + ivl * DAY;
    const cap = capAt ? Date.parse(capAt) : NaN;
    if (Number.isFinite(cap) && cap > t && due > cap) {
      due = cap;
      ivl = Math.max(1, Math.round((cap - t) / DAY));
    }
    next.interval_days = ivl;
    next.due_at = new Date(due).toISOString();
  };
  const graduate = (days: number) => {
    next.state = 'review';
    next.step = 0;
    inDays(days);
  };

  if (card.state === 'new' || card.state === 'learning') {
    const steps = SRS.learningSteps;
    const step = card.state === 'new' ? 0 : Math.min(card.step, steps.length - 1);
    next.ease = card.state === 'new' ? SRS.startingEase : card.ease;
    if (rating === 1) {
      next.state = 'learning';
      next.step = 0;
      next.due_at = inMinutes(steps[0]);
    } else if (rating === 2) {
      next.state = 'learning';
      next.step = step;
      // No 1º passo, o Difícil fica entre o 1º e o 2º passo (como no Anki).
      const delay = step === 0 && steps.length > 1 ? (steps[0] + steps[1]) / 2 : steps[step];
      next.due_at = inMinutes(Math.round(delay));
    } else if (rating === 3) {
      if (step + 1 >= steps.length) graduate(SRS.graduatingInterval);
      else {
        next.state = 'learning';
        next.step = step + 1;
        next.due_at = inMinutes(steps[step + 1]);
      }
    } else {
      graduate(SRS.easyInterval);
    }
    return next;
  }

  if (card.state === 'relearning') {
    const steps = SRS.relearningSteps;
    const step = Math.min(card.step, steps.length - 1);
    if (rating === 1) {
      next.step = 0;
      next.due_at = inMinutes(steps[0]);
    } else if (rating === 2) {
      next.step = step;
      next.due_at = inMinutes(Math.round(steps[step] * 1.5));
    } else if (rating === 3) {
      if (step + 1 >= steps.length) graduate(Math.max(1, card.interval_days));
      else {
        next.step = step + 1;
        next.due_at = inMinutes(steps[step + 1]);
      }
    } else {
      graduate(Math.max(1, card.interval_days) + 1);
    }
    return next;
  }

  // Revisão
  const ivl = Math.max(1, card.interval_days);
  if (rating === 1) {
    next.lapses = card.lapses + 1;
    next.ease = round2(Math.max(SRS.minEase, card.ease - 0.2));
    next.state = 'relearning';
    next.step = 0;
    next.interval_days = 1;
    next.due_at = inMinutes(SRS.relearningSteps[0]);
    return next;
  }
  const hard = Math.max(ivl + 1, ivl * SRS.hardMultiplier);
  const good = Math.max(Math.round(hard) + 1, ivl * card.ease);
  const easy = Math.max(Math.round(good) + 1, ivl * card.ease * SRS.easyBonus);
  if (rating === 2) {
    next.ease = round2(Math.max(SRS.minEase, card.ease - 0.15));
    inDays(hard);
  } else if (rating === 3) {
    inDays(good);
  } else {
    next.ease = round2(card.ease + 0.15);
    inDays(easy);
  }
  next.state = 'review';
  next.step = 0;
  return next;
}

/** Texto curto do intervalo até `due`, como nos botões do Anki: "10 min", "1 dia", "2,5 meses". */
export function formatInterval(fromIso: string | Date, dueIso: string): string {
  const from = typeof fromIso === 'string' ? Date.parse(fromIso) : fromIso.getTime();
  const ms = Math.max(0, Date.parse(dueIso) - from);
  const min = Math.round(ms / MINUTE);
  if (min < 60) return `${Math.max(1, min)} min`;
  const hours = ms / 3_600_000;
  if (hours < 20) return `${Math.round(hours)} h`;
  const days = Math.round(ms / DAY);
  if (days < 30) return days === 1 ? '1 dia' : `${days} dias`;
  const fmt = (n: number) => (Math.round(n * 10) / 10).toLocaleString('pt-BR');
  if (days < 365) {
    const months = days / 30;
    return months < 1.05 ? '1 mês' : `${fmt(months)} meses`;
  }
  const years = days / 365;
  return years < 1.05 ? '1 ano' : `${fmt(years)} anos`;
}

/** Os quatro próximos agendamentos, para mostrar nos botões antes da resposta. */
export function previewAll(card: SrsFields, now: Date, capAt?: string | null): Record<Rating, SrsFields> {
  return {
    1: schedule(card, 1, now, capAt),
    2: schedule(card, 2, now, capAt),
    3: schedule(card, 3, now, capAt),
    4: schedule(card, 4, now, capAt),
  };
}

// ---------------------------------------------------------------------------
// Datas no fuso do app (America/Sao_Paulo)
// ---------------------------------------------------------------------------

export function zoneOffsetMs(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

export function addDaysIso(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Instante (ISO) em que começa o dia `date` (YYYY-MM-DD) no fuso informado. */
export function startOfDayInZone(date: string, timeZone: string): string {
  const guess = Date.parse(`${date}T00:00:00Z`);
  const offset = zoneOffsetMs(new Date(guess), timeZone);
  return new Date(guess - offset).toISOString();
}

/** Fim do dia da prova (início do dia seguinte), usado como limite dos intervalos. */
export function examCapAt(examDate: string | null | undefined, timeZone: string): string | null {
  if (!examDate || !/^\d{4}-\d{2}-\d{2}$/.test(examDate)) return null;
  return startOfDayInZone(addDaysIso(examDate, 1), timeZone);
}
