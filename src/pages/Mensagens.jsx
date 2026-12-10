// Mensagens (Messenger): conversas individuais e grupos entre quem usa o painel.
// Só os participantes leem uma conversa — nem a direção lê a dos outros (regra do servidor, ml-messenger).
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { BellOff, Loader2, MessageSquarePlus, Pin, Search, Star, Users } from "lucide-react";
import FotoGrupo from "../components/mensagens/FotoGrupo.jsx";
import AvisosDoMessenger from "../components/mensagens/AvisosDoMessenger.jsx";
import { clsx } from "clsx";
import Avatar from "../components/tarefas/Avatar.jsx";
import Chat from "../components/mensagens/Chat.jsx";
import NovaConversa from "../components/mensagens/NovaConversa.jsx";
import { horaLocal } from "../lib/tarefas.js";
import { contadorTexto, filtrarConversas, horaNaLista } from "../lib/mensagens.js";
import { mencionaUsuario, textoSimples } from "../lib/textoRico.js";
import { avisarContador, conversasListar, mensagensBuscar, mensagensFavoritas, mensagensUsuarios } from "../services/mensagens.js";

export default function Mensagens() {
  const [params, setParams] = useSearchParams();
  const [lista, setLista] = useState(null);
  const [usuarios, setUsuarios] = useState([]);
  const [eu, setEu] = useState("");
  const [busca, setBusca] = useState("");
  const [soNaoLidas, setSoNaoLidas] = useState(false);
  const [verFavoritas, setVerFavoritas] = useState(false);
  // Pesquisa dentro das mensagens (todas as conversas), meio segundo depois de parar de digitar.
  const [achadas, setAchadas] = useState(null); // null = sem pesquisa; [] = nada achado
  const [buscandoMsgs, setBuscandoMsgs] = useState(false);
  const [favs, setFavs] = useState(null);
  const [erro, setErro] = useState("");
  const [nova, setNova] = useState(null); // null | "pessoa" | "grupo"
  const [agora, setAgora] = useState(() => new Date());
  const aberta = params.get("abrir");
  const irPara = params.get("msg");
  useEffect(() => {
    const q = busca.trim();
    if (q.length < 2) { setAchadas(null); return undefined; }
    let vivo = true;
    const t = setTimeout(async () => {
      setBuscandoMsgs(true);
      try { const r = await mensagensBuscar(q); if (vivo) setAchadas(r.resultados || []); } catch { if (vivo) setAchadas([]); } finally { if (vivo) setBuscandoMsgs(false); }
    }, 500);
    return () => { vivo = false; clearTimeout(t); };
  }, [busca]);
  useEffect(() => {
    if (!verFavoritas) return undefined;
    let vivo = true;
    setFavs(null);
    mensagensFavoritas().then((r) => { if (vivo) setFavs(r.resultados || []); }).catch(() => { if (vivo) setFavs([]); });
    return () => { vivo = false; };
  }, [verFavoritas]);

  const carregar = useCallback(async () => {
    try {
      const r = await conversasListar();
      setLista(r); setEu(r.eu); setErro(""); setAgora(new Date());
      avisarContador();
    } catch (ex) { setErro(ex.message); }
  }, []);

  useEffect(() => { void carregar(); }, [carregar]);
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) void carregar(); }, 15000);
    return () => clearInterval(t);
  }, [carregar]);
  useEffect(() => {
    let vivo = true;
    mensagensUsuarios().then((r) => { if (vivo) { setUsuarios(r.usuarios); setEu((v) => v || r.eu); } }).catch(() => {});
    return () => { vivo = false; };
  }, []);

  const abrir = useCallback((id, msg = null) => { const p = new URLSearchParams(params); p.set("abrir", id); if (msg) p.set("msg", msg); else p.delete("msg"); setParams(p); }, [params, setParams]);
  const fechar = useCallback(() => { const p = new URLSearchParams(params); p.delete("abrir"); setParams(p, { replace: true }); }, [params, setParams]);
  const conversas = useMemo(() => filtrarConversas(lista?.conversas, { busca, soNaoLidas }), [lista, busca, soNaoLidas]);
  const totalNaoLidas = lista?.totalNaoLidas || 0;

  const criada = (id) => { setNova(null); void carregar(); abrir(id); };

  return (
    <div className="space-y-4">
      <h1 className="sr-only">Mensagens</h1>
      <div className="flex h-[calc(100dvh-8rem)] min-h-[420px] lg:h-[calc(100dvh-6.5rem)] overflow-hidden rounded-2xl border bg-white" style={{ borderColor: "var(--hairline)" }}>
        <aside className={clsx("flex min-h-0 w-full flex-col border-r lg:w-80 lg:shrink-0", aberta && "hidden lg:flex")} style={{ borderColor: "var(--hairline)" }} aria-label="Conversas">
          <div className="space-y-2 border-b p-3" style={{ borderColor: "var(--hairline)" }}>
            <div className="flex gap-2">
              <button type="button" className="btn-primary h-10 flex-1" onClick={() => setNova("pessoa")}><MessageSquarePlus size={16} />Nova conversa</button>
              <button type="button" className="btn-outline h-10 px-3" onClick={() => setNova("grupo")} title="Criar grupo" aria-label="Criar grupo"><Users size={16} /></button>
            </div>
            <div className="relative">
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input className="input h-10 min-h-0 pl-9 text-sm" placeholder="Pesquisar conversa ou mensagem" aria-label="Pesquisar conversa ou mensagem" value={busca} onChange={(e) => setBusca(e.target.value)} />
            </div>
            <div className="flex gap-1.5" role="group" aria-label="Filtro">
              {[[false, "Todas"], [true, `Não lidas${totalNaoLidas ? ` (${contadorTexto(totalNaoLidas)})` : ""}`]].map(([v, rotulo]) => {
                const ativo = !verFavoritas && soNaoLidas === v;
                return <button key={String(v)} type="button" aria-pressed={ativo} onClick={() => { setVerFavoritas(false); setSoNaoLidas(v); }} className={clsx("rounded-full border px-3 py-0.5 text-xs font-medium", ativo ? "border-brand-400 bg-brand-50 text-brand-800" : "text-slate-600 hover:bg-slate-50")} style={ativo ? undefined : { borderColor: "var(--hairline)" }}>{rotulo}</button>;
              })}
              <button type="button" aria-pressed={verFavoritas} onClick={() => setVerFavoritas((v) => !v)} className={clsx("inline-flex items-center gap-1 rounded-full border px-3 py-0.5 text-xs font-medium", verFavoritas ? "border-amber-400 bg-amber-50 text-amber-800" : "text-slate-600 hover:bg-slate-50")} style={verFavoritas ? undefined : { borderColor: "var(--hairline)" }}><Star size={12} aria-hidden="true" />Favoritas</button>
            </div>
            <AvisosDoMessenger />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {verFavoritas ? (
              <ResultadosMensagens titulo="Mensagens favoritas" lista={favs} vazio="Nenhuma mensagem favoritada. Use o menu ⋯ de uma mensagem › Favoritar." aoAbrir={abrir} aberta={aberta} irPara={irPara} />
            ) : (<>
            {erro && !lista && <div role="alert" className="m-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{erro}</div>}
            {!lista && !erro && <p className="p-6 text-center text-sm text-slate-500">Carregando as conversas...</p>}
            {lista && conversas.length === 0 && (
              <div className="p-6 text-center text-sm text-slate-500">
                {lista.conversas.length === 0 ? <><p>Você ainda não tem conversas.</p><button type="button" className="mt-2 font-medium text-sky-700 underline" onClick={() => setNova("pessoa")}>Começar uma conversa</button></> : <p>Nenhuma conversa encontrada.</p>}
              </div>
            )}
            <ul>
              {conversas.map((c) => (
                <li key={c.id}>
                  <button type="button" onClick={() => abrir(c.id)} aria-current={aberta === c.id ? "true" : undefined} className={clsx("flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-slate-50", aberta === c.id && "bg-sky-50")}>
                    <span className="relative shrink-0">
                      {c.tipo === "grupo" ? <FotoGrupo foto={c.foto} tamanho={44} /> : <Avatar usuario={c.outro} nome={c.titulo} tamanho={44} />}
                      {c.online && <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-white bg-emerald-500" title="Online agora" aria-label="Online agora" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className={clsx("flex min-w-0 items-center gap-1 truncate text-sm", c.naoLidas ? "font-bold text-slate-900" : "font-medium text-slate-800")}>
                          {c.fixada && <Pin size={12} className="shrink-0 text-slate-400" aria-label="Fixada" />}
                          <span className="truncate">{c.titulo}</span>
                        </span>
                        <span className={clsx("shrink-0 text-[11px]", c.naoLidas ? "font-semibold text-sky-700" : "text-slate-400")}>{horaNaLista(c.ultima?.em, agora, horaLocal)}</span>
                      </span>
                      <span className="flex items-center justify-between gap-2">
                        <span className={clsx("truncate text-xs", c.naoLidas ? "font-medium text-slate-700" : "text-slate-500")}>
                          {c.ultima ? <>{c.ultima.autor === eu ? "Você: " : c.tipo === "grupo" && c.ultima.autor ? `${(lista.nomes[c.ultima.autor] || c.ultima.autor).split(" ")[0]}: ` : ""}{c.ultima.texto ? textoSimples(c.ultima.texto, (u) => lista.nomes[u] || u) : "Mensagem apagada"}</> : <i>Sem mensagens</i>}
                        </span>
                        <span className="flex shrink-0 items-center gap-1">
                          {c.naoLidas > 0 && mencionaUsuario(c.ultima?.texto, eu) && <span className="grid h-5 w-5 place-items-center rounded-full bg-amber-400 text-[11px] font-bold text-white" title="Você foi marcado(a)" aria-label="Você foi marcado(a)">@</span>}
                          {c.silenciado && <BellOff size={12} className="text-slate-400" aria-label="Silenciada" />}
                          {c.naoLidas > 0 && <span className="grid min-w-[20px] place-items-center rounded-full bg-sky-600 px-1.5 text-[11px] font-bold leading-5 text-white" aria-label={`${c.naoLidas} não lidas`}>{contadorTexto(c.naoLidas)}</span>}
                        </span>
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {achadas !== null && <ResultadosMensagens titulo="Mensagens" lista={buscandoMsgs && !achadas.length ? null : achadas} vazio="Nenhuma mensagem com esse texto." aoAbrir={abrir} aberta={aberta} irPara={irPara} />}
            </>)}
          </div>
        </aside>

        <div className={clsx("min-w-0 flex-1", !aberta && "hidden lg:block")}>
          {aberta
            ? <Chat key={aberta} id={aberta} irPara={irPara} fixadaNaLista={!!lista?.conversas?.find((x) => x.id === aberta)?.fixada} usuarios={usuarios} aoVoltar={fechar} aoMudou={carregar} aoSairDoGrupo={() => { fechar(); void carregar(); }} />
            : <div className="grid h-full place-items-center p-6 text-center text-sm text-slate-500"><div><MessageSquarePlus size={32} className="mx-auto mb-2 text-slate-300" aria-hidden="true" />Escolha uma conversa ao lado ou comece uma nova.</div></div>}
        </div>
      </div>
      {nova && <NovaConversa usuarios={usuarios} eu={eu} inicial={nova} aoFechar={() => setNova(null)} aoAbrir={criada} />}
    </div>
  );
}

// Mensagens achadas na pesquisa (ou favoritas): clicar abre a conversa e vai até a mensagem.
function ResultadosMensagens({ titulo, lista, vazio, aoAbrir, aberta, irPara }) {
  const quando = (iso) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  return (
    <div className="border-t" style={{ borderColor: "var(--hairline)" }}>
      <p className="px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{titulo}</p>
      {lista === null && <p className="p-4 text-center"><Loader2 className="mx-auto animate-spin text-slate-400" size={18} aria-label="Procurando" /></p>}
      {lista && lista.length === 0 && <p className="px-3 pb-4 text-sm text-slate-500">{vazio}</p>}
      <ul>
        {(lista || []).map((r) => (
          <li key={r.mensagemId}>
            <button type="button" onClick={() => aoAbrir(r.conversaId, r.mensagemId)} className={clsx("block w-full px-3 py-2 text-left hover:bg-slate-50", aberta === r.conversaId && irPara === r.mensagemId && "bg-sky-50")}>
              <span className="flex items-baseline justify-between gap-2">
                <span className="truncate text-sm font-medium text-slate-800">{r.titulo}</span>
                <span className="shrink-0 text-[11px] text-slate-400">{quando(r.em)}</span>
              </span>
              <span className="line-clamp-2 text-xs text-slate-600">{r.autorNome ? <b className="font-medium">{r.autorNome}: </b> : null}{r.texto}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
