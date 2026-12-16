-- PMAL 2027 — Soldado: em Legislação, um bloco para cada lei, código ou estatuto (5 -> 18 blocos).
-- Nada é apagado: os blocos b01 a b05 passam a ser a primeira lei de cada grupo antigo e entram
-- b06 a b18. No modelo, cada meta continua com o edital inteiro e 1.050 questões: 18 leis de 12
-- (216; eram 220) e Constitucional 4 blocos de 11 (44; eram 40), para a conta fechar por igual.
-- Sem o modelo importado, não faz nada.

-- 1. Modelo
WITH law (code, pos, topic) AS (VALUES
  ('b01', 1, 'Estatuto dos Policiais Militares de Alagoas (Lei 5.346/1992).'),
  ('b02', 2, 'Regulamento Disciplinar da PMAL (Decreto 37.042/1996).'),
  ('b06', 3, 'Lei Orgânica Nacional das Polícias Militares (Lei 14.751/2023).'),
  ('b07', 4, 'Código Penal, Títulos I a III (aplicação da lei penal, crime e imputabilidade).'),
  ('b03', 5, 'Crimes Hediondos (Lei 8.072/1990, com a Lei 8.930/1994, que a altera).'),
  ('b08', 6, 'Tortura (Lei 9.455/1997).'),
  ('b09', 7, 'Organizações Criminosas (Lei 12.850/2013).'),
  ('b10', 8, 'Racismo (Lei 7.716/1989).'),
  ('b04', 9, 'Lei de Drogas (Lei 11.343/2006).'),
  ('b11', 10, 'Estatuto do Desarmamento (Lei 10.826/2003).'),
  ('b12', 11, 'Maria da Penha (Lei 11.340/2006).'),
  ('b13', 12, 'Crimes Ambientais (Lei 9.605/1998).'),
  ('b05', 13, 'Código de Trânsito Brasileiro (Lei 9.503/1997).'),
  ('b14', 14, 'Estatuto da Criança e do Adolescente (Lei 8.069/1990).'),
  ('b15', 15, 'Abuso de Autoridade (Lei 13.869/2019).'),
  ('b16', 16, 'Prisão Temporária (Lei 7.960/1989).'),
  ('b17', 17, 'Juizados Especiais (Lei 9.099/1995).'),
  ('b18', 18, 'Juizados Especiais Federais (Lei 10.259/2001).')
)
INSERT INTO plan_template_blocks (id, discipline_id, position, topic)
SELECT d.id || ':' || law.code, d.id, law.pos, law.topic
FROM law JOIN plan_template_disciplines d ON d.id = 'pmal-soldado-2027:legislacao-pmal'
WHERE true
ON CONFLICT (id) DO UPDATE SET position = excluded.position, topic = excluded.topic;

UPDATE plan_template_disciplines SET weekly_question_target = 216 WHERE id = 'pmal-soldado-2027:legislacao-pmal';
UPDATE plan_template_disciplines SET weekly_question_target = 44 WHERE id = 'pmal-soldado-2027:constitucional';
UPDATE plan_template_tasks SET question_target = 11 WHERE discipline_id = 'pmal-soldado-2027:constitucional';
UPDATE plan_template_tasks SET question_target = 12 WHERE discipline_id = 'pmal-soldado-2027:legislacao-pmal';
INSERT INTO plan_template_tasks (id, week_id, discipline_id, block_id, cycle, question_target, links)
SELECT w.id || ':legislacao-pmal:' || substr(b.id, -3), w.id, b.discipline_id, b.id, w.number, 12, '[]'
FROM plan_template_weeks w
JOIN plan_template_blocks b ON b.discipline_id = 'pmal-soldado-2027:legislacao-pmal'
WHERE w.template_id = 'pmal-soldado-2027'
  AND NOT EXISTS (SELECT 1 FROM plan_template_tasks t WHERE t.week_id = w.id AND t.block_id = b.id);

-- 2. Edital: o título só muda se o mentor não o editou.
WITH old (code, title) AS (VALUES
  ('b01', 'Estatuto dos Policiais Militares de Alagoas (Lei 5.346/1992) e Lei Orgânica Nacional das Polícias Militares (Lei 14.751/2023)'),
  ('b02', 'Regulamento Disciplinar da PMAL (Decreto 37.042/1996) e Código Penal, Títulos I a III (aplicação da lei penal, crime e imputabilidade)'),
  ('b03', 'Crimes Hediondos (Leis 8.072/1990 e 8.930/1994), Tortura (Lei 9.455/1997), Organizações Criminosas (Lei 12.850/2013) e Racismo (Lei 7.716/1989)'),
  ('b04', 'Lei de Drogas (Lei 11.343/2006), Estatuto do Desarmamento (Lei 10.826/2003), Maria da Penha (Lei 11.340/2006) e Crimes Ambientais (Lei 9.605/1998)'),
  ('b05', 'Código de Trânsito (Lei 9.503/1997), ECA (Lei 8.069/1990), Abuso de Autoridade (Lei 13.869/2019), Prisão Temporária (Lei 7.960/1989) e Juizados Especiais (Leis 9.099/1995 e 10.259/2001)')
)
UPDATE topics SET
  title = (SELECT rtrim(b.topic, '.') FROM plan_template_blocks b WHERE 'edital:' || b.id = topics.id)
FROM old WHERE topics.id = 'edital:pmal-soldado-2027:legislacao-pmal:' || old.code AND topics.title = old.title;
UPDATE topics SET
  sort_order = (SELECT b.position FROM plan_template_blocks b WHERE 'edital:' || b.id = topics.id)
WHERE id IN (SELECT 'edital:' || id FROM plan_template_blocks WHERE discipline_id = 'pmal-soldado-2027:legislacao-pmal');
INSERT OR IGNORE INTO topics (id, subject_id, parent_id, title, sort_order)
SELECT 'edital:' || b.id, s.id, NULL, rtrim(b.topic, '.'), b.position
FROM plan_template_blocks b JOIN subjects s ON s.id = 'edital:' || b.discipline_id
WHERE b.discipline_id = 'pmal-soldado-2027:legislacao-pmal';

-- 3. Planos ativos com o edital inteiro em cada meta: os 13 blocos novos só entram se toda meta tiver
-- exatamente os 5 blocos antigos, todos com a mesma quantidade de questões e nenhuma tarefa de
-- Legislação com sessão, caderno, instrução, ordem manual ou complemento. Os passos seguintes só agem
-- em quem recebeu os blocos novos (marca: b06).
WITH law (code, pos, topic) AS (VALUES
  ('b01', 1, 'Estatuto dos Policiais Militares de Alagoas (Lei 5.346/1992).'),
  ('b02', 2, 'Regulamento Disciplinar da PMAL (Decreto 37.042/1996).'),
  ('b06', 3, 'Lei Orgânica Nacional das Polícias Militares (Lei 14.751/2023).'),
  ('b07', 4, 'Código Penal, Títulos I a III (aplicação da lei penal, crime e imputabilidade).'),
  ('b03', 5, 'Crimes Hediondos (Lei 8.072/1990, com a Lei 8.930/1994, que a altera).'),
  ('b08', 6, 'Tortura (Lei 9.455/1997).'),
  ('b09', 7, 'Organizações Criminosas (Lei 12.850/2013).'),
  ('b10', 8, 'Racismo (Lei 7.716/1989).'),
  ('b04', 9, 'Lei de Drogas (Lei 11.343/2006).'),
  ('b11', 10, 'Estatuto do Desarmamento (Lei 10.826/2003).'),
  ('b12', 11, 'Maria da Penha (Lei 11.340/2006).'),
  ('b13', 12, 'Crimes Ambientais (Lei 9.605/1998).'),
  ('b05', 13, 'Código de Trânsito Brasileiro (Lei 9.503/1997).'),
  ('b14', 14, 'Estatuto da Criança e do Adolescente (Lei 8.069/1990).'),
  ('b15', 15, 'Abuso de Autoridade (Lei 13.869/2019).'),
  ('b16', 16, 'Prisão Temporária (Lei 7.960/1989).'),
  ('b17', 17, 'Juizados Especiais (Lei 9.099/1995).'),
  ('b18', 18, 'Juizados Especiais Federais (Lei 10.259/2001).')
),
leg AS (
  SELECT t.*, b.template_block_id AS code FROM plan_tasks t LEFT JOIN plan_blocks b ON b.id = t.block_id
  WHERE t.kind = 'base' AND t.discipline_id = 'pmal-soldado-2027:legislacao-pmal'
),
ready AS (
  SELECT a.id FROM plan_assignments a
  WHERE a.template_id = 'pmal-soldado-2027' AND a.status = 'active'
    AND EXISTS (SELECT 1 FROM leg WHERE leg.assignment_id = a.id)
    AND (SELECT COUNT(*) FROM plan_blocks b WHERE b.assignment_id = a.id AND b.discipline_id = 'pmal-soldado-2027:legislacao-pmal') = 5
    AND NOT EXISTS (
      SELECT 1 FROM plan_weeks w WHERE w.assignment_id = a.id AND (
        (SELECT COUNT(*) FROM leg WHERE leg.week_id = w.id) <> 5
        OR (SELECT COUNT(DISTINCT leg.block_id) FROM leg WHERE leg.week_id = w.id) <> 5)
    )
    AND (SELECT COUNT(DISTINCT question_target) FROM leg WHERE leg.assignment_id = a.id) = 1
    AND NOT EXISTS (
      SELECT 1 FROM leg WHERE leg.assignment_id = a.id
        AND (leg.links <> '[]' OR leg.instructions IS NOT NULL OR leg.manual_order IS NOT NULL
          OR EXISTS (SELECT 1 FROM plan_sessions s WHERE s.task_id = leg.id)
          OR EXISTS (SELECT 1 FROM plan_tasks r WHERE r.replaces_task_id = leg.id))
    )
)
INSERT OR IGNORE INTO plan_blocks (id, assignment_id, template_block_id, discipline_id, discipline_name,
  discipline_position, position, topic)
SELECT lower(hex(randomblob(16))), b.assignment_id, b.discipline_id || ':' || law.code, b.discipline_id,
  b.discipline_name, b.discipline_position, law.pos, law.topic
FROM ready JOIN plan_blocks b ON b.assignment_id = ready.id AND b.template_block_id = 'pmal-soldado-2027:legislacao-pmal:b01'
JOIN law ON law.code >= 'b06';

UPDATE plan_blocks SET position = t.position, topic = t.topic
FROM plan_template_blocks t
WHERE t.id = plan_blocks.template_block_id AND t.discipline_id = 'pmal-soldado-2027:legislacao-pmal'
  AND plan_blocks.assignment_id IN (
    SELECT n.assignment_id FROM plan_blocks n JOIN plan_assignments a ON a.id = n.assignment_id AND a.status = 'active'
    WHERE n.template_block_id = 'pmal-soldado-2027:legislacao-pmal:b06'
  );

-- As 13 leis novas entram em cada meta como a tarefa do b01: mesma quantidade, volta e liberação, sem caderno.
INSERT INTO plan_tasks (id, assignment_id, week_id, kind, block_id, discipline_id, discipline_name, cycle,
  question_target, links, position, created_by, created_at, updated_at, released)
SELECT lower(hex(randomblob(16))), t.assignment_id, t.week_id, 'base', n.id, t.discipline_id, t.discipline_name, t.cycle,
  t.question_target, '[]', n.discipline_position * 100 + n.position, t.created_by,
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), t.released
FROM plan_tasks t
JOIN plan_assignments a ON a.id = t.assignment_id AND a.status = 'active'
JOIN plan_blocks b ON b.id = t.block_id AND b.template_block_id = 'pmal-soldado-2027:legislacao-pmal:b01'
JOIN plan_blocks n ON n.assignment_id = t.assignment_id AND n.discipline_id = t.discipline_id
WHERE t.kind = 'base'
  AND NOT EXISTS (SELECT 1 FROM plan_tasks x WHERE x.week_id = t.week_id AND x.block_id = n.id AND x.kind = 'base');

UPDATE plan_tasks SET position = b.discipline_position * 100 + b.position
FROM plan_blocks b
WHERE b.id = plan_tasks.block_id AND plan_tasks.kind = 'base' AND b.discipline_id = 'pmal-soldado-2027:legislacao-pmal'
  AND plan_tasks.assignment_id IN (
    SELECT n.assignment_id FROM plan_blocks n JOIN plan_assignments a ON a.id = n.assignment_id AND a.status = 'active'
    WHERE n.template_block_id = 'pmal-soldado-2027:legislacao-pmal:b06'
  );

-- Meta semanal da matéria nesse plano: questões por bloco x 18.
UPDATE plan_discipline_settings SET weekly_target = per_block * 18
WHERE discipline_id = 'pmal-soldado-2027:legislacao-pmal'
  AND assignment_id IN (
    SELECT n.assignment_id FROM plan_blocks n JOIN plan_assignments a ON a.id = n.assignment_id AND a.status = 'active'
    WHERE n.template_block_id = 'pmal-soldado-2027:legislacao-pmal:b06'
  );
