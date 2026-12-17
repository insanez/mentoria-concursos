-- PPPE 2027 — Legislação Especial nos planos ativos que a 0026 não dividiu (pedido do Pedro).
-- A 0026 só dividia meta com um único bloco agrupado da matéria. Aqui vale qualquer tarefa-base agrupada da
-- meta 2 em diante que esteja intocada (sem sessão, caderno, instrução ou complemento): ela vira uma tarefa por
-- lei e as questões dela são divididas por igual entre as leis (resto na última), então a meta não muda de total.
-- Bloco agrupado que já tem histórico (por exemplo, sessão na meta 1) fica como está, com o nome antigo, e
-- passa a apontar para o assunto "...:agrupado" do edital; a lei ganha um bloco novo no plano.
-- Nada é apagado. Sem plano ativo do PPPE, não faz nada.

CREATE TABLE IF NOT EXISTS _m0027_block (code TEXT PRIMARY KEY, pos INTEGER NOT NULL, topic TEXT NOT NULL);
INSERT OR REPLACE INTO _m0027_block (code, pos, topic) VALUES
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

CREATE TABLE IF NOT EXISTS _m0027_law (grp TEXT NOT NULL, code TEXT NOT NULL, idx INTEGER NOT NULL, n INTEGER NOT NULL);
INSERT INTO _m0027_law (grp, code, idx, n) VALUES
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

CREATE TABLE IF NOT EXISTS _m0027_old (grp TEXT PRIMARY KEY, topic TEXT NOT NULL);
INSERT OR REPLACE INTO _m0027_old (grp, topic) VALUES
  ('b01', 'Lei de Drogas e Abuso de Autoridade.'),
  ('b02', 'Tortura, Crimes Hediondos e Racismo.'),
  ('b03', 'ECA, Estatuto da Pessoa Idosa e Estatuto da Juventude.'),
  ('b04', 'Desarmamento, Crimes Ambientais e Crimes de Trânsito.'),
  ('b05', 'Maria da Penha, Investigação Criminal, Juizados Especiais e Crimes Eleitorais.'),
  ('b06', 'Lavagem de Dinheiro, Organizações Criminosas e Interceptação Telefônica.');

-- Tarefas que serão divididas.
CREATE TABLE IF NOT EXISTS _m0027_task (task_id TEXT PRIMARY KEY, assignment_id TEXT NOT NULL, grp TEXT NOT NULL, block_id TEXT NOT NULL);
INSERT OR IGNORE INTO _m0027_task (task_id, assignment_id, grp, block_id)
SELECT t.id, t.assignment_id, o.grp, b.id
FROM plan_tasks t
JOIN plan_assignments a ON a.id = t.assignment_id AND a.status = 'active' AND a.template_id = 'pppe-policial-penal-2027'
JOIN plan_weeks w ON w.id = t.week_id
JOIN plan_blocks b ON b.id = t.block_id
JOIN _m0027_old o ON b.template_block_id = 'pppe-policial-penal-2027:legislacao-especial:' || o.grp AND b.topic = o.topic
WHERE t.kind = 'base' AND w.number >= 2 AND t.links = '[]' AND t.instructions IS NULL
  AND NOT EXISTS (SELECT 1 FROM plan_sessions s WHERE s.task_id = t.id)
  AND NOT EXISTS (SELECT 1 FROM plan_tasks r WHERE r.replaces_task_id = t.id);

-- Blocos agrupados (b02 a b06) que vão ser divididos mas têm outra tarefa que fica (histórico): continuam
-- com o nome antigo e passam a apontar para o assunto agrupado do edital.
CREATE TABLE IF NOT EXISTS _m0027_keep (block_id TEXT PRIMARY KEY, grp TEXT NOT NULL);
INSERT OR IGNORE INTO _m0027_keep (block_id, grp)
SELECT DISTINCT e.block_id, e.grp FROM _m0027_task e
WHERE e.grp <> 'b01'
  AND EXISTS (SELECT 1 FROM plan_tasks y WHERE y.block_id = e.block_id AND y.id NOT IN (SELECT task_id FROM _m0027_task));

INSERT OR IGNORE INTO topics (id, subject_id, parent_id, title, sort_order)
SELECT DISTINCT 'edital:pppe-policial-penal-2027:legislacao-especial:' || k.grp || ':agrupado', s.id, NULL, rtrim(o.topic, '.'), b.pos
FROM _m0027_keep k JOIN _m0027_old o ON o.grp = k.grp JOIN _m0027_block b ON b.code = k.grp
JOIN subjects s ON s.id = 'edital:pppe-policial-penal-2027:legislacao-especial';

UPDATE plan_blocks SET template_block_id = template_block_id || ':agrupado'
WHERE id IN (SELECT block_id FROM _m0027_keep);

-- Os outros blocos agrupados de b02 a b06 viram a primeira lei do grupo.
UPDATE plan_blocks SET topic = (SELECT k.topic FROM _m0027_block k WHERE k.code = substr(plan_blocks.template_block_id, -3))
WHERE id IN (SELECT block_id FROM _m0027_task WHERE grp <> 'b01') AND id NOT IN (SELECT block_id FROM _m0027_keep);

-- Blocos de cada lei que ainda faltam no plano.
INSERT OR IGNORE INTO plan_blocks (id, assignment_id, template_block_id, discipline_id, discipline_name,
  discipline_position, position, topic)
SELECT lower(hex(randomblob(16))), b.assignment_id, 'pppe-policial-penal-2027:legislacao-especial:' || l.code, b.discipline_id,
  b.discipline_name, b.discipline_position, k.pos, k.topic
FROM (SELECT DISTINCT grp, block_id FROM _m0027_task) e
JOIN plan_blocks b ON b.id = e.block_id
JOIN _m0027_law l ON l.grp = e.grp
JOIN _m0027_block k ON k.code = l.code;

UPDATE plan_blocks SET position = (SELECT k.pos FROM _m0027_block k WHERE k.code = substr(plan_blocks.template_block_id, -3))
WHERE discipline_id = 'pppe-policial-penal-2027:legislacao-especial'
  AND assignment_id IN (SELECT assignment_id FROM _m0027_task)
  AND template_block_id NOT LIKE '%:agrupado'
  AND substr(template_block_id, -3) IN (SELECT code FROM _m0027_block);
UPDATE plan_blocks SET position = (SELECT k.pos FROM _m0027_block k WHERE k.code = substr(plan_blocks.template_block_id, -12, 3))
WHERE id IN (SELECT block_id FROM _m0027_keep);

-- Tarefas novas (leis 2 em diante): mesma meta, volta, liberação e ordem manual; questões divididas por igual.
INSERT INTO plan_tasks (id, assignment_id, week_id, kind, template_task_id, block_id, discipline_id, discipline_name,
  cycle, question_target, links, position, created_by, created_at, updated_at, released, manual_order)
SELECT lower(hex(randomblob(16))), t.assignment_id, t.week_id, 'base',
  CASE WHEN t.template_task_id IS NULL THEN NULL ELSE t.template_task_id || ':' || l.code END,
  nb.id, t.discipline_id, t.discipline_name, t.cycle,
  CASE WHEN l.idx = l.n - 1 THEN t.question_target - (t.question_target / l.n) * (l.n - 1) ELSE t.question_target / l.n END,
  '[]', nb.discipline_position * 100 + nb.position, t.created_by,
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), t.released, t.manual_order
FROM _m0027_task e
JOIN plan_tasks t ON t.id = e.task_id
JOIN _m0027_law l ON l.grp = e.grp AND l.idx > 0
JOIN plan_blocks nb ON nb.assignment_id = t.assignment_id AND nb.template_block_id = 'pppe-policial-penal-2027:legislacao-especial:' || l.code
WHERE NOT EXISTS (SELECT 1 FROM plan_tasks x WHERE x.week_id = t.week_id AND x.block_id = nb.id AND x.kind = 'base');

-- A tarefa que já existia fica com a primeira lei do grupo.
UPDATE plan_tasks SET
  block_id = (SELECT nb.id FROM _m0027_task e JOIN _m0027_law l ON l.grp = e.grp AND l.idx = 0
    JOIN plan_blocks nb ON nb.assignment_id = e.assignment_id AND nb.template_block_id = 'pppe-policial-penal-2027:legislacao-especial:' || l.code
    WHERE e.task_id = plan_tasks.id),
  question_target = question_target / (SELECT l.n FROM _m0027_task e JOIN _m0027_law l ON l.grp = e.grp AND l.idx = 0
    WHERE e.task_id = plan_tasks.id),
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id IN (SELECT task_id FROM _m0027_task);

UPDATE plan_tasks SET position = (SELECT b.discipline_position * 100 + b.position FROM plan_blocks b WHERE b.id = plan_tasks.block_id)
WHERE kind = 'base' AND discipline_id = 'pppe-policial-penal-2027:legislacao-especial'
  AND assignment_id IN (SELECT assignment_id FROM _m0027_task);

DROP TABLE _m0027_keep;
DROP TABLE _m0027_task;
DROP TABLE _m0027_old;
DROP TABLE _m0027_law;
DROP TABLE _m0027_block;
