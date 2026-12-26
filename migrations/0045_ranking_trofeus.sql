-- Troféus mensais do ranking: os 3 alunos com mais pontos em cada mês encerrado.
-- Gravados uma vez quando o mês fecha (worker/ranking.ts), para o troféu não mudar de dono
-- se alguém apagar um card ou lançar uma sessão com data antiga depois.
CREATE TABLE IF NOT EXISTS ranking_trophies (
  month TEXT NOT NULL,
  place INTEGER NOT NULL CHECK (place BETWEEN 1 AND 3),
  student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  points INTEGER NOT NULL,
  awarded_at TEXT NOT NULL,
  PRIMARY KEY (month, place),
  UNIQUE (month, student_id)
);
