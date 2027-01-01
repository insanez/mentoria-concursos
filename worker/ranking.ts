// Ranking da mentoria: geral, disputa da semana e troféus do mês, com os mesmos pontos. O aluno vê os colegas só pelo nome curto,
// sem ids; quem o mentor tirou do ranking não aparece para os alunos.
import { addDaysToKey, getTodayKey } from '../src/lib/domain';
import { PLAN_TIMEZONE, todayInZone } from '../src/lib/plan-calc';
import { computeStudentRank, normalizeRankSettings, rankInput, type RankSettings } from '../src/lib/rank';
import {
  buildRanking,
  closedMonths,
  closedWeeks,
  FLASHCARD_ONCE_PER_DAY_FROM,
  isMonthFinal,
  isWeekFinal,
  monthRange,
  RANKING_POINTS_PER_ESSAY,
  RANKING_POINTS_PER_FLASHCARD,
  RANKING_POINTS_PER_HOUR,
  RANKING_POINTS_PER_MOCK_EXAM,
  RANKING_POINTS_PER_QUESTION,
  rankingGroup,
  rankingShortName,
  weekRange,
  type DateRange,
  type RankingEntry,
  type RankingResult,
  type RankingRow,
  type RankingTrophy,
  type RankingTrophyMonth,
  type TrophyCount,
} from '../src/lib/ranking';
import type { AuthUser } from './auth';
import { nowIso, type Db } from './db';
import { HttpError } from './http';
import { photoIds } from './photos';
import { planStudy } from './plans';

export const RANKING_RPC_METHODS = ['getRanking', 'setRankingHidden'] as const;
export type RankingRpcMethod = (typeof RANKING_RPC_METHODS)[number];

type Row = Record<string, unknown>;

/** O que o aluno fez num dia (uma linha por origem; a soma dá o período). */
interface DayActivity {
  date: string;
  questions?: number;
  minutes?: number;
  flashcards?: number;
  essays?: number;
  mock_exams?: number;
}

type StudentActivity = Pick<RankingEntry, 'student_id' | 'full_name' | 'group' | 'rank' | 'hidden'> & { days: DayActivity[] };

/** Totais de um período (null = tudo, desde o começo). */
function entryIn({ days, ...student }: StudentActivity, range: DateRange | null): RankingEntry {
  const total = { questions: 0, minutes: 0, flashcards: 0, essays: 0, mock_exams: 0 };
  for (const d of days) {
    if (range && (d.date < range.start || d.date > range.end)) continue;
    total.questions += d.questions ?? 0;
    total.minutes += d.minutes ?? 0;
    total.flashcards += d.flashcards ?? 0;
    total.essays += d.essays ?? 0;
    total.mock_exams += d.mock_exams ?? 0;
  }
  return { ...student, ...total };
}

export class RankingService {
  private readonly db: Db;
  private readonly user: AuthUser;

  constructor(db: Db, user: AuthUser) {
    this.db = db;
    this.user = user;
  }

  private get isMentor() {
    return this.user.role === 'mentor';
  }

  private async all(sql: string): Promise<Row[]> {
    return (await this.db.prepare(sql).all<Row>()).results ?? [];
  }

  private async rankSettings(): Promise<RankSettings> {
    const row = await this.db.prepare('SELECT config FROM rank_settings WHERE id = 1').first<{ config: string }>();
    try {
      return normalizeRankSettings(row ? JSON.parse(String(row.config)) : null);
    } catch {
      return normalizeRankSettings(null);
    }
  }

  private async loadActivity(): Promise<StudentActivity[]> {
    const [students, groupRows, hiddenRows, logs, activities, topics, minutesRows, cardRows, essayRows, mockRows, settings, study] = await Promise.all([
      this.all("SELECT id, full_name FROM users WHERE role = 'student'"),
      this.all(
        `SELECT a.student_id, t.name FROM plan_assignments a JOIN plan_templates t ON t.id = a.template_id
         WHERE a.status = 'active'`,
      ),
      this.all('SELECT student_id FROM ranking_hidden'),
      this.all('SELECT student_id, topic_id, logged_date, total_questions, wrong_questions, blank_questions FROM study_logs'),
      this.all('SELECT student_id, is_completed FROM study_activities'),
      this.all('SELECT id, subject_id FROM topics'),
      this.all('SELECT student_id, session_date AS day, COALESCE(SUM(duration_minutes), 0) AS n FROM plan_sessions GROUP BY student_id, session_date'),
      // Cada card conta uma vez por dia; antes de FLASHCARD_ONCE_PER_DAY_FROM, cada resposta contava.
      this.all(
        `SELECT student_id, date(reviewed_at, '-3 hours') AS day,
           COUNT(DISTINCT CASE WHEN reviewed_at >= '${FLASHCARD_ONCE_PER_DAY_FROM}' THEN card_id ELSE id END) AS n
         FROM flashcard_reviews GROUP BY 1, 2`,
      ),
      // Uma redação por meta do plano, de todos os planos do aluno, no dia em que foi marcada.
      this.all(
        `SELECT a.student_id, date(w.essay_submitted_at, '-3 hours') AS day, COUNT(*) AS n FROM plan_weeks w JOIN plan_assignments a ON a.id = w.assignment_id
         WHERE w.essay_submitted_at IS NOT NULL AND w.essay_topic IS NOT NULL GROUP BY 1, 2`,
      ),
      this.all('SELECT student_id, exam_date AS day, COUNT(*) AS n FROM mock_exams GROUP BY student_id, exam_date'),
      this.rankSettings(),
      planStudy(this.db, null),
    ]);
    const groups = new Map(groupRows.map((r) => [String(r.student_id), rankingGroup(String(r.name))]));
    const hidden = new Set(hiddenRows.map((r) => String(r.student_id)));
    const daysOf = (rows: Row[], id: string, field: 'minutes' | 'flashcards' | 'essays' | 'mock_exams'): DayActivity[] =>
      rows.filter((r) => r.student_id === id).map((r) => ({ date: String(r.day), [field]: Number(r.n) || 0 }));
    const today = getTodayKey();
    const topicList = topics.map((t) => ({ id: String(t.id), subject_id: String(t.subject_id) }));
    return students.map((s) => {
      const id = String(s.id);
      const input = rankInput(
        id,
        {
          logs: logs
            .filter((l) => l.student_id === id)
            .map((l) => ({
              topic_id: String(l.topic_id),
              logged_date: String(l.logged_date),
              total_questions: Number(l.total_questions) || 0,
              wrong_questions: Number(l.wrong_questions) || 0,
              blank_questions: Number(l.blank_questions) || 0,
            })),
          activities: activities.filter((a) => a.student_id === id).map((a) => ({ is_completed: Number(a.is_completed) === 1 })),
          topics: topicList,
        },
        study,
      );
      const rank = computeStudentRank(input.logs, input.activities, input.topics, today, settings).rank;
      return {
        student_id: id,
        full_name: String(s.full_name),
        group: groups.get(id) ?? null,
        rank,
        hidden: hidden.has(id),
        days: [
          ...input.logs.map((l) => ({ date: l.logged_date, questions: l.total_questions })),
          ...daysOf(minutesRows, id, 'minutes'),
          // Tempo de simulado, redação e flashcards.
          ...(study.times ?? []).filter((t) => t.student_id === id).map((t) => ({ date: t.date, minutes: t.minutes })),
          ...daysOf(cardRows, id, 'flashcards'),
          ...daysOf(essayRows, id, 'essays'),
          ...daysOf(mockRows, id, 'mock_exams'),
        ],
      };
    });
  }

  /** Linhas do ranking como quem pede pode ver: o aluno não recebe ids, nomes completos nem quem está fora. */
  private rows(ranked: ReturnType<typeof buildRanking>, photos: Record<string, string>, trophies?: Map<string, TrophyCount>, crowns?: Map<string, number>): RankingRow[] {
    return ranked
      .filter((e) => this.isMentor || !e.hidden)
      .map((e) => ({
        ...(this.isMentor ? { student_id: e.student_id, hidden: e.hidden } : { is_me: e.student_id === this.user.id }),
        name: this.nameOf(e),
        group: e.group,
        rank: e.rank,
        ...(photos[e.student_id] ? { photo: photos[e.student_id] } : {}),
        questions: e.questions,
        minutes: e.minutes,
        flashcards: e.flashcards,
        essays: e.essays,
        mock_exams: e.mock_exams,
        points: e.points,
        position: e.position,
        ...(trophies?.has(e.student_id) ? { trophies: trophies.get(e.student_id) } : {}),
        ...(crowns?.has(e.student_id) ? { crowns: crowns.get(e.student_id) } : {}),
      }));
  }

  private nameOf(e: { full_name: string }): string {
    return this.isMentor ? e.full_name : rankingShortName(e.full_name);
  }

  private trophy(e: Pick<RankingEntry, 'student_id' | 'full_name' | 'group'>, place: number, points: number): RankingTrophy {
    return { place, name: this.nameOf(e), group: e.group, points, ...(this.isMentor ? {} : { is_me: e.student_id === this.user.id }) };
  }

  /**
   * Troféus dos meses encerrados. O mês definitivo é gravado na primeira vez que alguém abre o
   * ranking depois do fechamento e não muda mais; no dia 1º o mês anterior ainda é calculado na hora.
   */
  private async trophies(students: StudentActivity[], today: string): Promise<{ months: RankingTrophyMonth[]; counts: Map<string, TrophyCount> }> {
    const months = closedMonths(today);
    const counts = new Map<string, TrophyCount>();
    if (months.length === 0) return { months: [], counts };
    const readSaved = () => this.all('SELECT month, place, student_id, points FROM ranking_trophies ORDER BY month, place');
    let saved = await readSaved();
    const top3 = (month: string) =>
      buildRanking(students.map((s) => entryIn(s, monthRange(month))))
        .filter((e) => e.position !== null && e.position <= 3 && e.points > 0);
    const inserts = months
      .filter((m) => isMonthFinal(m, today) && !saved.some((r) => r.month === m))
      .flatMap((m) =>
        top3(m).map((e) =>
          this.db
            .prepare('INSERT OR IGNORE INTO ranking_trophies (month, place, student_id, points, awarded_at) VALUES (?, ?, ?, ?, ?)')
            .bind(m, e.position, e.student_id, e.points, nowIso()),
        ),
      );
    if (inserts.length > 0) {
      await this.db.batch(inserts);
      saved = await readSaved();
    }
    for (const r of saved) {
      const count = counts.get(String(r.student_id)) ?? [0, 0, 0];
      count[Number(r.place) - 1] += 1;
      counts.set(String(r.student_id), count);
    }
    const byId = new Map(students.map((s) => [s.student_id, s]));
    const result = months
      .map((month): RankingTrophyMonth => {
        if (!isMonthFinal(month, today)) {
          return { month, final: false, winners: top3(month).map((e) => this.trophy(e, e.position!, e.points)) };
        }
        const winners = saved.flatMap((r) => {
          const s = r.month === month ? byId.get(String(r.student_id)) : undefined;
          // Quem o mentor tirou do ranking depois continua com o troféu, mas os alunos não o veem.
          if (!s || (s.hidden && !this.isMentor)) return [];
          return [this.trophy(s, Number(r.place), Number(r.points))];
        });
        return { month, final: true, winners };
      })
      .filter((m) => m.winners.length > 0);
    return { months: result, counts };
  }

  /**
   * Coroas das semanas encerradas: gravadas na primeira abertura do ranking a partir da terça-feira
   * e fixas depois. Na segunda, o 1º lugar da semana passada ainda é calculado na hora.
   */
  private async crowns(students: StudentActivity[], today: string) {
    const winner = (week: string) => {
      const first = buildRanking(students.map((s) => entryIn(s, weekRange(week))))[0];
      return first && first.position === 1 && first.points > 0 ? first : null;
    };
    const readSaved = () => this.all('SELECT week_start, student_id, points FROM ranking_crowns');
    let saved = await readSaved();
    const inserts = closedWeeks(today)
      .filter((w) => isWeekFinal(w, today) && !saved.some((r) => r.week_start === w))
      .flatMap((w) => {
        const e = winner(w);
        if (!e) return [];
        return [
          this.db
            .prepare('INSERT OR IGNORE INTO ranking_crowns (week_start, student_id, points, awarded_at) VALUES (?, ?, ?, ?)')
            .bind(w, e.student_id, e.points, nowIso()),
        ];
      });
    if (inserts.length > 0) {
      await this.db.batch(inserts);
      saved = await readSaved();
    }
    const counts = new Map<string, number>();
    for (const r of saved) counts.set(String(r.student_id), (counts.get(String(r.student_id)) ?? 0) + 1);

    const lastWeek = addDaysToKey(weekRange(today).start, -7);
    const lastFinal = isWeekFinal(lastWeek, today);
    const crown = saved.find((r) => r.week_start === lastWeek);
    const champion = lastFinal ? students.find((s) => s.student_id === crown?.student_id) : winner(lastWeek);
    const points = champion && 'points' in champion ? champion.points : Number(crown?.points);
    // Quem o mentor tirou do ranking depois não aparece para os alunos.
    const last = champion && (this.isMentor || !champion.hidden) ? this.trophy(champion, 1, points) : null;
    return { counts, last, lastFinal };
  }

  async getRanking(): Promise<RankingResult> {
    const [students, photos] = await Promise.all([this.loadActivity(), photoIds(this.db, null)]);
    const today = todayInZone(PLAN_TIMEZONE);
    const ranking = (range: DateRange | null) => buildRanking(students.map((s) => entryIn(s, range)));
    // Sessão com data futura só entra na semana e no mês quando o dia chegar.
    const untilToday = (r: DateRange): DateRange => ({ start: r.start, end: r.end < today ? r.end : today });
    const week = weekRange(today);
    const month = today.slice(0, 7);
    const [trophies, crowns] = await Promise.all([this.trophies(students, today), this.crowns(students, today)]);
    return {
      rows: this.rows(ranking(null), photos, trophies.counts, crowns.counts),
      today,
      week: {
        ...week,
        rows: this.rows(ranking(untilToday(week)), photos),
        last_champion: crowns.last,
        last_final: crowns.lastFinal,
      },
      month: { month, end: monthRange(month).end, rows: this.rows(ranking(untilToday(monthRange(month))), photos) },
      trophies: trophies.months,
      points_per_question: RANKING_POINTS_PER_QUESTION,
      points_per_hour: RANKING_POINTS_PER_HOUR,
      points_per_flashcard: RANKING_POINTS_PER_FLASHCARD,
      points_per_essay: RANKING_POINTS_PER_ESSAY,
      points_per_mock_exam: RANKING_POINTS_PER_MOCK_EXAM,
    };
  }

  /** Só o mentor tira ou põe um aluno no ranking. */
  async setRankingHidden(studentId: unknown, hide: unknown): Promise<void> {
    if (!this.isMentor) throw new HttpError(403, 'Apenas o mentor muda quem aparece no ranking.');
    if (typeof studentId !== 'string' || !studentId) throw new HttpError(400, 'Aluno inválido.');
    const st = await this.db.prepare("SELECT id FROM users WHERE id = ? AND role = 'student'").bind(studentId).first();
    if (!st) throw new HttpError(404, 'Aluno não encontrado.');
    if (hide === true) {
      await this.db
        .prepare('INSERT OR IGNORE INTO ranking_hidden (student_id, hidden_at) VALUES (?, ?)')
        .bind(studentId, nowIso())
        .run();
    } else {
      await this.db.prepare('DELETE FROM ranking_hidden WHERE student_id = ?').bind(studentId).run();
    }
  }
}
