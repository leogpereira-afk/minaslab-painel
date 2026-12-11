// Leitor da "Ficha de Coleta" (ordem de serviço) gerada pelo GerenciaLab.
import { LAB_POR_INDICE, type PdfItem } from './propostaPdfParse'

export type AmostraPdf = {
  referencia: string; grupo: string; matriz: string; descricao: string
  dataColeta: string | null; validade: string | null; lote: string; fabricacao: string | null
  condicoes: string; observacoes: string; lacre: string; endereco: string
  extras: Record<string, string> // demais colunas da tabela (variam por grupo: coordenadas, coleta simples/composta...)
  parametros: { nome: string; laboratorio: string | null }[]
  recebidoPor: string; recebidoEm: string | null; temperatura: string
}
export type OsPdf = {
  numeroOs: string; contrato: string; coletor: string; coletaInicio: string | null; coletaFim: string | null
  cliente: { razaoSocial: string; responsavel: string; documento: string; tipo: 'PJ' | 'PF' | null; telefone: string; endereco: string }
  chuva24h: string; branco: string; procedimento: string; acompanhamento: string; transporte: string
  amostras: AmostraPdf[]
  avisos: string[]
}

type Line = { page: number; y: number; items: PdfItem[]; text: string }
const clean = (s: string) => s.replace(/\s+/g, ' ').trim()
const vazio = (s: string | undefined) => { const v = clean(s ?? ''); return v === '-' ? '' : v }
// "10/12/2026 15:34" → ISO com fuso de Brasília; "10/12/2026" → mesmo, 00:00
export function dataHoraBR(s: string | undefined | null): string | null {
  const m = (s ?? '').match(/(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/)
  return m ? `${m[3]}-${m[2]}-${m[1]}T${m[4] ?? '00'}:${m[5] ?? '00'}:00-03:00` : null
}
const ehData = (s: string) => /^\d{2}\/\d{2}\/\d{4}(\s+\d{2}:\d{2})?$/.test(clean(s))

function linhas(itens: PdfItem[]): Line[] {
  const its = itens.filter(i => i.str.trim()).map(i => ({ ...i, str: i.str.replace(/[\uFB00-\uFB06]/g, c => c.normalize('NFKC')) }))
    .sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x)
  const out: Line[] = []
  for (const it of its) {
    const l = out.find(o => o.page === it.page && Math.abs(o.y - it.y) <= 2 && it.h >= 6)
    if (l && it.h >= 6) l.items.push(it)
    else if (it.h >= 6) out.push({ page: it.page, y: it.y, items: [it], text: '' })
  }
  // índices sobrescritos (laboratório) ficam numa linha própria, ligados depois pela posição
  for (const l of out) { l.items.sort((a, b) => a.x - b.x); l.text = clean(l.items.map(i => i.str).join(' ')) }
  return out
}
const depoisDe = (l: Line, rotulo: string) => {
  const i = l.items.findIndex(x => clean(x.str).startsWith(rotulo))
  if (i < 0) return ''
  const proprio = clean(l.items[i].str).slice(rotulo.length).trim()
  if (proprio) return proprio
  const prox = l.items[i + 1]
  return prox && !/:\s*$/.test(prox.str) ? clean(prox.str) : ''
}
// valores logo abaixo de uma linha de títulos, cada um no título mais próximo
function porColuna(titulos: Line, valores: Line | undefined): Record<string, string> {
  const r: Record<string, string> = {}
  if (!valores) return r
  for (const v of valores.items) {
    const t = titulos.items.reduce((a, b) => (Math.abs(b.x + b.w / 2 - (v.x + v.w / 2)) < Math.abs(a.x + a.w / 2 - (v.x + v.w / 2)) ? b : a))
    const k = clean(t.str).replace(/:$/, '')
    r[k] = clean(`${r[k] ?? ''} ${v.str}`)
  }
  return r
}

export function parseFichaColeta(itens: PdfItem[]): OsPdf {
  const avisos: string[] = []
  const todas = linhas(itens)
  const todo = todas.map(l => l.text).join('\n')
  // cabeçalho (título, OS, contrato, página) e rodapé se repetem em toda página
  const filtradas = todas.filter(l => l.y < 540 && l.y > 30 && !/^(Página|Pagina):?\s*\d/.test(l.text) && !/^OS rev\./.test(l.text) && !/minaslab\.net|Imperatriz Leopoldina/i.test(l.text))
  // linha da amostra: células com texto em duas linhas (ex.: data em cima, hora embaixo) ficam em linhas vizinhas
  const ehLinhaAmostra = (l: Line) => !!l.items[0] && /^AM\d+\/\d{4}$/.test(clean(l.items[0].str))
  const absorvidas = new Set<Line>()
  for (const l of filtradas) {
    if (!ehLinhaAmostra(l)) continue
    for (const v of filtradas) {
      if (v === l || absorvidas.has(v) || ehLinhaAmostra(v) || v.page !== l.page || Math.abs(v.y - l.y) > 7) continue
      if (/^(Endereço|Parâmetros|Grupo|Responsável)/.test(v.text)) continue
      l.items.push(...v.items); absorvidas.add(v)
    }
    // mesma coluna (x igual) em linhas diferentes vira uma célula só, de cima para baixo
    const cel: PdfItem[] = []
    for (const it of [...l.items].sort((a, b) => a.x - b.x || b.y - a.y)) {
      const c = cel.find(c => Math.abs(c.x - it.x) <= 2)
      if (c) c.str = `${c.str} ${it.str}`; else cel.push({ ...it })
    }
    l.items = cel
    l.text = clean(cel.map(i => i.str).join(' '))
  }
  const ls = filtradas.filter(l => !absorvidas.has(l))
  const sup = itens.filter(i => i.str.trim() && i.h < 6)

  const os: OsPdf = {
    numeroOs: todo.match(/Ordem de servi[çc]o:\s*(OS\s?\d+\/\d{4})/i)?.[1]?.replace(/\s/g, '') ?? '',
    contrato: vazio(todo.match(/^Contrato:\s*(\S*)/m)?.[1]),
    coletor: '', coletaInicio: null, coletaFim: null,
    cliente: { razaoSocial: '', responsavel: '', documento: '', tipo: null, telefone: '', endereco: '' },
    chuva24h: '', branco: '', procedimento: '', acompanhamento: '', transporte: '', amostras: [], avisos,
  }

  const iCab = ls.findIndex(l => l.text.includes('Responsável pela Coleta'))
  if (iCab >= 0) {
    const v = porColuna(ls[iCab], ls[iCab + 1])
    os.coletor = vazio(v['Responsável pela Coleta'])
    os.coletaInicio = dataHoraBR(v['Data da Coleta inicial'])
    os.coletaFim = dataHoraBR(v['Data da Coleta final'])
    if (!os.contrato) os.contrato = vazio(v['Contrato'])
    if (!os.numeroOs) os.numeroOs = vazio(v['Ordem de serviço'])
  }

  const iAm = ls.findIndex(l => l.text === 'Amostras')
  const cab = iAm >= 0 ? ls.slice(0, iAm) : ls
  for (const l of cab) {
    if (l.text.startsWith('Razão Social:') || l.text.startsWith('Nome:')) {
      os.cliente.razaoSocial = depoisDe(l, 'Razão Social:') || depoisDe(l, 'Nome:')
      os.cliente.responsavel = vazio(depoisDe(l, 'Responsável:'))
      const cnpj = depoisDe(l, 'CNPJ:'), cpf = depoisDe(l, 'CPF:')
      os.cliente.documento = cnpj || cpf
      os.cliente.tipo = cnpj ? 'PJ' : cpf ? 'PF' : null
    }
    if (l.text.startsWith('Endereço:') && !os.cliente.endereco) {
      os.cliente.endereco = clean(depoisDe(l, 'Endereço:').replace(/(\s-)+\s/g, ' - '))
      os.cliente.telefone = vazio(depoisDe(l, 'Telefone:'))
    }
  }
  const iRast = ls.findIndex(l => l.text.startsWith('Chuva em 24h'))
  if (iRast >= 0) {
    const v = porColuna(ls[iRast], ls[iRast + 1])
    os.chuva24h = vazio(v['Chuva em 24h'])
    os.branco = vazio(Object.entries(v).find(([k]) => k.startsWith('Foi realizado branco'))?.[1])
    os.procedimento = vazio(v['Procedimento Amostragem'])
    os.acompanhamento = vazio(v['Responsável pelo acompanhamento'])
  }
  const iTr = ls.findIndex(l => l.text.startsWith('Responsável pelo transporte'))
  if (iTr >= 0) os.transporte = vazio(depoisDe(ls[iTr], 'Responsável pelo transporte:') || ls[iTr + 1]?.text)

  // Amostras: "Grupo: X", títulos da tabela (às vezes em várias linhas, colunas variam por grupo),
  // linha começando com AM..., depois Endereço / Parâmetros / Recebimento
  type Coluna = { x: number; rotulo: string }
  let grupo = ''
  let colunas: Coluna[] = []
  let cabec: PdfItem[] = []
  let atual: AmostraPdf | null = null
  let fechada = true // bloco da amostra atual terminou (o que vier é título da próxima tabela)
  let emParametros = false
  const linhasParam: Line[] = []
  const montaColunas = () => {
    if (!cabec.length) return
    const ord = [...cabec].sort((a, b) => a.x - b.x)
    const grupos: PdfItem[][] = []
    for (const it of ord) {
      const g = grupos[grupos.length - 1]
      if (g && it.x - g[g.length - 1].x <= 18) g.push(it); else grupos.push([it])
    }
    colunas = grupos.map(g => ({ x: Math.min(...g.map(i => i.x)), rotulo: clean([...g].sort((a, b) => b.y - a.y || a.x - b.x).map(i => i.str).join(' ')) }))
    cabec = []
  }
  const fechaParametros = () => {
    if (!atual || !linhasParam.length) { linhasParam.length = 0; return }
    // junta o texto e marca o índice sobrescrito logo depois do parâmetro
    const partes: { x: number; y: number; page: number; s: string }[] = []
    for (const l of linhasParam) for (const it of l.items) partes.push({ x: it.x, y: l.y, page: l.page, s: it.str })
    for (const s of sup) {
      const l = linhasParam.filter(l => l.page === s.page && s.y >= l.y - 2 && s.y <= l.y + 8).sort((a, b) => a.y - b.y)[0]
      if (l) partes.push({ x: s.x, y: l.y, page: s.page, s: `⁽${s.str.trim()}⁾` })
    }
    partes.sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x)
    const txt = clean(partes.map(p => p.s).join(' ').replace(/^Parâmetros:\s*/, '')).replace(/\s*⁽/g, '⁽')
    // vírgula decimal (7,00 · 0,5mol/L) não separa parâmetros
    atual.parametros = txt.replace(/(\d),(\d)/g, '$1§$2').split(/\s*[,;]\s*(?![^()]*\))/).map(p => p.replace(/§/g, ',').trim()).filter(Boolean).map(p => {
      const m = p.match(/^(.*?)⁽(\d+)⁾\s*$/)
      const nome = clean((m ? m[1] : p).replace(/⁽\d+⁾/g, ''))
      return { nome, laboratorio: m ? LAB_POR_INDICE[Number(m[2])] ?? null : null }
    })
    linhasParam.length = 0
  }
  const xDescricao = () => colunas.find(c => /^Descri/.test(c.rotulo))?.x ?? null
  const temMatriz = () => colunas.some(c => /^Matriz/.test(c.rotulo))
  const preDescricao = (it: PdfItem) => {
    if (!atual) return
    const xd = xDescricao()
    if (temMatriz() && xd != null && it.x < xd - 25) atual.matriz = clean(`${atual.matriz} ${it.str}`)
    else atual.descricao = clean(`${atual.descricao} ${it.str}`)
  }

  for (const l of ls.slice(iAm >= 0 ? iAm + 1 : ls.length)) {
    const g = l.text.match(/^Grupo:\s*(.+)$/)
    if (g) { fechaParametros(); emParametros = false; fechada = true; cabec = []; grupo = clean(g[1]); continue }
    if (/^Assinaturas/.test(l.text)) { fechaParametros(); emParametros = false; fechada = true; continue }
    const ref = l.items[0] && /^AM\d+\/\d{4}$/.test(clean(l.items[0].str)) ? clean(l.items[0].str) : null
    if (ref) {
      fechaParametros(); emParametros = false; montaColunas(); fechada = false
      atual = { referencia: ref, grupo, matriz: '', descricao: '', dataColeta: null, validade: null, lote: '', fabricacao: null, condicoes: '', observacoes: '', lacre: '', endereco: '', extras: {}, parametros: [], recebidoPor: '', recebidoEm: null, temperatura: '' }
      os.amostras.push(atual)
      const resto = l.items.slice(1)
      const iData = resto.findIndex(i => ehData(i.str))
      for (const it of iData >= 0 ? resto.slice(0, iData) : resto) preDescricao(it)
      if (iData >= 0) {
        atual.dataColeta = dataHoraBR(resto[iData].str)
        const cols = colunas.filter(c => c.x > resto[iData].x + 20)
        for (const it of resto.slice(iData + 1)) {
          if (!cols.length) break
          const c = cols.reduce((a, b) => (Math.abs(b.x - it.x) < Math.abs(a.x - it.x) ? b : a))
          const v = vazio(it.str), k = c.rotulo
          if (/^Data de validade/.test(k)) atual.validade = dataHoraBR(v)
          else if (k === 'Lote') atual.lote = v
          else if (/^Data de fabrica/.test(k)) atual.fabricacao = dataHoraBR(v)
          else if (/^Condições do ambiente/.test(k)) atual.condicoes = v
          else if (/^Observa/.test(k)) atual.observacoes = v
          else if (k === 'Lacre') atual.lacre = v
          else if (v) atual.extras[k] = clean(`${atual.extras[k] ?? ''} ${v}`)
        }
      }
      continue
    }
    if (l.text.startsWith('Endereço:') && atual && !fechada) { fechaParametros(); emParametros = false; atual.endereco = depoisDe(l, 'Endereço:'); continue }
    if (l.text.startsWith('Parâmetros:') && atual && !fechada) { emParametros = true; linhasParam.push(l); continue }
    if (l.text.startsWith('Responsável pelo Recebimento') && atual) {
      fechaParametros(); emParametros = false; fechada = true
      atual.recebidoPor = vazio(depoisDe(l, 'Responsável pelo Recebimento:'))
      atual.recebidoEm = dataHoraBR(depoisDe(l, 'Data de Recebimento:'))
      atual.temperatura = vazio(depoisDe(l, 'Temperatura do Recebimento:'))
      continue
    }
    if (emParametros) { linhasParam.push(l); continue }
    if (fechada || !atual) { cabec.push(...l.items); continue } // títulos da próxima tabela
    // continuação de matriz/descrição quebrada em duas linhas
    if (!atual.endereco) { const lim = colunas.find(c => /^Data Coleta/.test(c.rotulo))?.x ?? 330; for (const it of l.items) if (it.x < lim - 5) preDescricao(it) }
  }
  fechaParametros()

  if (!os.numeroOs) avisos.push('Não achei o número da OS no PDF.')
  if (!os.amostras.length) avisos.push('Não achei amostras na ficha.')
  for (const a of os.amostras) if (a.parametros.some(p => !p.laboratorio)) { avisos.push(`Amostra ${a.referencia}: há parâmetro sem índice de laboratório.`); break }
  return os
}
