-- Como as matérias são misturadas nas metas de cada aluno (escolha do mentor).
-- balanced = proporcional aos blocos restantes (comportamento anterior), rotation = rodízio fixo,
-- shuffle = sorteio com limite de blocos seguidos, weekly_shuffle = novo sorteio a cada meta,
-- performance = matérias com pior aproveitamento primeiro. mix_seed guarda o sorteio atual.
ALTER TABLE plan_assignments ADD COLUMN mix_mode TEXT NOT NULL DEFAULT 'balanced'
  CHECK (mix_mode IN ('balanced', 'rotation', 'shuffle', 'weekly_shuffle', 'performance'));
ALTER TABLE plan_assignments ADD COLUMN mix_seed INTEGER NOT NULL DEFAULT 0;
