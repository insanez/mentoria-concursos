-- Ranking da mentoria: alunos que o mentor tirou do ranking (ex.: conta de teste).
-- Quem está aqui não aparece para os alunos; o mentor continua vendo, marcado como "fora do ranking".
CREATE TABLE IF NOT EXISTS ranking_hidden (
  student_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  hidden_at TEXT NOT NULL
);
