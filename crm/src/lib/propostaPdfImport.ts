// Grava no CRM a proposta lida do PDF do GerenciaLab: cliente (cria ou completa), contatos,
// proposta (cria ou atualiza pela numeração), itens com parâmetros, grupos, laboratórios e revisão.
import { supabase } from '../services/supabase'
import type { ContatoPdf, PropostaPdf } from './propostaPdfParse'

type Cliente = { id: string; razao_social: string | null; nome_fantasia: string | null; cpf_cnpj_original: string | null; telefone_principal: string | null; email_principal: string | null; responsavel_comercial_id: string | null }
type Proposta = { id: string; numero_proposta: string; status: string | null; valor: number | null; cliente_id: string | null; data_envio: string | null; observacoes: string | null }
export type ContatoPlano = ContatoPdf & { papeis: string[]; existente: boolean }
export type PlanoImport = {
  cliente: Cliente | null
  clienteTemEndereco: boolean
  contatos: ContatoPlano[]
  proposta: Proposta | null
  revisaoMaisNova: number | null
  comercial: { id: string; nome: string } | null
  labs: { id: string; nome: string }[]
  labsFaltando: string[]
  grupos: { id: string; nome: string }[]
  gruposFaltando: string[]
  /** atendimentos (leads) do mesmo telefone/e-mail ainda sem cliente, que serão vinculados */
  leads: LeadVinculo[]
}
export type LeadVinculo = { id: string; nome: string | null; telefone_whatsapp: string | null; email_contato: string | null; status: string | null; email: string | null }

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
const digitos = (s: string) => s.replace(/\D/g, '')
// Telefone comparável: DDD + 8 últimos dígitos (aceita com/sem +55 e com/sem o 9 da frente)
function chaveFone(s: string | null | undefined) {
  let d = digitos(s ?? '')
  if (d.length >= 12 && d.startsWith('55')) d = d.slice(2)
  if (d.length < 10) return ''
  return d.slice(0, 2) + d.slice(-8)
}

// Atendimentos que vieram do mesmo telefone ou e-mail e ainda não estão ligados a um cliente
async function buscarLeads(pdf: PropostaPdf, clienteId: string | null): Promise<LeadVinculo[]> {
  // Com solicitante (consultoria/contador) o telefone e o e-mail são dele, que atende várias empresas:
  // a empresa de cada atendimento é escolhida em Atendimentos.
  if (pdf.solicitante) return []
  let fone = chaveFone(pdf.cliente.telefone)
  // Telefone de contador/consultor/síndico costuma atender vários clientes: se o número já é de outro cliente, não liga pelo telefone
  if (fone) {
    const fim = fone.slice(-8)
    const [ct, cl] = await Promise.all([
      supabase.from('contatos').select('cliente_id,whatsapp,telefone').is('deleted_at', null).or(`whatsapp.ilike.%${fim},telefone.ilike.%${fim}`).limit(50),
      supabase.from('clientes').select('id,telefone_principal').is('deleted_at', null).ilike('telefone_principal', `%${fim}`).limit(50),
    ])
    const outros = new Set([
      ...((ct.data ?? []) as { cliente_id: string | null; whatsapp: string | null; telefone: string | null }[]).filter(c => chaveFone(c.whatsapp) === fone || chaveFone(c.telefone) === fone).map(c => c.cliente_id),
      ...((cl.data ?? []) as { id: string; telefone_principal: string | null }[]).filter(c => chaveFone(c.telefone_principal) === fone).map(c => c.id),
    ].filter(id => id && id !== clienteId))
    if (outros.size) fone = ''
  }
  const emails = [...new Set(pdf.contatos.map(c => c.email).filter(Boolean))]
  const filtros = [...(fone ? [`telefone_whatsapp.ilike.%${fone.slice(-8)}`] : []), ...emails.map(e => `email_contato.ilike.${e}`)]
  if (!filtros.length) return []
  const { data } = await supabase.from('leads').select('id,nome,telefone_whatsapp,email_contato,status').is('deleted_at', null).is('cliente_convertido_id', null).or(filtros.join(',')).limit(50)
  return ((data ?? []) as Omit<LeadVinculo, 'email'>[])
    .map(l => ({ ...l, email: l.email_contato && emails.includes(l.email_contato.toLowerCase()) ? l.email_contato.toLowerCase() : null }))
    .filter(l => l.email || (fone && chaveFone(l.telefone_whatsapp) === fone))
}

const PAPEL: Record<string, string> = { Principal: 'Solicitante', 'Nota Fiscal': 'Nota fiscal', Resultado: 'Resultado' }

export async function planejarImport(pdf: PropostaPdf): Promise<PlanoImport> {
  const doc = digitos(pdf.cliente.documento)
  // Cliente: pelo CNPJ/CPF; sem documento, pela razão social
  let cliente: Cliente | null = null
  const cols = 'id,razao_social,nome_fantasia,cpf_cnpj_original,telefone_principal,email_principal,responsavel_comercial_id'
  if (doc.length >= 11) {
    const { data } = await supabase.from('clientes').select(cols).is('deleted_at', null).eq('cpf_cnpj_normalizado', doc).order('ativo', { ascending: false }).limit(1)
    cliente = (data?.[0] as Cliente | undefined) ?? null
  }
  if (!cliente && pdf.cliente.razaoSocial) {
    const { data } = await supabase.from('clientes').select(cols).is('deleted_at', null).ilike('razao_social', pdf.cliente.razaoSocial).limit(1)
    cliente = (data?.[0] as Cliente | undefined) ?? null
  }

  const [contatosRes, enderecosRes, propostaRes, profilesRes, labsRes, gruposRes] = await Promise.all([
    cliente ? supabase.from('contato_empresas').select('contatos!inner(email,nome,deleted_at)').eq('cliente_id', cliente.id).then(r => ({ data: ((r.data ?? []) as unknown as { contatos: { email: string | null; nome: string | null; deleted_at: string | null } }[]).map(x => x.contatos).filter(c => !c.deleted_at) })) : Promise.resolve({ data: [] as { email: string | null; nome: string | null }[] }),
    cliente ? supabase.from('enderecos').select('id', { count: 'exact', head: true }).eq('cliente_id', cliente.id).is('deleted_at', null) : Promise.resolve({ count: 0 }),
    pdf.numero ? supabase.from('propostas').select('id,numero_proposta,status,valor,cliente_id,data_envio,observacoes').is('deleted_at', null).eq('numero_proposta', pdf.numero).order('created_at').limit(1) : Promise.resolve({ data: [] as Proposta[] }),
    supabase.from('profiles').select('id,nome').eq('ativo', true),
    supabase.from('laboratorios_parceiros').select('id,nome').is('deleted_at', null).eq('ativo', true),
    supabase.from('grupos').select('id,nome').is('deleted_at', null).eq('ativo', true),
  ])

  const existentes = (contatosRes.data ?? []) as { email: string | null; nome: string | null }[]
  const emails = new Set(existentes.map(c => (c.email ?? '').toLowerCase()).filter(Boolean))
  const nomes = new Set(existentes.map(c => norm(c.nome ?? '')).filter(Boolean))
  // um contato por e-mail, juntando os papéis (solicitante, nota fiscal, resultado)
  const porEmail = new Map<string, ContatoPlano>()
  for (const c of pdf.contatos) {
    const key = c.email || norm(c.nome)
    const atual = porEmail.get(key)
    if (atual) { if (!atual.papeis.includes(c.papel)) atual.papeis.push(c.papel) } else porEmail.set(key, { ...c, papeis: [c.papel], existente: c.email ? emails.has(c.email) : nomes.has(norm(c.nome)) })
  }

  const proposta = ((propostaRes.data ?? []) as Proposta[])[0] ?? null
  const leads = await buscarLeads(pdf, cliente?.id ?? null)
  let revisaoMaisNova: number | null = null
  if (proposta) {
    const { data } = await supabase.from('proposta_revisoes').select('versao').eq('proposta_id', proposta.id).order('versao', { ascending: false }).limit(1)
    const v = (data?.[0] as { versao: number } | undefined)?.versao
    if (v != null && v > pdf.revisao) revisaoMaisNova = v
  }

  // Comercial: o perfil cujo nome tem todas as palavras contidas no nome do PDF ("Thayna Cardoso" ⊂ "Thayna Lopes Cardoso")
  const alvo = norm(pdf.comercial).split(' ')
  const comercial = ((profilesRes.data ?? []) as { id: string; nome: string }[])
    .filter(p => p.nome && norm(p.nome).split(' ').every(w => alvo.includes(w)))
    .sort((a, b) => b.nome.length - a.nome.length)[0] ?? null

  const labsDb = (labsRes.data ?? []) as { id: string; nome: string }[]
  const nomesLabs = [...new Set(pdf.pontos.flatMap(p => p.parametros.map(x => x.laboratorio)).filter((x): x is string => !!x))]
  const labs: { id: string; nome: string }[] = []
  const labsFaltando: string[] = []
  for (const n of nomesLabs) { const l = labsDb.find(x => norm(x.nome) === norm(n)); if (l) labs.push(l); else labsFaltando.push(n) }

  const gruposDb = (gruposRes.data ?? []) as { id: string; nome: string }[]
  const nomesGrupos = [...new Set(pdf.pontos.map(p => p.grupo).filter(Boolean))]
  const grupos: { id: string; nome: string }[] = []
  const gruposFaltando: string[] = []
  for (const n of nomesGrupos) { const g = gruposDb.find(x => norm(x.nome) === norm(n)); if (g) grupos.push(g); else gruposFaltando.push(n) }

  return {
    cliente, clienteTemEndereco: ((enderecosRes as { count: number | null }).count ?? 0) > 0,
    contatos: [...porEmail.values()], proposta, revisaoMaisNova, comercial, labs, labsFaltando, grupos, gruposFaltando, leads,
  }
}

function periodicidade(pdf: PropostaPdf) {
  const p = norm(pdf.pontos[0]?.periodo ?? '')
  if (!p) return null
  if (p.startsWith('unic')) return 'ÚNICO'
  if (p.includes('demanda')) return 'SOB DEMANDA'
  return pdf.pontos[0].periodo.toUpperCase()
}
function logistica(pdf: PropostaPdf) {
  const r = norm(pdf.responsavelColeta)
  if (r.includes('minaslab')) return 'COLETA MINASLAB'
  if (r.includes('cliente')) return 'ENTREGA/ENVIO PELO CLIENTE'
  return null
}
const dataBRT = (d: string | null) => (d ? `${d}T00:00:00-03:00` : null)

async function ok<T extends { error: { message: string } | null }>(p: PromiseLike<T>, etapa: string): Promise<T> {
  const r = await p
  if (r.error) throw new Error(`${etapa}: ${r.error.message}`)
  return r
}

export async function gravarImport(pdf: PropostaPdf, plano: PlanoImport, userId: string | null) {
  const resumo: string[] = []
  const agora = () => new Date().toISOString()
  const principal = plano.contatos.find(c => c.papeis.includes('Principal')) ?? plano.contatos[0]
  const comercialId = plano.comercial?.id ?? userId

  // 1) Cliente
  let clienteId = plano.cliente?.id ?? null
  if (!clienteId) {
    const { data } = await ok(supabase.from('clientes').insert({
      razao_social: pdf.cliente.razaoSocial, nome_fantasia: pdf.cliente.razaoSocial,
      cpf_cnpj_original: pdf.cliente.documento || null, tipo_pessoa: pdf.cliente.tipo,
      telefone_principal: pdf.cliente.telefone || null, email_principal: pdf.solicitante ? null : principal?.email || null,
      origem: 'GerenciaLab', status_comercial: 'PROSPECT', responsavel_comercial_id: comercialId, created_by: userId,
    }).select('id').single(), 'Cadastro do cliente')
    clienteId = (data as { id: string }).id
    resumo.push(`Cliente ${pdf.cliente.razaoSocial} cadastrado.`)
  } else {
    const c = plano.cliente!
    const patch: Record<string, unknown> = {}
    if (!c.telefone_principal && pdf.cliente.telefone) patch.telefone_principal = pdf.cliente.telefone
    if (!c.email_principal && principal?.email && !pdf.solicitante) patch.email_principal = principal.email
    if (!c.cpf_cnpj_original && pdf.cliente.documento) patch.cpf_cnpj_original = pdf.cliente.documento
    if (Object.keys(patch).length) {
      await ok(supabase.from('clientes').update({ ...patch, updated_by: userId, updated_at: agora() }).eq('id', clienteId), 'Atualização do cliente')
      resumo.push('Cliente já existia: completei telefone/e-mail que estavam em branco.')
    } else resumo.push('Cliente já existia no CRM.')
  }
  if (!plano.clienteTemEndereco && pdf.cliente.endereco) {
    const e = pdf.cliente.endereco
    await ok(supabase.from('enderecos').insert({ cliente_id: clienteId, logradouro: e.logradouro || null, numero: e.numero || null, complemento: e.complemento || null, bairro: e.bairro || null, cidade: e.cidade || null, uf: e.uf || null, cep: e.cep || null, tipo_contexto: 'PRINCIPAL', nome_unidade: pdf.cliente.unidade || null, created_by: userId }), 'Endereço do cliente')
    resumo.push('Endereço do cliente cadastrado.')
  }

  // 2) Contatos
  let solicitanteId: string | null = null
  const contatoPorEmail = new Map<string, string>()
  for (const c of plano.contatos) {
    if (!c.nome) continue
    const papel = c.papeis.map(p => PAPEL[p] ?? p).join(' / ')
    // sem e-mail, o contato é achado pelo telefone (no caso do próprio cliente pessoa física, o telefone do cadastro)
    // com solicitante, o telefone do bloco do solicitante é o dessa pessoa: acha o mesmo contato já usado em outras empresas
    const telefone = pdf.solicitante ? pdf.solicitante.telefone || null : !c.email && (pdf.cliente.tipo === 'PF' || norm(c.nome) === norm(pdf.cliente.razaoSocial)) ? pdf.cliente.telefone || null : null
    const { data } = await ok(supabase.rpc('crm_link_or_create_contact', { p_cliente_id: clienteId, p_nome: c.nome, p_telefone: telefone, p_email: c.email || null, p_funcao_papel: papel, p_principal: c === principal }), `Contato ${c.nome}`)
    if (c === principal) solicitanteId = data as string
    if (c.email) contatoPorEmail.set(c.email, data as string)
    if (!c.existente) resumo.push(`Contato ${c.nome} (${papel}) cadastrado.`)
  }

  // Atendimentos do mesmo telefone/e-mail passam a aparecer ligados ao cliente e ao contato
  let vinculados = 0
  for (const l of plano.leads) {
    const contatoId = (l.email && contatoPorEmail.get(l.email)) || solicitanteId
    const nome = l.nome || (l.email ? plano.contatos.find(c => c.email === l.email)?.nome : principal?.nome) || null
    const { data } = await supabase.from('leads').update({ cliente_convertido_id: clienteId, contato_convertido_id: contatoId, nome, updated_by: userId, updated_at: agora() }).eq('id', l.id).is('cliente_convertido_id', null).select('id')
    vinculados += data?.length ?? 0
  }
  if (vinculados) resumo.push(`${vinculados} atendimento(s) do mesmo telefone/e-mail ligado(s) ao cliente.`)

  // 3) Proposta (mesma numeração do GerenciaLab, sem o ".revisão")
  const sol = pdf.solicitante
  const nomeSolicitante = principal?.nome ? (sol ? `${principal.nome} (${sol.razaoSocial})` : principal.nome) : sol?.razaoSocial || null
  const obs = `${sol ? `Solicitante: ${sol.razaoSocial}${sol.documento ? ` (${sol.documento})` : ''}. ` : ''}Pagamento: ${pdf.pagamento || '—'}. Coleta: ${pdf.responsavelColeta || '—'}. Importada do PDF do GerenciaLab (revisão ${pdf.revisao}).`
  const comum = {
    cliente_id: clienteId, valor: pdf.total, validade: pdf.validade, responsavel_comercial_id: comercialId,
    periodicidade_proposta: periodicidade(pdf), logistica_coleta: logistica(pdf),
    solicitante_contato_id: solicitanteId, solicitante_snapshot_nome: nomeSolicitante, solicitante_snapshot_email: principal?.email || null, solicitante_snapshot_telefone: sol?.telefone || null,
    updated_by: userId, updated_at: agora(),
  }
  let propostaId: string
  if (plano.proposta) {
    const p = plano.proposta
    const patch: Record<string, unknown> = { ...comum }
    if (!p.data_envio) patch.data_envio = dataBRT(pdf.dataProposta)
    if (!p.status || p.status === 'RASCUNHO') patch.status = 'ENVIADA'
    const { data } = await ok(supabase.from('propostas').update(patch).eq('id', p.id).select('id'), 'Atualização da proposta')
    if (!data?.length) throw new Error('A proposta não foi atualizada: seu usuário não tem permissão para editar propostas.')
    propostaId = p.id
    resumo.push(`Proposta ${pdf.numero} atualizada (revisão ${pdf.revisao}); status mantido em ${p.status === 'RASCUNHO' || !p.status ? 'ENVIADA' : p.status}.`)
  } else {
    const { data } = await ok(supabase.from('propostas').insert({
      ...comum, numero_proposta: pdf.numero, status: 'ENVIADA', data_envio: dataBRT(pdf.dataProposta),
      observacoes: obs, source_system: 'CRM', created_by: userId,
    }).select('id').single(), 'Cadastro da proposta')
    propostaId = (data as { id: string }).id
    resumo.push(`Proposta ${pdf.numero} cadastrada como Enviada.`)
  }

  // 4) Itens: substitui os anteriores (ficam marcados como excluídos)
  await ok(supabase.from('itens_proposta').update({ deleted_at: agora(), deleted_by: userId }).eq('proposta_id', propostaId).is('deleted_at', null), 'Itens anteriores')
  let ordem = 0
  const itens = [
    ...pdf.pontos.map(p => ({
      proposta_id: propostaId, ordem: ++ordem, created_by: userId,
      descricao: [p.grupo, p.ponto, p.matriz && `(${p.matriz})`].filter(Boolean).join(' – ').replace(' – (', ' ('),
      quantidade: p.quantidade, valor_unitario: p.valorUnitario, valor_total: p.valorTotal,
      dados_comerciais: { tipo: 'AMOSTRA', origem: 'PDF_GERENCIALAB', ponto: p.ponto, grupo: p.grupo, matriz: p.matriz, prazo: p.prazo, periodo: p.periodo, endereco_coleta: p.enderecoColeta, parametros: p.parametros },
    })),
    ...pdf.custos.map(c => ({
      proposta_id: propostaId, ordem: ++ordem, created_by: userId,
      descricao: c.especificacao && c.especificacao !== c.servico ? `${c.servico} – ${c.especificacao}` : c.servico,
      quantidade: c.quantidade, valor_unitario: c.valorUnitario, valor_total: c.valorTotal,
      dados_comerciais: { tipo: 'CUSTO', origem: 'PDF_GERENCIALAB', servico: c.servico, especificacao: c.especificacao },
    })),
  ]
  if (itens.length) await ok(supabase.from('itens_proposta').insert(itens), 'Itens da proposta')
  const nParam = pdf.pontos.reduce((s, p) => s + p.parametros.length, 0)
  resumo.push(`${pdf.pontos.length} ponto(s) de coleta com ${nParam} parâmetros e ${pdf.custos.length} outro(s) custo(s).`)

  // 5) Grupos e laboratórios
  await ok(supabase.from('proposta_grupos').delete().eq('proposta_id', propostaId), 'Grupos')
  if (plano.grupos.length) await ok(supabase.from('proposta_grupos').insert(plano.grupos.map(g => ({ proposta_id: propostaId, grupo_id: g.id }))), 'Grupos')
  await ok(supabase.from('proposta_laboratorios').delete().eq('proposta_id', propostaId), 'Laboratórios')
  if (plano.labs.length) await ok(supabase.from('proposta_laboratorios').insert(plano.labs.map(l => ({ proposta_id: propostaId, laboratorio_id: l.id }))), 'Laboratórios')
  if (plano.labs.length) resumo.push(`Laboratórios: ${plano.labs.map(l => l.nome).join(', ')}.`)

  // 6) Histórico de revisões
  const rev = {
    proposta_id: propostaId, numero_proposta: pdf.numero, versao: pdf.revisao, status: 'ENVIADA', status_gerencialab: null,
    responsavel_id: comercialId, responsavel_nome: pdf.comercial || null, cliente_documento: pdf.cliente.documento || null, cliente_nome: pdf.cliente.razaoSocial || null,
    solicitante: nomeSolicitante, valor: pdf.total, data_criacao: pdf.dataProposta, data_validade: pdf.validade,
    grupos: plano.grupos.map(g => g.nome), atual: true, source_system: 'PDF_GERENCIALAB', created_by: userId,
  }
  const { data: revs } = await ok(supabase.from('proposta_revisoes').select('id').eq('proposta_id', propostaId).eq('versao', pdf.revisao).limit(1), 'Revisões')
  if (revs?.length) await ok(supabase.from('proposta_revisoes').update(rev).eq('id', (revs[0] as { id: string }).id), 'Revisão')
  else await ok(supabase.from('proposta_revisoes').insert(rev), 'Revisão')
  await ok(supabase.from('proposta_revisoes').update({ atual: false }).eq('proposta_id', propostaId).neq('versao', pdf.revisao), 'Revisões')

  return { propostaId, clienteId, resumo }
}
