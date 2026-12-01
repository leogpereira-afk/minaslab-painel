// "Agenda do mês": imagem (PNG) com as visitas dos clientes recorrentes selecionados,
// para enviar pelo WhatsApp. Só lê dados; as edições da lista valem apenas para a imagem.
import { forwardRef, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Download, Loader2, Plus, Trash2 } from 'lucide-react'
import { toPng } from 'html-to-image'
import '@fontsource/manrope/latin-600.css'
import '@fontsource/manrope/latin-700.css'
import '@fontsource/manrope/latin-800.css'
import logoUrl from '../../assets/agenda-logo-minaslab.png'
import { Modal } from '../../components/ui/Modal'
import { supabase } from '../../services/supabase'

export type AgendaCliente = { clienteId: string; nome: string; proximaPrevisao: string | null }
export type AgendaVisita = { id: string; date: string; time: string; name: string }

const TZ = 'America/Sao_Paulo'
const GREEN = '#00B09F'
const NAVY = '#2B414C'
const BG = '#F3F7F7'
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const WEEKDAYS = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado']
const WIDTH = 1080

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const monthNow = () => {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit' }).formatToParts(new Date())
  return `${p.find(x => x.type === 'year')!.value}-${p.find(x => x.type === 'month')!.value}`
}
function brParts(iso: string) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso))
  const g = (t: string) => p.find(x => x.type === t)!.value
  return { date: `${g('year')}-${g('month')}-${g('day')}`, time: `${g('hour')}:${g('minute')}` }
}
// Limites do mês no fuso de Brasília (UTC-3, sem horário de verão desde 2019)
function monthRange(ym: string) {
  const [y, m] = ym.split('-').map(Number)
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
  return { from: `${ym}-01T00:00:00-03:00`, to: `${next}-01T00:00:00-03:00` }
}
const uid = () => Math.random().toString(36).slice(2, 10)
const monthLabel = (ym: string) => { const [y, m] = ym.split('-').map(Number); return `${cap(MONTHS[m - 1])} ${y}` }
const fileName = (ym: string) => { const [y, m] = ym.split('-').map(Number); return `agenda-${MONTHS[m - 1].normalize('NFD').replace(/[̀-ͯ]/g, '')}-${y}-minaslab.png` }

export function AgendaMesModal({ open, onClose, clientes }: { open: boolean; onClose: () => void; clientes: AgendaCliente[] }) {
  const [month, setMonth] = useState(monthNow)
  const [items, setItems] = useState<AgendaVisita[]>([])
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const imageRef = useRef<HTMLDivElement>(null)

  useEffect(() => { if (open) setMonth(monthNow()) }, [open])

  useEffect(() => {
    if (!open || !clientes.length) return
    let alive = true
    setLoading(true); setError('')
    const { from, to } = monthRange(month)
    void supabase.from('agendamentos').select('id,cliente_id,inicio,status')
      .in('cliente_id', clientes.map(c => c.clienteId)).is('deleted_at', null)
      .gte('inicio', from).lt('inicio', to).order('inicio')
      .then(({ data, error: e }) => {
        if (!alive) return
        setLoading(false)
        if (e) { setError(e.message); setItems([]); return }
        const rows = (data ?? []).filter(a => String(a.status ?? '').toUpperCase() !== 'CANCELADO')
        const names = new Map(clientes.map(c => [c.clienteId, c.nome]))
        const list: AgendaVisita[] = rows.map(a => { const p = brParts(String(a.inicio)); return { id: String(a.id), date: p.date, time: p.time, name: names.get(String(a.cliente_id)) ?? 'Cliente' } })
        const withVisit = new Set(rows.map(a => String(a.cliente_id)))
        for (const c of clientes) if (!withVisit.has(c.clienteId)) list.push({ id: uid(), date: c.proximaPrevisao?.slice(0, 7) === month ? c.proximaPrevisao : '', time: '', name: c.nome })
        setItems(list)
      })
    return () => { alive = false }
  }, [open, month, clientes])

  const valid = useMemo(() => items.filter(i => i.date.slice(0, 7) === month && i.name.trim()), [items, month])
  const incomplete = items.filter(i => !i.time || i.date.slice(0, 7) !== month).length
  const update = (id: string, patch: Partial<AgendaVisita>) => setItems(list => list.map(i => i.id === id ? { ...i, ...patch } : i))

  async function download() {
    if (!imageRef.current) return
    setBusy(true); setError('')
    try {
      await document.fonts.ready
      const node = imageRef.current
      const opts = { pixelRatio: 1.5, width: WIDTH, height: node.scrollHeight, cacheBust: true, backgroundColor: BG }
      await toPng(node, opts) // a primeira passada carrega fontes e logo (Safari)
      const url = await toPng(node, opts)
      const a = document.createElement('a')
      a.href = url
      a.download = fileName(month)
      document.body.appendChild(a); a.click(); a.remove()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível gerar a imagem.')
    } finally { setBusy(false) }
  }

  const [y, m] = month.split('-').map(Number)
  const options = Array.from({ length: 15 }, (_, i) => { const d = new Date(y, m - 1 + i - 6, 1); const v = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; return { v, l: monthLabel(v) } })

  return <Modal open={open} onClose={onClose} title="Agenda do mês" wide>
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <label><span className="mb-1 block text-xs font-semibold text-slate-500">Mês / ano</span>
            <select value={month} onChange={e => setMonth(e.target.value)} className="rounded-xl border bg-white px-3 py-2.5 text-sm">{options.map(o => <option key={o.v} value={o.v}>{o.l}</option>)}</select>
          </label>
          <span className="pb-2 text-sm text-slate-500">{clientes.length} cliente(s) selecionado(s)</span>
        </div>
        {error && <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
        {incomplete > 0 && !loading && <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{incomplete} visita(s) sem horário ou fora do mês. Complete antes de baixar: sem data no mês a visita não entra na imagem; sem horário aparece "A definir".</div>}
        <div className="rounded-2xl border">
          <div className="flex items-center justify-between border-b px-3 py-2 text-xs font-semibold uppercase text-slate-500"><span>Visitas (edite à vontade — não altera o sistema)</span>{loading && <Loader2 className="h-4 w-4 animate-spin" />}</div>
          <div className="divide-y">
            {items.map(i => <div key={i.id} className="grid grid-cols-[1fr_auto] gap-2 p-2 sm:grid-cols-[140px_100px_1fr_auto]">
              <input type="date" value={i.date} onChange={e => update(i.id, { date: e.target.value })} className={`rounded-lg border px-2 py-1.5 text-sm ${i.date.slice(0, 7) !== month ? 'border-amber-400 bg-amber-50' : ''}`} />
              <input type="time" value={i.time} onChange={e => update(i.id, { time: e.target.value })} className={`rounded-lg border px-2 py-1.5 text-sm ${!i.time ? 'border-amber-400 bg-amber-50' : ''}`} />
              <input value={i.name} onChange={e => update(i.id, { name: e.target.value })} className="col-span-1 rounded-lg border px-2 py-1.5 text-sm sm:col-span-1" />
              <button onClick={() => setItems(list => list.filter(x => x.id !== i.id))} title="Tirar da imagem" className="rounded-lg border p-2 text-slate-500"><Trash2 className="h-4 w-4" /></button>
            </div>)}
            {!items.length && !loading && <p className="p-4 text-sm text-slate-500">Nenhuma visita neste mês.</p>}
          </div>
          <button onClick={() => setItems(list => [...list, { id: uid(), date: `${month}-01`, time: '', name: '' }])} className="m-2 inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-sm font-semibold text-teal-700"><Plus className="h-4 w-4" />Adicionar visita</button>
        </div>
      </div>
      <div className="space-y-3">
        <div className="text-xs font-semibold uppercase text-slate-500">Pré-visualização</div>
        <ScaledPreview><AgendaImagem ref={imageRef} month={month} visitas={valid} /></ScaledPreview>
      </div>
    </div>
    <div className="sticky bottom-0 -mx-1 mt-4 flex justify-end gap-2 border-t bg-white px-1 pt-3">
      <button onClick={onClose} className="rounded-xl border px-4 py-2.5 text-sm">Fechar</button>
      <button onClick={() => void download()} disabled={busy || !valid.length} className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}Baixar PNG</button>
    </div>
  </Modal>
}

// Mostra a imagem de 1080 px reduzida para caber na coluna.
function ScaledPreview({ children }: { children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0.3)
  const [h, setH] = useState(0)
  useLayoutEffect(() => {
    const measure = () => { if (!box.current || !inner.current) return; const s = box.current.clientWidth / WIDTH; setScale(s); setH(inner.current.scrollHeight * s) }
    measure()
    const ro = new ResizeObserver(measure)
    if (box.current) ro.observe(box.current)
    if (inner.current) ro.observe(inner.current)
    return () => ro.disconnect()
  }, [])
  return <div ref={box} className="w-full overflow-hidden rounded-2xl border shadow-sm" style={{ height: h || undefined }}>
    <div ref={inner} style={{ width: WIDTH, transform: `scale(${scale})`, transformOrigin: 'top left' }}>{children}</div>
  </div>
}

export const AgendaImagem = forwardRef<HTMLDivElement, { month: string; visitas: AgendaVisita[] }>(function AgendaImagem({ month, visitas }, ref) {
  const [y, m] = month.split('-').map(Number)
  const days = useMemo(() => {
    const map = new Map<string, AgendaVisita[]>()
    for (const v of visitas) map.set(v.date, [...(map.get(v.date) ?? []), v])
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, list]) => ({ date, list: list.sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99') || a.name.localeCompare(b.name, 'pt-BR')) }))
  }, [visitas])
  const abbr = MONTHS[m - 1].slice(0, 3).toUpperCase()
  return <div ref={ref} style={{ width: WIDTH, background: BG, fontFamily: 'Manrope, sans-serif', color: NAVY }}>
    <div style={{ background: '#fff', padding: '64px 72px 48px', textAlign: 'center', borderBottom: `12px solid ${GREEN}` }}>
      <img src={logoUrl} alt="MinasLab" style={{ width: 460, height: 'auto', display: 'block', margin: '0 auto' }} />
      <div style={{ marginTop: 44, fontSize: 26, fontWeight: 800, letterSpacing: '0.42em', color: GREEN, paddingLeft: '0.42em' }}>AGENDA</div>
      <div style={{ marginTop: 6, fontSize: 84, fontWeight: 800, lineHeight: 1.05, color: NAVY }}>{cap(MONTHS[m - 1])} {y}</div>
    </div>
    <div style={{ padding: '48px 56px 56px', display: 'flex', flexDirection: 'column', gap: 24 }}>
      {days.map(({ date, list }) => {
        const d = new Date(`${date}T12:00:00`)
        return <div key={date} style={{ display: 'flex', background: '#fff', borderRadius: 28, overflow: 'hidden', boxShadow: '0 6px 18px rgba(43,65,76,0.08)' }}>
          <div style={{ width: 220, flexShrink: 0, background: NAVY, color: '#fff', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '28px 12px' }}>
            <div style={{ fontSize: 92, fontWeight: 800, lineHeight: 1 }}>{String(d.getDate()).padStart(2, '0')}</div>
            <div style={{ marginTop: 6, fontSize: 30, fontWeight: 800, color: GREEN, letterSpacing: '0.12em' }}>{abbr}</div>
            <div style={{ marginTop: 8, fontSize: 22, fontWeight: 600, color: '#C9D6DB' }}>{WEEKDAYS[d.getDay()]}</div>
          </div>
          <div style={{ flex: 1, padding: '14px 40px', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
            {list.map((v, i) => <div key={v.id} style={{ display: 'flex', alignItems: 'center', gap: 28, padding: '22px 0', borderTop: i ? '2px solid #E3EBEC' : 'none' }}>
              <div style={{ width: 130, flexShrink: 0, fontSize: 36, fontWeight: 800, color: GREEN }}>{v.time || <span style={{ fontSize: 24 }}>A definir</span>}</div>
              <div style={{ fontSize: 32, fontWeight: 700, color: NAVY, lineHeight: 1.25 }}>{v.name}</div>
            </div>)}
          </div>
        </div>
      })}
      {!days.length && <div style={{ background: '#fff', borderRadius: 28, padding: 48, textAlign: 'center', fontSize: 30, fontWeight: 600, color: '#7A8E96' }}>Nenhuma visita no mês</div>}
      <div style={{ marginTop: 16, display: 'flex', gap: 22, alignItems: 'flex-start', background: '#FFF6E0', border: '3px solid #E9B949', borderRadius: 24, padding: '30px 36px' }}>
        <svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="#C98A00" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: 2 }}><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" /></svg>
        <div style={{ fontSize: 28, fontWeight: 600, lineHeight: 1.4, color: NAVY }}><b style={{ fontWeight: 800 }}>Atenção:</b> os horários podem sofrer alterações. Caso haja algum imprevisto, avisaremos com antecedência.</div>
      </div>
    </div>
  </div>
})
