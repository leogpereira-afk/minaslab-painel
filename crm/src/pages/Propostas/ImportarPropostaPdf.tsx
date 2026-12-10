// Importar proposta a partir do PDF gerado pelo GerenciaLab: lê, mostra para conferir e grava no CRM.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, CheckCircle2, ChevronDown, FileUp, Loader2 } from 'lucide-react'
import { Modal } from '../../components/ui/Modal'
import { useAuth } from '../../hooks/useAuth'
import { lerItensPdf } from '../../lib/propostaPdf'
import { parsePropostaGerenciaLab, type PropostaPdf } from '../../lib/propostaPdfParse'
import { gravarImport, planejarImport, type PlanoImport } from '../../lib/propostaPdfImport'

const brl = (n: number | null | undefined) => (n == null ? '—' : n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }))
const dataBR = (d: string | null) => (d ? d.split('-').reverse().join('/') : '—')

function Tag({ novo, children }: { novo: boolean; children: React.ReactNode }) {
  return <span className={`ml-2 rounded-full px-2 py-0.5 text-[11px] font-semibold ${novo ? 'bg-teal-50 text-teal-700' : 'bg-slate-100 text-slate-600'}`}>{children}</span>
}
function Campo({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><div className="text-xs text-slate-500">{label}</div><div className="text-sm font-medium text-slate-800">{children || '—'}</div></div>
}

export function ImportarPropostaPdf({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const { profile } = useAuth()
  const [arquivo, setArquivo] = useState<string>('')
  const [lendo, setLendo] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  const [pdf, setPdf] = useState<PropostaPdf | null>(null)
  const [plano, setPlano] = useState<PlanoImport | null>(null)
  const [resultado, setResultado] = useState<{ propostaId: string; resumo: string[] } | null>(null)
  const [abertos, setAbertos] = useState<Record<number, boolean>>({})

  function reset() { setArquivo(''); setPdf(null); setPlano(null); setResultado(null); setErro(''); setAbertos({}) }
  function fechar() { reset(); onClose() }

  async function ler(file: File | undefined) {
    if (!file) return
    reset(); setArquivo(file.name); setLendo(true)
    try {
      const itens = await lerItensPdf(file)
      const lido = parsePropostaGerenciaLab(itens)
      if (!lido.numero || !lido.cliente.razaoSocial) throw new Error('Este PDF não parece ser uma proposta comercial do GerenciaLab.')
      setPdf(lido)
      setPlano(await planejarImport(lido))
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não consegui ler o PDF.')
    } finally { setLendo(false) }
  }

  async function salvar() {
    if (!pdf || !plano) return
    setSalvando(true); setErro('')
    try {
      const r = await gravarImport(pdf, plano, profile?.id ?? null)
      setResultado(r); onSaved()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não consegui salvar.')
    } finally { setSalvando(false) }
  }

  const soma = pdf ? pdf.pontos.reduce((s, p) => s + (p.valorTotal ?? 0), 0) + pdf.custos.reduce((s, c) => s + (c.valorTotal ?? 0), 0) : 0
  const bloqueio = plano?.revisaoMaisNova != null ? `O CRM já tem a revisão ${plano.revisaoMaisNova} desta proposta, mais nova que a deste PDF (revisão ${pdf?.revisao}).` : ''

  return <Modal wide open={open} onClose={fechar} title="Importar proposta do GerenciaLab (PDF)">
    {resultado ? <div className="space-y-4">
      <div className="flex items-start gap-3 rounded-2xl bg-teal-50 p-4 text-teal-900"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" /><div><div className="font-semibold">Proposta {pdf?.numero} salva no CRM</div><ul className="mt-1 list-disc pl-5 text-sm">{resultado.resumo.map(r => <li key={r}>{r}</li>)}</ul></div></div>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={reset} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm">Importar outra</button>
        <Link to={`/propostas/${resultado.propostaId}`} className="rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white">Abrir proposta</Link>
      </div>
    </div> : <div className="space-y-5">
      <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-slate-200 p-6 text-center hover:border-teal-400 hover:bg-teal-50/40"
        onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); void ler(e.dataTransfer.files[0]) }}>
        {lendo ? <Loader2 className="h-7 w-7 animate-spin text-teal-700" /> : <FileUp className="h-7 w-7 text-teal-700" />}
        <span className="text-sm font-semibold text-slate-800">{lendo ? 'Lendo o PDF…' : arquivo || 'Escolha ou arraste o PDF da proposta'}</span>
        <span className="text-xs text-slate-500">O mesmo PDF que o GerenciaLab gera para enviar ao cliente. Nada é gravado antes de você conferir.</span>
        <input type="file" accept="application/pdf,.pdf" className="hidden" onChange={e => { void ler(e.target.files?.[0]); e.target.value = '' }} />
      </label>

      {erro && <div className="flex gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-700"><AlertTriangle className="h-4 w-4 shrink-0" />{erro}</div>}

      {pdf && plano && <>
        {[...pdf.avisos, ...(plano.labsFaltando.length ? [`Laboratório não cadastrado no CRM: ${plano.labsFaltando.join(', ')}.`] : []), ...(plano.gruposFaltando.length ? [`Grupo não cadastrado no CRM: ${plano.gruposFaltando.join(', ')}.`] : []), ...(!plano.comercial && pdf.comercial ? [`Não achei o usuário "${pdf.comercial}" no CRM; a proposta fica com você como responsável.`] : []), ...(bloqueio ? [bloqueio] : [])].map(a =>
          <div key={a} className="flex gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-800"><AlertTriangle className="h-4 w-4 shrink-0" />{a}</div>)}

        <section className="rounded-2xl border border-slate-200 p-4">
          <h4 className="font-semibold text-slate-800">Cliente<Tag novo={!plano.cliente}>{plano.cliente ? 'já cadastrado' : 'novo'}</Tag></h4>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <Campo label="Razão social">{pdf.cliente.razaoSocial}</Campo>
            <Campo label={pdf.cliente.tipo === 'PF' ? 'CPF' : 'CNPJ'}>{pdf.cliente.documento}</Campo>
            <Campo label="Telefone">{pdf.cliente.telefone}</Campo>
            <div className="sm:col-span-3"><Campo label={`Endereço${plano.cliente && plano.clienteTemEndereco ? ' (o CRM já tem endereço; não será alterado)' : ''}`}>{pdf.cliente.enderecoTexto}</Campo></div>
          </div>
          {pdf.solicitante && <div className="mt-4 rounded-xl border border-indigo-100 bg-indigo-50/60 p-3">
            <div className="text-xs font-semibold text-indigo-800">Solicitante (quem pediu a proposta)</div>
            <div className="mt-1 text-sm text-slate-800"><span className="font-medium">{pdf.solicitante.razaoSocial}</span>{pdf.solicitante.documento && <> · {pdf.solicitante.documento}</>}{pdf.solicitante.telefone && <> · {pdf.solicitante.telefone}</>}</div>
            <div className="mt-1 text-xs text-indigo-700">A proposta fica no nome do cliente acima. O solicitante pode atender várias empresas: a pessoa dele é ligada a este cliente sem duplicar o contato, e a empresa de cada atendimento é escolhida em Atendimentos.</div>
          </div>}
          {plano.contatos.length > 0 && <div className="mt-4">
            <div className="text-xs text-slate-500">{pdf.solicitante ? 'Contatos do solicitante' : 'Contatos'}</div>
            <ul className="mt-1 space-y-1 text-sm">{plano.contatos.map(c => <li key={c.email || c.nome}><span className="font-medium">{c.nome}</span> · {c.email || 'sem e-mail'} · <span className="text-slate-500">{c.papeis.join(', ')}</span><Tag novo={!c.existente}>{c.existente ? 'já cadastrado' : 'novo'}</Tag></li>)}</ul>
          </div>}
          {plano.leads.length > 0 && <div className="mt-4">
            <div className="text-xs text-slate-500">Atendimentos do mesmo telefone/e-mail que serão ligados a este cliente</div>
            <ul className="mt-1 space-y-1 text-sm">{plano.leads.map(l => <li key={l.id}><span className="font-medium">{l.nome || 'Sem nome'}</span> · {l.email || l.telefone_whatsapp} <span className="text-slate-500">· {l.status}</span></li>)}</ul>
          </div>}
        </section>

        <section className="rounded-2xl border border-slate-200 p-4">
          <h4 className="font-semibold text-slate-800">Proposta {pdf.numero} <span className="text-sm font-normal text-slate-500">revisão {pdf.revisao}</span><Tag novo={!plano.proposta}>{plano.proposta ? `já existe · ${plano.proposta.status ?? ''} · será atualizada` : 'nova · Enviada'}</Tag></h4>
          <div className="mt-3 grid gap-3 sm:grid-cols-4">
            <Campo label="Data">{dataBR(pdf.dataProposta)}</Campo>
            <Campo label="Validade">{dataBR(pdf.validade)}</Campo>
            <Campo label="Comercial">{plano.comercial?.nome ?? pdf.comercial}</Campo>
            <Campo label="Total">{brl(pdf.total)}</Campo>
            <Campo label="Pagamento">{pdf.pagamento}</Campo>
            <Campo label="Coleta">{pdf.responsavelColeta}</Campo>
            <Campo label="Grupos">{plano.grupos.map(g => g.nome).join(', ')}</Campo>
            <Campo label="Laboratórios">{plano.labs.map(l => l.nome).join(', ')}</Campo>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead><tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-500"><th className="py-2">Item</th><th className="py-2 text-right">Qtd.</th><th className="py-2 text-right">Unitário</th><th className="py-2 text-right">Total</th></tr></thead>
              <tbody>
                {pdf.pontos.map((p, i) => {
                  const porLab = p.parametros.reduce<Record<string, number>>((m, x) => { const k = x.laboratorio ?? 'Sem laboratório'; m[k] = (m[k] ?? 0) + 1; return m }, {})
                  return <tr key={`p${i}`} className="border-b border-slate-100 align-top">
                    <td className="py-2 pr-3">
                      <div className="font-medium">{p.grupo} – {p.ponto} {p.matriz && <span className="text-slate-500">({p.matriz})</span>}</div>
                      <div className="text-xs text-slate-500">{p.periodo} · prazo {p.prazo}</div>
                      <button type="button" onClick={() => setAbertos(a => ({ ...a, [i]: !a[i] }))} className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-teal-700">
                        {p.parametros.length} parâmetros · {Object.entries(porLab).map(([l, n]) => `${l}: ${n}`).join(' · ')}<ChevronDown className={`h-3 w-3 transition ${abertos[i] ? 'rotate-180' : ''}`} />
                      </button>
                      {abertos[i] && <div className="mt-2 max-h-64 overflow-y-auto rounded-xl border border-slate-100">
                        <table className="w-full text-xs"><tbody>{p.parametros.map((x, j) => <tr key={j} className="border-b border-slate-50"><td className="px-2 py-1">{x.nome}</td><td className="px-2 py-1 text-slate-500">{x.unidade}</td><td className="px-2 py-1"><span className={`rounded-full px-1.5 py-0.5 ${x.laboratorio === 'MinasLab' ? 'bg-teal-50 text-teal-700' : x.laboratorio ? 'bg-indigo-50 text-indigo-700' : 'bg-amber-50 text-amber-700'}`}>{x.laboratorio ?? 'sem índice'}</span></td></tr>)}</tbody></table>
                      </div>}
                    </td>
                    <td className="py-2 text-right">{p.quantidade ?? '—'}</td><td className="py-2 text-right">{brl(p.valorUnitario)}</td><td className="py-2 text-right font-medium">{brl(p.valorTotal)}</td>
                  </tr>
                })}
                {pdf.custos.map((c, i) => <tr key={`c${i}`} className="border-b border-slate-100"><td className="py-2 pr-3">{c.especificacao && c.especificacao !== c.servico ? `${c.servico} – ${c.especificacao}` : c.servico}</td><td className="py-2 text-right">{c.quantidade ?? '—'}</td><td className="py-2 text-right">{brl(c.valorUnitario)}</td><td className="py-2 text-right font-medium">{brl(c.valorTotal)}</td></tr>)}
                <tr><td className="py-2 font-semibold" colSpan={3}>Total da proposta</td><td className={`py-2 text-right font-semibold ${pdf.total != null && Math.abs(soma - pdf.total) > 0.05 ? 'text-amber-700' : ''}`}>{brl(pdf.total)}</td></tr>
              </tbody>
            </table>
          </div>
        </section>

        <div className="sticky bottom-0 -mx-1 flex justify-end gap-2 bg-white/95 py-3">
          <button type="button" onClick={fechar} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm">Cancelar</button>
          <button type="button" disabled={salvando || !!bloqueio} onClick={() => void salvar()} className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
            {salvando && <Loader2 className="h-4 w-4 animate-spin" />}{salvando ? 'Salvando…' : plano.proposta ? 'Atualizar no CRM' : 'Salvar no CRM'}
          </button>
        </div>
      </>}
    </div>}
  </Modal>
}
