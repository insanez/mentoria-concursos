-- Concursos dos planos PPPE e PMPE, para aparecerem no seletor de concurso dos convites.
-- Só insere (com os mesmos ids dos modelos) se o modelo existir e o concurso ainda não existir.
-- O PCPE já é o concurso 'seed-pcpe-2026'. Para desfazer: DELETE FROM exams WHERE id IN (...).
INSERT OR IGNORE INTO exams (id, name, organization, exam_date)
SELECT id, name, 'Cebraspe', exam_date FROM plan_templates WHERE id = 'pppe-policial-penal-2027';

INSERT OR IGNORE INTO exams (id, name, organization, exam_date)
SELECT id, name, 'Instituto AOCP', exam_date FROM plan_templates WHERE id = 'pmpe-soldado-2027';
