-- Coroas do ranking: quem somou mais pontos em cada semana (segunda a domingo) encerrada.
-- Gravada uma vez quando a semana fecha (worker/ranking.ts), como os troféus do mês.
CREATE TABLE IF NOT EXISTS ranking_crowns (
  week_start TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  points INTEGER NOT NULL,
  awarded_at TEXT NOT NULL
);
