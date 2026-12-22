-- PCPE 2027 — Processo Penal: o bloco 1 juntava três assuntos e vira três blocos (pedido do Pedro):
-- b01 (aplicação da lei processual), b07 (inquérito) e b08 (Lei 12.830/2013). A matéria passa de 6 para 8
-- blocos e a ordem é a de "position", não a do id. Nenhuma tarefa é criada nem apagada.
-- Sem o modelo importado, não faz nada. Rodar de novo não muda nada.

CREATE TABLE IF NOT EXISTS _m0036_block (code TEXT PRIMARY KEY, pos INTEGER NOT NULL, topic TEXT NOT NULL);
INSERT OR REPLACE INTO _m0036_block (code, pos, topic) VALUES
  ('b01', 1, 'Aplicação da lei processual penal.'),
  ('b07', 2, 'Inquérito policial.'),
  ('b08', 3, 'Investigação criminal conduzida pelo delegado de polícia (Lei 12.830/2013).'),
  ('b02', 4, 'Provas, perícias, corpo de delito, interrogatório e confissão.'),
  ('b03', 5, 'Ofendido, testemunhas, reconhecimento, acareação, documentos, indícios e busca e apreensão.'),
  ('b04', 6, 'Prisões e liberdade provisória.'),
  ('b05', 7, 'Cautelares e prisão temporária.'),
  ('b06', 8, 'Juizados Especiais Criminais e disposições constitucionais.');

-- 1. Modelo: um bloco por meta, em sequência (volta 2 a partir da meta 9).
INSERT INTO plan_template_blocks (id, discipline_id, position, topic)
SELECT d.id || ':' || k.code, d.id, k.pos, k.topic
FROM _m0036_block k JOIN plan_template_disciplines d ON d.id = 'pcpe-agente-2027:processo-penal'
WHERE true
ON CONFLICT (id) DO UPDATE SET position = excluded.position, topic = excluded.topic;

UPDATE plan_template_tasks SET
  block_id = (SELECT 'pcpe-agente-2027:processo-penal:' || k.code FROM plan_template_weeks w
    JOIN _m0036_block k ON k.pos = (w.number - 1) % 8 + 1 WHERE w.id = plan_template_tasks.week_id),
  cycle = (SELECT (w.number - 1) / 8 + 1 FROM plan_template_weeks w WHERE w.id = plan_template_tasks.week_id)
WHERE discipline_id = 'pcpe-agente-2027:processo-penal';

-- 2. Edital: o título só muda se o mentor não o editou.
UPDATE topics SET title = 'Aplicação da lei processual penal'
WHERE id = 'edital:pcpe-agente-2027:processo-penal:b01'
  AND title = 'Aplicação da lei processual, inquérito e Lei 12.830/2013';
UPDATE topics SET sort_order = (SELECT b.position FROM plan_template_blocks b WHERE 'edital:' || b.id = topics.id)
WHERE id IN (SELECT 'edital:' || id FROM plan_template_blocks WHERE discipline_id = 'pcpe-agente-2027:processo-penal');
INSERT OR IGNORE INTO topics (id, subject_id, parent_id, title, sort_order)
SELECT 'edital:' || b.id, s.id, NULL, rtrim(b.topic, '.'), b.position
FROM plan_template_blocks b JOIN subjects s ON s.id = 'edital:' || b.discipline_id
WHERE b.discipline_id = 'pcpe-agente-2027:processo-penal';

-- 3. Plano ativo com 4 blocos da matéria por meta. A matéria inteira passa a caber em duas metas, com as
-- mesmas tarefas e questões: a meta 1 fica com os três blocos novos e Prisões (que o aluno já vê, com
-- caderno) e a meta 2 com o resto; daí em diante, 4 blocos em sequência por meta.
CREATE TABLE IF NOT EXISTS _m0036_slot (first INTEGER NOT NULL, rem INTEGER NOT NULL, slot INTEGER NOT NULL, code TEXT NOT NULL);
INSERT INTO _m0036_slot (first, rem, slot, code) VALUES
  (1, 1, 1, 'b01'), (1, 1, 2, 'b07'), (1, 1, 3, 'b08'), (1, 1, 4, 'b04'),
  (1, 0, 1, 'b02'), (1, 0, 2, 'b03'), (1, 0, 3, 'b05'), (1, 0, 4, 'b06'),
  (0, 1, 1, 'b01'), (0, 1, 2, 'b07'), (0, 1, 3, 'b08'), (0, 1, 4, 'b02'),
  (0, 0, 1, 'b03'), (0, 0, 2, 'b04'), (0, 0, 3, 'b05'), (0, 0, 4, 'b06');

-- links/question_bank: os do bloco de destino neste plano (blocos iguais dividem os cadernos).
CREATE TABLE IF NOT EXISTS _m0036_task (task_id TEXT PRIMARY KEY, assignment_id TEXT NOT NULL, old_code TEXT NOT NULL,
  code TEXT NOT NULL, cycle INTEGER NOT NULL, links TEXT NOT NULL, question_bank INTEGER NOT NULL);
INSERT OR IGNORE INTO _m0036_task (task_id, assignment_id, old_code, code, cycle, links, question_bank)
SELECT r.id, r.assignment_id, r.old_code, s.code, (r.number + 1) / 2,
  COALESCE((SELECT x.links FROM plan_tasks x JOIN plan_blocks xb ON xb.id = x.block_id
    WHERE x.assignment_id = r.assignment_id AND x.kind = 'base' AND x.links <> '[]'
      AND xb.template_block_id = 'pcpe-agente-2027:processo-penal:' || s.code
    ORDER BY x.updated_at DESC LIMIT 1), '[]'),
  COALESCE((SELECT MAX(x.question_bank) FROM plan_tasks x JOIN plan_blocks xb ON xb.id = x.block_id
    WHERE x.assignment_id = r.assignment_id AND x.kind = 'base'
      AND xb.template_block_id = 'pcpe-agente-2027:processo-penal:' || s.code), 0)
FROM (
  SELECT t.id, t.assignment_id, w.number, substr(b.template_block_id, -3) AS old_code,
    ROW_NUMBER() OVER (PARTITION BY t.week_id ORDER BY b.position, t.id) AS slot
  FROM plan_tasks t
  JOIN plan_assignments a ON a.id = t.assignment_id AND a.status = 'active' AND a.template_id = 'pcpe-agente-2027'
  JOIN plan_weeks w ON w.id = t.week_id
  JOIN plan_blocks b ON b.id = t.block_id
  WHERE t.kind = 'base' AND t.discipline_id = 'pcpe-agente-2027:processo-penal'
    -- só plano ainda não reorganizado, com o bloco 1 sem edição do mentor
    AND EXISTS (SELECT 1 FROM plan_blocks x WHERE x.assignment_id = a.id
      AND x.template_block_id = 'pcpe-agente-2027:processo-penal:b01'
      AND x.topic = 'Aplicação da lei processual, inquérito e Lei 12.830/2013.')
    -- e com exatamente 4 blocos da matéria em todas as metas
    AND NOT EXISTS (SELECT 1 FROM plan_weeks z WHERE z.assignment_id = a.id
      AND (SELECT COUNT(*) FROM plan_tasks y WHERE y.week_id = z.id AND y.kind = 'base'
             AND y.discipline_id = 'pcpe-agente-2027:processo-penal') <> 4)
) r JOIN _m0036_slot s ON s.first = (r.number <= 2) AND s.rem = r.number % 2 AND s.slot = r.slot;

-- Se uma tarefa que mudaria de assunto já tem sessão, instrução ou complemento, o plano inteiro fica como está.
-- (b01 conta como mudança: o bloco agrupado perde dois assuntos.)
DELETE FROM _m0036_task WHERE assignment_id IN (
  SELECT e.assignment_id FROM _m0036_task e JOIN plan_tasks t ON t.id = e.task_id
  WHERE (e.code <> e.old_code OR e.old_code = 'b01')
    AND (t.instructions IS NOT NULL
      OR EXISTS (SELECT 1 FROM plan_sessions s WHERE s.task_id = t.id)
      OR EXISTS (SELECT 1 FROM plan_tasks r WHERE r.replaces_task_id = t.id)));

INSERT OR IGNORE INTO plan_blocks (id, assignment_id, template_block_id, discipline_id, discipline_name,
  discipline_position, position, topic)
SELECT lower(hex(randomblob(16))), b.assignment_id, b.discipline_id || ':' || k.code, b.discipline_id,
  b.discipline_name, b.discipline_position, k.pos, k.topic
FROM plan_blocks b JOIN _m0036_block k ON k.code IN ('b07', 'b08')
WHERE b.template_block_id = 'pcpe-agente-2027:processo-penal:b01'
  AND b.assignment_id IN (SELECT assignment_id FROM _m0036_task);

UPDATE plan_blocks SET
  topic = CASE WHEN template_block_id = 'pcpe-agente-2027:processo-penal:b01'
    THEN 'Aplicação da lei processual penal.' ELSE topic END,
  position = (SELECT k.pos FROM _m0036_block k WHERE k.code = substr(plan_blocks.template_block_id, -3))
WHERE discipline_id = 'pcpe-agente-2027:processo-penal'
  AND substr(template_block_id, -3) IN (SELECT code FROM _m0036_block)
  AND assignment_id IN (SELECT assignment_id FROM _m0036_task);

UPDATE plan_tasks SET
  block_id = (SELECT b.id FROM _m0036_task e JOIN plan_blocks b ON b.assignment_id = e.assignment_id
    AND b.template_block_id = 'pcpe-agente-2027:processo-penal:' || e.code WHERE e.task_id = plan_tasks.id),
  cycle = (SELECT e.cycle FROM _m0036_task e WHERE e.task_id = plan_tasks.id),
  position = (SELECT b.discipline_position * 100 + b.position FROM _m0036_task e JOIN plan_blocks b
    ON b.assignment_id = e.assignment_id AND b.template_block_id = 'pcpe-agente-2027:processo-penal:' || e.code
    WHERE e.task_id = plan_tasks.id),
  -- Tarefa que continua no mesmo bloco mantém o próprio caderno.
  links = (SELECT CASE WHEN e.code = e.old_code THEN plan_tasks.links ELSE e.links END
    FROM _m0036_task e WHERE e.task_id = plan_tasks.id),
  question_bank = (SELECT CASE WHEN e.code = e.old_code THEN plan_tasks.question_bank ELSE e.question_bank END
    FROM _m0036_task e WHERE e.task_id = plan_tasks.id),
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id IN (SELECT task_id FROM _m0036_task);

DROP TABLE _m0036_task;
DROP TABLE _m0036_slot;
DROP TABLE _m0036_block;
