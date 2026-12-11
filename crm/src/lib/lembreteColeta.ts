// Lembrete de coleta para o cliente: monta a mensagem e abre o WhatsApp já preenchido.
import { supabase } from '../services/supabase'
import { contatosDoCliente } from './contatosDoCliente'

export function linkWhatsApp(telefone: string, texto: string) {
  let d = telefone.replace(/\D/g, '')
  if (d.length === 10 || d.length === 11) d = `55${d}`
  return `https://wa.me/${d}?text=${encodeURIComponent(texto)}`
}

export function mensagemLembrete(nome: string | null, quando: string, endereco?: string | null) {
  const d = new Date(quando)
  const hoje = new Date(), amanha = new Date(Date.now() + 864e5)
  const mesmoDia = (a: Date, b: Date) => a.toLocaleDateString('pt-BR') === b.toLocaleDateString('pt-BR')
  const dia = mesmoDia(d, hoje) ? 'hoje' : mesmoDia(d, amanha) ? 'amanhã' : `no dia ${d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' })}`
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  return `Olá${nome ? `, ${nome}` : ''}! Aqui é da MinasLab. Passando para confirmar a coleta de amostras agendada para ${dia}, por volta das ${hora}${endereco ? `, no endereço ${endereco}` : ''}. Está tudo certo para recebermos nossa equipe? Se precisar remarcar, é só responder esta mensagem.`
}

/** Telefone para o lembrete: contato principal do cliente (WhatsApp, depois telefone); se não houver, o do cadastro. */
export async function telefoneDoCliente(clienteId: string): Promise<{ telefone: string; nome: string | null } | null> {
  type Ct = { nome: string | null; telefone: string | null; whatsapp: string | null; principal: boolean | null; ativo: boolean | null }
  const valido = (f: string | null) => !!f && f.replace(/\D/g, '').length >= 10
  const lista = (await contatosDoCliente<Ct>(clienteId, 'nome,telefone,whatsapp,principal,ativo'))
    .filter(c => c.ativo !== false).sort((a, b) => Number(!!b.principal) - Number(!!a.principal))
  for (const c of lista) {
    const fone = valido(c.whatsapp) ? c.whatsapp : valido(c.telefone) ? c.telefone : null
    if (fone) return { telefone: fone, nome: c.nome?.split(' ')[0] ?? null }
  }
  const { data } = await supabase.from('clientes').select('telefone_principal').eq('id', clienteId).maybeSingle()
  return valido(data?.telefone_principal ?? null) ? { telefone: data!.telefone_principal as string, nome: null } : null
}
