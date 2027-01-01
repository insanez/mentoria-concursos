-- Tempo gasto em simulado, redação e flashcards (cronômetro do topo ou campo "Tempo que levou").
-- Soma nas horas de estudo e no ranking (10 pontos por hora), junto com o tempo das sessões.
-- Migração incremental: só cria colunas e tabela novas, sem mexer em dado existente.
ALTER TABLE mock_exams ADD COLUMN duration_minutes INTEGER;
ALTER TABLE plan_weeks ADD COLUMN essay_minutes INTEGER;

CREATE TABLE IF NOT EXISTS flashcard_time (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  study_date TEXT NOT NULL,
  minutes INTEGER NOT NULL CHECK (minutes BETWEEN 1 AND 1440),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS flashcard_time_student ON flashcard_time(student_id, study_date);

-- O que o aluno fez no bloco: questões (padrão), só teoria ou videoaula. As duas últimas concluem
-- o bloco sem acertos e erros (sessão com resolved = 0).
ALTER TABLE plan_sessions ADD COLUMN study_kind TEXT NOT NULL DEFAULT 'questoes' CHECK (study_kind IN ('questoes', 'teoria', 'videoaula'));
