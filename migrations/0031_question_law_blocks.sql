-- Lei ligada a mais de um bloco do plano: as questões sem bloco próprio (questions.block_id vazio) aparecem
-- inteiras no bloco da lei (question_laws.block_id) e em cada bloco extra daqui (pedido do Pedro).
-- Os ids de bloco não têm FK, como em question_laws. Para desfazer: DROP TABLE question_law_blocks.
CREATE TABLE question_law_blocks (
  law_id TEXT NOT NULL REFERENCES question_laws(id) ON DELETE CASCADE,
  block_id TEXT NOT NULL,
  PRIMARY KEY (law_id, block_id)
);

-- Código Penitenciário de PE: as duas metades do PPPE mostram a lei inteira. Só age onde a lei já foi cadastrada.
INSERT INTO question_law_blocks (law_id, block_id)
SELECT id, 'pppe-policial-penal-2027:legislacao-estadual:b02' FROM question_laws WHERE id = 'pppe-codigo-penitenciario';
UPDATE questions SET block_id = NULL WHERE law_id = 'pppe-codigo-penitenciario';
