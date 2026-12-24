// Rank atual de cada aluno (lista de alunos e seletor do mentor).
import { useMemo } from 'react';
import { getTodayKey } from './domain';
import { useMentoria } from './mentoria-context';
import { computeStudentRank, rankInput, type Rank } from './rank';

export function useStudentRanks(): Map<string, Rank> {
  const { students, allLogs, allActivities, allTopics, planStudy, rankSettings } = useMentoria();
  return useMemo(() => {
    const today = getTodayKey();
    const map = new Map<string, Rank>();
    for (const st of students) {
      const study = rankInput(
        st.id,
        {
          logs: allLogs.filter((l) => l.student_id === st.id),
          activities: allActivities.filter((a) => a.student_id === st.id),
          topics: allTopics,
        },
        planStudy,
      );
      map.set(st.id, computeStudentRank(study.logs, study.activities, study.topics, today, rankSettings).rank);
    }
    return map;
  }, [students, allLogs, allActivities, allTopics, planStudy, rankSettings]);
}
