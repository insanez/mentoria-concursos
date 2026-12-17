// Ranking da mentoria. Passa pelo mesmo /api/rpc do Worker.
import { rpcCall } from './api';
import type { RankingResult } from './ranking';

export const rankingApi = {
  get: () => rpcCall<RankingResult>('getRanking'),
  setHidden: (studentId: string, hidden: boolean) => rpcCall<void>('setRankingHidden', studentId, hidden),
};
