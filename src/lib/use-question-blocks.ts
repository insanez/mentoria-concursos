import { useCallback, useEffect, useRef, useState } from 'react';
import { questionsApi } from './questions-api';
import { optionBlocks } from './solve-filter';

/** Intervalo mínimo entre duas buscas disparadas pela volta à aba. */
export const QUESTION_BLOCKS_REFRESH_MS = 60_000;

/**
 * Blocos do modelo com questões aprovadas no banco (para o aluno, só as do concurso dele). Busca ao
 * abrir, de novo em `refresh()` (o plano chama a cada recarga, como depois de registrar sessão) e
 * quando a aba volta a ficar visível, no máximo uma vez por minuto. Questão importada com a página
 * já aberta passa a ter o atalho sem recarregar.
 */
export function useQuestionBlocks(enabled: boolean): { blocks: ReadonlySet<string>; refresh: () => void } {
  const [blocks, setBlocks] = useState<ReadonlySet<string>>(new Set());
  const lastFetch = useRef(0);
  const refresh = useCallback(() => {
    if (!enabled) return;
    lastFetch.current = Date.now();
    questionsApi.solveFilters().then(
      (rows) => setBlocks(new Set(rows.flatMap((r) => optionBlocks(r).map((b) => b.id)))),
      () => {}, // falhou: fica a lista que já havia (o atalho não some à toa)
    );
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    refresh();
    const onReturn = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastFetch.current >= QUESTION_BLOCKS_REFRESH_MS) refresh();
    };
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('focus', onReturn);
    return () => {
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('focus', onReturn);
    };
  }, [enabled, refresh]);

  return { blocks, refresh };
}
