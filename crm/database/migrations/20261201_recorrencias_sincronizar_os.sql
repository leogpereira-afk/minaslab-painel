-- Recorrências x OS: a última execução passa a ser sempre a OS mais recente do contrato.
-- Antes, os dois gatilhos de OS gravavam a data da OS que estivesse sendo salva, mesmo que fosse
-- mais antiga (numa importação em lote a ordem é aleatória), usavam a data em UTC, contavam OS
-- canceladas, voltavam "AGENDADO" para "A CONTATAR" e gravavam um histórico a cada OS salva.

-- Agendamento ainda válido (marcado e depois da execução)?
create or replace function public.recorrencia_agendamento_futuro(p_agendamento uuid, p_data date)
returns boolean language sql stable set search_path to 'public' as $$
  select exists (select 1 from public.agendamentos ag
                  where ag.id = p_agendamento and ag.deleted_at is null and ag.status = 'AGENDADO'
                    and timezone('America/Sao_Paulo', ag.inicio)::date > p_data)
$$;

-- 1) Gatilho por contrato: só avança, data no fuso de Brasília, ignora OS cancelada.
create or replace function public.sync_recorrencia_os()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare
  v_data date;
begin
  if new.contrato_id is null or new.deleted_at is not null or upper(coalesce(new.status_os, '')) = 'CANCELADA' then return new; end if;
  if new.data_recepcao is null and upper(coalesce(new.status_os, '')) !~ '(CONCLU|FINALIZ|RECEBID|COLET)' then return new; end if;

  v_data := timezone('America/Sao_Paulo', coalesce(new.data_recepcao, new.data_agendamento, new.created_at))::date;

  with upd as (
    update public.recorrencias_clientes r
       set ultima_execucao = v_data,
           proxima_previsao = public.recorrencia_proxima_data(v_data, upper(r.periodicidade)),
           proximo_contato_em = public.recorrencia_proxima_data(v_data, upper(r.periodicidade)) - r.antecedencia_dias,
           previsao_manual = false,
           status = case when r.status = 'PAUSADO' then r.status
                         when public.recorrencia_agendamento_futuro(r.agendamento_id, v_data) then 'AGENDADO' else 'A CONTATAR' end,
           agendamento_id = case when public.recorrencia_agendamento_futuro(r.agendamento_id, v_data) then r.agendamento_id end,
           updated_at = now()
     where r.contrato_id = new.contrato_id and r.ativo
       and v_data > coalesce(r.ultima_execucao, date '1900-01-01')
    returning r.id)
  insert into public.recorrencias_historico (recorrencia_id, tipo, descricao, usuario_id)
  select id, 'SINCRONIZACAO_OS', 'Execução em ' || to_char(v_data, 'DD/MM/YYYY') || ' pela OS ' || coalesce(new.numero_os, 'sem número') || '.', null from upd;
  return new;
end $$;

-- 2) Gatilho por cliente: só para OS sem contrato (as com contrato ficam com o gatilho acima).
create or replace function public.crm_sync_recorrencias_from_os()
returns trigger language plpgsql set search_path to 'public' as $$
declare
  v_execucao date;
begin
  if new.deleted_at is not null or new.status_os <> 'CONCLUÍDA' or new.cliente_id is null or new.contrato_id is not null then
    return new;
  end if;
  v_execucao := timezone('America/Sao_Paulo', coalesce(new.data_recepcao, new.data_agendamento, new.created_at))::date;

  with upd as (
    update public.recorrencias_clientes r
       set ultima_execucao = v_execucao,
           proxima_previsao = coalesce(public.recorrencia_proxima_data(v_execucao, upper(r.periodicidade)), r.proxima_previsao),
           proximo_contato_em = coalesce(public.recorrencia_proxima_data(v_execucao, upper(r.periodicidade)) - r.antecedencia_dias, r.proximo_contato_em),
           status = case when r.status in ('PAUSADO', 'AGENDADO') then r.status else 'A CONTATAR' end,
           updated_at = now()
     where r.ativo and r.cliente_id = new.cliente_id
       and v_execucao > coalesce(r.ultima_execucao, date '1900-01-01')
    returning r.id)
  insert into public.recorrencias_historico (recorrencia_id, tipo, descricao, usuario_id)
  select id, 'SINCRONIZACAO_OS', 'Execução em ' || to_char(v_execucao, 'DD/MM/YYYY') || ' pela OS ' || coalesce(new.numero_os, 'sem número') || '.', null from upd;
  return new;
end $$;

-- 3) Recalcula as recorrências ativas a partir das OS (carga do GerenciaLab de 01/12/2026).
--    Os gatilhos antigos gravaram ~14,7 mil linhas "SINCRONIZACAO_OS" só nas importações de hoje;
--    elas são trocadas por uma linha por recorrência alterada.
delete from public.recorrencias_historico
 where tipo = 'SINCRONIZACAO_OS' and usuario_id is null and ocorrido_em >= '2026-12-01 03:00+00';

with os as (
  select contrato_id, max(timezone('America/Sao_Paulo', coalesce(data_recepcao, data_agendamento))::date) ult
    from public.ordens_servico
   where deleted_at is null and contrato_id is not null and status_os <> 'CANCELADA'
     and coalesce(data_recepcao, data_agendamento) is not null
   group by contrato_id),
ag as (  -- próxima visita marcada de cada cliente
  select distinct on (cliente_id) cliente_id, id
    from public.agendamentos
   where deleted_at is null and status = 'AGENDADO' and inicio >= date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'
   order by cliente_id, inicio),
alvo as (
  select r.id, o.ult,
         public.recorrencia_proxima_data(o.ult, upper(r.periodicidade)) prox,
         case when r.status = 'PAUSADO' then 'PAUSADO'
              when ag.id is not null and upper(r.periodicidade) not in ('ÚNICO', 'SOB DEMANDA') then 'AGENDADO'
              else 'A CONTATAR' end st,
         case when ag.id is not null and upper(r.periodicidade) not in ('ÚNICO', 'SOB DEMANDA') then ag.id end ag_id
    from public.recorrencias_clientes r
    join os o on o.contrato_id = r.contrato_id
    left join ag on ag.cliente_id = r.cliente_id
   where r.ativo),
upd as (
  update public.recorrencias_clientes r
     set ultima_execucao = a.ult,
         proxima_previsao = a.prox,
         proximo_contato_em = a.prox - r.antecedencia_dias,
         status = a.st,
         agendamento_id = a.ag_id,
         updated_at = now()
    from alvo a
   where r.id = a.id
     and (r.ultima_execucao, r.proxima_previsao, r.status, r.agendamento_id) is distinct from (a.ult, a.prox, a.st, a.ag_id)
  returning r.id, a.ult, a.st)
insert into public.recorrencias_historico (recorrencia_id, tipo, descricao, usuario_id)
select id, 'SINCRONIZACAO_OS',
       'Recalculada pelas OS do GerenciaLab (carga de 01/12/2026): última execução em ' || to_char(ult, 'DD/MM/YYYY') ||
       case when st = 'AGENDADO' then '; próxima visita já agendada.' else '.' end, null
  from upd;
