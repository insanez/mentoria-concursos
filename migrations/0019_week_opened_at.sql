-- Quando o aluno viu a meta pela primeira vez. Meta já aberta não volta a fechar se a anterior
-- ganhar bloco novo depois (caderno colocado ou bloco liberado mais tarde).
ALTER TABLE plan_weeks ADD COLUMN opened_at TEXT;
