-- Blocos iguais dividem a marca "Questões do banco do sistema" (pedido do Pedro): nos planos ativos, cada
-- tarefa-base do mesmo bloco de uma tarefa marcada também fica marcada, mesmo em metas ainda ocultas.
-- Não libera nada nem mexe em caderno. Roda uma vez. Depois disso, desmarcar uma tarefa vale só para ela.
UPDATE plan_tasks SET question_bank = 1
WHERE kind = 'base' AND block_id IS NOT NULL AND question_bank = 0
  AND assignment_id IN (SELECT id FROM plan_assignments WHERE status = 'active')
  AND EXISTS (
    SELECT 1 FROM plan_tasks s
    WHERE s.assignment_id = plan_tasks.assignment_id AND s.block_id = plan_tasks.block_id AND s.kind = 'base'
      AND s.question_bank = 1);
