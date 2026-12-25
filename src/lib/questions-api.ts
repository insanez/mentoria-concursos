// Banco de Questões. Passa pelo mesmo /api/rpc do Worker (o aluno só usa o que é da tela Resolver).
import { rpcCall } from './api';
import type {
  AnswerResult,
  GenerateResult,
  Question,
  QuestionAnswer,
  QuestionBlockOption,
  QuestionEdit,
  QuestionFilter,
  QuestionLaw,
  QuestionLawDetail,
  QuestionLawInput,
  QuestionReport,
  QuestionStatus,
  SolveFilterOption,
  SolveQuestion,
  UndoResult,
} from './question-types';

export const questionsApi = {
  laws: () => rpcCall<QuestionLaw[]>('listQuestionLaws'),
  law: (id: string) => rpcCall<QuestionLawDetail>('getQuestionLaw', id),
  createLaw: (input: QuestionLawInput) => rpcCall<QuestionLaw>('createQuestionLaw', input),
  updateLaw: (id: string, input: QuestionLawInput) => rpcCall<QuestionLaw>('updateQuestionLaw', id, input),
  blocks: () => rpcCall<QuestionBlockOption[]>('listQuestionBlocks'),
  generate: (lawId: string, count: number) => rpcCall<GenerateResult>('generateQuestions', lawId, count),
  list: (status: QuestionStatus, filter: QuestionFilter = {}) => rpcCall<Question[]>('listQuestions', { ...filter, status }),
  update: (id: number, patch: QuestionEdit) => rpcCall<Question>('updateQuestion', id, patch),
  setStatus: (id: number, status: QuestionStatus) => rpcCall<void>('setQuestionStatus', id, status),
  solveFilters: () => rpcCall<SolveFilterOption[]>('listSolveFilters'),
  solveList: (filter: QuestionFilter) => rpcCall<SolveQuestion[]>('listSolveQuestions', filter),
  answer: (id: number, answer: QuestionAnswer, blockId: string | null = null) =>
    rpcCall<AnswerResult>('answerQuestion', id, answer, blockId),
  undo: () => rpcCall<UndoResult | null>('undoLastAnswer'),
  /** Reinicia as minhas respondidas da matéria (sem mexer nas estatísticas). Devolve quantas questões. */
  /** Reinicia a matéria inteira ou só o assunto (lei e/ou bloco) dela. */
  resetDiscipline: (disciplineId: string | null, subject?: { law_id?: string | null; block_id?: string | null }) =>
    subject ? rpcCall<number>('resetDisciplineAnswers', disciplineId, subject) : rpcCall<number>('resetDisciplineAnswers', disciplineId),
  report: (id: number, note: string) => rpcCall<void>('reportQuestion', id, note),
  reports: () => rpcCall<QuestionReport[]>('listQuestionReports'),
  resolveReport: (id: number) => rpcCall<void>('resolveQuestionReport', id),
};
