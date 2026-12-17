// Ranking da mentoria (geral, por questões, horas e flashcards estudados). O aluno vê os colegas só pelo nome curto,
// sem ids; quem o mentor tirou do ranking não aparece para os alunos.
import { getTodayKey } from '../src/lib/domain';
import { computeStudentRank, normalizeRankSettings, rankInput, type RankSettings } from '../src/lib/rank';
import { buildRanking, RANKING_POINTS_PER_FLASHCARD, RANKING_POINTS_PER_HOUR, RANKING_POINTS_PER_QUESTION, rankingGroup, rankingShortName, type RankingResult } from '../src/lib/ranking';
import type { AuthUser } from './auth';
import { nowIso, type Db } from './db';
import { HttpError } from './http';
import { planStudy } from './plans';

export const RANKING_RPC_METHODS = ['getRanking', 'setRankingHidden'] as const;
export type RankingRpcMethod = (typeof RANKING_RPC_METHODS)[number];

type Row = Record<string, unknown>;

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

  async getRanking(): Promise<RankingResult> {
    const [students, groupRows, hiddenRows, logs, activities, topics, minutesRows, cardRows, settings, study] = await Promise.all([
      this.all("SELECT id, full_name FROM users WHERE role = 'student'"),
      this.all(
        `SELECT a.student_id, t.name FROM plan_assignments a JOIN plan_templates t ON t.id = a.template_id
         WHERE a.status = 'active'`,
      ),
      this.all('SELECT student_id FROM ranking_hidden'),
      this.all('SELECT student_id, topic_id, logged_date, total_questions, wrong_questions, blank_questions FROM study_logs'),
      this.all('SELECT student_id, is_completed FROM study_activities'),
      this.all('SELECT id, subject_id FROM topics'),
      this.all('SELECT student_id, COALESCE(SUM(duration_minutes), 0) AS minutes FROM plan_sessions GROUP BY student_id'),
      // Cada resposta dada a um flashcard conta como um flashcard estudado (inclui todo o histórico).
      this.all('SELECT student_id, COUNT(*) AS n FROM flashcard_reviews GROUP BY student_id'),
      this.rankSettings(),
      planStudy(this.db, null),
    ]);
    const groups = new Map(groupRows.map((r) => [String(r.student_id), rankingGroup(String(r.name))]));
    const hidden = new Set(hiddenRows.map((r) => String(r.student_id)));
    const minutes = new Map(minutesRows.map((r) => [String(r.student_id), Number(r.minutes) || 0]));
    const cards = new Map(cardRows.map((r) => [String(r.student_id), Number(r.n) || 0]));
    const today = getTodayKey();
    const topicList = topics.map((t) => ({ id: String(t.id), subject_id: String(t.subject_id) }));
    const entries = students.map((s) => {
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
        questions: input.logs.reduce((n, l) => n + l.total_questions, 0),
        minutes: minutes.get(id) ?? 0,
        flashcards: cards.get(id) ?? 0,
        hidden: hidden.has(id),
      };
    });
    const ranked = buildRanking(entries);
    if (this.isMentor) {
      return {
        points_per_question: RANKING_POINTS_PER_QUESTION,
        points_per_hour: RANKING_POINTS_PER_HOUR,
      points_per_flashcard: RANKING_POINTS_PER_FLASHCARD,
        rows: ranked.map((e) => ({
          student_id: e.student_id,
          name: e.full_name,
          group: e.group,
          rank: e.rank,
          questions: e.questions,
          minutes: e.minutes,
          flashcards: e.flashcards,
          points: e.points,
          position: e.position,
          hidden: e.hidden,
        })),
      };
    }
    return {
      points_per_question: RANKING_POINTS_PER_QUESTION,
      points_per_hour: RANKING_POINTS_PER_HOUR,
      points_per_flashcard: RANKING_POINTS_PER_FLASHCARD,
      rows: ranked
        .filter((e) => !e.hidden)
        .map((e) => ({
          name: rankingShortName(e.full_name),
          group: e.group,
          rank: e.rank,
          questions: e.questions,
          minutes: e.minutes,
          flashcards: e.flashcards,
          points: e.points,
          position: e.position,
          is_me: e.student_id === this.user.id,
        })),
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
