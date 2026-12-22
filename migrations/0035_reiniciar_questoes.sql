-- Reiniciar as questões respondidas de uma matéria no Banco de Questões (pedido do Pedro).
-- A resposta reiniciada fica no banco (estatísticas, ranking e metas contam igual), mas a tela Resolver
-- volta a mostrar a questão como não resolvida. NULL = a resposta ainda vale na tela Resolver.
ALTER TABLE question_answers ADD COLUMN reset_at TEXT;
