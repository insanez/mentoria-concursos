-- "Zerar respondidas" da tela Resolver: a resposta continua guardada (conta no total de questões do
-- aluno, no rank e no ranking), mas deixa de marcar a questão como resolvida ou errada.
-- Migração incremental (só coluna nova). Para desfazer: ALTER TABLE question_answers DROP COLUMN cleared_at.
ALTER TABLE question_answers ADD COLUMN cleared_at TEXT;
