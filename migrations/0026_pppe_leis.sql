-- PPPE 2027 — Legislação Especial: a partir da meta 2, um bloco para cada lei (pedido do Pedro).
-- A meta 1 continua com o bloco agrupado b01 (Drogas e Abuso de Autoridade). Os blocos b02 a b06 passam a
-- ser a primeira lei do grupo antigo, entram b08 a b20 e a meta 8 (volta 2 do b01) usa b08 e b09.
-- A matéria continua com 120 questões por meta, divididas por igual entre as leis da meta (resto na última).
-- Nada é apagado. Sem o modelo importado, não faz nada.

CREATE TABLE IF NOT EXISTS _m0026_block (code TEXT PRIMARY KEY, pos INTEGER NOT NULL, topic TEXT NOT NULL);
INSERT OR REPLACE INTO _m0026_block (code, pos, topic) VALUES
  ('b01', 1, 'Lei de Drogas e Abuso de Autoridade.'),
  ('b08', 2, 'Lei de Drogas (Lei 11.343/2006).'),
  ('b09', 3, 'Abuso de Autoridade (Lei 13.869/2019).'),
  ('b02', 4, 'Tortura (Lei 9.455/1997).'),
  ('b10', 5, 'Crimes Hediondos (Lei 8.072/1990).'),
  ('b11', 6, 'Racismo (Lei 7.716/1989).'),
  ('b03', 7, 'Estatuto da Criança e do Adolescente (Lei 8.069/1990).'),
  ('b12', 8, 'Estatuto da Pessoa Idosa (Lei 10.741/2003).'),
  ('b13', 9, 'Estatuto da Juventude (Lei 12.852/2013).'),
  ('b04', 10, 'Estatuto do Desarmamento (Lei 10.826/2003).'),
  ('b14', 11, 'Crimes Ambientais (Lei 9.605/1998).'),
  ('b15', 12, 'Crimes de Trânsito (Código de Trânsito Brasileiro, Lei 9.503/1997).'),
  ('b05', 13, 'Maria da Penha (Lei 11.340/2006).'),
  ('b16', 14, 'Investigação Criminal conduzida pelo Delegado de Polícia (Lei 12.830/2013).'),
  ('b17', 15, 'Juizados Especiais Criminais (Lei 9.099/1995).'),
  ('b18', 16, 'Crimes Eleitorais (Código Eleitoral, Lei 4.737/1965).'),
  ('b06', 17, 'Lavagem de Dinheiro (Lei 9.613/1998).'),
  ('b19', 18, 'Organizações Criminosas (Lei 12.850/2013).'),
  ('b20', 19, 'Interceptação Telefônica (Lei 9.296/1996).'),
  ('b07', 20, 'Lei 15.358/2026 — marco legal de combate ao crime organizado.');

-- Leis de cada grupo antigo: idx 0 fica com a tarefa que já existe, as outras entram como tarefa nova.
CREATE TABLE IF NOT EXISTS _m0026_law (grp TEXT NOT NULL, code TEXT NOT NULL, idx INTEGER NOT NULL, n INTEGER NOT NULL);
INSERT INTO _m0026_law (grp, code, idx, n) VALUES
  ('b01', 'b08', 0, 2),
  ('b01', 'b09', 1, 2),
  ('b02', 'b02', 0, 3),
  ('b02', 'b10', 1, 3),
  ('b02', 'b11', 2, 3),
  ('b03', 'b03', 0, 3),
  ('b03', 'b12', 1, 3),
  ('b03', 'b13', 2, 3),
  ('b04', 'b04', 0, 3),
  ('b04', 'b14', 1, 3),
  ('b04', 'b15', 2, 3),
  ('b05', 'b05', 0, 4),
  ('b05', 'b16', 1, 4),
  ('b05', 'b17', 2, 4),
  ('b05', 'b18', 3, 4),
  ('b06', 'b06', 0, 3),
  ('b06', 'b19', 1, 3),
  ('b06', 'b20', 2, 3);

CREATE TABLE IF NOT EXISTS _m0026_old (grp TEXT PRIMARY KEY, topic TEXT NOT NULL);
INSERT OR REPLACE INTO _m0026_old (grp, topic) VALUES
  ('b01', 'Lei de Drogas e Abuso de Autoridade.'),
  ('b02', 'Tortura, Crimes Hediondos e Racismo.'),
  ('b03', 'ECA, Estatuto da Pessoa Idosa e Estatuto da Juventude.'),
  ('b04', 'Desarmamento, Crimes Ambientais e Crimes de Trânsito.'),
  ('b05', 'Maria da Penha, Investigação Criminal, Juizados Especiais e Crimes Eleitorais.'),
  ('b06', 'Lavagem de Dinheiro, Organizações Criminosas e Interceptação Telefônica.');

-- 1. Modelo
INSERT INTO plan_template_blocks (id, discipline_id, position, topic)
SELECT d.id || ':' || k.code, d.id, k.pos, k.topic
FROM _m0026_block k JOIN plan_template_disciplines d ON d.id = 'pppe-policial-penal-2027:legislacao-especial'
WHERE true
ON CONFLICT (id) DO UPDATE SET position = excluded.position, topic = excluded.topic;

WITH task (tid, wk, code, cycle, q) AS (VALUES
  ('m02:legislacao-especial', 'm02', 'b02', 1, 40),
  ('m02:legislacao-especial:b10', 'm02', 'b10', 1, 40),
  ('m02:legislacao-especial:b11', 'm02', 'b11', 1, 40),
  ('m03:legislacao-especial', 'm03', 'b03', 1, 40),
  ('m03:legislacao-especial:b12', 'm03', 'b12', 1, 40),
  ('m03:legislacao-especial:b13', 'm03', 'b13', 1, 40),
  ('m04:legislacao-especial', 'm04', 'b04', 1, 40),
  ('m04:legislacao-especial:b14', 'm04', 'b14', 1, 40),
  ('m04:legislacao-especial:b15', 'm04', 'b15', 1, 40),
  ('m05:legislacao-especial', 'm05', 'b05', 1, 30),
  ('m05:legislacao-especial:b16', 'm05', 'b16', 1, 30),
  ('m05:legislacao-especial:b17', 'm05', 'b17', 1, 30),
  ('m05:legislacao-especial:b18', 'm05', 'b18', 1, 30),
  ('m06:legislacao-especial', 'm06', 'b06', 1, 40),
  ('m06:legislacao-especial:b19', 'm06', 'b19', 1, 40),
  ('m06:legislacao-especial:b20', 'm06', 'b20', 1, 40),
  ('m07:legislacao-especial', 'm07', 'b07', 1, 120),
  ('m08:legislacao-especial', 'm08', 'b08', 2, 60),
  ('m08:legislacao-especial:b09', 'm08', 'b09', 2, 60),
  ('m09:legislacao-especial', 'm09', 'b02', 2, 40),
  ('m09:legislacao-especial:b10', 'm09', 'b10', 2, 40),
  ('m09:legislacao-especial:b11', 'm09', 'b11', 2, 40),
  ('m10:legislacao-especial', 'm10', 'b03', 2, 40),
  ('m10:legislacao-especial:b12', 'm10', 'b12', 2, 40),
  ('m10:legislacao-especial:b13', 'm10', 'b13', 2, 40),
  ('m11:legislacao-especial', 'm11', 'b04', 2, 40),
  ('m11:legislacao-especial:b14', 'm11', 'b14', 2, 40),
  ('m11:legislacao-especial:b15', 'm11', 'b15', 2, 40),
  ('m12:legislacao-especial', 'm12', 'b05', 2, 30),
  ('m12:legislacao-especial:b16', 'm12', 'b16', 2, 30),
  ('m12:legislacao-especial:b17', 'm12', 'b17', 2, 30),
  ('m12:legislacao-especial:b18', 'm12', 'b18', 2, 30),
  ('m13:legislacao-especial', 'm13', 'b06', 2, 40),
  ('m13:legislacao-especial:b19', 'm13', 'b19', 2, 40),
  ('m13:legislacao-especial:b20', 'm13', 'b20', 2, 40),
  ('m14:legislacao-especial', 'm14', 'b07', 2, 120)
)
INSERT INTO plan_template_tasks (id, week_id, discipline_id, block_id, cycle, question_target, links)
SELECT 'pppe-policial-penal-2027:' || task.tid, w.id, 'pppe-policial-penal-2027:legislacao-especial',
  'pppe-policial-penal-2027:legislacao-especial:' || task.code, task.cycle, task.q, '[]'
FROM task JOIN plan_template_weeks w ON w.id = 'pppe-policial-penal-2027:' || task.wk
JOIN plan_template_blocks b ON b.id = 'pppe-policial-penal-2027:legislacao-especial:' || task.code
WHERE true
ON CONFLICT (id) DO UPDATE SET block_id = excluded.block_id, cycle = excluded.cycle, question_target = excluded.question_target;

-- 2. Edital: o título só muda se o mentor não o editou.
UPDATE topics SET
  title = (SELECT rtrim(b.topic, '.') FROM plan_template_blocks b WHERE 'edital:' || b.id = topics.id)
FROM _m0026_old o
WHERE o.grp <> 'b01' AND topics.id = 'edital:pppe-policial-penal-2027:legislacao-especial:' || o.grp
  AND topics.title = rtrim(o.topic, '.');
UPDATE topics SET
  sort_order = (SELECT b.position FROM plan_template_blocks b WHERE 'edital:' || b.id = topics.id)
WHERE id IN (SELECT 'edital:' || id FROM plan_template_blocks WHERE discipline_id = 'pppe-policial-penal-2027:legislacao-especial');
INSERT OR IGNORE INTO topics (id, subject_id, parent_id, title, sort_order)
SELECT 'edital:' || b.id, s.id, NULL, rtrim(b.topic, '.'), b.position
FROM plan_template_blocks b JOIN subjects s ON s.id = 'edital:' || b.discipline_id
WHERE b.discipline_id = 'pppe-policial-penal-2027:legislacao-especial';

-- 3. Planos ativos do PPPE. Uma tarefa agrupada (meta 2 em diante) só é dividida se estiver intocada: sem
-- sessão, caderno, instrução ou complemento, sozinha na matéria naquela meta e com o bloco sem edição do mentor.
-- Nos grupos b02 a b06 o bloco é renomeado, então todas as tarefas que usam o bloco precisam estar assim;
-- se uma não estiver, o grupo inteiro fica como está nesse plano.
CREATE TABLE IF NOT EXISTS _m0026_task (task_id TEXT PRIMARY KEY, assignment_id TEXT NOT NULL, grp TEXT NOT NULL, block_id TEXT NOT NULL);
WITH cand AS (
  SELECT t.id, t.assignment_id, t.block_id, o.grp,
    (t.kind = 'base' AND w.number >= 2 AND t.links = '[]' AND t.instructions IS NULL
      AND NOT EXISTS (SELECT 1 FROM plan_sessions s WHERE s.task_id = t.id)
      AND NOT EXISTS (SELECT 1 FROM plan_tasks r WHERE r.replaces_task_id = t.id)
      AND (SELECT COUNT(*) FROM plan_tasks x WHERE x.week_id = t.week_id AND x.kind = 'base'
             AND x.discipline_id = 'pppe-policial-penal-2027:legislacao-especial') = 1) AS ok
  FROM plan_tasks t
  JOIN plan_assignments a ON a.id = t.assignment_id AND a.status = 'active' AND a.template_id = 'pppe-policial-penal-2027'
  JOIN plan_weeks w ON w.id = t.week_id
  JOIN plan_blocks b ON b.id = t.block_id
  JOIN _m0026_old o ON b.template_block_id = 'pppe-policial-penal-2027:legislacao-especial:' || o.grp AND b.topic = o.topic
)
INSERT OR IGNORE INTO _m0026_task (task_id, assignment_id, grp, block_id)
SELECT c.id, c.assignment_id, c.grp, c.block_id FROM cand c
WHERE c.ok AND (c.grp = 'b01' OR NOT EXISTS (SELECT 1 FROM cand z WHERE z.block_id = c.block_id AND NOT z.ok));

-- Blocos novos da instância (b08 a b20) e o primeiro da lista com o nome da lei.
INSERT OR IGNORE INTO plan_blocks (id, assignment_id, template_block_id, discipline_id, discipline_name,
  discipline_position, position, topic)
SELECT lower(hex(randomblob(16))), b.assignment_id, b.discipline_id || ':' || l.code, b.discipline_id,
  b.discipline_name, b.discipline_position, k.pos, k.topic
FROM (SELECT DISTINCT assignment_id, grp, block_id FROM _m0026_task) e
JOIN plan_blocks b ON b.id = e.block_id
JOIN _m0026_law l ON l.grp = e.grp AND l.code <> e.grp
JOIN _m0026_block k ON k.code = l.code;

UPDATE plan_blocks SET topic = (SELECT k.topic FROM _m0026_block k WHERE k.code = substr(plan_blocks.template_block_id, -3))
WHERE id IN (SELECT block_id FROM _m0026_task WHERE grp <> 'b01');

UPDATE plan_blocks SET position = (SELECT k.pos FROM _m0026_block k WHERE k.code = substr(plan_blocks.template_block_id, -3))
WHERE discipline_id = 'pppe-policial-penal-2027:legislacao-especial'
  AND assignment_id IN (SELECT assignment_id FROM _m0026_task)
  AND substr(template_block_id, -3) IN (SELECT code FROM _m0026_block);

-- Tarefas novas: mesma meta, volta, liberação e ordem manual da tarefa agrupada; questões divididas por igual.
INSERT INTO plan_tasks (id, assignment_id, week_id, kind, template_task_id, block_id, discipline_id, discipline_name,
  cycle, question_target, links, position, created_by, created_at, updated_at, released, manual_order)
SELECT lower(hex(randomblob(16))), t.assignment_id, t.week_id, 'base',
  CASE WHEN t.template_task_id IS NULL THEN NULL ELSE t.template_task_id || ':' || l.code END,
  nb.id, t.discipline_id, t.discipline_name, t.cycle,
  CASE WHEN l.idx = l.n - 1 THEN t.question_target - (t.question_target / l.n) * (l.n - 1) ELSE t.question_target / l.n END,
  '[]', nb.discipline_position * 100 + nb.position, t.created_by,
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), t.released, t.manual_order
FROM _m0026_task e
JOIN plan_tasks t ON t.id = e.task_id
JOIN _m0026_law l ON l.grp = e.grp AND l.idx > 0
JOIN plan_blocks nb ON nb.assignment_id = t.assignment_id
  AND nb.template_block_id = 'pppe-policial-penal-2027:legislacao-especial:' || l.code
WHERE NOT EXISTS (SELECT 1 FROM plan_tasks x WHERE x.week_id = t.week_id AND x.block_id = nb.id AND x.kind = 'base');

-- A tarefa que já existia fica com a primeira lei (no grupo b01, passa para o bloco b08).
UPDATE plan_tasks SET
  block_id = COALESCE((SELECT nb.id FROM _m0026_task e JOIN plan_blocks nb ON nb.assignment_id = e.assignment_id
    AND nb.template_block_id = 'pppe-policial-penal-2027:legislacao-especial:b08'
    WHERE e.task_id = plan_tasks.id AND e.grp = 'b01'), block_id),
  question_target = question_target / (SELECT l.n FROM _m0026_task e JOIN _m0026_law l ON l.grp = e.grp AND l.idx = 0
    WHERE e.task_id = plan_tasks.id),
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id IN (SELECT task_id FROM _m0026_task);

UPDATE plan_tasks SET position = (SELECT b.discipline_position * 100 + b.position FROM plan_blocks b WHERE b.id = plan_tasks.block_id)
WHERE kind = 'base' AND discipline_id = 'pppe-policial-penal-2027:legislacao-especial'
  AND assignment_id IN (SELECT assignment_id FROM _m0026_task);

DROP TABLE _m0026_task;
DROP TABLE _m0026_old;
DROP TABLE _m0026_law;
DROP TABLE _m0026_block;
