-- Ordem manual dos blocos na meta (o mentor arrasta). NULL = ordem automática (intercalada).
ALTER TABLE plan_tasks ADD COLUMN manual_order INTEGER;
