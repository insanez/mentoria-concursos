-- Liberação manual pelo mentor: o aluno só vê metas e blocos marcados.
-- Só adiciona colunas (padrão 0 = não liberado). Revisões e complementos já
-- criados pelo mentor ficam liberados.
ALTER TABLE plan_weeks ADD COLUMN released INTEGER NOT NULL DEFAULT 0 CHECK (released IN (0, 1));
ALTER TABLE plan_tasks ADD COLUMN released INTEGER NOT NULL DEFAULT 0 CHECK (released IN (0, 1));
UPDATE plan_tasks SET released = 1 WHERE kind <> 'base';
