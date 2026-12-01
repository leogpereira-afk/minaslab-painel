-- Mensagem do Messenger que veio de um comentário de tarefa: guarda a tarefa para o cartão
-- "Sobre a tarefa" e o botão "Responder na tarefa".
alter table public.ml_conversa_mensagens add column if not exists tarefa_id text;
alter table public.ml_conversa_mensagens add column if not exists tarefa_titulo text;
