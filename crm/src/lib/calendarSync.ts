// Envio dos agendamentos do CRM para o Google Agenda (função google-calendar-sync).
import { supabase } from '../services/supabase'

function comPrazo<T>(promise: Promise<T>, ms = 15000): Promise<T> {
  return Promise.race([promise, new Promise<T>((_, reject) => setTimeout(() => reject(new Error('Tempo esgotado.')), ms))])
}

/** Cria/atualiza o compromisso no Google Agenda. Devolve false se não conseguiu. */
export async function syncAgendamento(agendamentoId: string) {
  try {
    const { data, error } = await comPrazo(supabase.functions.invoke('google-calendar-sync', { body: { agendamento_id: agendamentoId } }))
    return !error && !(data as { error?: string } | null)?.error
  } catch {
    return false
  }
}

let ultimaRodada = 0
let rodando: Promise<number> | null = null

/**
 * Envia ao Google Agenda os agendamentos futuros que ainda não estão lá
 * (ex.: marcados em Clientes Recorrentes antes desta correção, ou quando o Google estava fora).
 * Roda no máximo a cada 10 minutos por aba. Devolve quantos foram enviados.
 */
export function syncPendentes(): Promise<number> {
  if (rodando) return rodando
  if (Date.now() - ultimaRodada < 10 * 60 * 1000) return Promise.resolve(0)
  ultimaRodada = Date.now()
  rodando = (async () => {
    const desde = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const { data, error } = await supabase.from('agendamentos').select('id')
      .is('deleted_at', null).eq('status', 'AGENDADO').is('external_calendar_id', null).gte('inicio', desde)
      .order('inicio').limit(60)
    if (error || !data?.length) return 0
    let enviados = 0
    for (const row of data) {
      if (await syncAgendamento(String(row.id))) enviados += 1
      else break // Google desconectado ou fora do ar: tenta de novo na próxima rodada
    }
    return enviados
  })().finally(() => { rodando = null })
  return rodando
}
