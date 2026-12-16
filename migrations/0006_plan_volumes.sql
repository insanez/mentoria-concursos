-- Questões por bloco de cada disciplina no plano de um aluno (ajuste do mentor).
-- Só cria uma tabela nova. Para desfazer: DROP TABLE plan_discipline_settings.
CREATE TABLE IF NOT EXISTS plan_discipline_settings (
  assignment_id TEXT NOT NULL REFERENCES plan_assignments(id) ON DELETE CASCADE,
  discipline_id TEXT NOT NULL,
  weekly_target INTEGER NOT NULL CHECK (weekly_target >= 0),
  per_block INTEGER NOT NULL CHECK (per_block >= 1),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (assignment_id, discipline_id)
);
