// Simulados dos alunos. Passa pelo mesmo /api/rpc do Worker.
import { rpcCall } from './api';
import type { MockExam, MockExamInput } from './mock-exams';

export const mockExamsApi = {
  /** Sem aluno: os do próprio usuário. */
  list: (studentId?: string) => rpcCall<MockExam[]>('listMockExams', studentId ?? null),
  save: (input: MockExamInput) => rpcCall<void>('saveMockExam', input),
  remove: (id: string) => rpcCall<void>('deleteMockExam', id),
};
