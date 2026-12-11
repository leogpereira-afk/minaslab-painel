// Uma conversa aberta: mensagens, envio, tique de "visualizado" e participantes do grupo.
// Atualiza sozinha a cada poucos segundos (só as mensagens novas, pela posição `seq`).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlarmClock, ArrowLeft, Check, CheckCheck, ClipboardList, CornerUpRight, Loader2, Megaphone, Mic, PanelRight, Paperclip, Pencil, Pin, PinOff, Reply, Send, Smile, Star, Trash2, UserPlus, X } from "lucide-react";
import { clsx } from "clsx";
import Avatar from "../tarefas/Avatar.jsx";
import SobreConversa from "./SobreConversa.jsx";
import FotoGrupo from "./FotoGrupo.jsx";
import AnexoMensagem from "./AnexoMensagem.jsx";
import GravadorAudio from "./GravadorAudio.jsx";
import SeletorEmoji from "./SeletorEmoji.jsx";
import ReacoesMensagem, { BotaoReagir } from "./ReacoesMensagem.jsx";
import EditorMensagem from "./EditorMensagem.jsx";
import TextoRico from "./TextoRico.jsx";
import { mencionaUsuario } from "../../lib/textoRico.js";
import { inserirNoTexto } from "../../lib/emojis.js";
import { ACEITAR_NO_INPUT_MENSAGEM, EXTENSOES_MENSAGEM, lerArquivoParaEnvio, problemaDoArquivo } from "../../lib/anexos.js";
import { corDoAvatar, horaLocal } from "../../lib/tarefas.js";
import { alternarReacaoLocal, aplicarAlteradas, comSeparadores, ehAudioMensagem, mesclarMensagens, quemViu, situacaoDaMensagem, ultimaEditavel } from "../../lib/mensagens.js";
import { useNavigate } from "react-router-dom";
import { tarefaCriar, tarefaMensagem } from "../../services/tarefas.js";
import { ICONES, JanelaCientes, JanelaCriarTarefa, JanelaEncaminhar, JanelaLembrete, MenuMensagem } from "./AcoesMensagem.jsx";
import { avisarContador, conversaApagarMensagem, conversaCiente, conversaDigitando, conversaEditarMensagem, conversaEncaminhar, conversaEnviar, conversaEnviarArquivo, conversaEnviarAudio, conversaFavoritar, conversaFixar, conversaFixarMensagem, conversaLembrete, conversaObter, conversaReagir, conversaSilenciar } from "../../services/mensagens.js";

const INTERVALO = 4000;
let contadorLocal = 0;

export default function Chat({ id, usuarios, aoVoltar, aoMudou, aoSairDoGrupo, compacto = false, irPara = null, fixadaNaLista = false }) {
  const [dados, setDados] = useState(null);
  const [mensagens, setMensagens] = useState([]);
  const [maisAntigas, setMaisAntigas] = useState(false);
  const [erro, setErro] = useState("");
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [carregandoAntigas, setCarregandoAntigas] = useState(false);
  const [painel, setPainel] = useState(false);
  const [agora, setAgora] = useState(() => new Date());
  const rolagem = useRef(null);
  const campo = useRef(null);
  const entradaArquivo = useRef(null);
  const [arrastando, setArrastando] = useState(false);
  const [gravando, setGravando] = useState(false);
  const [emojiAberto, setEmojiAberto] = useState(false);
  const colarNoFim = useRef(true);
  const ultimaSeq = useRef(0);
  const ultimaSync = useRef(""); // hora do servidor na última consulta: traz as editadas/apagadas desde então
  const [editando, setEditando] = useState(null); // mensagem minha sendo editada
  const [respondendo, setRespondendo] = useState(null); // mensagem que está sendo respondida (citação)
  // "Responder na tarefa": a próxima mensagem vai como comentário da tarefa (e volta aqui pelo servidor).
  const [naTarefa, setNaTarefa] = useState(null); // { id, titulo }
  const navigate = useNavigate();
  // Ações do menu ⋯ (cada uma abre a sua janela com a mensagem escolhida).
  const [encaminhando, setEncaminhando] = useState(null);
  const [criandoTarefa, setCriandoTarefa] = useState(null);
  const [lembrando, setLembrando] = useState(null);
  const [vendoCientes, setVendoCientes] = useState(null);
  const [comunicado, setComunicado] = useState(false); // próxima mensagem vai como comunicado (pede "Ciente")
  const [fixadaLista, setFixadaLista] = useState(fixadaNaLista);
  useEffect(() => setFixadaLista(fixadaNaLista), [fixadaNaLista]);
  const [aviso, setAviso] = useState("");
  useEffect(() => { if (!aviso) return undefined; const t = setTimeout(() => setAviso(""), 3500); return () => clearTimeout(t); }, [aviso]);
  // "digitando…": avisa o servidor no máximo a cada 3 s enquanto há texto no campo.
  const ultimoDigitando = useRef(0);
  useEffect(() => {
    if (!texto.trim() || editando) return;
    const agoraMs = Date.now();
    if (agoraMs - ultimoDigitando.current < 3000) return;
    ultimoDigitando.current = agoraMs;
    conversaDigitando(id).catch(() => {});
  }, [texto]); // eslint-disable-line react-hooks/exhaustive-deps

  const aplicar = useCallback((r, { substituir }) => {
    if (r.agora) ultimaSync.current = r.agora;
    setDados((d) => ({ ...(d || {}), ...r, mensagens: undefined, alteradas: undefined }));
    setMensagens((atuais) => {
      const novas = r.mensagens.map((m) => ({ ...m }));
      const lista = aplicarAlteradas(substituir ? novas : mesclarMensagens(atuais, novas), (r.alteradas || []).map((m) => ({ ...m })));
      ultimaSeq.current = lista.reduce((n, m) => Math.max(n, m.seq || 0), 0);
      return lista;
    });
  }, []);

  const carregar = useCallback(async ({ inicial = false } = {}) => {
    try {
      const r = await conversaObter(id, inicial || !ultimaSeq.current ? {} : { apos: ultimaSeq.current, desde: ultimaSync.current });
      if (inicial) setMaisAntigas(r.maisAntigas);
      aplicar(r, { substituir: inicial });
      setAgora(new Date());
      setErro("");
      if (inicial || r.mensagens.length) avisarContador();
      if (r.mensagens.length || r.alteradas?.length) aoMudou?.();
    } catch (ex) { if (inicial) setErro(ex.message); }
  }, [id, aplicar, aoMudou]);

  useEffect(() => {
    setDados(null); setMensagens([]); setTexto(""); setErro(""); setEditando(null); setRespondendo(null); setNaTarefa(null); setComunicado(false); ultimaSeq.current = 0; ultimaSync.current = ""; colarNoFim.current = true;
    void carregar({ inicial: true });
    const t = setInterval(() => { if (!document.hidden) void carregar(); }, INTERVALO);
    const volta = () => { if (!document.hidden) void carregar(); };
    document.addEventListener("visibilitychange", volta);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", volta); };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = rolagem.current;
    if (el && colarNoFim.current) el.scrollTop = el.scrollHeight;
  }, [mensagens, dados?.conversa?.id]);

  const aoRolar = () => {
    const el = rolagem.current;
    if (el) colarNoFim.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  const eu = dados?.eu;
  const grupo = dados?.conversa?.tipo === "grupo";
  const nomeDe = (u) => dados?.nomes?.[u] || usuarios.find((x) => x.usuario === u)?.nome || u;
  const itens = useMemo(() => comSeparadores(mensagens, agora), [mensagens, agora]);
  // Quem existe (para o @ virar marcação) e quem dá para marcar nesta conversa.
  const logins = useMemo(() => new Set([...usuarios.map((u) => String(u.usuario).toLowerCase()), ...Object.keys(dados?.nomes || {}).map((u) => u.toLowerCase())]), [usuarios, dados?.nomes]);
  const ehUsuario = useCallback((u) => logins.has(u), [logins]);
  const pessoas = useMemo(() => (dados?.membros || []).filter((m) => m.usuario !== eu).map((m) => ({ usuario: m.usuario, nome: dados?.nomes?.[m.usuario] || usuarios.find((x) => x.usuario === m.usuario)?.nome || m.usuario })), [dados?.membros, dados?.nomes, usuarios, eu]);

  // Responder uma mensagem específica: a citação vai junto com a próxima mensagem enviada.
  const resumoDe = (m) => (m.apagada ? "" : m.texto ? m.texto.replace(/\s+/g, " ").slice(0, 140) : ehAudioMensagem(m) ? "🎤 Mensagem de voz" : m.anexo ? `📎 ${m.anexo.nome}` : "");
  const comecarResposta = (m) => {
    if (!m || m.apagada || m.seq == null) return;
    if (editando) { setEditando(null); setTexto(""); }
    setNaTarefa(null);
    setRespondendo(m);
    requestAnimationFrame(() => campo.current?.focus());
  };
  const cancelarResposta = () => { setRespondendo(null); campo.current?.focus(); };
  const citacaoLocal = (m) => (m ? { id: m.id, autor: m.autor, texto: resumoDe(m), apagada: false } : null);
  // Clicar na citação leva até a mensagem original (se ela estiver carregada) e pisca.
  const irParaMensagem = (mid) => {
    const el = document.getElementById(`msg-${mid}`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.classList.add("ring-2", "ring-amber-400", "rounded-2xl");
    setTimeout(() => el.classList.remove("ring-2", "ring-amber-400", "rounded-2xl"), 1600);
  };

  const comecarEdicao = (m) => {
    if (!m) return;
    setRespondendo(null);
    setEditando(m);
    setTexto(m.texto || "");
    requestAnimationFrame(() => { const el = campo.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } });
  };
  const cancelarEdicao = () => { setEditando(null); setTexto(""); campo.current?.focus(); };
  const salvarEdicao = async () => {
    const m = editando;
    const t = texto.trim();
    if (!m || enviando || (!t && !m.anexo)) return;
    if (t === (m.texto || "").trim()) { cancelarEdicao(); return; }
    const antes = m;
    setMensagens((l) => l.map((x) => (x.id === m.id ? { ...x, texto: t, editadaEm: new Date().toISOString() } : x)));
    setEditando(null); setTexto(""); setEnviando(true);
    try {
      const r = await conversaEditarMensagem(id, m.id, t);
      setMensagens((l) => l.map((x) => (x.id === m.id ? { ...x, ...r.mensagem } : x)));
      aoMudou?.();
    } catch (ex) {
      setMensagens((l) => l.map((x) => (x.id === antes.id ? antes : x)));
      setEditando(antes); setTexto(t);
      setErro(ex.message);
    } finally { setEnviando(false); campo.current?.focus(); }
  };

  const enviar = async () => {
    if (editando) { await salvarEdicao(); return; }
    const t = texto.trim();
    if (!t || enviando || !dados) return;
    if (naTarefa) {
      const tarefa = naTarefa;
      const provisoria = { id: `local-${++contadorLocal}`, seq: null, autor: eu, tipo: "mensagem", texto: t, apagada: false, criadoEm: new Date().toISOString(), tarefa };
      colarNoFim.current = true;
      setMensagens((l) => [...l, provisoria]); setTexto(""); setNaTarefa(null); setEnviando(true);
      try {
        await tarefaMensagem(tarefa.id, t); // o servidor grava na tarefa e manda a cópia para esta conversa
        await carregar();
        setMensagens((l) => l.filter((m) => m.id !== provisoria.id));
        aoMudou?.();
      } catch (ex) {
        setMensagens((l) => l.filter((m) => m.id !== provisoria.id));
        setTexto(t); setNaTarefa(tarefa); setErro(ex.message);
      } finally { setEnviando(false); campo.current?.focus(); }
      return;
    }
    const citada = respondendo;
    const comoComunicado = comunicado;
    const provisoria = { id: `local-${++contadorLocal}`, seq: null, autor: eu, tipo: "mensagem", texto: t, apagada: false, criadoEm: new Date().toISOString(), resposta: citacaoLocal(citada), comunicado: comoComunicado };
    colarNoFim.current = true;
    setMensagens((l) => [...l, provisoria]);
    setTexto("");
    setRespondendo(null);
    setComunicado(false);
    setEnviando(true);
    try {
      const r = await conversaEnviar(id, t, citada?.id || null, comoComunicado ? { comunicado: true } : {});
      setMensagens((l) => mesclarMensagens(l.filter((m) => m.id !== provisoria.id), [r.mensagem]));
      ultimaSeq.current = Math.max(ultimaSeq.current, r.mensagem.seq);
      aoMudou?.();
    } catch (ex) {
      setMensagens((l) => l.filter((m) => m.id !== provisoria.id));
      setTexto(t);
      setRespondendo(citada);
      setComunicado(comoComunicado);
      setErro(ex.message);
    } finally { setEnviando(false); campo.current?.focus(); }
  };

  // Arquivos e imagens: pelo clipe, arrastando para a conversa ou colando (Ctrl+V) um print. A legenda é o texto que estiver digitado.
  const enviarArquivos = async (lista) => {
    const arquivos = [...lista];
    if (!arquivos.length || !dados) return;
    const recusados = arquivos.map((a) => problemaDoArquivo(a, EXTENSOES_MENSAGEM)).filter(Boolean);
    const validos = arquivos.filter((a) => !problemaDoArquivo(a, EXTENSOES_MENSAGEM));
    setErro(recusados.join(" "));
    let legenda = texto.trim();
    let citada = validos.length ? respondendo : null; // a citação vai com o primeiro arquivo
    if (citada) setRespondendo(null);
    let comoComunicado = validos.length ? comunicado : false; // o comunicado vale para o primeiro arquivo
    if (comoComunicado) setComunicado(false);
    setEnviando(true);
    for (const arq of validos) {
      const provisoria = { id: `local-${++contadorLocal}`, seq: null, autor: eu, tipo: "mensagem", texto: legenda, anexo: { nome: arq.name, tamanho: arq.size }, apagada: false, criadoEm: new Date().toISOString(), resposta: citacaoLocal(citada), comunicado: comoComunicado };
      colarNoFim.current = true;
      setMensagens((l) => [...l, provisoria]);
      try {
        const { nome, base64 } = await lerArquivoParaEnvio(arq);
        const r = await conversaEnviarArquivo(id, nome, base64, legenda, citada?.id || null, comoComunicado);
        citada = null; comoComunicado = false;
        setMensagens((l) => mesclarMensagens(l.filter((m) => m.id !== provisoria.id), [r.mensagem]));
        ultimaSeq.current = Math.max(ultimaSeq.current, r.mensagem.seq);
        if (legenda) { setTexto(""); legenda = ""; }
        aoMudou?.();
      } catch (ex) {
        setMensagens((l) => l.filter((m) => m.id !== provisoria.id));
        setErro(ex.message);
        break;
      }
    }
    setEnviando(false);
    campo.current?.focus();
  };

  // Mensagem de voz gravada na tela: vai como arquivo de áudio com a duração.
  const enviarAudio = async (blob, ext, duracao) => {
    setGravando(false);
    if (!dados) return;
    const nome = `audio-${new Date().toISOString().slice(0, 19).replace(/[-:T]/g, "")}.${ext}`;
    const citada = respondendo;
    setRespondendo(null);
    const provisoria = { id: `local-${++contadorLocal}`, seq: null, autor: eu, tipo: "mensagem", texto: "", anexo: { nome, tipo: blob.type || "audio/webm", tamanho: blob.size, duracao }, apagada: false, criadoEm: new Date().toISOString(), resposta: citacaoLocal(citada) };
    colarNoFim.current = true;
    setMensagens((l) => [...l, provisoria]);
    setEnviando(true);
    try {
      const { base64 } = await lerArquivoParaEnvio(new File([blob], nome, { type: blob.type }));
      const r = await conversaEnviarAudio(id, nome, base64, duracao, citada?.id || null);
      setMensagens((l) => mesclarMensagens(l.filter((m) => m.id !== provisoria.id), [r.mensagem]));
      ultimaSeq.current = Math.max(ultimaSeq.current, r.mensagem.seq);
      aoMudou?.();
    } catch (ex) {
      setMensagens((l) => l.filter((m) => m.id !== provisoria.id));
      setErro(ex.message);
    } finally { setEnviando(false); }
  };

  // Reação: aparece na hora; o servidor confirma e devolve o conjunto certo.
  const reagir = async (m, emoji) => {
    if (m.seq == null) return;
    setDados((d) => (d ? { ...d, reacoes: alternarReacaoLocal(d.reacoes, m.id, emoji, d.eu) } : d));
    try { const r = await conversaReagir(id, m.id, emoji); setDados((d) => (d ? { ...d, reacoes: r.reacoes } : d)); }
    catch (ex) { setErro(ex.message); await carregar(); }
  };
  const poremEmoji = (emoji) => {
    const el = campo.current;
    const r = inserirNoTexto(texto, el?.selectionStart, el?.selectionEnd, emoji);
    setTexto(r.texto);
    requestAnimationFrame(() => { if (el) { el.focus(); el.setSelectionRange(r.cursor, r.cursor); } });
  };

  const maisAntigasPedir = async () => {
    const primeira = mensagens.find((m) => m.seq != null);
    if (!primeira || carregandoAntigas) return;
    setCarregandoAntigas(true);
    const el = rolagem.current, alturaAntes = el?.scrollHeight || 0;
    try {
      const r = await conversaObter(id, { antes: primeira.seq });
      colarNoFim.current = false;
      setMensagens((l) => mesclarMensagens(l, r.mensagens));
      setMaisAntigas(r.maisAntigas);
      requestAnimationFrame(() => { if (el) el.scrollTop = el.scrollHeight - alturaAntes; });
    } catch (ex) { setErro(ex.message); } finally { setCarregandoAntigas(false); }
  };

  const apagar = async (m) => {
    if (!window.confirm("Apagar esta mensagem para todos?")) return;
    try { await conversaApagarMensagem(id, m.id); setMensagens((l) => l.map((x) => (x.id === m.id ? { ...x, apagada: true, texto: "" } : x))); aoMudou?.(); } catch (ex) { setErro(ex.message); }
  };
  // ---- ações do menu ⋯
  const recarregarTudo = async () => { await carregar({ inicial: true }); aoMudou?.(); };
  const alternarFavorita = async (m) => {
    const era = (dados.favoritas || []).includes(m.id);
    setDados((d) => ({ ...d, favoritas: era ? d.favoritas.filter((x) => x !== m.id) : [...(d.favoritas || []), m.id] }));
    try { await conversaFavoritar(id, m.id); setAviso(era ? "Tirada das favoritas." : "Mensagem favoritada ⭐"); } catch (ex) { setErro(ex.message); await carregar({ inicial: true }); }
  };
  const fixarMensagem = async (m) => {
    try { await conversaFixarMensagem(id, m?.id || null); await recarregarTudo(); setAviso(m ? "Mensagem fixada no topo." : "Mensagem desafixada."); } catch (ex) { setErro(ex.message); }
  };
  const darCiente = async (m) => {
    try { const r = await conversaCiente(id, m.id); setDados((d) => ({ ...d, cientes: { ...(d.cientes || {}), [m.id]: r.cientes } })); } catch (ex) { setErro(ex.message); }
  };
  const alternarFixadaLista = async () => {
    const nova = !fixadaLista;
    setFixadaLista(nova);
    try { await conversaFixar(id, nova); aoMudou?.(); setAviso(nova ? "Conversa fixada no topo da lista." : "Conversa desafixada."); } catch (ex) { setFixadaLista(!nova); setErro(ex.message); }
  };
  // Pular até uma mensagem (pesquisa, lembrete, fixada): carrega as mais antigas até achar.
  const irAte = useCallback(async (mid) => {
    for (let i = 0; i < 25; i++) {
      if (document.getElementById(`msg-${mid}`)) { colarNoFim.current = false; requestAnimationFrame(() => irParaMensagem(mid)); return true; }
      const primeira = [...document.querySelectorAll("[data-seq]")].map((el) => Number(el.dataset.seq)).filter(Boolean).sort((a, b) => a - b)[0];
      if (!primeira) return false;
      const r = await conversaObter(id, { antes: primeira });
      if (!r.mensagens.length) return false;
      colarNoFim.current = false;
      setMensagens((l) => mesclarMensagens(l, r.mensagens));
      setMaisAntigas(r.maisAntigas);
      await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
    }
    return false;
  }, [id]);
  const irParaFeito = useRef(null);
  useEffect(() => {
    if (!irPara || !dados || irParaFeito.current === `${id}|${irPara}`) return;
    irParaFeito.current = `${id}|${irPara}`;
    void irAte(irPara).then((achou) => { if (!achou) setAviso("Não achei essa mensagem (pode ter sido apagada)."); });
  }, [irPara, dados, id, irAte]);
  const itensDoMenu = (m, minha) => [
    { rotulo: "Criar tarefa", icone: ICONES.tarefa, acao: () => setCriandoTarefa(m) },
    { rotulo: "Encaminhar", icone: ICONES.encaminhar, acao: () => setEncaminhando(m) },
    (!grupo || dados.pode.gerir) && (dados.fixada?.id === m.id
      ? { rotulo: "Desafixar da conversa", icone: ICONES.desafixar, acao: () => fixarMensagem(null) }
      : { rotulo: "Fixar na conversa", icone: ICONES.fixar, acao: () => fixarMensagem(m) }),
    { rotulo: dados.lembretes?.[m.id] ? "Mudar lembrete" : "Me lembre disso", icone: ICONES.lembrete, acao: () => setLembrando(m) },
    { rotulo: (dados.favoritas || []).includes(m.id) ? "Tirar das favoritas" : "Favoritar", icone: ICONES.estrela, acao: () => alternarFavorita(m) },
    minha && m.comunicado && { rotulo: "Ver quem deu ciente", icone: Megaphone, acao: () => setVendoCientes(m) },
  ];

  const alternarSilencio = async () => {
    const novo = !dados.conversa.silenciado;
    try { await conversaSilenciar(id, novo); setDados((d) => ({ ...d, conversa: { ...d.conversa, silenciado: novo } })); aoMudou?.(); avisarContador(); } catch (ex) { setErro(ex.message); }
  };

  if (erro && !dados) return <div className="grid h-full place-items-center p-6"><div role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">{erro}</div></div>;
  if (!dados) return <div className="grid h-full place-items-center text-sm text-slate-500"><Loader2 className="animate-spin" size={20} aria-label="Carregando" /></div>;

  const c = dados.conversa;
  // No balão (compacto) o anexo e o emoji vão para a fileira de formatação, para o campo de texto ganhar a largura toda.
  const tamBotao = compacto ? "h-9 w-9" : "h-11 w-11";
  const tamIcone = compacto ? 16 : 19;
  const anexarEmoji = (
    <>
      {grupo && <button type="button" className={clsx("btn-ghost shrink-0 p-0", compacto ? "h-7 w-7" : tamBotao, comunicado ? "bg-violet-100 text-violet-700" : "text-slate-500")} onClick={() => setComunicado((v) => !v)} disabled={!!editando || !!naTarefa} aria-pressed={comunicado} aria-label="Enviar como comunicado (pede Ciente)" title="Comunicado: cada pessoa confirma com Ciente"><Megaphone size={tamIcone} /></button>}
      <button type="button" className={clsx("btn-ghost shrink-0 p-0 text-slate-500", compacto ? "h-7 w-7" : tamBotao)} onClick={() => entradaArquivo.current?.click()} disabled={enviando || !!editando} aria-label="Anexar arquivo" title="Anexar arquivo ou imagem"><Paperclip size={tamIcone} /></button>
      <span className="relative">
        <button type="button" className={clsx("btn-ghost shrink-0 p-0 text-slate-500", compacto ? "h-7 w-7" : tamBotao)} onClick={() => setEmojiAberto((v) => !v)} aria-expanded={emojiAberto} aria-label="Escolher emoji" title="Emojis"><Smile size={tamIcone} /></button>
        {emojiAberto && <SeletorEmoji aoEscolher={poremEmoji} aoFechar={() => setEmojiAberto(false)} className={clsx("absolute bottom-full mb-2", compacto ? "right-0" : "left-0")} />}
      </span>
    </>
  );

  return (
    <div className="relative flex h-full min-h-0">
    <section className={clsx("flex h-full min-h-0 min-w-0 flex-1 flex-col", arrastando && "ring-2 ring-inset ring-sky-400")} aria-label={`Conversa com ${c.titulo}`} onDragOver={(e) => { if (e.dataTransfer?.types?.includes("Files")) { e.preventDefault(); setArrastando(true); } }} onDragLeave={(e) => { if (e.currentTarget === e.target) setArrastando(false); }} onDrop={(e) => { if (e.dataTransfer?.files?.length) { e.preventDefault(); setArrastando(false); void enviarArquivos(e.dataTransfer.files); } }}>
      <header className={clsx("flex items-center border-b px-3", compacto ? "gap-2 py-1.5" : "gap-3 py-2.5")} style={{ borderColor: "var(--hairline)" }}>
        <button type="button" className="btn-ghost h-9 w-9 shrink-0 p-0 lg:hidden" onClick={aoVoltar} aria-label="Voltar para as conversas"><ArrowLeft size={18} /></button>
        <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => setPainel(true)} aria-label={grupo ? "Ver sobre o grupo" : "Ver sobre a conversa"}>
          {grupo ? <FotoGrupo foto={c.foto} tamanho={compacto ? 32 : 40} /> : <Avatar usuario={c.outro} nome={c.titulo} tamanho={compacto ? 32 : 40} />}
          <span className="min-w-0 flex-1">
            <span className={clsx("block truncate font-display font-semibold text-slate-900", compacto ? "text-sm" : "text-base")}>{c.titulo}</span>
            {dados.digitando?.length > 0
              ? <span className="block truncate text-xs font-medium text-emerald-600">{grupo ? `${dados.digitando.map((u) => nomeDe(u).split(" ")[0]).join(", ")} ${dados.digitando.length > 1 ? "estão" : "está"} digitando…` : "digitando…"}</span>
              : grupo ? <span className="block truncate text-xs text-slate-500">{dados.membros.length} participantes</span>
              : dados.online ? <span className="flex items-center gap-1 text-xs text-emerald-600"><span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />online agora</span> : null}
          </span>
        </button>
        <button type="button" className={clsx("btn-ghost h-9 w-9 p-0", fixadaLista && "text-sky-700")} onClick={alternarFixadaLista} aria-pressed={fixadaLista}
          aria-label={fixadaLista ? "Desafixar conversa do topo da lista" : "Fixar conversa no topo da lista"} title={fixadaLista ? "Desafixar do topo da lista" : "Fixar no topo da lista"}>
          {fixadaLista ? <PinOff size={17} /> : <Pin size={17} />}
        </button>
        {grupo && dados.pode.gerir && <button type="button" className="btn-ghost h-9 w-9 p-0" onClick={() => setPainel(true)} aria-label="Adicionar pessoas ao grupo" title="Adicionar pessoas"><UserPlus size={17} /></button>}
        <button type="button" className={clsx("btn-ghost h-9 w-9 p-0", painel && "bg-sky-50 text-sky-700")} onClick={() => setPainel((v) => !v)} aria-pressed={painel} aria-label={grupo ? "Sobre o grupo" : "Sobre a conversa"} title={grupo ? "Sobre o grupo" : "Sobre a conversa"}><PanelRight size={17} /></button>
      </header>
      {dados.fixada && (
        <div className="flex items-center gap-2 border-b bg-amber-50/70 px-3 py-1.5" style={{ borderColor: "var(--hairline)" }}>
          <Pin size={14} className="shrink-0 text-amber-700" aria-hidden="true" />
          <button type="button" className="min-w-0 flex-1 text-left" onClick={() => void irAte(dados.fixada.id)} title="Ir até a mensagem fixada">
            <span className="block text-[11px] font-semibold text-amber-800">Mensagem fixada{dados.fixada.autor ? ` · ${dados.fixada.autor === eu ? "você" : nomeDe(dados.fixada.autor)}` : ""}</span>
            <span className="block truncate text-xs text-slate-700">{dados.fixada.texto || "Mensagem"}</span>
          </button>
          {(!grupo || dados.pode.gerir) && <button type="button" className="rounded p-1 text-slate-500 hover:bg-amber-100" onClick={() => fixarMensagem(null)} aria-label="Desafixar mensagem" title="Desafixar"><X size={14} /></button>}
        </div>
      )}
      {aviso && <div role="status" className="border-b bg-emerald-50 px-3 py-1.5 text-xs text-emerald-800" style={{ borderColor: "var(--hairline)" }}>{aviso}</div>}

      <div ref={rolagem} onScroll={aoRolar} className="fundo-laboratorio min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-3" role="log" aria-live="polite" aria-label="Mensagens">
        {maisAntigas && <div className="pb-2 text-center"><button type="button" className="rounded-full bg-white/85 px-3 py-0.5 text-xs font-medium text-sky-700 underline shadow-sm" onClick={maisAntigasPedir} disabled={carregandoAntigas}>{carregandoAntigas ? "Carregando..." : "Ver mensagens mais antigas"}</button></div>}
        {itens.length === 0 && <p className="py-10 text-center"><span className="rounded-full bg-white/85 px-3 py-1 text-sm text-slate-600 shadow-sm">Nenhuma mensagem ainda. Diga um oi!</span></p>}
        {itens.map((it, i) => {
          if (it.tipo === "dia") return <div key={it.chave} className="py-2 text-center"><span className="rounded-full bg-white px-3 py-0.5 text-xs font-medium text-slate-500 shadow-sm">{it.rotulo}</span></div>;
          const m = it.mensagem;
          if (m.tipo === "sistema") return <p key={it.chave} className="py-1 text-center"><span className="inline-block rounded-full bg-white/85 px-3 py-0.5 text-xs text-slate-600 shadow-sm">{m.texto}</span></p>;
          const minha = m.autor === eu;
          const anterior = itens[i - 1]?.mensagem;
          const mesmoAutor = anterior && anterior.tipo === "mensagem" && anterior.autor === m.autor && itens[i - 1].tipo === "msg";
          const situacao = minha ? situacaoDaMensagem(m, dados.membros, eu) : null;
          const viram = grupo && minha && situacao ? quemViu(m, dados.membros, eu) : [];
          return (
            <div key={it.chave} id={m.id ? `msg-${m.id}` : undefined} data-seq={m.seq ?? undefined} className={clsx("group flex items-end gap-1.5 transition", minha ? "justify-end" : "justify-start", !mesmoAutor && "pt-1.5")}>
              {!minha && grupo && (mesmoAutor ? <span className="w-7 shrink-0" /> : <Avatar usuario={m.autor} nome={nomeDe(m.autor)} tamanho={28} />)}
              {minha && !m.apagada && m.seq != null && <MenuMensagem itens={itensDoMenu(m, true)} lado="esquerda" />}
              {minha && !m.apagada && m.seq != null && <BotaoResponder aoResponder={() => comecarResposta(m)} />}
              {minha && !m.apagada && m.seq != null && <BotaoReagir aoReagir={(e) => reagir(m, e)} lado="esquerda" />}
              {minha && !m.apagada && m.seq != null && !ehAudioMensagem(m) && <button type="button" className="mb-1 rounded p-1 text-slate-400 hover:bg-sky-50 hover:text-sky-600" onClick={() => comecarEdicao(m)} aria-label="Editar mensagem" title="Editar mensagem"><Pencil size={13} /></button>}
              {minha && !m.apagada && m.seq != null && <button type="button" className="mb-1 rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600" onClick={() => apagar(m)} aria-label="Apagar mensagem" title="Apagar mensagem"><Trash2 size={13} /></button>}
              <div onDoubleClick={() => { if (!m.apagada && m.seq != null) { window.getSelection?.()?.removeAllRanges?.(); void reagir(m, "👍"); } }} title={!m.apagada && m.seq != null ? "Dois cliques para curtir 👍" : undefined}
                className={clsx("max-w-[78%] rounded-2xl px-3 py-1.5 text-sm shadow-sm", minha ? "rounded-br-md bg-sky-100 text-slate-900" : "rounded-bl-md bg-white text-slate-900", m.comunicado && !m.apagada && "ring-2 ring-violet-300", !minha && !m.apagada && mencionaUsuario(m.texto, eu, ehUsuario) && "bg-amber-50 ring-2 ring-amber-300", editando?.id === m.id && "ring-2 ring-sky-400")}>
                {!minha && grupo && !mesmoAutor && <p className="text-xs font-semibold" style={{ color: corDoAvatar(m.autor) }}>{nomeDe(m.autor)}</p>}
                {m.encaminhada && !m.apagada && <p className="flex items-center gap-1 text-[11px] italic text-slate-500"><CornerUpRight size={12} aria-hidden="true" />Encaminhada</p>}
                {m.comunicado && !m.apagada && <p className="mb-0.5 flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-violet-700"><Megaphone size={12} aria-hidden="true" />Comunicado</p>}
                {m.tarefa && !m.apagada && (
                  <div className={clsx("mb-1 rounded-lg border-l-4 border-amber-400 px-2 py-1", minha ? "bg-white/60" : "bg-amber-50")}>
                    <button type="button" className="flex w-full items-center gap-1.5 text-left text-xs font-semibold text-amber-900 hover:underline" title="Abrir a tarefa"
                      onClick={() => navigate(`/tarefas?abrir=${encodeURIComponent(m.tarefa.id)}`)}>
                      <ClipboardList size={13} className="shrink-0" aria-hidden="true" />
                      <span className="min-w-0 truncate">Sobre a tarefa: {m.tarefa.titulo}</span>
                    </button>
                    {m.seq != null && (
                      <button type="button" className="mt-0.5 text-[11px] font-medium text-sky-700 hover:underline"
                        onClick={() => { setRespondendo(null); setEditando(null); setNaTarefa(m.tarefa); campo.current?.focus(); }}>
                        Responder na tarefa
                      </button>
                    )}
                  </div>
                )}
                {m.resposta && !m.apagada && <Citacao c={m.resposta} nomeDe={nomeDe} eu={eu} minha={minha} aoClicar={() => irParaMensagem(m.resposta.id)} />}
                {m.apagada ? <p className="italic text-slate-400">Mensagem apagada</p> : <>{m.anexo && <AnexoMensagem conversaId={id} mensagem={m} minha={minha} />}{m.texto && <TextoRico texto={m.texto} nomeDe={nomeDe} ehUsuario={ehUsuario} eu={eu} className={m.anexo ? "mt-1.5" : undefined} />}</>}
                {!m.apagada && <ReacoesMensagem reacoes={dados.reacoes?.[m.id]} eu={eu} nomes={dados.nomes || {}} aoAlternar={(e) => reagir(m, e)} minha={minha} />}
                {m.comunicado && !m.apagada && m.seq != null && (() => {
                  const lista = dados.cientes?.[m.id] || [];
                  const total = dados.membros.filter((x) => x.usuario !== m.autor).length;
                  const meu = lista.find((x) => x.usuario === eu);
                  return (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 border-t border-violet-200 pt-1.5">
                      {!minha && (meu
                        ? <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700"><Check size={13} aria-hidden="true" />Você deu ciente às {horaLocal(meu.em)}</span>
                        : <button type="button" className="rounded-full bg-violet-600 px-3 py-0.5 text-xs font-semibold text-white hover:bg-violet-700" onClick={() => darCiente(m)}>Ciente</button>)}
                      <button type="button" className="text-[11px] text-violet-700 underline" onClick={() => setVendoCientes(m)}>{lista.length} de {total} {total === 1 ? "deu" : "deram"} ciente</button>
                    </div>
                  );
                })()}
                <p className="mt-0.5 flex items-center justify-end gap-1 text-[11px] text-slate-400">
                  {(dados.favoritas || []).includes(m.id) && <Star size={11} className="fill-amber-400 text-amber-400" aria-label="Favorita" />}
                  {dados.lembretes?.[m.id] && <span title={`Lembrete: ${new Date(dados.lembretes[m.id]).toLocaleString("pt-BR")}`}><AlarmClock size={11} className="text-sky-600" aria-label="Com lembrete" /></span>}
                  {m.editadaEm && !m.apagada && <span className="italic" title={`Editada às ${horaLocal(m.editadaEm)}`}>editada</span>}
                  {horaLocal(m.criadoEm)}
                  {minha && !m.apagada && (situacao === "enviando" ? <Loader2 size={12} className="animate-spin" aria-label="Enviando" /> : situacao === "visualizada" ? <CheckCheck size={14} className="text-sky-600" aria-label="Visualizada" /> : <Check size={14} aria-label="Enviada" />)}
                </p>
                {viram.length > 0 && !grupoTodosViram(viram, dados.membros, eu) && <p className="text-right text-[10px] text-slate-400">Visto por {viram.map((u) => nomeDe(u).split(" ")[0]).join(", ")}</p>}
              </div>
              {!minha && !m.apagada && m.seq != null && <BotaoReagir aoReagir={(e) => reagir(m, e)} lado="direita" />}
              {!minha && !m.apagada && m.seq != null && <BotaoResponder aoResponder={() => comecarResposta(m)} />}
              {!minha && !m.apagada && m.seq != null && <MenuMensagem itens={itensDoMenu(m, false)} lado="direita" />}
            </div>
          );
        })}
      </div>

      {erro && <div role="alert" className="border-t bg-red-50 px-3 py-2 text-sm text-red-700" style={{ borderColor: "var(--hairline)" }}>{erro}</div>}
      {naTarefa && !editando && (
        <div className="flex items-center gap-2 border-t bg-amber-50 px-3 py-1.5" style={{ borderColor: "var(--hairline)" }} role="status">
          <ClipboardList size={14} className="shrink-0 text-amber-700" aria-hidden="true" />
          <p className="min-w-0 flex-1 truncate text-xs text-amber-900">Respondendo na tarefa <b>{naTarefa.titulo}</b> — vai para a tarefa e aparece aqui também.</p>
          <button type="button" className="rounded p-1 text-slate-500 hover:bg-amber-100" onClick={() => setNaTarefa(null)} aria-label="Cancelar resposta na tarefa" title="Cancelar"><X size={14} /></button>
        </div>
      )}
      {respondendo && !editando && (
        <div className="flex items-center gap-2 border-t bg-white px-3 py-1.5" style={{ borderColor: "var(--hairline)" }} role="status">
          <Reply size={14} className="shrink-0 text-sky-700" aria-hidden="true" />
          <div className="min-w-0 flex-1 border-l-4 pl-2" style={{ borderColor: corDoAvatar(respondendo.autor) }}>
            <p className="text-xs font-semibold" style={{ color: corDoAvatar(respondendo.autor) }}>Respondendo a {respondendo.autor === eu ? "você" : nomeDe(respondendo.autor)}</p>
            <p className="truncate text-xs text-slate-600">{resumoDe(respondendo) || "Mensagem"}</p>
          </div>
          <button type="button" className="rounded p-1 text-slate-500 hover:bg-slate-100" onClick={cancelarResposta} aria-label="Cancelar resposta" title="Cancelar resposta (Esc)"><X size={14} /></button>
        </div>
      )}
      {comunicado && !editando && (
        <div className="flex items-center gap-2 border-t bg-violet-50 px-3 py-1.5" style={{ borderColor: "var(--hairline)" }} role="status">
          <Megaphone size={14} className="shrink-0 text-violet-700" aria-hidden="true" />
          <p className="min-w-0 flex-1 truncate text-xs text-violet-900"><b>Comunicado</b> — cada pessoa confirma com “Ciente” e fica registrado quem leu e quando.</p>
          <button type="button" className="rounded p-1 text-slate-500 hover:bg-violet-100" onClick={() => setComunicado(false)} aria-label="Cancelar comunicado" title="Enviar como mensagem comum"><X size={14} /></button>
        </div>
      )}
      {editando && (
        <div className="flex items-center gap-2 border-t bg-sky-50 px-3 py-1.5 text-xs text-sky-900" style={{ borderColor: "var(--hairline)" }} role="status">
          <Pencil size={13} aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate"><b>Editando mensagem</b> · Enter salva, Esc cancela</span>
          <button type="button" className="rounded p-1 hover:bg-sky-100" onClick={cancelarEdicao} aria-label="Cancelar edição" title="Cancelar edição"><X size={14} /></button>
        </div>
      )}
      <form className={clsx("relative flex items-end border-t bg-white", compacto ? "gap-1.5 p-2" : "gap-2 p-2.5")} style={{ borderColor: "var(--hairline)" }} onSubmit={(e) => { e.preventDefault(); void enviar(); }}>
        {gravando ? <GravadorAudio aoEnviar={enviarAudio} aoCancelar={() => setGravando(false)} aoErro={setErro} /> : (
          <>
            <input ref={entradaArquivo} type="file" multiple accept={ACEITAR_NO_INPUT_MENSAGEM} className="sr-only" aria-label="Escolher arquivos para enviar" onChange={(e) => { const l = [...e.target.files]; e.target.value = ""; void enviarArquivos(l); }} />
            {!compacto && anexarEmoji}
            <EditorMensagem campo={campo} texto={texto} setTexto={setTexto} aoEnviar={() => void enviar()} aoColarArquivos={(f) => void enviarArquivos(f)}
              pessoas={pessoas} grupo={grupo} nomeDe={nomeDe} ehUsuario={ehUsuario} eu={eu} desabilitado={enviando} compacto={compacto}
              aoCancelar={editando ? cancelarEdicao : naTarefa ? () => setNaTarefa(null) : respondendo ? cancelarResposta : null} aoSetaCima={() => comecarEdicao(ultimaEditavel(mensagens, eu))}>
              {compacto && <><span className="mx-1 h-4 w-px bg-slate-200" aria-hidden="true" />{anexarEmoji}</>}
            </EditorMensagem>
            {editando
              ? <button type="submit" className={clsx("btn-primary shrink-0 p-0", tamBotao)} disabled={enviando || (!texto.trim() && !editando.anexo)} aria-label="Salvar edição" title="Salvar edição (Enter)"><Check size={18} /></button>
              : texto.trim()
              ? <button type="submit" className={clsx("btn-primary shrink-0 p-0", tamBotao)} disabled={enviando} aria-label="Enviar mensagem" title="Enviar (Enter)"><Send size={18} /></button>
              : <button type="button" className={clsx("btn-primary shrink-0 p-0", tamBotao)} onClick={() => { setErro(""); setGravando(true); }} disabled={enviando} aria-label="Gravar mensagem de voz" title="Gravar mensagem de voz"><Mic size={18} /></button>}
          </>
        )}
      </form>

    </section>
    <JanelaEncaminhar aberto={!!encaminhando} eu={eu} resumo={encaminhando ? resumoDe(encaminhando) : ""} aoFechar={() => setEncaminhando(null)}
      aoEncaminhar={async (para) => { const r = await conversaEncaminhar(id, encaminhando.id, para); setEncaminhando(null); setAviso(`Encaminhada para ${r.encaminhadas} ${r.encaminhadas === 1 ? "conversa" : "conversas"}.`); await carregar(); aoMudou?.(); }} />
    <JanelaCriarTarefa aberto={!!criandoTarefa} mensagem={criandoTarefa} autorNome={criandoTarefa ? (criandoTarefa.autor === eu ? "" : nomeDe(criandoTarefa.autor)) : ""} usuarios={usuarios} eu={eu} aoFechar={() => setCriandoTarefa(null)}
      aoCriar={async (t) => {
        const m = criandoTarefa;
        const participantes = [m.autor].filter((u) => u && u !== eu && u !== t.responsavel);
        const r = await tarefaCriar({ ...t, participantes });
        const tarefaId = r?.tarefa?.id || r?.id;
        setCriandoTarefa(null);
        if (tarefaId) {
          try { const e = await conversaEnviar(id, "📋 Criei uma tarefa a partir desta mensagem.", m.id, { tarefa_id: tarefaId }); setMensagens((l) => mesclarMensagens(l, [e.mensagem])); ultimaSeq.current = Math.max(ultimaSeq.current, e.mensagem.seq); aoMudou?.(); }
          catch { /* a tarefa foi criada mesmo assim */ }
        }
        setAviso("Tarefa criada.");
      }} />
    <JanelaLembrete aberto={!!lembrando} atual={lembrando ? dados.lembretes?.[lembrando.id] : null} aoFechar={() => setLembrando(null)}
      aoSalvar={async (quando) => {
        const r = await conversaLembrete(id, lembrando.id, quando);
        const mid = lembrando.id;
        setDados((d) => { const l = { ...(d.lembretes || {}) }; if (r.quando) l[mid] = r.quando; else delete l[mid]; return { ...d, lembretes: l }; });
        setLembrando(null);
        setAviso(r.quando ? `Vou te lembrar em ${new Date(r.quando).toLocaleString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}.` : "Lembrete tirado.");
      }} />
    <JanelaCientes aberto={!!vendoCientes} mensagem={vendoCientes} cientes={vendoCientes ? dados.cientes?.[vendoCientes.id] : []} membros={dados.membros} nomeDe={(u) => (u === eu ? "Você" : nomeDe(u))} aoFechar={() => setVendoCientes(null)} />
    {painel && (
      <div className="absolute inset-0 z-10 bg-white lg:static lg:inset-auto lg:w-80 lg:shrink-0 lg:border-l" style={{ borderColor: "var(--hairline)" }}>
        <SobreConversa dados={dados} usuarios={usuarios} eu={eu} aoFechar={() => setPainel(false)} aoMudou={async () => { await carregar({ inicial: true }); aoMudou?.(); }} aoSair={() => { setPainel(false); aoSairDoGrupo?.(); }} aoSilenciar={alternarSilencio} />
      </div>
    )}
    </div>
  );
}

// Em grupo, "Visto por ..." só aparece enquanto nem todos viram (todos viram = tique azul duplo basta).
function grupoTodosViram(viram, membros, eu) {
  return viram.length === membros.filter((m) => m.usuario !== eu).length;
}

// Botão "Responder" ao lado do balão (aparece ao passar o mouse; no celular fica sempre visível).
function BotaoResponder({ aoResponder }) {
  return <button type="button" className="mb-1 hidden rounded p-1 text-slate-400 hover:bg-sky-50 hover:text-sky-600 group-hover:block group-focus-within:block [@media(hover:none)]:block" onClick={aoResponder} aria-label="Responder esta mensagem" title="Responder"><Reply size={14} /></button>;
}

// A mensagem citada, em cima do texto da resposta. Clicar leva até a original.
function Citacao({ c, nomeDe, eu, minha, aoClicar }) {
  const cor = c.autor ? corDoAvatar(c.autor) : "#94a3b8";
  return (
    <button type="button" onClick={aoClicar} className={clsx("mb-1 block w-full rounded-lg border-l-4 px-2 py-1 text-left", minha ? "bg-sky-200/60 hover:bg-sky-200" : "bg-slate-100 hover:bg-slate-200")} style={{ borderColor: cor }} title="Ver a mensagem original">
      <span className="block text-xs font-semibold" style={{ color: cor }}>{c.autor ? (c.autor === eu ? "Você" : nomeDe(c.autor)) : "Mensagem"}</span>
      <span className={clsx("line-clamp-2 text-xs", c.apagada ? "italic text-slate-400" : "text-slate-600")}>{c.apagada ? "Mensagem apagada" : c.texto || "Mensagem"}</span>
    </button>
  );
}
