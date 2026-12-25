-- PCPE 2027 — Português vira um bloco único com todo o conteúdo do edital (pedido do Pedro): um caderno só
-- abarca todos os assuntos. Os blocos b02 a b06 saem do modelo, dos planos e do edital; não reaproveite os ids.
-- Nos planos dos alunos nenhuma tarefa é criada nem apagada: todas passam a apontar para o b01, com as mesmas
-- questões, liberação e sessões, e com o caderno que já estava em algum dos blocos. Rodar de novo não muda nada.

CREATE TABLE IF NOT EXISTS _m0044_new (topic TEXT NOT NULL);
DELETE FROM _m0044_new;
INSERT INTO _m0044_new (topic) VALUES
  ('Bloco único com todo o conteúdo do edital: interpretação e compreensão de textos, gêneros e tipologia textual, ortografia, classes de palavras, tempos verbais, coesão textual, sintaxe, coordenação e subordinação, pontuação, concordância, regência, crase, colocação pronominal, semântica, reescrita e correspondência oficial.');

-- Os textos antigos, sem o ponto final.
CREATE TABLE IF NOT EXISTS _m0044_old (id TEXT PRIMARY KEY, topic TEXT NOT NULL);
INSERT OR REPLACE INTO _m0044_old (id, topic) VALUES
  ('pcpe-agente-2027:portugues:b01', 'Interpretação, compreensão, gêneros, tipologia e ortografia'),
  ('pcpe-agente-2027:portugues:b02', 'Classes de palavras, tempos verbais e coesão textual'),
  ('pcpe-agente-2027:portugues:b03', 'Sintaxe, coordenação e subordinação'),
  ('pcpe-agente-2027:portugues:b04', 'Pontuação e concordância'),
  ('pcpe-agente-2027:portugues:b05', 'Regência, crase e colocação pronominal'),
  ('pcpe-agente-2027:portugues:b06', 'Semântica, reescrita e correspondência oficial');

-- 1. Modelo: as 12 metas apontam para o b01, cada uma em uma volta (volta = número da meta).
UPDATE plan_template_blocks SET topic = (SELECT topic FROM _m0044_new) WHERE id = 'pcpe-agente-2027:portugues:b01';

UPDATE plan_template_tasks
SET block_id = 'pcpe-agente-2027:portugues:b01',
    cycle = (SELECT w.number FROM plan_template_weeks w WHERE w.id = plan_template_tasks.week_id)
WHERE discipline_id = 'pcpe-agente-2027:portugues'
  AND EXISTS (SELECT 1 FROM plan_template_blocks WHERE id = 'pcpe-agente-2027:portugues:b01');

-- 2. Planos dos alunos: por plano, o bloco que fica (b01) e os cadernos da matéria, sem repetir endereço.
CREATE TABLE IF NOT EXISTS _m0044_plan (assignment_id TEXT PRIMARY KEY, keep_id TEXT NOT NULL, links TEXT NOT NULL, question_bank INTEGER NOT NULL);
INSERT OR IGNORE INTO _m0044_plan (assignment_id, keep_id, links, question_bank)
SELECT k.assignment_id, k.id,
  (SELECT json_group_array(json(u.link)) FROM (
     SELECT j.value AS link, MIN(printf('%04d%04d', b.position, j.key)) AS ord
     FROM plan_tasks t JOIN plan_blocks b ON b.id = t.block_id, json_each(t.links) j
     WHERE b.assignment_id = k.assignment_id AND b.template_block_id IN (SELECT id FROM _m0044_old) AND t.kind = 'base'
     GROUP BY json_extract(j.value, '$.url') ORDER BY ord) u),
  COALESCE((SELECT MAX(t.question_bank) FROM plan_tasks t JOIN plan_blocks b ON b.id = t.block_id
     WHERE b.assignment_id = k.assignment_id AND b.template_block_id IN (SELECT id FROM _m0044_old) AND t.kind = 'base'), 0)
FROM plan_blocks k
WHERE k.template_block_id = 'pcpe-agente-2027:portugues:b01'
  AND EXISTS (SELECT 1 FROM plan_blocks d WHERE d.assignment_id = k.assignment_id
              AND d.template_block_id IN (SELECT id FROM _m0044_old WHERE id <> 'pcpe-agente-2027:portugues:b01'));

-- Inclui revisões e complementos dos blocos que saem.
UPDATE plan_tasks SET block_id = (SELECT p.keep_id FROM _m0044_plan p WHERE p.assignment_id = plan_tasks.assignment_id)
WHERE assignment_id IN (SELECT assignment_id FROM _m0044_plan)
  AND block_id IN (SELECT id FROM plan_blocks WHERE template_block_id IN (SELECT id FROM _m0044_old));

-- Mesmo caderno em todas as metas; a volta passa a contar cada repetição do bloco.
UPDATE plan_tasks
SET links = (SELECT p.links FROM _m0044_plan p WHERE p.keep_id = plan_tasks.block_id),
    question_bank = (SELECT p.question_bank FROM _m0044_plan p WHERE p.keep_id = plan_tasks.block_id),
    cycle = (SELECT COUNT(*) FROM plan_tasks o JOIN plan_weeks ow ON ow.id = o.week_id JOIN plan_weeks w ON w.id = plan_tasks.week_id
             WHERE o.block_id = plan_tasks.block_id AND o.kind = 'base'
               AND (ow.number, o.position, o.id) <= (w.number, plan_tasks.position, plan_tasks.id)),
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE kind = 'base' AND block_id IN (SELECT keep_id FROM _m0044_plan);

UPDATE plan_blocks SET topic = (SELECT topic FROM _m0044_new), article_range = NULL
WHERE id IN (SELECT keep_id FROM _m0044_plan);
DELETE FROM plan_blocks
WHERE assignment_id IN (SELECT assignment_id FROM _m0044_plan)
  AND template_block_id IN (SELECT id FROM _m0044_old WHERE id <> 'pcpe-agente-2027:portugues:b01');

-- 3. Caderno do modelo (vale para os próximos alunos): os que já estavam no modelo ou, sem nenhum, o do plano ativo mais recente.
INSERT INTO plan_template_block_links (template_block_id, links, updated_by, updated_at)
SELECT 'pcpe-agente-2027:portugues:b01', s.links, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM (
  SELECT 0 AS pri, '' AS at, (SELECT json_group_array(json(u.link)) FROM (
      SELECT j.value AS link, MIN(m.template_block_id || printf('%04d', j.key)) AS ord
      FROM plan_template_block_links m, json_each(m.links) j WHERE m.template_block_id IN (SELECT id FROM _m0044_old)
      GROUP BY json_extract(j.value, '$.url') ORDER BY ord) u) AS links
  UNION ALL
  SELECT 1, a.assigned_at, p.links FROM _m0044_plan p JOIN plan_assignments a ON a.id = p.assignment_id WHERE a.status = 'active'
) s
WHERE s.links <> '[]' AND EXISTS (SELECT 1 FROM plan_template_blocks WHERE id = 'pcpe-agente-2027:portugues:b01')
ORDER BY s.pri, s.at DESC LIMIT 1
ON CONFLICT (template_block_id) DO UPDATE SET links = excluded.links, updated_at = excluded.updated_at
WHERE excluded.links <> plan_template_block_links.links;
DELETE FROM plan_template_block_links WHERE template_block_id IN (SELECT id FROM _m0044_old WHERE id <> 'pcpe-agente-2027:portugues:b01');

DELETE FROM plan_template_blocks WHERE id IN (SELECT id FROM _m0044_old WHERE id <> 'pcpe-agente-2027:portugues:b01');

-- 4. Flashcards guardam o assunto em texto: os dos alunos com plano ativo da PCPE vão para o baralho do bloco único.
UPDATE flashcards SET topic = (SELECT topic FROM _m0044_new)
WHERE subject = 'Português' AND rtrim(topic, '.') IN (SELECT topic FROM _m0044_old)
  AND student_id IN (SELECT student_id FROM plan_assignments WHERE template_id = 'pcpe-agente-2027' AND status = 'active');

-- 5. Edital: assunto com dado de aluno ou editado pelo mentor fica como está.
UPDATE topics SET title = (SELECT rtrim(topic, '.') FROM _m0044_new)
WHERE id = 'edital:pcpe-agente-2027:portugues:b01' AND title = (SELECT topic FROM _m0044_old WHERE id = 'pcpe-agente-2027:portugues:b01');

DELETE FROM topics
WHERE id IN (SELECT 'edital:' || id FROM _m0044_old WHERE id <> 'pcpe-agente-2027:portugues:b01')
  AND status = 'nao_iniciado' AND manual_revisions = 0 AND notes = '' AND links = '[]'
  AND NOT EXISTS (SELECT 1 FROM topics c WHERE c.parent_id = topics.id)
  AND NOT EXISTS (SELECT 1 FROM study_logs l WHERE l.topic_id = topics.id)
  AND NOT EXISTS (SELECT 1 FROM study_activities a WHERE a.topic_id = topics.id)
  AND NOT EXISTS (SELECT 1 FROM student_topic_progress p WHERE p.topic_id = topics.id);

-- 6. Banco de Questões: o que estiver ligado aos blocos que saem passa para o bloco único.
UPDATE question_laws SET block_id = 'pcpe-agente-2027:portugues:b01' WHERE block_id IN (SELECT id FROM _m0044_old);
UPDATE questions SET block_id = 'pcpe-agente-2027:portugues:b01' WHERE block_id IN (SELECT id FROM _m0044_old);
UPDATE OR IGNORE question_law_blocks SET block_id = 'pcpe-agente-2027:portugues:b01' WHERE block_id IN (SELECT id FROM _m0044_old);
DELETE FROM question_law_blocks
WHERE block_id IN (SELECT id FROM _m0044_old WHERE id <> 'pcpe-agente-2027:portugues:b01')
  OR (block_id = 'pcpe-agente-2027:portugues:b01'
      AND EXISTS (SELECT 1 FROM question_laws l WHERE l.id = question_law_blocks.law_id AND l.block_id = question_law_blocks.block_id));

DROP TABLE _m0044_plan;
DROP TABLE _m0044_old;
DROP TABLE _m0044_new;
