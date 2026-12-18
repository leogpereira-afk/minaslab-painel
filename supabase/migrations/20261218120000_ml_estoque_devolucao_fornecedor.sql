-- Gestão de Estoque › Pedido de compra: DEVOLUÇÃO / TROCA AO FORNECEDOR (Léo, 18/12/2026).
-- Produto que já passou por pedido, inspeção (IR) e entrada, e deu defeito no uso.
-- Registro DEV NNN/AAAA em `estoque_devolucoes`; o lote devolvido SAI do estoque
-- (movimento "DEVOLUÇÃO AO FORNECEDOR"); o item fica "EM DEVOLUÇÃO". A troca vira um
-- item NOVO do mesmo pedido (PENDENTE, valor 0), que passa pela inspeção e pela
-- entrada de sempre. Formulário impresso: FM-LAB-119. Nada se apaga.

create or replace function public.ml_estoque_devolucao_registrar(p_item_id text, p_lote_id text, p_quantidade numeric, p_dados jsonb, p_usuario text)
returns jsonb language plpgsql set search_path to 'public' as $function$
declare
  v_item jsonb; v_lote jsonb; v_codigo_pc text; v_status text; v_saldo numeric; v_agora timestamptz := now();
  v_usuario text := coalesce(nullif(btrim(p_usuario), ''), 'maquina'); v_d jsonb := coalesce(p_dados, '{}'::jsonb);
  v_ano int := extract(year from (now() at time zone 'America/Sao_Paulo'))::int; v_num int; v_codigo text; v_id text := gen_random_uuid()::text;
  v_pede text := upper(coalesce(nullif(btrim(v_d->>'pedido'), ''), 'TROCA')); v_reg jsonb; v_mov_id text := gen_random_uuid()::text; v_ir jsonb;
begin
  if p_quantidade is null or p_quantidade <= 0 then raise exception 'Informe a quantidade devolvida.'; end if;
  if coalesce(btrim(v_d->>'tipoProblema'), '') = '' then raise exception 'Escolha o tipo de problema.'; end if;
  if length(coalesce(btrim(v_d->>'descricao'), '')) < 5 then raise exception 'Descreva o que aconteceu (mínimo 5 caracteres).'; end if;
  if v_pede not in ('TROCA', 'CRÉDITO', 'REEMBOLSO') then raise exception 'Escolha troca, crédito ou reembolso.'; end if;
  select registro into v_item from ml_registros where colecao = 'estoque_pedidos' and id = p_item_id and not apagado for update;
  if v_item is null then raise exception 'Item do pedido não encontrado.'; end if;
  v_status := upper(coalesce(v_item->>'status', ''));
  if v_status not like 'INTEGR%' then raise exception 'Só dá para devolver item que já entrou no estoque (este item está %).', v_status; end if;
  v_codigo_pc := coalesce(v_item->>'pedidoCodigo', v_item->>'idPedido', p_item_id);
  select registro into v_lote from ml_registros where colecao = 'estoque_lotes' and id = p_lote_id and not apagado for update;
  if v_lote is null then raise exception 'Lote de entrada não encontrado.'; end if;
  if coalesce(v_lote->>'itemPedidoId', '') <> p_item_id and coalesce(v_item->>'loteId', '') <> p_lote_id then
    raise exception 'O lote % não é a entrada deste item do pedido.', p_lote_id;
  end if;
  v_saldo := coalesce(nullif(v_lote->>'totalAtual', '')::numeric, nullif(v_lote->>'qtdAtual', '')::numeric, 0);
  if p_quantidade > v_saldo then raise exception 'O lote % tem só % em estoque; não dá para devolver %.', p_lote_id, v_saldo, p_quantidade; end if;
  perform pg_advisory_xact_lock(hashtext('estoque_devolucoes_codigo'));
  select coalesce(max((regexp_match(registro->>'codigo', '^DEV ([0-9]+)/' || v_ano || '$'))[1]::int), 0) + 1 into v_num
    from ml_registros where colecao = 'estoque_devolucoes';
  v_codigo := 'DEV ' || lpad(v_num::text, 3, '0') || '/' || v_ano;
  select registro into v_ir from ml_registros where colecao = 'estoque_inspecoes' and not apagado and registro->>'itemPedidoId' = p_item_id order by atualizado_em desc limit 1;
  v_reg := jsonb_build_object(
    'id', v_id, 'codigo', v_codigo, 'pedidoCodigo', v_codigo_pc, 'itemId', p_item_id, 'loteId', p_lote_id,
    'produto', v_item->>'produto', 'produtoId', v_item->>'produtoId', 'especificacao', v_item->>'especificacao',
    'fornecedor', v_item->>'fornecedor', 'cnpj', v_item->>'cnpj', 'lote', v_lote->>'lote', 'validade', v_lote->>'validade',
    'fabricante', coalesce(v_lote->>'fabricante', v_ir->>'fabricante'), 'notaFiscal', v_lote->>'notaFiscal', 'irId', v_ir->>'id',
    'quantidade', trim_scale(p_quantidade), 'unidade', coalesce(v_lote->>'unidade', v_item->>'unidade'), 'saldoAntes', v_saldo,
    'tipoProblema', btrim(v_d->>'tipoProblema'), 'descricao', btrim(v_d->>'descricao'),
    'constatadoEm', nullif(btrim(v_d->>'constatadoEm'), ''), 'constatadoPor', coalesce(nullif(btrim(v_d->>'constatadoPor'), ''), v_usuario),
    'osAfetada', coalesce(btrim(v_d->>'osAfetada'), ''), 'pedido', v_pede,
    'contatoFornecedor', coalesce(btrim(v_d->>'contatoFornecedor'), ''), 'protocolo', coalesce(btrim(v_d->>'protocolo'), ''),
    'nfDevolucao', coalesce(btrim(v_d->>'nfDevolucao'), ''), 'evidencias', coalesce(v_d->'evidencias', '[]'::jsonb),
    'status', case when v_pede = 'TROCA' then 'AGUARDANDO TROCA' else 'AGUARDANDO FORNECEDOR' end,
    'movimentoId', v_mov_id, 'registradoPor', v_usuario, 'registradoEm', v_agora,
    'historico', jsonb_build_array(jsonb_build_object('em', v_agora, 'por', v_usuario, 'texto', 'Devolução registrada')),
    'atualizadoPor', v_usuario, 'atualizadoEm', v_agora);
  insert into ml_registros(colecao, id, registro, apagado, atualizado_em) values ('estoque_devolucoes', v_id, v_reg, false, v_agora);
  -- Saída do lote: ninguém usa o produto com defeito por engano.
  v_lote := v_lote || jsonb_build_object('qtdRetirada', coalesce(nullif(v_lote->>'qtdRetirada', '')::numeric, 0) + p_quantidade,
    'totalAtual', trim_scale(v_saldo - p_quantidade), 'qtdAtual', trim_scale(v_saldo - p_quantidade), 'atualizadoPor', v_usuario, 'atualizadoEm', v_agora);
  update ml_registros set registro = v_lote, atualizado_em = v_agora where colecao = 'estoque_lotes' and id = p_lote_id;
  insert into ml_registros(colecao, id, registro, apagado, atualizado_em) values ('estoque_movimentos', v_mov_id, jsonb_build_object(
    'id', v_mov_id, 'loteId', p_lote_id, 'codigoID', coalesce(v_lote->>'codigoID', p_lote_id), 'produto', v_lote->>'produto', 'lote', v_lote->>'lote',
    'unidade', v_lote->>'unidade', 'tipo', 'SAIDA', 'acao', 'DEVOLUÇÃO AO FORNECEDOR', 'quantidade', trim_scale(p_quantidade),
    'saldoAnterior', v_saldo, 'saldoAtual', trim_scale(v_saldo - p_quantidade), 'observacao', v_codigo || ' — ' || btrim(v_d->>'tipoProblema'),
    'responsavel', v_usuario, 'devolucaoId', v_id, 'pedidoCodigo', v_codigo_pc, 'itemPedidoId', p_item_id,
    'criadoEm', v_agora, 'atualizadoPor', v_usuario, 'atualizadoEm', v_agora), false, v_agora);
  v_item := v_item || jsonb_build_object('status', 'EM DEVOLUÇÃO', 'devolucaoId', v_id, 'devolucaoCodigo', v_codigo, 'atualizadoPor', v_usuario, 'atualizadoEm', v_agora);
  update ml_registros set registro = v_item, atualizado_em = v_agora where colecao = 'estoque_pedidos' and id = p_item_id;
  perform ml_estoque_log_compra(v_codigo_pc, p_item_id, v_usuario, v_codigo || ' registrada: devolução de ' || trim_scale(p_quantidade) || ' ' || coalesce(v_lote->>'unidade', '')
    || ' do lote ' || p_lote_id || ' (' || btrim(v_d->>'tipoProblema') || '); pede ' || lower(v_pede) || '. Lote saiu do estoque.', 'EM DEVOLUÇÃO');
  return jsonb_build_object('ok', true, 'devolucao', v_reg, 'item', v_item, 'lote', v_lote);
end $function$;

-- A troca chegou: vira item NOVO do mesmo pedido (PENDENTE, valor 0), que segue IR → entrada.
create or replace function public.ml_estoque_devolucao_receber_troca(p_dev_id text, p_kits numeric, p_usuario text)
returns jsonb language plpgsql set search_path to 'public' as $function$
declare
  v_dev jsonb; v_item jsonb; v_novo jsonb; v_agora timestamptz := now(); v_usuario text := coalesce(nullif(btrim(p_usuario), ''), 'maquina');
  v_pc text; v_prox int; v_id text;
begin
  if p_kits is null or p_kits <= 0 then raise exception 'Informe a quantidade (kits) que veio na troca.'; end if;
  select registro into v_dev from ml_registros where colecao = 'estoque_devolucoes' and id = p_dev_id and not apagado for update;
  if v_dev is null then raise exception 'Devolução não encontrada.'; end if;
  if v_dev->>'status' <> 'AGUARDANDO TROCA' then raise exception 'A devolução % está %; não aguarda troca.', v_dev->>'codigo', v_dev->>'status'; end if;
  v_pc := v_dev->>'pedidoCodigo';
  perform pg_advisory_xact_lock(hashtext('ml_estoque_pedido_seq'));
  select registro into v_item from ml_registros where colecao = 'estoque_pedidos' and id = v_dev->>'itemId' for update;
  select coalesce(max(greatest(coalesce((regexp_match(id, '-item-([0-9]+)$'))[1]::int, 0),
           case when coalesce(registro->>'itemNumero', '') ~ '^[0-9]+$' then (registro->>'itemNumero')::int else 0 end)), 0) + 1
    into v_prox from ml_registros where colecao = 'estoque_pedidos' and (coalesce(registro->>'pedidoCodigo', registro->>'idPedido') = v_pc or id like v_pc || '-item-%');
  v_id := v_pc || '-item-' || lpad(v_prox::text, 2, '0');
  v_novo := (v_item - array['status','dataChegada','dataConclusao','usuarioConclusao','dataStatus','loteId','dataIntegracao','devolucaoId','devolucaoCodigo',
              'cancelamentosParciais','quantidadeOriginal','valorOriginal','motivoCancelamento','observacaoCancelamento','canceladoPor','canceladoEm'])
    || jsonb_build_object('id', v_id, 'itemNumero', v_prox, 'status', 'PENDENTE', 'quantidadeKits', trim_scale(p_kits), 'valor', 0,
       'valorFrete', 0, 'frete', '0.00', 'valorImposto', 0, 'imposto', '0.00', 'observacao', 'Troca da ' || (v_dev->>'codigo') || ' (item ' || (v_dev->>'itemId') || ')',
       'trocaDeItemId', v_dev->>'itemId', 'devolucaoId', p_dev_id, 'devolucaoCodigo', v_dev->>'codigo',
       'dataCriacao', v_agora, 'usuarioCompra', v_usuario, 'atualizadoPor', v_usuario, 'atualizadoEm', v_agora);
  insert into ml_registros(colecao, id, registro, apagado, atualizado_em) values ('estoque_pedidos', v_id, v_novo, false, v_agora);
  update ml_registros set registro = registro || jsonb_build_object('status', 'DEVOLVIDO', 'itemTrocaId', v_id, 'atualizadoPor', v_usuario, 'atualizadoEm', v_agora), atualizado_em = v_agora
   where colecao = 'estoque_pedidos' and id = v_dev->>'itemId';
  v_dev := v_dev || jsonb_build_object('status', 'TROCA EM RECEBIMENTO', 'itemTrocaId', v_id, 'trocaRecebidaEm', v_agora, 'trocaRecebidaPor', v_usuario,
    'historico', coalesce(v_dev->'historico', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('em', v_agora, 'por', v_usuario, 'texto', 'Troca chegou: item ' || v_id || ' para inspeção e entrada')),
    'atualizadoPor', v_usuario, 'atualizadoEm', v_agora);
  update ml_registros set registro = v_dev, atualizado_em = v_agora where colecao = 'estoque_devolucoes' and id = p_dev_id;
  perform ml_estoque_log_compra(v_pc, v_id, v_usuario, (v_dev->>'codigo') || ': troca recebida, item ' || v_id || ' criado (' || trim_scale(p_kits) || ' kit(s), valor 0) para inspeção e entrada. Item ' || (v_dev->>'itemId') || ' DEVOLVIDO.', 'TROCA');
  return jsonb_build_object('ok', true, 'devolucao', v_dev, 'itemTroca', v_novo);
end $function$;

-- Encerrar sem troca (crédito, reembolso, ou o fornecedor recusou).
create or replace function public.ml_estoque_devolucao_encerrar(p_dev_id text, p_resultado text, p_usuario text)
returns jsonb language plpgsql set search_path to 'public' as $function$
declare v_dev jsonb; v_agora timestamptz := now(); v_usuario text := coalesce(nullif(btrim(p_usuario), ''), 'maquina'); v_res text := btrim(coalesce(p_resultado, ''));
begin
  if length(v_res) < 5 then raise exception 'Diga como foi resolvido (mínimo 5 caracteres).'; end if;
  select registro into v_dev from ml_registros where colecao = 'estoque_devolucoes' and id = p_dev_id and not apagado for update;
  if v_dev is null then raise exception 'Devolução não encontrada.'; end if;
  if v_dev->>'status' not in ('AGUARDANDO TROCA', 'AGUARDANDO FORNECEDOR') then raise exception 'A devolução % já está %.', v_dev->>'codigo', v_dev->>'status'; end if;
  v_dev := v_dev || jsonb_build_object('status', 'ENCERRADA', 'resultado', v_res, 'encerradaEm', v_agora, 'encerradaPor', v_usuario,
    'historico', coalesce(v_dev->'historico', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('em', v_agora, 'por', v_usuario, 'texto', 'Encerrada: ' || v_res)),
    'atualizadoPor', v_usuario, 'atualizadoEm', v_agora);
  update ml_registros set registro = v_dev, atualizado_em = v_agora where colecao = 'estoque_devolucoes' and id = p_dev_id;
  update ml_registros set registro = registro || jsonb_build_object('status', 'DEVOLVIDO', 'atualizadoPor', v_usuario, 'atualizadoEm', v_agora), atualizado_em = v_agora
   where colecao = 'estoque_pedidos' and id = v_dev->>'itemId';
  perform ml_estoque_log_compra(v_dev->>'pedidoCodigo', v_dev->>'itemId', v_usuario, (v_dev->>'codigo') || ' encerrada sem troca: ' || v_res, 'DEVOLVIDO');
  return jsonb_build_object('ok', true, 'devolucao', v_dev);
end $function$;

-- Desfazer devolução registrada por engano: o lote volta ao estoque (estorno) e o item a INTEGRADO.
create or replace function public.ml_estoque_devolucao_desfazer(p_dev_id text, p_motivo text, p_usuario text)
returns jsonb language plpgsql set search_path to 'public' as $function$
declare v_dev jsonb; v_lote jsonb; v_agora timestamptz := now(); v_usuario text := coalesce(nullif(btrim(p_usuario), ''), 'maquina');
  v_mot text := btrim(coalesce(p_motivo, '')); v_q numeric; v_saldo numeric; v_mov text := gen_random_uuid()::text;
begin
  if length(v_mot) < 5 then raise exception 'Diga por que está desfazendo (mínimo 5 caracteres).'; end if;
  select registro into v_dev from ml_registros where colecao = 'estoque_devolucoes' and id = p_dev_id and not apagado for update;
  if v_dev is null then raise exception 'Devolução não encontrada.'; end if;
  if v_dev->>'status' not in ('AGUARDANDO TROCA', 'AGUARDANDO FORNECEDOR') then raise exception 'A devolução % está % e não pode mais ser desfeita.', v_dev->>'codigo', v_dev->>'status'; end if;
  select registro into v_lote from ml_registros where colecao = 'estoque_lotes' and id = v_dev->>'loteId' for update;
  v_q := (v_dev->>'quantidade')::numeric;
  v_saldo := coalesce(nullif(v_lote->>'totalAtual', '')::numeric, 0);
  v_lote := v_lote || jsonb_build_object('qtdRetirada', greatest(coalesce(nullif(v_lote->>'qtdRetirada', '')::numeric, 0) - v_q, 0),
    'totalAtual', trim_scale(v_saldo + v_q), 'qtdAtual', trim_scale(v_saldo + v_q), 'atualizadoPor', v_usuario, 'atualizadoEm', v_agora);
  update ml_registros set registro = v_lote, atualizado_em = v_agora where colecao = 'estoque_lotes' and id = v_dev->>'loteId';
  insert into ml_registros(colecao, id, registro, apagado, atualizado_em) values ('estoque_movimentos', v_mov, jsonb_build_object(
    'id', v_mov, 'loteId', v_dev->>'loteId', 'codigoID', v_dev->>'loteId', 'produto', v_lote->>'produto', 'lote', v_lote->>'lote', 'unidade', v_lote->>'unidade',
    'tipo', 'ESTORNO', 'acao', 'ESTORNO DE DEVOLUÇÃO', 'quantidade', v_q, 'saldoAnterior', v_saldo, 'saldoAtual', trim_scale(v_saldo + v_q),
    'observacao', (v_dev->>'codigo') || ' desfeita: ' || v_mot, 'responsavel', v_usuario, 'devolucaoId', p_dev_id,
    'criadoEm', v_agora, 'atualizadoPor', v_usuario, 'atualizadoEm', v_agora), false, v_agora);
  update ml_registros set registro = (registro - 'devolucaoId' - 'devolucaoCodigo') || jsonb_build_object('status', 'INTEGRADO', 'atualizadoPor', v_usuario, 'atualizadoEm', v_agora), atualizado_em = v_agora
   where colecao = 'estoque_pedidos' and id = v_dev->>'itemId';
  v_dev := v_dev || jsonb_build_object('status', 'DESFEITA', 'desfeitaEm', v_agora, 'desfeitaPor', v_usuario, 'motivoDesfazer', v_mot,
    'historico', coalesce(v_dev->'historico', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('em', v_agora, 'por', v_usuario, 'texto', 'Desfeita: ' || v_mot)),
    'atualizadoPor', v_usuario, 'atualizadoEm', v_agora);
  update ml_registros set registro = v_dev, atualizado_em = v_agora where colecao = 'estoque_devolucoes' and id = p_dev_id;
  perform ml_estoque_log_compra(v_dev->>'pedidoCodigo', v_dev->>'itemId', v_usuario, (v_dev->>'codigo') || ' desfeita: ' || v_mot || '. Lote ' || (v_dev->>'loteId') || ' voltou ao estoque (+' || v_q || ').', 'DEVOLUÇÃO DESFEITA');
  return jsonb_build_object('ok', true, 'devolucao', v_dev);
end $function$;

-- Guarda o número da NC aberta junto com a devolução.
create or replace function public.ml_estoque_devolucao_nc(p_dev_id text, p_nc_id text, p_nc_codigo text, p_usuario text)
returns void language sql set search_path to 'public' as $function$
  update ml_registros set registro = registro || jsonb_build_object('ncId', p_nc_id, 'ncCodigo', p_nc_codigo,
    'historico', coalesce(registro->'historico', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('em', now(), 'por', p_usuario, 'texto', 'Não conformidade ' || p_nc_codigo || ' aberta'))), atualizado_em = now()
   where colecao = 'estoque_devolucoes' and id = p_dev_id;
$function$;

do $$ declare f text; begin
  foreach f in array array['ml_estoque_devolucao_registrar(text, text, numeric, jsonb, text)','ml_estoque_devolucao_receber_troca(text, numeric, text)',
    'ml_estoque_devolucao_encerrar(text, text, text)','ml_estoque_devolucao_desfazer(text, text, text)','ml_estoque_devolucao_nc(text, text, text, text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
