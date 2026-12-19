-- PPPE 2027 — Legislação Estadual: o Código Penitenciário (Lei 15.755/2016) vira um bloco só (b01).
-- A segunda metade (b02) sai do modelo, dos planos, do edital e do Banco de Questões.
-- Plano de aluno: na meta com as duas metades, a tarefa do b01 fica com a soma das questões e a do b02 sai,
-- só se estiver intocada (sem sessão, caderno, instrução ou complemento). Qualquer outra tarefa do b02
-- continua, com as sessões e os cadernos, apontando para o bloco único. Rodar de novo não muda nada.

-- 1. Modelo: 7 blocos em sequência, duas voltas completas em 14 metas.
UPDATE plan_template_blocks SET topic = 'Código Penitenciário de Pernambuco — Lei 15.755/2016.'
WHERE id = 'pppe-policial-penal-2027:legislacao-estadual:b01';

UPDATE plan_template_tasks
SET block_id = 'pppe-policial-penal-2027:legislacao-estadual:b0' || (
      SELECT CASE (w.number - 1) % 7 WHEN 0 THEN 1 ELSE (w.number - 1) % 7 + 2 END
      FROM plan_template_weeks w WHERE w.id = plan_template_tasks.week_id),
    cycle = (SELECT (w.number - 1) / 7 + 1 FROM plan_template_weeks w WHERE w.id = plan_template_tasks.week_id)
WHERE discipline_id = 'pppe-policial-penal-2027:legislacao-estadual'
  AND EXISTS (SELECT 1 FROM plan_template_blocks WHERE id = 'pppe-policial-penal-2027:legislacao-estadual:b02');

UPDATE plan_template_blocks SET position = position - 1
WHERE discipline_id = 'pppe-policial-penal-2027:legislacao-estadual' AND position > 2
  AND EXISTS (SELECT 1 FROM plan_template_blocks b WHERE b.id = 'pppe-policial-penal-2027:legislacao-estadual:b02');

DELETE FROM plan_template_blocks WHERE id = 'pppe-policial-penal-2027:legislacao-estadual:b02';

-- 2. Planos dos alunos. _m0032: tarefa do b02 que sai e a do b01, na mesma meta, que recebe as questões.
CREATE TABLE IF NOT EXISTS _m0032 (drop_id TEXT PRIMARY KEY, keep_id TEXT NOT NULL UNIQUE, q INTEGER NOT NULL);
INSERT OR IGNORE INTO _m0032 (drop_id, keep_id, q)
SELECT t2.id, t1.id, t2.question_target
FROM plan_tasks t2
JOIN plan_blocks b2 ON b2.id = t2.block_id AND b2.template_block_id = 'pppe-policial-penal-2027:legislacao-estadual:b02'
JOIN plan_blocks b1 ON b1.assignment_id = b2.assignment_id AND b1.template_block_id = 'pppe-policial-penal-2027:legislacao-estadual:b01'
JOIN plan_tasks t1 ON t1.block_id = b1.id AND t1.week_id = t2.week_id AND t1.kind = 'base'
WHERE t2.kind = 'base' AND t2.links = '[]' AND COALESCE(t2.instructions, '') = '' AND t2.question_bank = 0
  AND NOT EXISTS (SELECT 1 FROM plan_sessions s WHERE s.task_id = t2.id)
  AND NOT EXISTS (SELECT 1 FROM plan_tasks x WHERE x.replaces_task_id = t2.id);

UPDATE plan_tasks
SET question_target = question_target + (SELECT m.q FROM _m0032 m WHERE m.keep_id = plan_tasks.id),
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id IN (SELECT keep_id FROM _m0032);

DELETE FROM plan_tasks WHERE id IN (SELECT drop_id FROM _m0032);
DROP TABLE _m0032;

UPDATE plan_blocks SET topic = 'Código Penitenciário de Pernambuco — Lei 15.755/2016.'
WHERE template_block_id = 'pppe-policial-penal-2027:legislacao-estadual:b01';

UPDATE plan_tasks
SET block_id = (
  SELECT b1.id FROM plan_blocks b2
  JOIN plan_blocks b1 ON b1.assignment_id = b2.assignment_id AND b1.template_block_id = 'pppe-policial-penal-2027:legislacao-estadual:b01'
  WHERE b2.id = plan_tasks.block_id)
WHERE block_id IN (
  SELECT b2.id FROM plan_blocks b2
  JOIN plan_blocks b1 ON b1.assignment_id = b2.assignment_id AND b1.template_block_id = 'pppe-policial-penal-2027:legislacao-estadual:b01'
  WHERE b2.template_block_id = 'pppe-policial-penal-2027:legislacao-estadual:b02');

UPDATE plan_blocks SET position = position - 1
WHERE discipline_id = 'pppe-policial-penal-2027:legislacao-estadual' AND position > 2
  AND EXISTS (SELECT 1 FROM plan_blocks b WHERE b.assignment_id = plan_blocks.assignment_id
              AND b.template_block_id = 'pppe-policial-penal-2027:legislacao-estadual:b02');

DELETE FROM plan_blocks
WHERE template_block_id = 'pppe-policial-penal-2027:legislacao-estadual:b02'
  AND NOT EXISTS (SELECT 1 FROM plan_tasks t WHERE t.block_id = plan_blocks.id);

-- 3. Edital: assunto com dado de aluno ou editado pelo mentor fica como está.
UPDATE topics SET title = 'Código Penitenciário de Pernambuco — Lei 15.755/2016'
WHERE id = 'edital:pppe-policial-penal-2027:legislacao-estadual:b01'
  AND title = 'Código Penitenciário de Pernambuco — Lei 15.755/2016, primeira metade';

DELETE FROM topics
WHERE id = 'edital:pppe-policial-penal-2027:legislacao-estadual:b02'
  AND status = 'nao_iniciado' AND manual_revisions = 0 AND notes = '' AND links = '[]'
  AND NOT EXISTS (SELECT 1 FROM topics c WHERE c.parent_id = topics.id)
  AND NOT EXISTS (SELECT 1 FROM study_logs l WHERE l.topic_id = topics.id)
  AND NOT EXISTS (SELECT 1 FROM study_activities a WHERE a.topic_id = topics.id)
  AND NOT EXISTS (SELECT 1 FROM student_topic_progress p WHERE p.topic_id = topics.id);

-- 4. Banco de Questões: a lei fica ligada só ao bloco único (question_laws.block_id já é o b01).
DELETE FROM question_law_blocks WHERE block_id = 'pppe-policial-penal-2027:legislacao-estadual:b02';
UPDATE questions SET block_id = NULL WHERE block_id = 'pppe-policial-penal-2027:legislacao-estadual:b02';
