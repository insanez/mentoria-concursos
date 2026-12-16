import { describe, expect, it } from 'vitest';
import {
  computeAccuracyPercent,
  computeCorrectQuestions,
  computeOverallSummary,
  computeStudentRankProfile,
  computeSubjectMetricsMap,
  computeTopicMetricsMap,
  computeWeeklyEvolution,
  getWeekDays,
  getWeekStart,
  parseSyllabusText,
} from './domain';
import type {
  StudyActivity,
  StudyLog,
  Subject,
  Topic,
} from '../types/database';

function makeTopic(partial: Partial<Topic> & { id: string; subject_id: string; title: string }): Topic {
  return {
    parent_id: null,
    status: 'nao_iniciado',
    manual_revisions: 0,
    manual_last_studied_at: null,
    links: [],
    notes: '',
    sort_order: 0,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    ...partial,
  };
}

function makeLog(partial: Partial<StudyLog> & { id: string; topic_id: string }): StudyLog {
  return {
    student_id: 'student-1',
    activity_id: null,
    logged_date: '2026-12-02',
    total_questions: 0,
    wrong_questions: 0,
    blank_questions: 0,
    notes: '',
    marks_theory_done: false,
    created_by: 'student-1',
    created_at: '2026-12-02T10:00:00Z',
    updated_at: '2026-12-02T10:00:00Z',
    ...partial,
  };
}

describe('domain calculations', () => {
  it('computes correct questions and weighted accuracy accurately', () => {
    expect(computeCorrectQuestions(50, 10, 0)).toBe(40);
    expect(computeAccuracyPercent(50, 40)).toBe(80);
    expect(computeCorrectQuestions(50, 10, 5)).toBe(35);
    expect(computeAccuracyPercent(50, 35)).toBe(70);
    expect(computeAccuracyPercent(0, 0)).toBeNull();
  });

  it('computes overall accuracy by total correct / total questions (not simple average)', () => {
    const topics: Topic[] = [
      makeTopic({ id: 't1', subject_id: 's1', title: 'Assunto A', status: 'estudado' }),
      makeTopic({ id: 't2', subject_id: 's1', title: 'Assunto B', status: 'em_andamento' }),
    ];
    // t1: 10/10 = 100%, t2: 50/100 = 50%. Simple avg = 75%, weighted = 60/110 = 54.5%
    const logs: StudyLog[] = [
      makeLog({ id: 'l1', topic_id: 't1', logged_date: '2026-12-02', total_questions: 10, wrong_questions: 0 }),
      makeLog({ id: 'l2', topic_id: 't2', logged_date: '2026-12-02', total_questions: 100, wrong_questions: 50 }),
    ];

    const summary = computeOverallSummary(topics, [], logs, '2026-12-02');
    expect(summary.totalQuestions).toBe(110);
    expect(summary.totalCorrect).toBe(60);
    expect(summary.totalWrong).toBe(50);
    expect(summary.overallAccuracy).toBe(54.5);
    expect(summary.editalPercent).toBe(50);
  });

  it('does not double count questions across parent topics, subtopics, and subjects', () => {
    const subjects: Subject[] = [
      { id: 's1', exam_id: 'e1', name: 'Direito Penal', sort_order: 0, created_at: '' },
    ];
    const topics: Topic[] = [
      makeTopic({ id: 'parent', subject_id: 's1', title: 'Teoria do Crime', status: 'em_andamento' }),
      makeTopic({ id: 'sub1', subject_id: 's1', parent_id: 'parent', title: 'Fato típico', status: 'estudado' }),
      makeTopic({ id: 'sub2', subject_id: 's1', parent_id: 'parent', title: 'Ilicitude', status: 'nao_iniciado' }),
    ];
    const activities: StudyActivity[] = [
      {
        id: 'a1',
        student_id: 'student-1',
        topic_id: 'sub1',
        scheduled_date: null,
        activity_type: 'revisao',
        target_questions: 20,
        links: [],
        guidance: '',
        is_completed: true,
        completed_at: '2026-12-01',
        theory_marked_studied: false,
        student_notes: '',
        sort_order: 0,
        created_at: '',
        updated_at: '',
      },
    ];
    const logs: StudyLog[] = [
      makeLog({ id: 'l1', topic_id: 'sub1', activity_id: 'a1', logged_date: '2026-12-01', total_questions: 25, wrong_questions: 5 }),
      makeLog({ id: 'l2', topic_id: 'parent', logged_date: '2026-12-02', total_questions: 15, wrong_questions: 3 }),
    ];

    const tm = computeTopicMetricsMap(topics, activities, logs);
    const sm = computeSubjectMetricsMap(subjects, topics, tm);
    const pen = sm.get('s1')!;

    expect(tm.get('sub1')?.revisions).toBe(1);
    expect(tm.get('sub1')?.totalQuestions).toBe(25);
    expect(pen.totalQuestions).toBe(40); // 25 + 15, never duplicated
    expect(pen.correctQuestions).toBe(32);
    expect(pen.accuracyPercent).toBe(80);
    // Leaf topics are sub1 and sub2 (parent has children), 1 of 2 studied = 50%
    expect(pen.totalTopics).toBe(2);
    expect(pen.studiedTopics).toBe(1);
    expect(pen.completionPercent).toBe(50);
  });

  it('calculates Monday-to-Sunday week boundaries and weekly evolution correctly', () => {
    // 2026-12-02 is Wednesday; Monday is 2026-11-30
    const weekStart = getWeekStart('2026-12-02');
    expect(weekStart).toBe('2026-11-30');
    const days = getWeekDays(weekStart);
    expect(days).toHaveLength(7);
    expect(days[0]).toBe('2026-11-30');
    expect(days[6]).toBe('2026-12-06');

    const logs: StudyLog[] = [
      makeLog({ id: 'w1', topic_id: 't1', logged_date: '2026-11-25', total_questions: 40, wrong_questions: 10 }),
      makeLog({ id: 'w2', topic_id: 't1', logged_date: '2026-12-01', total_questions: 50, wrong_questions: 5 }),
    ];
    const evo = computeWeeklyEvolution(logs);
    expect(evo).toHaveLength(2);
    expect(evo[0].accuracyPercent).toBe(75);
    expect(evo[1].accuracyPercent).toBe(90);
  });

  it('parses pasted syllabus text into disciplines, topics, and subtopics', () => {
    const sample = `
Direito Penal:
- Aplicação da lei penal.
- Teoria do crime.
  * Fato típico
  * Ilicitude
- Concurso de pessoas.

Informática
1. Segurança da informação
1.1 Criptografia e protocolos
2. Redes de computadores
    `;
    const parsed = parseSyllabusText(sample);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].name).toBe('Direito Penal');
    expect(parsed[0].topics).toHaveLength(3);
    expect(parsed[0].topics[1].title).toBe('Teoria do crime');
    expect(parsed[0].topics[1].subtopics).toEqual(['Fato típico', 'Ilicitude']);
    expect(parsed[1].name).toBe('Informática');
    expect(parsed[1].topics[0].title).toBe('Segurança da informação');
    expect(parsed[1].topics[0].subtopics).toEqual(['Criptografia e protocolos']);
  });

  it('parses Cebraspe inline paragraphs, ALL-CAPS headers, PDF line breaks, and semicolons', () => {
    const cebraspe = `
CONHECIMENTOS BÁSICOS
LÍNGUA PORTUGUESA
1 Compreensão e interpretação de textos de gêneros
variados. 2 Reconhecimento de tipos e gêneros textuais.
3 Ortografia oficial: emprego das letras e acentuação gráfica.

DIREITO PENAL: 1 Aplicação da lei penal. 1.1 Princípios da legalidade
e da anterioridade. 2 Teoria do crime. 2.1 Fato típico e ilicitude.

NOÇÕES DE INFORMÁTICA: Sistemas operacionais (Windows e Linux); Segurança da informação; Redes de computadores.
    `;
    const parsed = parseSyllabusText(cebraspe);
    expect(parsed.map((p) => p.name)).toEqual([
      'LÍNGUA PORTUGUESA',
      'DIREITO PENAL',
      'NOÇÕES DE INFORMÁTICA',
    ]);
    expect(parsed[0].topics.map((t) => t.title)).toEqual([
      'Compreensão e interpretação de textos de gêneros variados',
      'Reconhecimento de tipos e gêneros textuais',
      'Ortografia oficial: emprego das letras e acentuação gráfica',
    ]);
    expect(parsed[1].topics).toHaveLength(2);
    expect(parsed[1].topics[0].title).toBe('Aplicação da lei penal');
    expect(parsed[1].topics[0].subtopics).toEqual([
      'Princípios da legalidade e da anterioridade',
    ]);
    expect(parsed[1].topics[1].title).toBe('Teoria do crime');
    expect(parsed[1].topics[1].subtopics).toEqual(['Fato típico e ilicitude']);
    expect(parsed[2].topics.map((t) => t.title)).toEqual([
      'Sistemas operacionais (Windows e Linux)',
      'Segurança da informação',
      'Redes de computadores',
    ]);
  });

  it('computes Solo Leveling rank E-S, streak days, and points from real data', () => {
    const topics: Topic[] = Array.from({ length: 10 }, (_, i) =>
      makeTopic({
        id: `t-${i}`,
        subject_id: 's1',
        title: `Tópico ${i}`,
        status: i < 4 ? 'estudado' : 'nao_iniciado', // 40% edital
      }),
    );
    const logs: StudyLog[] = [
      makeLog({ id: 'l1', topic_id: 't-0', logged_date: '2026-12-02', total_questions: 50, wrong_questions: 10 }), // 80%
      makeLog({ id: 'l2', topic_id: 't-1', logged_date: '2026-12-01', total_questions: 50, wrong_questions: 10 }), // 80%
    ];
    const activities: StudyActivity[] = [
      {
        id: 'a1',
        student_id: 'student-1',
        topic_id: 't-0',
        scheduled_date: null,
        activity_type: 'questoes',
        target_questions: 50,
        links: [],
        guidance: '',
        is_completed: true,
        completed_at: '2026-12-02',
        theory_marked_studied: false,
        student_notes: '',
        sort_order: 0,
        created_at: '',
        updated_at: '',
      },
    ];

    const summary = computeOverallSummary(topics, activities, logs, '2026-12-02');
    const rank = computeStudentRankProfile(summary, activities, logs, '2026-12-02');

    expect(rank.rank).toBe('C'); // 40% edital + 80% acc >= 35% + 65%
    expect(rank.nextRank).toBe('B');
    expect(rank.streakDays).toBe(2);
    expect(rank.points).toBe(80 + 50); // 1 questoes meta (80) + 100/2 (50)
  });
});
