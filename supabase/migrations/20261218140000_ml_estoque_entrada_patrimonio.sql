-- Pedido de compra: "Dar entrada" no ESTOQUE ou no PATRIMÔNIO (Léo, 18/12/2026).
-- 1) A inspeção (IR) aceita EQUIPAMENTO / BEM: número de série no lugar do lote,
--    validade "não se aplica". Insumo segue exigindo lote e validade.
-- 2) Item inspecionado (CONCLUÍDO) pode virar bem(ns) do Patrimônio (um por unidade):
--    a tela cadastra os bens no ml-patrimonio e esta função liga o item a eles.

create or replace function public.ml_estoque_ir_normalizar(p_ir jsonb)
returns jsonb language plpgsql immutable as $function$
declare v jsonb := coalesce(p_ir, '{}'::jsonb);
begin
  if upper(coalesce(v->>'tipoItem', '')) = 'EQUIPAMENTO' then
    if coalesce(btrim(v->>'dataRecebimento'), '') = '' or coalesce(btrim(v->>'fabricante'), '') = '' or coalesce(btrim(v->>'numeroSerie'), '') = '' then
      raise exception 'Data de recebimento, fabricante e número de série são obrigatórios para equipamento.';
    end if;
    return v || jsonb_build_object('tipoItem', 'EQUIPAMENTO', 'numeroSerie', upper(btrim(v->>'numeroSerie')), 'modelo', btrim(coalesce(v->>'modelo', '')),
      'lote', upper(btrim(v->>'numeroSerie')), 'validade', coalesce(nullif(btrim(v->>'validade'), ''), ''));
  end if;
  if coalesce(btrim(v->>'dataRecebimento'), '') = '' or coalesce(btrim(v->>'fabricante'), '') = '' or coalesce(btrim(v->>'lote'), '') = '' or coalesce(btrim(v->>'validade'), '') = '' then
    raise exception 'Data de recebimento, fabricante, lote e validade são obrigatórios.';
  end if;
  return v || jsonb_build_object('tipoItem', 'INSUMO');
end $function$;

create or replace function public.ml_estoque_inspecao_registrar(p_ir jsonb, p_item_id text, p_data_chegada text DEFAULT NULL::text, p_usuario text DEFAULT 'maquina'::text)
returns jsonb language plpgsql set search_path to 'public' as $function$
declare
  v_ir jsonb; v_item jsonb; v_status text; v_codigo text; v_agora timestamptz:=now();
  v_usuario text:=coalesce(nullif(p_usuario,''),'maquina'); v_num integer; v_idir text; v_nota integer:=0; v_n text; v_parecer text; i integer;
begin
  select registro into v_item from public.ml_registros where colecao='estoque_pedidos' and id=p_item_id and not apagado for update;
  if v_item is null then raise exception 'Item do pedido não encontrado.'; end if;
  v_codigo:=coalesce(v_item->>'pedidoCodigo',v_item->>'idPedido',p_item_id);
  v_status:=upper(trim(coalesce(v_item->>'status','PENDENTE')));
  if v_status not in ('PENDENTE','AUTORIZADO') then raise exception 'O item está % e não pode receber nova inspeção.',v_status; end if;
  if exists(select 1 from public.ml_registros where colecao='estoque_inspecoes' and not apagado and registro->>'itemPedidoId'=p_item_id) then
    raise exception 'Este item do pedido já possui inspeção registrada.';
  end if;
  v_ir:=public.ml_estoque_ir_normalizar(p_ir);
  for i in 1..5 loop
    v_n:=v_ir->>('c'||i);
    if v_n is null or v_n !~ '^[0-3]$' then raise exception 'As cinco notas da inspeção devem ser inteiros de 0 a 3.'; end if;
    v_nota:=v_nota+v_n::integer;
  end loop;
  v_parecer:=case when v_nota<=7 then 'RUIM' when v_nota<=10 then 'BOM' else 'ÓTIMO' end;
  perform pg_advisory_xact_lock(hashtext('estoque_inspecoes_codigo_ir'));
  select coalesce(max(greatest(
           coalesce(nullif(regexp_replace(id,'\D','','g'),'')::integer,0),
           coalesce(nullif(regexp_replace(coalesce(registro->>'idIr',''),'\D','','g'),'')::integer,0),
           coalesce(nullif(regexp_replace(coalesce(registro->>'idIrOrigem',''),'\D','','g'),'')::integer,0))),0)+1
    into v_num from public.ml_registros where colecao='estoque_inspecoes';
  v_idir:='IR'||v_num::text;
  v_ir:=v_ir||jsonb_build_object('id',v_idir,'idIr',v_idir,'idPedido',v_codigo,'itemPedidoId',p_item_id,
        'produto',v_item->>'produto','fornecedor',v_item->>'fornecedor',
        'fabricante',upper(btrim(v_ir->>'fabricante')),'lote',upper(btrim(v_ir->>'lote')),
        'notaFinal',v_nota,'parecer',v_parecer,'statusQualidade',v_parecer,
        'operador',v_usuario,'atualizadoPor',v_usuario,'atualizadoEm',v_agora,'origem','GESTAO_ESTOQUE');
  insert into public.ml_registros(colecao,id,registro,apagado,atualizado_em) values('estoque_inspecoes',v_idir,v_ir,false,v_agora);
  v_item:=v_item||jsonb_build_object('status','CONCLUÍDO','atualizadoPor',v_usuario,'atualizadoEm',v_agora,
        'dataChegada',coalesce(nullif(p_data_chegada,''),nullif(v_ir->>'dataRecebimento',''),public.ml_estoque_hoje_br()::text),
        'dataConclusao',v_agora,'usuarioConclusao',v_usuario,'tipoItem',v_ir->>'tipoItem');
  update public.ml_registros set registro=v_item,atualizado_em=v_agora where colecao='estoque_pedidos' and id=p_item_id;
  perform public.ml_estoque_log_compra(v_codigo,p_item_id,v_usuario,'Inspeção '||v_idir||' emitida ('||v_nota||'/15 '||v_parecer||')'
    ||case when v_ir->>'tipoItem'='EQUIPAMENTO' then ' — equipamento, série '||(v_ir->>'numeroSerie') else '' end||'; item '||p_item_id||' CONCLUÍDO','CONCLUÍDO');
  return jsonb_build_object('ok',true,'inspecao',v_ir,'item',v_item);
end $function$;

create or replace function public.ml_estoque_inspecao_editar(p_id text, p_ir jsonb, p_usuario text DEFAULT 'maquina'::text)
returns jsonb language plpgsql set search_path to 'public' as $function$
declare
  v_agora timestamptz := now(); v_usuario text := coalesce(nullif(btrim(p_usuario), ''), 'maquina');
  v_ir jsonb; v_atual jsonb; v_novo jsonb; v_nota integer := 0; v_n text; v_parecer text; i integer; v_notas boolean := false;
begin
  select registro into v_atual from public.ml_registros where colecao = 'estoque_inspecoes' and id = p_id and not apagado for update;
  if v_atual is null then raise exception 'Inspeção não encontrada'; end if;
  -- Sem tipoItem na edição, vale o da inspeção como foi emitida.
  v_ir := coalesce(p_ir, '{}'::jsonb);
  if not (v_ir ? 'tipoItem') and v_atual ? 'tipoItem' then v_ir := v_ir || jsonb_build_object('tipoItem', v_atual->>'tipoItem'); end if;
  if upper(coalesce(v_ir->>'tipoItem','')) = 'EQUIPAMENTO' and coalesce(btrim(v_ir->>'numeroSerie'),'') = '' then
    v_ir := v_ir || jsonb_build_object('numeroSerie', coalesce(nullif(v_atual->>'numeroSerie',''), v_ir->>'lote', v_atual->>'lote'));
  end if;
  v_ir := public.ml_estoque_ir_normalizar(v_ir);
  v_novo := v_atual || jsonb_build_object(
    'dataRecebimento', btrim(v_ir->>'dataRecebimento'), 'fabricante', upper(btrim(v_ir->>'fabricante')),
    'lote', upper(btrim(v_ir->>'lote')), 'validade', btrim(coalesce(v_ir->>'validade','')),
    'tipoItem', v_ir->>'tipoItem', 'numeroSerie', coalesce(v_ir->>'numeroSerie', ''), 'modelo', coalesce(v_ir->>'modelo', v_atual->>'modelo', ''),
    'notaFiscal', upper(btrim(coalesce(v_ir->>'notaFiscal', v_atual->>'notaFiscal', ''))),
    'observacoes', coalesce(v_ir->>'observacoes', v_atual->>'observacoes', ''));
  v_notas := v_ir ? 'c1' and v_ir ? 'c2' and v_ir ? 'c3' and v_ir ? 'c4' and v_ir ? 'c5';
  if v_notas then
    for i in 1..5 loop
      v_n := v_ir->>('c' || i);
      if v_n is null or v_n !~ '^[0-3]$' then raise exception 'As cinco notas da inspeção devem ser inteiros de 0 a 3.'; end if;
      v_nota := v_nota + v_n::integer;
      v_novo := v_novo || jsonb_build_object('c' || i, v_n::integer);
    end loop;
    v_parecer := case when v_nota <= 7 then 'RUIM' when v_nota <= 10 then 'BOM' else 'ÓTIMO' end;
    v_novo := v_novo || jsonb_build_object('notaFinal', v_nota, 'parecer', v_parecer, 'statusQualidade', v_parecer);
  end if;
  v_novo := v_novo || jsonb_build_object('editadoPor', v_usuario, 'editadoEm', v_agora, 'atualizadoPor', v_usuario, 'atualizadoEm', v_agora);
  update public.ml_registros set registro = v_novo, atualizado_em = v_agora where colecao = 'estoque_inspecoes' and id = p_id;
  perform public.ml_estoque_log_compra(coalesce(v_atual->>'idPedido', ''), coalesce(v_atual->>'itemPedidoId', ''), v_usuario,
    'Inspeção ' || p_id || ' editada por ' || v_usuario, 'INSPEÇÃO EDITADA');
  return jsonb_build_object('ok', true, 'inspecao', v_novo);
end $function$;

-- Liga o item inspecionado aos bens cadastrados no Patrimônio (um por unidade).
create or replace function public.ml_estoque_pedido_integrar_patrimonio(p_item_id text, p_bens text[], p_usuario text)
returns jsonb language plpgsql set search_path to 'public' as $function$
declare v_item jsonb; v_codigo text; v_agora timestamptz := now(); v_usuario text := coalesce(nullif(btrim(p_usuario), ''), 'maquina');
  v_bens jsonb; v_qtd int;
begin
  if p_bens is null or cardinality(p_bens) = 0 then raise exception 'Nenhum bem informado.'; end if;
  select registro into v_item from ml_registros where colecao = 'estoque_pedidos' and id = p_item_id and not apagado for update;
  if v_item is null then raise exception 'Item do pedido não encontrado.'; end if;
  if upper(coalesce(v_item->>'status','')) not like 'CONCLU%' then
    raise exception 'O item % está % e não pode dar entrada. Só item CONCLUÍDO (inspeção emitida).', p_item_id, coalesce(v_item->>'status','PENDENTE');
  end if;
  if exists(select 1 from ml_registros where colecao = 'estoque_lotes' and not apagado and registro->>'itemPedidoId' = p_item_id) then
    raise exception 'Este item já tem entrada no estoque.';
  end if;
  select jsonb_agg(jsonb_build_object('id', id, 'codigo', dados->>'codigo', 'nome', dados->>'nomeGenerico') order by dados->>'codigo'), count(*)
    into v_bens, v_qtd from ml_patrimonio where tipo = 'bem' and not apagado and id = any(p_bens);
  if coalesce(v_qtd, 0) <> cardinality(p_bens) then raise exception 'Algum bem não foi encontrado no Patrimônio.'; end if;
  v_codigo := coalesce(v_item->>'pedidoCodigo', v_item->>'idPedido', p_item_id);
  v_item := v_item || jsonb_build_object('status', 'INTEGRADO', 'destinoEntrada', 'PATRIMONIO', 'bensPatrimonio', v_bens,
    'dataIntegracao', v_agora, 'atualizadoPor', v_usuario, 'atualizadoEm', v_agora);
  update ml_registros set registro = v_item, atualizado_em = v_agora where colecao = 'estoque_pedidos' and id = p_item_id;
  perform ml_estoque_log_compra(v_codigo, p_item_id, v_usuario, 'Entrada no Patrimônio: ' || (select string_agg(coalesce(b->>'codigo', b->>'id'), ', ') from jsonb_array_elements(v_bens) b)
    || '; item ' || p_item_id || ' INTEGRADO', 'INTEGRADO');
  return jsonb_build_object('ok', true, 'item', v_item);
end $function$;

revoke all on function public.ml_estoque_pedido_integrar_patrimonio(text, text[], text) from public, anon, authenticated;
grant execute on function public.ml_estoque_pedido_integrar_patrimonio(text, text[], text) to service_role;
revoke all on function public.ml_estoque_ir_normalizar(jsonb) from public, anon, authenticated;
grant execute on function public.ml_estoque_ir_normalizar(jsonb) to service_role;
