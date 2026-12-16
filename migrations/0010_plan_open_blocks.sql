-- Fila móvel: quantos blocos-base da meta ficam abertos ao mesmo tempo para o aluno.
-- 0 = sem limite (todos os blocos liberados pelo mentor aparecem). Padrão: 3.
ALTER TABLE plan_assignments ADD COLUMN open_blocks INTEGER NOT NULL DEFAULT 3 CHECK (open_blocks BETWEEN 0 AND 20);
