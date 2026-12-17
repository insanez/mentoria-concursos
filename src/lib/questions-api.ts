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
  answer: (id: number, answer: QuestionAnswer) => rpcCall<AnswerResult>('answerQuestion', id, answer),
  undo: () => rpcCall<UndoResult | null>('undoLastAnswer'),
  resetAnswers: (filter: QuestionFilter) => rpcCall<{ questions: number }>('resetSolveAnswers', filter),
  report: (id: number, note: string) => rpcCall<void>('reportQuestion', id, note),
  reports: () => rpcCall<QuestionReport[]>('listQuestionReports'),
  resolveReport: (id: number) => rpcCall<void>('resolveQuestionReport', id),
};
