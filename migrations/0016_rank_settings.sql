-- Critérios dos ranks (E a S), editáveis pelo mentor. Uma linha só (id = 1),
-- com a configuração em JSON. Sem linha, o app usa os valores padrão de src/lib/rank.ts.
CREATE TABLE IF NOT EXISTS rank_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  config TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
