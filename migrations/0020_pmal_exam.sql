-- Concurso e edital do plano PMAL 2027 — Soldado (Cebraspe), no mesmo estilo de 0015 e 0017.
-- Só insere se o modelo já tiver sido importado e o que falta ainda não existir. Se o modelo
-- ainda não estiver no banco, não faz nada: o botão "Importar modelos" cria o concurso e o
-- edital sozinho (importPlanTemplates / syncEditalStatements em worker/plans.ts).
INSERT OR IGNORE INTO exams (id, name, organization, exam_date)
SELECT id, name, 'Cebraspe', exam_date FROM plan_templates WHERE id = 'pmal-soldado-2027';

INSERT OR IGNORE INTO subjects (id, exam_id, name, sort_order)
SELECT 'edital:' || d.id, e.id, d.name, d.position
FROM plan_template_disciplines d
JOIN exams e ON e.id = d.template_id
WHERE d.template_id = 'pmal-soldado-2027';

INSERT OR IGNORE INTO topics (id, subject_id, parent_id, title, sort_order)
SELECT 'edital:' || b.id, s.id, NULL, rtrim(trim(b.topic), '.'), b.position
FROM plan_template_blocks b
JOIN subjects s ON s.id = 'edital:' || b.discipline_id
WHERE s.exam_id = 'pmal-soldado-2027';
