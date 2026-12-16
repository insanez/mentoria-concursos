-- Banco de Questões da Mentoria (Certo/Errado por lei). Por enquanto só o mentor usa.
-- Migração incremental: só cria tabelas novas. Para desfazer: DROP das 4 tabelas abaixo, na ordem inversa.
-- template_id, discipline_id e block_id apontam para o modelo de plano (plan_template_*), sem FK:
-- a lei pode ser cadastrada antes de o modelo (ou o bloco) ser importado.
CREATE TABLE IF NOT EXISTS question_laws (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  reference TEXT NOT NULL DEFAULT '',
  template_id TEXT,
  discipline_id TEXT,
  block_id TEXT,
  law_text TEXT NOT NULL DEFAULT '',
  -- Próximo trecho da lei a mandar para a IA (a geração percorre a lei inteira, um trecho por vez).
  next_slice INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- block_id vazio = o bloco da lei.
CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  law_id TEXT NOT NULL REFERENCES question_laws(id) ON DELETE CASCADE,
  block_id TEXT,
  article TEXT NOT NULL,
  intro TEXT NOT NULL,
  statement TEXT NOT NULL,
  answer TEXT NOT NULL CHECK (answer IN ('C', 'E')),
  law_excerpt TEXT NOT NULL,
  explanation TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'discarded')),
  source TEXT NOT NULL DEFAULT 'ai' CHECK (source IN ('ai', 'manual')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS questions_law_status ON questions(law_id, status);

-- Todas as respostas; vale a última de cada questão (maior id).
CREATE TABLE IF NOT EXISTS question_answers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  answer TEXT NOT NULL CHECK (answer IN ('C', 'E')),
  correct INTEGER NOT NULL CHECK (correct IN (0, 1)),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS question_answers_user ON question_answers(user_id, question_id);

CREATE TABLE IF NOT EXISTS question_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  note TEXT NOT NULL,
  created_at TEXT NOT NULL,
  resolved INTEGER NOT NULL DEFAULT 0 CHECK (resolved IN (0, 1))
);
CREATE INDEX IF NOT EXISTS question_reports_question ON question_reports(question_id, resolved);

-- Leis da PMAL, sem texto (o mentor cola). Blocos como em 0024_pmal_leis.sql.
INSERT OR IGNORE INTO question_laws (id, name, reference, template_id, discipline_id, block_id, created_at, updated_at) VALUES
  ('pmal-estatuto', 'Estatuto dos Policiais Militares de Alagoas', 'Lei 5.346/1992', 'pmal-soldado-2027',
   'pmal-soldado-2027:legislacao-pmal', 'pmal-soldado-2027:legislacao-pmal:b01', '2026-12-16T00:00:00.000Z', '2026-12-16T00:00:00.000Z'),
  ('pmal-regulamento-disciplinar', 'Regulamento Disciplinar da PMAL', 'Decreto 37.042/1996', 'pmal-soldado-2027',
   'pmal-soldado-2027:legislacao-pmal', 'pmal-soldado-2027:legislacao-pmal:b02', '2026-12-16T00:00:00.000Z', '2026-12-16T00:00:00.000Z'),
  ('pmal-lei-organica-pms', 'Lei Orgânica Nacional das Polícias Militares', 'Lei 14.751/2023', 'pmal-soldado-2027',
   'pmal-soldado-2027:legislacao-pmal', 'pmal-soldado-2027:legislacao-pmal:b06', '2026-12-16T00:00:00.000Z', '2026-12-16T00:00:00.000Z');
