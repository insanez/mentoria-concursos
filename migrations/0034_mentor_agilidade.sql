-- Agilizar o mentor (pedido do Pedro):
-- 1) Cadernos do modelo: o mentor guarda o caderno de cada bloco do modelo e todo plano novo já nasce com ele.
--    Tabela própria (a importação dos modelos sobrescreve plan_template_tasks.links). Sem FK: o bloco do
--    modelo pode ser reimportado. Para desfazer: DROP TABLE plan_template_block_links.
-- 2) Sininho: avisos novos de aluno parado (student_idle) e de acerto baixo numa matéria (low_accuracy).
--    O SQLite não muda CHECK com ALTER, então a tabela é refeita com os mesmos dados.
CREATE TABLE IF NOT EXISTS plan_template_block_links (
  template_block_id TEXT PRIMARY KEY,
  links TEXT NOT NULL DEFAULT '[]',
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE mentor_notifications_new (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('task_done', 'week_done', 'student_idle', 'low_accuracy')),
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
INSERT INTO mentor_notifications_new (id, kind, task_kind, student_id, assignment_id, ref_id, title, detail,
  resolved, correct, created_at, read_at)
SELECT id, kind, task_kind, student_id, assignment_id, ref_id, title, detail, resolved, correct, created_at, read_at
FROM mentor_notifications;
DROP TABLE mentor_notifications;
ALTER TABLE mentor_notifications_new RENAME TO mentor_notifications;
CREATE INDEX IF NOT EXISTS mentor_notifications_created ON mentor_notifications(created_at);
