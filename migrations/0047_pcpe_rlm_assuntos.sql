-- PCPE 2027 — Raciocínio Lógico com um bloco por assunto (pedido do Pedro): os 6 blocos antigos juntavam de 3 a 5
-- assuntos cada (ex.: "Argumentação, proposições e tabelas-verdade"). Agora são 23.
-- O bloco antigo vira o primeiro assunto do grupo e os outros ganham bloco novo. Os assuntos do grupo ficam na
-- mesma meta e dividem por igual as questões que o grupo já tinha (resto na última): o total da meta não muda.
-- Nos planos ativos com blocos pequenos, cada assunto fica com o tamanho do bloco antigo, até 15 questões, em vez de
-- dividi-las (escolha do Pedro): o plano com 15 por meta passa a ter 15 por assunto, 45 a 75 por meta. O total da
-- semana em "Questões por bloco" acompanha (4 blocos), para reorganizar depois não encolher a matéria.
-- Nos planos ativos, só muda tarefa-base intocada (sem sessão, caderno, questões do banco, instrução ou
-- complemento). Exceção: repetição do bloco em outra meta que só tem o mesmo caderno da tarefa já estudada também
-- se divide e fica sem caderno, porque aquele caderno mistura os assuntos; ele continua na tarefa estudada.
-- Bloco agrupado com histórico fica com o nome antigo e aponta para "...:agrupado" no edital, como
-- na 0043. Planos do histórico não mudam. Nada é apagado, e rodar de novo não muda nada.

CREATE TABLE IF NOT EXISTS _m0047_block (disc TEXT NOT NULL, code TEXT NOT NULL, pos INTEGER NOT NULL, topic TEXT NOT NULL, PRIMARY KEY (disc, code));
INSERT OR REPLACE INTO _m0047_block (disc, code, pos, topic) VALUES
  ('rlm', 'b01', 1, 'Conjuntos numéricos.'),
  ('rlm', 'b07', 2, 'Operações com conjuntos.'),
  ('rlm', 'b08', 3, 'Sistemas de medidas.'),
  ('rlm', 'b02', 4, 'Razão e proporção.'),
  ('rlm', 'b09', 5, 'Divisão proporcional.'),
  ('rlm', 'b10', 6, 'Regra de três.'),
  ('rlm', 'b11', 7, 'Porcentagem.'),
  ('rlm', 'b03', 8, 'Equações e inequações.'),
  ('rlm', 'b12', 9, 'Sistemas lineares.'),
  ('rlm', 'b13', 10, 'Funções e gráficos.'),
  ('rlm', 'b14', 11, 'Progressões aritméticas e geométricas (PA e PG).'),
  ('rlm', 'b04', 12, 'Proposições lógicas.'),
  ('rlm', 'b15', 13, 'Tabelas-verdade.'),
  ('rlm', 'b16', 14, 'Lógica de argumentação.'),
  ('rlm', 'b05', 15, 'Equivalências lógicas.'),
  ('rlm', 'b17', 16, 'Negações e leis de De Morgan.'),
  ('rlm', 'b18', 17, 'Diagramas lógicos.'),
  ('rlm', 'b19', 18, 'Lógica de primeira ordem.'),
  ('rlm', 'b06', 19, 'Princípios de contagem.'),
  ('rlm', 'b20', 20, 'Probabilidade.'),
  ('rlm', 'b21', 21, 'Problemas aritméticos.'),
  ('rlm', 'b22', 22, 'Problemas geométricos.'),
  ('rlm', 'b23', 23, 'Problemas matriciais.');
UPDATE _m0047_block SET disc = 'pcpe-agente-2027:' || disc WHERE disc NOT LIKE 'pcpe-agente-2027:%';

-- idx 0 = o assunto que fica com o bloco e com a tarefa que já existem; n = nº de assuntos do grupo.
CREATE TABLE IF NOT EXISTS _m0047_law (disc TEXT NOT NULL, grp TEXT NOT NULL, code TEXT NOT NULL, idx INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (disc, code));
INSERT OR REPLACE INTO _m0047_law (disc, grp, code, idx, n) VALUES
  ('rlm', 'b01', 'b01', 0, 3),
  ('rlm', 'b01', 'b07', 1, 3),
  ('rlm', 'b01', 'b08', 2, 3),
  ('rlm', 'b02', 'b02', 0, 4),
  ('rlm', 'b02', 'b09', 1, 4),
  ('rlm', 'b02', 'b10', 2, 4),
  ('rlm', 'b02', 'b11', 3, 4),
  ('rlm', 'b03', 'b03', 0, 4),
  ('rlm', 'b03', 'b12', 1, 4),
  ('rlm', 'b03', 'b13', 2, 4),
  ('rlm', 'b03', 'b14', 3, 4),
  ('rlm', 'b04', 'b04', 0, 3),
  ('rlm', 'b04', 'b15', 1, 3),
  ('rlm', 'b04', 'b16', 2, 3),
  ('rlm', 'b05', 'b05', 0, 4),
  ('rlm', 'b05', 'b17', 1, 4),
  ('rlm', 'b05', 'b18', 2, 4),
  ('rlm', 'b05', 'b19', 3, 4),
  ('rlm', 'b06', 'b06', 0, 5),
  ('rlm', 'b06', 'b20', 1, 5),
  ('rlm', 'b06', 'b21', 2, 5),
  ('rlm', 'b06', 'b22', 3, 5),
  ('rlm', 'b06', 'b23', 4, 5);
UPDATE _m0047_law SET disc = 'pcpe-agente-2027:' || disc WHERE disc NOT LIKE 'pcpe-agente-2027:%';

CREATE TABLE IF NOT EXISTS _m0047_old (disc TEXT NOT NULL, grp TEXT NOT NULL, topic TEXT NOT NULL, PRIMARY KEY (disc, grp));
INSERT OR REPLACE INTO _m0047_old (disc, grp, topic) VALUES
  ('rlm', 'b01', 'Conjuntos numéricos, operações com conjuntos e medidas.'),
  ('rlm', 'b02', 'Razão, proporção, divisão proporcional, porcentagem e regra de três.'),
  ('rlm', 'b03', 'Equações, inequações, sistemas lineares, funções, gráficos, PA e PG.'),
  ('rlm', 'b04', 'Argumentação, proposições e tabelas-verdade.'),
  ('rlm', 'b05', 'Equivalências, negações, leis de De Morgan, diagramas e lógica de primeira ordem.'),
  ('rlm', 'b06', 'Contagem, probabilidade e problemas aritméticos, geométricos e matriciais.');
UPDATE _m0047_old SET disc = 'pcpe-agente-2027:' || disc WHERE disc NOT LIKE 'pcpe-agente-2027:%';

-- 1. Modelo
INSERT INTO plan_template_blocks (id, discipline_id, position, topic)
SELECT d.id || ':' || k.code, d.id, k.pos, k.topic
FROM _m0047_block k JOIN plan_template_disciplines d ON d.id = k.disc
WHERE true
ON CONFLICT (id) DO UPDATE SET position = excluded.position, topic = excluded.topic;

WITH task (tid, wk, disc, code, cycle, q) AS (VALUES
  ('m01:rlm', 'm01', 'rlm', 'b01', 1, 40),
  ('m01:rlm:b07', 'm01', 'rlm', 'b07', 1, 40),
  ('m01:rlm:b08', 'm01', 'rlm', 'b08', 1, 40),
  ('m02:rlm', 'm02', 'rlm', 'b02', 1, 30),
  ('m02:rlm:b09', 'm02', 'rlm', 'b09', 1, 30),
  ('m02:rlm:b10', 'm02', 'rlm', 'b10', 1, 30),
  ('m02:rlm:b11', 'm02', 'rlm', 'b11', 1, 30),
  ('m03:rlm', 'm03', 'rlm', 'b03', 1, 30),
  ('m03:rlm:b12', 'm03', 'rlm', 'b12', 1, 30),
  ('m03:rlm:b13', 'm03', 'rlm', 'b13', 1, 30),
  ('m03:rlm:b14', 'm03', 'rlm', 'b14', 1, 30),
  ('m04:rlm', 'm04', 'rlm', 'b04', 1, 40),
  ('m04:rlm:b15', 'm04', 'rlm', 'b15', 1, 40),
  ('m04:rlm:b16', 'm04', 'rlm', 'b16', 1, 40),
  ('m05:rlm', 'm05', 'rlm', 'b05', 1, 30),
  ('m05:rlm:b17', 'm05', 'rlm', 'b17', 1, 30),
  ('m05:rlm:b18', 'm05', 'rlm', 'b18', 1, 30),
  ('m05:rlm:b19', 'm05', 'rlm', 'b19', 1, 30),
  ('m06:rlm', 'm06', 'rlm', 'b06', 1, 24),
  ('m06:rlm:b20', 'm06', 'rlm', 'b20', 1, 24),
  ('m06:rlm:b21', 'm06', 'rlm', 'b21', 1, 24),
  ('m06:rlm:b22', 'm06', 'rlm', 'b22', 1, 24),
  ('m06:rlm:b23', 'm06', 'rlm', 'b23', 1, 24),
  ('m07:rlm', 'm07', 'rlm', 'b01', 2, 40),
  ('m07:rlm:b07', 'm07', 'rlm', 'b07', 2, 40),
  ('m07:rlm:b08', 'm07', 'rlm', 'b08', 2, 40),
  ('m08:rlm', 'm08', 'rlm', 'b02', 2, 30),
  ('m08:rlm:b09', 'm08', 'rlm', 'b09', 2, 30),
  ('m08:rlm:b10', 'm08', 'rlm', 'b10', 2, 30),
  ('m08:rlm:b11', 'm08', 'rlm', 'b11', 2, 30),
  ('m09:rlm', 'm09', 'rlm', 'b03', 2, 30),
  ('m09:rlm:b12', 'm09', 'rlm', 'b12', 2, 30),
  ('m09:rlm:b13', 'm09', 'rlm', 'b13', 2, 30),
  ('m09:rlm:b14', 'm09', 'rlm', 'b14', 2, 30),
  ('m10:rlm', 'm10', 'rlm', 'b04', 2, 40),
  ('m10:rlm:b15', 'm10', 'rlm', 'b15', 2, 40),
  ('m10:rlm:b16', 'm10', 'rlm', 'b16', 2, 40),
  ('m11:rlm', 'm11', 'rlm', 'b05', 2, 30),
  ('m11:rlm:b17', 'm11', 'rlm', 'b17', 2, 30),
  ('m11:rlm:b18', 'm11', 'rlm', 'b18', 2, 30),
  ('m11:rlm:b19', 'm11', 'rlm', 'b19', 2, 30),
  ('m12:rlm', 'm12', 'rlm', 'b06', 2, 24),
  ('m12:rlm:b20', 'm12', 'rlm', 'b20', 2, 24),
  ('m12:rlm:b21', 'm12', 'rlm', 'b21', 2, 24),
  ('m12:rlm:b22', 'm12', 'rlm', 'b22', 2, 24),
  ('m12:rlm:b23', 'm12', 'rlm', 'b23', 2, 24)
)
INSERT INTO plan_template_tasks (id, week_id, discipline_id, block_id, cycle, question_target, links)
SELECT 'pcpe-agente-2027:' || task.tid, w.id, 'pcpe-agente-2027:' || task.disc, b.id, task.cycle, task.q, '[]'
FROM task JOIN plan_template_weeks w ON w.id = 'pcpe-agente-2027:' || task.wk
JOIN plan_template_blocks b ON b.id = 'pcpe-agente-2027:' || task.disc || ':' || task.code
WHERE true
ON CONFLICT (id) DO UPDATE SET block_id = excluded.block_id, cycle = excluded.cycle, question_target = excluded.question_target;

-- 2. Edital: o título só muda se o mentor não o editou.
UPDATE topics SET title = (SELECT rtrim(b.topic, '.') FROM plan_template_blocks b WHERE 'edital:' || b.id = topics.id)
WHERE EXISTS (SELECT 1 FROM _m0047_old o WHERE 'edital:' || o.disc || ':' || o.grp = topics.id AND rtrim(o.topic, '.') = topics.title);
UPDATE topics SET sort_order = (SELECT b.position FROM plan_template_blocks b WHERE 'edital:' || b.id = topics.id)
WHERE id IN (SELECT 'edital:' || b.id FROM plan_template_blocks b WHERE b.discipline_id IN (SELECT disc FROM _m0047_old));
INSERT OR IGNORE INTO topics (id, subject_id, parent_id, title, sort_order)
SELECT 'edital:' || b.id, s.id, NULL, rtrim(b.topic, '.'), b.position
FROM plan_template_blocks b JOIN subjects s ON s.id = 'edital:' || b.discipline_id
WHERE b.discipline_id IN (SELECT disc FROM _m0047_old);

-- 3. Planos ativos: tarefas que serão divididas.
CREATE TABLE IF NOT EXISTS _m0047_task (task_id TEXT PRIMARY KEY, assignment_id TEXT NOT NULL, disc TEXT NOT NULL, grp TEXT NOT NULL, block_id TEXT NOT NULL);
INSERT OR IGNORE INTO _m0047_task (task_id, assignment_id, disc, grp, block_id)
SELECT t.id, t.assignment_id, o.disc, o.grp, b.id
FROM plan_tasks t
JOIN plan_assignments a ON a.id = t.assignment_id AND a.status = 'active' AND a.template_id = 'pcpe-agente-2027'
JOIN plan_blocks b ON b.id = t.block_id
JOIN _m0047_old o ON b.template_block_id = o.disc || ':' || o.grp AND b.topic = o.topic
WHERE t.kind = 'base' AND t.question_bank = 0
  AND (t.links = '[]' OR EXISTS (SELECT 1 FROM plan_tasks y JOIN plan_sessions s ON s.task_id = y.id
    WHERE y.block_id = t.block_id AND y.id <> t.id AND y.links = t.links)) AND t.instructions IS NULL
  AND NOT EXISTS (SELECT 1 FROM plan_sessions s WHERE s.task_id = t.id)
  AND NOT EXISTS (SELECT 1 FROM plan_tasks r WHERE r.replaces_task_id = t.id);

-- Blocos agrupados que têm outra tarefa que fica (histórico).
CREATE TABLE IF NOT EXISTS _m0047_keep (block_id TEXT PRIMARY KEY, disc TEXT NOT NULL, grp TEXT NOT NULL);
INSERT OR IGNORE INTO _m0047_keep (block_id, disc, grp)
SELECT DISTINCT e.block_id, e.disc, e.grp FROM _m0047_task e
WHERE EXISTS (SELECT 1 FROM plan_tasks y WHERE y.block_id = e.block_id AND y.id NOT IN (SELECT task_id FROM _m0047_task));

INSERT OR IGNORE INTO topics (id, subject_id, parent_id, title, sort_order)
SELECT DISTINCT 'edital:' || k.disc || ':' || k.grp || ':agrupado', s.id, NULL, rtrim(o.topic, '.'), b.pos
FROM _m0047_keep k JOIN _m0047_old o ON o.disc = k.disc AND o.grp = k.grp
JOIN _m0047_block b ON b.disc = k.disc AND b.code = k.grp
JOIN subjects s ON s.id = 'edital:' || k.disc;

UPDATE plan_blocks SET template_block_id = template_block_id || ':agrupado'
WHERE id IN (SELECT block_id FROM _m0047_keep);

-- Os outros blocos agrupados viram o primeiro assunto do grupo.
UPDATE plan_blocks SET topic = (SELECT k.topic FROM _m0047_block k WHERE k.disc || ':' || k.code = plan_blocks.template_block_id),
  article_range = NULL
WHERE id IN (SELECT block_id FROM _m0047_task) AND id NOT IN (SELECT block_id FROM _m0047_keep);

-- Blocos de cada assunto que ainda faltam no plano.
INSERT OR IGNORE INTO plan_blocks (id, assignment_id, template_block_id, discipline_id, discipline_name,
  discipline_position, position, topic)
SELECT lower(hex(randomblob(16))), b.assignment_id, l.disc || ':' || l.code, b.discipline_id,
  b.discipline_name, b.discipline_position, k.pos, k.topic
FROM (SELECT DISTINCT disc, grp, block_id FROM _m0047_task) e
JOIN plan_blocks b ON b.id = e.block_id
JOIN _m0047_law l ON l.disc = e.disc AND l.grp = e.grp
JOIN _m0047_block k ON k.disc = l.disc AND k.code = l.code
WHERE NOT EXISTS (SELECT 1 FROM plan_blocks x WHERE x.assignment_id = b.assignment_id AND x.template_block_id = l.disc || ':' || l.code);

UPDATE plan_blocks SET position = (SELECT k.pos FROM _m0047_block k
  WHERE k.disc || ':' || k.code = replace(plan_blocks.template_block_id, ':agrupado', ''))
WHERE EXISTS (SELECT 1 FROM _m0047_task e WHERE e.assignment_id = plan_blocks.assignment_id AND e.disc = plan_blocks.discipline_id)
  AND EXISTS (SELECT 1 FROM _m0047_block k WHERE k.disc || ':' || k.code = replace(plan_blocks.template_block_id, ':agrupado', ''));

-- Tarefas novas (assuntos 2 em diante): mesma meta, volta, liberação e ordem manual.
INSERT INTO plan_tasks (id, assignment_id, week_id, kind, template_task_id, block_id, discipline_id, discipline_name,
  cycle, question_target, links, position, created_by, created_at, updated_at, released, manual_order, ignored)
SELECT lower(hex(randomblob(16))), t.assignment_id, t.week_id, 'base',
  CASE WHEN t.template_task_id IS NULL THEN NULL ELSE t.template_task_id || ':' || l.code END,
  nb.id, t.discipline_id, t.discipline_name, t.cycle,
  CASE WHEN t.question_target / l.n < 15 THEN MIN(t.question_target, 15)
    WHEN l.idx = l.n - 1 THEN t.question_target - (t.question_target / l.n) * (l.n - 1) ELSE t.question_target / l.n END,
  '[]', nb.discipline_position * 100 + nb.position, t.created_by,
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), t.released, t.manual_order, t.ignored
FROM _m0047_task e
JOIN plan_tasks t ON t.id = e.task_id
JOIN _m0047_law l ON l.disc = e.disc AND l.grp = e.grp AND l.idx > 0
JOIN plan_blocks nb ON nb.assignment_id = t.assignment_id AND nb.template_block_id = l.disc || ':' || l.code;

-- A tarefa que já existia fica com o primeiro assunto do grupo.
UPDATE plan_tasks SET
  block_id = (SELECT nb.id FROM _m0047_task e JOIN plan_blocks nb ON nb.assignment_id = e.assignment_id
    AND nb.template_block_id = e.disc || ':' || e.grp WHERE e.task_id = plan_tasks.id),
  question_target = (SELECT MAX(plan_tasks.question_target / l.n, MIN(plan_tasks.question_target, 15))
    FROM _m0047_task e JOIN _m0047_law l ON l.disc = e.disc AND l.grp = e.grp AND l.idx = 0
    WHERE e.task_id = plan_tasks.id),
  links = '[]',
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id IN (SELECT task_id FROM _m0047_task);

UPDATE plan_tasks SET position = (SELECT b.discipline_position * 100 + b.position FROM plan_blocks b WHERE b.id = plan_tasks.block_id)
WHERE kind = 'base' AND block_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM _m0047_task e WHERE e.assignment_id = plan_tasks.assignment_id AND e.disc = plan_tasks.discipline_id);

UPDATE plan_discipline_settings SET weekly_target = MAX(weekly_target, per_block * 4)
WHERE per_block <= 15 AND EXISTS (SELECT 1 FROM _m0047_task e
  WHERE e.assignment_id = plan_discipline_settings.assignment_id AND e.disc = plan_discipline_settings.discipline_id);

DROP TABLE _m0047_keep;
DROP TABLE _m0047_task;
DROP TABLE _m0047_old;
DROP TABLE _m0047_law;
DROP TABLE _m0047_block;
