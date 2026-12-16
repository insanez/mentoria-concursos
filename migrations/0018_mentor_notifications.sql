-- Avisos do sininho do mentor: aluno concluiu um bloco (ou revisão/complemento) ou uma meta inteira.
-- Migração incremental: só cria tabela nova. Para desfazer: DROP TABLE mentor_notifications.
-- ref_id = id da tarefa (task_done) ou da meta (week_done); o UNIQUE evita aviso repetido
-- quando o aluno desmarca e marca de novo.
CREATE TABLE IF NOT EXISTS mentor_notifications (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('task_done', 'week_done')),
  task_kind TEXT CHECK (task_kind IS NULL OR task_kind IN ('base', 'review', 'extra')),
  student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assignment_id TEXT NOT NULL REFERENCES plan_assignments(id) ON DELETE CASCADE,
  ref_id TEXT NOT NULL,
  title TEXT NOT NULL,
  detail TEXT,
  resolved INTEGER NOT NULL DEFAULT 0,
  correct INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  read_at TEXT,
  UNIQUE (kind, ref_id)
);
CREATE INDEX IF NOT EXISTS mentor_notifications_created ON mentor_notifications(created_at);
