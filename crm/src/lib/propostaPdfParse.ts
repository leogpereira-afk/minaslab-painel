// Leitura da proposta comercial em PDF gerada pelo GerenciaLab (layout "PSA").
// Recebe os textos posicionados do PDF (pdf.js) e devolve cliente, contatos, proposta,
// pontos de coleta com parâmetros (laboratório pelo índice) e outros custos.

export type PdfItem = { page: number; x: number; y: number; w: number; h: number; str: string }

export type ParametroPdf = {
  nome: string; unidade: string; metodologia: string; lq: string; vmp: string
  indice: number | null; laboratorio: string | null; pacote: string
}
export type PontoPdf = {
  ponto: string; enderecoColeta: string; grupo: string; matriz: string; prazo: string; periodo: string
  valorUnitario: number | null; quantidade: number | null; valorTotal: number | null; parametros: ParametroPdf[]
}
export type CustoPdf = { servico: string; especificacao: string; quantidade: number | null; valorUnitario: number | null; valorTotal: number | null }
export type ContatoPdf = { papel: string; nome: string; email: string }
export type EnderecoPdf = { logradouro: string; numero: string; complemento: string; bairro: string; cidade: string; uf: string; cep: string }
export type SolicitantePdf = { razaoSocial: string; documento: string; tipo: 'PJ' | 'PF' | null; telefone: string; enderecoTexto: string }
export type PropostaPdf = {
  numero: string; revisao: number
  /** empresa/pessoa que pediu a proposta, quando é diferente do cliente (consultoria, contador...) */
  solicitante: SolicitantePdf | null
  cliente: { razaoSocial: string; documento: string; tipo: 'PJ' | 'PF' | null; telefone: string; enderecoTexto: string; endereco: EnderecoPdf | null; unidade: string }
  contatos: ContatoPdf[]
  dataProposta: string | null; validade: string | null; pagamento: string; responsavelColeta: string; comercial: string; emailComercial: string
  total: number | null
  pontos: PontoPdf[]; custos: CustoPdf[]; avisos: string[]
}

// Índice ao lado do parâmetro → laboratório que executa.
export const LAB_POR_INDICE: Record<number, string> = { 1: 'MinasLab', 2: 'MinasLab', 3: 'MinasLab', 4: 'Freitag', 5: 'Campo Análise', 6: 'Ceimic' }

const SUP_H = 6 // texto menor que isso é índice sobrescrito
const clean = (s: string) => s.replace(/\s+/g, ' ').trim()
// "Arivaldo Ribeiro Sousa." → sem o ponto final que o GerenciaLab põe no nome
const semPonto = (s: string) => s.replace(/\.+$/, '').trim()

export function moedaBR(s: string | undefined | null): number | null {
  if (!s) return null
  const m = s.replace(/[^\d,.-]/g, '')
  if (!m) return null
  const n = Number(m.replace(/\./g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}
export function dataBR(s: string | undefined | null): string | null {
  const m = s?.match(/(\d{2})\/(\d{2})\/(\d{4})/)
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null
}

type Line = { page: number; y: number; items: PdfItem[]; text: string; g: number }

// Ordem global de leitura: página a página, de cima para baixo.
const gpos = (it: { page: number; y: number }) => it.page * 10000 + (1000 - it.y)

function isChrome(it: PdfItem) {
  // cabeçalho e rodapé repetidos em toda página
  return it.y > 770 || it.y < 50
}

function toLines(items: PdfItem[]): Line[] {
  const body = items.filter(it => !isChrome(it) && it.h >= SUP_H && it.str.trim())
  const sorted = [...body].sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x)
  const lines: Line[] = []
  for (const it of sorted) {
    const last = lines[lines.length - 1]
    if (last && last.page === it.page && Math.abs(last.y - it.y) <= 2.5) last.items.push(it)
    else lines.push({ page: it.page, y: it.y, items: [it], text: '', g: 0 })
  }
  for (const l of lines) { l.items.sort((a, b) => a.x - b.x); l.text = clean(l.items.map(i => i.str).join(' ')); l.g = gpos(l) }
  return lines
}

// Lê um bloco "Razão Social/Responsável ... - CNPJ/CPF ... - Telefone", endereço, unidade e e-mails
function lerBloco(linhas: string[]) {
  const find = (re: RegExp) => { for (const t of linhas) { const m = t.match(re); if (m) return m } return null }
  // Pessoa jurídica vem como "Razão Social: ... - CNPJ:"; pessoa física como "Responsável: ... - CPF:"
  const rs = find(/^(?:Raz[ãa]o Social|Respons[áa]vel|Nome):\s*(.*?)\s*-\s*(CNPJ|CPF):\s*([\d./-]*)\s*-?\s*(?:Telefone:\s*(.*))?$/i)
  const razaoSocial = semPonto(clean(rs?.[1] ?? find(/^Raz[ãa]o Social:\s*(.*)$/i)?.[1] ?? ''))
  const contatos: ContatoPdf[] = []
  let papel = ''
  for (const t of linhas) {
    const p = t.match(/^Email (Principal|Nota Fiscal|Resultado):?/i)
    if (p) { papel = p[1].replace(/^\w/, c => c.toUpperCase()); continue }
    if (/^Unidade:/i.test(t)) papel = ''
    // "Responsável: X E-mail: y /" ou "Responsável:X - E-mail: y /"
    const r = papel && t.match(/^Respons[áa]vel:\s*(.*?)\s*-?\s*E-mail:\s*(.*?)\s*\/?\s*$/i)
    if (r) contatos.push({ papel, nome: semPonto(clean(r[1])), email: clean(r[2]).replace(/\s*\/\s*$/, '').replace(/^\/$/, '').toLowerCase() })
  }
  return {
    razaoSocial, documento: clean(rs?.[3] ?? ''), tipo: (rs ? (rs[2].toUpperCase() === 'CPF' ? 'PF' : 'PJ') : null) as 'PJ' | 'PF' | null,
    telefone: clean(rs?.[4] ?? ''), enderecoTexto: clean(find(/^Endere[çc]o:\s*(.*)$/i)?.[1] ?? ''), unidade: clean(find(/^Unidade:\s*(.*)$/i)?.[1] ?? ''), contatos,
  }
}

function parseEndereco(txt: string): EnderecoPdf | null {
  // partes vazias aparecem como " - - " (ex.: sem complemento)
  const parts = clean(txt).split(' - ').map(p => clean(p.replace(/^-\s*/, '').replace(/\s*-$/, ''))).filter(Boolean)
  if (parts.length < 2) return null
  let cep = ''
  if (/^\d{5}-?\d{3}$/.test(parts[parts.length - 1])) cep = parts.pop()!.replace(/\D/g, '')
  let cidade = '', uf = ''
  const cu = parts[parts.length - 1]?.match(/^(.*)\/([A-Za-z]{2})$/)
  if (cu) { parts.pop(); cidade = clean(cu[1]); uf = cu[2].toUpperCase() }
  const first = parts.shift() ?? ''
  const ln = first.match(/^(.*?),?\s*n[º°o]\.?\s*(\S+)\s*$/i)
  const logradouro = clean(ln ? ln[1] : first)
  const numero = ln ? ln[2] : ''
  const bairro = parts.length ? parts.pop()! : ''
  const complemento = parts.join(' - ')
  return { logradouro, numero, complemento, bairro, cidade, uf, cep }
}

// Tabela com cabeçalho em colunas: classifica cada texto pela coluna mais próxima do centro.
function colunaDe(cx: number, centros: number[]) {
  let best = 0
  for (let i = 1; i < centros.length; i++) if (Math.abs(cx - centros[i]) < Math.abs(cx - centros[best])) best = i
  return best
}

export function parsePropostaGerenciaLab(itensPdf: PdfItem[]): PropostaPdf {
  // ligaduras do PDF ("Eﬂuente") viram letras normais
  const items = itensPdf.map(i => ({ ...i, str: i.str.replace(/[\uFB00-\uFB06]/g, c => c.normalize('NFKC')) }))
  const avisos: string[] = []
  const lines = toLines(items)
  const all = lines.map(l => l.text)
  const find = (re: RegExp) => { for (const t of all) { const m = t.match(re); if (m) return m } return null }

  // Número e revisão (no cabeçalho da página)
  const numItem = items.find(i => /^\d{6,}\/\d{4}(\.\d+)?$/.test(i.str.trim()))
  const numRaw = numItem?.str.trim() ?? find(/(\d{6,}\/\d{4}(?:\.\d+)?)/)?.[1] ?? ''
  const [, numero = '', rev = '0'] = numRaw.match(/^(\d{6,}\/\d{4})(?:\.(\d+))?$/) ?? []
  if (!numero) avisos.push('Não encontrei o número da proposta no PDF.')

  // 1. Cliente e solicitante
  // Quando quem pede é uma consultoria/contador, o PDF traz "Dados Solicitante" (empresa + pessoas) e depois "Dados do cliente".
  // A proposta é do cliente; o solicitante é quem conversa com a MinasLab (pode atender várias empresas).
  const iSol = all.findIndex(t => /^Dados Solicitante$/i.test(t))
  const iCli = all.findIndex(t => /^Dados do cliente$/i.test(t))
  const iFim = all.findIndex(t => /^2\.\s*DADOS DA NEGOCIA/i.test(t))
  const fimBloco = iFim >= 0 ? iFim : all.length
  const blocoSol = iSol >= 0 ? all.slice(iSol + 1, iCli > iSol ? iCli : fimBloco) : []
  const blocoCli = iCli >= 0 ? all.slice(iCli + 1, fimBloco) : all.slice(0, fimBloco)
  const cli = lerBloco(blocoCli)
  const sol = blocoSol.length ? lerBloco(blocoSol) : null
  const { razaoSocial, documento, tipo, telefone, enderecoTexto, unidade } = cli
  if (!razaoSocial) avisos.push('Não encontrei a razão social do cliente.')
  // contatos (principal, nota fiscal, resultado) ficam no bloco do solicitante quando ele existe
  const contatos: ContatoPdf[] = sol && sol.contatos.length ? sol.contatos : cli.contatos
  const solicitante = sol && sol.razaoSocial ? { razaoSocial: sol.razaoSocial, documento: sol.documento, tipo: sol.tipo, telefone: sol.telefone, enderecoTexto: sol.enderecoTexto } : null

  // 2. Negociação
  const dataProposta = dataBR(find(/Data da Proposta Comercial:\s*(\d{2}\/\d{2}\/\d{4})/i)?.[1])
  const validade = dataBR(find(/Prazo de validade:\s*(\d{2}\/\d{2}\/\d{4})/i)?.[1])
  const pagamento = clean(find(/Condi[çc][õo]es de pagamento:\s*(.*)$/i)?.[1] ?? '')
  const responsavelColeta = clean(find(/Respons[áa]vel pela Coleta:\s*(.*)$/i)?.[1] ?? '')
  const comercial = clean(find(/^Comercial:\s*(.*?)\s*(?:E-mail Comercial:|$)/i)?.[1] ?? '')
  const emailComercial = clean(find(/E-mail Comercial:\s*(\S+)/i)?.[1] ?? '')
  const total = moedaBR(find(/Total da proposta:\s*(R\$\s*[\d.,]+)/i)?.[1])

  // Limite das seções que interessam (até "4. FATURAMENTO" ou "Legenda")
  const fim = lines.find(l => /^4\.\s*FATURAMENTO/i.test(l.text) || /^Legenda:/i.test(l.text))
  const fimG = fim ? fim.g : Infinity

  // 3. Pontos de coleta
  const pontoLines = lines.filter(l => /^Ponto de Amostragem:/i.test(l.text) && l.g < fimG)
  const custosLine = lines.find(l => /^Outros custos$/i.test(l.text) && l.g < fimG)
  const pontos: PontoPdf[] = []
  pontoLines.forEach((pl, i) => {
    const ini = pl.g
    const fimPonto = Math.min(pontoLines[i + 1]?.g ?? Infinity, custosLine && custosLine.g > ini ? custosLine.g : Infinity, fimG)
    const sec = lines.filter(l => l.g >= ini && l.g < fimPonto)
    const st = (re: RegExp) => { for (const l of sec) { const m = l.text.match(re); if (m) return clean(m[1]) } return '' }
    const ponto: PontoPdf = {
      ponto: clean(pl.text.replace(/^Ponto de Amostragem:\s*/i, '')),
      enderecoColeta: st(/^Endere[çc]o de Coleta:\s*(.*)$/i),
      grupo: st(/^Grupo:\s*(.*?)\s*(?:Matriz\s*:|$)/i),
      matriz: st(/Matriz\s*:\s*(.*)$/i),
      prazo: st(/Prazo da amostra\s*:\s*(.*?)\s*(?:Per[íi]odo\s*:|$)/i),
      periodo: st(/Per[íi]odo\s*:\s*(.*)$/i),
      valorUnitario: moedaBR(st(/Valor Unit[áa]rio Amostra\s*:\s*(R?\$?\s*[\d.,]+)/i)),
      quantidade: Number(st(/Quantidade\s*:\s*(\d+)/i)) || null,
      valorTotal: moedaBR(st(/Valor Total Amostra\s*:\s*(R?\$?\s*[\d.,]+)/i)),
      parametros: [],
    }
    ponto.parametros = parseTabelasParametros(items, sec, ini, fimPonto, avisos)
    pontos.push(ponto)
  })
  if (!pontos.length) avisos.push('Não encontrei pontos de coleta na proposta.')

  // Outros custos
  const custos: CustoPdf[] = custosLine ? parseCustos(items, lines, custosLine, fimG) : []

  // Conferência do total
  const soma = pontos.reduce((s, p) => s + (p.valorTotal ?? 0), 0) + custos.reduce((s, c) => s + (c.valorTotal ?? 0), 0)
  if (total != null && Math.abs(soma - total) > 0.05) avisos.push(`A soma dos itens (R$ ${soma.toFixed(2).replace('.', ',')}) é diferente do total da proposta (R$ ${total.toFixed(2).replace('.', ',')}).`)
  const semIndice = pontos.flatMap(p => p.parametros).filter(p => p.indice == null).length
  if (semIndice) avisos.push(`${semIndice} parâmetro(s) sem o número do laboratório.`)

  return {
    numero, revisao: Number(rev) || 0,
    solicitante,
    cliente: { razaoSocial, documento, tipo, telefone, enderecoTexto, endereco: enderecoTexto ? parseEndereco(enderecoTexto) : null, unidade: /n[ãa]o consta/i.test(unidade) ? '' : unidade },
    contatos, dataProposta, validade, pagamento, responsavelColeta, comercial, emailComercial, total, pontos, custos, avisos,
  }
}

function parseTabelasParametros(items: PdfItem[], sec: Line[], ini: number, fim: number, avisos: string[]): ParametroPdf[] {
  const out: ParametroPdf[] = []
  // Cada tabela começa com o cabeçalho "Parâmetros ... Metodologia ... L.Q. ... VMP"
  const headers = sec.filter(l => l.items.some(i => /^Par[âa]metros$/i.test(i.str.trim())))
  headers.forEach((hl, idx) => {
    const hItem = hl.items.find(i => /^Par[âa]metros$/i.test(i.str.trim()))!
    // títulos do cabeçalho ficam em linhas próximas ("Unidade de" / "Medida")
    const near = items.filter(i => i.page === hl.page && Math.abs(i.y - hl.y) <= 8 && i.h >= SUP_H)
    const cx = (i: PdfItem) => i.x + i.w / 2
    const pick = (re: RegExp) => near.find(i => re.test(i.str.trim()))
    const cols = [hItem, pick(/^Unidade/i), pick(/^Metodologia$/i), pick(/^L\.?Q\.?$/i), pick(/^VMP$/i)]
    if (cols.some(c => !c)) { avisos.push('Uma tabela de parâmetros tem cabeçalho diferente do esperado.'); return }
    const centros = cols.map(c => cx(c!))
    // título da tabela (legislação/pacote): linha de fonte maior logo acima do cabeçalho
    const titulo = [...sec].reverse().find(l => l.g < hl.g - 0.5 && l.items.every(i => i.h >= 8.8) && !/^(Descri[çc][ãa]o da amostra|Unidade de|Medida)$/i.test(l.text) && !l.items.some(i => /^Par[âa]metros$/i.test(i.str.trim())))
    const pacote = titulo && titulo.g > (headers[idx - 1]?.g ?? -Infinity) ? titulo.text : ''
    const tIni = Math.max(...near.map(i => gpos(i))) // abaixo do cabeçalho inteiro
    // fim da tabela: próximo título/cabeçalho (fonte 9) ou fim da seção
    const prox = sec.find(l => l.g > tIni + 0.5 && l.items.every(i => i.h >= 8.8))
    const tFim = Math.min(prox?.g ?? fim, fim)
    const dentro = items.filter(i => !isChrome(i) && i.str.trim() && gpos(i) > tIni + 0.5 && gpos(i) < tFim)
    // o índice fica colado no fim do nome; em nomes longos passa do meio entre as colunas, então vale a borda esquerda da coluna Unidade
    const sups = dentro.filter(i => i.h < SUP_H && /^\d$/.test(i.str.trim()) && i.x < cols[1]!.x)
    const dados = dentro.filter(i => i.h >= SUP_H)
    // âncoras: um índice por parâmetro; o texto do nome fica ~4pt abaixo do índice
    type Row = { g: number; page: number; indice: number | null; cells: PdfItem[][] }
    const rows: Row[] = sups.map(s => ({ g: gpos({ page: s.page, y: s.y - 4 }), page: s.page, indice: Number(s.str.trim()), cells: [[], [], [], [], []] }))
    // parâmetro sem índice: nome com unidade na mesma altura e longe de qualquer âncora
    for (const d of dados) {
      if (colunaDe(cx(d), centros) !== 0) continue
      const temUnidade = dados.some(u => u.page === d.page && Math.abs(u.y - d.y) <= 3 && colunaDe(cx(u), centros) === 1)
      if (temUnidade && !rows.some(r => r.page === d.page && Math.abs(r.g - gpos(d)) <= 10)) rows.push({ g: gpos(d), page: d.page, indice: null, cells: [[], [], [], [], []] })
    }
    rows.sort((a, b) => a.g - b.g)
    for (const d of dados) {
      let best: Row | null = null
      for (const r of rows) if (r.page === d.page && (!best || Math.abs(r.g - gpos(d)) < Math.abs(best.g - gpos(d)))) best = r
      if (best && Math.abs(best.g - gpos(d)) <= 16) best.cells[colunaDe(cx(d), centros)].push(d)
    }
    const join = (arr: PdfItem[], sep = ' ') => clean([...arr].sort((a, b) => b.y - a.y || a.x - b.x).map(i => i.str).join(sep))
    for (const r of rows) {
      const nome = join(r.cells[0])
      if (!nome) continue
      out.push({
        nome, unidade: join(r.cells[1]), metodologia: join(r.cells[2]), lq: join(r.cells[3]), vmp: join(r.cells[4], '').replace(/\s+/g, ' '),
        indice: r.indice, laboratorio: r.indice != null ? LAB_POR_INDICE[r.indice] ?? null : null, pacote,
      })
    }
  })
  return out
}

function parseCustos(items: PdfItem[], lines: Line[], titulo: Line, fimG: number): CustoPdf[] {
  const head = lines.find(l => l.g > titulo.g && l.items.some(i => /^Servi[çc]o$/i.test(i.str.trim())))
  if (!head) return []
  const cx = (i: PdfItem) => i.x + i.w / 2
  const want = [/^Servi[çc]o$/i, /^Especifica[çc][ãa]o$/i, /^Quantidade$/i, /^Valor Unit[áa]rio$/i, /^Valor Total$/i]
  const cols = want.map(re => head.items.find(i => re.test(i.str.trim())))
  if (cols.some(c => !c)) return []
  const centros = cols.map(c => cx(c!))
  const prox = lines.find(l => l.g > head.g && l.items.every(i => i.h >= 8.8))
  const fim = Math.min(prox?.g ?? fimG, fimG)
  const out: CustoPdf[] = []
  for (const l of lines.filter(l => l.g > head.g && l.g < fim)) {
    const c: string[][] = [[], [], [], [], []]
    for (const it of l.items) c[colunaDe(cx(it), centros)].push(it.str)
    const v = c.map(x => clean(x.join(' ')))
    if (!v[0] && !v[1]) continue
    out.push({ servico: v[0], especificacao: v[1], quantidade: Number(v[2].replace(/\D/g, '')) || null, valorUnitario: moedaBR(v[3]), valorTotal: moedaBR(v[4]) })
  }
  return out
}
