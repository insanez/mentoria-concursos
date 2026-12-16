-- Flashcards do aluno (estilo Anki, algoritmo SM-2).
-- Só cria tabelas novas. Para desfazer: DROP TABLE flashcard_reviews; DROP TABLE flashcards;

-- kind: ce (certo ou errado), mc (múltipla escolha) ou open (pergunta aberta, frente e verso).
-- subject/topic: matéria e assunto em texto (os do plano semanal), para agrupar os baralhos
-- e abrir a revisão de um assunto a partir do plano.
-- front_html/back_html/comment_html/options: HTML já higienizado pelo Worker.
-- answer: 'C'/'E' (ce) ou o índice da alternativa correta (mc); NULL em open.
-- state/step/ease/interval_days/due_at: agendamento SM-2 (src/lib/srs.ts).
CREATE TABLE IF NOT EXISTS flashcards (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject TEXT NOT NULL,
  topic TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('ce', 'mc', 'open')),
  front_html TEXT NOT NULL,
  back_html TEXT NOT NULL DEFAULT '',
  comment_html TEXT NOT NULL DEFAULT '',
  options TEXT NOT NULL DEFAULT '[]',
  answer TEXT,
  origin TEXT CHECK (origin IS NULL OR origin IN ('wrong', 'doubt')),
  suspended INTEGER NOT NULL DEFAULT 0 CHECK (suspended IN (0, 1)),
  state TEXT NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'learning', 'review', 'relearning')),
  step INTEGER NOT NULL DEFAULT 0 CHECK (step >= 0),
  ease REAL NOT NULL DEFAULT 2.5,
  interval_days REAL NOT NULL DEFAULT 0 CHECK (interval_days >= 0),
  due_at TEXT NOT NULL,
  reps INTEGER NOT NULL DEFAULT 0 CHECK (reps >= 0),
  lapses INTEGER NOT NULL DEFAULT 0 CHECK (lapses >= 0),
  last_reviewed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS flashcards_student_due ON flashcards(student_id, due_at);

-- Histórico de respostas (para o resumo do mentor: revisados hoje).
CREATE TABLE IF NOT EXISTS flashcard_reviews (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL REFERENCES flashcards(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 4),
  correct INTEGER CHECK (correct IS NULL OR correct IN (0, 1)),
  prev_state TEXT NOT NULL,
  interval_days REAL NOT NULL,
  reviewed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS flashcard_reviews_student ON flashcard_reviews(student_id, reviewed_at);
