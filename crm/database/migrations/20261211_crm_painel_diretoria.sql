-- Painel da diretoria (tela Gestão > Painel da diretoria): números do período e o que precisa de atenção.
-- Respeita o RLS de quem consulta (security invoker).
create or replace function public.crm_painel_diretoria(p_inicio date default null, p_fim date default null)
returns jsonb language plpgsql stable security invoker set search_path to 'pg_catalog','public' as $$
declare
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  ini date := coalesce(p_inicio, date_trunc('month', hoje)::date);
  fim date := coalesce(p_fim, (date_trunc('month', hoje) + interval '1 month - 1 day')::date);
  ini_ant date; fim_ant date;
  r jsonb;
begin
  ini_ant := ini - (fim - ini + 1); fim_ant := ini - 1;
  with p as (
    select p.*, (p.data_envio at time zone 'America/Sao_Paulo')::date envio, coalesce(p.data_aceite, (p.updated_at at time zone 'America/Sao_Paulo')::date) aceite
      from public.propostas p where p.deleted_at is null
  )
  select jsonb_build_object(
    'periodo', jsonb_build_object('inicio', ini, 'fim', fim),
    'propostas', jsonb_build_object(
      'enviadas', (select count(*) from p where envio between ini and fim),
      'enviadas_valor', (select coalesce(sum(valor), 0) from p where envio between ini and fim),
      'aprovadas', (select count(*) from p where upper(status) = 'APROVADA' and aceite between ini and fim),
      'aprovadas_valor', (select coalesce(sum(valor), 0) from p where upper(status) = 'APROVADA' and aceite between ini and fim),
      'aprovadas_ant_valor', (select coalesce(sum(valor), 0) from p where upper(status) = 'APROVADA' and aceite between ini_ant and fim_ant),
      'recusadas', (select count(*) from p where upper(status) = 'RECUSADA' and coalesce(data_recusa, aceite) between ini and fim),
      'abertas', (select count(*) from p where upper(status) in ('ENVIADA', 'EM NEGOCIAÇÃO')),
      'abertas_valor', (select coalesce(sum(valor), 0) from p where upper(status) in ('ENVIADA', 'EM NEGOCIAÇÃO')),
      'paradas_7d', (select count(*) from p where upper(status) in ('ENVIADA', 'EM NEGOCIAÇÃO') and envio between hoje - 90 and hoje - 7),
      'taxa_90d', (select round(100.0 * count(*) filter (where upper(status) = 'APROVADA') / nullif(count(*), 0)) from p where envio between hoje - 97 and hoje - 7),
      'por_comercial', (select coalesce(jsonb_agg(x order by x.aprovadas_valor desc), '[]') from (
          select coalesce(pf.nome, 'Sem responsável') nome,
                 count(*) filter (where p.envio between ini and fim) enviadas,
                 count(*) filter (where upper(p.status) = 'APROVADA' and p.aceite between ini and fim) aprovadas,
                 coalesce(sum(p.valor) filter (where upper(p.status) = 'APROVADA' and p.aceite between ini and fim), 0) aprovadas_valor,
                 count(*) filter (where upper(p.status) in ('ENVIADA', 'EM NEGOCIAÇÃO')) abertas
            from p left join public.profiles pf on pf.id = p.responsavel_comercial_id
           where p.envio between ini and fim or (upper(p.status) = 'APROVADA' and p.aceite between ini and fim) or upper(p.status) in ('ENVIADA', 'EM NEGOCIAÇÃO')
           group by 1) x)),
    'atendimentos', jsonb_build_object(
      'novos', (select count(*) from public.leads where deleted_at is null and (created_at at time zone 'America/Sao_Paulo')::date between ini and fim),
      'abertos', (select count(*) from public.leads where deleted_at is null and status = 'Em atendimento'),
      'sem_responsavel', (select count(*) from public.leads where deleted_at is null and status = 'Em atendimento' and responsavel_id is null)),
    'operacao', jsonb_build_object(
      'os_abertas', (select count(*) from public.ordens_servico where deleted_at is null and status_os not in ('CONCLUÍDA', 'CANCELADA')),
      'os_concluidas', (select count(*) from public.ordens_servico where deleted_at is null and status_os = 'CONCLUÍDA' and (updated_at at time zone 'America/Sao_Paulo')::date between ini and fim),
      'coletas_feitas', (select count(*) from public.coletas where deleted_at is null and status = 'COLETADA' and (ocorrida_em at time zone 'America/Sao_Paulo')::date between ini and fim),
      'coletas_hoje', (select count(*) from public.coletas where deleted_at is null and status = 'AGENDADA' and (ocorrida_em at time zone 'America/Sao_Paulo')::date = hoje),
      'coletas_atrasadas', (select count(*) from public.coletas where deleted_at is null and status in ('AGENDADA', 'EM COLETA') and (ocorrida_em at time zone 'America/Sao_Paulo')::date < hoje),
      'amostras', (select count(*) from public.amostras a where a.deleted_at is null and (a.data_entrada at time zone 'America/Sao_Paulo')::date between ini and fim)),
    'contratos', jsonb_build_object(
      'ativos', (select count(*) from public.contratos where deleted_at is null and upper(status) = 'ATIVO'),
      'vencendo_30d', (select count(*) from public.contratos where deleted_at is null and upper(status) = 'ATIVO' and data_fim between hoje and hoje + 30),
      'vencidos', (select count(*) from public.contratos where deleted_at is null and upper(status) = 'ATIVO' and data_fim < hoje),
      'pre_cadastro', (select count(*) from public.contratos where deleted_at is null and status = 'PRÉ-CADASTRO')),
    'licitacoes', jsonb_build_object(
      'triagem', (select count(*) from public.licitacao_oportunidades where status = 'NOVA' and (data_encerramento_proposta is null or data_encerramento_proposta > now())),
      'em_andamento', (select count(*) from public.licitacoes where deleted_at is null and status not in ('GANHA', 'PERDIDA', 'CANCELADA')),
      'sessoes_7d', (select count(*) from public.licitacoes where deleted_at is null and status not in ('GANHA', 'PERDIDA', 'CANCELADA') and data_sessao between now() and now() + interval '7 days'),
      'ganhas', (select count(*) from public.licitacoes where deleted_at is null and status = 'GANHA' and (updated_at at time zone 'America/Sao_Paulo')::date between ini and fim)),
    'tarefas', (select coalesce(jsonb_agg(x order by x.atrasadas desc, x.pendentes desc), '[]') from (
        select coalesce(pf.nome, 'Sem responsável') nome, count(*) pendentes, count(*) filter (where t.prazo < now()) atrasadas
          from public.tarefas t left join public.profiles pf on pf.id = t.responsavel_id
         where t.deleted_at is null and t.status = 'PENDENTE'
         group by 1) x)
  ) into r;
  return r;
end $$;
grant execute on function public.crm_painel_diretoria(date, date) to authenticated;
