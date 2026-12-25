-- Bloco ignorado pelo mentor numa meta do aluno (pedido do Pedro): fica guardado no plano, mas não chega ao
-- aluno, não conta na meta nem segura a próxima. Dá para reativar. Migração incremental (só coluna nova).
-- Para desfazer: ALTER TABLE plan_tasks DROP COLUMN ignored;
ALTER TABLE plan_tasks ADD COLUMN ignored INTEGER NOT NULL DEFAULT 0 CHECK (ignored IN (0, 1));
