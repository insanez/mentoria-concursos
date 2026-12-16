-- Edital de cada concurso com as disciplinas e os assuntos dos modelos de plano.
-- Antes, PPPE e PMPE tinham concurso sem nenhuma disciplina, e o PCPE tinha só a lista
-- resumida semeada em 0002 (sem Legislação Especial, Licitações, Juizados, Word/Excel...).
-- Mesmo SQL de syncEditalStatements (worker/plans.ts), que roda também a cada importação.

-- 1. Disciplina do plano -> disciplina do edital; bloco do plano -> assunto. Só insere o que falta.
INSERT OR IGNORE INTO subjects (id, exam_id, name, sort_order)
SELECT 'edital:' || d.id, e.id, d.name, d.position
FROM plan_template_disciplines d
JOIN exams e ON e.id = CASE d.template_id WHEN 'pcpe-agente-2027' THEN 'seed-pcpe-2026' ELSE d.template_id END;

INSERT OR IGNORE INTO topics (id, subject_id, parent_id, title, sort_order)
SELECT 'edital:' || b.id, s.id, NULL, rtrim(trim(b.topic), '.'), b.position
FROM plan_template_blocks b
JOIN subjects s ON s.id = 'edital:' || b.discipline_id;

-- 2. PCPE: retira a lista antiga (0002) só quando a do plano já entrou, e só os itens sem
-- nenhum dado de aluno (registro, meta, progresso) nem edição do mentor. O que tem dado fica.
DELETE FROM topics
WHERE id LIKE 'seed-pcpe-2026-%' AND parent_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM subjects WHERE id LIKE 'edital:pcpe-agente-2027:%')
  AND status = 'nao_iniciado' AND manual_revisions = 0 AND notes = '' AND links = '[]'
  AND NOT EXISTS (SELECT 1 FROM study_logs l WHERE l.topic_id = topics.id)
  AND NOT EXISTS (SELECT 1 FROM study_activities a WHERE a.topic_id = topics.id)
  AND NOT EXISTS (SELECT 1 FROM student_topic_progress p WHERE p.topic_id = topics.id);

DELETE FROM topics
WHERE id LIKE 'seed-pcpe-2026-%' AND parent_id IS NULL
  AND EXISTS (SELECT 1 FROM subjects WHERE id LIKE 'edital:pcpe-agente-2027:%')
  AND status = 'nao_iniciado' AND manual_revisions = 0 AND notes = '' AND links = '[]'
  AND NOT EXISTS (SELECT 1 FROM topics c WHERE c.parent_id = topics.id)
  AND NOT EXISTS (SELECT 1 FROM study_logs l WHERE l.topic_id = topics.id)
  AND NOT EXISTS (SELECT 1 FROM study_activities a WHERE a.topic_id = topics.id)
  AND NOT EXISTS (SELECT 1 FROM student_topic_progress p WHERE p.topic_id = topics.id);

DELETE FROM subjects
WHERE exam_id = 'seed-pcpe-2026' AND id LIKE 'seed-pcpe-2026-%'
  AND EXISTS (SELECT 1 FROM subjects WHERE id LIKE 'edital:pcpe-agente-2027:%')
  AND NOT EXISTS (SELECT 1 FROM topics t WHERE t.subject_id = subjects.id);
