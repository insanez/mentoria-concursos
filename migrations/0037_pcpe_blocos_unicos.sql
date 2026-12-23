-- PCPE 2027 — dois assuntos divididos em duas partes viram um bloco só (pedido do Pedro):
--   Legislação Estadual: Lei 6.425/1972 (b02 + b03, fica o b02);
--   Informática: Excel 365 (b03 + b04, fica o b03).
-- A segunda parte sai do modelo, dos planos, do edital e do Banco de Questões. Não reaproveite os ids.
-- Plano de aluno: na meta com as duas partes, a tarefa da primeira fica com a soma das questões, as sessões e
-- os cadernos das duas, e a outra sai. Tarefa da segunda parte com instrução ou complemento, ou sozinha na
-- meta, continua, apontando para o bloco único. Rodar de novo não muda nada.

-- old_keep/old_drop: os textos antigos, sem o ponto final. drop_pos: posição da parte que sai.
CREATE TABLE IF NOT EXISTS _m0037_pair (keep_id TEXT PRIMARY KEY, drop_id TEXT NOT NULL UNIQUE, discipline_id TEXT NOT NULL,
  drop_pos INTEGER NOT NULL, topic TEXT NOT NULL, old_keep TEXT NOT NULL, old_drop TEXT NOT NULL);
INSERT OR REPLACE INTO _m0037_pair (keep_id, drop_id, discipline_id, drop_pos, topic, old_keep, old_drop) VALUES
  ('pcpe-agente-2027:legislacao-estadual:b02', 'pcpe-agente-2027:legislacao-estadual:b03', 'pcpe-agente-2027:legislacao-estadual', 3,
   'Lei 6.425/1972.', 'Lei 6.425/1972 — primeira metade', 'Lei 6.425/1972 — segunda metade'),
  ('pcpe-agente-2027:informatica:b03', 'pcpe-agente-2027:informatica:b04', 'pcpe-agente-2027:informatica', 4,
   'Excel 365: edição, referências, fórmulas, funções, classificação e gráficos.',
   'Excel 365: edição, referências e fórmulas', 'Excel 365: funções, classificação e gráficos');

-- 1. Modelo: 5 blocos em sequência, um por meta (só enquanto a segunda parte ainda existe).
UPDATE plan_template_blocks SET topic = (SELECT p.topic FROM _m0037_pair p WHERE p.keep_id = plan_template_blocks.id)
WHERE id IN (SELECT keep_id FROM _m0037_pair);

UPDATE plan_template_blocks SET position = position - 1
WHERE EXISTS (SELECT 1 FROM _m0037_pair p JOIN plan_template_blocks d ON d.id = p.drop_id
              WHERE p.discipline_id = plan_template_blocks.discipline_id AND plan_template_blocks.position > p.drop_pos);

UPDATE plan_template_tasks
SET block_id = (SELECT b.id FROM plan_template_blocks b JOIN plan_template_weeks w ON w.id = plan_template_tasks.week_id
                WHERE b.discipline_id = plan_template_tasks.discipline_id AND b.position = (w.number - 1) % 5 + 1
                  AND b.id NOT IN (SELECT drop_id FROM _m0037_pair)),
    cycle = (SELECT (w.number - 1) / 5 + 1 FROM plan_template_weeks w WHERE w.id = plan_template_tasks.week_id)
WHERE discipline_id IN (SELECT p.discipline_id FROM _m0037_pair p JOIN plan_template_blocks d ON d.id = p.drop_id);

DELETE FROM plan_template_blocks WHERE id IN (SELECT drop_id FROM _m0037_pair);

-- Cadernos do modelo: o bloco único fica com os das duas partes, sem repetir endereço.
INSERT INTO plan_template_block_links (template_block_id, links, updated_by, updated_at)
SELECT p.keep_id,
  (SELECT json_group_array(json(u.link)) FROM (
     SELECT j.value AS link, MIN((m.template_block_id = p.drop_id) || printf('%04d', j.key)) AS ord
     FROM plan_template_block_links m, json_each(m.links) j
     WHERE m.template_block_id IN (p.keep_id, p.drop_id)
     GROUP BY json_extract(j.value, '$.url') ORDER BY ord) u),
  x.updated_by, x.updated_at
FROM _m0037_pair p JOIN plan_template_block_links x ON x.template_block_id = p.drop_id
WHERE true
ON CONFLICT (template_block_id) DO UPDATE SET links = excluded.links, updated_at = excluded.updated_at;
DELETE FROM plan_template_block_links WHERE template_block_id IN (SELECT drop_id FROM _m0037_pair);

-- 2. Planos dos alunos.
-- _m0037_plan: blocos de aluno que ainda têm as duas partes, com os cadernos e a marca do banco somados.
CREATE TABLE IF NOT EXISTS _m0037_plan (first_id TEXT PRIMARY KEY, second_id TEXT NOT NULL UNIQUE,
  assignment_id TEXT NOT NULL, discipline_id TEXT NOT NULL, drop_pos INTEGER NOT NULL, topic TEXT NOT NULL,
  links TEXT NOT NULL, question_bank INTEGER NOT NULL);
INSERT OR IGNORE INTO _m0037_plan (first_id, second_id, assignment_id, discipline_id, drop_pos, topic, links, question_bank)
SELECT b1.id, b2.id, b1.assignment_id, p.discipline_id, p.drop_pos, p.topic,
  (SELECT json_group_array(json(u.link)) FROM (
     SELECT j.value AS link, MIN((t.block_id = b2.id) || printf('%04d', j.key)) AS ord
     FROM plan_tasks t, json_each(t.links) j
     WHERE t.block_id IN (b1.id, b2.id) AND t.kind = 'base'
     GROUP BY json_extract(j.value, '$.url') ORDER BY ord) u),
  COALESCE((SELECT MAX(t.question_bank) FROM plan_tasks t WHERE t.block_id IN (b1.id, b2.id) AND t.kind = 'base'), 0)
FROM _m0037_pair p
JOIN plan_blocks b1 ON b1.template_block_id = p.keep_id
JOIN plan_blocks b2 ON b2.assignment_id = b1.assignment_id AND b2.template_block_id = p.drop_id;

-- _m0037: tarefa da segunda parte que sai e a da primeira, na mesma meta, que recebe tudo dela.
CREATE TABLE IF NOT EXISTS _m0037 (drop_id TEXT PRIMARY KEY, keep_id TEXT NOT NULL UNIQUE, q INTEGER NOT NULL, released INTEGER NOT NULL);
INSERT OR IGNORE INTO _m0037 (drop_id, keep_id, q, released)
SELECT t2.id, t1.id, t2.question_target, t2.released
FROM _m0037_plan p
JOIN plan_tasks t2 ON t2.block_id = p.second_id AND t2.kind = 'base'
JOIN plan_tasks t1 ON t1.block_id = p.first_id AND t1.week_id = t2.week_id AND t1.kind = 'base'
WHERE COALESCE(t2.instructions, '') = ''
  AND NOT EXISTS (SELECT 1 FROM plan_tasks x WHERE x.replaces_task_id = t2.id);

UPDATE plan_sessions SET task_id = (SELECT m.keep_id FROM _m0037 m WHERE m.drop_id = plan_sessions.task_id)
WHERE task_id IN (SELECT drop_id FROM _m0037);

UPDATE plan_tasks
SET question_target = question_target + (SELECT m.q FROM _m0037 m WHERE m.keep_id = plan_tasks.id),
    released = MAX(released, (SELECT m.released FROM _m0037 m WHERE m.keep_id = plan_tasks.id)),
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id IN (SELECT keep_id FROM _m0037);

DELETE FROM plan_tasks WHERE id IN (SELECT drop_id FROM _m0037);

-- O que sobrou da segunda parte (inclusive revisões e complementos) passa para o bloco único.
UPDATE plan_tasks SET block_id = (SELECT p.first_id FROM _m0037_plan p WHERE p.second_id = plan_tasks.block_id)
WHERE block_id IN (SELECT second_id FROM _m0037_plan);

-- Blocos iguais dividem os cadernos e a marca do banco: o bloco único fica igual em todas as metas.
UPDATE plan_tasks
SET links = (SELECT p.links FROM _m0037_plan p WHERE p.first_id = plan_tasks.block_id),
    question_bank = (SELECT p.question_bank FROM _m0037_plan p WHERE p.first_id = plan_tasks.block_id)
WHERE kind = 'base' AND block_id IN (SELECT first_id FROM _m0037_plan);

UPDATE plan_blocks SET topic = (SELECT p.topic FROM _m0037_plan p WHERE p.first_id = plan_blocks.id), article_range = NULL
WHERE id IN (SELECT first_id FROM _m0037_plan);

UPDATE plan_blocks SET position = position - 1
WHERE EXISTS (SELECT 1 FROM _m0037_plan p WHERE p.assignment_id = plan_blocks.assignment_id
              AND p.discipline_id = plan_blocks.discipline_id AND plan_blocks.position > p.drop_pos);

DELETE FROM plan_blocks WHERE id IN (SELECT second_id FROM _m0037_plan);
DROP TABLE _m0037;
DROP TABLE _m0037_plan;

-- 3. Flashcards guardam o assunto em texto: os das duas partes vão para o baralho do bloco único.
-- Compara só o começo, porque o texto pode ter o intervalo de artigos no fim.
UPDATE flashcards SET topic = (SELECT p.topic FROM _m0037_pair p
  WHERE substr(flashcards.topic, 1, length(p.old_keep)) = p.old_keep OR substr(flashcards.topic, 1, length(p.old_drop)) = p.old_drop)
WHERE EXISTS (SELECT 1 FROM _m0037_pair p
  WHERE substr(flashcards.topic, 1, length(p.old_keep)) = p.old_keep OR substr(flashcards.topic, 1, length(p.old_drop)) = p.old_drop);

-- 4. Edital: assunto com dado de aluno ou editado pelo mentor fica como está.
UPDATE topics SET title = (SELECT rtrim(p.topic, '.') FROM _m0037_pair p WHERE 'edital:' || p.keep_id = topics.id)
WHERE EXISTS (SELECT 1 FROM _m0037_pair p WHERE 'edital:' || p.keep_id = topics.id AND p.old_keep = topics.title);

DELETE FROM topics
WHERE id IN (SELECT 'edital:' || drop_id FROM _m0037_pair)
  AND status = 'nao_iniciado' AND manual_revisions = 0 AND notes = '' AND links = '[]'
  AND NOT EXISTS (SELECT 1 FROM topics c WHERE c.parent_id = topics.id)
  AND NOT EXISTS (SELECT 1 FROM study_logs l WHERE l.topic_id = topics.id)
  AND NOT EXISTS (SELECT 1 FROM study_activities a WHERE a.topic_id = topics.id)
  AND NOT EXISTS (SELECT 1 FROM student_topic_progress p WHERE p.topic_id = topics.id);

-- 5. Banco de Questões: o que estiver ligado à segunda parte passa para o bloco único.
UPDATE question_laws SET block_id = (SELECT p.keep_id FROM _m0037_pair p WHERE p.drop_id = question_laws.block_id)
WHERE block_id IN (SELECT drop_id FROM _m0037_pair);
UPDATE questions SET block_id = (SELECT p.keep_id FROM _m0037_pair p WHERE p.drop_id = questions.block_id)
WHERE block_id IN (SELECT drop_id FROM _m0037_pair);
UPDATE OR IGNORE question_law_blocks SET block_id = (SELECT p.keep_id FROM _m0037_pair p WHERE p.drop_id = question_law_blocks.block_id)
WHERE block_id IN (SELECT drop_id FROM _m0037_pair);
DELETE FROM question_law_blocks
WHERE block_id IN (SELECT drop_id FROM _m0037_pair)
  OR (block_id IN (SELECT keep_id FROM _m0037_pair)
      AND EXISTS (SELECT 1 FROM question_laws l WHERE l.id = question_law_blocks.law_id AND l.block_id = question_law_blocks.block_id));

DROP TABLE _m0037_pair;
