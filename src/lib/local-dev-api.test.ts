import { beforeEach, describe, expect, it } from 'vitest';
import { LocalDevMentoriaApi } from './local-dev-api';

describe('LocalDevMentoriaApi', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('authenticates admin/admin as mentor and aluno/aluno as student', async () => {
    const api = new LocalDevMentoriaApi();

    const mentor = await api.signIn('admin', 'admin');
    expect(mentor.profile.role).toBe('mentor');

    await api.signOut();
    expect(await api.getSessionProfile()).toBeNull();

    const student = await api.signIn('aluno', 'aluno');
    expect(student.profile.role).toBe('student');
  });

  it('rejects invalid local credentials', async () => {
    const api = new LocalDevMentoriaApi();
    await expect(api.signIn('admin', 'errada')).rejects.toThrow();
    await expect(api.signIn('outro', 'aluno')).rejects.toThrow();
  });

  it('creates additional local student accounts that can sign in', async () => {
    const api = new LocalDevMentoriaApi();
    await api.signIn('admin', 'admin');
    const created = await api.createStudent({
      fullName: 'Maria',
      email: 'maria',
      password: '123',
      examId: null,
    });
    expect(created.role).toBe('student');
    expect(created.full_name).toBe('Maria');

    await api.signOut();
    const mariaSession = await api.signIn('maria', '123');
    expect(mariaSession.userId).toBe(created.id);
    expect(mariaSession.profile.full_name).toBe('Maria');
  });

  it('preloads the PCPE edital (PCAL was removed) with disciplines, topics, and subtopics', async () => {
    const api = new LocalDevMentoriaApi();
    await api.signIn('admin', 'admin');
    const data = await api.fetchAllData();

    const pcpe = data.exams.find((e) => e.name.includes('PCPE'));
    const pcal = data.exams.find((e) => e.name.includes('PCAL'));
    expect(pcpe).toBeDefined();
    expect(pcal).toBeUndefined();

    const pcpeSubjects = data.subjects.filter((s) => s.exam_id === pcpe!.id);
    expect(pcpeSubjects.length).toBeGreaterThanOrEqual(10);

    const pcpeTopicIds = new Set(
      data.topics
        .filter((t) => pcpeSubjects.some((s) => s.id === t.subject_id))
        .map((t) => t.id),
    );
    const hasSubtopics = data.topics.some(
      (t) => t.parent_id !== null && pcpeTopicIds.has(t.parent_id),
    );
    expect(hasSubtopics).toBe(true);
  });

  it('reimportar o mesmo edital não duplica assuntos nem subtópicos', async () => {
    const api = new LocalDevMentoriaApi();
    await api.signIn('admin', 'admin');
    const exam = await api.createExam({
      name: 'Teste',
      organization: 'Banca',
      exam_date: null,
    });
    const blocks = [
      {
        name: 'Português',
        topics: [{ title: 'Crase', subtopics: ['Casos obrigatórios'] }],
      },
    ];

    await api.importSyllabus(exam.id, blocks);
    await api.importSyllabus(exam.id, [
      {
        name: 'português',
        topics: [
          { title: 'crase', subtopics: ['Casos obrigatórios', 'Casos proibidos'] },
          { title: 'Regência', subtopics: [] },
        ],
      },
    ]);

    const data = await api.fetchAllData();
    const subjects = data.subjects.filter((s) => s.exam_id === exam.id);
    expect(subjects).toHaveLength(1);
    const topics = data.topics.filter((t) => t.subject_id === subjects[0].id);
    const roots = topics.filter((t) => t.parent_id === null);
    expect(roots.map((t) => t.title)).toEqual(['Crase', 'Regência']);
    expect(roots.map((t) => t.sort_order)).toEqual([0, 1]);
    const children = topics.filter((t) => t.parent_id === roots[0].id);
    expect(children.map((t) => t.title)).toEqual([
      'Casos obrigatórios',
      'Casos proibidos',
    ]);
  });
});
