// Pendências do cadastro de clientes: o que falta (CPF/CNPJ, telefone, e-mail, endereço, contato, responsável)
// e possíveis duplicados, com os clientes mais ativos primeiro. Permite passar a carteira de quem saiu.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { RefreshCw, Search, UserCheck } from 'lucide-react'
import { PageShell } from '../../components/ui/PageShell'
import { supabase } from '../../services/supabase'
import { useAuth } from '../../hooks/useAuth'

type Linha = { cliente_id: string; nome: string | null; documento: string | null; responsavel: string | null; ultima_atividade: string | null; pendencias: string[]; duplicado_de: string | null }
type Pessoa = { id: string; nome: string | null }
const TIPOS = ['Sem responsável ativo', 'Possível duplicado', 'Sem CPF/CNPJ', 'CPF/CNPJ inválido', 'Sem telefone', 'Sem e-mail', 'Sem endereço', 'Sem contato']
const cor = (p: string) => p === 'Possível duplicado' || p === 'CPF/CNPJ inválido' ? 'bg-rose-50 text-rose-700' : p === 'Sem responsável ativo' ? 'bg-violet-50 text-violet-700' : 'bg-amber-50 text-amber-800'

export function PendenciasCadastro() {
  const { hasPermission } = useAuth(), canWrite = hasPermission('crm.write')
  const [linhas, setLinhas] = useState<Linha[]>([]), [loading, setLoading] = useState(true), [erro, setErro] = useState(''), [msg, setMsg] = useState('')
  const [tipo, setTipo] = useState('TODAS'), [busca, setBusca] = useState(''), [ativos, setAtivos] = useState(true)
  const [pessoas, setPessoas] = useState<Pessoa[]>([]), [destino, setDestino] = useState(''), [salvando, setSalvando] = useState(false)

  const load = useCallback(async () => {
    setLoading(true); setErro('')
    const [r, p] = await Promise.all([supabase.rpc('crm_pendencias_cadastro'), supabase.from('profiles').select('id,nome').eq('ativo', true).order('nome')])
    if (r.error) setErro(r.error.message); else setLinhas((r.data ?? []) as Linha[])
    setPessoas((p.data ?? []) as Pessoa[])
    setLoading(false)
  }, [])
  useEffect(() => { void load() }, [load])

  const umAno = Date.now() - 365 * 864e5
  const base = useMemo(() => linhas.filter(l => !ativos || (l.ultima_atividade && new Date(l.ultima_atividade).getTime() > umAno)), [linhas, ativos, umAno])
  const contagem = useMemo(() => Object.fromEntries(TIPOS.map(t => [t, base.filter(l => l.pendencias.includes(t)).length])), [base])
  const lista = useMemo(() => {
    const q = busca.trim().toLowerCase()
    return base.filter(l => (tipo === 'TODAS' || l.pendencias.includes(tipo)) && (!q || `${l.nome} ${l.documento} ${l.responsavel}`.toLowerCase().includes(q)))
  }, [base, tipo, busca])

  async function passarCarteira() {
    const alvo = lista.filter(l => l.pendencias.includes('Sem responsável ativo'))
    const pessoa = pessoas.find(p => p.id === destino)
    if (!pessoa || !alvo.length) return
    if (!confirm(`Passar ${alvo.length} cliente(s) sem responsável ativo para ${pessoa.nome}?`)) return
    setSalvando(true); setMsg('')
    let feitos = 0
    for (let i = 0; i < alvo.length; i += 100) {
      const ids = alvo.slice(i, i + 100).map(l => l.cliente_id)
      const { data, error } = await supabase.from('clientes').update({ responsavel_comercial_id: destino, updated_at: new Date().toISOString() }).in('id', ids).select('id')
      if (error) { setErro(error.message); break }
      feitos += data?.length ?? 0
    }
    setSalvando(false); setMsg(`${feitos} cliente(s) passaram para ${pessoa.nome}.`)
    await load()
  }

  return <PageShell title="Pendências do cadastro" description="Clientes com dados faltando ou possivelmente duplicados. Corrija aos poucos: os mais ativos aparecem primeiro.">
    <section className="flex flex-wrap gap-2">
      <button type="button" onClick={() => setTipo('TODAS')} className={`rounded-full px-3 py-1.5 text-sm font-semibold ${tipo === 'TODAS' ? 'bg-teal-700 text-white' : 'border bg-white text-slate-600'}`}>Todas ({base.length})</button>
      {TIPOS.map(t => <button key={t} type="button" onClick={() => setTipo(t)} className={`rounded-full px-3 py-1.5 text-sm font-semibold ${tipo === t ? 'bg-teal-700 text-white' : 'border bg-white text-slate-600'}`}>{t} ({contagem[t] ?? 0})</button>)}
    </section>

    <section className="rounded-3xl border bg-white shadow-sm">
      <div className="flex flex-wrap items-center gap-3 border-b p-4">
        <div className="relative min-w-[240px] flex-1"><Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" /><input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar cliente, CPF/CNPJ ou responsável..." className="w-full rounded-xl border py-2.5 pl-9 pr-3 text-sm" /></div>
        <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={ativos} onChange={e => setAtivos(e.target.checked)} />Só clientes com movimento no último ano</label>
        <button type="button" onClick={() => void load()} className="inline-flex items-center gap-2 rounded-xl border px-3 py-2.5 text-sm"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Atualizar</button>
      </div>
      {canWrite && tipo === 'Sem responsável ativo' && lista.length > 0 && <div className="flex flex-wrap items-center gap-3 border-b bg-violet-50/50 p-4 text-sm">
        <UserCheck className="h-4 w-4 text-violet-700" /><span>Passar os {lista.length} cliente(s) desta lista para</span>
        <select value={destino} onChange={e => setDestino(e.target.value)} className="rounded-xl border bg-white px-3 py-2"><option value="">escolha a pessoa</option>{pessoas.map(p => <option key={p.id} value={p.id}>{p.nome}</option>)}</select>
        <button type="button" disabled={!destino || salvando} onClick={() => void passarCarteira()} className="rounded-xl bg-violet-700 px-4 py-2 font-semibold text-white disabled:opacity-50">{salvando ? 'Salvando…' : 'Passar carteira'}</button>
      </div>}
      {erro && <div className="m-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{erro}</div>}
      {msg && <div className="m-4 rounded-xl bg-teal-50 p-3 text-sm text-teal-800">{msg}</div>}
      <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-sm">
        <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-5 py-3">Cliente</th><th>CPF/CNPJ</th><th>Responsável</th><th>Último movimento</th><th>Pendências</th></tr></thead>
        <tbody className="divide-y">{loading && !linhas.length ? <tr><td colSpan={5} className="p-10 text-center text-slate-500">Carregando…</td></tr> : lista.slice(0, 300).map(l => <tr key={l.cliente_id} className="hover:bg-slate-50">
          <td className="px-5 py-3"><Link to={`/clientes/${l.cliente_id}`} className="font-semibold text-teal-700 hover:underline">{l.nome || 'Sem nome'}</Link>{l.duplicado_de && <div className="text-xs text-rose-700">Parecido com: {l.duplicado_de}</div>}</td>
          <td className="whitespace-nowrap">{l.documento || '—'}</td>
          <td>{l.responsavel || '—'}</td>
          <td className="whitespace-nowrap">{l.ultima_atividade ? new Date(l.ultima_atividade).toLocaleDateString('pt-BR') : '—'}</td>
          <td><div className="flex flex-wrap gap-1 py-2">{l.pendencias.map(p => <span key={p} className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${cor(p)}`}>{p}</span>)}</div></td>
        </tr>)}</tbody>
      </table></div>
      {!loading && lista.length === 0 && <div className="p-10 text-center text-slate-500">Nenhuma pendência neste filtro.</div>}
      {lista.length > 300 && <div className="border-t p-4 text-center text-xs text-slate-500">Mostrando 300 de {lista.length}. Use a busca ou os filtros.</div>}
    </section>
  </PageShell>
}
