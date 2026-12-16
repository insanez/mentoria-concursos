-- Mentoria Concursos — schema D1 (SQLite)
-- Datas/horas em texto ISO-8601 (UTC). Booleanos em INTEGER 0/1. Listas em JSON (TEXT).

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('mentor', 'student')),
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE exams (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  organization TEXT NOT NULL DEFAULT '',
  exam_date TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE subjects (
  id TEXT PRIMARY KEY,
  exam_id TEXT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_subjects_exam ON subjects(exam_id, sort_order);

CREATE TABLE topics (
  id TEXT PRIMARY KEY,
  subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  parent_id TEXT REFERENCES topics(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'nao_iniciado' CHECK (status IN ('nao_iniciado', 'em_andamento', 'estudado')),
  manual_revisions INTEGER NOT NULL DEFAULT 0 CHECK (manual_revisions >= 0),
  manual_last_studied_at TEXT,
  links TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_topics_subject ON topics(subject_id, sort_order);
CREATE INDEX idx_topics_parent ON topics(parent_id);

CREATE TABLE student_plans (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  mentor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  exam_id TEXT REFERENCES exams(id) ON DELETE SET NULL,
  general_guidance TEXT NOT NULL DEFAULT '',
  weekly_question_goal INTEGER NOT NULL DEFAULT 200 CHECK (weekly_question_goal >= 0),
  low_accuracy_threshold INTEGER NOT NULL DEFAULT 65 CHECK (low_accuracy_threshold BETWEEN 0 AND 100),
  gamification_mode TEXT NOT NULL DEFAULT 'rank_status' CHECK (gamification_mode IN ('padrao', 'rank_status', 'sistema', 'trilha_ranks')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE student_topic_progress (
  student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'nao_iniciado' CHECK (status IN ('nao_iniciado', 'em_andamento', 'estudado')),
  manual_revisions INTEGER NOT NULL DEFAULT 0 CHECK (manual_revisions >= 0),
  manual_last_studied_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (student_id, topic_id)
);

CREATE TABLE study_activities (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  scheduled_date TEXT,
  activity_type TEXT NOT NULL CHECK (activity_type IN ('teoria', 'questoes', 'revisao', 'simulado')),
  target_questions INTEGER CHECK (target_questions IS NULL OR target_questions >= 0),
  links TEXT NOT NULL DEFAULT '[]',
  guidance TEXT NOT NULL DEFAULT '',
  is_completed INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  theory_marked_studied INTEGER NOT NULL DEFAULT 0,
  student_notes TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_activities_student_order ON study_activities(student_id, sort_order, created_at);
CREATE INDEX idx_activities_topic ON study_activities(topic_id);

CREATE TABLE study_logs (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activity_id TEXT REFERENCES study_activities(id) ON DELETE SET NULL,
  topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  logged_date TEXT NOT NULL,
  total_questions INTEGER NOT NULL DEFAULT 0 CHECK (total_questions >= 0),
  wrong_questions INTEGER NOT NULL DEFAULT 0 CHECK (wrong_questions >= 0),
  blank_questions INTEGER NOT NULL DEFAULT 0 CHECK (blank_questions >= 0),
  notes TEXT NOT NULL DEFAULT '',
  marks_theory_done INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (wrong_questions + blank_questions <= total_questions)
);
CREATE INDEX idx_logs_student_date ON study_logs(student_id, logged_date DESC);
CREATE INDEX idx_logs_activity ON study_logs(activity_id);

-- Progresso do edital atualizado automaticamente a partir dos registros e metas
-- (mesmas regras de antes: questões movem nao_iniciado -> em_andamento; teoria só
-- vira 'estudado' por marcação explícita).
CREATE TRIGGER trg_progress_from_log_insert AFTER INSERT ON study_logs
BEGIN
  INSERT INTO student_topic_progress (student_id, topic_id, status)
  SELECT NEW.student_id, NEW.topic_id, 'estudado' WHERE NEW.marks_theory_done = 1
  ON CONFLICT (student_id, topic_id) DO UPDATE SET status = 'estudado', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');
  INSERT INTO student_topic_progress (student_id, topic_id, status)
  SELECT NEW.student_id, NEW.topic_id, 'em_andamento' WHERE NEW.marks_theory_done = 0 AND NEW.total_questions > 0
  ON CONFLICT (student_id, topic_id) DO UPDATE SET
    status = CASE WHEN status = 'nao_iniciado' THEN 'em_andamento' ELSE status END,
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');
END;

CREATE TRIGGER trg_progress_from_log_update AFTER UPDATE ON study_logs
BEGIN
  INSERT INTO student_topic_progress (student_id, topic_id, status)
  SELECT NEW.student_id, NEW.topic_id, 'estudado' WHERE NEW.marks_theory_done = 1
  ON CONFLICT (student_id, topic_id) DO UPDATE SET status = 'estudado', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');
  INSERT INTO student_topic_progress (student_id, topic_id, status)
  SELECT NEW.student_id, NEW.topic_id, 'em_andamento' WHERE NEW.marks_theory_done = 0 AND NEW.total_questions > 0
  ON CONFLICT (student_id, topic_id) DO UPDATE SET
    status = CASE WHEN status = 'nao_iniciado' THEN 'em_andamento' ELSE status END,
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');
END;

CREATE TRIGGER trg_progress_from_activity_insert AFTER INSERT ON study_activities
BEGIN
  INSERT INTO student_topic_progress (student_id, topic_id, status)
  SELECT NEW.student_id, NEW.topic_id, 'estudado' WHERE NEW.theory_marked_studied = 1
  ON CONFLICT (student_id, topic_id) DO UPDATE SET status = 'estudado', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');
  INSERT INTO student_topic_progress (student_id, topic_id, status)
  SELECT NEW.student_id, NEW.topic_id, 'em_andamento' WHERE NEW.theory_marked_studied = 0 AND NEW.is_completed = 1
  ON CONFLICT (student_id, topic_id) DO UPDATE SET
    status = CASE WHEN status = 'nao_iniciado' THEN 'em_andamento' ELSE status END,
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');
END;

CREATE TRIGGER trg_progress_from_activity_update AFTER UPDATE ON study_activities
BEGIN
  INSERT INTO student_topic_progress (student_id, topic_id, status)
  SELECT NEW.student_id, NEW.topic_id, 'estudado' WHERE NEW.theory_marked_studied = 1
  ON CONFLICT (student_id, topic_id) DO UPDATE SET status = 'estudado', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');
  INSERT INTO student_topic_progress (student_id, topic_id, status)
  SELECT NEW.student_id, NEW.topic_id, 'em_andamento' WHERE NEW.theory_marked_studied = 0 AND NEW.is_completed = 1
  ON CONFLICT (student_id, topic_id) DO UPDATE SET
    status = CASE WHEN status = 'nao_iniciado' THEN 'em_andamento' ELSE status END,
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');
END;
