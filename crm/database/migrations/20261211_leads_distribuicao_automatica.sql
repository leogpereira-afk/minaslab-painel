-- Distribuição automática de atendimentos (leads).
-- Ordem: responsável do cliente já ligado > responsável do cliente dono do telefone/e-mail (se for um só)
-- > rodízio (crm_config 'leads_rodizio': {pessoas:[uuid], ativo}) entre quem recebeu menos nas últimas 24 h.
-- Só conta como responsável quem está ativo e tem papel (perfis de sistema ficam fora).
create table if not exists public.crm_config (
  chave text primary key,
  valor jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid
);
alter table public.crm_config enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'crm_config' and policyname = 'crm_config_ler') then
    create policy crm_config_ler on public.crm_config for select to authenticated using (public.has_permission('crm.read'));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'crm_config' and policyname = 'crm_config_gravar') then
    create policy crm_config_gravar on public.crm_config for all to authenticated using (public.has_permission('crm.write')) with check (public.has_permission('crm.write'));
  end if;
end $$;
grant select, insert, update on public.crm_config to authenticated;

create or replace function public.crm_chave_fone(p text)
returns text language sql immutable as $$
  select case when length(d) >= 10 then left(d, 2) || right(d, 8) end
    from (select case when length(x) >= 12 and left(x, 2) = '55' then substr(x, 3) else x end d
            from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') x) a) b
$$;

create or replace function public.lead_escolher_responsavel(p_cliente uuid, p_fone text, p_email text)
returns uuid language plpgsql stable security definer set search_path to 'pg_catalog','public' as $$
declare v uuid; k text := public.crm_chave_fone(p_fone); e text := lower(nullif(btrim(p_email), '')); lista uuid[];
begin
  if p_cliente is not null then
    select c.responsavel_comercial_id into v from public.clientes c join public.profiles pf on pf.id = c.responsavel_comercial_id and pf.ativo and exists (select 1 from public.profile_roles pr where pr.profile_id = pf.id) where c.id = p_cliente;
    if v is not null then return v; end if;
  end if;
  if k is not null or e is not null then
    with cand as (
      select c.id cli, c.responsavel_comercial_id resp from public.clientes c
       where c.deleted_at is null and ((k is not null and public.crm_chave_fone(c.telefone_principal) = k) or (e is not null and lower(c.email_principal) = e))
      union
      select coalesce(ce.cliente_id, ct.cliente_id), c.responsavel_comercial_id from public.contatos ct
        left join public.contato_empresas ce on ce.contato_id = ct.id
        join public.clientes c on c.id = coalesce(ce.cliente_id, ct.cliente_id) and c.deleted_at is null
       where ct.deleted_at is null and ((k is not null and (public.crm_chave_fone(ct.whatsapp) = k or public.crm_chave_fone(ct.telefone) = k)) or (e is not null and lower(ct.email) = e))
    )
    select max(resp::text)::uuid into v from cand join public.profiles pf on pf.id = cand.resp and pf.ativo and exists (select 1 from public.profile_roles pr where pr.profile_id = pf.id)
     having count(distinct cand.resp) = 1;
    if v is not null then return v; end if;
  end if;
  select array(select jsonb_array_elements_text(valor->'pessoas')::uuid) into lista from public.crm_config where chave = 'leads_rodizio' and coalesce((valor->>'ativo')::boolean, true);
  if lista is null or cardinality(lista) = 0 then return null; end if;
  select pf.id into v from unnest(lista) with ordinality u(id, ordem)
    join public.profiles pf on pf.id = u.id and pf.ativo and exists (select 1 from public.profile_roles pr where pr.profile_id = pf.id)
   order by (select count(*) from public.leads l where l.responsavel_id = pf.id and l.created_at > now() - interval '24 hours'), u.ordem
   limit 1;
  return v;
end $$;

create or replace function public.lead_distribuir()
returns trigger language plpgsql security definer set search_path to 'pg_catalog','public' as $$
begin
  if new.responsavel_id is null then
    new.responsavel_id := public.lead_escolher_responsavel(new.cliente_convertido_id, new.telefone_whatsapp, new.email_contato);
  end if;
  return new;
end $$;
create or replace trigger trg_lead_distribuir before insert on public.leads for each row execute function public.lead_distribuir();

create or replace function public.leads_distribuir_sem_responsavel()
returns integer language plpgsql security definer set search_path to 'pg_catalog','public' as $$
declare r record; v uuid; n integer := 0;
begin
  if not public.has_permission('crm.write') then raise exception 'sem permissão'; end if;
  for r in select id, cliente_convertido_id, telefone_whatsapp, email_contato from public.leads
            where deleted_at is null and responsavel_id is null and coalesce(status, 'Em atendimento') = 'Em atendimento'
              and created_at > now() - interval '60 days' order by created_at
  loop
    v := public.lead_escolher_responsavel(r.cliente_convertido_id, r.telefone_whatsapp, r.email_contato);
    continue when v is null;
    update public.leads set responsavel_id = v, updated_at = now() where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.lead_escolher_responsavel(uuid, text, text) from public, anon;
grant execute on function public.leads_distribuir_sem_responsavel() to authenticated;

-- Importação por planilha: parâmetro já criado pela ficha de coleta em PDF (sem método) é completado, não duplicado
-- (aplicado com replace em crm_process_importacao: dedupe aceita source_system='PDF_GERENCIALAB' com metodo nulo
--  e o update preenche metodo/unidade/parametro_id e passa source_system para GERENCIALAB)
