-- Planos semanais reutilizáveis (PCPE, PPPE...) e suas instâncias por aluno.
-- Migração incremental: só cria tabelas novas, não altera nem apaga dados existentes.
-- Para desfazer: DROP das tabelas plan_* abaixo (na ordem inversa).

-- ---------------------------------------------------------------------------
-- Modelos (catálogo importado do JSON, com os IDs estáveis do arquivo)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS plan_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT,
  exam_date TEXT,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  official_notice_page TEXT,
  weekly_question_target INTEGER NOT NULL CHECK (weekly_question_target >= 0),
  total_question_target INTEGER NOT NULL CHECK (total_question_target >= 0),
  source_status TEXT,
  imported_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS plan_template_disciplines (
  id TEXT PRIMARY KEY,
  template_id TEXT NOT NULL REFERENCES plan_templates(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  position INTEGER NOT NULL,
  weekly_question_target INTEGER NOT NULL CHECK (weekly_question_target >= 0)
);

CREATE TABLE IF NOT EXISTS plan_template_blocks (
  id TEXT PRIMARY KEY,
  discipline_id TEXT NOT NULL REFERENCES plan_template_disciplines(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  topic TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS plan_template_weeks (
  id TEXT PRIMARY KEY,
  template_id TEXT NOT NULL REFERENCES plan_templates(id) ON DELETE CASCADE,
  number INTEGER NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  question_target INTEGER NOT NULL CHECK (question_target >= 0),
  essay_id TEXT,
  essay_topic TEXT,
  UNIQUE (template_id, number)
);

CREATE TABLE IF NOT EXISTS plan_template_tasks (
  id TEXT PRIMARY KEY,
  week_id TEXT NOT NULL REFERENCES plan_template_weeks(id) ON DELETE CASCADE,
  discipline_id TEXT NOT NULL REFERENCES plan_template_disciplines(id) ON DELETE CASCADE,
  block_id TEXT NOT NULL REFERENCES plan_template_blocks(id) ON DELETE CASCADE,
  cycle INTEGER NOT NULL CHECK (cycle >= 1),
  question_target INTEGER NOT NULL CHECK (question_target >= 0),
  links TEXT NOT NULL DEFAULT '[]'
);

-- ---------------------------------------------------------------------------
-- Instâncias: cópia independente do modelo para um aluno
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS plan_assignments (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  template_id TEXT NOT NULL REFERENCES plan_templates(id),
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  assigned_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  assigned_at TEXT NOT NULL,
  archived_at TEXT
);
-- Um único planejamento principal ativo por aluno; os anteriores ficam no histórico.
CREATE UNIQUE INDEX IF NOT EXISTS plan_assignments_one_active
  ON plan_assignments(student_id) WHERE status = 'active';

-- Blocos da instância: o mentor ajusta assunto e intervalo de artigos sem mexer no modelo.
CREATE TABLE IF NOT EXISTS plan_blocks (
  id TEXT PRIMARY KEY,
  assignment_id TEXT NOT NULL REFERENCES plan_assignments(id) ON DELETE CASCADE,
  template_block_id TEXT,
  discipline_id TEXT NOT NULL,
  discipline_name TEXT NOT NULL,
  discipline_position INTEGER NOT NULL,
  position INTEGER NOT NULL,
  topic TEXT NOT NULL,
  article_range TEXT,
  UNIQUE (assignment_id, template_block_id)
);

CREATE TABLE IF NOT EXISTS plan_weeks (
  id TEXT PRIMARY KEY,
  assignment_id TEXT NOT NULL REFERENCES plan_assignments(id) ON DELETE CASCADE,
  template_week_id TEXT,
  number INTEGER NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  question_target INTEGER NOT NULL CHECK (question_target >= 0),
  essay_topic TEXT,
  essay_submitted_at TEXT,
  essay_notes TEXT,
  UNIQUE (assignment_id, number)
);

-- kind: base (do modelo), review (revisão manual) ou extra (complemento manual).
-- replaces_task_id: atividade manual que substitui parte de uma tarefa-base;
-- suas sessões contam na tarefa-base (uma única vez) e não como extra.
CREATE TABLE IF NOT EXISTS plan_tasks (
  id TEXT PRIMARY KEY,
  assignment_id TEXT NOT NULL REFERENCES plan_assignments(id) ON DELETE CASCADE,
  week_id TEXT NOT NULL REFERENCES plan_weeks(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('base', 'review', 'extra')),
  template_task_id TEXT,
  block_id TEXT REFERENCES plan_blocks(id),
  discipline_id TEXT,
  discipline_name TEXT,
  cycle INTEGER CHECK (cycle IS NULL OR cycle >= 1),
  title TEXT,
  question_target INTEGER NOT NULL CHECK (question_target >= 0),
  links TEXT NOT NULL DEFAULT '[]',
  instructions TEXT,
  replaces_task_id TEXT REFERENCES plan_tasks(id),
  correction_confirmed INTEGER NOT NULL DEFAULT 0 CHECK (correction_confirmed IN (0, 1)),
  completed_at TEXT,
  completed_on TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (assignment_id, template_task_id)
);
CREATE INDEX IF NOT EXISTS plan_tasks_week ON plan_tasks(week_id);

-- Sessões de questões: cada sessão pertence a uma única tarefa e é contada uma vez.
CREATE TABLE IF NOT EXISTS plan_sessions (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES plan_tasks(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_date TEXT NOT NULL,
  correct INTEGER NOT NULL CHECK (correct >= 0),
  wrong INTEGER NOT NULL CHECK (wrong >= 0),
  blank INTEGER NOT NULL DEFAULT 0 CHECK (blank >= 0),
  resolved INTEGER NOT NULL CHECK (resolved = correct + wrong + blank),
  notes TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS plan_sessions_task ON plan_sessions(task_id);
