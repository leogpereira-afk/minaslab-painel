// Grava no CRM a ordem de serviço lida da Ficha de Coleta (PDF do GerenciaLab):
// cliente, contrato (o número do contrato é o número da proposta aceita), OS, amostras e a coleta.
import { supabase } from '../services/supabase'
import type { OsPdf } from './osPdfParse'

type Cliente = { id: string; razao_social: string | null; nome_fantasia: string | null; telefone_principal: string | null; cpf_cnpj_original: string | null }
type Contrato = { id: string; numero_contrato: string | null; proposta_origem_referencia: string | null; status: string | null; cliente_id: string | null }
type Proposta = { id: string; numero_proposta: string; status: string | null; cliente_id: string | null }
type Os = { id: string; numero_os: string; status_os: string | null; contrato_id: string | null; cliente_id: string | null; data_agendamento: string | null; data_recepcao: string | null; observacoes: string | null }
type Coleta = { id: string; status: string | null; ocorrida_em: string | null; ordem_servico_id: string | null }
export type PlanoOs = {
  cliente: Cliente | null
  contrato: Contrato | null
  proposta: Proposta | null
  /** o que acontece com o contrato ao salvar */
  acaoContrato: 'existe' | 'aprovar_proposta' | 'criar' | 'sem_contrato'
  os: Os | null
  amostrasExistentes: Set<string>
  coletor: { id: string; nome: string } | null
  coleta: Coleta | null // coleta agendada/existente que será marcada como coletada
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
const digitos = (s: string) => s.replace(/\D/g, '')
const ABERTAS = ['PRÉ-CADASTRO', 'AGUARDANDO AGENDAMENTO', 'AGENDADA', 'AGUARDANDO INSPEÇÃO']

async function ok<T extends { error: { message: string } | null }>(p: PromiseLike<T>, etapa: string): Promise<T> {
  const r = await p
  if (r.error) throw new Error(`${etapa}: ${r.error.message}`)
  return r
}

export async function planejarImportOs(os: OsPdf): Promise<PlanoOs> {
  // cliente: pelo CNPJ/CPF, senão pela razão social
  let cliente: Cliente | null = null
  const cols = 'id,razao_social,nome_fantasia,telefone_principal,cpf_cnpj_original'
  const doc = digitos(os.cliente.documento)
  if (doc) {
    const { data } = await supabase.from('clientes').select(cols).is('deleted_at', null).eq('cpf_cnpj_normalizado', doc).order('ativo', { ascending: false }).limit(1)
    cliente = (data?.[0] as Cliente) ?? null
  }
  if (!cliente && os.cliente.razaoSocial) {
    const { data } = await supabase.from('clientes').select(cols).is('deleted_at', null).ilike('razao_social', os.cliente.razaoSocial).limit(1)
    cliente = (data?.[0] as Cliente) ?? null
  }

  // contrato = número da proposta aceita
  let contrato: Contrato | null = null, proposta: Proposta | null = null
  let acaoContrato: PlanoOs['acaoContrato'] = 'sem_contrato'
  if (os.contrato) {
    const n = os.contrato
    const { data: p } = await supabase.from('propostas').select('id,numero_proposta,status,cliente_id').is('deleted_at', null).eq('numero_proposta', n).order('created_at', { ascending: false }).limit(1)
    proposta = (p?.[0] as Proposta) ?? null
    const filtros = [`numero_contrato.eq.${n}`, `proposta_origem_referencia.eq.${n}`]
    if (proposta) filtros.push(`proposta_origem_id.eq.${proposta.id}`)
    const { data: c } = await supabase.from('contratos').select('id,numero_contrato,proposta_origem_referencia,status,cliente_id').is('deleted_at', null).or(filtros.join(',')).order('created_at').limit(1)
    contrato = (c?.[0] as Contrato) ?? null
    acaoContrato = contrato ? 'existe' : proposta ? 'aprovar_proposta' : 'criar'
  }

  // OS já cadastrada (planilha do GerenciaLab ou cadastro manual)
  let osExistente: Os | null = null
  if (os.numeroOs) {
    const { data } = await supabase.from('ordens_servico').select('id,numero_os,status_os,contrato_id,cliente_id,data_agendamento,data_recepcao,observacoes').is('deleted_at', null).ilike('numero_os', os.numeroOs).limit(1)
    osExistente = (data?.[0] as Os) ?? null
  }
  const amostrasExistentes = new Set<string>()
  if (osExistente) {
    const { data } = await supabase.from('amostras').select('referencia_amostra').is('deleted_at', null).eq('ordem_servico_id', osExistente.id)
    for (const a of data ?? []) if (a.referencia_amostra) amostrasExistentes.add(a.referencia_amostra)
  }

  // coletor: pelo nome (o GerenciaLab mostra o primeiro nome)
  let coletor: PlanoOs['coletor'] = null
  if (os.coletor) {
    const { data } = await supabase.from('profiles').select('id,nome').eq('ativo', true)
    const alvo = norm(os.coletor).split(' ')
    const achados = (data ?? []).filter(p => { const t = norm(p.nome ?? '').split(' '); return alvo.every(a => t.includes(a)) })
    if (achados.length === 1) coletor = { id: achados[0].id, nome: achados[0].nome ?? os.coletor }
  }

  // coleta: a da própria OS, ou uma agendada para o cliente perto da data da coleta
  let coleta: Coleta | null = null
  if (osExistente) {
    const { data } = await supabase.from('coletas').select('id,status,ocorrida_em,ordem_servico_id').is('deleted_at', null).eq('ordem_servico_id', osExistente.id).order('ocorrida_em', { ascending: false }).limit(1)
    coleta = (data?.[0] as Coleta) ?? null
  }
  if (!coleta && cliente && os.coletaInicio) {
    const t = new Date(os.coletaInicio).getTime()
    const { data } = await supabase.from('coletas').select('id,status,ocorrida_em,ordem_servico_id').is('deleted_at', null).eq('cliente_id', cliente.id).in('status', ['AGENDADA', 'EM COLETA']).is('ordem_servico_id', null)
      .gte('ocorrida_em', new Date(t - 10 * 864e5).toISOString()).lte('ocorrida_em', new Date(t + 3 * 864e5).toISOString()).order('ocorrida_em').limit(5)
    coleta = ((data ?? []) as Coleta[]).sort((a, b) => Math.abs(new Date(a.ocorrida_em ?? 0).getTime() - t) - Math.abs(new Date(b.ocorrida_em ?? 0).getTime() - t))[0] ?? null
  }
  return { cliente, contrato, proposta, acaoContrato, os: osExistente, amostrasExistentes, coletor, coleta }
}

function resumoAmostras(os: OsPdf) {
  return os.amostras.map(a => {
    const labs = Array.from(new Set(a.parametros.map(p => p.laboratorio ?? 'sem índice')))
    return `${a.referencia} (${[a.grupo, a.matriz, a.descricao].filter(Boolean).join(' · ')}): ${a.parametros.length} parâmetro(s) — ${labs.join(', ')}`
  }).join('\n')
}

export async function gravarImportOs(os: OsPdf, plano: PlanoOs, userId: string | null) {
  const resumo: string[] = []
  const agora = () => new Date().toISOString()

  // 1) Cliente
  let clienteId = plano.cliente?.id ?? null
  if (!clienteId) {
    const { data } = await ok(supabase.from('clientes').insert({
      razao_social: os.cliente.razaoSocial, nome_fantasia: os.cliente.razaoSocial, cpf_cnpj_original: os.cliente.documento || null,
      tipo_pessoa: os.cliente.tipo, telefone_principal: os.cliente.telefone || null, origem: 'GerenciaLab', status_comercial: 'CLIENTE ATIVO', created_by: userId,
    }).select('id').single(), 'Cadastro do cliente')
    clienteId = (data as { id: string }).id
    resumo.push(`Cliente ${os.cliente.razaoSocial} cadastrado (complete o cadastro depois).`)
  } else if (!plano.cliente?.telefone_principal && os.cliente.telefone) {
    await ok(supabase.from('clientes').update({ telefone_principal: os.cliente.telefone, updated_by: userId, updated_at: agora() }).eq('id', clienteId), 'Telefone do cliente')
  }

  // 2) Contrato — quando a proposta é aceita ela vira contrato, com o mesmo número
  let contratoId = plano.contrato?.id ?? null
  if (plano.contrato && !plano.contrato.numero_contrato && os.contrato) {
    await ok(supabase.from('contratos').update({ numero_contrato: os.contrato, updated_at: agora() }).eq('id', plano.contrato.id), 'Número do contrato')
  }
  if (!contratoId && os.contrato) {
    if (plano.proposta && plano.proposta.status !== 'APROVADA') {
      await ok(supabase.from('propostas').update({ status: 'APROVADA', data_aceite: (os.coletaInicio ?? agora()).slice(0, 10), updated_by: userId, updated_at: agora() }).eq('id', plano.proposta.id), 'Aprovação da proposta')
      resumo.push(`Proposta ${os.contrato} marcada como aprovada (já tem OS).`)
    }
    const { data } = await supabase.from('contratos').select('id,numero_contrato').is('deleted_at', null).or(`numero_contrato.eq.${os.contrato},proposta_origem_referencia.eq.${os.contrato}`).limit(1)
    if (data?.[0]) {
      contratoId = data[0].id
      if (!data[0].numero_contrato) await ok(supabase.from('contratos').update({ numero_contrato: os.contrato, updated_at: agora() }).eq('id', contratoId), 'Número do contrato')
    } else {
      const { data: novo } = await ok(supabase.from('contratos').insert({
        numero_contrato: os.contrato, proposta_origem_referencia: os.contrato, cliente_id: clienteId, status: 'Ativo', ativo: true,
        data_inicio: (os.coletaInicio ?? agora()).slice(0, 10), source_system: 'CRM',
      }).select('id').single(), 'Cadastro do contrato')
      contratoId = (novo as { id: string }).id
    }
    resumo.push(`Contrato ${os.contrato} ${plano.proposta ? 'gerado a partir da proposta' : 'cadastrado'}.`)
  }

  // 3) Ordem de serviço
  const recebimentos = os.amostras.map(a => a.recebidoEm).filter((x): x is string => !!x).sort()
  const recepcao = recebimentos[0] ?? null
  const obs = [
    `Ficha de coleta importada em ${new Date().toLocaleString('pt-BR')}.`,
    os.coletor && `Coleta: ${os.coletor}${os.transporte ? ` · transporte: ${os.transporte}` : ''}${os.chuva24h ? ` · chuva em 24h: ${os.chuva24h}` : ''}`,
    os.acompanhamento && `Acompanhamento: ${os.acompanhamento}`,
    os.amostras[0]?.recebidoPor && `Recebimento: ${os.amostras[0].recebidoPor}${os.amostras[0].temperatura ? ` · ${os.amostras[0].temperatura}` : ''}`,
    resumoAmostras(os),
  ].filter(Boolean).join('\n')
  let osId = plano.os?.id ?? null
  if (!osId) {
    const { data } = await ok(supabase.from('ordens_servico').insert({
      numero_os: os.numeroOs, cliente_id: clienteId, contrato_id: contratoId, status_os: recepcao ? 'EM ANDAMENTO' : 'AGENDADA',
      data_agendamento: os.coletaInicio, data_recepcao: recepcao, source_system: 'GERENCIALAB', external_id: os.numeroOs, origem_cadastro: 'IMPORTACAO', observacoes: obs,
    }).select('id').single(), 'Cadastro da OS')
    osId = (data as { id: string }).id
    resumo.push(`OS ${os.numeroOs} cadastrada.`)
  } else {
    const o = plano.os!
    const patch: Record<string, unknown> = { updated_at: agora() }
    if (!o.contrato_id && contratoId) patch.contrato_id = contratoId
    if (!o.cliente_id) patch.cliente_id = clienteId
    if (!o.data_agendamento && os.coletaInicio) patch.data_agendamento = os.coletaInicio
    if (!o.data_recepcao && recepcao) patch.data_recepcao = recepcao
    if (recepcao && ABERTAS.includes(o.status_os ?? '')) patch.status_os = 'EM ANDAMENTO'
    if (!(o.observacoes ?? '').includes('Ficha de coleta importada')) patch.observacoes = [o.observacoes, obs].filter(Boolean).join('\n\n')
    await ok(supabase.from('ordens_servico').update(patch).eq('id', osId), 'Atualização da OS')
    resumo.push(`OS ${os.numeroOs} já existia: completei ${Object.keys(patch).length > 1 ? 'contrato, datas e detalhes da coleta' : 'os detalhes'}.`)
  }

  // 4) Amostras (mesma chave da importação por planilha: "OS|AM") e seus parâmetros com o laboratório
  const nomes = Array.from(new Set(os.amostras.flatMap(a => a.parametros.map(p => p.nome))))
  const [{ data: labsDb }, { data: paramsDb }] = await Promise.all([
    supabase.from('laboratorios_parceiros').select('id,nome').is('deleted_at', null),
    nomes.length ? supabase.from('parametros').select('id,nome_canonico').is('deleted_at', null).in('nome_canonico', nomes) : Promise.resolve({ data: [] as { id: string; nome_canonico: string }[] }),
  ])
  const labId = (nome: string | null) => (labsDb ?? []).find(l => norm(l.nome ?? '') === norm(nome ?? ''))?.id ?? null
  const paramId = new Map((paramsDb ?? []).map(p => [norm(p.nome_canonico), p.id]))
  let novas = 0, params = 0
  for (const a of os.amostras) {
    const linha = {
      ordem_servico_id: osId, referencia_amostra: a.referencia, descricao: a.descricao || a.referencia, grupo_snapshot: a.grupo || null,
      servico_snapshot: a.matriz || a.descricao || null, data_entrada: a.recebidoEm ?? a.dataColeta, source_system: 'GERENCIALAB', external_id: `${os.numeroOs}|${a.referencia}`,
    }
    let amostraId: string
    if (plano.amostrasExistentes.has(a.referencia)) {
      const { data } = await ok(supabase.from('amostras').update({ descricao: linha.descricao, grupo_snapshot: linha.grupo_snapshot, servico_snapshot: linha.servico_snapshot, updated_at: agora() })
        .eq('ordem_servico_id', osId).eq('referencia_amostra', a.referencia).is('deleted_at', null).select('id'), `Amostra ${a.referencia}`)
      amostraId = (data as { id: string }[])[0]?.id
    } else {
      const { data } = await ok(supabase.from('amostras').insert(linha).select('id').single(), `Amostra ${a.referencia}`)
      amostraId = (data as { id: string }).id; novas++
    }
    if (!amostraId || !a.parametros.length) continue
    // parâmetros só entram se a amostra ainda não tem nenhum (a planilha do GerenciaLab completa método/unidade depois)
    const { count } = await supabase.from('amostra_parametros').select('id', { count: 'exact', head: true }).eq('amostra_id', amostraId).is('deleted_at', null)
    if (count) continue
    const linhasParam = a.parametros.map(p => ({
      amostra_id: amostraId, parametro_id: paramId.get(norm(p.nome)) ?? null, parametro_rotulo_snapshot: p.nome,
      contexto_tecnico: { grupo: a.grupo || null, servico: linha.servico_snapshot, laboratorio: p.laboratorio },
      tipo_execucao: !p.laboratorio || p.laboratorio === 'MinasLab' ? 'INTERNO' : 'EXTERNO', laboratorio_parceiro_id: labId(p.laboratorio ?? 'MinasLab'),
      source_system: 'PDF_GERENCIALAB', external_id: `${os.numeroOs}|${a.referencia}|${p.nome}|`,
    }))
    await ok(supabase.from('amostra_parametros').insert(linhasParam), `Parâmetros da amostra ${a.referencia}`)
    params += linhasParam.length
  }
  resumo.push(novas ? `${novas} amostra(s) cadastrada(s)${os.amostras.length > novas ? `, ${os.amostras.length - novas} atualizada(s)` : ''}.` : `${os.amostras.length} amostra(s) atualizada(s).`)
  if (params) resumo.push(`${params} parâmetro(s) cadastrado(s) nas amostras, com o laboratório de cada um.`)

  // 5) Coleta: marca a agendada como coletada (atualiza a recorrência) ou registra a coleta
  if (os.coletaInicio) {
    const obsColeta = [`Ficha de coleta ${os.numeroOs}`, os.transporte && `transporte: ${os.transporte}`, os.chuva24h && `chuva 24h: ${os.chuva24h}`].filter(Boolean).join(' · ')
    if (plano.coleta) {
      const patch: Record<string, unknown> = { ordem_servico_id: osId, contrato_id: contratoId, numero_os_referencia: os.numeroOs, updated_at: agora() }
      if (plano.coleta.status !== 'COLETADA') Object.assign(patch, { status: 'COLETADA', ocorrida_em: os.coletaInicio, concluida_em: os.coletaFim ?? os.coletaInicio, concluida_por: userId, coletor_id: plano.coletor?.id ?? undefined })
      await ok(supabase.from('coletas').update(patch).eq('id', plano.coleta.id), 'Atualização da coleta')
      resumo.push(plano.coleta.status === 'COLETADA' ? 'Coleta já registrada: ligada à OS.' : 'Coleta agendada marcada como coletada (recorrência e agenda atualizadas).')
    } else {
      const { error } = await supabase.from('coletas').insert({
        ordem_servico_id: osId, numero_os_referencia: os.numeroOs, cliente_id: clienteId, contrato_id: contratoId, coletor_id: plano.coletor?.id ?? null,
        ocorrida_em: os.coletaInicio, concluida_em: os.coletaFim ?? os.coletaInicio, concluida_por: userId, status: 'COLETADA', observacoes: obsColeta, source_system: 'CRM',
        realizada_pelo_cliente: /cliente/i.test(os.coletor),
      })
      if (error && error.code !== '23505') throw new Error(`Registro da coleta: ${error.message}`)
      resumo.push(error ? 'A coleta desta OS já estava registrada.' : `Coleta registrada${plano.coletor ? ` (${plano.coletor.nome})` : ''}.`)
    }
  }
  return { osId: osId!, resumo }
}
