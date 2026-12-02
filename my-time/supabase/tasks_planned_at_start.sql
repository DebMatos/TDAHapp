-- "Previsto" de cada tarefa: o plano (dia, hora e duração) no momento em que
-- começou a primeira sessão de tracking. Usado pela mini timeline do histórico
-- de sessões. Executar no SQL Editor do Supabase. Tarefas já com sessões antes
-- deste campo ficam com null: não se inventa um plano.
-- Até ser executado, a app sincroniza sem este campo e guarda-o só localmente.
alter table public.tasks add column if not exists planned_at_start jsonb;

-- Se tiver sido criada a coluna da primeira versão (initial_plan), já não é usada:
-- alter table public.tasks drop column if exists initial_plan;
