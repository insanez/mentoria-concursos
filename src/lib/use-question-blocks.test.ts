import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SolveFilterOption } from './question-types';
import { QUESTION_BLOCKS_REFRESH_MS, useQuestionBlocks } from './use-question-blocks';

const solveFilters = vi.fn<() => Promise<SolveFilterOption[]>>();
vi.mock('./questions-api', () => ({ questionsApi: { solveFilters: () => solveFilters() } }));

const row = (block_id: string) =>
  ({ law_id: 'lei', law_name: 'Lei', discipline_id: 'd', discipline_name: 'D', block_id, block_topic: null, total: 1, answered: 0, wrong: 0, extra_blocks: [] }) as SolveFilterOption;

describe('useQuestionBlocks', () => {
  let now = 1_000_000;
  beforeEach(() => {
    solveFilters.mockReset();
    vi.spyOn(Date, 'now').mockImplementation(() => now);
  });
  afterEach(() => vi.restoreAllMocks());

  it('busca de novo no refresh e na volta à aba (no máximo uma vez por minuto)', async () => {
    solveFilters.mockResolvedValueOnce([]);
    const { result } = renderHook(() => useQuestionBlocks(true));
    await waitFor(() => expect(solveFilters).toHaveBeenCalledTimes(1));
    expect(result.current.blocks.size).toBe(0);

    // Questão importada com a página aberta: a recarga do plano (ex.: depois de registrar sessão) já traz o bloco.
    solveFilters.mockResolvedValueOnce([row('b1')]);
    act(() => result.current.refresh());
    await waitFor(() => expect(result.current.blocks).toEqual(new Set(['b1'])));

    // Voltar à aba logo em seguida não busca de novo.
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(solveFilters).toHaveBeenCalledTimes(2);
    // Depois de um minuto, busca.
    now += QUESTION_BLOCKS_REFRESH_MS;
    solveFilters.mockResolvedValueOnce([row('b1'), row('b2')]);
    act(() => window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(result.current.blocks).toEqual(new Set(['b1', 'b2'])));

    // Falha na busca não apaga o que já havia.
    solveFilters.mockRejectedValueOnce(new Error('rede'));
    act(() => result.current.refresh());
    await waitFor(() => expect(solveFilters).toHaveBeenCalledTimes(4));
    expect(result.current.blocks).toEqual(new Set(['b1', 'b2']));
  });

  it('desligado não busca', () => {
    const { result } = renderHook(() => useQuestionBlocks(false));
    act(() => result.current.refresh());
    expect(solveFilters).not.toHaveBeenCalled();
  });
});
