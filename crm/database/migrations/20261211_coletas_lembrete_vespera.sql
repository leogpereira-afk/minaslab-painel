-- Lembrete de coleta: todo dia útil às 14h10 a pessoa do comercial/agendamento recebe uma tarefa
-- com as coletas do dia seguinte (na sexta, até segunda) para confirmar com o cliente.
-- Na tela Coletas, o botão verde abre o WhatsApp do contato com a mensagem pronta (lib/lembreteColeta.ts).
create or replace function public.coletas_lembrete_vespera()
returns integer language plpgsql security definer set search_path to 'pg_catalog','public' as $$
declare hoje date := (now() at time zone 'America/Sao_Paulo')::date; ate date; v_resp uuid; v_qtd integer; v_lista text; v_titulo text;
begin
  if coalesce(current_setting('request.jwt.claims', true)::json->>'role', '') in ('anon', 'authenticated') then
    raise exception 'sem permissão';
  end if;
  ate := case extract(isodow from hoje) when 5 then hoje + 3 when 6 then hoje + 2 else hoje + 1 end;
  -- quem mais cuida do comercial/agendamento (mais propostas nos últimos 90 dias)
  select p.responsavel_comercial_id into v_resp from public.propostas p join public.profiles pf on pf.id = p.responsavel_comercial_id and pf.ativo
   where p.deleted_at is null and p.created_at > now() - interval '90 days' and exists (select 1 from public.profile_roles pr where pr.profile_id = pf.id)
   group by 1 order by count(*) desc limit 1;
  select count(*), string_agg('• ' || to_char(k.ocorrida_em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') || ' — ' ||
           coalesce(c.nome_fantasia, c.razao_social, 'cliente?') || coalesce(' — coletor: ' || pf.nome, case when k.realizada_pelo_cliente then ' — cliente coleta' else '' end) ||
           coalesce(' — tel. ' || nullif(c.telefone_principal, ''), ' — SEM TELEFONE NO CADASTRO'), E'\n' order by k.ocorrida_em)
    into v_qtd, v_lista
    from public.coletas k
    left join public.clientes c on c.id = k.cliente_id
    left join public.profiles pf on pf.id = k.coletor_id
   where k.deleted_at is null and k.status = 'AGENDADA'
     and (k.ocorrida_em at time zone 'America/Sao_Paulo')::date > hoje
     and (k.ocorrida_em at time zone 'America/Sao_Paulo')::date <= ate;
  if coalesce(v_qtd, 0) = 0 or v_resp is null then return 0; end if;
  v_titulo := 'Confirmar com os clientes as coletas de ' || case when ate = hoje + 1 then 'amanhã' else 'até ' || to_char(ate, 'DD/MM') end || ' (' || v_qtd || ') — ' || to_char(hoje, 'DD/MM');
  if exists (select 1 from public.tarefas where deleted_at is null and titulo = v_titulo) then return 0; end if;
  insert into public.tarefas (responsavel_id, titulo, descricao, prazo, status, prioridade, created_by)
  values (v_resp, v_titulo,
          'Em Coletas, clique no botão verde (WhatsApp) de cada coleta: a mensagem de confirmação abre pronta para o contato do cliente. Se o cliente pedir para remarcar, edite a coleta.' || E'\n\n' || v_lista,
          ((hoje + time '17:30') at time zone 'America/Sao_Paulo'), 'PENDENTE', 'ALTA', v_resp);
  return 1;
end $$;
revoke all on function public.coletas_lembrete_vespera() from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from cron.job where jobname = 'coletas-lembrete-vespera') then
    perform cron.schedule('coletas-lembrete-vespera', '10 17 * * 1-5', 'select public.coletas_lembrete_vespera()');
  end if;
end $$;

-- Contrato nasce com o número da proposta aceita (o número do contrato é o número da proposta)
-- (aplicado com replace no corpo de crm_sync_proposta_pipeline_contrato: insert passa numero_contrato = numero_proposta)
update public.contratos c set numero_contrato = c.proposta_origem_referencia, updated_at = now()
 where c.numero_contrato is null and c.deleted_at is null and c.proposta_origem_referencia ~ '^\d{8}/\d{4}$'
   and not exists (select 1 from public.contratos c2 where c2.deleted_at is null and c2.numero_contrato = c.proposta_origem_referencia);
