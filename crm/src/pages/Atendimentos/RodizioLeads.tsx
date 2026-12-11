// Distribuição automática dos atendimentos novos: quem entra no rodízio.
// Ordem usada pelo banco: responsável do cliente já ligado > responsável do cliente dono do telefone/e-mail > rodízio.
import { useEffect, useState } from 'react'
import { Shuffle } from 'lucide-react'
import { Modal } from '../../components/ui/Modal'
import { supabase } from '../../services/supabase'
import { useAuth } from '../../hooks/useAuth'

type Pessoa = { id: string; nome: string | null }

export function RodizioLeads({ onDistribuido }: { onDistribuido: () => void }) {
  const { hasPermission, profile } = useAuth()
  const [open, setOpen] = useState(false), [pessoas, setPessoas] = useState<Pessoa[]>([]), [sel, setSel] = useState<string[]>([]), [ativo, setAtivo] = useState(true)
  const [msg, setMsg] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    void Promise.all([supabase.from('profiles').select('id,nome').eq('ativo', true).order('nome'), supabase.from('crm_config').select('valor').eq('chave', 'leads_rodizio').maybeSingle()])
      .then(([p, c]) => {
        setPessoas((p.data ?? []) as Pessoa[])
        const v = (c.data?.valor ?? {}) as { pessoas?: string[]; ativo?: boolean }
        setSel(v.pessoas ?? []); setAtivo(v.ativo ?? true)
      })
  }, [open])
  if (!hasPermission('crm.write')) return null

  async function salvar(distribuir: boolean) {
    setBusy(true); setMsg('')
    const { error } = await supabase.from('crm_config').upsert({ chave: 'leads_rodizio', valor: { pessoas: sel, ativo }, atualizado_em: new Date().toISOString(), atualizado_por: profile?.id ?? null })
    if (error) { setMsg(error.message); setBusy(false); return }
    if (distribuir) {
      const { data, error: e2 } = await supabase.rpc('leads_distribuir_sem_responsavel')
      setMsg(e2 ? e2.message : `${Number(data ?? 0)} atendimento(s) em aberto sem responsável foram distribuídos.`)
      onDistribuido()
    } else setMsg('Rodízio salvo. Os próximos atendimentos já entram distribuídos.')
    setBusy(false)
  }
  const ordem = (id: string) => sel.indexOf(id)

  return <>
    <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 rounded-lg border bg-white px-3 py-2 text-xs font-semibold text-slate-700"><Shuffle className="h-3.5 w-3.5" />Rodízio de atendimentos</button>
    <Modal open={open} onClose={() => setOpen(false)} title="Distribuição automática de atendimentos">
      <div className="space-y-4 text-sm">
        <p className="text-slate-600">Todo atendimento novo (WhatsApp ou e-mail) já chega com responsável: primeiro quem cuida do cliente (se o telefone ou e-mail já é de um cliente); se for um contato novo, vai para quem está no rodízio e recebeu menos atendimentos nas últimas 24 horas.</p>
        <label className="flex items-center gap-2 font-medium"><input type="checkbox" checked={ativo} onChange={e => setAtivo(e.target.checked)} />Rodízio ligado</label>
        <div className="grid gap-2 sm:grid-cols-2">{pessoas.map(p => <label key={p.id} className="flex items-center gap-2 rounded-lg border p-2"><input type="checkbox" checked={sel.includes(p.id)} onChange={e => setSel(s => e.target.checked ? [...s, p.id] : s.filter(x => x !== p.id))} />{p.nome}{ordem(p.id) >= 0 && <span className="ml-auto text-xs text-slate-400">{ordem(p.id) + 1}º</span>}</label>)}</div>
        {msg && <div className="rounded-lg bg-teal-50 p-3 text-teal-800">{msg}</div>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" disabled={busy} onClick={() => void salvar(false)} className="rounded-xl border px-4 py-2.5 disabled:opacity-50">Salvar</button>
          <button type="button" disabled={busy} onClick={() => void salvar(true)} className="rounded-xl bg-teal-700 px-4 py-2.5 font-semibold text-white disabled:opacity-50">Salvar e distribuir os que estão sem responsável</button>
        </div>
      </div>
    </Modal>
  </>
}
