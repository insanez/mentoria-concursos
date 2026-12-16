-- PMAL 2027 — Soldado: Língua Portuguesa vira um bloco único com todo o conteúdo do edital.
-- A importação dos modelos só insere e atualiza, então os blocos b02 a b05 que já entraram saem aqui.
-- Nada muda se algum aluno já tiver o plano PMAL (ativo ou no histórico) nem se o modelo não foi
-- importado. Assunto do edital com dado de aluno ou editado pelo mentor fica como está.

UPDATE plan_template_blocks
SET topic = 'Todo o conteúdo do edital: compreensão e interpretação de textos, tipos e gêneros textuais, ortografia, classes e significação das palavras, coesão textual, tempos e modos verbais, coordenação e subordinação, pontuação, crase, concordância e regência verbal e nominal, colocação pronominal e reescrita de frases e parágrafos.'
WHERE id = 'pmal-soldado-2027:portugues:b01'
  AND NOT EXISTS (SELECT 1 FROM plan_assignments WHERE template_id = 'pmal-soldado-2027');

-- As 5 metas passam a apontar para o b01, cada uma em uma volta (volta = número da meta).
UPDATE plan_template_tasks
SET block_id = 'pmal-soldado-2027:portugues:b01',
    cycle = (SELECT w.number FROM plan_template_weeks w WHERE w.id = plan_template_tasks.week_id)
WHERE discipline_id = 'pmal-soldado-2027:portugues'
  AND EXISTS (SELECT 1 FROM plan_template_blocks WHERE id = 'pmal-soldado-2027:portugues:b01')
  AND NOT EXISTS (SELECT 1 FROM plan_assignments WHERE template_id = 'pmal-soldado-2027');

DELETE FROM plan_template_blocks
WHERE id IN ('pmal-soldado-2027:portugues:b02', 'pmal-soldado-2027:portugues:b03', 'pmal-soldado-2027:portugues:b04', 'pmal-soldado-2027:portugues:b05')
  AND NOT EXISTS (SELECT 1 FROM plan_template_tasks k WHERE k.block_id = plan_template_blocks.id)
  AND NOT EXISTS (SELECT 1 FROM plan_assignments WHERE template_id = 'pmal-soldado-2027');

UPDATE topics
SET title = 'Todo o conteúdo do edital: compreensão e interpretação de textos, tipos e gêneros textuais, ortografia, classes e significação das palavras, coesão textual, tempos e modos verbais, coordenação e subordinação, pontuação, crase, concordância e regência verbal e nominal, colocação pronominal e reescrita de frases e parágrafos'
WHERE id = 'edital:pmal-soldado-2027:portugues:b01'
  AND title = 'Compreensão e interpretação de textos; tipos e gêneros textuais'
  AND NOT EXISTS (SELECT 1 FROM plan_assignments WHERE template_id = 'pmal-soldado-2027');

DELETE FROM topics
WHERE id IN ('edital:pmal-soldado-2027:portugues:b02', 'edital:pmal-soldado-2027:portugues:b03', 'edital:pmal-soldado-2027:portugues:b04', 'edital:pmal-soldado-2027:portugues:b05')
  AND status = 'nao_iniciado' AND manual_revisions = 0 AND notes = '' AND links = '[]'
  AND NOT EXISTS (SELECT 1 FROM topics c WHERE c.parent_id = topics.id)
  AND NOT EXISTS (SELECT 1 FROM study_logs l WHERE l.topic_id = topics.id)
  AND NOT EXISTS (SELECT 1 FROM study_activities a WHERE a.topic_id = topics.id)
  AND NOT EXISTS (SELECT 1 FROM student_topic_progress p WHERE p.topic_id = topics.id)
  AND NOT EXISTS (SELECT 1 FROM plan_assignments WHERE template_id = 'pmal-soldado-2027');
