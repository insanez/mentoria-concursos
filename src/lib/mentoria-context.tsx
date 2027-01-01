import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type {
  Exam,
  MentorshipSettings,
  Profile,
  StudentPlan,
  StudyActivity,
  StudyLog,
  Subject,
  SubjectMetrics,
  Topic,
  TopicMetrics,
} from '@/types/database';
import {
  defaultMentoriaApi,
  type AuthSessionState,
  type CreateActivityInput,
  type CreateStudentInput,
  type CreateStudyLogInput,
  type CreateTopicInput,
  type MentoriaApi,
  type MentoriaDataset,
  type UpdateActivityInput,
  type UpdateStudyLogInput,
  type UpdateTopicInput,
} from './api';
import { DEFAULT_RANK_SETTINGS, type PlanStudy, type RankSettings } from './rank';
import {
  computeOverallSummary,
  computeSubjectMetricsMap,
  computeTopicMetricsMap,
  getActiveExam,
  getTodayKey,
  type OverallSummary,
  type ParsedSubjectBlock,
} from './domain';

interface MentoriaContextValue {
  session: AuthSessionState | null;
  authLoading: boolean;
  dataLoading: boolean;
  error: string | null;
  clearError: () => void;

  students: Profile[];
  plans: StudentPlan[];
  activeStudentId: string | null;
  activeStudent: Profile | null;
  setActiveStudentId: (studentId: string) => void;
  allActivities: StudyActivity[];
  allLogs: StudyLog[];
  allTopics: Topic[];
  rankSettings: RankSettings;
  planStudy: PlanStudy | undefined;
  /** Código da foto de perfil por aluno; o endereço sai de `photoUrl`. */
  photos: Record<string, string>;
  updateRankSettings: (settings: RankSettings) => Promise<void>;

  settings: MentorshipSettings;
  exams: Exam[];
  activeExam: Exam | null;
  subjects: Subject[];
  topics: Topic[];
  activities: StudyActivity[];
  logs: StudyLog[];

  topicMetrics: Map<string, TopicMetrics>;
  subjectMetrics: Map<string, SubjectMetrics>;
  overallSummary: OverallSummary;

  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshData: () => Promise<void>;

  createStudent: (
    input: CreateStudentInput & { copyGoalsFromStudentId?: string | null },
  ) => Promise<Profile>;
  assignStudentExam: (studentId: string, examId: string | null) => Promise<void>;
  copyGoalsFromStudent: (
    sourceStudentId: string,
    targetStudentId: string,
  ) => Promise<number>;

  updateSettings: (
    patch: Partial<
      Pick<
        MentorshipSettings,
        | 'general_guidance'
        | 'weekly_question_goal'
        | 'low_accuracy_threshold'
        | 'gamification_mode'
      >
    >,
  ) => Promise<void>;
  createExam: (input: {
    name: string;
    organization: string;
    exam_date: string | null;
  }) => Promise<Exam>;
  updateExam: (
    id: string,
    patch: Partial<Pick<Exam, 'name' | 'organization' | 'exam_date' | 'is_active'>>,
  ) => Promise<void>;
  deleteExam: (id: string) => Promise<void>;

  createSubject: (examId: string, name: string, sortOrder: number) => Promise<Subject>;
  updateSubject: (id: string, name: string) => Promise<void>;
  deleteSubject: (id: string) => Promise<void>;

  createTopic: (input: CreateTopicInput) => Promise<Topic>;
  updateTopic: (id: string, patch: UpdateTopicInput) => Promise<void>;
  deleteTopic: (id: string) => Promise<void>;
  importSyllabus: (examId: string, blocks: ParsedSubjectBlock[]) => Promise<void>;

  createActivity: (
    input: Omit<CreateActivityInput, 'student_id'> & { student_id?: string },
  ) => Promise<StudyActivity>;
  updateActivity: (id: string, patch: UpdateActivityInput) => Promise<void>;
  deleteActivity: (id: string) => Promise<void>;
  reorderActivities: (orderedIds: string[]) => Promise<void>;

  createStudyLog: (
    input: Omit<CreateStudyLogInput, 'student_id'> & { student_id?: string },
  ) => Promise<StudyLog>;
  updateStudyLog: (id: string, patch: UpdateStudyLogInput) => Promise<void>;
  deleteStudyLog: (id: string) => Promise<void>;
}

const EMPTY_DATASET: MentoriaDataset = {
  students: [],
  plans: [],
  topicProgress: [],
  exams: [],
  subjects: [],
  topics: [],
  activities: [],
  logs: [],
  rankSettings: DEFAULT_RANK_SETTINGS,
};

const MentoriaContext = createContext<MentoriaContextValue | null>(null);

const ACTIVE_STUDENT_KEY = 'mentoria:aluno-ativo';

function readStoredStudent(): string | null {
  try {
    return window.localStorage.getItem(ACTIVE_STUDENT_KEY);
  } catch {
    return null;
  }
}

function storeStudent(id: string | null) {
  try {
    if (id) window.localStorage.setItem(ACTIVE_STUDENT_KEY, id);
    else window.localStorage.removeItem(ACTIVE_STUDENT_KEY);
  } catch {
    // Sem localStorage (modo privado): só não lembra o aluno.
  }
}

export function MentoriaProvider({
  children,
  api = defaultMentoriaApi,
}: {
  children: React.ReactNode;
  api?: MentoriaApi;
}) {
  const [session, setSession] = useState<AuthSessionState | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [dataLoading, setDataLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dataset, setDataset] = useState<MentoriaDataset>(EMPTY_DATASET);
  // Aluno escolhido pelo mentor fica no aparelho: nova aba e recarregar abrem no mesmo aluno.
  const [selectedStudentId, setSelectedStudentIdState] = useState<string | null>(readStoredStudent);
  const setSelectedStudentId = useCallback((id: string | null) => {
    setSelectedStudentIdState(id);
    storeStudent(id);
  }, []);

  const loadData = useCallback(async () => {
    setDataLoading(true);
    try {
      const next = await api.fetchAllData();
      setDataset(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar dados.');
    } finally {
      setDataLoading(false);
    }
  }, [api]);

  const syncSession = useCallback(async () => {
    try {
      const current = await api.getSessionProfile();
      setSession(current);
      if (current) {
        await loadData();
      } else {
        setDataset(EMPTY_DATASET);
        setSelectedStudentId(null);
      }
    } catch (err) {
      setSession(null);
      setError(err instanceof Error ? err.message : 'Erro ao verificar sessão.');
    } finally {
      setAuthLoading(false);
    }
  }, [api, loadData]);

  useEffect(() => {
    void syncSession();
    const unsub = api.onAuthChange(() => {
      void syncSession();
    });
    return unsub;
  }, [api, syncSession]);

  const runMutation = useCallback(
    async <T,>(fn: () => Promise<T>): Promise<T> => {
      setError(null);
      try {
        const res = await fn();
        await loadData();
        return res;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao salvar dados.';
        setError(msg);
        throw err;
      }
    },
    [loadData],
  );

  const signIn = useCallback(
    async (email: string, password: string) => {
      setError(null);
      const next = await api.signIn(email, password);
      setSession(next);
      await loadData();
    },
    [api, loadData],
  );

  const signOut = useCallback(async () => {
    setError(null);
    await api.signOut();
    setSession(null);
    setDataset(EMPTY_DATASET);
    setSelectedStudentId(null);
  }, [api]);

  const activeStudentId = useMemo(() => {
    if (!session) return null;
    if (session.profile.role === 'student') return session.userId;
    if (
      selectedStudentId &&
      dataset.students.some((s) => s.id === selectedStudentId)
    ) {
      return selectedStudentId;
    }
    return dataset.students[0]?.id ?? null;
  }, [session, selectedStudentId, dataset.students]);

  const activeStudent = useMemo(
    () =>
      activeStudentId
        ? (dataset.students.find((s) => s.id === activeStudentId) ?? null)
        : null,
    [activeStudentId, dataset.students],
  );

  const activePlan = useMemo(
    () =>
      activeStudentId
        ? (dataset.plans.find((p) => p.student_id === activeStudentId) ?? null)
        : null,
    [activeStudentId, dataset.plans],
  );

  const settings: MentorshipSettings = useMemo(
    () => ({
      id: 1,
      general_guidance: activePlan?.general_guidance ?? '',
      weekly_question_goal: activePlan?.weekly_question_goal ?? 200,
      low_accuracy_threshold: activePlan?.low_accuracy_threshold ?? 65,
      gamification_mode: activePlan?.gamification_mode ?? 'rank_status',
      updated_at: activePlan?.updated_at ?? '',
    }),
    [activePlan],
  );

  const activeExam = useMemo(() => {
    if (activePlan?.exam_id) {
      const linked = dataset.exams.find((e) => e.id === activePlan.exam_id);
      if (linked) return linked;
    }
    if (session?.profile.role === 'student') return null;
    return getActiveExam(dataset.exams);
  }, [activePlan, dataset.exams, session]);

  const examSubjects = useMemo(() => {
    if (!activeExam) return [];
    return dataset.subjects.filter((s) => s.exam_id === activeExam.id);
  }, [activeExam, dataset.subjects]);

  const examSubjectIds = useMemo(
    () => new Set(examSubjects.map((s) => s.id)),
    [examSubjects],
  );

  const progressMapForStudent = useMemo(() => {
    const map = new Map<string, (typeof dataset.topicProgress)[number]>();
    if (!activeStudentId) return map;
    for (const tp of dataset.topicProgress) {
      if (tp.student_id === activeStudentId) {
        map.set(tp.topic_id, tp);
      }
    }
    return map;
  }, [dataset.topicProgress, activeStudentId]);

  const examTopics = useMemo(
    () =>
      dataset.topics
        .filter((t) => examSubjectIds.has(t.subject_id))
        .map((t) => {
          const prog = progressMapForStudent.get(t.id);
          return {
            ...t,
            status: prog?.status ?? 'nao_iniciado',
            manual_revisions: prog?.manual_revisions ?? 0,
            manual_last_studied_at: prog?.manual_last_studied_at ?? null,
          };
        }),
    [dataset.topics, examSubjectIds, progressMapForStudent],
  );

  const examTopicIds = useMemo(
    () => new Set(examTopics.map((t) => t.id)),
    [examTopics],
  );

  const examActivities = useMemo(
    () =>
      dataset.activities
        .filter(
          (a) =>
            (!activeStudentId || a.student_id === activeStudentId) &&
            examTopicIds.has(a.topic_id),
        )
        .sort(
          (a, b) =>
            a.sort_order - b.sort_order ||
            a.created_at.localeCompare(b.created_at),
        ),
    [dataset.activities, activeStudentId, examTopicIds],
  );

  const examLogs = useMemo(
    () =>
      dataset.logs.filter(
        (l) =>
          (!activeStudentId || l.student_id === activeStudentId) &&
          examTopicIds.has(l.topic_id),
      ),
    [dataset.logs, activeStudentId, examTopicIds],
  );

  const topicMetrics = useMemo(
    () => computeTopicMetricsMap(examTopics, examActivities, examLogs),
    [examTopics, examActivities, examLogs],
  );

  const subjectMetrics = useMemo(
    () => computeSubjectMetricsMap(examSubjects, examTopics, topicMetrics),
    [examSubjects, examTopics, topicMetrics],
  );

  const overallSummary = useMemo(
    () =>
      computeOverallSummary(
        examTopics,
        examActivities,
        examLogs,
        getTodayKey(),
      ),
    [examTopics, examActivities, examLogs],
  );

  const value: MentoriaContextValue = {
    session,
    authLoading,
    dataLoading,
    error,
    clearError: () => setError(null),

    students: dataset.students,
    plans: dataset.plans,
    activeStudentId,
    activeStudent,
    setActiveStudentId: setSelectedStudentId,
    allActivities: dataset.activities,
    allLogs: dataset.logs,
    allTopics: dataset.topics,
    rankSettings: dataset.rankSettings ?? DEFAULT_RANK_SETTINGS,
    planStudy: dataset.planStudy,
    photos: dataset.photos ?? {},
    updateRankSettings: async (rs: RankSettings) => {
      await runMutation(() => api.updateRankSettings(rs));
    },

    settings,
    exams: dataset.exams,
    activeExam,
    subjects: examSubjects,
    topics: examTopics,
    activities: examActivities,
    logs: examLogs,

    topicMetrics,
    subjectMetrics,
    overallSummary,

    signIn,
    signOut,
    refreshData: loadData,

    createStudent: async (input) => {
      const created = await runMutation(async () => {
        const profile = await api.createStudent({
          fullName: input.fullName,
          email: input.email,
          password: input.password,
          examId: input.examId,
        });
        if (input.copyGoalsFromStudentId) {
          const sourceActs = dataset.activities
            .filter((a) => a.student_id === input.copyGoalsFromStudentId)
            .sort((a, b) => a.sort_order - b.sort_order);
          await api.copyGoalsToStudent(sourceActs, profile.id, 0);
        }
        return profile;
      });
      setSelectedStudentId(created.id);
      return created;
    },

    assignStudentExam: (studentId, examId) =>
      runMutation(() => api.updateStudentPlan(studentId, { exam_id: examId })),

    copyGoalsFromStudent: (sourceStudentId, targetStudentId) =>
      runMutation(async () => {
        const sourceActs = dataset.activities
          .filter((a) => a.student_id === sourceStudentId)
          .sort((a, b) => a.sort_order - b.sort_order);
        const existingTarget = dataset.activities.filter(
          (a) => a.student_id === targetStudentId,
        ).length;
        return api.copyGoalsToStudent(
          sourceActs,
          targetStudentId,
          existingTarget,
        );
      }),

    updateSettings: (patch) =>
      runMutation(async () => {
        if (!activeStudentId) {
          throw new Error('Selecione ou cadastre um aluno primeiro.');
        }
        await api.updateStudentPlan(activeStudentId, patch);
      }),

    createExam: (input) =>
      runMutation(async () => {
        const created = await api.createExam(input);
        if (activeStudentId && !activePlan?.exam_id) {
          await api.updateStudentPlan(activeStudentId, { exam_id: created.id });
        }
        return created;
      }),
    updateExam: (id, patch) => runMutation(() => api.updateExam(id, patch)),
    deleteExam: (id) => runMutation(() => api.deleteExam(id)),

    createSubject: (examId, name, sortOrder) =>
      runMutation(() => api.createSubject(examId, name, sortOrder)),
    updateSubject: (id, name) => runMutation(() => api.updateSubject(id, name)),
    deleteSubject: (id) => runMutation(() => api.deleteSubject(id)),

    createTopic: (input) =>
      runMutation(async () => {
        const created = await api.createTopic(input);
        const hasInitialProgress =
          (input.status !== undefined && input.status !== 'nao_iniciado') ||
          (input.manual_revisions ?? 0) > 0 ||
          Boolean(input.manual_last_studied_at);
        if (activeStudentId && hasInitialProgress) {
          await api.upsertStudentTopicProgress(activeStudentId, created.id, {
            status: input.status ?? 'nao_iniciado',
            manual_revisions: input.manual_revisions ?? 0,
            manual_last_studied_at: input.manual_last_studied_at ?? null,
          });
        }
        return created;
      }),

    updateTopic: (id, patch) =>
      runMutation(async () => {
        const { status, manual_revisions, manual_last_studied_at, ...shared } =
          patch;
        if (Object.keys(shared).length > 0) {
          await api.updateTopic(id, shared);
        }
        if (
          activeStudentId &&
          (status !== undefined ||
            manual_revisions !== undefined ||
            manual_last_studied_at !== undefined)
        ) {
          await api.upsertStudentTopicProgress(activeStudentId, id, {
            ...(status !== undefined ? { status } : {}),
            ...(manual_revisions !== undefined ? { manual_revisions } : {}),
            ...(manual_last_studied_at !== undefined
              ? { manual_last_studied_at }
              : {}),
          });
        }
      }),

    deleteTopic: (id) => runMutation(() => api.deleteTopic(id)),
    importSyllabus: (examId, blocks) =>
      runMutation(() => api.importSyllabus(examId, blocks)),

    createActivity: (input) =>
      runMutation(() => {
        const targetStudentId = input.student_id ?? activeStudentId;
        if (!targetStudentId) {
          throw new Error('Selecione um aluno antes de criar uma meta.');
        }
        return api.createActivity({
          ...input,
          student_id: targetStudentId,
        });
      }),
    updateActivity: (id, patch) => runMutation(() => api.updateActivity(id, patch)),
    deleteActivity: (id) => runMutation(() => api.deleteActivity(id)),
    reorderActivities: (orderedIds) =>
      runMutation(() => api.reorderActivities(orderedIds)),

    createStudyLog: (input) =>
      runMutation(() => {
        const targetStudentId = input.student_id ?? activeStudentId;
        if (!targetStudentId) {
          throw new Error('Aluno não identificado para registrar estudo.');
        }
        return api.createStudyLog({
          ...input,
          student_id: targetStudentId,
        });
      }),
    updateStudyLog: (id, patch) => runMutation(() => api.updateStudyLog(id, patch)),
    deleteStudyLog: (id) => runMutation(() => api.deleteStudyLog(id)),
  };

  return (
    <MentoriaContext.Provider value={value}>{children}</MentoriaContext.Provider>
  );
}

export function useMentoria(): MentoriaContextValue {
  const ctx = useContext(MentoriaContext);
  if (!ctx) {
    throw new Error('useMentoria deve ser usado dentro de MentoriaProvider');
  }
  return ctx;
}
