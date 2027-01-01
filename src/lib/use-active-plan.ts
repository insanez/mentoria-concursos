// Carrega o plano semanal ativo (ou o mais recente) de um aluno.
import { useCallback, useEffect, useState } from 'react';
import { isLocalDevMode } from './api';
import type { PlanDetail } from './plan-types';
import { plansApi } from './plans-api';
import { useStudyRegistered } from './study-timer';

export function useActivePlan(studentId: string | null, isMentor: boolean) {
  const [detail, setDetail] = useState<PlanDetail | null>(null);
  const [loading, setLoading] = useState(!isLocalDevMode);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (isLocalDevMode || (isMentor && !studentId)) {
      setDetail(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const ov = await plansApi.overview(isMentor ? studentId : null);
      const chosen = ov.assignments.find((a) => a.status === 'active') ?? ov.assignments[0] ?? null;
      setDetail(chosen ? await plansApi.get(chosen.id) : null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [studentId, isMentor]);

  useEffect(() => {
    void load();
  }, [load]);

  useStudyRegistered(load);

  return { detail, loading, error, reload: load };
}
