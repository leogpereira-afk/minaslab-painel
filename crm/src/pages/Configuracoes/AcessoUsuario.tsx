// Acesso de uma pessoa no CRM (Configurações > Acessos > editar usuário), no mesmo modelo do painel:
// o papel marca o padrão e aqui se ajusta o que ela pode fazer e quais telas aparecem no menu.
// As permissões valem no banco (cada gravação é conferida); as telas só escondem o item do menu.
import { dashboard, groups, type MenuItem } from '../../config/menu'

const PERMISSOES: { titulo: string; itens: [string, string, string][] }[] = [
  { titulo: 'Consultar', itens: [
    ['crm.read', 'Ver o CRM', 'Clientes, atendimentos, propostas, agenda, coletas, pós-venda.'],
    ['operational.read', 'Ver contratos, OS e amostras', 'Dados operacionais vindos do GerenciaLab.'],
  ] },
  { titulo: 'Alterar', itens: [
    ['crm.write', 'Criar e editar no CRM', 'Clientes, contatos, atendimentos, propostas, agendamentos, coletas, recorrentes.'],
    ['crm.deactivate', 'Inativar e excluir registros', 'Tirar clientes, propostas e coletas de circulação.'],
    ['operational.import', 'Editar contratos, OS e amostras', 'Inclui periodicidade do contrato e dados da OS.'],
    ['imports.manage', 'Importar planilhas', 'Tela Importações (GerenciaLab).'],
  ] },
  { titulo: 'Administração', itens: [
    ['admin.manage', 'Acessos e configurações', 'Esta tela: usuários, permissões, listas e laboratórios.'],
    ['audit.read', 'Auditoria', 'Histórico de quem alterou o quê.'],
  ] },
]
const NOME_PERMISSAO = Object.fromEntries(PERMISSOES.flatMap(g => g.itens.map(([c, n]) => [c, n])))

/** Permissões finais da pessoa: as do papel, mais as liberadas, menos as retiradas. */
export function permissoesEfetivas(papel: string[], ajustes: Record<string, boolean> | undefined) {
  const set = new Set(papel)
  for (const [codigo, permitido] of Object.entries(ajustes ?? {})) { if (permitido) set.add(codigo); else set.delete(codigo) }
  return [...set].sort()
}

export function AcessoUsuario({ papel, permissoes, telasOcultas, proprio, onChange }: {
  papel: string[]
  permissoes: string[]
  telasOcultas: string[]
  proprio: boolean
  onChange: (permissoes: string[], telasOcultas: string[]) => void
}) {
  const tem = new Set(permissoes)
  const doPapel = new Set(papel)
  const ocultas = new Set(telasOcultas)
  const liberada = (item: MenuItem) => item[3].some(c => tem.has(c))

  function togglePermissao(codigo: string) {
    if (proprio && codigo === 'admin.manage') return
    const next = new Set(tem)
    if (next.has(codigo)) next.delete(codigo); else next.add(codigo)
    onChange([...next].sort(), telasOcultas)
  }
  function toggleTela(path: string) {
    if (proprio && path === '/configuracoes') return
    const next = new Set(ocultas)
    if (next.has(path)) next.delete(path); else next.add(path)
    onChange(permissoes, [...next].sort())
  }
  function marcarGrupo(itens: MenuItem[], mostrar: boolean) {
    const next = new Set(ocultas)
    for (const it of itens) { if (proprio && it[1] === '/configuracoes') continue; if (mostrar) next.delete(it[1]); else next.add(it[1]) }
    onChange(permissoes, [...next].sort())
  }
  const ajustadas = PERMISSOES.flatMap(g => g.itens.map(([c]) => c)).filter(c => tem.has(c) !== doPapel.has(c))

  return <div className="space-y-5">
    <section className="rounded-2xl border border-slate-200 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="font-semibold text-slate-800">O que pode fazer</h4>
        {ajustadas.length > 0
          ? <button type="button" onClick={() => onChange([...papel].sort(), telasOcultas)} className="text-xs font-semibold text-teal-700 hover:underline">Voltar ao padrão do papel</button>
          : <span className="text-xs text-slate-500">Igual ao padrão do papel</span>}
      </div>
      <div className="mt-3 grid gap-4 md:grid-cols-3">
        {PERMISSOES.map(g => <div key={g.titulo}>
          <div className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">{g.titulo}</div>
          <div className="space-y-2">
            {g.itens.map(([codigo, nome, ajuda]) => {
              const bloqueado = proprio && codigo === 'admin.manage'
              const diferente = tem.has(codigo) !== doPapel.has(codigo)
              return <label key={codigo} className={`flex gap-2.5 rounded-xl px-2 py-1.5 ${bloqueado ? 'opacity-60' : 'cursor-pointer hover:bg-slate-50'}`}>
                <input type="checkbox" checked={tem.has(codigo)} disabled={bloqueado} onChange={() => togglePermissao(codigo)} className="mt-0.5 h-4 w-4 shrink-0 accent-teal-700" />
                <span className="min-w-0">
                  <span className="text-sm font-medium text-slate-800">{nome}</span>
                  {diferente && <span className="ml-1.5 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">{tem.has(codigo) ? 'liberado' : 'retirado'}</span>}
                  <span className="block text-xs text-slate-500">{bloqueado ? 'Você não pode tirar este acesso de si mesmo.' : ajuda}</span>
                </span>
              </label>
            })}
          </div>
        </div>)}
      </div>
    </section>

    <section className="rounded-2xl border border-slate-200 p-4">
      <h4 className="font-semibold text-slate-800">Telas que aparecem no menu</h4>
      <p className="mt-0.5 text-xs text-slate-500">Desmarque para esconder do menu desta pessoa. Telas em cinza dependem de uma permissão acima.</p>
      <div className="mt-3 grid gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-4">
        {[['Início', [dashboard]] as const, ...groups].map(([titulo, itens]) => {
          const disponiveis = itens.filter(liberada)
          const todasVisiveis = disponiveis.every(it => !ocultas.has(it[1]))
          return <div key={titulo}>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-800">{titulo}</span>
              {disponiveis.length > 1 && <button type="button" onClick={() => marcarGrupo(disponiveis, !todasVisiveis)} className="text-[11px] font-semibold text-teal-700 hover:underline">{todasVisiveis ? 'nenhuma' : 'todas'}</button>}
            </div>
            <div className="space-y-1">
              {itens.map(item => {
                const ok = liberada(item)
                const bloqueado = !ok || (proprio && item[1] === '/configuracoes')
                return <label key={item[1]} className={`flex gap-2 rounded-lg px-1 py-1 ${ok ? 'cursor-pointer hover:bg-slate-50' : ''}`}>
                  <input type="checkbox" checked={ok && !ocultas.has(item[1])} disabled={bloqueado} onChange={() => toggleTela(item[1])} className="mt-0.5 h-4 w-4 shrink-0 accent-teal-700" />
                  <span className={`text-sm ${ok ? 'text-slate-700' : 'text-slate-400'}`}>
                    {item[0]}
                    {!ok && <span className="block text-[11px] leading-tight">precisa de: {item[3].map(c => NOME_PERMISSAO[c] ?? c).join(' ou ')}</span>}
                  </span>
                </label>
              })}
            </div>
          </div>
        })}
      </div>
    </section>
  </div>
}
