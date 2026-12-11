-- Pendências do cadastro de clientes (tela Cadastros > Pendências do cadastro). Respeita o RLS de quem consulta.
create or replace function public.crm_pendencias_cadastro()
returns table (cliente_id uuid, nome text, documento text, responsavel text, ultima_atividade timestamptz, pendencias text[], duplicado_de text)
language sql stable security invoker set search_path to 'pg_catalog','public' as $$
  with c as (
    select c.*, regexp_replace(coalesce(c.cpf_cnpj_original, ''), '\D', '', 'g') doc,
           lower(regexp_replace(extensions.unaccent(coalesce(c.razao_social, c.nome_fantasia, '')), '[^a-zA-Z0-9]', '', 'g')) chave_nome
      from public.clientes c
     where c.deleted_at is null and coalesce(c.ativo, true)
  ), atv as (
    select c.id, greatest(
      (select max(p.created_at) from public.propostas p where p.cliente_id = c.id and p.deleted_at is null),
      (select max(o.created_at) from public.ordens_servico o where o.cliente_id = c.id and o.deleted_at is null),
      (select max(k.ocorrida_em) from public.coletas k where k.cliente_id = c.id and k.deleted_at is null)) ultima
      from c
  ), contatos as (
    select x.cliente_id, bool_or(nullif(x.email, '') is not null) tem_email, bool_or(coalesce(nullif(x.whatsapp, ''), nullif(x.telefone, '')) is not null) tem_fone, count(*) qtd
      from (select ct.cliente_id, ct.email, ct.whatsapp, ct.telefone from public.contatos ct where ct.deleted_at is null
            union all
            select ce.cliente_id, ct.email, ct.whatsapp, ct.telefone from public.contato_empresas ce join public.contatos ct on ct.id = ce.contato_id and ct.deleted_at is null) x
     group by 1
  ), dup as (
    select c.id, (select string_agg(coalesce(c2.nome_fantasia, c2.razao_social), ', ') from c c2
                   where c2.id <> c.id and ((c.doc <> '' and length(c.doc) in (11, 14) and c2.doc = c.doc) or (length(c.chave_nome) > 5 and c2.chave_nome = c.chave_nome))) d
      from c
  )
  select c.id, coalesce(c.nome_fantasia, c.razao_social), c.cpf_cnpj_original, pf.nome, a.ultima,
         array_remove(array[
           case when c.doc = '' then 'Sem CPF/CNPJ' when length(c.doc) not in (11, 14) or c.doc ~ '^0+$' then 'CPF/CNPJ inválido' end,
           case when coalesce(nullif(c.telefone_principal, ''), null) is null and not coalesce(k.tem_fone, false) then 'Sem telefone' end,
           case when nullif(c.email_principal, '') is null and not coalesce(k.tem_email, false) then 'Sem e-mail' end,
           case when not exists (select 1 from public.enderecos e where e.cliente_id = c.id and e.deleted_at is null and coalesce(e.ativo, true)) then 'Sem endereço' end,
           case when coalesce(k.qtd, 0) = 0 then 'Sem contato' end,
           case when c.responsavel_comercial_id is null or not coalesce(pf.ativo, false) then 'Sem responsável ativo' end,
           case when d.d is not null then 'Possível duplicado' end
         ], null),
         d.d
    from c
    join atv a on a.id = c.id
    left join contatos k on k.cliente_id = c.id
    left join dup d on d.id = c.id
    left join public.profiles pf on pf.id = c.responsavel_comercial_id
   where c.doc = '' or length(c.doc) not in (11, 14) or c.doc ~ '^0+$'
      or (nullif(c.telefone_principal, '') is null and not coalesce(k.tem_fone, false))
      or (nullif(c.email_principal, '') is null and not coalesce(k.tem_email, false))
      or not exists (select 1 from public.enderecos e where e.cliente_id = c.id and e.deleted_at is null and coalesce(e.ativo, true))
      or coalesce(k.qtd, 0) = 0
      or c.responsavel_comercial_id is null or not coalesce(pf.ativo, false)
      or d.d is not null
   order by a.ultima desc nulls last
$$;
grant execute on function public.crm_pendencias_cadastro() to authenticated;
