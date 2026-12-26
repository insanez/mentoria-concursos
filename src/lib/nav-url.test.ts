import { describe, expect, it } from 'vitest';
import {
  isPlainClick,
  mentorTabFromPath,
  mentorTabPath,
  rankingViewFromPath,
  rankingViewPath,
  studentSectionFromPath,
  studentSectionPath,
  studentTabFromPath,
  studentTabPath,
} from './nav-url';

const click = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false };

describe('endereços das abas', () => {
  it('cada aba do mentor volta para ela mesma pelo endereço', () => {
    for (const tab of ['today', 'students', 'plans', 'ranking', 'templates', 'questions', 'edital', 'settings', 'tec'] as const) {
      expect(mentorTabFromPath(mentorTabPath(tab))).toBe(tab);
    }
  });

  it('cada aba do aluno volta para ela mesma pelo endereço', () => {
    for (const tab of ['plan', 'flashcards', 'ranking', 'questions', 'edital', 'performance'] as const) {
      expect(studentTabFromPath(studentTabPath(tab))).toBe(tab);
    }
  });

  it('abas da ficha do aluno ficam dentro da ficha', () => {
    expect(mentorTabFromPath('/aluno/desempenho')).toBe('plans');
    expect(studentSectionFromPath(studentSectionPath('flashcards'))).toBe('flashcards');
    expect(mentorTabFromPath('/aluno/ajustes')).toBe('plans');
    expect(studentSectionFromPath('/aluno/ajustes')).toBe('settings');
    expect(studentSectionFromPath('/aluno/')).toBe('plan');
  });

  it('abas do Ranking ficam dentro do Ranking, para mentor e aluno', () => {
    for (const view of ['week', 'trophies', 'general'] as const) {
      const path = rankingViewPath(view);
      expect([rankingViewFromPath(path), mentorTabFromPath(path), studentTabFromPath(path)]).toEqual([view, 'ranking', 'ranking']);
    }
  });

  it('"/" e endereço desconhecido abrem a aba inicial', () => {
    expect(mentorTabFromPath('/')).toBe('today');
    expect(mentorTabFromPath('/visao-geral')).toBe('today');
    expect(studentTabFromPath('/qualquer')).toBe('plan');
  });

  it('clique do meio e Ctrl+clique ficam com o navegador', () => {
    expect(isPlainClick(click)).toBe(true);
    expect(isPlainClick({ ...click, button: 1 })).toBe(false);
    expect(isPlainClick({ ...click, ctrlKey: true })).toBe(false);
    expect(isPlainClick({ ...click, metaKey: true })).toBe(false);
  });
});
