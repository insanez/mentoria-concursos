-- Convites de alunos: o mentor gera um link de uso único; o aluno cria a própria conta.
-- Só o hash do token fica no banco.
CREATE TABLE invites (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  exam_id TEXT REFERENCES exams(id) ON DELETE SET NULL,
  full_name TEXT,
  email TEXT COLLATE NOCASE,
  copy_goals_from TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at TEXT NOT NULL,
  used_at TEXT,
  used_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  revoked_at TEXT
);
CREATE INDEX idx_invites_created ON invites(created_at DESC);
