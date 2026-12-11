-- Licitações: captura completa do PNCP feita pelo próprio banco (pg_net + pg_cron).
-- Varre TODAS as contratações de MG com propostas abertas (por modalidade e página),
-- guarda as compatíveis com o escopo da MinasLab, refaz as chamadas que falharem (3 por minuto, limite do PNCP)
-- e gera tarefas para triagem, sessões próximas e falha da captura.

-- 1) Relevância: devolve os termos encontrados (vazio = fora do escopo)
create or replace function public.pncp_relevancia(p_texto text)
returns text[] language plpgsql immutable set search_path to 'pg_catalog','public','extensions' as $$
declare s text := ' ' || regexp_replace(lower(extensions.unaccent(coalesce(p_texto, ''))), '\s+', ' ', 'g') || ' ';
  r text[] := '{}';
  servico boolean;
begin
  if s ~ 'potabilidade' then r := array_append(r, 'potabilidade'); end if;
  if s ~ 'qualidade d[ae]s? aguas?' then r := array_append(r, 'qualidade da água'); end if;
  if s ~ 'analis[a-z]*[^.;]{0,70}aguas?[^a-z]' or s ~ 'aguas?[^.;]{0,40}analis' then r := array_append(r, 'análise de água'); end if;
  if s ~ 'efluente' and s ~ '(analis|ensaio|monitora|coleta|laborat|amostra|caracteriza)' then r := array_append(r, 'efluentes'); end if;
  if s ~ '(analis|monitora|coleta)[a-z]*[^.;]{0,60}(esgoto|lodo|residuo|solo|sediment|piscina|chorume)' then r := array_append(r, 'esgoto/solo/resíduo'); end if;
  if s ~ 'coleta[^.;]{0,25}amostra' then r := array_append(r, 'coleta de amostras'); end if;
  if s ~ 'microbiolog' then r := array_append(r, 'microbiológica'); end if;
  if s ~ 'bacteriolog' then r := array_append(r, 'bacteriológica'); end if;
  if s ~ 'fisico.?quimic' then r := array_append(r, 'físico-química'); end if;
  if s ~ 'balneabilidade' then r := array_append(r, 'balneabilidade'); end if;
  if s ~ 'portaria[^.;]{0,30}888' then r := array_append(r, 'Portaria 888'); end if;
  if s ~ 'monitoramento (ambiental|da qualidade|hidric|de (aguas?|efluentes?|corpos|pocos))' then r := array_append(r, 'monitoramento ambiental'); end if;
  if s ~ '(laboratorios? (de analises?|ambienta|especializad|credenciad|acreditad)|servicos? laboratoria|analises? laboratoria|ensaios? (laboratoria|ambienta))' then r := array_append(r, 'laboratório'); end if;
  if s ~ 'analis[a-z]*[^.;]{0,40}(alimento|bromatolog)' then r := array_append(r, 'alimentos'); end if;
  if cardinality(r) = 0 then return r; end if;

  -- fora do escopo: saúde humana/animal
  if s ~ '(analises? clinic|exames? (laboratoria|clinic|de imagem)|patologia clinica|medicament|hospitalar|odontolog|veterinar|hemograma)'
     and not r && array['potabilidade','qualidade da água','análise de água','efluentes','balneabilidade','Portaria 888'] then
    return '{}';
  end if;
  -- compra de materiais/equipamentos/reagentes (não é prestação de serviço)
  -- obras de engenharia (ETE, rede de esgoto) sem análise envolvida
  if s ~ '(execucao d[ae]s? obras?|obras? (e|de) (servicos? de )?engenharia|servicos? de engenharia)' and s !~ '(analis|ensaio|coleta[^.;]{0,25}amostra|laborat)' then return '{}'; end if;
  servico := s ~ '(prestacao d[eo]s? servico|servicos? (de|tecnicos?|especializad|laboratoria)|credenciamento|contratacao de (empresa|laboratorio|pessoa)[^.;]{0,60}(servico|analise|coleta|laborator|ensaio|monitora|amostra)|realizacao de (analise|exame|ensaio|coleta))';
  if s ~ '(aquisic|fornecimento|compra|locacao)' and not servico then return '{}'; end if;
  if s ~ '(reagente|equipamento|vidraria|insumo|materia(l|is) )' and not servico then return '{}'; end if;
  return r;
end $$;

-- 2) Grava uma página da consulta /contratacoes/proposta (somente as compatíveis)
create or replace function public.pncp_gravar_pagina(p_itens jsonb)
returns integer language plpgsql security definer set search_path to 'pg_catalog','public' as $$
declare n integer;
begin
  with x as (
    select i, public.pncp_relevancia(concat_ws(' ', i->>'objetoCompra', i->>'informacaoComplementar')) pal
      from jsonb_array_elements(coalesce(p_itens, '[]'::jsonb)) i
  ), up as (
    insert into public.licitacao_oportunidades as o
      (numero_controle_pncp, numero_compra, processo, orgao, cnpj_orgao, unidade, municipio, uf, modalidade, objeto,
       data_publicacao, data_abertura_proposta, data_encerramento_proposta, valor_estimado, portal_url, pncp_url,
       palavras_encontradas, prioridade, status, payload, encontrada_em, atualizada_em)
    select i->>'numeroControlePNCP', i->>'numeroCompra', i->>'processo', i->'orgaoEntidade'->>'razaoSocial', i->'orgaoEntidade'->>'cnpj',
           i->'unidadeOrgao'->>'nomeUnidade', i->'unidadeOrgao'->>'municipioNome', i->'unidadeOrgao'->>'ufSigla', i->>'modalidadeNome', i->>'objetoCompra',
           nullif(i->>'dataPublicacaoPncp', '')::timestamp at time zone 'America/Sao_Paulo',
           nullif(i->>'dataAberturaProposta', '')::timestamp at time zone 'America/Sao_Paulo',
           nullif(i->>'dataEncerramentoProposta', '')::timestamp at time zone 'America/Sao_Paulo',
           nullif(i->>'valorTotalEstimado', '')::numeric,
           coalesce(nullif(i->>'linkSistemaOrigem', ''), nullif(i->>'linkProcessoEletronico', '')),
           'https://pncp.gov.br/app/editais/' || (i->'orgaoEntidade'->>'cnpj') || '/' || (i->>'anoCompra') || '/' || (i->>'sequencialCompra'),
           pal,
           case when pal && array['potabilidade','qualidade da água','análise de água','efluentes','coleta de amostras','balneabilidade','Portaria 888','monitoramento ambiental'] then 'ALTA' else 'MEDIA' end,
           'NOVA', i, now(), now()
      from x
     where cardinality(pal) > 0 and i->>'numeroControlePNCP' is not null
    on conflict (numero_controle_pncp) do update set
      objeto = excluded.objeto,
      data_abertura_proposta = excluded.data_abertura_proposta,
      data_encerramento_proposta = excluded.data_encerramento_proposta,
      valor_estimado = excluded.valor_estimado,
      portal_url = coalesce(excluded.portal_url, o.portal_url),
      pncp_url = excluded.pncp_url,
      palavras_encontradas = excluded.palavras_encontradas,
      prioridade = excluded.prioridade,
      payload = excluded.payload,
      atualizada_em = now()
    returning (xmax = 0) as inserida
  )
  select count(*) filter (where inserida) into n from up;
  return coalesce(n, 0);
end $$;

-- 3) Um passo da captura (pg_cron a cada minuto). Estado em pncp_sync_controle (id=1, a tabela só tem essa linha).
--    A cada 3 h abre um ciclo: página 1 de cada modalidade; as demais páginas entram na fila
--    quando a página 1 chega. Chamadas que falham voltam para a fila (até 6 tentativas).
create or replace function public.pncp_captura_tick()
returns jsonb language plpgsql security definer set search_path to 'pg_catalog','public' as $$
declare st jsonb; fila jsonb; nova jsonb := '[]'; it jsonb; resp record; body jsonb;
  pags integer; i integer; m integer; novas integer := 0; ok integer := 0; falhas integer := 0; disparos integer := 0; achou boolean;
begin
  if coalesce(current_setting('request.jwt.claims', true)::json->>'role', '') in ('anon', 'authenticated') then
    raise exception 'sem permissão';
  end if;
  insert into public.pncp_sync_controle (id, ultimo_resultado) values (1, '{}'::jsonb) on conflict (id) do nothing;
  select ultimo_resultado into st from public.pncp_sync_controle where id = 1 for update;
  st := coalesce(st, '{}'::jsonb);
  fila := coalesce(st->'fila', '[]'::jsonb);

  if jsonb_array_length(fila) = 0 and (st->>'ciclo_inicio' is null or (st->>'ciclo_inicio')::timestamptz < now() - interval '3 hours' or coalesce((st->>'forcar')::boolean, false)) then
    -- 8 dispensa, 6 pregão eletr., 4 concorrência eletr., 12 credenciamento, 9 inexigibilidade, 7 pregão pres., 5 concorrência pres., 2 diálogo
    foreach m in array array[8, 6, 4, 12, 9, 7, 5, 2] loop
      fila := fila || jsonb_build_object('m', m, 'p', 1, 'n', 0);
    end loop;
    st := st || jsonb_build_object('ciclo_inicio', now(), 'ciclo_fim', null, 'ciclo_novas', 0, 'ciclo_paginas', 0, 'ciclo_falhas', 0, 'forcar', false);
  end if;

  for it in select value from jsonb_array_elements(fila) loop
    if it->>'r' is null then nova := nova || it; continue; end if;
    select status_code, content into resp from net._http_response where id = (it->>'r')::bigint;
    achou := found;
    if not achou and (it->>'f')::timestamptz > now() - interval '5 minutes' then nova := nova || it; continue; end if;
    if achou and resp.status_code = 200 then
      begin
        body := resp.content::jsonb;
        novas := novas + public.pncp_gravar_pagina(body->'data');
        ok := ok + 1;
        if (it->>'p')::integer = 1 then
          pags := least(coalesce(nullif(body->>'totalPaginas', '')::integer, 1), 300);
          for i in 2..pags loop nova := nova || jsonb_build_object('m', it->'m', 'p', i, 'n', 0); end loop;
        end if;
        continue;
      exception when others then null;  -- resposta inválida: tenta de novo
      end;
    elsif achou and resp.status_code = 204 then
      ok := ok + 1; continue;
    end if;
    if achou and resp.status_code = 429 then  -- limite do PNCP: só espera, não conta tentativa
      nova := nova || (it - 'r' - 'f');
    elsif coalesce((it->>'n')::integer, 0) < 5 then
      nova := nova || ((it - 'r' - 'f') || jsonb_build_object('n', coalesce((it->>'n')::integer, 0) + 1));
    else
      falhas := falhas + 1;
    end if;
  end loop;

  fila := '[]'::jsonb;
  for it in select value from jsonb_array_elements(nova) loop
    if it->>'r' is null and disparos < 3 then
      it := it || jsonb_build_object('f', now(), 'r', net.http_get(
        url := format('https://pncp.gov.br/api/consulta/v1/contratacoes/proposta?dataFinal=%s&codigoModalidadeContratacao=%s&uf=MG&pagina=%s&tamanhoPagina=50',
                      to_char(current_date + 400, 'YYYYMMDD'), it->>'m', it->>'p'),
        headers := '{"accept":"application/json","user-agent":"CRM-MinasLab/2.0"}'::jsonb,
        timeout_milliseconds := 60000));
      disparos := disparos + 1;
    end if;
    fila := fila || it;
  end loop;

  st := st || jsonb_build_object('fila', fila, 'ultimo_tick', now(),
    'ciclo_novas', coalesce((st->>'ciclo_novas')::integer, 0) + novas,
    'ciclo_paginas', coalesce((st->>'ciclo_paginas')::integer, 0) + ok,
    'ciclo_falhas', coalesce((st->>'ciclo_falhas')::integer, 0) + falhas);
  if ok > 0 then st := st || jsonb_build_object('ultimo_ok', now()); end if;
  if jsonb_array_length(fila) = 0 and st->>'ciclo_fim' is null and st->>'ciclo_inicio' is not null then
    st := st || jsonb_build_object('ciclo_fim', now());
    update public.pncp_sync_controle set ultima_execucao = now() where id = 1;
  end if;
  update public.pncp_sync_controle set ultimo_resultado = st, ultima_tentativa = now() where id = 1;
  return jsonb_build_object('fila', jsonb_array_length(fila), 'novas', novas, 'ok', ok, 'falhas', falhas, 'disparos', disparos);
end $$;

-- 4) Situação da captura para a tela (quem lê o CRM)
create or replace function public.pncp_captura_status()
returns jsonb language plpgsql stable security definer set search_path to 'pg_catalog','public' as $$
declare st jsonb;
begin
  if not public.has_permission('crm.read') then raise exception 'sem permissão'; end if;
  select ultimo_resultado into st from public.pncp_sync_controle where id = 1;
  st := coalesce(st, '{}'::jsonb);
  return (st - 'fila') || jsonb_build_object('pendentes', jsonb_array_length(coalesce(st->'fila', '[]'::jsonb)),
    'responsavel_nome', (select nome from public.profiles where id = nullif(st->>'responsavel_id', '')::uuid));
end $$;

-- 5) "Buscar agora": abre um novo ciclo no próximo minuto
create or replace function public.pncp_captura_iniciar()
returns jsonb language plpgsql security definer set search_path to 'pg_catalog','public' as $$
begin
  if not public.has_permission('crm.write') then raise exception 'sem permissão'; end if;
  insert into public.pncp_sync_controle (id, ultimo_resultado) values (1, '{}'::jsonb) on conflict (id) do nothing;
  update public.pncp_sync_controle set ultimo_resultado = coalesce(ultimo_resultado, '{}'::jsonb) || '{"forcar":true}'::jsonb where id = 1;
  return public.pncp_captura_status();
end $$;

-- 6) Responsável pela triagem (recebe as tarefas automáticas)
create or replace function public.pncp_definir_responsavel(p_profile_id uuid)
returns jsonb language plpgsql security definer set search_path to 'pg_catalog','public' as $$
begin
  if not public.has_permission('crm.write') then raise exception 'sem permissão'; end if;
  insert into public.pncp_sync_controle (id, ultimo_resultado) values (1, '{}'::jsonb) on conflict (id) do nothing;
  update public.pncp_sync_controle set ultimo_resultado = coalesce(ultimo_resultado, '{}'::jsonb) || jsonb_build_object('responsavel_id', p_profile_id) where id = 1;
  return public.pncp_captura_status();
end $$;

-- 7) Alertas diários: triagem pendente, captura parada, sessões próximas, resultado não registrado
create or replace function public.licitacoes_alertas()
returns integer language plpgsql security definer set search_path to 'pg_catalog','public' as $$
declare st jsonb; v_resp uuid; n integer := 0; v_titulo text; v_desc text; v_qtd integer; v_urg integer; r record;
  hoje text := to_char((now() at time zone 'America/Sao_Paulo')::date, 'DD/MM/YYYY');
begin
  if coalesce(current_setting('request.jwt.claims', true)::json->>'role', '') in ('anon', 'authenticated') then
    raise exception 'sem permissão';
  end if;
  select ultimo_resultado into st from public.pncp_sync_controle where id = 1;
  st := coalesce(st, '{}'::jsonb);
  select id into v_resp from public.profiles p
   where p.ativo and exists (select 1 from public.profile_roles pr where pr.profile_id = p.id)
     and p.id = nullif(st->>'responsavel_id', '')::uuid;
  if v_resp is null then
    select l.responsavel_id into v_resp from public.licitacoes l join public.profiles p on p.id = l.responsavel_id and p.ativo
     where l.deleted_at is null and exists (select 1 from public.profile_roles pr where pr.profile_id = p.id)
     group by 1 order by count(*) desc, max(l.created_at) desc limit 1;
  end if;

  -- a) oportunidades novas ainda abertas
  select count(*), count(*) filter (where data_encerramento_proposta < now() + interval '3 days')
    into v_qtd, v_urg
    from public.licitacao_oportunidades
   where status = 'NOVA' and (data_encerramento_proposta is null or data_encerramento_proposta > now());
  if v_qtd > 0 then
    v_titulo := 'Triar oportunidades de licitação (PNCP) — ' || hoje;
    if not exists (select 1 from public.tarefas where deleted_at is null and titulo = v_titulo) then
      select string_agg('• ' || coalesce(municipio, '?') || ' — ' || coalesce(orgao, '') ||
               coalesce(' — propostas até ' || to_char(data_encerramento_proposta at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI'), '') ||
               E'\n  ' || left(objeto, 140), E'\n' order by data_encerramento_proposta nulls last)
        into v_desc
        from (select * from public.licitacao_oportunidades
               where status = 'NOVA' and (data_encerramento_proposta is null or data_encerramento_proposta > now())
               order by data_encerramento_proposta nulls last limit 15) o;
      insert into public.tarefas (responsavel_id, titulo, descricao, prazo, status, prioridade, created_by)
      values (v_resp, v_titulo,
              v_qtd || ' oportunidade(s) aguardando triagem em Licitações > PNCP' ||
              case when v_urg > 0 then ' (' || v_urg || ' encerram em até 3 dias)' else '' end ||
              E'. Para cada uma: Criar licitação ou Descartar.\n\n' || coalesce(v_desc, ''),
              ((now() at time zone 'America/Sao_Paulo')::date + time '17:00') at time zone 'America/Sao_Paulo', 'PENDENTE', 'ALTA', v_resp);
      n := n + 1;
    end if;
  end if;

  -- b) captura sem resposta do PNCP há mais de 12 h
  if st->>'ultimo_ok' is null or (st->>'ultimo_ok')::timestamptz < now() - interval '12 hours' then
    v_titulo := 'Captura automática do PNCP sem resposta — ' || hoje;
    if not exists (select 1 from public.tarefas where deleted_at is null and titulo = v_titulo) then
      insert into public.tarefas (responsavel_id, titulo, descricao, prazo, status, prioridade, created_by)
      values (v_resp, v_titulo,
              'O PNCP não respondeu às buscas automáticas desde ' ||
              coalesce(to_char((st->>'ultimo_ok')::timestamptz at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI'), 'o início') ||
              '. Até normalizar, consulte manualmente pncp.gov.br/app/editais (MG, recebendo propostas) e as fontes da aba Consultas.',
              now() + interval '4 hours', 'PENDENTE', 'ALTA', v_resp);
      n := n + 1;
    end if;
  end if;

  -- c) sessões nos próximos 3 dias e d) sessões passadas sem resultado registrado
  for r in
    select l.*, coalesce(pr.id, v_resp) resp
      from public.licitacoes l
      left join public.profiles pr on pr.id = l.responsavel_id and pr.ativo
     where l.deleted_at is null and l.data_sessao is not null
       and l.status not in ('GANHA', 'PERDIDA', 'CANCELADA')
       and l.data_sessao < now() + interval '3 days'
  loop
    if r.data_sessao >= now() then
      v_titulo := 'Sessão de licitação ' || to_char(r.data_sessao at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') || ' — ' || coalesce(r.numero, '') || ' — ' || coalesce(r.orgao, '');
      v_desc := 'Confira documentos, proposta e acesso ao portal antes da sessão. ' || coalesce(r.objeto, '') || coalesce(E'\nPortal: ' || r.portal_url, '');
    elsif r.data_sessao < now() - interval '2 days' then
      v_titulo := 'Registrar resultado da licitação ' || coalesce(r.numero, '') || ' — ' || coalesce(r.orgao, '');
      v_desc := 'A sessão foi em ' || to_char(r.data_sessao at time zone 'America/Sao_Paulo', 'DD/MM/YYYY') || ' e a licitação ainda está como ' || r.status || '. Atualize para Ganha, Perdida ou a etapa atual.';
    else
      continue;
    end if;
    continue when exists (select 1 from public.tarefas where deleted_at is null and titulo = v_titulo);
    insert into public.tarefas (responsavel_id, titulo, descricao, prazo, status, prioridade, cliente_id, created_by)
    values (r.resp, v_titulo, v_desc,
            greatest(now() + interval '2 hours', least(r.data_sessao - interval '1 day', now() + interval '1 day')),
            'PENDENTE', 'ALTA', r.cliente_id, r.resp);
    n := n + 1;
  end loop;
  return n;
end $$;

revoke all on function public.pncp_gravar_pagina(jsonb) from public, anon, authenticated;
revoke all on function public.pncp_captura_tick() from public, anon, authenticated;
revoke all on function public.licitacoes_alertas() from public, anon, authenticated;
grant execute on function public.pncp_captura_status() to authenticated;
grant execute on function public.pncp_captura_iniciar() to authenticated;
grant execute on function public.pncp_definir_responsavel(uuid) to authenticated;
grant execute on function public.pncp_relevancia(text) to authenticated;

-- 8) Agendamentos (a função antiga por cidades fica desligada; a captura completa substitui)
do $$
begin
  perform cron.alter_job(jobid, active := false) from cron.job where jobname = 'pncp-opportunities-daily';
  if not exists (select 1 from cron.job where jobname = 'pncp-captura-minuto') then
    perform cron.schedule('pncp-captura-minuto', '* * * * *', 'select public.pncp_captura_tick()');
  end if;
  if not exists (select 1 from cron.job where jobname = 'licitacoes-alertas-diario') then
    perform cron.schedule('licitacoes-alertas-diario', '40 10 * * *', 'select public.licitacoes_alertas()');
  end if;
end $$;
