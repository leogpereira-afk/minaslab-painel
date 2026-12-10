// Menu "⋯" de uma mensagem e as janelas das ações: criar tarefa, encaminhar, fixar,
// lembrete e favoritar. Também a lista de quem deu "Ciente" num comunicado.
import { useEffect, useMemo, useRef, useState } from "react";
import { AlarmClock, Check, ClipboardList, Forward, Loader2, MoreHorizontal, Pin, PinOff, Search, Star } from "lucide-react";
import { clsx } from "clsx";
import { Modal } from "../ui.jsx";
import Avatar from "../tarefas/Avatar.jsx";
import FotoGrupo from "./FotoGrupo.jsx";
import { conversasListar } from "../../services/mensagens.js";

// ------------------------------------------------------------------ menu ⋯
export function MenuMensagem({ itens, lado = "direita" }) {
  const [aberto, setAberto] = useState(false);
  const caixa = useRef(null);
  useEffect(() => {
    if (!aberto) return undefined;
    const fora = (e) => { if (!caixa.current?.contains(e.target)) setAberto(false); };
    const esc = (e) => { if (e.key === "Escape") setAberto(false); };
    document.addEventListener("mousedown", fora); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", fora); document.removeEventListener("keydown", esc); };
  }, [aberto]);
  return (
    <span ref={caixa} className="relative mb-1">
      <button type="button" onClick={() => setAberto((v) => !v)} aria-haspopup="menu" aria-expanded={aberto} aria-label="Mais ações da mensagem" title="Mais ações"
        className={clsx("rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 group-hover:block group-focus-within:block [@media(hover:none)]:block", aberto ? "block" : "hidden")}>
        <MoreHorizontal size={14} />
      </button>
      {aberto && (
        <div role="menu" className={clsx("absolute bottom-full z-20 mb-1 w-56 overflow-hidden rounded-xl border bg-white py-1 shadow-lg", lado === "esquerda" ? "right-0" : "left-0")} style={{ borderColor: "var(--hairline)" }}>
          {itens.filter(Boolean).map((it) => (
            <button key={it.rotulo} type="button" role="menuitem" onClick={() => { setAberto(false); it.acao(); }}
              className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50">
              <it.icone size={15} className="shrink-0 text-slate-500" aria-hidden="true" />{it.rotulo}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}
export const ICONES = { tarefa: ClipboardList, encaminhar: Forward, fixar: Pin, desafixar: PinOff, lembrete: AlarmClock, estrela: Star };

// ------------------------------------------------------------------ encaminhar
export function JanelaEncaminhar({ aberto, resumo, eu, aoFechar, aoEncaminhar }) {
  const [lista, setLista] = useState(null);
  const [busca, setBusca] = useState("");
  const [marcadas, setMarcadas] = useState(() => new Set());
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  useEffect(() => {
    if (!aberto) return;
    setMarcadas(new Set()); setBusca(""); setErro(""); setOcupado(false);
    conversasListar().then((r) => setLista(r.conversas || [])).catch((e) => setErro(e.message));
  }, [aberto]);
  const filtradas = useMemo(() => {
    const q = busca.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
    return (lista || []).filter((c) => !q || c.titulo.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").includes(q));
  }, [lista, busca]);
  const alternar = (id) => setMarcadas((m) => { const n = new Set(m); if (n.has(id)) n.delete(id); else if (n.size < 10) n.add(id); return n; });
  const enviar = async () => {
    setOcupado(true); setErro("");
    try { await aoEncaminhar([...marcadas]); } catch (e) { setErro(e.message); setOcupado(false); }
  };
  return (
    <Modal titulo="Encaminhar mensagem" aberto={aberto} aoFechar={aoFechar} largura="max-w-md">
      <div className="space-y-3">
        {resumo && <p className="line-clamp-3 rounded-lg border-l-4 border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-600">{resumo}</p>}
        <div className="relative">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input autoFocus className="input h-10 min-h-0 pl-9 text-sm" placeholder="Pesquisar conversa" aria-label="Pesquisar conversa" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>
        <ul className="max-h-72 overflow-auto">
          {!lista && !erro && <li className="py-6 text-center"><Loader2 className="mx-auto animate-spin text-slate-400" size={18} aria-label="Carregando" /></li>}
          {lista && filtradas.length === 0 && <li className="py-4 text-center text-sm text-slate-500">Nenhuma conversa encontrada.</li>}
          {filtradas.map((c) => (
            <li key={c.id}>
              <label className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 hover:bg-slate-50">
                <input type="checkbox" className="accent-sky-600" checked={marcadas.has(c.id)} onChange={() => alternar(c.id)} />
                {c.tipo === "grupo" ? <FotoGrupo foto={c.foto} tamanho={32} /> : <Avatar usuario={c.outro || eu} nome={c.titulo} tamanho={32} />}
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-800">{c.titulo}</span>
              </label>
            </li>
          ))}
        </ul>
        {erro && <div role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{erro}</div>}
        <div className="flex items-center gap-2">
          <button type="button" className="btn-primary" disabled={!marcadas.size || ocupado} onClick={enviar}>
            {ocupado ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Forward size={15} aria-hidden="true" />} Encaminhar{marcadas.size ? ` (${marcadas.size})` : ""}
          </button>
          <button type="button" className="btn-outline" onClick={aoFechar}>Cancelar</button>
          <span className="ml-auto text-xs text-slate-400">Até 10 conversas</span>
        </div>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ criar tarefa
const amanha = () => { const d = new Date(Date.now() + 86400000); return d.toISOString().slice(0, 10); };
export function JanelaCriarTarefa({ aberto, mensagem, autorNome, usuarios, eu, aoFechar, aoCriar }) {
  const [titulo, setTitulo] = useState("");
  const [descricao, setDescricao] = useState("");
  const [responsavel, setResponsavel] = useState("");
  const [prazo, setPrazo] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  useEffect(() => {
    if (!aberto || !mensagem) return;
    const texto = String(mensagem.texto || mensagem.anexo?.nome || "").trim();
    setTitulo(texto.split("\n")[0].replace(/@\[[^\]]*\]\(([^)]+)\)/g, "@$1").slice(0, 120));
    setDescricao(`${autorNome ? `Mensagem de ${autorNome}:\n` : ""}${texto}`.slice(0, 5000));
    setResponsavel(eu); setPrazo(""); setErro(""); setOcupado(false);
  }, [aberto, mensagem]); // eslint-disable-line react-hooks/exhaustive-deps
  const salvar = async (e) => {
    e.preventDefault();
    if (!titulo.trim()) return setErro("Dê um nome para a tarefa.");
    setOcupado(true); setErro("");
    try { await aoCriar({ titulo: titulo.trim(), descricao, responsavel, prazo: prazo ? `${prazo}T18:00:00` : null }); }
    catch (er) { setErro(er.message); setOcupado(false); }
  };
  return (
    <Modal titulo="Criar tarefa a partir da mensagem" aberto={aberto} aoFechar={aoFechar} largura="max-w-md">
      <form onSubmit={salvar} className="space-y-3">
        <label className="block"><span className="mb-1 block text-sm font-medium text-slate-700">Tarefa</span>
          <input autoFocus className="input" maxLength={200} value={titulo} onChange={(e) => setTitulo(e.target.value)} /></label>
        <label className="block"><span className="mb-1 block text-sm font-medium text-slate-700">Responsável</span>
          <select className="input" value={responsavel} onChange={(e) => setResponsavel(e.target.value)}>
            {usuarios.map((u) => <option key={u.usuario} value={u.usuario}>{u.nome}{u.usuario === eu ? " (você)" : ""}</option>)}
          </select></label>
        <label className="block"><span className="mb-1 block text-sm font-medium text-slate-700">Prazo <span className="font-normal text-slate-400">(opcional)</span></span>
          <div className="flex gap-2">
            <input type="date" className="input" value={prazo} onChange={(e) => setPrazo(e.target.value)} />
            <button type="button" className="btn-outline shrink-0 px-3 text-sm" onClick={() => setPrazo(amanha())}>Amanhã</button>
          </div></label>
        <label className="block"><span className="mb-1 block text-sm font-medium text-slate-700">Descrição</span>
          <textarea className="input min-h-[96px]" value={descricao} onChange={(e) => setDescricao(e.target.value)} /></label>
        <p className="text-xs text-slate-500">Quem mandou a mensagem entra como participante. A tarefa aparece aqui na conversa.</p>
        {erro && <div role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{erro}</div>}
        <div className="flex gap-2">
          <button type="submit" className="btn-primary" disabled={ocupado}>{ocupado ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <ClipboardList size={15} aria-hidden="true" />} Criar tarefa</button>
          <button type="button" className="btn-outline" onClick={aoFechar}>Cancelar</button>
        </div>
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------ lembrete
const paraCampo = (d) => { const z = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`; };
function opcoesLembrete() {
  const agora = new Date();
  const em1h = new Date(agora.getTime() + 3600000);
  const hoje17 = new Date(agora); hoje17.setHours(17, 0, 0, 0);
  const amanha9 = new Date(agora); amanha9.setDate(agora.getDate() + 1); amanha9.setHours(9, 0, 0, 0);
  const segunda9 = new Date(agora); segunda9.setDate(agora.getDate() + ((8 - agora.getDay()) % 7 || 7)); segunda9.setHours(9, 0, 0, 0);
  return [
    ["Daqui a 1 hora", em1h],
    ...(hoje17 > new Date(agora.getTime() + 30 * 60000) ? [["Hoje às 17h", hoje17]] : []),
    ["Amanhã às 9h", amanha9],
    ["Segunda-feira às 9h", segunda9],
  ];
}
export function JanelaLembrete({ aberto, atual, aoFechar, aoSalvar }) {
  const [campo, setCampo] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  useEffect(() => { if (aberto) { setCampo(paraCampo(new Date(Date.now() + 3600000))); setErro(""); setOcupado(false); } }, [aberto]);
  const salvar = async (quando) => {
    setOcupado(true); setErro("");
    try { await aoSalvar(quando); } catch (e) { setErro(e.message); setOcupado(false); }
  };
  const fmt = (d) => d.toLocaleString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  return (
    <Modal titulo="Me lembre desta mensagem" aberto={aberto} aoFechar={aoFechar} largura="max-w-sm">
      <div className="space-y-3">
        {atual && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">Lembrete marcado para <b>{fmt(new Date(atual))}</b>.</p>}
        <div className="grid gap-1.5">
          {opcoesLembrete().map(([rot, d]) => (
            <button key={rot} type="button" disabled={ocupado} onClick={() => salvar(d.toISOString())} className="flex items-center justify-between rounded-lg border px-3 py-2 text-left text-sm hover:bg-slate-50" style={{ borderColor: "var(--hairline)" }}>
              <span className="font-medium text-slate-800">{rot}</span><span className="text-xs text-slate-500">{fmt(d)}</span>
            </button>
          ))}
        </div>
        <label className="block"><span className="mb-1 block text-sm font-medium text-slate-700">Outra data e hora</span>
          <div className="flex gap-2">
            <input type="datetime-local" className="input" value={campo} onChange={(e) => setCampo(e.target.value)} />
            <button type="button" className="btn-primary shrink-0" disabled={ocupado || !campo} onClick={() => salvar(new Date(campo).toISOString())}><Check size={15} aria-hidden="true" /> Marcar</button>
          </div></label>
        <p className="text-xs text-slate-500">Na hora marcada chega um aviso no sino com o link para a mensagem.</p>
        {erro && <div role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{erro}</div>}
        <div className="flex gap-2">
          {atual && <button type="button" className="btn-outline text-red-700" disabled={ocupado} onClick={() => salvar(null)}>Tirar lembrete</button>}
          <button type="button" className="btn-outline ml-auto" onClick={aoFechar}>Fechar</button>
        </div>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ quem deu ciente
export function JanelaCientes({ aberto, mensagem, cientes, membros, nomeDe, aoFechar }) {
  const lista = cientes || [];
  const deram = new Map(lista.map((x) => [x.usuario, x.em]));
  const faltam = (membros || []).filter((m) => m.usuario !== mensagem?.autor && !deram.has(m.usuario));
  const fmt = (iso) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  return (
    <Modal titulo="Ciente do comunicado" aberto={aberto} aoFechar={aoFechar} largura="max-w-md">
      <div className="space-y-3 text-sm">
        {mensagem?.texto && <p className="line-clamp-3 rounded-lg border-l-4 border-violet-400 bg-violet-50 px-3 py-2 text-slate-700">{mensagem.texto}</p>}
        <p className="text-xs text-slate-500">Enviado por {nomeDe(mensagem?.autor)} em {mensagem?.criadoEm ? fmt(mensagem.criadoEm) : "—"}</p>
        <div>
          <p className="mb-1 font-semibold text-emerald-700">Deram ciente ({lista.length})</p>
          {lista.length === 0 ? <p className="text-slate-500">Ninguém ainda.</p> : (
            <ul className="divide-y" style={{ borderColor: "var(--hairline)" }}>
              {lista.map((x) => <li key={x.usuario} className="flex items-center justify-between py-1.5"><span>{nomeDe(x.usuario)}</span><span className="text-xs text-slate-500">{fmt(x.em)}</span></li>)}
            </ul>
          )}
        </div>
        {faltam.length > 0 && (
          <div>
            <p className="mb-1 font-semibold text-amber-700">Ainda não deram ciente ({faltam.length})</p>
            <p className="text-slate-600">{faltam.map((m) => nomeDe(m.usuario)).join(", ")}</p>
          </div>
        )}
        <div className="flex"><button type="button" className="btn-outline ml-auto" onClick={aoFechar}>Fechar</button></div>
      </div>
    </Modal>
  );
}
