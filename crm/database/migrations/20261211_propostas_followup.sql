-- Follow-up automático de propostas enviadas sem resposta.
-- 7 dias depois do envio: tarefa "1º follow-up"; 21 dias: "2º follow-up".
-- Às segundas, cada comercial recebe uma lista com todas as propostas paradas (7 a 90 dias).
create or replace function public.propostas_followup()
returns integer language plpgsql security definer set search_path to 'pg_catalog','public' as $$
declare r record; v_padrao uuid; v_resp uuid; n integer := 0; v_titulo text; v_etapa text;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if coalesce(current_setting('request.jwt.claims', true)::json->>'role', '') in ('anon', 'authenticated') then
    raise exception 'sem permissão';
  end if;
  select responsavel_comercial_id into v_padrao from public.propostas p
    join public.profiles pf on pf.id = p.responsavel_comercial_id and pf.ativo
   where p.deleted_at is null and p.created_at > now() - interval '90 days'
     and exists (select 1 from public.profile_roles pr where pr.profile_id = pf.id)
   group by 1 order by count(*) desc limit 1;

  for r in
    select p.*, coalesce(c.nome_fantasia, c.razao_social) cliente_nome, c.responsavel_comercial_id resp_cliente, c.telefone_principal,
           (p.data_envio at time zone 'America/Sao_Paulo')::date envio
      from public.propostas p
      left join public.clientes c on c.id = p.cliente_id
     where p.deleted_at is null and upper(coalesce(p.status, '')) in ('ENVIADA', 'EM NEGOCIAÇÃO')
       and p.data_envio is not null
       and ((p.data_envio at time zone 'America/Sao_Paulo')::date between hoje - 13 and hoje - 7
         or (p.data_envio at time zone 'America/Sao_Paulo')::date between hoje - 27 and hoje - 21)
  loop
    v_etapa := case when r.envio >= hoje - 13 then '1º' else '2º' end;
    v_titulo := v_etapa || ' follow-up da proposta ' || r.numero_proposta || ' — ' || coalesce(r.cliente_nome, 'cliente');
    continue when exists (select 1 from public.tarefas t where t.deleted_at is null and t.proposta_id = r.id and t.titulo like v_etapa || ' follow-up%');
    v_resp := null;
    select id into v_resp from public.profiles where id in (r.responsavel_comercial_id, r.resp_cliente) and ativo
       and exists (select 1 from public.profile_roles pr where pr.profile_id = profiles.id)
     order by (id = r.responsavel_comercial_id) desc limit 1;
    v_resp := coalesce(v_resp, v_padrao);
    insert into public.tarefas (responsavel_id, titulo, descricao, prazo, status, prioridade, cliente_id, proposta_id, created_by)
    values (v_resp, v_titulo,
            'Proposta enviada em ' || to_char(r.envio, 'DD/MM/YYYY') || ' (' || (hoje - r.envio) || ' dias) e ainda sem resposta' ||
            coalesce(' · valor ' || to_char(r.valor, 'FM999G999G990D00'), '') ||
            coalesce(E'\nContato: ' || nullif(r.solicitante_snapshot_nome, '') || coalesce(' · ' || nullif(r.solicitante_snapshot_telefone, ''), ''), '') ||
            coalesce(E'\nTelefone do cliente: ' || nullif(r.telefone_principal, ''), '') ||
            E'\nLigue ou mande mensagem. Se o cliente aceitou ou recusou, atualize o status da proposta.',
            ((hoje + time '17:00') at time zone 'America/Sao_Paulo'), 'PENDENTE', 'ALTA', r.cliente_id, r.id, v_resp);
    n := n + 1;
  end loop;

  -- segunda-feira: lista semanal por comercial
  if extract(isodow from hoje) = 1 then
    for r in
      select coalesce(pf.id, v_padrao) resp, count(*) qtd, sum(p.valor) total,
             string_agg('• ' || p.numero_proposta || ' — ' || coalesce(c.nome_fantasia, c.razao_social, '?') || ' — enviada ' ||
                        to_char(p.data_envio at time zone 'America/Sao_Paulo', 'DD/MM') || coalesce(' — ' || to_char(p.valor, 'FM999G999G990D00'), ''),
                        E'\n' order by p.data_envio) lista
        from public.propostas p
        left join public.clientes c on c.id = p.cliente_id
        left join public.profiles pf on pf.id = p.responsavel_comercial_id and pf.ativo
       where p.deleted_at is null and upper(coalesce(p.status, '')) in ('ENVIADA', 'EM NEGOCIAÇÃO')
         and p.data_envio between now() - interval '90 days' and now() - interval '7 days'
       group by 1
    loop
      v_titulo := 'Propostas sem resposta (' || r.qtd || ') — semana de ' || to_char(hoje, 'DD/MM');
      continue when r.resp is null or exists (select 1 from public.tarefas t where t.deleted_at is null and t.responsavel_id = r.resp and t.titulo = v_titulo);
      insert into public.tarefas (responsavel_id, titulo, descricao, prazo, status, prioridade, created_by)
      values (r.resp, v_titulo,
              r.qtd || ' proposta(s) enviadas há mais de 7 dias ainda sem resposta' || coalesce(' · total ' || to_char(r.total, 'FM999G999G990D00'), '') ||
              E'. Atualize as que já tiveram retorno (aprovada/recusada) e faça contato com as demais.\n\n' || r.lista,
              ((hoje + 4 + time '17:00') at time zone 'America/Sao_Paulo'), 'PENDENTE', 'ALTA', r.resp);
      n := n + 1;
    end loop;
  end if;
  return n;
end $$;
revoke all on function public.propostas_followup() from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from cron.job where jobname = 'propostas-followup-diario') then
    perform cron.schedule('propostas-followup-diario', '50 10 * * 1-5', 'select public.propostas_followup()');
  end if;
end $$;
