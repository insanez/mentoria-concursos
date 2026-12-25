-- PCPE 2027 — um bloco para cada lei (pedido do Pedro): em Direito Penal e Legislação Especial, os blocos b05 a
-- b08 juntavam 13 leis; em Legislação Estadual, o b06 juntava a LC 137/2008 e a LC 317/2015.
-- O bloco antigo vira a primeira lei do grupo e as outras ganham bloco novo. As leis do grupo ficam na mesma
-- meta e dividem por igual as questões que o grupo já tinha (resto na última): o total da meta não muda.
-- Nos planos ativos, só muda tarefa-base intocada (sem sessão, caderno, questões do banco, instrução ou
-- complemento). Bloco agrupado com histórico fica com o nome antigo e aponta para "...:agrupado" no edital, como
-- na 0027. Planos do histórico não mudam. Nada é apagado, e rodar de novo não muda nada.

CREATE TABLE IF NOT EXISTS _m0043_block (disc TEXT NOT NULL, code TEXT NOT NULL, pos INTEGER NOT NULL, topic TEXT NOT NULL, PRIMARY KEY (disc, code));
INSERT OR REPLACE INTO _m0043_block (disc, code, pos, topic) VALUES
  ('penal', 'b01', 1, 'Princípios, aplicação da lei penal, crime e contravenção, tempo, lugar, territorialidade, extraterritorialidade, prazos e disposições constitucionais penais.'),
  ('penal', 'b02', 2, 'Crimes contra a pessoa.'),
  ('penal', 'b03', 3, 'Crimes contra o patrimônio.'),
  ('penal', 'b04', 4, 'Crimes contra a dignidade sexual e a administração pública.'),
  ('penal', 'b05', 5, 'Crimes Hediondos (Lei 8.072/1990).'),
  ('penal', 'b09', 6, 'Racismo (Lei 7.716/1989).'),
  ('penal', 'b10', 7, 'Tortura (Lei 9.455/1997).'),
  ('penal', 'b11', 8, 'Abuso de Autoridade (Lei 13.869/2019).'),
  ('penal', 'b06', 9, 'Estatuto da Criança e do Adolescente (Lei 8.069/1990).'),
  ('penal', 'b12', 10, 'Organizações Criminosas (Lei 12.850/2013).'),
  ('penal', 'b13', 11, 'Crimes de Trânsito (Código de Trânsito Brasileiro, Lei 9.503/1997).'),
  ('penal', 'b07', 12, 'Maria da Penha (Lei 11.340/2006).'),
  ('penal', 'b14', 13, 'Lei de Drogas (Lei 11.343/2006).'),
  ('penal', 'b15', 14, 'Lei Henry Borel (Lei 14.344/2022).'),
  ('penal', 'b08', 15, 'Crimes Ambientais (Lei 9.605/1998).'),
  ('penal', 'b16', 16, 'Estatuto do Desarmamento (Lei 10.826/2003).'),
  ('penal', 'b17', 17, 'Estatuto da Juventude (Lei 12.852/2013).'),
  ('legislacao-estadual', 'b01', 1, 'Constituição de Pernambuco, arts. 101 a 105-B.'),
  ('legislacao-estadual', 'b02', 2, 'Lei 6.425/1972.'),
  ('legislacao-estadual', 'b04', 3, 'Lei 6.123/1968.'),
  ('legislacao-estadual', 'b06', 4, 'LC 137/2008.'),
  ('legislacao-estadual', 'b07', 5, 'LC 317/2015.');
UPDATE _m0043_block SET disc = 'pcpe-agente-2027:' || disc WHERE disc NOT LIKE 'pcpe-agente-2027:%';

-- idx 0 = a lei que fica com o bloco e com a tarefa que já existem; n = nº de leis do grupo.
CREATE TABLE IF NOT EXISTS _m0043_law (disc TEXT NOT NULL, grp TEXT NOT NULL, code TEXT NOT NULL, idx INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (disc, code));
INSERT OR REPLACE INTO _m0043_law (disc, grp, code, idx, n) VALUES
  ('penal', 'b05', 'b05', 0, 4),
  ('penal', 'b05', 'b09', 1, 4),
  ('penal', 'b05', 'b10', 2, 4),
  ('penal', 'b05', 'b11', 3, 4),
  ('penal', 'b06', 'b06', 0, 3),
  ('penal', 'b06', 'b12', 1, 3),
  ('penal', 'b06', 'b13', 2, 3),
  ('penal', 'b07', 'b07', 0, 3),
  ('penal', 'b07', 'b14', 1, 3),
  ('penal', 'b07', 'b15', 2, 3),
  ('penal', 'b08', 'b08', 0, 3),
  ('penal', 'b08', 'b16', 1, 3),
  ('penal', 'b08', 'b17', 2, 3),
  ('legislacao-estadual', 'b06', 'b06', 0, 2),
  ('legislacao-estadual', 'b06', 'b07', 1, 2);
UPDATE _m0043_law SET disc = 'pcpe-agente-2027:' || disc WHERE disc NOT LIKE 'pcpe-agente-2027:%';

CREATE TABLE IF NOT EXISTS _m0043_old (disc TEXT NOT NULL, grp TEXT NOT NULL, topic TEXT NOT NULL, PRIMARY KEY (disc, grp));
INSERT OR REPLACE INTO _m0043_old (disc, grp, topic) VALUES
  ('penal', 'b05', 'Hediondos, racismo, tortura e abuso de autoridade.'),
  ('penal', 'b06', 'ECA, organizações criminosas e crimes de trânsito.'),
  ('penal', 'b07', 'Maria da Penha, Drogas e Henry Borel.'),
  ('penal', 'b08', 'Crimes ambientais, Desarmamento e Estatuto da Juventude.'),
  ('legislacao-estadual', 'b06', 'LC 137/2008 e LC 317/2015.');
UPDATE _m0043_old SET disc = 'pcpe-agente-2027:' || disc WHERE disc NOT LIKE 'pcpe-agente-2027:%';

-- 1. Modelo
INSERT INTO plan_template_blocks (id, discipline_id, position, topic)
SELECT d.id || ':' || k.code, d.id, k.pos, k.topic
FROM _m0043_block k JOIN plan_template_disciplines d ON d.id = k.disc
WHERE true
ON CONFLICT (id) DO UPDATE SET position = excluded.position, topic = excluded.topic;

WITH task (tid, wk, disc, code, cycle, q) AS (VALUES
  ('m04:legislacao-estadual', 'm04', 'legislacao-estadual', 'b06', 1, 45),
  ('m04:legislacao-estadual:b07', 'm04', 'legislacao-estadual', 'b07', 1, 45),
  ('m05:penal', 'm05', 'penal', 'b05', 1, 25),
  ('m05:penal:b09', 'm05', 'penal', 'b09', 1, 25),
  ('m05:penal:b10', 'm05', 'penal', 'b10', 1, 25),
  ('m05:penal:b11', 'm05', 'penal', 'b11', 1, 25),
  ('m06:penal', 'm06', 'penal', 'b06', 1, 33),
  ('m06:penal:b12', 'm06', 'penal', 'b12', 1, 33),
  ('m06:penal:b13', 'm06', 'penal', 'b13', 1, 34),
  ('m07:penal', 'm07', 'penal', 'b07', 1, 33),
  ('m07:penal:b14', 'm07', 'penal', 'b14', 1, 33),
  ('m07:penal:b15', 'm07', 'penal', 'b15', 1, 34),
  ('m08:penal', 'm08', 'penal', 'b08', 1, 33),
  ('m08:penal:b16', 'm08', 'penal', 'b16', 1, 33),
  ('m08:penal:b17', 'm08', 'penal', 'b17', 1, 34),
  ('m08:legislacao-estadual', 'm08', 'legislacao-estadual', 'b06', 2, 45),
  ('m08:legislacao-estadual:b07', 'm08', 'legislacao-estadual', 'b07', 2, 45),
  ('m12:legislacao-estadual', 'm12', 'legislacao-estadual', 'b06', 3, 45),
  ('m12:legislacao-estadual:b07', 'm12', 'legislacao-estadual', 'b07', 3, 45)
)
INSERT INTO plan_template_tasks (id, week_id, discipline_id, block_id, cycle, question_target, links)
SELECT 'pcpe-agente-2027:' || task.tid, w.id, 'pcpe-agente-2027:' || task.disc, b.id, task.cycle, task.q, '[]'
FROM task JOIN plan_template_weeks w ON w.id = 'pcpe-agente-2027:' || task.wk
JOIN plan_template_blocks b ON b.id = 'pcpe-agente-2027:' || task.disc || ':' || task.code
WHERE true
ON CONFLICT (id) DO UPDATE SET block_id = excluded.block_id, cycle = excluded.cycle, question_target = excluded.question_target;

-- 2. Edital: o título só muda se o mentor não o editou.
UPDATE topics SET title = (SELECT rtrim(b.topic, '.') FROM plan_template_blocks b WHERE 'edital:' || b.id = topics.id)
WHERE EXISTS (SELECT 1 FROM _m0043_old o WHERE 'edital:' || o.disc || ':' || o.grp = topics.id AND rtrim(o.topic, '.') = topics.title);
UPDATE topics SET sort_order = (SELECT b.position FROM plan_template_blocks b WHERE 'edital:' || b.id = topics.id)
WHERE id IN (SELECT 'edital:' || b.id FROM plan_template_blocks b WHERE b.discipline_id IN (SELECT disc FROM _m0043_old));
INSERT OR IGNORE INTO topics (id, subject_id, parent_id, title, sort_order)
SELECT 'edital:' || b.id, s.id, NULL, rtrim(b.topic, '.'), b.position
FROM plan_template_blocks b JOIN subjects s ON s.id = 'edital:' || b.discipline_id
WHERE b.discipline_id IN (SELECT disc FROM _m0043_old);

-- 3. Planos ativos: tarefas que serão divididas.
CREATE TABLE IF NOT EXISTS _m0043_task (task_id TEXT PRIMARY KEY, assignment_id TEXT NOT NULL, disc TEXT NOT NULL, grp TEXT NOT NULL, block_id TEXT NOT NULL);
INSERT OR IGNORE INTO _m0043_task (task_id, assignment_id, disc, grp, block_id)
SELECT t.id, t.assignment_id, o.disc, o.grp, b.id
FROM plan_tasks t
JOIN plan_assignments a ON a.id = t.assignment_id AND a.status = 'active' AND a.template_id = 'pcpe-agente-2027'
JOIN plan_blocks b ON b.id = t.block_id
JOIN _m0043_old o ON b.template_block_id = o.disc || ':' || o.grp AND b.topic = o.topic
WHERE t.kind = 'base' AND t.links = '[]' AND t.question_bank = 0 AND t.instructions IS NULL
  AND NOT EXISTS (SELECT 1 FROM plan_sessions s WHERE s.task_id = t.id)
  AND NOT EXISTS (SELECT 1 FROM plan_tasks r WHERE r.replaces_task_id = t.id);

-- Blocos agrupados que têm outra tarefa que fica (histórico).
CREATE TABLE IF NOT EXISTS _m0043_keep (block_id TEXT PRIMARY KEY, disc TEXT NOT NULL, grp TEXT NOT NULL);
INSERT OR IGNORE INTO _m0043_keep (block_id, disc, grp)
SELECT DISTINCT e.block_id, e.disc, e.grp FROM _m0043_task e
WHERE EXISTS (SELECT 1 FROM plan_tasks y WHERE y.block_id = e.block_id AND y.id NOT IN (SELECT task_id FROM _m0043_task));

INSERT OR IGNORE INTO topics (id, subject_id, parent_id, title, sort_order)
SELECT DISTINCT 'edital:' || k.disc || ':' || k.grp || ':agrupado', s.id, NULL, rtrim(o.topic, '.'), b.pos
FROM _m0043_keep k JOIN _m0043_old o ON o.disc = k.disc AND o.grp = k.grp
JOIN _m0043_block b ON b.disc = k.disc AND b.code = k.grp
JOIN subjects s ON s.id = 'edital:' || k.disc;

UPDATE plan_blocks SET template_block_id = template_block_id || ':agrupado'
WHERE id IN (SELECT block_id FROM _m0043_keep);

-- Os outros blocos agrupados viram a primeira lei do grupo.
UPDATE plan_blocks SET topic = (SELECT k.topic FROM _m0043_block k WHERE k.disc || ':' || k.code = plan_blocks.template_block_id),
  article_range = NULL
WHERE id IN (SELECT block_id FROM _m0043_task) AND id NOT IN (SELECT block_id FROM _m0043_keep);

-- Blocos de cada lei que ainda faltam no plano.
INSERT OR IGNORE INTO plan_blocks (id, assignment_id, template_block_id, discipline_id, discipline_name,
  discipline_position, position, topic)
SELECT lower(hex(randomblob(16))), b.assignment_id, l.disc || ':' || l.code, b.discipline_id,
  b.discipline_name, b.discipline_position, k.pos, k.topic
FROM (SELECT DISTINCT disc, grp, block_id FROM _m0043_task) e
JOIN plan_blocks b ON b.id = e.block_id
JOIN _m0043_law l ON l.disc = e.disc AND l.grp = e.grp
JOIN _m0043_block k ON k.disc = l.disc AND k.code = l.code
WHERE NOT EXISTS (SELECT 1 FROM plan_blocks x WHERE x.assignment_id = b.assignment_id AND x.template_block_id = l.disc || ':' || l.code);

UPDATE plan_blocks SET position = (SELECT k.pos FROM _m0043_block k
  WHERE k.disc || ':' || k.code = replace(plan_blocks.template_block_id, ':agrupado', ''))
WHERE EXISTS (SELECT 1 FROM _m0043_task e WHERE e.assignment_id = plan_blocks.assignment_id AND e.disc = plan_blocks.discipline_id)
  AND EXISTS (SELECT 1 FROM _m0043_block k WHERE k.disc || ':' || k.code = replace(plan_blocks.template_block_id, ':agrupado', ''));

-- Tarefas novas (leis 2 em diante): mesma meta, volta, liberação e ordem manual.
INSERT INTO plan_tasks (id, assignment_id, week_id, kind, template_task_id, block_id, discipline_id, discipline_name,
  cycle, question_target, links, position, created_by, created_at, updated_at, released, manual_order, ignored)
SELECT lower(hex(randomblob(16))), t.assignment_id, t.week_id, 'base',
  CASE WHEN t.template_task_id IS NULL THEN NULL ELSE t.template_task_id || ':' || l.code END,
  nb.id, t.discipline_id, t.discipline_name, t.cycle,
  CASE WHEN l.idx = l.n - 1 THEN t.question_target - (t.question_target / l.n) * (l.n - 1) ELSE t.question_target / l.n END,
  '[]', nb.discipline_position * 100 + nb.position, t.created_by,
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), t.released, t.manual_order, t.ignored
FROM _m0043_task e
JOIN plan_tasks t ON t.id = e.task_id
JOIN _m0043_law l ON l.disc = e.disc AND l.grp = e.grp AND l.idx > 0
JOIN plan_blocks nb ON nb.assignment_id = t.assignment_id AND nb.template_block_id = l.disc || ':' || l.code;

-- A tarefa que já existia fica com a primeira lei do grupo.
UPDATE plan_tasks SET
  block_id = (SELECT nb.id FROM _m0043_task e JOIN plan_blocks nb ON nb.assignment_id = e.assignment_id
    AND nb.template_block_id = e.disc || ':' || e.grp WHERE e.task_id = plan_tasks.id),
  question_target = question_target / (SELECT l.n FROM _m0043_task e JOIN _m0043_law l ON l.disc = e.disc AND l.grp = e.grp AND l.idx = 0
    WHERE e.task_id = plan_tasks.id),
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id IN (SELECT task_id FROM _m0043_task);

UPDATE plan_tasks SET position = (SELECT b.discipline_position * 100 + b.position FROM plan_blocks b WHERE b.id = plan_tasks.block_id)
WHERE kind = 'base' AND block_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM _m0043_task e WHERE e.assignment_id = plan_tasks.assignment_id AND e.disc = plan_tasks.discipline_id);

DROP TABLE _m0043_keep;
DROP TABLE _m0043_task;
DROP TABLE _m0043_old;
DROP TABLE _m0043_law;
DROP TABLE _m0043_block;
