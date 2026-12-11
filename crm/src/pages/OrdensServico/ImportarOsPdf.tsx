// Importar a OS a partir da Ficha de Coleta (PDF do GerenciaLab): lê, mostra para conferir e grava no CRM.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, CheckCircle2, ChevronDown, FileUp, Loader2 } from 'lucide-react'
import { Modal } from '../../components/ui/Modal'
import { useAuth } from '../../hooks/useAuth'
import { lerItensPdf } from '../../lib/propostaPdf'
import { parseFichaColeta, type OsPdf } from '../../lib/osPdfParse'
import { gravarImportOs, planejarImportOs, type PlanoOs } from '../../lib/osPdfImport'

const dt = (v: string | null) => (v ? new Date(v).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—')
function Tag({ novo, children }: { novo: boolean; children: React.ReactNode }) {
  return <span className={`ml-2 rounded-full px-2 py-0.5 text-[11px] font-semibold ${novo ? 'bg-teal-50 text-teal-700' : 'bg-slate-100 text-slate-600'}`}>{children}</span>
}
function Campo({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><div className="text-xs text-slate-500">{label}</div><div className="text-sm font-medium text-slate-800">{children || '—'}</div></div>
}
const TEXTO_CONTRATO: Record<PlanoOs['acaoContrato'], string> = {
  existe: 'já cadastrado',
  aprovar_proposta: 'proposta será marcada como aprovada e vira contrato',
  criar: 'será cadastrado',
  sem_contrato: 'OS sem contrato',
}

export function ImportarOsPdf({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const { profile } = useAuth()
  const [arquivo, setArquivo] = useState('')
  const [lendo, setLendo] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  const [os, setOs] = useState<OsPdf | null>(null)
  const [plano, setPlano] = useState<PlanoOs | null>(null)
  const [resultado, setResultado] = useState<{ osId: string; resumo: string[] } | null>(null)
  const [abertos, setAbertos] = useState<Record<number, boolean>>({})

  function reset() { setArquivo(''); setOs(null); setPlano(null); setResultado(null); setErro(''); setAbertos({}) }
  function fechar() { reset(); onClose() }

  async function ler(file: File | undefined) {
    if (!file) return
    reset(); setArquivo(file.name); setLendo(true)
    try {
      const lido = parseFichaColeta(await lerItensPdf(file))
      if (!lido.numeroOs || !lido.cliente.razaoSocial) throw new Error('Este PDF não parece ser uma Ficha de Coleta (ordem de serviço) do GerenciaLab.')
      setOs(lido)
      setPlano(await planejarImportOs(lido))
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não consegui ler o PDF.')
    } finally { setLendo(false) }
  }
  async function salvar() {
    if (!os || !plano) return
    setSalvando(true); setErro('')
    try { setResultado(await gravarImportOs(os, plano, profile?.id ?? null)); onSaved() }
    catch (e) { setErro(e instanceof Error ? e.message : 'Não consegui salvar.') }
    finally { setSalvando(false) }
  }

  return <Modal wide open={open} onClose={fechar} title="Importar OS do GerenciaLab (ficha de coleta em PDF)">
    {resultado ? <div className="space-y-4">
      <div className="flex items-start gap-3 rounded-2xl bg-teal-50 p-4 text-teal-900"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" /><div><div className="font-semibold">OS {os?.numeroOs} salva no CRM</div><ul className="mt-1 list-disc pl-5 text-sm">{resultado.resumo.map(r => <li key={r}>{r}</li>)}</ul></div></div>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={reset} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm">Importar outra</button>
        <Link to={`/ordens-servico/${resultado.osId}`} className="rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white">Abrir OS</Link>
      </div>
    </div> : <div className="space-y-5">
      <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-slate-200 p-6 text-center hover:border-teal-400 hover:bg-teal-50/40"
        onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); void ler(e.dataTransfer.files[0]) }}>
        {lendo ? <Loader2 className="h-7 w-7 animate-spin text-teal-700" /> : <FileUp className="h-7 w-7 text-teal-700" />}
        <span className="text-sm font-semibold text-slate-800">{lendo ? 'Lendo o PDF…' : arquivo || 'Escolha ou arraste a ficha de coleta (PDF)'}</span>
        <span className="text-xs text-slate-500">A ficha de coleta que o GerenciaLab gera para a OS. Nada é gravado antes de você conferir.</span>
        <input type="file" accept="application/pdf,.pdf" className="hidden" onChange={e => { void ler(e.target.files?.[0]); e.target.value = '' }} />
      </label>

      {erro && <div className="flex gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-700"><AlertTriangle className="h-4 w-4 shrink-0" />{erro}</div>}

      {os && plano && <>
        {[...os.avisos, ...(!plano.coletor && os.coletor ? [`Não achei o coletor "${os.coletor}" entre os usuários; a coleta fica sem coletor.`] : [])].map(a =>
          <div key={a} className="flex gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-800"><AlertTriangle className="h-4 w-4 shrink-0" />{a}</div>)}

        <section className="rounded-2xl border border-slate-200 p-4">
          <h4 className="font-semibold text-slate-800">OS {os.numeroOs}<Tag novo={!plano.os}>{plano.os ? `já existe · ${plano.os.status_os ?? ''} · será completada` : 'nova'}</Tag></h4>
          <div className="mt-3 grid gap-3 sm:grid-cols-4">
            <Campo label="Contrato">{os.contrato ? <>{os.contrato}<Tag novo={plano.acaoContrato !== 'existe'}>{TEXTO_CONTRATO[plano.acaoContrato]}</Tag></> : 'sem contrato'}</Campo>
            <Campo label="Coleta">{dt(os.coletaInicio)}{os.coletaFim && os.coletaFim !== os.coletaInicio ? ` até ${dt(os.coletaFim)}` : ''}</Campo>
            <Campo label="Coletor">{plano.coletor?.nome ?? os.coletor}</Campo>
            <Campo label="Transporte">{os.transporte}</Campo>
            <Campo label="Chuva em 24h">{os.chuva24h}</Campo>
            <Campo label="Acompanhamento">{os.acompanhamento}</Campo>
            <Campo label="Recebimento">{os.amostras[0] ? `${os.amostras[0].recebidoPor} · ${dt(os.amostras[0].recebidoEm)}${os.amostras[0].temperatura ? ` · ${os.amostras[0].temperatura}` : ''}` : ''}</Campo>
            <Campo label="Agenda">{plano.coleta ? (plano.coleta.status === 'COLETADA' ? 'coleta já registrada' : `coleta agendada de ${dt(plano.coleta.ocorrida_em)} será marcada como coletada`) : 'coleta será registrada'}</Campo>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 p-4">
          <h4 className="font-semibold text-slate-800">Cliente<Tag novo={!plano.cliente}>{plano.cliente ? 'já cadastrado' : 'novo'}</Tag></h4>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <Campo label="Razão social">{os.cliente.razaoSocial}</Campo>
            <Campo label={os.cliente.tipo === 'PF' ? 'CPF' : 'CNPJ'}>{os.cliente.documento}</Campo>
            <Campo label="Responsável">{os.cliente.responsavel}</Campo>
            <div className="sm:col-span-2"><Campo label="Endereço">{os.cliente.endereco}</Campo></div>
            <Campo label="Telefone">{os.cliente.telefone}</Campo>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 p-4">
          <h4 className="font-semibold text-slate-800">Amostras ({os.amostras.length})</h4>
          <div className="mt-3 space-y-2">{os.amostras.map((a, i) => {
            const porLab = a.parametros.reduce<Record<string, number>>((m, x) => { const k = x.laboratorio ?? 'sem índice'; m[k] = (m[k] ?? 0) + 1; return m }, {})
            return <div key={a.referencia} className="rounded-xl border border-slate-100 p-3 text-sm">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><b>{a.referencia}</b><span>{[a.grupo, a.matriz, a.descricao].filter(Boolean).join(' · ')}</span><span className="text-xs text-slate-500">coleta {dt(a.dataColeta)}</span><Tag novo={!plano.amostrasExistentes.has(a.referencia)}>{plano.amostrasExistentes.has(a.referencia) ? 'já cadastrada' : 'nova'}</Tag></div>
              {Object.keys(a.extras).length > 0 && <div className="mt-1 text-xs text-slate-500">{Object.entries(a.extras).map(([k, v]) => `${k} ${v}`).join(' · ')}</div>}
              <button type="button" onClick={() => setAbertos(x => ({ ...x, [i]: !x[i] }))} className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-teal-700">
                {a.parametros.length} parâmetros · {Object.entries(porLab).map(([l, n]) => `${l}: ${n}`).join(' · ')}<ChevronDown className={`h-3 w-3 transition ${abertos[i] ? 'rotate-180' : ''}`} />
              </button>
              {abertos[i] && <div className="mt-1 flex flex-wrap gap-1">{a.parametros.map((p, j) => <span key={j} className={`rounded-full px-2 py-0.5 text-xs ${p.laboratorio === 'MinasLab' ? 'bg-teal-50 text-teal-700' : p.laboratorio ? 'bg-indigo-50 text-indigo-700' : 'bg-amber-50 text-amber-700'}`}>{p.nome}</span>)}</div>}
            </div>
          })}</div>
        </section>

        <div className="sticky bottom-0 -mx-1 flex justify-end gap-2 bg-white/95 py-3">
          <button type="button" onClick={fechar} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm">Cancelar</button>
          <button type="button" disabled={salvando} onClick={() => void salvar()} className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
            {salvando && <Loader2 className="h-4 w-4 animate-spin" />}{salvando ? 'Salvando…' : plano.os ? 'Atualizar no CRM' : 'Salvar no CRM'}
          </button>
        </div>
      </>}
    </div>}
  </Modal>
}
