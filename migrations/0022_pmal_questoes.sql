-- PMAL 2027 — Soldado: novas questões por semana de cada disciplina (a meta continua em 1.050).
-- Só o modelo; é o mesmo que "Importar modelos" faria. Planos já atribuídos não mudam (o mentor
-- ajusta no diálogo "Questões por bloco"). Sem o modelo importado, não faz nada.

UPDATE plan_template_disciplines
SET weekly_question_target = CASE id
  WHEN 'pmal-soldado-2027:legislacao-pmal' THEN 220
  WHEN 'pmal-soldado-2027:portugues' THEN 200
  WHEN 'pmal-soldado-2027:matematica' THEN 130
  WHEN 'pmal-soldado-2027:penal-militar' THEN 110
  WHEN 'pmal-soldado-2027:processo-penal-militar' THEN 110
  WHEN 'pmal-soldado-2027:alagoas' THEN 70
  WHEN 'pmal-soldado-2027:informatica' THEN 70
  WHEN 'pmal-soldado-2027:administrativo' THEN 40
  WHEN 'pmal-soldado-2027:constitucional' THEN 40
  WHEN 'pmal-soldado-2027:processo-penal' THEN 30
  WHEN 'pmal-soldado-2027:direitos-humanos' THEN 30
  ELSE weekly_question_target
END
WHERE template_id = 'pmal-soldado-2027';

UPDATE plan_template_tasks
SET question_target = CASE discipline_id
  WHEN 'pmal-soldado-2027:legislacao-pmal' THEN 220
  WHEN 'pmal-soldado-2027:portugues' THEN 200
  WHEN 'pmal-soldado-2027:matematica' THEN 130
  WHEN 'pmal-soldado-2027:penal-militar' THEN 110
  WHEN 'pmal-soldado-2027:processo-penal-militar' THEN 110
  WHEN 'pmal-soldado-2027:alagoas' THEN 70
  WHEN 'pmal-soldado-2027:informatica' THEN 70
  WHEN 'pmal-soldado-2027:administrativo' THEN 40
  WHEN 'pmal-soldado-2027:constitucional' THEN 40
  WHEN 'pmal-soldado-2027:processo-penal' THEN 30
  WHEN 'pmal-soldado-2027:direitos-humanos' THEN 30
  ELSE question_target
END
WHERE week_id IN (SELECT id FROM plan_template_weeks WHERE template_id = 'pmal-soldado-2027');
