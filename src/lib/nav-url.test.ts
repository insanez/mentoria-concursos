import { describe, expect, it } from 'vitest';
import {
  isPlainClick,
  mentorTabFromPath,
  mentorTabPath,
  studentSectionFromPath,
  studentSectionPath,
  studentTabFromPath,
  studentTabPath,
} from './nav-url';

const click = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false };

describe('endereços das abas', () => {
  it('cada aba do mentor volta para ela mesma pelo endereço', () => {
    for (const tab of ['plans', 'overview', 'ranking', 'templates', 'questions', 'edital', 'tec'] as const) {
      expect(mentorTabFromPath(mentorTabPath(tab))).toBe(tab);
    }
  });

  it('cada aba do aluno volta para ela mesma pelo endereço', () => {
    for (const tab of ['plan', 'flashcards', 'ranking', 'questions', 'edital', 'performance'] as const) {
      expect(studentTabFromPath(studentTabPath(tab))).toBe(tab);
    }
  });

  it('abas da ficha do aluno ficam dentro de "Acompanhar aluno"', () => {
    expect(mentorTabFromPath('/aluno/desempenho')).toBe('plans');
    expect(studentSectionFromPath(studentSectionPath('flashcards'))).toBe('flashcards');
    expect(studentSectionFromPath('/aluno/')).toBe('plan');
  });

  it('"/" e endereço desconhecido abrem a aba inicial', () => {
    expect(mentorTabFromPath('/')).toBe('plans');
    expect(studentTabFromPath('/qualquer')).toBe('plan');
  });

  it('clique do meio e Ctrl+clique ficam com o navegador', () => {
    expect(isPlainClick(click)).toBe(true);
    expect(isPlainClick({ ...click, button: 1 })).toBe(false);
    expect(isPlainClick({ ...click, ctrlKey: true })).toBe(false);
    expect(isPlainClick({ ...click, metaKey: true })).toBe(false);
  });
});
