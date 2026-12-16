-- Marca as sessões lançadas pelo mentor em nome do aluno.
-- Só adiciona coluna (padrão 0 = lançada pelo próprio aluno).
ALTER TABLE plan_sessions ADD COLUMN logged_by_mentor INTEGER NOT NULL DEFAULT 0 CHECK (logged_by_mentor IN (0, 1));
