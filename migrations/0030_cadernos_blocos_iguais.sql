-- Blocos iguais dividem os cadernos (pedido do Pedro): nos planos ativos, cada tarefa-base sem caderno
-- recebe os links do mesmo bloco em outra meta (o editado por último), mesmo em metas ainda ocultas.
-- Roda uma vez. Depois disso, tirar o caderno de uma tarefa vale só para ela.
UPDATE plan_tasks SET links = (
  SELECT s.links FROM plan_tasks s
  WHERE s.assignment_id = plan_tasks.assignment_id AND s.block_id = plan_tasks.block_id AND s.kind = 'base'
    AND s.id <> plan_tasks.id AND COALESCE(s.links, '[]') NOT IN ('[]', '')
  ORDER BY s.updated_at DESC, s.id LIMIT 1)
WHERE kind = 'base' AND block_id IS NOT NULL AND COALESCE(links, '[]') IN ('[]', '')
  AND assignment_id IN (SELECT id FROM plan_assignments WHERE status = 'active')
  AND EXISTS (
    SELECT 1 FROM plan_tasks s
    WHERE s.assignment_id = plan_tasks.assignment_id AND s.block_id = plan_tasks.block_id AND s.kind = 'base'
      AND s.id <> plan_tasks.id AND COALESCE(s.links, '[]') NOT IN ('[]', ''));
