-- Tempo que o aluno levou na sessão, em minutos (opcional). Soma nas horas de estudo do desempenho.
ALTER TABLE plan_sessions ADD COLUMN duration_minutes INTEGER CHECK (duration_minutes IS NULL OR duration_minutes BETWEEN 1 AND 1440);
