// Dados da lista de alunos do mentor (telas Hoje e Alunos): o que pede ação e o progresso das metas.
import { useCallback, useEffect, useState } from 'react';
import { isLocalDevMode } from './api';
import type { MentorInbox } from './mentor-tools';
import { mentorToolsApi } from './mentor-tools-api';
import type { StudentReleaseBacklog } from './plan-types';
import { plansApi } from './plans-api';

export interface MentorQueue {
  inbox: MentorInbox;
  backlog: StudentReleaseBacklog[];
}

export function useMentorQueue() {
  const [data, setData] = useState<MentorQueue | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (isLocalDevMode) return; // sem Worker não há planos
    try {
      const [inbox, backlog] = await Promise.all([mentorToolsApi.inbox(), plansApi.releaseBacklog()]);
      setData({ inbox, backlog });
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível carregar.');
    }
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, error, reload };
}
