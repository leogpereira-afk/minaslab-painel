// Contatos de um cliente: os cadastrados nele e os solicitantes ligados a ele (contato_empresas),
// já que um solicitante (consultoria, contador) pode atender várias empresas.
import { supabase } from '../services/supabase'

export async function contatosDoCliente<T>(clienteId: string, colunas: string, ordem = 'nome'): Promise<T[]> {
  const { data: links } = await supabase.from('contato_empresas').select('contato_id').eq('cliente_id', clienteId).limit(1000)
  const ids = [...new Set(((links ?? []) as { contato_id: string }[]).map(l => l.contato_id))]
  const filtro = ids.length ? `cliente_id.eq.${clienteId},id.in.(${ids.join(',')})` : `cliente_id.eq.${clienteId}`
  const { data } = await supabase.from('contatos').select(colunas).is('deleted_at', null).or(filtro).order(ordem)
  return (data ?? []) as T[]
}
