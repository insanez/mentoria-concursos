// Chamadas dos flashcards. Passam pelo mesmo /api/rpc do Worker.
import { rpcCall } from './api';
import type { FlashcardStats } from './flashcard-stats';
import type { MentorDecks } from './flashcard-deck';
import type {
  Flashcard,
  FlashcardInput,
  FlashcardList,
  MentorCardDetail,
  MentorCardPage,
  MentorCardQuery,
  ReviewFlashcardInput,
} from './flashcard-types';

export const flashcardsApi = {
  list: (studentId?: string | null) => rpcCall<FlashcardList>('listFlashcards', studentId ?? null),
  create: (input: FlashcardInput) => rpcCall<Flashcard>('createFlashcard', input),
  update: (id: string, input: FlashcardInput) => rpcCall<Flashcard>('updateFlashcard', id, input),
  remove: (id: string) => rpcCall<void>('deleteFlashcard', id),
  setSuspended: (id: string, suspended: boolean) => rpcCall<Flashcard>('setFlashcardSuspended', id, suspended),
  reset: (id: string) => rpcCall<Flashcard>('resetFlashcard', id),
  stats: (studentId?: string | null) => rpcCall<FlashcardStats>('flashcardStats', studentId ?? null),
  review: (id: string, input: ReviewFlashcardInput) => rpcCall<Flashcard>('reviewFlashcard', id, input),
  // Só mentor: contagens, linhas (30 por vez), o card completo ao abrir e a edição do conteúdo.
  mentorDecks: (studentId: string) => rpcCall<MentorDecks>('mentorFlashcardDecks', studentId),
  mentorCards: (studentId: string, query: MentorCardQuery) => rpcCall<MentorCardPage>('mentorFlashcardPage', studentId, query),
  mentorCard: (studentId: string, id: string) => rpcCall<MentorCardDetail>('mentorFlashcardDetail', studentId, id),
  mentorUpdate: (studentId: string, id: string, input: FlashcardInput) =>
    rpcCall<Flashcard>('mentorUpdateFlashcard', studentId, id, input),
};
