// E-MAIL — as caixas de cada pessoa (Hostinger e Gmail) dentro do painel, no estilo Gmail/Outlook.
// Tudo acontece direto na caixa (ml-email → IMAP/SMTP): o que se lê, envia, move ou exclui aqui
// aparece igual no webmail e no celular. Cada um só vê as próprias caixas. A assinatura padrão
// MinasLab entra sozinha (nome do login, cargo do RH, e-mail da caixa, telefone, logo e selo CRL 1943).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { clsx } from "clsx";
import {
  Archive, ArrowLeft, Bold, ChevronDown, ChevronLeft, ChevronRight, Columns2, Download, FileText, Folder, Folders, Forward, Inbox, Italic, Link2, List, Loader2, Mail,
  MailOpen, MoreHorizontal, Paperclip, Pencil, Plus, Printer, RefreshCw, Reply, ReplyAll, Rows3, Search, Send, Settings2, ShieldAlert, Star, Trash2, Underline, X,
} from "lucide-react";
import { Aviso, CarregandoModulo, ErroModulo, Modal } from "../components/ui.jsx";
import {
  iniciarEmail, salvarCaixa, removerCaixa, lerPastas, listarEmails, abrirEmail, conversaEmail, baixarAnexoEmail, marcarPastaEmail, criarPastaEmail, renomearPastaEmail, apagarPastaEmail, agirEmail, enviarEmail, salvarRascunhoEmail, apagarRascunhoEmail,
} from "../services/email.js";
import { assinaturaHtml, citacaoHtml } from "../lib/emailAssinatura.js";
import { emailMudou } from "../lib/emailContador.js";
import { arvoreDePastas, pastasVisiveis, ancestrais } from "../lib/emailPastas.js";
import { tipoPrevia, mimeDaPrevia, lerXlsx, lerDocx, textoDe } from "../lib/anexoPrevia.js";
import { abrirJanelaImpressao, imprimirConversaEmail } from "../lib/impressao/conversaEmail.js";
import { assuntoBase, assuntoResposta, lerEnderecos } from "../../supabase/functions/_shared/email-texto.mjs";

const BASE = import.meta.env.BASE_URL || "/";
const CORES_CAIXA = ["#0f766e", "#d97706", "#4f6fd8", "#be123c", "#7c3aed", "#0e7490"];
const ICONE_PASTA = { entrada: Inbox, enviados: Send, rascunhos: FileText, lixeira: Trash2, spam: ShieldAlert, estrela: Star, arquivo: Archive, todos: Mail };
const LIMITE_ANEXOS = 18 * 1024 * 1024;
const LEMBRAR = "ml-email-caixa";
const LEMBRAR_LAYOUT = "ml-email-layout";
const LEMBRAR_ABERTAS = "ml-email-pastas-abertas:"; // + id da caixa

const lerLocal = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const gravarLocal = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sem armazenamento */ } };
const tamanho = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
function quando(iso) {
  if (!iso) return "";
  const d = new Date(iso), hoje = new Date();
  if (d.toDateString() === hoje.toDateString()) return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const ontem = new Date(hoje); ontem.setDate(hoje.getDate() - 1);
  if (d.toDateString() === ontem.toDateString()) return "Ontem";
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short", ...(d.getFullYear() !== hoje.getFullYear() ? { year: "2-digit" } : {}) }).replace(".", "");
}
const nomeOuEmail = (e) => e?.nome || e?.email || "(sem remetente)";
const inicial = (e) => (nomeOuEmail(e).match(/[A-Za-zÀ-ú0-9]/) || ["?"])[0].toUpperCase();
const listaTexto = (v) => (v || []).map((e) => (e.nome ? `${e.nome} <${e.email}>` : e.email)).join(", ");
function arquivoParaBase64(f) {
  return new Promise((ok, falha) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1] || "");
    r.onerror = () => falha(new Error(`Não consegui ler ${f.name}.`));
    r.readAsDataURL(f);
  });
}
function bytesDeBase64(b64) {
  const bin = atob(b64), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}
function baixarBase64(nome, tipo, b64) { baixarBytes(nome, tipo, bytesDeBase64(b64)); }
function baixarBytes(nome, tipo, u) {
  const url = URL.createObjectURL(new Blob([u], { type: tipo || "application/octet-stream" }));
  const a = document.createElement("a");
  a.href = url; a.download = nome || "anexo"; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export default function Email() {
  const [ini, setIni] = useState(null);
  const [erroIni, setErroIni] = useState("");
  const [aviso, setAviso] = useState(null);
  const [contaId, setContaId] = useState(() => lerLocal(LEMBRAR));
  // Layout como no webmail da Hostinger: "coluna" (lista ao lado da mensagem) ou "linha"
  // (lista na largura toda; a mensagem abre no lugar da lista).
  const [layout, setLayoutEstado] = useState(() => (lerLocal(LEMBRAR_LAYOUT) === "linha" ? "linha" : "coluna"));
  const setLayout = (v) => { setLayoutEstado(v); gravarLocal(LEMBRAR_LAYOUT, v); };
  const emLinha = layout === "linha";
  const [pastas, setPastas] = useState([]);
  const [erroPastas, setErroPastas] = useState("");
  const [pastaId, setPastaId] = useState("INBOX");
  const [filtro, setFiltro] = useState({ busca: "", naoLidas: false, comAnexo: false });
  const [buscaDigitada, setBuscaDigitada] = useState("");
  const [pagina, setPagina] = useState(1);
  const [lista, setLista] = useState(null);
  const [carregandoLista, setCarregandoLista] = useState(false);
  const [erroLista, setErroLista] = useState("");
  const [sel, setSel] = useState(null);
  const [aberta, setAberta] = useState(null);
  // Pesquisa enquanto digita (meio segundo depois de parar), sem precisar de Enter.
  useEffect(() => {
    const t = buscaDigitada.trim();
    if (t === filtro.busca) return undefined;
    const id = setTimeout(() => { setPagina(1); setSel(null); setAberta(null); setFiltro((f) => ({ ...f, busca: t })); }, t ? 500 : 0);
    return () => clearTimeout(id);
  }, [buscaDigitada, filtro.busca]);
  const [carregandoMsg, setCarregandoMsg] = useState(false);
  const [marcados, setMarcados] = useState(() => new Set());
  // Gmail: com a página toda marcada, dá para estender a seleção à pasta inteira (só lida/não lida).
  const [pastaToda, setPastaToda] = useState(false);
  const [gerPasta, setGerPasta] = useState(null); // { modo: "criar" | "renomear", pai?, pasta? }
  const [escrita, setEscrita] = useState(null);
  const [caixaForm, setCaixaForm] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const versaoLista = useRef(0);

  const contas = useMemo(() => ini?.contas || [], [ini]);
  const conta = contas.find((c) => c.id === contaId) || contas[0] || null;
  useEffect(() => { setPastaToda(false); }, [conta?.id, pastaId, pagina, filtro]);
  const corDe = (id) => CORES_CAIXA[Math.max(0, contas.findIndex((c) => c.id === id)) % CORES_CAIXA.length];
  const pasta = pastas.find((p) => p.id === pastaId) || null;
  const [previa, setPrevia] = useState(null); // anexo aberto para visualizar: { nome, tipo, bytes?, erro? }
  async function verAnexo(a, origem) {
    setPrevia({ nome: a.nome, tipo: a.tipo });
    try {
      const r = await baixarAnexoEmail(conta.id, origem.pasta, origem.uid, a.indice);
      setPrevia((p) => p?.nome === a.nome ? { nome: r.nome || a.nome, tipo: r.tipo || a.tipo, bytes: bytesDeBase64(r.base64) } : p);
    } catch (e) { setPrevia((p) => p?.nome === a.nome ? { ...p, erro: e.message } : p); }
  }
  const { sistema: pastasSistema, arvore } = useMemo(() => arvoreDePastas(pastas), [pastas]);
  // Pastas com subpastas: começam fechadas; o que a pessoa abre fica lembrado por caixa.
  const [abertas, setAbertas] = useState(() => new Set());
  useEffect(() => {
    if (!conta?.id) return;
    try { setAbertas(new Set(JSON.parse(lerLocal(LEMBRAR_ABERTAS + conta.id) || "[]"))); } catch { setAbertas(new Set()); }
  }, [conta?.id]);
  const alternarPasta = (chave) => setAbertas((a) => {
    const n = new Set(a);
    if (n.has(chave)) n.delete(chave); else n.add(chave);
    if (conta?.id) gravarLocal(LEMBRAR_ABERTAS + conta.id, JSON.stringify([...n]));
    return n;
  });
  // A pasta atual nunca fica escondida dentro de uma mãe fechada.
  useEffect(() => {
    const falta = ancestrais(arvore, pastaId).filter((c) => !abertas.has(c));
    if (falta.length) setAbertas((a) => new Set([...a, ...falta]));
  }, [arvore, pastaId]); // eslint-disable-line react-hooks/exhaustive-deps
  const nomeDaPasta = (id) => arvore.find((p) => p.id === id)?.caminho || pastas.find((p) => p.id === id)?.rotulo || "";
  const erroMsg = (e) => setAviso({ tipo: "erro", texto: e?.message || String(e) });

  const carregarInicio = useCallback(async () => {
    setErroIni("");
    try { setIni(await iniciarEmail()); } catch (e) { setErroIni(e.message); }
  }, []);
  useEffect(() => { carregarInicio(); }, [carregarInicio]);

  const carregarPastas = useCallback(async (silencioso = false) => {
    if (!conta) return;
    if (!silencioso) { setErroPastas(""); setPastas([]); }
    try { setPastas(await lerPastas(conta.id)); setErroPastas(""); emailMudou(500); } catch (e) { if (!silencioso) setErroPastas(e.message); }
  }, [conta?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!conta) return;
    gravarLocal(LEMBRAR, conta.id);
    setPastaId("INBOX"); setPagina(1); setSel(null); setAberta(null); setMarcados(new Set()); setLista(null);
    carregarPastas();
  }, [conta?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const carregarLista = useCallback(async (silencioso = false) => {
    if (!conta || !pastaId) return;
    const v = ++versaoLista.current;
    if (!silencioso) { setCarregandoLista(true); setErroLista(""); }
    try {
      const r = await listarEmails(conta.id, pastaId, pagina, filtro);
      if (v !== versaoLista.current) return;
      setLista(r); setErroLista("");
      return r;
    } catch (e) {
      if (v === versaoLista.current && !silencioso) setErroLista(e.message);
    } finally { if (v === versaoLista.current) setCarregandoLista(false); }
  }, [conta?.id, pastaId, pagina, filtro]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { carregarLista(); }, [carregarLista]);

  // Confere novidades a cada minuto, só com a aba visível.
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible" && !escrita) { carregarLista(true); carregarPastas(true); } }, 60000);
    return () => clearInterval(t);
  }, [carregarLista, carregarPastas, escrita]);

  const atualizarTudo = () => { carregarLista(); carregarPastas(true); };
  // Botão Atualizar: confere a caixa agora e diz se chegou coisa nova.
  const [atualizando, setAtualizando] = useState(false);
  async function atualizarAgora() {
    if (atualizando) return;
    const daParaContar = pagina === 1 && !filtro.busca && !filtro.naoLidas && !filtro.comAnexo;
    const antes = Math.max(0, ...msgs.map((m) => m.uid));
    setAtualizando(true);
    try {
      const [r] = await Promise.all([carregarLista(), carregarPastas(true)]);
      if (!r) return;
      if (!daParaContar) return setAviso({ tipo: "ok", texto: "Caixa atualizada." });
      const novos = antes ? (r.mensagens || []).filter((m) => m.uid > antes).length : 0;
      setAviso({ tipo: "ok", texto: novos ? `${novos} ${novos > 1 ? "e-mails novos" : "e-mail novo"}.` : "Caixa atualizada. Nenhum e-mail novo." });
    } finally { setAtualizando(false); }
  }

  // Rascunho (pasta Rascunhos): abre para continuar escrevendo, com tudo de volta.
  async function continuarRascunho(m) {
    if (escrita && !window.confirm("Já tem um e-mail sendo escrito. Fechar e abrir este rascunho?")) return;
    setOcupado(true);
    try {
      const msg = await abrirEmail(conta.id, pastaId, m.uid);
      const info = msg.rascunho || {};
      const anexos = [];
      for (const a of msg.anexos || []) {
        const r = await baixarAnexoEmail(conta.id, pastaId, m.uid, a.indice);
        anexos.push({ nome: r.nome || a.nome, tipo: r.tipo || a.tipo, tamanho: a.tamanho, base64: r.base64 });
      }
      let base = null;
      if (info.origem?.pasta && info.origem?.uid && info.modo !== "novo") {
        try { base = await abrirEmail(conta.id, info.origem.pasta, info.origem.uid); } catch { base = null; } // original apagado: segue como e-mail novo
      }
      setEscrita({
        embutida: false, modo: base ? info.modo : "novo", base, contaId: conta.id, origemPasta: info.origem?.pasta,
        para: listaTexto(msg.para), cc: listaTexto(msg.cc), cco: listaTexto(msg.cco), assunto: msg.assunto,
        corpoHtml: msg.html, anexos, comOriginal: info.comOriginal !== false, anexosOriginais: info.anexosOriginais === true,
        inReplyTo: msg.inReplyTo || undefined, referencias: msg.referencias, rascunho: { contaId: conta.id, uid: m.uid },
      });
    } catch (e) { erroMsg(e); } finally { setOcupado(false); }
  }

  async function abrir(m) {
    if (pasta?.tipo === "rascunhos") return continuarRascunho(m);
    setSel(m.uid); setAberta(null); setCarregandoMsg(true);
    try {
      const msg = await abrirEmail(conta.id, pastaId, m.uid);
      setAberta(msg);
      if (!m.lida) {
        setLista((l) => l && { ...l, mensagens: l.mensagens.map((x) => (x.uid === m.uid ? { ...x, lida: true } : x)) });
        setPastas((ps) => ps.map((p) => (p.id === pastaId && p.naoLidas ? { ...p, naoLidas: p.naoLidas - 1 } : p)));
        emailMudou();
      }
    } catch (e) { erroMsg(e); setSel(null); } finally { setCarregandoMsg(false); }
  }

  async function marcarPastaToda(lida) {
    setOcupado(true);
    try {
      const n = await marcarPastaEmail(conta.id, pastaId, filtro, lida);
      setMarcados(new Set()); setPastaToda(false);
      setAviso({ tipo: "ok", texto: `${n.toLocaleString("pt-BR")} ${n === 1 ? "mensagem marcada" : "mensagens marcadas"} como ${lida ? "lida" : "não lida"}${n === 1 ? "" : "s"}.` });
      carregarLista(true); carregarPastas(true); emailMudou();
    } catch (e) { erroMsg(e); } finally { setOcupado(false); }
  }

  async function agir(uids, tipo, destino) {
    if (!uids.length) return;
    if (tipo === "excluir" && (pasta?.tipo === "lixeira" || !pastas.some((p) => p.tipo === "lixeira"))) {
      if (!window.confirm(`Excluir ${uids.length > 1 ? `${uids.length} mensagens` : "esta mensagem"} DE VEZ? Não dá para desfazer.`)) return;
    }
    setOcupado(true);
    try {
      await agirEmail(conta.id, pastaId, uids, tipo, destino);
      const sai = ["mover", "excluir", "arquivar", "spam"].includes(tipo);
      if (sai) {
        if (uids.includes(sel)) { setSel(null); setAberta(null); }
        setMarcados(new Set());
        const textos = { excluir: ["Excluída", "excluídas"], arquivar: ["Arquivada", "arquivadas"], spam: ["Marcada como spam", "marcadas como spam"], mover: ["Movida", "movidas"] };
        const para = tipo === "mover" && nomeDaPasta(destino) ? ` para "${nomeDaPasta(destino)}"` : "";
        setAviso({ tipo: "ok", texto: uids.length > 1 ? `${uids.length} mensagens ${textos[tipo][1]}${para}.` : `${textos[tipo][0]}${para}.` });
      } else {
        const muda = { lido: { lida: true }, naoLido: { lida: false }, estrela: { estrela: true }, semEstrela: { estrela: false } }[tipo];
        setLista((l) => l && { ...l, mensagens: l.mensagens.map((x) => (uids.includes(x.uid) ? { ...x, ...muda } : x)) });
        if (aberta && uids.includes(aberta.uid)) setAberta((a) => ({ ...a, ...muda }));
        if (tipo === "naoLido" && uids.includes(sel)) { setSel(null); setAberta(null); }
      }
      atualizarTudo();
      emailMudou();
    } catch (e) { erroMsg(e); } finally { setOcupado(false); }
  }

  // Fechar sem enviar: o rascunho é guardado ao sair; na pasta Rascunhos, a lista atualiza.
  const fecharEscrita = () => {
    setEscrita(null);
    if (pasta?.tipo === "rascunhos") setTimeout(() => carregarLista(true), 3000);
  };

  function novaEscrita(modo, base, pastaDaBase = pastaId) {
    if (!conta) return;
    if (escrita?.embutida && !window.confirm("Já tem uma resposta sendo escrita embaixo. Descartar e começar outra?")) return;
    if (modo === "novo") return setEscrita({ modo, contaId: conta.id, para: "", cc: "", assunto: "" });
    const eu = new Set(contas.map((c) => c.email.toLowerCase()));
    const responderA = base.responderPara?.length ? base.responderPara : [base.de];
    let para = responderA, cc = [];
    if (modo === "responderTodos") {
      const ja = new Set(para.map((e) => e.email));
      cc = [...base.para, ...base.cc].filter((e) => !eu.has(e.email) && !ja.has(e.email) && (ja.add(e.email), true));
    }
    if (modo === "encaminhar") { para = []; cc = []; }
    setEscrita({
      // Como no webmail da Hostinger: no computador, responder/encaminhar abre embaixo da
      // mensagem (dá para rolar e reler enquanto escreve). No celular continua em janela.
      embutida: typeof window !== "undefined" && window.innerWidth >= 768,
      modo, base, contaId: conta.id, origemPasta: pastaDaBase,
      para: listaTexto(para.filter((e) => !eu.has(e.email) || modo !== "responderTodos")), cc: listaTexto(cc),
      assunto: assuntoResposta(base.assunto, modo === "encaminhar" ? "encaminhar" : "responder"),
    });
  }

  if (erroIni) return <div className="p-4"><ErroModulo mensagem={erroIni} aoTentar={carregarInicio} /></div>;
  if (!ini) return <CarregandoModulo />;

  const assinaturaDe = (c) => ({ nome: c?.nomeExibicao || ini.nome, cargo: c?.cargoAssinatura || ini.cargo, email: c?.email || "" });

  if (!contas.length) {
    return (
      <div className="mx-auto max-w-2xl py-6">
        <Aviso aviso={aviso} aoFechar={() => setAviso(null)} />
        <div className="card p-6 sm:p-8">
          <div className="mb-4 flex items-center gap-3">
            <span className="grid h-12 w-12 place-items-center rounded-xl bg-brand-50 text-brand-700"><Mail size={24} aria-hidden="true" /></span>
            <div>
              <h1 className="font-display text-xl font-bold text-slate-900">Seu e-mail dentro do painel</h1>
              <p className="text-sm text-slate-500">Conecte sua caixa da Hostinger ou do Gmail. Só você vê as suas caixas.</p>
            </div>
          </div>
          <ul className="mb-5 space-y-1.5 text-sm text-slate-600">
            <li>• Tudo que você fizer aqui aparece igual no webmail e no celular — é a mesma caixa.</li>
            <li>• Os e-mails enviados saem com a assinatura padrão MinasLab e ficam em “Enviados”.</li>
            <li>• Pode conectar mais de uma caixa (a sua e a do setor, por exemplo).</li>
          </ul>
          <button type="button" className="btn-primary" onClick={() => setCaixaForm({})}><Plus size={16} aria-hidden="true" /> Conectar minha caixa</button>
        </div>
        <FormCaixa aberto={!!caixaForm} inicial={caixaForm} ini={ini} aoFechar={() => setCaixaForm(null)}
          aoSalvar={(c) => { setCaixaForm(null); setContaId(c.id); setAviso({ tipo: "ok", texto: "Caixa conectada." }); carregarInicio(); }}
          aoRemover={() => {}} />
      </div>
    );
  }

  const msgs = lista?.mensagens || [];
  const totalPaginas = lista ? Math.max(1, Math.ceil(lista.total / lista.porPagina)) : 1;
  const todosMarcados = msgs.length > 0 && msgs.every((m) => marcados.has(m.uid));
  const podePastaToda = todosMarcados && lista && lista.total > msgs.length;
  const todaPasta = pastaToda && podePastaToda; // desmarcou uma? volta a valer só a página
  const filtroAtivo = !!(filtro.busca || filtro.naoLidas || filtro.comAnexo);
  const marcadosArr = [...marcados];
  // "Mover para…": pastas do sistema que aceitam mensagem + a árvore inteira (com recuo).
  // A pasta atual e os agrupadores (\Noselect) aparecem, mas desativados, para não quebrar a árvore.
  const pastasMover = [
    ...pastasSistema.filter((p) => p.id !== pastaId && !["estrela", "todos", "rascunhos"].includes(p.tipo)),
    ...arvore.map((p) => ({ ...p, desativada: p.virtual || p.id === pastaId })),
  ];
  const abrirPasta = (id) => { setPastaId(id); setPagina(1); setSel(null); setAberta(null); setMarcados(new Set()); };

  // ---- criar / renomear / excluir pasta
  async function salvarPasta({ modo, pai, pasta: alvo }, nome) {
    if (modo === "criar") {
      const r = await criarPastaEmail(conta.id, pai || null, nome);
      const daMae = arvore.find((x) => x.id === pai);
      if (daMae) setAbertas((a) => new Set([...a, daMae.chave]));
      await carregarPastas(true);
      setAviso({ tipo: "ok", texto: `Pasta "${nome.trim()}" criada.` });
      return r;
    }
    const r = await renomearPastaEmail(conta.id, alvo.id, nome);
    // Se a pasta aberta era essa (ou uma subpasta dela), segue para o nome novo.
    if (pastaId === alvo.id || (alvo.delim && pastaId.startsWith(alvo.id + alvo.delim))) setPastaId(r.id + pastaId.slice(alvo.id.length));
    await carregarPastas(true);
    setAviso({ tipo: "ok", texto: `Pasta renomeada para "${nome.trim()}".` });
    return r;
  }
  async function excluirPasta(p) {
    if (!window.confirm(`Excluir a pasta "${p.caminho || p.nome}"?\n\nSó dá para excluir pasta vazia e sem subpastas — nenhum e-mail é apagado.`)) return;
    try {
      await apagarPastaEmail(conta.id, p.id);
      if (pastaId === p.id) abrirPasta(pastasSistema.find((x) => x.tipo === "entrada")?.id || "INBOX");
      await carregarPastas(true);
      setAviso({ tipo: "ok", texto: `Pasta "${p.nome}" excluída.` });
    } catch (e) { erroMsg(e); }
  }

  return (
    <div className="email-app flex h-[calc(100dvh-6rem)] min-h-[520px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:h-[calc(100dvh-5.25rem)]">
      <Aviso aviso={aviso} aoFechar={() => setAviso(null)} />
      {/* Topo: título, busca e caixa atual */}
      <header className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-3 py-2.5 sm:gap-3 sm:px-4">
        <h1 className="font-display text-lg font-semibold text-brand-ink">E-mail</h1>
        <form className="order-3 flex w-full min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 sm:order-none sm:w-auto sm:max-w-xl"
          onSubmit={(e) => { e.preventDefault(); setPagina(1); setSel(null); setAberta(null); setFiltro((f) => ({ ...f, busca: buscaDigitada.trim() })); }}>
          <Search size={16} className="shrink-0 text-slate-400" aria-hidden="true" />
          <input className="h-9 w-full min-w-0 bg-transparent text-sm outline-none" placeholder="Pesquisar por nome, e-mail ou assunto…" aria-label="Pesquisar e-mails"
            value={buscaDigitada} onChange={(e) => setBuscaDigitada(e.target.value)} />
          {buscaDigitada && (
            <label className="flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap text-[11px] text-slate-500" title="Procurar também dentro do texto dos e-mails (traz bem mais resultados)">
              <input type="checkbox" className="accent-brand-600" checked={!!filtro.noTexto} onChange={(e) => { setPagina(1); setFiltro((f) => ({ ...f, noTexto: e.target.checked })); }} />
              no texto também
            </label>
          )}
          {buscaDigitada && <button type="button" className="text-slate-400 hover:text-slate-600" aria-label="Limpar pesquisa" onClick={() => { setBuscaDigitada(""); setPagina(1); setFiltro((f) => ({ ...f, busca: "" })); }}><X size={16} /></button>}
        </form>
        <div className="ml-auto flex items-center gap-2">
          <div className="hidden items-center rounded-lg border border-slate-200 p-0.5 md:flex" role="group" aria-label="Layout">
            {[["coluna", "Coluna", Columns2], ["linha", "Linha", Rows3]].map(([v, rot, Ic]) => (
              <button key={v} type="button" onClick={() => setLayout(v)} aria-pressed={layout === v} title={`Layout em ${rot.toLowerCase()}`}
                className={clsx("flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold", layout === v ? "bg-brand-ink text-white" : "text-slate-500 hover:bg-slate-100")}>
                <Ic size={15} aria-hidden="true" /><span className="hidden xl:inline">{rot}</span>
              </button>
            ))}
          </div>
          <label className="sr-only" htmlFor="email-caixa">Caixa de e-mail</label>
          <select id="email-caixa" className="input h-9 max-w-[15rem] py-0 text-sm" value={conta.id} onChange={(e) => setContaId(e.target.value)}>
            {contas.map((c) => <option key={c.id} value={c.id}>{c.email}</option>)}
          </select>
          <button type="button" className="btn-ghost h-9 w-9 p-0" title="Configurar esta caixa" aria-label="Configurar esta caixa" onClick={() => setCaixaForm(conta)}><Settings2 size={18} /></button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Pastas */}
        <nav className="hidden w-56 shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-slate-200 bg-slate-50/60 p-3 lg:flex" aria-label="Pastas">
          <button type="button" className="btn-primary mb-3 h-11 w-full justify-center rounded-xl" onClick={() => novaEscrita("novo")}><Pencil size={16} aria-hidden="true" /> Escrever</button>
          {erroPastas && <p className="rounded-lg bg-bad-50 p-2 text-xs text-bad-700">{erroPastas} <button type="button" className="underline" onClick={() => carregarPastas()}>tentar de novo</button></p>}
          {!pastas.length && !erroPastas && <p className="flex items-center gap-2 p-2 text-xs text-slate-500"><Loader2 size={14} className="animate-spin" /> Abrindo a caixa…</p>}
          {pastasSistema.map((p) => {
            const Ic = ICONE_PASTA[p.tipo] || Folder;
            return (
              <button key={p.id} type="button" onClick={() => abrirPasta(p.id)}
                className={clsx("flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm", p.id === pastaId ? "bg-brand-50 font-semibold text-brand-800" : "text-slate-600 hover:bg-white")}>
                <Ic size={16} className="shrink-0 opacity-70" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{p.rotulo}</span>
                {p.naoLidas > 0 && p.tipo !== "enviados" && p.tipo !== "lixeira" && (
                  <span className={clsx("rounded-full px-1.5 text-[11px] font-semibold", p.tipo === "entrada" ? "bg-brand-600 text-white" : "text-slate-500")}>{p.naoLidas}</span>
                )}
              </button>
            );
          })}
          <div className="mb-1 mt-3 flex items-center justify-between px-2">
            <p className="text-[10px] font-semibold tracking-[0.16em] text-slate-400">PASTAS</p>
            <button type="button" onClick={() => setGerPasta({ modo: "criar", pai: null })} title="Nova pasta" aria-label="Nova pasta"
              className="grid h-6 w-6 place-items-center rounded text-slate-400 hover:bg-white hover:text-slate-700"><Plus size={15} aria-hidden="true" /></button>
          </div>
          <ul role="tree" aria-label="Suas pastas" className="flex flex-col gap-0.5">
            {pastasVisiveis(arvore, abertas).map((p) => (
              <ItemArvore key={p.chave} p={p} aberta={abertas.has(p.chave)} atual={p.id && p.id === pastaId}
                aoAlternar={() => alternarPasta(p.chave)} aoAbrir={() => (p.virtual ? alternarPasta(p.chave) : abrirPasta(p.id))}
                aoMenu={(o) => (o === "sub" ? setGerPasta({ modo: "criar", pai: p.id }) : o === "renomear" ? setGerPasta({ modo: "renomear", pasta: p }) : excluirPasta(p))} />
            ))}
          </ul>
          <p className="mb-1 mt-4 px-2 text-[10px] font-semibold tracking-[0.16em] text-slate-400">MINHAS CAIXAS</p>
          {contas.map((c) => (
            <button key={c.id} type="button" onClick={() => setContaId(c.id)} title={c.email}
              className={clsx("flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px]", c.id === conta.id ? "font-semibold text-slate-800" : "text-slate-600 hover:bg-white")}>
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: corDe(c.id) }} aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{c.email}</span>
              {c.ultimoErro && <ShieldAlert size={14} className="text-bad-600" aria-label="Problema de acesso" />}
            </button>
          ))}
          <button type="button" className="mt-1 flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] font-semibold text-brand-700 hover:bg-white" onClick={() => setCaixaForm({})}>
            <Plus size={15} aria-hidden="true" /> Adicionar caixa
          </button>
        </nav>

        {/* Lista */}
        <section className={clsx("flex min-w-0 flex-col",
          emLinha ? (sel ? "hidden" : "flex flex-1")
            : clsx("border-r border-slate-200 md:w-[22rem] md:shrink-0 xl:w-[25rem] 2xl:w-[30rem]", sel ? "hidden md:flex" : "flex flex-1 md:flex-none"))} aria-label="Mensagens">
          <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2">
            <input type="checkbox" className="h-4 w-4 accent-brand-600" aria-label="Marcar todas desta página" checked={todosMarcados}
              onChange={() => { setPastaToda(false); setMarcados(todosMarcados ? new Set() : new Set(msgs.map((m) => m.uid))); }} />
            <SeletorMarcar desativado={!msgs.length || ocupado}
              aoEscolher={(o) => {
                setPastaToda(false);
                const qual = { todas: () => true, nenhuma: () => false, lidas: (m) => m.lida, naoLidas: (m) => !m.lida, estrela: (m) => m.estrela }[o];
                setMarcados(new Set(msgs.filter(qual).map((m) => m.uid)));
              }} />
            {marcados.size ? (
              <div className="flex flex-1 items-center gap-1">
                <span className="mr-1 text-xs text-slate-500">{todaPasta ? `Todas (${lista.total.toLocaleString("pt-BR")})` : `${marcados.size} marcada${marcados.size > 1 ? "s" : ""}`}</span>
                <BotaoIcone titulo="Marcar como lidas" icone={MailOpen} onClick={() => (todaPasta ? marcarPastaToda(true) : agir(marcadosArr, "lido"))} desativado={ocupado} girando={ocupado && todaPasta} />
                <BotaoIcone titulo="Marcar como não lidas" icone={Mail} onClick={() => (todaPasta ? marcarPastaToda(false) : agir(marcadosArr, "naoLido"))} desativado={ocupado} />
                {!todaPasta && <BotaoIcone titulo="Excluir" icone={Trash2} onClick={() => agir(marcadosArr, "excluir")} desativado={ocupado} perigo />}
                {!todaPasta && <SeletorMover pastas={pastasMover} aoEscolher={(d) => agir(marcadosArr, "mover", d)} desativado={ocupado} />}
              </div>
            ) : (
              <div className="flex flex-1 items-center gap-1.5 overflow-x-auto">
                <button type="button" className="btn-primary h-8 shrink-0 px-2.5 text-xs lg:hidden" onClick={() => novaEscrita("novo")}><Pencil size={14} aria-hidden="true" /> Escrever</button>
                <select className="input h-8 min-w-[8rem] py-0 text-xs lg:hidden" aria-label="Pasta" value={pastaId} onChange={(e) => { setPastaId(e.target.value); setPagina(1); }}>
                  {pastasSistema.map((p) => <option key={p.id} value={p.id}>{p.rotulo}{p.naoLidas ? ` (${p.naoLidas})` : ""}</option>)}
                  {arvore.map((p) => <option key={p.chave} value={p.id || ""} disabled={p.virtual}>{recuo(p.nivel)}{p.nome}{p.naoLidas ? ` (${p.naoLidas})` : ""}</option>)}
                </select>
                {[["naoLidas", "Não lidas"], ["comAnexo", "Com anexo"]].map(([k, r]) => (
                  <button key={k} type="button" onClick={() => { setPagina(1); setFiltro((f) => ({ ...f, [k]: !f[k] })); }}
                    className={clsx("shrink-0 rounded-full border px-2.5 py-1 text-xs", filtro[k] ? "border-brand-ink bg-brand-ink text-white" : "border-slate-200 text-slate-600 hover:bg-slate-50")}>{r}</button>
                ))}
              </div>
            )}
            <button type="button" onClick={atualizarAgora} disabled={atualizando} title="Buscar e-mails novos agora"
              className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-60">
              <RefreshCw size={14} className={atualizando || carregandoLista ? "animate-spin" : ""} aria-hidden="true" />
              <span className="hidden sm:inline">{atualizando ? "Atualizando…" : "Atualizar"}</span>
            </button>
            {lista && lista.total > lista.porPagina && <Paginacao pagina={pagina} total={lista.total} porPagina={lista.porPagina} totalPaginas={totalPaginas} aoIr={setPagina} compacta />}
          </div>
          {podePastaToda && (
            <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 border-b border-slate-100 bg-slate-50 px-3 py-2 text-center text-xs text-slate-600">
              {todaPasta ? (
                <>
                  <span>Todas as <b>{lista.total.toLocaleString("pt-BR")}</b> mensagens {filtroAtivo ? "deste filtro" : "desta pasta"} estão selecionadas.</span>
                  <button type="button" className="font-semibold text-brand-700 hover:underline" onClick={() => { setPastaToda(false); setMarcados(new Set()); }}>Limpar seleção</button>
                </>
              ) : (
                <>
                  <span>As <b>{msgs.length}</b> mensagens desta página estão selecionadas.</span>
                  <button type="button" className="font-semibold text-brand-700 hover:underline" onClick={() => setPastaToda(true)}>
                    Selecionar todas as {lista.total.toLocaleString("pt-BR")} {filtroAtivo ? "deste filtro" : `de "${pasta?.rotulo || nomeDaPasta(pastaId) || "esta pasta"}"`}
                  </button>
                </>
              )}
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto">
            {erroLista && <div className="m-3 rounded-lg bg-bad-50 p-3 text-sm text-bad-700">{erroLista} <button type="button" className="underline" onClick={() => carregarLista()}>Tentar de novo</button></div>}
            {!lista && !erroLista && <ListaCarregando />}
            {lista && !msgs.length && !erroLista && (
              <p className="p-8 text-center text-sm text-slate-500">{filtro.busca || filtro.naoLidas || filtro.comAnexo ? "Nada encontrado com esse filtro." : "Nenhuma mensagem nesta pasta."}</p>
            )}
            {msgs.map((m) => (
              <LinhaMensagem key={m.uid} m={m} larga={emLinha} ativa={m.uid === sel} marcada={marcados.has(m.uid)} enviados={pasta?.tipo === "enviados" || pasta?.tipo === "rascunhos"}
                aoAbrir={() => abrir(m)} aoMarcar={() => setMarcados((s) => { const n = new Set(s); n.has(m.uid) ? n.delete(m.uid) : n.add(m.uid); return n; })}
                aoEstrela={() => agir([m.uid], m.estrela ? "semEstrela" : "estrela")} />
            ))}
          </div>
          {/* Embaixo fica à esquerda: o canto direito é do balão das Mensagens. */}
          {lista && lista.total > lista.porPagina && (
            <div className="flex items-center border-t border-slate-100 px-3 py-1.5">
              <Paginacao pagina={pagina} total={lista.total} porPagina={lista.porPagina} totalPaginas={totalPaginas} aoIr={setPagina} />
            </div>
          )}
        </section>

        {/* Leitura */}
        <section className={clsx("min-w-0 flex-1 flex-col", sel || escrita?.embutida ? "flex" : emLinha ? "hidden" : "hidden md:flex")} aria-label="Mensagem aberta">
          {!sel && <div className="grid flex-1 place-items-center p-8 text-center text-sm text-slate-400"><div><MailOpen size={40} className="mx-auto mb-2 opacity-40" aria-hidden="true" />Escolha uma mensagem para ler.</div></div>}
          {sel && carregandoMsg && <div className="grid flex-1 place-items-center text-sm text-slate-500"><Loader2 className="animate-spin" aria-label="Abrindo a mensagem" /></div>}
          {sel && aberta && (
            <Leitura key={`${pastaId}|${aberta.uid}`} m={aberta} contaId={conta.id} caixa={conta.email} impressoPor={ini?.nome} pastaId={pastaId} emLinha={emLinha} pasta={pasta} pastasMover={pastasMover} ocupado={ocupado} temArquivo={pastas.some((p) => p.tipo === "arquivo")} temSpam={pastas.some((p) => p.tipo === "spam")}
              aoVoltar={() => { setSel(null); setAberta(null); }}
              aoResponder={(modo, base = aberta, pastaDaBase = pastaId) => novaEscrita(modo, base, pastaDaBase)}
              aoAgir={(tipo, destino) => agir([aberta.uid], tipo, destino)}
              aoVer={(a, origem = { pasta: pastaId, uid: aberta.uid }) => verAnexo(a, origem)}
              aoBaixar={async (a, origem = { pasta: pastaId, uid: aberta.uid }) => {
                try { const r = await baixarAnexoEmail(conta.id, origem.pasta, origem.uid, a.indice); baixarBase64(r.nome, r.tipo, r.base64); } catch (e) { erroMsg(e); }
              }} />
          )}
          {escrita?.embutida && (
            <div className="flex max-h-[60%] min-h-[240px] shrink-0 flex-col border-t-2 border-brand-200 bg-white shadow-[0_-6px_16px_-8px_rgba(15,23,42,0.18)]" role="region" aria-label="Escrevendo resposta">
              <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-2 sm:px-7">
                {escrita.modo === "encaminhar" ? <Forward size={15} className="text-slate-500" aria-hidden="true" /> : <Reply size={15} className="text-slate-500" aria-hidden="true" />}
                <p className="min-w-0 flex-1 truncate text-sm font-medium text-slate-700">
                  {escrita.modo === "encaminhar" ? "Encaminhando" : escrita.modo === "responderTodos" ? "Respondendo a todos" : "Respondendo"}: <span className="text-slate-500">{escrita.base?.assunto || "(sem assunto)"}</span>
                </p>
                <span className="hidden text-xs text-slate-400 lg:inline">Role a mensagem acima para reler enquanto escreve</span>
                <button type="button" className="grid h-7 w-7 place-items-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700" title="Descartar" aria-label="Descartar resposta"
                  onClick={() => setEscrita(null)}><X size={16} /></button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-3 pt-1 sm:px-7">
                <FormEscrever key={`${escrita.modo}-${escrita.base?.uid || "novo"}`} estado={escrita} contas={contas} assinaturaDe={assinaturaDe}
                  aoFechar={fecharEscrita}
                  aoEnviado={() => { setEscrita(null); setAviso({ tipo: "ok", texto: "E-mail enviado. A cópia fica em Enviados." }); atualizarTudo(); }} />
              </div>
            </div>
          )}
        </section>
      </div>

      <VisualizarAnexo previa={previa} aoFechar={() => setPrevia(null)} />
      <JanelaPasta estado={gerPasta} arvore={arvore} aoFechar={() => setGerPasta(null)} aoSalvar={salvarPasta} />
      <Escrever estado={escrita?.embutida ? null : escrita} contas={contas} assinaturaDe={assinaturaDe} aoFechar={fecharEscrita}
        aoEnviado={() => { setEscrita(null); setAviso({ tipo: "ok", texto: "E-mail enviado. A cópia fica em Enviados." }); atualizarTudo(); }} />
      <FormCaixa aberto={!!caixaForm} inicial={caixaForm} ini={ini} aoFechar={() => setCaixaForm(null)}
        aoSalvar={(c) => { setCaixaForm(null); setContaId(c.id); setAviso({ tipo: "ok", texto: "Caixa salva." }); carregarInicio(); if (c.id === conta.id) carregarPastas(); }}
        aoRemover={async (c) => {
          try { await removerCaixa(c.id); setCaixaForm(null); setContaId(null); setAviso({ tipo: "ok", texto: "Caixa desconectada do painel. Os e-mails continuam na caixa." }); carregarInicio(); emailMudou(300); } catch (e) { erroMsg(e); }
        }} />
    </div>
  );
}

function Paginacao({ pagina, total, porPagina, totalPaginas, aoIr, compacta }) {
  return (
    <div className="flex shrink-0 items-center gap-1 text-xs text-slate-500">
      <span className={clsx("whitespace-nowrap", compacta && "hidden xl:inline")}>{((pagina - 1) * porPagina + 1).toLocaleString("pt-BR")}–{Math.min(pagina * porPagina, total).toLocaleString("pt-BR")} de {total.toLocaleString("pt-BR")}</span>
      <BotaoIcone titulo="Página anterior" icone={ChevronLeft} onClick={() => aoIr((p) => Math.max(1, p - 1))} desativado={pagina <= 1} />
      <BotaoIcone titulo="Próxima página" icone={ChevronRight} onClick={() => aoIr((p) => Math.min(totalPaginas, p + 1))} desativado={pagina >= totalPaginas} />
    </div>
  );
}

function BotaoIcone({ titulo, icone: Ic, onClick, desativado, perigo, girando }) {
  return (
    <button type="button" title={titulo} aria-label={titulo} onClick={onClick} disabled={desativado}
      className={clsx("grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-40", perigo && "hover:text-bad-700")}>
      <Ic size={16} className={girando ? "animate-spin" : ""} aria-hidden="true" />
    </button>
  );
}

// Recuo das subpastas dentro de um <select> (o navegador não deixa estilizar <option>).
const recuo = (nivel) => "\u00a0\u00a0\u00a0\u00a0".repeat(nivel);

// Uma linha da árvore de pastas: setinha (abre/fecha) + pasta. Fechada, mostra as não lidas
// das subpastas somadas, para nada ficar escondido.
function ItemArvore({ p, aberta, atual, aoAlternar, aoAbrir, aoMenu }) {
  const naoLidas = p.temFilhos && !aberta ? p.naoLidasTotal : p.naoLidas || 0;
  const Ic = p.temFilhos ? Folders : Folder;
  return (
    <li role="treeitem" aria-level={p.nivel + 1} aria-expanded={p.temFilhos ? aberta : undefined} aria-selected={!!atual}>
      <div className={clsx("group flex w-full items-center rounded-lg text-sm", atual ? "bg-brand-50 font-semibold text-brand-800" : "text-slate-600 hover:bg-white")}
        style={{ paddingLeft: `${p.nivel * 14}px` }}>
        {p.temFilhos ? (
          <button type="button" onClick={aoAlternar} className="flex h-8 w-6 shrink-0 items-center justify-center rounded text-slate-400 hover:text-slate-700"
            aria-label={`${aberta ? "Fechar" : "Abrir"} ${p.nome}`} title={aberta ? "Fechar" : "Abrir subpastas"}>
            <ChevronDown size={15} className={clsx("transition-transform", !aberta && "-rotate-90")} aria-hidden="true" />
          </button>
        ) : <span className="w-6 shrink-0" aria-hidden="true" />}
        <button type="button" onClick={aoAbrir} title={p.caminho}
          className={clsx("flex min-w-0 flex-1 items-center gap-2 py-2 pr-2.5 text-left", p.virtual && "text-slate-500")}>
          <Ic size={16} className="shrink-0 opacity-70" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">{p.nome}</span>
          {naoLidas > 0 && <span className="rounded-full px-1.5 text-[11px] font-semibold text-slate-500">{naoLidas}</span>}
        </button>
        {!p.virtual && (
          <label className="relative mr-1 grid h-7 w-6 shrink-0 place-items-center rounded text-slate-400 opacity-0 hover:bg-slate-100 hover:text-slate-700 focus-within:opacity-100 group-hover:opacity-100 max-md:opacity-100" title="Opções da pasta">
            <MoreHorizontal size={15} aria-hidden="true" />
            <select className="absolute inset-0 cursor-pointer opacity-0" aria-label={`Opções da pasta ${p.nome}`} value="" onChange={(e) => e.target.value && aoMenu(e.target.value)}>
              <option value="">{p.nome}</option>
              <option value="sub">Nova subpasta</option>
              <option value="renomear">Renomear</option>
              <option value="excluir">Excluir</option>
            </select>
          </label>
        )}
      </div>
    </li>
  );
}

// Janela de criar / renomear pasta. "Dentro de" escolhe a pasta-mãe (subpasta).
function JanelaPasta({ estado, arvore, aoFechar, aoSalvar }) {
  const [nome, setNome] = useState("");
  const [pai, setPai] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  useEffect(() => {
    if (!estado) return;
    setNome(estado.modo === "renomear" ? estado.pasta.nome : ""); setPai(estado.pai || ""); setErro(""); setSalvando(false);
  }, [estado]);
  const criar = estado?.modo === "criar";
  async function salvar(e) {
    e.preventDefault();
    if (!nome.trim()) return setErro("Dê um nome para a pasta.");
    setSalvando(true); setErro("");
    try { await aoSalvar({ ...estado, pai: pai || null }, nome); aoFechar(); }
    catch (er) { setErro(er.message); } finally { setSalvando(false); }
  }
  return (
    <Modal titulo={criar ? "Nova pasta" : `Renomear "${estado?.pasta?.nome || ""}"`} aberto={!!estado} aoFechar={aoFechar}>
      <form onSubmit={salvar} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-slate-700">Nome</span>
          <input className="input" autoFocus maxLength={60} value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Fornecedores" />
        </label>
        {criar && (
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-slate-700">Dentro de</span>
            <select className="input" value={pai} onChange={(e) => setPai(e.target.value)}>
              <option value="">(nenhuma — pasta principal)</option>
              {arvore.filter((p) => !p.virtual).map((p) => <option key={p.chave} value={p.id}>{recuo(p.nivel)}{p.nome}</option>)}
            </select>
          </label>
        )}
        {erro && <p className="rounded-lg bg-bad-50 p-2 text-xs text-bad-700">{erro}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-outline h-9 px-3 text-sm" onClick={aoFechar}>Cancelar</button>
          <button type="submit" className="btn-primary h-9 px-3 text-sm" disabled={salvando}>
            {salvando && <Loader2 size={14} className="animate-spin" aria-hidden="true" />} {criar ? "Criar pasta" : "Renomear"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// Setinha ao lado da caixinha do topo (como no Gmail): marcar por tipo na página.
function SeletorMarcar({ aoEscolher, desativado }) {
  return (
    <label className="relative -ml-1 inline-flex h-8 w-5 items-center justify-center rounded text-slate-500 hover:bg-slate-100" title="Selecionar…">
      <ChevronDown size={14} aria-hidden="true" />
      <select className="absolute inset-0 cursor-pointer opacity-0" aria-label="Selecionar mensagens" value="" disabled={desativado}
        onChange={(e) => e.target.value && aoEscolher(e.target.value)}>
        <option value="">Selecionar…</option>
        <option value="todas">Todas (desta página)</option>
        <option value="nenhuma">Nenhuma</option>
        <option value="naoLidas">Não lidas (desta página)</option>
        <option value="lidas">Lidas (desta página)</option>
        <option value="estrela">Com estrela (desta página)</option>
      </select>
    </label>
  );
}

function SeletorMover({ pastas, aoEscolher, desativado, rotulo = false }) {
  return (
    <label className={clsx("relative inline-flex items-center", rotulo ? "btn-outline h-9 gap-1.5 px-3 text-sm" : "h-8 w-8 justify-center rounded-lg text-slate-500 hover:bg-slate-100")} title="Mover para…">
      <Folder size={16} aria-hidden="true" />{rotulo && <span>Mover para…</span>}
      <select className="absolute inset-0 cursor-pointer opacity-0" aria-label="Mover para a pasta" value="" disabled={desativado} onChange={(e) => e.target.value && aoEscolher(e.target.value)}>
        <option value="">Mover para…</option>
        {pastas.map((p) => (
          <option key={p.chave || p.id} value={p.id || ""} disabled={p.desativada}>{p.chave ? `${recuo(p.nivel)}${p.nome}` : p.rotulo}</option>
        ))}
      </select>
    </label>
  );
}

function ListaCarregando() {
  return <div className="space-y-px">{Array.from({ length: 8 }, (_, i) => <div key={i} className="flex gap-3 px-4 py-3"><div className="h-4 w-4 rounded bg-slate-100" /><div className="flex-1 space-y-2"><div className="h-3 w-1/2 rounded bg-slate-100" /><div className="h-3 w-4/5 rounded bg-slate-100" /></div></div>)}</div>;
}

function LinhaMensagem({ m, larga, ativa, marcada, enviados, aoAbrir, aoMarcar, aoEstrela }) {
  const quem = enviados ? `Para: ${m.para.map(nomeOuEmail).join(", ") || "—"}` : nomeOuEmail(m.de);
  if (larga) {
    return (
      <div className={clsx("group relative flex cursor-pointer items-center gap-3 border-b border-slate-100 px-4 py-2", ativa ? "bg-brand-50/70" : marcada ? "bg-amber-50/50" : m.lida ? "hover:bg-slate-50" : "bg-white hover:bg-slate-50")} onClick={aoAbrir}>
        {!m.lida && <span className="absolute inset-y-0 left-0 w-[3px] bg-brand-600" aria-hidden="true" />}
        <input type="checkbox" className="h-4 w-4 shrink-0 accent-brand-600" aria-label={`Marcar mensagem de ${quem}`} checked={marcada} onClick={(e) => e.stopPropagation()} onChange={aoMarcar} />
        <button type="button" className={clsx("shrink-0", m.estrela ? "text-amber-500" : "text-slate-300 hover:text-slate-500")} aria-label={m.estrela ? "Tirar estrela" : "Pôr estrela"} onClick={(e) => { e.stopPropagation(); aoEstrela(); }}>
          <Star size={16} fill={m.estrela ? "currentColor" : "none"} />
        </button>
        <span className={clsx("w-36 shrink-0 truncate text-[13.5px] sm:w-56", m.lida ? "text-slate-600" : "font-bold text-slate-900")}>{quem}</span>
        {m.respondida && <Reply size={12} className="shrink-0 text-slate-400" aria-label="Respondida" />}
        <span className={clsx("min-w-0 flex-1 truncate text-[13.5px]", m.lida ? "text-slate-600" : "font-semibold text-slate-800")}>{m.assunto || "(sem assunto)"}</span>
        {m.temAnexo && <Paperclip size={14} className="shrink-0 text-slate-400" aria-label="Com anexo" />}
        <span className={clsx("w-16 shrink-0 text-right text-xs", m.lida ? "text-slate-400" : "font-bold text-brand-700")}>{quando(m.data)}</span>
      </div>
    );
  }
  return (
    <div className={clsx("group relative flex cursor-pointer items-start gap-2.5 border-b border-slate-100 px-3 py-2.5", ativa ? "bg-brand-50/70" : marcada ? "bg-amber-50/50" : "hover:bg-slate-50")} onClick={aoAbrir}>
      {ativa && <span className="absolute inset-y-0 left-0 w-[3px] bg-brand-600" aria-hidden="true" />}
      <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-brand-600" aria-label={`Marcar mensagem de ${quem}`} checked={marcada} onClick={(e) => e.stopPropagation()} onChange={aoMarcar} />
      <button type="button" className={clsx("mt-0.5 shrink-0", m.estrela ? "text-amber-500" : "text-slate-300 hover:text-slate-500")} aria-label={m.estrela ? "Tirar estrela" : "Pôr estrela"} onClick={(e) => { e.stopPropagation(); aoEstrela(); }}>
        <Star size={16} fill={m.estrela ? "currentColor" : "none"} />
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className={clsx("min-w-0 flex-1 truncate text-[13.5px]", m.lida ? "text-slate-600" : "font-bold text-slate-900")}>{quem}</span>
          <span className={clsx("shrink-0 text-[11px]", m.lida ? "text-slate-400" : "font-bold text-brand-700")}>{quando(m.data)}</span>
        </div>
        <div className="flex items-center gap-1.5">
          {m.respondida && <Reply size={12} className="shrink-0 text-slate-400" aria-label="Respondida" />}
          <span className={clsx("min-w-0 flex-1 truncate text-[13px]", m.lida ? "text-slate-500" : "font-semibold text-slate-800")}>{m.assunto || "(sem assunto)"}</span>
          {m.temAnexo && <Paperclip size={13} className="shrink-0 text-slate-400" aria-label="Com anexo" />}
        </div>
      </div>
    </div>
  );
}

// Corpo da mensagem num iframe sem scripts: o HTML de quem mandou não roda nada no painel.
function CorpoMensagem({ html }) {
  const ref = useRef(null);
  const [altura, setAltura] = useState(120);
  const doc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: https: http:; style-src 'unsafe-inline' https:; font-src https: data:"><base target="_blank"><style>html,body{margin:0;padding:0}body{font-family:Inter,'Segoe UI',Arial,sans-serif;font-size:14px;line-height:1.55;color:#33474c;overflow-wrap:anywhere}img{max-width:100%;height:auto}blockquote{margin:6px 0 0 6px;padding-left:10px;border-left:2px solid #c9d6d3;color:#4b6066}table{max-width:100%}</style></head><body>${html}</body></html>`;
  const medir = () => {
    try { const b = ref.current?.contentDocument?.body; if (b) setAltura(Math.max(80, Math.ceil(b.getBoundingClientRect().height) + 24)); } catch { /* sem acesso */ }
  };
  return <iframe ref={ref} title="Conteúdo da mensagem" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" srcDoc={doc} onLoad={() => { medir(); setTimeout(medir, 400); setTimeout(medir, 1500); }} className="w-full border-0" style={{ height: altura }} />;
}

// Leitura em conversa (como no webmail): as mensagens com o mesmo assunto (sem Re:/Enc:) — da
// pasta aberta, da Caixa de entrada e de Enviados — em cartões, da mais antiga para a mais nova.
// A que foi clicada já vem aberta; as outras mostram só quem, quando e uma prévia, e abrem no clique.
function Leitura({ m, contaId, caixa, impressoPor, pastaId, emLinha, pasta, pastasMover, ocupado, temArquivo, temSpam, aoVoltar, aoResponder, aoAgir, aoBaixar, aoVer }) {
  const chaveDe = (x) => `${x.pasta}|${x.uid}`;
  const minha = chaveDe({ pasta: pastaId, uid: m.uid });
  const [conversa, setConversa] = useState(null);
  const [abertas, setAbertas] = useState(() => new Set([minha]));
  const [corpos, setCorpos] = useState({});
  const [carregando, setCarregando] = useState(null);
  const [erro, setErro] = useState("");
  const minhaRef = useRef(null);

  useEffect(() => {
    let vivo = true;
    conversaEmail(contaId, pastaId, m.assunto, m.uid).then((l) => vivo && setConversa(l || [])).catch(() => vivo && setConversa([]));
    return () => { vivo = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Lista final: a conversa achada no servidor, sempre com a mensagem aberta dentro.
  const itens = useMemo(() => {
    const l = (conversa || []).filter((x) => !(x.messageId && m.messageId && x.messageId === m.messageId && chaveDe(x) !== minha));
    const temMinha = l.some((x) => chaveDe(x) === minha);
    const todos = temMinha ? l : [...l, { ...m, pasta: pastaId }];
    return todos.sort((a, b) => String(a.data || "").localeCompare(String(b.data || "")));
  }, [conversa]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (itens.length > 1) minhaRef.current?.scrollIntoView({ block: "start" }); }, [itens.length]);

  async function alternar(x) {
    const k = chaveDe(x);
    if (abertas.has(k)) { setAbertas((a) => { const n = new Set(a); n.delete(k); return n; }); return; }
    setAbertas((a) => new Set([...a, k]));
    if (corpos[k]) return;
    setCarregando(k); setErro("");
    try { const c = await abrirEmail(contaId, x.pasta, x.uid); setCorpos((cs) => ({ ...cs, [k]: c })); }
    catch (e) { setErro(e.message); setAbertas((a) => { const n = new Set(a); n.delete(k); return n; }); }
    finally { setCarregando(null); }
  }

  // Botões do topo respondem à mensagem mais nova da conversa (como no webmail);
  // cada cartão aberto também tem os próprios botões.
  async function responderUltima(modo) {
    const ultima = itens[itens.length - 1];
    if (!ultima || chaveDe(ultima) === minha) return aoResponder(modo);
    const k = chaveDe(ultima);
    let c = corpos[k];
    if (!c) {
      setCarregando(k); setErro("");
      try { c = await abrirEmail(contaId, ultima.pasta, ultima.uid); setCorpos((cs) => ({ ...cs, [k]: c })); }
      catch (e) { setErro(e.message); return; } finally { setCarregando(null); }
    }
    aoResponder(modo, c, ultima.pasta);
  }

  // Imprimir / PDF: a conversa inteira (ou só uma mensagem), na folha da casa.
  const [imprimindo, setImprimindo] = useState(false);
  async function imprimir(sohEsta = null) {
    let w;
    try { w = abrirJanelaImpressao(); } catch (e) { setErro(e.message); return; }
    setImprimindo(true); setErro("");
    try {
      const alvo = sohEsta ? [sohEsta] : itens;
      const mensagens = [];
      for (const x of alvo) {
        const k = chaveDe(x);
        let c = k === minha ? m : corpos[k];
        if (!c) { c = await abrirEmail(contaId, x.pasta, x.uid); setCorpos((cs) => ({ ...cs, [k]: c })); }
        mensagens.push(c);
      }
      imprimirConversaEmail(w, { assunto: assuntoBase(m.assunto) || m.assunto, mensagens, caixa, impressoPor });
    } catch (e) { try { w.close(); } catch { /* já fechada */ } setErro(`Não consegui preparar a impressão: ${e.message}`); }
    finally { setImprimindo(false); }
  }

  const varias = itens.length > 1;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 px-3 py-2 sm:px-5">
        <button type="button" className={clsx("btn-ghost h-9 w-9 p-0", !emLinha && "md:hidden")} title="Voltar para a lista" aria-label="Voltar para a lista" onClick={aoVoltar}><ArrowLeft size={18} /></button>
        <button type="button" className="btn-primary h-9 px-3 text-sm" onClick={() => responderUltima("responder")}><Reply size={15} aria-hidden="true" /> Responder</button>
        <button type="button" className="btn-outline hidden h-9 px-3 text-sm sm:inline-flex" onClick={() => responderUltima("responderTodos")}><ReplyAll size={15} aria-hidden="true" /> Responder a todos</button>
        <button type="button" className="btn-outline h-9 px-3 text-sm" onClick={() => responderUltima("encaminhar")}><Forward size={15} aria-hidden="true" /> <span className="hidden sm:inline">Encaminhar</span></button>
        <div className="ml-auto flex items-center gap-1">
          <BotaoIcone titulo={m.estrela ? "Tirar estrela" : "Pôr estrela"} icone={Star} onClick={() => aoAgir(m.estrela ? "semEstrela" : "estrela")} desativado={ocupado} />
          <BotaoIcone titulo={varias ? "Imprimir / PDF da conversa inteira" : "Imprimir / PDF"} icone={Printer} girando={false} onClick={() => imprimir()} desativado={imprimindo || conversa === null} />
          <BotaoIcone titulo="Marcar como não lida" icone={Mail} onClick={() => aoAgir("naoLido")} desativado={ocupado} />
          <SeletorMover pastas={pastasMover} aoEscolher={(d) => aoAgir("mover", d)} desativado={ocupado} />
          {temArquivo && pasta?.tipo !== "arquivo" && <BotaoIcone titulo="Arquivar" icone={Archive} onClick={() => aoAgir("arquivar")} desativado={ocupado} />}
          {temSpam && pasta?.tipo !== "spam" && <BotaoIcone titulo="Marcar como spam" icone={ShieldAlert} onClick={() => aoAgir("spam")} desativado={ocupado} />}
          <BotaoIcone titulo={pasta?.tipo === "lixeira" ? "Excluir de vez" : "Excluir"} icone={Trash2} onClick={() => aoAgir("excluir")} desativado={ocupado} perigo />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-7">
        <h2 className="font-display text-xl font-semibold text-slate-900">{assuntoBase(m.assunto) || m.assunto || "(sem assunto)"}</h2>
        <p className="mb-3 mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
          {conversa === null ? <><Loader2 size={12} className="animate-spin" aria-hidden="true" /> Buscando a conversa…</> : `${itens.length} ${itens.length > 1 ? "mensagens" : "mensagem"}`}
        </p>
        {erro && <p className="mb-2 rounded-lg bg-bad-50 p-2 text-xs text-bad-700">{erro}</p>}
        {!varias ? (
          <CorpoCompleto m={m} aoBaixar={(a) => aoBaixar(a)} aoVer={(a) => aoVer(a)} />
        ) : (
          <div className="flex flex-col gap-3">
            {itens.map((x) => {
              const k = chaveDe(x), aberto = abertas.has(k), c = k === minha ? m : corpos[k];
              return (
                <article key={k} ref={k === minha ? minhaRef : undefined} className={clsx("scroll-mt-2 rounded-xl border bg-white", aberto ? "border-slate-200 shadow-sm" : "border-slate-200 hover:bg-slate-50")}>
                  {aberto && c ? (
                    <div className="px-4 pb-3 pt-3">
                      <CorpoCompleto m={c} aoRecolher={() => alternar(x)} aoBaixar={(a) => aoBaixar(a, { pasta: x.pasta, uid: x.uid })} aoVer={(a) => aoVer(a, { pasta: x.pasta, uid: x.uid })}
                        aoResponder={(modo) => (k === minha ? aoResponder(modo) : aoResponder(modo, c, x.pasta))}
                        aoImprimir={() => imprimir(x)} />
                    </div>
                  ) : (
                    <button type="button" onClick={() => alternar(x)} className="block w-full px-4 py-3 text-left" aria-expanded={aberto}>
                      <span className="flex items-center gap-2">
                        <b className={clsx("min-w-0 flex-1 truncate text-sm", x.lida === false ? "text-slate-900" : "text-slate-700")}>{nomeOuEmail(x.de)}</b>
                        {x.temAnexo && <Paperclip size={13} className="shrink-0 text-slate-400" aria-label="Com anexo" />}
                        <span className="shrink-0 text-xs text-slate-400">{quando(x.data)}</span>
                        {carregando === k && <Loader2 size={14} className="shrink-0 animate-spin text-slate-400" aria-label="Abrindo" />}
                      </span>
                      <span className="mt-0.5 block truncate text-[13px] text-slate-500">{x.previa || (x.para?.length ? `Para: ${listaTexto(x.para)}` : "")}</span>
                    </button>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// Visualizar anexo sem baixar: PDF e imagem pelo próprio navegador; texto/CSV/XML, planilha
// (.xlsx) e Word (.docx) lidos aqui. Outros tipos só baixam.
function VisualizarAnexo({ previa, aoFechar }) {
  const [aba, setAba] = useState(0);
  // Celular/tablet não mostra PDF dentro da página (Android fica em branco, iPhone só a 1ª
  // página): lá as páginas são desenhadas pelo pdf.js. No computador fica o leitor do navegador.
  const pdfNativo = typeof window !== "undefined" && !window.matchMedia?.("(pointer: coarse)").matches && window.innerWidth >= 768;
  const tipo = previa ? tipoPrevia(previa.nome, previa.tipo) : null;
  const mime = previa ? mimeDaPrevia(previa.nome, previa.tipo) : "";
  const url = useMemo(() => (previa?.bytes && (tipo === "pdf" || tipo === "imagem") ? URL.createObjectURL(new Blob([previa.bytes], { type: mime })) : ""), [previa?.bytes]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  useEffect(() => setAba(0), [previa?.nome]);
  const conteudo = useMemo(() => {
    if (!previa?.bytes) return null;
    try {
      if (tipo === "planilha") return { abas: lerXlsx(previa.bytes) };
      if (tipo === "documento") return { paragrafos: lerDocx(previa.bytes) };
      if (tipo === "texto") return { texto: textoDe(previa.bytes) };
    } catch { return { falhou: true }; }
    return null;
  }, [previa?.bytes]); // eslint-disable-line react-hooks/exhaustive-deps

  const baixar = () => previa?.bytes && baixarBytes(previa.nome, previa.tipo, previa.bytes);
  const planilha = conteudo?.abas?.[aba];
  return (
    <Modal titulo={previa?.nome || ""} aberto={!!previa} aoFechar={aoFechar} largura="max-w-5xl">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn-primary h-9 px-3 text-sm" onClick={baixar} disabled={!previa?.bytes}><Download size={15} aria-hidden="true" /> Baixar</button>
          {url && <a className="btn-outline h-9 px-3 text-sm" href={url} target="_blank" rel="noreferrer">Abrir em outra aba</a>}
          {conteudo?.abas?.length > 1 && (
            <div className="ml-auto flex flex-wrap gap-1" role="tablist" aria-label="Abas da planilha">
              {conteudo.abas.map((a, i) => (
                <button key={i} type="button" role="tab" aria-selected={i === aba} onClick={() => setAba(i)}
                  className={clsx("rounded-full px-3 py-1 text-xs", i === aba ? "bg-brand-600 font-semibold text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200")}>{a.nome}</button>
              ))}
            </div>
          )}
        </div>
        <div className="min-h-[50vh] overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
          {previa?.erro ? <p className="p-6 text-sm text-bad-700">{previa.erro}</p>
            : !previa?.bytes ? <div className="grid h-[60vh] place-items-center text-sm text-slate-500"><Loader2 className="animate-spin" aria-label="Carregando o anexo" /></div>
            : tipo === "pdf" ? (pdfNativo ? <iframe title={previa.nome} src={url} className="h-[72vh] w-full border-0 bg-white" /> : <PaginasPdf bytes={previa.bytes} />)
            : tipo === "imagem" ? <div className="grid max-h-[72vh] place-items-center overflow-auto p-3"><img src={url} alt={previa.nome} className="max-w-full" /></div>
            : conteudo?.texto != null ? <pre className="max-h-[72vh] overflow-auto whitespace-pre-wrap break-words bg-white p-4 font-mono text-xs text-slate-700">{conteudo.texto}</pre>
            : conteudo?.paragrafos ? (
              <div className="max-h-[72vh] overflow-auto bg-white px-8 py-6 text-sm leading-relaxed text-slate-800">
                {conteudo.paragrafos.map((t, i) => <p key={i} className="min-h-[1em] whitespace-pre-wrap">{t}</p>)}
              </div>
            )
            : planilha ? (
              <div className="max-h-[72vh] overflow-auto bg-white">
                <table className="border-collapse text-xs">
                  <tbody>
                    {planilha.linhas.map((l, i) => (
                      <tr key={i} className={i === 0 ? "bg-slate-100 font-semibold" : ""}>
                        {l.map((c, j) => <td key={j} className="max-w-[280px] truncate border border-slate-200 px-2 py-1" title={c}>{c}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {planilha.cortada && <p className="p-2 text-xs text-slate-500">Mostrando as primeiras 500 linhas. Baixe para ver tudo.</p>}
                {!planilha.linhas.length && <p className="p-6 text-sm text-slate-500">Aba vazia.</p>}
              </div>
            )
            : <p className="p-6 text-sm text-slate-600">Não consegui mostrar este arquivo aqui. Use <b>Baixar</b> para abrir no computador.</p>}
        </div>
      </div>
    </Modal>
  );
}

// PDF desenhado página a página (pdf.js, que o painel já usa no RH).
const MAX_PAGINAS_PDF = 60;
function PaginasPdf({ bytes }) {
  const caixa = useRef(null);
  const [estado, setEstado] = useState({ total: 0, erro: "" });
  useEffect(() => {
    let vivo = true, doc = null;
    (async () => {
      try {
        const [pdfjs, worker] = await Promise.all([
          import("pdfjs-dist/legacy/build/pdf.mjs"),
          import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
        ]);
        if (!pdfjs.GlobalWorkerOptions.workerSrc) pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
        doc = await pdfjs.getDocument({ data: bytes.slice(), useWorkerFetch: false, isEvalSupported: false }).promise;
        if (!vivo) return;
        setEstado({ total: doc.numPages, erro: "" });
        const largura = Math.max(280, (caixa.current?.clientWidth || 600) - 16);
        const nitidez = Math.min(window.devicePixelRatio || 1, 2);
        for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGINAS_PDF) && vivo; n++) {
          const pagina = await doc.getPage(n);
          const v0 = pagina.getViewport({ scale: 1 });
          const vp = pagina.getViewport({ scale: (largura / v0.width) * nitidez });
          const tela = document.createElement("canvas");
          tela.width = vp.width; tela.height = vp.height;
          tela.style.width = `${largura}px`; tela.className = "mx-auto mb-2 block bg-white shadow-sm";
          tela.setAttribute("aria-label", `Página ${n}`);
          await pagina.render({ canvasContext: tela.getContext("2d"), viewport: vp }).promise;
          if (vivo) caixa.current?.appendChild(tela);
        }
      } catch { if (vivo) setEstado({ total: 0, erro: "Não consegui mostrar este PDF aqui. Use Baixar." }); }
    })();
    return () => { vivo = false; doc?.destroy(); if (caixa.current) caixa.current.innerHTML = ""; }; // eslint-disable-line react-hooks/exhaustive-deps
  }, [bytes]);
  return (
    <div className="max-h-[72vh] overflow-auto p-2">
      {estado.erro && <p className="p-4 text-sm text-bad-700">{estado.erro}</p>}
      {!estado.total && !estado.erro && <div className="grid h-40 place-items-center"><Loader2 className="animate-spin text-slate-400" aria-label="Abrindo o PDF" /></div>}
      <div ref={caixa} />
      {estado.total > MAX_PAGINAS_PDF && <p className="p-2 text-center text-xs text-slate-500">Mostrando {MAX_PAGINAS_PDF} de {estado.total} páginas. Baixe para ver tudo.</p>}
    </div>
  );
}

// Uma mensagem por inteiro: quem mandou, para quem, quando, corpo e anexos.
function CorpoCompleto({ m, aoBaixar, aoVer, aoRecolher, aoResponder, aoImprimir }) {
  const [baixando, setBaixando] = useState(null);
  const [detalhes, setDetalhes] = useState(false);
  const data = m.data ? new Date(m.data).toLocaleString("pt-BR", { weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
  return (
    <>
      <div className={clsx("flex items-start gap-3 border-b border-slate-100 pb-3", aoRecolher && "cursor-pointer")} onClick={aoRecolher} title={aoRecolher ? "Recolher" : undefined}>
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand-ink font-semibold text-white">{inicial(m.de)}</span>
        <div className="min-w-0 flex-1 text-sm">
          <div className="truncate"><b className="text-slate-800">{nomeOuEmail(m.de)}</b> {m.de?.nome && <span className="text-slate-400">&lt;{m.de.email}&gt;</span>}</div>
          {/* Como no webmail: a setinha mostra todos os destinatários sem recolher a mensagem. */}
          <button type="button" onClick={(e) => { e.stopPropagation(); setDetalhes((d) => !d); }} aria-expanded={detalhes}
            title={detalhes ? "Esconder detalhes" : "Ver todos os destinatários"}
            className="flex max-w-full items-center gap-1 rounded text-left text-xs text-slate-500 hover:text-slate-800">
            <span className="truncate">Para: {(m.para || []).map(nomeOuEmail).join(", ") || "—"}{m.cc?.length ? ` · Cc: ${m.cc.map(nomeOuEmail).join(", ")}` : ""}</span>
            <ChevronDown size={14} className={clsx("shrink-0 transition-transform", detalhes && "rotate-180")} aria-hidden="true" />
          </button>
        </div>
        <span className="shrink-0 text-xs text-slate-400">{data}</span>
      </div>
      {detalhes && (
        <dl className="mt-2 grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 rounded-lg bg-slate-50 p-3 text-xs" onClick={(e) => e.stopPropagation()}>
          <dt className="text-slate-500">De:</dt><dd className="break-words text-slate-800">{listaTexto([m.de].filter((x) => x?.email))}</dd>
          <dt className="text-slate-500">Para:</dt><dd className="break-words text-slate-800">{listaTexto(m.para) || "—"}</dd>
          {m.cc?.length > 0 && <><dt className="text-slate-500">Cc:</dt><dd className="break-words text-slate-800">{listaTexto(m.cc)}</dd></>}
          {m.cco?.length > 0 && <><dt className="text-slate-500">Cco:</dt><dd className="break-words text-slate-800">{listaTexto(m.cco)}</dd></>}
          {m.responderPara?.length > 0 && listaTexto(m.responderPara) !== listaTexto([m.de]) && <><dt className="text-slate-500">Responder para:</dt><dd className="break-words text-slate-800">{listaTexto(m.responderPara)}</dd></>}
          <dt className="text-slate-500">Data:</dt><dd className="text-slate-800">{m.data ? new Date(m.data).toLocaleString("pt-BR", { dateStyle: "full", timeStyle: "short" }) : "—"}</dd>
          <dt className="text-slate-500">Assunto:</dt><dd className="break-words text-slate-800">{m.assunto || "(sem assunto)"}</dd>
        </dl>
      )}
      <div className="py-3"><CorpoMensagem html={m.html} /></div>
      {m.anexos?.length > 0 && (
        <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
          {m.anexos.map((a) => {
            const ver = !!tipoPrevia(a.nome, a.tipo);
            const baixar = async () => { setBaixando(a.indice); await aoBaixar(a); setBaixando(null); };
            return (
              <div key={a.indice} className="flex w-64 items-center rounded-xl border border-slate-200 hover:bg-slate-50">
                <button type="button" onClick={() => (ver ? aoVer(a) : baixar())} title={ver ? "Visualizar" : "Baixar"}
                  className="flex min-w-0 flex-1 items-center gap-2.5 py-2 pl-3 text-left">
                  <span className="grid h-9 w-8 shrink-0 place-items-center rounded bg-slate-600 text-[9px] font-bold uppercase text-white">{(a.nome.split(".").pop() || "arq").slice(0, 4)}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-slate-800">{a.nome}</span><span className="text-xs text-slate-500">{tamanho(a.tamanho)} · {ver ? "Visualizar" : "Baixar"}</span></span>
                </button>
                <button type="button" onClick={baixar} disabled={baixando === a.indice} className="grid h-11 w-10 shrink-0 place-items-center rounded-r-xl text-slate-400 hover:text-slate-700" title="Baixar" aria-label={`Baixar ${a.nome}`}>
                  {baixando === a.indice ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} aria-hidden="true" />}
                </button>
              </div>
            );
          })}
        </div>
      )}
      {aoResponder && (
        <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
          <button type="button" className="btn-outline h-8 px-3 text-xs" onClick={() => aoResponder("responder")}><Reply size={14} aria-hidden="true" /> Responder</button>
          <button type="button" className="btn-outline h-8 px-3 text-xs" onClick={() => aoResponder("responderTodos")}><ReplyAll size={14} aria-hidden="true" /> Responder a todos</button>
          <button type="button" className="btn-outline h-8 px-3 text-xs" onClick={() => aoResponder("encaminhar")}><Forward size={14} aria-hidden="true" /> Encaminhar</button>
          {aoImprimir && <button type="button" className="btn-outline h-8 px-3 text-xs" onClick={aoImprimir} title="Imprimir ou salvar em PDF só esta mensagem"><Printer size={14} aria-hidden="true" /> Imprimir</button>}
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------- escrever / responder / encaminhar
function Escrever({ estado, contas, assinaturaDe, aoFechar, aoEnviado }) {
  return <Modal titulo={!estado ? "" : estado.modo === "novo" ? "Nova mensagem" : estado.modo === "encaminhar" ? "Encaminhar" : "Responder"} aberto={!!estado} aoFechar={aoFechar} largura="max-w-3xl">
    {estado && <FormEscrever key={`${estado.modo}-${estado.base?.uid || "novo"}-${estado.rascunho?.uid || ""}`} estado={estado} contas={contas} assinaturaDe={assinaturaDe} aoFechar={aoFechar} aoEnviado={aoEnviado} />}
  </Modal>;
}

function FormEscrever({ estado, contas, assinaturaDe, aoFechar, aoEnviado }) {
  const [contaId, setContaId] = useState(estado.contaId);
  const [para, setPara] = useState(estado.para || "");
  const [cc, setCc] = useState(estado.cc || "");
  const [cco, setCco] = useState(estado.cco || "");
  const [verCopias, setVerCopias] = useState(!!(estado.cc || estado.cco));
  const [assunto, setAssunto] = useState(estado.assunto || "");
  const [anexos, setAnexos] = useState(estado.anexos || []);
  const [comOriginal, setComOriginal] = useState(estado.comOriginal ?? true);
  const [anexosOriginais, setAnexosOriginais] = useState(estado.anexosOriginais ?? true);
  // Rascunho: { contaId, uid } da versão guardada na pasta Rascunhos da caixa.
  const [rascunho, setRascunho] = useState(estado.rascunho || null);
  const [salvoEm, setSalvoEm] = useState(null);
  const [salvandoRasc, setSalvandoRasc] = useState(false);
  const terminou = useRef(false); // enviado ou descartado: não salva mais
  const ultimoSalvo = useRef(null);
  // O texto também fica guardado aqui: ao fechar a janela o editor já saiu da tela.
  const htmlRef = useRef(estado.corpoHtml || "");
  const htmlAtual = () => (editor.current ? editor.current.innerHTML : htmlRef.current);
  const textoAtual = () => (editor.current ? editor.current.innerText : htmlRef.current.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " "));
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");
  const editor = useRef(null);
  const arquivos = useRef(null);
  const conta = contas.find((c) => c.id === contaId) || contas[0];
  const assinatura = conta?.assinaturaAtiva !== false;
  const previaAssinatura = useMemo(() => assinaturaHtml(assinaturaDe(conta), { previa: true, base: BASE }), [conta]); // eslint-disable-line react-hooks/exhaustive-deps
  const totalAnexos = anexos.reduce((s, a) => s + a.tamanho, 0);

  useEffect(() => {
    if (estado.corpoHtml && editor.current) editor.current.innerHTML = estado.corpoHtml;
    if (estado.rascunho) ultimoSalvo.current = retrato(); // rascunho reaberto: só salva de novo se mudar
    editor.current?.focus();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- rascunho: botão, a cada 1 minuto (se mudou) e ao fechar a janela sem enviar
  const retrato = () => JSON.stringify([contaId, para, cc, cco, assunto, htmlAtual(), anexos.map((a) => [a.nome, a.tamanho]), comOriginal, anexosOriginais]);
  const temConteudo = () => !!(para.trim() || cc.trim() || cco.trim() || assunto.trim() || textoAtual().trim() || anexos.length);
  async function guardarRascunho(silencioso = false) {
    if (terminou.current || salvandoRasc) return;
    if (!temConteudo()) { if (!silencioso) setErro("Escreva alguma coisa antes de salvar o rascunho."); return; }
    const foto = retrato();
    if (foto === ultimoSalvo.current) return;
    setSalvandoRasc(true); if (!silencioso) setErro("");
    try {
      const outraCaixa = rascunho && rascunho.contaId !== conta.id ? rascunho : null;
      const r = await salvarRascunhoEmail({
        conta: conta.id, para, cc, cco, assunto, html: htmlAtual(),
        anexos: anexos.map(({ nome, tipo, base64 }) => ({ nome, tipo, base64 })),
        inReplyTo: estado.base && estado.modo !== "encaminhar" ? estado.base.messageId : estado.inReplyTo,
        referencias: estado.base && estado.modo !== "encaminhar" ? estado.base.referencias : estado.referencias,
        info: { modo: estado.modo, origem: estado.base ? { pasta: estado.origemPasta, uid: estado.base.uid } : null, comOriginal, anexosOriginais },
        substituir: rascunho && !outraCaixa ? rascunho.uid : undefined,
      });
      if (outraCaixa) apagarRascunhoEmail(outraCaixa.contaId, outraCaixa.uid).catch(() => {});
      ultimoSalvo.current = foto;
      setRascunho({ contaId: conta.id, uid: r.uid });
      setSalvoEm(new Date());
    } catch (e) { if (!silencioso) setErro(e.message); } finally { setSalvandoRasc(false); }
  }
  const atual = useRef(guardarRascunho);
  atual.current = guardarRascunho;
  useEffect(() => {
    const t = setInterval(() => atual.current(true), 60_000);
    return () => { clearInterval(t); atual.current(true); }; // fechou sem enviar: guarda o que tiver
  }, []);
  async function descartar() {
    if (rascunho && window.confirm("Apagar também o rascunho salvo?")) {
      terminou.current = true;
      apagarRascunhoEmail(rascunho.contaId, rascunho.uid).catch(() => {});
    } else if (!rascunho) {
      terminou.current = true;
    }
    aoFechar();
  }

  const formatar = (cmd, valor) => { editor.current?.focus(); document.execCommand(cmd, false, valor); };
  async function adicionar(files) {
    const novos = [];
    for (const f of files) {
      if (totalAnexos + novos.reduce((s, a) => s + a.tamanho, 0) + f.size > LIMITE_ANEXOS) { setErro("Os anexos passam de 18 MB. Para arquivos grandes, mande o link do Google Drive."); break; }
      novos.push({ nome: f.name, tipo: f.type || "application/octet-stream", tamanho: f.size, base64: await arquivoParaBase64(f) });
    }
    setAnexos((a) => [...a, ...novos]);
  }

  async function enviar() {
    setErro("");
    const corpo = editor.current?.innerHTML || "";
    const vazioTexto = !(editor.current?.innerText || "").trim();
    const destinos = lerEnderecos(para);
    if (!destinos.length) return setErro("Coloque pelo menos um destinatário em \"Para\".");
    if (!assunto.trim() && !window.confirm("Enviar sem assunto?")) return;
    if (vazioTexto && !anexos.length && estado.modo === "novo" && !window.confirm("A mensagem está vazia. Enviar assim mesmo?")) return;
    let html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1f3338">${corpo}</div>`;
    if (assinatura) html += `<br>${assinaturaHtml(assinaturaDe(conta))}`;
    if (estado.base && comOriginal) html += citacaoHtml(estado.base, estado.modo === "encaminhar" ? "encaminhar" : "responder");
    setEnviando(true);
    try {
      await enviarEmail({
        conta: conta.id, para, cc: verCopias ? cc : "", cco: verCopias ? cco : "", assunto: assunto.trim(), html,
        anexos: anexos.map(({ nome, tipo, base64 }) => ({ nome, tipo, base64 })),
        inReplyTo: estado.base && estado.modo !== "encaminhar" ? estado.base.messageId : estado.inReplyTo,
        referencias: estado.base && estado.modo !== "encaminhar" ? estado.base.referencias : estado.referencias,
        origem: estado.base ? { pasta: estado.origemPasta, uid: estado.base.uid, modo: estado.modo === "encaminhar" ? "encaminhar" : "responder" } : undefined,
        anexosOriginais: estado.modo === "encaminhar" && anexosOriginais,
        rascunho: rascunho && rascunho.contaId === conta.id ? rascunho.uid : undefined,
      });
      terminou.current = true;
      if (rascunho && rascunho.contaId !== conta.id) apagarRascunhoEmail(rascunho.contaId, rascunho.uid).catch(() => {});
      aoEnviado();
    } catch (e) { setErro(e.message); } finally { setEnviando(false); }
  }

  const campo = "h-9 w-full min-w-0 bg-transparent text-sm outline-none";
  return (
    <div className="space-y-0">
      <div className="flex items-center gap-2 border-b border-slate-100 py-1.5">
        <span className="w-14 shrink-0 text-sm text-slate-500">De</span>
        <select className="h-9 w-full bg-transparent text-sm outline-none" value={conta.id} onChange={(e) => setContaId(e.target.value)} aria-label="Enviar pela caixa">
          {contas.map((c) => <option key={c.id} value={c.id}>{(c.nomeExibicao || assinaturaDe(c).nome)} &lt;{c.email}&gt;</option>)}
        </select>
      </div>
      <div className="flex items-center gap-2 border-b border-slate-100 py-1.5">
        <label htmlFor="em-para" className="w-14 shrink-0 text-sm text-slate-500">Para</label>
        <input id="em-para" className={campo} value={para} onChange={(e) => setPara(e.target.value)} placeholder="nome@empresa.com.br, outro@…" autoComplete="email" />
        {!verCopias && <button type="button" className="shrink-0 text-xs font-semibold text-slate-500 hover:text-slate-800" onClick={() => setVerCopias(true)}>Cc/Cco</button>}
      </div>
      {verCopias && <>
        <div className="flex items-center gap-2 border-b border-slate-100 py-1.5"><label htmlFor="em-cc" className="w-14 shrink-0 text-sm text-slate-500">Cc</label><input id="em-cc" className={campo} value={cc} onChange={(e) => setCc(e.target.value)} /></div>
        <div className="flex items-center gap-2 border-b border-slate-100 py-1.5"><label htmlFor="em-cco" className="w-14 shrink-0 text-sm text-slate-500" title="Cópia oculta">Cco</label><input id="em-cco" className={campo} value={cco} onChange={(e) => setCco(e.target.value)} placeholder="ninguém vê quem está aqui" /></div>
      </>}
      <div className="flex items-center gap-2 border-b border-slate-100 py-1.5">
        <label htmlFor="em-assunto" className="w-14 shrink-0 text-sm text-slate-500">Assunto</label>
        <input id="em-assunto" className={campo} value={assunto} onChange={(e) => setAssunto(e.target.value)} />
      </div>
      <div className="flex items-center gap-0.5 border-b border-slate-100 py-1">
        <BotaoIcone titulo="Negrito" icone={Bold} onClick={() => formatar("bold")} />
        <BotaoIcone titulo="Itálico" icone={Italic} onClick={() => formatar("italic")} />
        <BotaoIcone titulo="Sublinhado" icone={Underline} onClick={() => formatar("underline")} />
        <BotaoIcone titulo="Lista" icone={List} onClick={() => formatar("insertUnorderedList")} />
        <BotaoIcone titulo="Link" icone={Link2} onClick={() => { const u = window.prompt("Endereço do link (https://…)"); if (u && /^(https?:|mailto:)/i.test(u.trim())) formatar("createLink", u.trim()); }} />
        <BotaoIcone titulo="Anexar arquivo" icone={Paperclip} onClick={() => arquivos.current?.click()} />
        <input ref={arquivos} type="file" multiple className="hidden" onChange={(e) => { adicionar([...e.target.files]); e.target.value = ""; }} />
      </div>
      <div ref={editor} contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label="Texto da mensagem"
        className="min-h-[180px] rounded-lg px-2 py-3 text-[14px] leading-relaxed text-slate-800 outline-none [&_a]:text-brand-700 [&_a]:underline [&_ul]:list-disc [&_ul]:pl-6"
        onInput={() => { htmlRef.current = editor.current?.innerHTML || ""; }}
        onPaste={(e) => { if (e.clipboardData.files?.length) { e.preventDefault(); adicionar([...e.clipboardData.files]); } }} />
      {assinatura ? (
        <div className="border-t border-dashed border-slate-200 pt-2">
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Assinatura (automática)</p>
          <div className="overflow-x-auto"><div className="pointer-events-none w-max" dangerouslySetInnerHTML={{ __html: previaAssinatura }} /></div>
        </div>
      ) : <p className="text-xs text-slate-400">Esta caixa está sem assinatura (ligue na configuração da caixa).</p>}
      {estado.base && (
        <div className="mt-2 space-y-1 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
          <label className="flex items-center gap-2"><input type="checkbox" className="accent-brand-600" checked={comOriginal} onChange={(e) => setComOriginal(e.target.checked)} /> Incluir a mensagem original ({nomeOuEmail(estado.base.de)}, “{estado.base.assunto}”)</label>
          {estado.modo === "encaminhar" && estado.base.anexos?.length > 0 && (
            <label className="flex items-center gap-2"><input type="checkbox" className="accent-brand-600" checked={anexosOriginais} onChange={(e) => setAnexosOriginais(e.target.checked)} /> Levar os {estado.base.anexos.length} anexo(s) da mensagem original</label>
          )}
        </div>
      )}
      {anexos.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {anexos.map((a, i) => (
            <span key={i} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2 py-1 text-xs">
              <Paperclip size={12} aria-hidden="true" /><span className="max-w-[14rem] truncate">{a.nome}</span><span className="text-slate-400">{tamanho(a.tamanho)}</span>
              <button type="button" aria-label={`Tirar ${a.nome}`} onClick={() => setAnexos((x) => x.filter((_, j) => j !== i))}><X size={12} /></button>
            </span>
          ))}
        </div>
      )}
      {erro && <p className="mt-2 rounded-lg bg-bad-50 px-3 py-2 text-sm text-bad-700" role="alert">{erro}</p>}
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
        <button type="button" className="btn-ghost text-sm" onClick={descartar} disabled={enviando}>Descartar</button>
        <span className="ml-auto hidden text-xs text-slate-400 sm:inline" aria-live="polite">
          {salvandoRasc ? "Salvando rascunho…" : salvoEm ? `Rascunho salvo às ${salvoEm.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : ""}
        </span>
        <button type="button" className="btn-outline px-3 text-sm" onClick={() => guardarRascunho(false)} disabled={enviando || salvandoRasc} title="Guarda na pasta Rascunhos (também salva sozinho a cada minuto)">
          {salvandoRasc ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <FileText size={15} aria-hidden="true" />} <span className="hidden sm:inline">Salvar rascunho</span>
        </button>
        <button type="button" className="btn-primary px-5" onClick={enviar} disabled={enviando}>
          {enviando ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Send size={16} aria-hidden="true" />} {enviando ? "Enviando…" : "Enviar"}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- conectar / configurar caixa
function FormCaixa({ aberto, inicial, ini, aoFechar, aoSalvar, aoRemover }) {
  return <Modal titulo={inicial?.id ? "Configurar caixa" : "Conectar caixa de e-mail"} aberto={aberto} aoFechar={aoFechar} largura="max-w-xl">
    {aberto && <CamposCaixa key={inicial?.id || "nova"} inicial={inicial || {}} ini={ini} aoFechar={aoFechar} aoSalvar={aoSalvar} aoRemover={aoRemover} />}
  </Modal>;
}

function CamposCaixa({ inicial, ini, aoFechar, aoSalvar, aoRemover }) {
  const editando = !!inicial.id;
  const [email, setEmail] = useState(inicial.email || "");
  const [provedor, setProvedor] = useState(inicial.provedor || "");
  const [senha, setSenha] = useState("");
  const [nomeExibicao, setNomeExibicao] = useState(inicial.nomeExibicao || "");
  const [cargo, setCargo] = useState(inicial.cargoAssinatura || "");
  const [assinaturaAtiva, setAssinaturaAtiva] = useState(inicial.assinaturaAtiva !== false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const prov = provedor || (/@(gmail|googlemail)\.com$/i.test(email.trim()) ? "gmail" : "hostinger");
  const previa = useMemo(() => assinaturaHtml({ nome: nomeExibicao.trim() || ini.nome, cargo: cargo.trim() || ini.cargo, email: email.trim() || "seu@email" }, { previa: true, base: BASE }), [nomeExibicao, cargo, email, ini]);

  async function salvar(e) {
    e.preventDefault();
    setErro(""); setSalvando(true);
    try {
      const c = await salvarCaixa({ id: inicial.id, email: email.trim(), provedor: prov, senha, nomeExibicao: nomeExibicao.trim(), cargoAssinatura: cargo.trim(), assinaturaAtiva });
      aoSalvar(c);
    } catch (err) { setErro(err.message); } finally { setSalvando(false); }
  }

  return (
    <form onSubmit={salvar} className="space-y-4">
      {inicial.ultimoErro && <p className="rounded-lg bg-bad-50 px-3 py-2 text-sm text-bad-700">Último problema: {inicial.ultimoErro} Digite a senha de novo para reconectar.</p>}
      <div>
        <label className="label" htmlFor="cx-email">Endereço de e-mail</label>
        <input id="cx-email" className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="seunome@minaslab.online" autoComplete="email" autoFocus={!editando} />
      </div>
      <div>
        <span className="label">Onde fica esta caixa</span>
        <div className="flex gap-2">
          {[["hostinger", "Hostinger (@minaslab…)"], ["gmail", "Gmail"]].map(([v, r]) => (
            <button key={v} type="button" onClick={() => setProvedor(v)} className={clsx("flex-1 rounded-xl border px-3 py-2 text-sm", prov === v ? "border-brand-600 bg-brand-50 font-semibold text-brand-800" : "border-slate-200 text-slate-600")}>{r}</button>
          ))}
        </div>
      </div>
      <div>
        <label className="label" htmlFor="cx-senha">{prov === "gmail" ? "Senha de app do Google" : "Senha do e-mail"}{editando && <span className="font-normal text-slate-400"> (deixe vazio para manter)</span>}</label>
        <input id="cx-senha" className="input" type="password" value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="new-password" required={!editando} placeholder={prov === "gmail" ? "16 letras, ex.: abcd efgh ijkl mnop" : ""} />
        {prov === "gmail" ? (
          <div className="mt-2 rounded-lg bg-sky-50 px-3 py-2 text-xs leading-relaxed text-sky-900">
            O Gmail não aceita a senha normal em outros programas. Para gerar a senha de app:
            <ol className="ml-4 mt-1 list-decimal">
              <li>Ligue a <b>Verificação em duas etapas</b> na sua Conta Google (se ainda não estiver).</li>
              <li>Abra <a className="font-semibold underline" href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener noreferrer">myaccount.google.com/apppasswords</a>, dê o nome “Painel MinasLab” e clique em Criar.</li>
              <li>Copie as 16 letras e cole aqui.</li>
            </ol>
          </div>
        ) : <p className="mt-1 text-xs text-slate-500">A mesma senha que você usa no webmail da Hostinger. Fica guardada cifrada; ninguém consegue ver.</p>}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="cx-nome">Nome no “De:” e na assinatura</label>
          <input id="cx-nome" className="input" value={nomeExibicao} onChange={(e) => setNomeExibicao(e.target.value)} placeholder={ini.nome} />
        </div>
        <div>
          <label className="label" htmlFor="cx-cargo">Cargo na assinatura</label>
          <input id="cx-cargo" className="input" value={cargo} onChange={(e) => setCargo(e.target.value)} placeholder={ini.cargo || "cargo do RH"} />
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" className="h-4 w-4 accent-brand-600" checked={assinaturaAtiva} onChange={(e) => setAssinaturaAtiva(e.target.checked)} /> Colocar a assinatura MinasLab nos e-mails desta caixa</label>
      {assinaturaAtiva && <div className="overflow-x-auto rounded-xl border border-slate-200 p-3"><div className="pointer-events-none origin-top-left scale-[0.8]" dangerouslySetInnerHTML={{ __html: previa }} /></div>}
      {erro && <p className="rounded-lg bg-bad-50 px-3 py-2 text-sm text-bad-700" role="alert">{erro}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        {editando ? <button type="button" className="btn-ghost text-sm text-bad-700" onClick={() => { if (window.confirm(`Desconectar ${inicial.email} do painel? Os e-mails continuam na caixa.`)) aoRemover(inicial); }}><Trash2 size={15} aria-hidden="true" /> Desconectar</button> : <span />}
        <div className="flex gap-2">
          <button type="button" className="btn-outline" onClick={aoFechar} disabled={salvando}>Cancelar</button>
          <button type="submit" className="btn-primary" disabled={salvando}>{salvando ? <><Loader2 size={16} className="animate-spin" aria-hidden="true" /> Testando a conexão…</> : editando ? "Salvar" : "Conectar"}</button>
        </div>
      </div>
    </form>
  );
}
