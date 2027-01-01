// Simulados feitos pelos alunos: tipos compartilhados com o Worker e cálculo da nota.
export const MOCK_EXAM_KINDS = ['certo_errado', 'multipla'] as const;
export type MockExamKind = (typeof MOCK_EXAM_KINDS)[number];

export const MOCK_EXAM_KIND_LABEL: Record<MockExamKind, string> = {
  certo_errado: 'Certo/Errado',
  multipla: 'Múltipla escolha',
};

export interface MockExam {
  id: string;
  student_id: string;
  title: string;
  kind: MockExamKind;
  exam_date: string;
  correct: number;
  wrong: number;
  blank: number;
  score: number;
  max_score: number;
  /** Tempo de prova em minutos (null = não informado). */
  duration_minutes: number | null;
  created_by_mentor: boolean;
}

export interface MockExamInput {
  /** Presente ao editar. */
  id?: string;
  /** Só o mentor informa; o aluno cadastra sempre para si. */
  student_id?: string;
  title: string;
  kind: MockExamKind;
  exam_date: string;
  correct: number;
  wrong: number;
  blank: number;
  score: number;
  max_score: number;
  duration_minutes?: number | null;
}

/** Nota sugerida, 1 ponto por questão: em Certo/Errado cada errada anula uma certa; em múltipla escolha valem as certas. */
export function suggestedScore(kind: MockExamKind, correct: number, wrong: number): number {
  return kind === 'certo_errado' ? correct - wrong : correct;
}
