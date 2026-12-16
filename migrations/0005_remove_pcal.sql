-- Retira o edital pré-carregado da PCAL (pedido do mentor em 11/12/2026).
-- Por segurança, só apaga se não houver atividades ou registros de estudo nos
-- tópicos dele; caso contrário, nada é alterado. Alunos que estavam vinculados
-- ao PCAL ficam sem concurso vinculado (o mentor escolhe outro depois).
-- Disciplinas e tópicos saem junto (ON DELETE CASCADE).
UPDATE student_plans SET exam_id = NULL
WHERE exam_id = 'seed-pcal-2026'
  AND NOT EXISTS (
    SELECT 1 FROM study_activities a
    JOIN topics t ON t.id = a.topic_id
    JOIN subjects s ON s.id = t.subject_id
    WHERE s.exam_id = 'seed-pcal-2026'
  )
  AND NOT EXISTS (
    SELECT 1 FROM study_logs l
    JOIN topics t ON t.id = l.topic_id
    JOIN subjects s ON s.id = t.subject_id
    WHERE s.exam_id = 'seed-pcal-2026'
  );

DELETE FROM exams
WHERE id = 'seed-pcal-2026'
  AND NOT EXISTS (
    SELECT 1 FROM study_activities a
    JOIN topics t ON t.id = a.topic_id
    JOIN subjects s ON s.id = t.subject_id
    WHERE s.exam_id = 'seed-pcal-2026'
  )
  AND NOT EXISTS (
    SELECT 1 FROM study_logs l
    JOIN topics t ON t.id = l.topic_id
    JOIN subjects s ON s.id = t.subject_id
    WHERE s.exam_id = 'seed-pcal-2026'
  );
