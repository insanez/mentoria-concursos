-- PMAL 2027 — Soldado: Licitações vira um bloco à parte em Direito Administrativo (6 blocos).
-- Ordem: 1 Princípios, 2 Poderes, 3 Atos, 4 Serviço/bens/contratos, 5 Licitações (b06), 6 Controle (b05).
-- São 5 metas, então no modelo a meta 5 tem dois blocos (Licitações e Controle, 20 questões cada).
-- Sem o modelo importado, não faz nada. Nada é apagado.

-- 1. Modelo
UPDATE plan_template_blocks SET topic = 'Serviço público, bens públicos e contratos administrativos.'
WHERE id = 'pmal-soldado-2027:administrativo:b04';
UPDATE plan_template_blocks SET position = 6 WHERE id = 'pmal-soldado-2027:administrativo:b05';
INSERT OR IGNORE INTO plan_template_blocks (id, discipline_id, position, topic)
SELECT 'pmal-soldado-2027:administrativo:b06', id, 5, 'Licitações.'
FROM plan_template_disciplines WHERE id = 'pmal-soldado-2027:administrativo';

UPDATE plan_template_tasks SET block_id = 'pmal-soldado-2027:administrativo:b06', question_target = 20
WHERE id = 'pmal-soldado-2027:m05:administrativo';
INSERT INTO plan_template_tasks (id, week_id, discipline_id, block_id, cycle, question_target, links)
SELECT 'pmal-soldado-2027:m05:administrativo-controle', week_id, discipline_id,
  'pmal-soldado-2027:administrativo:b05', 1, 20, '[]'
FROM plan_template_tasks WHERE id = 'pmal-soldado-2027:m05:administrativo'
ON CONFLICT (id) DO UPDATE SET block_id = excluded.block_id, question_target = excluded.question_target;

-- 2. Edital (o título só muda se o mentor não o editou)
UPDATE topics SET title = 'Serviço público, bens públicos e contratos administrativos'
WHERE id = 'edital:pmal-soldado-2027:administrativo:b04'
  AND title = 'Serviço público, bens públicos, contratos administrativos e licitação';
UPDATE topics SET sort_order = 6 WHERE id = 'edital:pmal-soldado-2027:administrativo:b05' AND sort_order = 5;
INSERT OR IGNORE INTO topics (id, subject_id, parent_id, title, sort_order)
SELECT 'edital:pmal-soldado-2027:administrativo:b06', id, NULL, 'Licitações', 5
FROM subjects WHERE id = 'edital:pmal-soldado-2027:administrativo';

-- 3. Planos ativos que já têm o PMAL. O bloco novo só entra se a sequência for a padrão
-- (b01 a b04 nas 4 primeiras tarefas), se houver tarefas para os 6 blocos e se, da 5ª tarefa em
-- diante, nenhuma tiver sessão, caderno, instrução, liberação ou ajuste. Os passos seguintes só
-- agem em quem recebeu o bloco novo.
WITH seq AS (
  SELECT t.*, b.template_block_id,
    ROW_NUMBER() OVER (PARTITION BY t.assignment_id ORDER BY w.number, t.position, t.id) - 1 AS i
  FROM plan_tasks t
  JOIN plan_weeks w ON w.id = t.week_id
  LEFT JOIN plan_blocks b ON b.id = t.block_id
  WHERE t.kind = 'base' AND t.discipline_id = 'pmal-soldado-2027:administrativo'
)
INSERT OR IGNORE INTO plan_blocks (id, assignment_id, template_block_id, discipline_id, discipline_name,
  discipline_position, position, topic)
SELECT lower(hex(randomblob(16))), a.id, 'pmal-soldado-2027:administrativo:b06', b.discipline_id, b.discipline_name,
  b.discipline_position, 5, 'Licitações.'
FROM plan_assignments a
JOIN plan_blocks b ON b.assignment_id = a.id AND b.template_block_id = 'pmal-soldado-2027:administrativo:b04'
WHERE a.template_id = 'pmal-soldado-2027' AND a.status = 'active'
  AND (SELECT COUNT(*) FROM seq s WHERE s.assignment_id = a.id) >= 6
  AND NOT EXISTS (
    SELECT 1 FROM seq s WHERE s.assignment_id = a.id AND s.i < 4
      AND s.template_block_id IS NOT 'pmal-soldado-2027:administrativo:b0' || (s.i + 1)
  )
  AND NOT EXISTS (
    SELECT 1 FROM seq s WHERE s.assignment_id = a.id AND s.i >= 4
      AND (s.links <> '[]' OR s.instructions IS NOT NULL OR s.released = 1 OR s.manual_order IS NOT NULL
        OR EXISTS (SELECT 1 FROM plan_sessions x WHERE x.task_id = s.id)
        OR EXISTS (SELECT 1 FROM plan_tasks r WHERE r.replaces_task_id = s.id))
  );

UPDATE plan_blocks SET position = 6
WHERE template_block_id = 'pmal-soldado-2027:administrativo:b05'
  AND assignment_id IN (SELECT assignment_id FROM plan_blocks WHERE template_block_id = 'pmal-soldado-2027:administrativo:b06');
UPDATE plan_blocks SET topic = 'Serviço público, bens públicos e contratos administrativos.'
WHERE template_block_id = 'pmal-soldado-2027:administrativo:b04'
  AND topic = 'Serviço público, bens públicos, contratos administrativos e licitação.'
  AND assignment_id IN (SELECT assignment_id FROM plan_blocks WHERE template_block_id = 'pmal-soldado-2027:administrativo:b06');

-- As tarefas continuam nas mesmas metas e com as mesmas questões; muda só o assunto da 5ª em diante.
WITH seq AS (
  SELECT t.id, t.assignment_id,
    ROW_NUMBER() OVER (PARTITION BY t.assignment_id ORDER BY w.number, t.position, t.id) - 1 AS i
  FROM plan_tasks t
  JOIN plan_weeks w ON w.id = t.week_id
  WHERE t.kind = 'base' AND t.discipline_id = 'pmal-soldado-2027:administrativo'
), target AS (
  SELECT s.id, b.id AS block_id, s.i / 6 + 1 AS cycle
  FROM seq s
  JOIN plan_blocks b ON b.assignment_id = s.assignment_id AND b.position = s.i % 6 + 1
    AND b.discipline_id = 'pmal-soldado-2027:administrativo'
  WHERE s.i >= 4
    AND s.assignment_id IN (SELECT assignment_id FROM plan_blocks WHERE template_block_id = 'pmal-soldado-2027:administrativo:b06')
)
UPDATE plan_tasks SET block_id = target.block_id, cycle = target.cycle,
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM target WHERE target.id = plan_tasks.id;
