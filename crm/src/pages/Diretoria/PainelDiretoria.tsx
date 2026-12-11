// Painel da diretoria: números do mês e, principalmente, o que precisa de atenção — cada número leva à tela onde se resolve.
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { PageShell } from '../../components/ui/PageShell'
import { supabase } from '../../services/supabase'

type Pessoa = { nome: string; enviadas: number; aprovadas: number; aprovadas_valor: number; abertas: number }
type Painel = {
  periodo: { inicio: string; fim: string }
  propostas: { enviadas: number; enviadas_valor: number; aprovadas: number; aprovadas_valor: number; aprovadas_ant_valor: number; recusadas: number; abertas: number; abertas_valor: number; paradas_7d: number; taxa_90d: number | null; por_comercial: Pessoa[] }
  atendimentos: { novos: number; abertos: number; sem_responsavel: number }
  operacao: { os_abertas: number; os_concluidas: number; coletas_feitas: number; coletas_hoje: number; coletas_atrasadas: number; amostras: number }
  contratos: { ativos: number; vencendo_30d: number; vencidos: number; pre_cadastro: number }
  licitacoes: { triagem: number; em_andamento: number; sessoes_7d: number; ganhas: number }
  tarefas: { nome: string; pendentes: number; atrasadas: number }[]
}
const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
const mesAtual = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(0, 7)

function Numero({ rotulo, valor, detalhe, para, alerta = false }: { rotulo: string; valor: string | number; detalhe?: string; para: string; alerta?: boolean }) {
  return <Link to={para} className={`block rounded-2xl border p-4 transition hover:-translate-y-0.5 hover:shadow-md ${alerta ? 'border-rose-200 bg-rose-50/60' : 'bg-white'}`}>
    <div className="text-xs text-slate-500">{rotulo}</div>
    <div className={`mt-1 text-2xl font-bold ${alerta ? 'text-rose-700' : 'text-slate-900'}`}>{valor}</div>
    {detalhe && <div className="mt-0.5 text-xs text-slate-500">{detalhe}</div>}
  </Link>
}
function Bloco({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return <section><h3 className="mb-2 text-sm font-bold uppercase tracking-wide text-slate-500">{titulo}</h3><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{children}</div></section>
}

export function PainelDiretoria() {
  const [mes, setMes] = useState(mesAtual()), [d, setD] = useState<Painel | null>(null), [erro, setErro] = useState(''), [loading, setLoading] = useState(true)
  const load = useCallback(async () => {
    setLoading(true)
    const [a, m] = mes.split('-').map(Number)
    const fim = new Date(a, m, 0).getDate()
    const { data, error } = await supabase.rpc('crm_painel_diretoria', { p_inicio: `${mes}-01`, p_fim: `${mes}-${String(fim).padStart(2, '0')}` })
    if (error) setErro(error.message); else { setErro(''); setD(data as Painel) }
    setLoading(false)
  }, [mes])
  useEffect(() => { void load() }, [load])

  const atencao = d ? [
    d.propostas.paradas_7d > 0 && { t: `${d.propostas.paradas_7d} propostas enviadas há mais de 7 dias sem resposta`, para: '/propostas' },
    d.atendimentos.sem_responsavel > 0 && { t: `${d.atendimentos.sem_responsavel} atendimentos em aberto sem responsável`, para: '/atendimentos' },
    d.operacao.coletas_atrasadas > 0 && { t: `${d.operacao.coletas_atrasadas} coletas agendadas que já passaram da data sem fechamento`, para: '/coletas' },
    d.contratos.vencidos > 0 && { t: `${d.contratos.vencidos} contratos ativos com vigência vencida`, para: '/contratos' },
    d.licitacoes.triagem > 0 && { t: `${d.licitacoes.triagem} oportunidades de licitação aguardando triagem`, para: '/licitacoes' },
    d.contratos.pre_cadastro > 0 && { t: `${d.contratos.pre_cadastro} contratos em pré-cadastro (proposta aprovada, contrato não completado)`, para: '/contratos' },
  ].filter((x): x is { t: string; para: string } => !!x) : []
  const variacao = d && d.propostas.aprovadas_ant_valor ? Math.round(100 * (d.propostas.aprovadas_valor - d.propostas.aprovadas_ant_valor) / d.propostas.aprovadas_ant_valor) : null

  return <PageShell title="Painel da diretoria" description="O mês em números e o que precisa de atenção. Clique em qualquer número para ir à tela correspondente."
    action={<div className="flex items-center gap-2"><input type="month" value={mes} onChange={e => setMes(e.target.value || mesAtual())} className="rounded-xl border px-3 py-2 text-sm" /><button type="button" onClick={() => void load()} className="rounded-xl border p-2.5" title="Atualizar"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /></button></div>}>
    {erro && <div className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{erro}</div>}
    {d && <div className="space-y-6">
      {atencao.length > 0 && <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
        <h3 className="flex items-center gap-2 font-bold text-amber-900"><AlertTriangle className="h-4 w-4" />Precisa de atenção</h3>
        <ul className="mt-2 grid gap-1.5 text-sm md:grid-cols-2">{atencao.map(a => <li key={a.t}><Link to={a.para} className="text-amber-900 underline-offset-2 hover:underline">• {a.t}</Link></li>)}</ul>
      </section>}

      <Bloco titulo="Comercial">
        <Numero rotulo="Propostas aprovadas no mês" valor={brl(d.propostas.aprovadas_valor)} detalhe={`${d.propostas.aprovadas} propostas${variacao != null ? ` · ${variacao >= 0 ? '+' : ''}${variacao}% vs. mês anterior` : ''}`} para="/propostas" />
        <Numero rotulo="Propostas enviadas no mês" valor={d.propostas.enviadas} detalhe={brl(d.propostas.enviadas_valor)} para="/propostas" />
        <Numero rotulo="Em aberto (aguardando cliente)" valor={brl(d.propostas.abertas_valor)} detalhe={`${d.propostas.abertas} propostas · ${d.propostas.paradas_7d} paradas há +7 dias`} para="/propostas" alerta={d.propostas.paradas_7d > 20} />
        <Numero rotulo="Conversão (últimos 90 dias)" valor={d.propostas.taxa_90d != null ? `${d.propostas.taxa_90d}%` : '—'} detalhe="aprovadas ÷ enviadas" para="/relatorios" />
        <Numero rotulo="Atendimentos novos no mês" valor={d.atendimentos.novos} detalhe={`${d.atendimentos.abertos} em aberto`} para="/atendimentos" />
        <Numero rotulo="Atendimentos sem responsável" valor={d.atendimentos.sem_responsavel} detalhe="configure o rodízio em Atendimentos" para="/atendimentos" alerta={d.atendimentos.sem_responsavel > 0} />
      </Bloco>

      <Bloco titulo="Operação">
        <Numero rotulo="Coletas realizadas no mês" valor={d.operacao.coletas_feitas} detalhe={`${d.operacao.coletas_hoje} agendadas para hoje`} para="/coletas" />
        <Numero rotulo="Coletas atrasadas" valor={d.operacao.coletas_atrasadas} detalhe="agendadas, data já passou" para="/minhas-coletas" alerta={d.operacao.coletas_atrasadas > 0} />
        <Numero rotulo="OS em aberto" valor={d.operacao.os_abertas} detalhe={`${d.operacao.os_concluidas} concluídas no mês`} para="/ordens-servico" />
        <Numero rotulo="Amostras recebidas no mês" valor={d.operacao.amostras} para="/amostras-parametros" />
      </Bloco>

      <Bloco titulo="Contratos e licitações">
        <Numero rotulo="Contratos ativos" valor={d.contratos.ativos} detalhe={`${d.contratos.vencendo_30d} vencem em 30 dias`} para="/contratos" />
        <Numero rotulo="Contratos vencidos (ainda ativos)" valor={d.contratos.vencidos} detalhe="renovar ou encerrar" para="/contratos" alerta={d.contratos.vencidos > 0} />
        <Numero rotulo="Licitações para triar" valor={d.licitacoes.triagem} detalhe={`${d.licitacoes.em_andamento} em andamento · ${d.licitacoes.sessoes_7d} sessões em 7 dias`} para="/licitacoes" alerta={d.licitacoes.triagem > 0} />
        <Numero rotulo="Licitações ganhas no mês" valor={d.licitacoes.ganhas} para="/licitacoes" />
      </Bloco>

      <section className="grid gap-5 xl:grid-cols-2">
        <div className="rounded-2xl border bg-white p-4">
          <h3 className="mb-2 font-bold">Por comercial</h3>
          <table className="w-full text-sm"><thead className="text-left text-xs uppercase text-slate-500"><tr><th className="py-1.5">Pessoa</th><th className="text-right">Enviadas</th><th className="text-right">Aprovadas</th><th className="text-right">Valor aprovado</th><th className="text-right">Em aberto</th></tr></thead>
            <tbody className="divide-y">{d.propostas.por_comercial.map(p => <tr key={p.nome}><td className="py-1.5">{p.nome}</td><td className="text-right">{p.enviadas}</td><td className="text-right">{p.aprovadas}</td><td className="text-right font-semibold">{brl(p.aprovadas_valor)}</td><td className="text-right">{p.abertas}</td></tr>)}</tbody></table>
        </div>
        <div className="rounded-2xl border bg-white p-4">
          <h3 className="mb-2 font-bold">Tarefas pendentes por pessoa</h3>
          <table className="w-full text-sm"><thead className="text-left text-xs uppercase text-slate-500"><tr><th className="py-1.5">Pessoa</th><th className="text-right">Pendentes</th><th className="text-right">Atrasadas</th></tr></thead>
            <tbody className="divide-y">{d.tarefas.map(t => <tr key={t.nome}><td className="py-1.5"><Link to="/tarefas" className="hover:underline">{t.nome}</Link></td><td className="text-right">{t.pendentes}</td><td className={`text-right font-semibold ${t.atrasadas ? 'text-rose-700' : ''}`}>{t.atrasadas}</td></tr>)}</tbody></table>
        </div>
      </section>
    </div>}
  </PageShell>
}
