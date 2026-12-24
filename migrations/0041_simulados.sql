-- Simulados feitos pelos alunos (Certo/Errado ou múltipla escolha), com a nota de cada um.
-- Cada simulado vale pontos fixos no ranking (src/lib/ranking.ts), qualquer que seja a nota.
-- Migração incremental: só cria tabela nova. Para desfazer: DROP TABLE mock_exams.
CREATE TABLE IF NOT EXISTS mock_exams (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('certo_errado', 'multipla')),
  exam_date TEXT NOT NULL,
  correct INTEGER NOT NULL CHECK (correct >= 0),
  wrong INTEGER NOT NULL CHECK (wrong >= 0),
  blank INTEGER NOT NULL DEFAULT 0 CHECK (blank >= 0),
  -- Em Certo/Errado a nota pode ficar negativa (uma errada anula uma certa).
  score REAL NOT NULL,
  max_score REAL NOT NULL CHECK (max_score > 0),
  created_by_mentor INTEGER NOT NULL DEFAULT 0 CHECK (created_by_mentor IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS mock_exams_student ON mock_exams(student_id, exam_date);
