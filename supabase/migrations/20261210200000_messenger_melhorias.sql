-- Mensagens: fixar conversa (por pessoa), mensagem fixada (por conversa), comunicado com
-- "Ciente", mensagem encaminhada, favoritas, lembretes, digitando e online.
alter table public.ml_conversa_membros add column if not exists fixada boolean not null default false;
alter table public.ml_conversa_membros add column if not exists digitando_em timestamptz;
alter table public.ml_conversas add column if not exists mensagem_fixada uuid;
alter table public.ml_conversa_mensagens add column if not exists comunicado boolean not null default false;
alter table public.ml_conversa_mensagens add column if not exists encaminhada boolean not null default false;

-- Quem deu "Ciente" em cada comunicado e quando (evidência de comunicação interna).
create table if not exists public.ml_conversa_cientes (
  mensagem_id uuid not null references public.ml_conversa_mensagens(id) on delete cascade,
  conversa_id uuid not null references public.ml_conversas(id) on delete cascade,
  usuario text not null,
  em timestamptz not null default now(),
  primary key (mensagem_id, usuario)
);
create index if not exists ml_conversa_cientes_conversa on public.ml_conversa_cientes (conversa_id);

-- Mensagens favoritas (estrela), de cada pessoa.
create table if not exists public.ml_conversa_favoritas (
  usuario text not null,
  mensagem_id uuid not null references public.ml_conversa_mensagens(id) on delete cascade,
  conversa_id uuid not null references public.ml_conversas(id) on delete cascade,
  criado_em timestamptz not null default now(),
  primary key (usuario, mensagem_id)
);

-- "Me lembre disso": avisa no sino na hora marcada (entregue pela consulta do painel).
create table if not exists public.ml_conversa_lembretes (
  id uuid primary key default gen_random_uuid(),
  usuario text not null,
  mensagem_id uuid not null references public.ml_conversa_mensagens(id) on delete cascade,
  conversa_id uuid not null references public.ml_conversas(id) on delete cascade,
  quando timestamptz not null,
  enviado_em timestamptz,
  criado_em timestamptz not null default now()
);
create index if not exists ml_conversa_lembretes_pendentes on public.ml_conversa_lembretes (usuario, quando) where enviado_em is null;

-- Online: última vez que o painel da pessoa falou com o Mensagens.
create table if not exists public.ml_presenca (
  usuario text primary key,
  visto_em timestamptz not null default now()
);

-- Pesquisa nas mensagens.
create index if not exists ml_conversa_mensagens_conversa_criado on public.ml_conversa_mensagens (conversa_id, criado_em desc);

alter table public.ml_conversa_cientes enable row level security;
alter table public.ml_conversa_favoritas enable row level security;
alter table public.ml_conversa_lembretes enable row level security;
alter table public.ml_presenca enable row level security;
