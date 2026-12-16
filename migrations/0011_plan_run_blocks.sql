-- Intercalação: quantos blocos seguidos de cada matéria antes de passar para a próxima.
-- NULL = padrão (2 blocos); 0 = automático (cerca de 60 questões da matéria por vez).
ALTER TABLE plan_discipline_settings ADD COLUMN run_blocks INTEGER CHECK (run_blocks IS NULL OR run_blocks BETWEEN 0 AND 20);
