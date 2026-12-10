// Minhas coletas: tela do coletor (pensada para o celular). Mostra as coletas atrasadas, de hoje e dos
// próximos dias e permite fechar cada uma: Coletada (com fotos e observação) ou Não realizada (com motivo).
// Ao fechar, o banco marca o agendamento e faz a recorrência andar (gatilho coleta_fechamento).
import { useEffect, useMemo, useState } from 'react'
import { Camera, CheckCircle2, Clock3, Loader2, MapPin, Navigation, XCircle } from 'lucide-react'
import { PageShell } from '../../components/ui/PageShell'
import { Modal } from '../../components/ui/Modal'
import { supabase } from '../../services/supabase'
import { useAuth } from '../../hooks/useAuth'
import { syncAgendamento } from '../../lib/calendarSync'

type Coleta = {
  id: string; ocorrida_em: string | null; status: string | null; observacoes: string | null; endereco_evento: string | null
  agendamento_id: string | null; coletor_id: string | null; numero_os_referencia: string | null; realizada_pelo_cliente: boolean | null
  clientes: { nome_fantasia: string | null; razao_social: string | null; telefone_principal: string | null } | null
  contratos: { numero_contrato: string | null } | null
}
type Perfil = { id: string; nome: string }

const MOTIVOS = ['Cliente ausente / local fechado', 'Cliente pediu para remarcar', 'Sem acesso ao ponto de coleta', 'Problema com material ou veículo', 'Outro']

const diaBR = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' })
const hora = (s: string | null) => (s ? new Date(s).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }) : '—')
const dataCurta = (s: string | null) => (s ? new Date(s).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' }) : '—')

// Reduz a foto antes de enviar (celular tira fotos de 4–10 MB)
async function reduzirFoto(file: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file)
    const escala = Math.min(1, 1600 / Math.max(bmp.width, bmp.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bmp.width * escala); canvas.height = Math.round(bmp.height * escala)
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((ok, erro) => canvas.toBlob(b => (b ? ok(b) : erro(new Error('foto'))), 'image/jpeg', 0.8))
  } catch { return file }
}

export function MinhasColetas() {
  const { profile, hasPermission } = useAuth()
  const canWrite = hasPermission('crm.write')
  const [coletas, setColetas] = useState<Coleta[]>([])
  const [perfis, setPerfis] = useState<Perfil[]>([])
  const [coletor, setColetor] = useState<string>('')
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState('')
  const [fechando, setFechando] = useState<{ coleta: Coleta; tipo: 'OK' | 'NAO' } | null>(null)
  const [obs, setObs] = useState('')
  const [motivo, setMotivo] = useState(MOTIVOS[0])
  const [fotos, setFotos] = useState<File[]>([])
  const [salvando, setSalvando] = useState(false)

  useEffect(() => { if (profile?.id && !coletor) setColetor(profile.id) }, [profile?.id, coletor])

  async function load() {
    setLoading(true); setErro('')
    const ate = new Date(Date.now() + 8 * 86400000).toISOString()
    let q = supabase.from('coletas')
      .select('id,ocorrida_em,status,observacoes,endereco_evento,agendamento_id,coletor_id,numero_os_referencia,realizada_pelo_cliente,clientes(nome_fantasia,razao_social,telefone_principal),contratos(numero_contrato)')
      .is('deleted_at', null).eq('status', 'AGENDADA').lte('ocorrida_em', ate).order('ocorrida_em')
    if (coletor && coletor !== 'TODOS') q = q.eq('coletor_id', coletor)
    const [{ data, error }, p] = await Promise.all([q, supabase.from('profiles').select('id,nome').eq('ativo', true).order('nome')])
    if (error) setErro(error.message)
    setColetas((data ?? []) as unknown as Coleta[])
    setPerfis((p.data ?? []) as Perfil[])
    setLoading(false)
  }
  useEffect(() => { if (coletor) void load() }, [coletor]) // eslint-disable-line react-hooks/exhaustive-deps

  const hoje = diaBR(new Date())
  const grupos = useMemo(() => {
    const g: { titulo: string; cor: string; itens: Coleta[] }[] = [
      { titulo: 'Atrasadas', cor: 'text-red-700', itens: [] },
      { titulo: 'Hoje', cor: 'text-teal-800', itens: [] },
      { titulo: 'Próximos dias', cor: 'text-slate-700', itens: [] },
    ]
    for (const c of coletas) {
      const d = c.ocorrida_em ? diaBR(new Date(c.ocorrida_em)) : hoje
      g[d < hoje ? 0 : d === hoje ? 1 : 2].itens.push(c)
    }
    return g
  }, [coletas, hoje])

  function abrir(coleta: Coleta, tipo: 'OK' | 'NAO') { setFechando({ coleta, tipo }); setObs(''); setMotivo(MOTIVOS[0]); setFotos([]) }

  async function confirmar() {
    if (!fechando) return
    const { coleta, tipo } = fechando
    setSalvando(true); setErro('')
    try {
      const caminhos: string[] = []
      for (const [i, f] of fotos.entries()) {
        const path = `${coleta.id}/${Date.now()}-${i + 1}.jpg`
        const { error } = await supabase.storage.from('coletas-fotos').upload(path, await reduzirFoto(f), { contentType: 'image/jpeg' })
        if (error) throw new Error(`Foto ${i + 1}: ${error.message}`)
        caminhos.push(path)
      }
      const agora = new Date().toISOString()
      const nota = tipo === 'OK' ? obs.trim() : `Não realizada: ${motivo}${obs.trim() ? ` — ${obs.trim()}` : ''}`
      const { data, error } = await supabase.from('coletas').update({
        status: tipo === 'OK' ? 'COLETADA' : 'CANCELADA', concluida_em: agora, concluida_por: profile?.id ?? null,
        fotos: caminhos, motivo_nao_realizada: tipo === 'NAO' ? `${motivo}${obs.trim() ? ` — ${obs.trim()}` : ''}` : null,
        observacoes: [coleta.observacoes, nota && `[${new Date().toLocaleDateString('pt-BR')}] ${nota}`].filter(Boolean).join('\n'),
        updated_at: agora,
      }).eq('id', coleta.id).select('id')
      if (error) throw new Error(error.message)
      if (!data?.length) throw new Error('A coleta não foi salva: seu usuário não tem permissão para editar coletas.')
      if (coleta.agendamento_id) void syncAgendamento(coleta.agendamento_id) // atualiza o evento no Google Agenda
      setFechando(null)
      await load()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível salvar.')
    } finally { setSalvando(false) }
  }

  const mapa = (end: string | null) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(end ?? '')}`

  return <PageShell title="Minhas coletas" description="Coletas atrasadas, de hoje e dos próximos dias. Marque cada uma ao terminar.">
    <div className="flex flex-wrap items-end gap-3">
      <label className="min-w-[220px] flex-1 sm:flex-none"><span className="mb-1 block text-xs font-semibold text-slate-500">Coletor</span>
        <select value={coletor} onChange={e => setColetor(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm">
          {perfis.map(p => <option key={p.id} value={p.id}>{p.id === profile?.id ? `${p.nome} (eu)` : p.nome}</option>)}
          <option value="TODOS">Todos os coletores</option>
        </select>
      </label>
    </div>
    {erro && <div className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{erro}</div>}
    {loading ? <div className="rounded-2xl border bg-white p-8 text-center text-sm text-slate-500">Carregando…</div>
      : !coletas.length ? <div className="rounded-2xl border bg-white p-8 text-center text-sm text-slate-500"><CheckCircle2 className="mx-auto mb-2 h-8 w-8 text-teal-600" />Nenhuma coleta pendente para os próximos dias.</div>
      : grupos.filter(g => g.itens.length).map(g => <section key={g.titulo} className="space-y-2">
        <h3 className={`text-sm font-bold uppercase tracking-wide ${g.cor}`}>{g.titulo} · {g.itens.length}</h3>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{g.itens.map(c => {
          const nome = c.clientes?.nome_fantasia || c.clientes?.razao_social || 'Cliente'
          return <article key={c.id} className={`rounded-2xl border bg-white p-4 shadow-sm ${g.titulo === 'Atrasadas' ? 'border-red-200' : 'border-slate-200'}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0"><div className="font-semibold text-slate-900">{nome}</div>
                <div className="mt-0.5 flex items-center gap-1 text-xs text-slate-500"><Clock3 className="h-3.5 w-3.5" />{dataCurta(c.ocorrida_em)} às {hora(c.ocorrida_em)}</div></div>
              {(c.contratos?.numero_contrato || c.numero_os_referencia) && <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">{c.numero_os_referencia ? `OS ${c.numero_os_referencia}` : c.contratos?.numero_contrato}</span>}
            </div>
            {c.endereco_evento && <a href={mapa(c.endereco_evento)} target="_blank" rel="noreferrer" className="mt-2 flex gap-1.5 text-sm text-teal-800 underline-offset-2 hover:underline"><MapPin className="mt-0.5 h-4 w-4 shrink-0" />{c.endereco_evento}</a>}
            {c.observacoes && <p className="mt-2 whitespace-pre-line rounded-xl bg-slate-50 p-2 text-xs text-slate-600">{c.observacoes}</p>}
            {canWrite && <div className="mt-3 grid grid-cols-[1fr_1fr_auto] gap-2">
              <button onClick={() => abrir(c, 'OK')} className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-3 py-3 text-sm font-semibold text-white"><CheckCircle2 className="h-4 w-4" />Coletada</button>
              <button onClick={() => abrir(c, 'NAO')} className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-200 px-3 py-3 text-sm font-semibold text-red-700"><XCircle className="h-4 w-4" />Não realizada</button>
              {c.endereco_evento && <a href={mapa(c.endereco_evento)} target="_blank" rel="noreferrer" aria-label="Abrir no mapa" className="inline-flex items-center justify-center rounded-xl border border-slate-200 px-3 text-slate-600"><Navigation className="h-4 w-4" /></a>}
            </div>}
          </article>
        })}</div>
      </section>)}

    <Modal open={!!fechando} onClose={() => !salvando && setFechando(null)} title={fechando?.tipo === 'OK' ? 'Coleta realizada' : 'Coleta não realizada'}>
      {fechando && <div className="space-y-4">
        <p className="text-sm text-slate-600">{fechando.coleta.clientes?.nome_fantasia || fechando.coleta.clientes?.razao_social} · {dataCurta(fechando.coleta.ocorrida_em)} às {hora(fechando.coleta.ocorrida_em)}</p>
        {fechando.tipo === 'NAO' && <label className="block"><span className="mb-1 block text-sm font-medium">Motivo</span>
          <select value={motivo} onChange={e => setMotivo(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5">{MOTIVOS.map(m => <option key={m}>{m}</option>)}</select></label>}
        <label className="block"><span className="mb-1 block text-sm font-medium">Observação {fechando.tipo === 'OK' ? '(opcional)' : ''}</span>
          <textarea value={obs} onChange={e => setObs(e.target.value)} rows={3} placeholder={fechando.tipo === 'OK' ? 'Ex.: 2 frascos, cloro residual 0,5, coletado com o porteiro' : 'Detalhe o que aconteceu'} className="w-full rounded-xl border border-slate-200 px-3 py-2.5" /></label>
        <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-slate-300 p-3 text-sm text-slate-700">
          <Camera className="h-5 w-5 text-teal-700" /><span>{fotos.length ? `${fotos.length} foto(s) selecionada(s)` : 'Tirar ou anexar fotos (opcional)'}</span>
          <input type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={e => setFotos([...fotos, ...Array.from(e.target.files ?? [])].slice(0, 6))} />
        </label>
        <p className="text-xs text-slate-500">{fechando.tipo === 'OK' ? 'A recorrência do cliente já passa para a próxima data e o agendamento fica como realizado.' : 'O agendamento é cancelado e a recorrência volta para "A contatar" para reagendar.'}</p>
        <div className="flex justify-end gap-2">
          <button type="button" disabled={salvando} onClick={() => setFechando(null)} className="rounded-xl border px-4 py-2.5 text-sm">Voltar</button>
          <button type="button" disabled={salvando} onClick={() => void confirmar()} className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white ${fechando.tipo === 'OK' ? 'bg-teal-700' : 'bg-red-600'}`}>
            {salvando && <Loader2 className="h-4 w-4 animate-spin" />}{fechando.tipo === 'OK' ? 'Confirmar coleta' : 'Confirmar'}</button>
        </div>
      </div>}
    </Modal>
  </PageShell>
}
