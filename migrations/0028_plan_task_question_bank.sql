-- Bloco do plano com "Questões do banco do sistema": vale como caderno e o aluno resolve no próprio app.
-- As respostas no banco contam na meta de questões do bloco por uma sessão automática do dia
-- (plan_sessions.from_question_bank = 1); question_answers.session_id diz em qual sessão a resposta entrou.
-- Migração incremental (só colunas novas). Para desfazer: DROP COLUMN das três colunas.
ALTER TABLE plan_tasks ADD COLUMN question_bank INTEGER NOT NULL DEFAULT 0 CHECK (question_bank IN (0, 1));
ALTER TABLE plan_sessions ADD COLUMN from_question_bank INTEGER NOT NULL DEFAULT 0 CHECK (from_question_bank IN (0, 1));
ALTER TABLE question_answers ADD COLUMN session_id TEXT REFERENCES plan_sessions(id) ON DELETE SET NULL;
