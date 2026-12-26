// Endereço de cada aba do menu. Com endereço próprio, o menu vira link de verdade:
// clique do meio, Ctrl+clique e "Abrir em nova aba" funcionam, e o Voltar do navegador também.
import type { StudentSection } from '@/components/mentor/mentor-student-page';
import type { MentorTab, StudentTab } from '@/components/shared/app-shell';
import { SOLVE_PATH } from './question-url';

const MENTOR_PATHS: Record<MentorTab, string> = {
  today: '/hoje',
  students: '/alunos',
  plans: '/aluno',
  ranking: '/ranking',
  templates: '/modelos',
  questions: SOLVE_PATH,
  edital: '/edital',
  settings: '/ajustes',
  tec: '/tec',
};

const STUDENT_PATHS: Record<StudentTab, string> = {
  plan: '/plano',
  flashcards: '/flashcards',
  ranking: '/ranking',
  questions: '/questoes',
  edital: '/edital',
  performance: '/desempenho',
};

/** Abas da ficha do aluno (mentor), dentro de /aluno. */
const SECTION_PATHS: Record<StudentSection, string> = {
  plan: '/aluno',
  flashcards: '/aluno/flashcards',
  performance: '/aluno/desempenho',
  settings: '/aluno/ajustes',
};

/** Abas da tela Ranking (mentor e aluno), dentro de /ranking. */
export type RankingView = 'week' | 'trophies' | 'general';
const RANKING_PATHS: Record<RankingView, string> = {
  week: '/ranking',
  trophies: '/ranking/trofeus',
  general: '/ranking/geral',
};

const clean = (pathname: string) => pathname.replace(/\/+$/, '') || '/';

function find<T extends string>(paths: Record<T, string>, pathname: string): T | null {
  const path = clean(pathname);
  const entry = (Object.entries(paths) as [T, string][]).find(([, p]) => p === path);
  return entry ? entry[0] : null;
}

export const mentorTabPath = (tab: MentorTab) => MENTOR_PATHS[tab];
export const studentTabPath = (tab: StudentTab) => STUDENT_PATHS[tab];
export const studentSectionPath = (section: StudentSection) => SECTION_PATHS[section];
export const rankingViewPath = (view: RankingView) => RANKING_PATHS[view];

/** Aba do Ranking pelo endereço (padrão: disputa da semana). */
export function rankingViewFromPath(pathname: string): RankingView {
  return find(RANKING_PATHS, pathname) ?? 'week';
}

/** Aba do mentor pelo endereço; "/" e endereços desconhecidos (como o antigo "/visao-geral") abrem "Hoje". */
export function mentorTabFromPath(pathname: string): MentorTab {
  if (find(SECTION_PATHS, pathname)) return 'plans';
  if (find(RANKING_PATHS, pathname)) return 'ranking';
  return find(MENTOR_PATHS, pathname) ?? 'today';
}

/** Aba da ficha do aluno pelo endereço (padrão: Plano semanal). */
export function studentSectionFromPath(pathname: string): StudentSection {
  return find(SECTION_PATHS, pathname) ?? 'plan';
}

/** Aba do aluno pelo endereço; "/" e endereços desconhecidos abrem o Plano semanal. */
export function studentTabFromPath(pathname: string): StudentTab {
  if (find(RANKING_PATHS, pathname)) return 'ranking';
  return find(STUDENT_PATHS, pathname) ?? 'plan';
}

/**
 * Clique que o app deve tratar sem recarregar. Clique do meio, Ctrl/Cmd/Shift/Alt+clique
 * ficam com o navegador (nova aba ou janela).
 */
export function isPlainClick(e: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; defaultPrevented: boolean }) {
  return !e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
}
