-- Sininho do mentor: aviso de flashcards estudados pelo aluno (kind 'flashcards', pedido do Pedro).
-- O SQLite não muda CHECK com ALTER, então a tabela é refeita com os mesmos dados (como na 0034).
-- assignment_id passa a aceitar NULL: o aluno pode estudar flashcards sem ter plano ativo.
CREATE TABLE mentor_notifications_new (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('task_done', 'week_done', 'student_idle', 'low_accuracy', 'flashcards')),
  task_kind TEXT CHECK (task_kind IS NULL OR task_kind IN ('base', 'review', 'extra')),
  student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assignment_id TEXT REFERENCES plan_assignments(id) ON DELETE CASCADE,
  ref_id TEXT NOT NULL,
  title TEXT NOT NULL,
  detail TEXT,
  resolved INTEGER NOT NULL DEFAULT 0,
  correct INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  read_at TEXT,
  UNIQUE (kind, ref_id)
);
INSERT INTO mentor_notifications_new (id, kind, task_kind, student_id, assignment_id, ref_id, title, detail,
  resolved, correct, created_at, read_at)
SELECT id, kind, task_kind, student_id, assignment_id, ref_id, title, detail, resolved, correct, created_at, read_at
FROM mentor_notifications;
DROP TABLE mentor_notifications;
ALTER TABLE mentor_notifications_new RENAME TO mentor_notifications;
CREATE INDEX IF NOT EXISTS mentor_notifications_created ON mentor_notifications(created_at);
CREATE INDEX IF NOT EXISTS mentor_notifications_student ON mentor_notifications(student_id, kind, created_at);
