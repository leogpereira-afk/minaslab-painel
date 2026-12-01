-- Importações: datas sem fuso eram lidas como UTC (o banco roda em UTC), então "29/12/2025"
-- virava 28/12 21:00 no horário de Brasília e as telas mostravam um dia antes do GerenciaLab.
-- 1) crm_process_importacao passa a ler DATA_OS (Dashboard), DATA_ENVIO (Propostas) e
--    DATA_HORA (Histórico CRM / Atendimentos) no fuso America/Sao_Paulo, como o Histórico Analítico já fazia.
-- 2) Corrige os registros já gravados com meia-noite UTC (OS, amostras herdadas da OS e 2 propostas).

do $mig$
declare d text; n_antes int;
begin
  select pg_get_functiondef('public.crm_process_importacao(uuid)'::regprocedure) into d;
  n_antes := length(d);

  d := replace(d,
    $a$to_timestamp(p->>'DATA_ENVIO','DD/MM/YYYY')$a$,
    $a$(to_timestamp(p->>'DATA_ENVIO','DD/MM/YYYY')::timestamp at time zone 'America/Sao_Paulo')$a$);
  d := replace(d,
    $a$then to_timestamp(p->>'DATA_OS',case when p->>'DATA_OS' like '%:%' then 'DD/MM/YYYY HH24:MI' else 'DD/MM/YYYY' end) else null end$a$,
    $a$then (to_timestamp(p->>'DATA_OS',case when p->>'DATA_OS' like '%:%' then 'DD/MM/YYYY HH24:MI' else 'DD/MM/YYYY' end)::timestamp at time zone 'America/Sao_Paulo') else null end$a$);
  d := replace(d,
    $a$then to_timestamp(p->>'DATA_HORA',case when p->>'DATA_HORA' like '%:%' then 'DD/MM/YYYY HH24:MI' else 'DD/MM/YYYY' end) else now() end$a$,
    $a$then (to_timestamp(p->>'DATA_HORA',case when p->>'DATA_HORA' like '%:%' then 'DD/MM/YYYY HH24:MI' else 'DD/MM/YYYY' end)::timestamp at time zone 'America/Sao_Paulo') else now() end$a$);

  if length(d) = n_antes then raise exception 'nenhum trecho substituído'; end if;
  execute d;
end $mig$;

-- Dados já importados: meia-noite UTC = data do GerenciaLab sem hora → meia-noite de Brasília (03:00 UTC).
update public.amostras a set data_entrada = a.data_entrada + interval '3 hours'
  from public.ordens_servico o
 where o.id = a.ordem_servico_id and a.data_entrada = o.data_recepcao
   and (a.data_entrada at time zone 'UTC')::time = '00:00';

update public.ordens_servico set data_recepcao = data_recepcao + interval '3 hours'
 where data_recepcao is not null and (data_recepcao at time zone 'UTC')::time = '00:00';

update public.propostas set data_envio = data_envio + interval '3 hours'
 where deleted_at is null and source_system in ('GERENCIALAB', 'IMPORT_PROPOSTAS_20260905_V2')
   and (data_envio at time zone 'UTC')::time = '00:00';
