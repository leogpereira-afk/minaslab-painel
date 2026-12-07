// Cliente IMAP/SMTP do e-mail do painel (ml-email). Fala direto com a caixa (Hostinger ou Gmail):
// o que se faz aqui aparece igual no webmail e no celular, porque é a mesma caixa.
// Conexão curta: abre, faz uma coisa, fecha (a Edge Function não guarda conexão entre chamadas).
import PostalMime from "https://esm.sh/postal-mime@2.4.4";
import {
  aspas, conjuntoUids, deBase64, lerLinhaFetch, lerLinhaList, lerLinhaStatus, lerSearch, limparHtml,
  htmlDeTexto, organizarPastas, assuntoBase, mesmaConversa, textoDeHtml, lerCabecalhos, idsDeCabecalho, ligadasPorResposta, pastaDecodificar, paraBase64, nomeDaNovaPasta, nomeRenomeado, lerCabecalhoRascunho, resumoDaMensagem, lerEnderecos, dataIso,
} from "./email-texto.mjs";

const enc = new TextEncoder(), dec = new TextDecoder();

export type Servidor = { imapHost: string; imapPorta: number; smtpHost: string; smtpPorta: number; caCerts?: string[] };
export const SERVIDORES: Record<string, Servidor> = {
  hostinger: { imapHost: "imap.hostinger.com", imapPorta: 993, smtpHost: "smtp.hostinger.com", smtpPorta: 465 },
  gmail: { imapHost: "imap.gmail.com", imapPorta: 993, smtpHost: "smtp.gmail.com", smtpPorta: 465 },
};
export type Credencial = { servidor: Servidor; provedor: string; email: string; senha: string };

export class ErroEmail extends Error {
  constructor(msg: string, public tipo = "geral") { super(msg); }
}

// ---------------------------------------------------------------- IMAP
type Resposta = { linhas: string[]; literais: Uint8Array[]; ok: boolean; status: string };
const ESPERA = 30000;
function comPrazo<T>(p: Promise<T>, msg: string): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<T>((_, r) => { t = setTimeout(() => r(new ErroEmail(msg, "rede")), ESPERA); })]).finally(() => clearTimeout(t));
}

// Deno.Conn.write pode gravar só PARTE do buffer (o resto ficava para trás e o servidor
// esperava para sempre ou derrubava a conexão — foi o "Enviando…" eterno de 18/11/2026).
// Grava tudo, em pedaços, com prazo.
export async function gravarTudo(c: Deno.Conn, dados: Uint8Array) {
  let feito = 0;
  while (feito < dados.length) {
    const n = await comPrazo(c.write(dados.subarray(feito, Math.min(dados.length, feito + 65536))), "O servidor de e-mail parou de receber.");
    if (n <= 0) throw new ErroEmail("A conexão com o servidor de e-mail caiu.", "rede");
    feito += n;
  }
}
// Erros de rede/TLS (conexão derrubada no meio) viram mensagem clara.
export function erroDeRede(e: unknown, envio = false): never {
  if (e instanceof ErroEmail) throw e;
  const nome = (e as Error)?.name || "";
  if (/UnexpectedEof|ConnectionReset|BrokenPipe|ConnectionAborted|Interrupted|InvalidData/i.test(nome)) {
    throw new ErroEmail(envio ? "O servidor de envio derrubou a conexão no meio do envio. Tente de novo." : "A conexão com o servidor de e-mail caiu. Tente de novo.", "rede");
  }
  throw e;
}

export class Imap {
  private buf = new Uint8Array(1 << 16);
  private ini = 0;
  private fim = 0;
  private n = 0;
  capacidades = new Set<string>();
  private constructor(private c: Deno.TlsConn) {}

  static async abrir(s: Servidor) {
    let c: Deno.TlsConn;
    try {
      c = await comPrazo(Deno.connectTls({ hostname: s.imapHost, port: s.imapPorta, ...(s.caCerts ? { caCerts: s.caCerts } : {}) }), "O servidor de e-mail não respondeu.");
    } catch (e) {
      if (e instanceof ErroEmail) throw e;
      throw new ErroEmail("Não consegui conectar ao servidor de e-mail.", "rede");
    }
    const i = new Imap(c);
    const ola = await i.linha();
    i.lerCapacidades(ola);
    return i;
  }
  private lerCapacidades(l: string) {
    const m = l.match(/\[CAPABILITY ([^\]]+)\]/i) || l.match(/^\* CAPABILITY (.*)$/i);
    if (m) this.capacidades = new Set(m[1].toUpperCase().split(/\s+/));
  }
  private async mais() {
    if (this.buf.length - this.fim < 1 << 15) {
      const usado = this.fim - this.ini;
      const novo = usado * 2 + (1 << 16) > this.buf.length ? new Uint8Array(Math.max(this.buf.length * 2, usado + (1 << 17))) : this.buf;
      novo.set(this.buf.subarray(this.ini, this.fim), 0);
      this.buf = novo; this.ini = 0; this.fim = usado;
    }
    const lido = await comPrazo(this.c.read(this.buf.subarray(this.fim)), "O servidor de e-mail parou de responder.");
    if (lido === null) throw new ErroEmail("O servidor de e-mail fechou a conexão.", "rede");
    this.fim += lido;
  }
  private async linha(): Promise<string> {
    let de = this.ini;
    for (;;) {
      const i = this.buf.subarray(de, this.fim).indexOf(10);
      if (i >= 0) {
        const l = dec.decode(this.buf.subarray(this.ini, de + i)).replace(/\r$/, "");
        this.ini = de + i + 1; return l;
      }
      de = this.fim - this.ini; await this.mais(); de += this.ini;
    }
  }
  private async bytes(qtd: number): Promise<Uint8Array> {
    while (this.fim - this.ini < qtd) await this.mais();
    const r = this.buf.slice(this.ini, this.ini + qtd); this.ini += qtd; return r;
  }
  // Comando com literais: partes de texto intercaladas com bytes ({n} + espera o "+").
  async cmd(...partes: (string | Uint8Array)[]): Promise<Resposta> {
    const tag = `A${++this.n}`;
    const blocos: (string | Uint8Array)[] = [];
    let atual = `${tag} `;
    for (const p of partes) {
      if (typeof p === "string") atual += p;
      else { blocos.push(atual + `{${p.length}}\r\n`); blocos.push(p); atual = ""; }
    }
    blocos.push(atual + "\r\n");
    // Envia até o primeiro literal; cada literal espera o "+" do servidor.
    let i = 0;
    await gravarTudo(this.c, enc.encode(blocos[i++] as string));
    const linhas: string[] = [], literais: Uint8Array[] = [];
    for (;;) {
      let l = await this.linha();
      if (l.startsWith("+") && i < blocos.length) {
        await gravarTudo(this.c, blocos[i++] as Uint8Array);
        await gravarTudo(this.c, enc.encode(blocos[i++] as string));
        continue;
      }
      while (/\{\d+\}$/.test(l)) {
        const qtd = Number(l.match(/\{(\d+)\}$/)![1]);
        literais.push(await this.bytes(qtd));
        l = l.replace(/\{\d+\}$/, `{#${literais.length - 1}}`) + await this.linha();
      }
      if (l.startsWith(tag + " ")) {
        const status = l.slice(tag.length + 1);
        this.lerCapacidades(status);
        return { linhas, literais, ok: status.startsWith("OK"), status };
      }
      if (/^\* CAPABILITY /i.test(l)) this.lerCapacidades(l);
      linhas.push(l);
    }
  }
  async ok(...partes: (string | Uint8Array)[]) {
    const r = await this.cmd(...partes);
    if (!r.ok) throw new ErroEmail(`O servidor de e-mail recusou: ${r.status.replace(/^(NO|BAD)\s*/i, "").slice(0, 200)}`);
    return r;
  }
  async entrar(usuario: string, senha: string, provedor: string) {
    const r = await this.cmd("LOGIN ", enc.encode(usuario), " ", enc.encode(senha));
    if (!r.ok) {
      throw new ErroEmail(provedor === "gmail"
        ? "O Gmail recusou o login. Use a \"senha de app\" (16 letras) gerada na sua Conta Google, não a senha normal."
        : "Usuário ou senha do e-mail incorretos.", "login");
    }
    if (!this.capacidades.size || !r.status.includes("CAPABILITY")) {
      const c = await this.cmd("CAPABILITY");
      for (const l of c.linhas) this.lerCapacidades(l);
    }
  }
  tem(cap: string) { return this.capacidades.has(cap.toUpperCase()); }
  async sair() { try { await comPrazo(this.cmd("LOGOUT"), "saida"); } catch { /* ok */ } this.fechar(); }
  fechar() { try { this.c.close(); } catch { /* já fechada */ } }
}

export async function comImap<T>(cred: Credencial, fn: (imap: Imap) => Promise<T>): Promise<T> {
  const imap = await Imap.abrir(cred.servidor);
  try {
    await imap.entrar(cred.email, cred.senha, cred.provedor);
    return await fn(imap);
  } catch (e) { erroDeRede(e); } finally { await imap.sair(); }
}

// Nome da pasta no comando (literal quando não é ASCII simples).
const nomeCmd = (nome: string): (string | Uint8Array)[] => (/^[\x20-\x7e]*$/.test(nome) ? [aspas(nome)] : ["", enc.encode(nome)]);

// ---------------------------------------------------------------- operações
export async function listarPastas(imap: Imap, comContagem = true) {
  const r = await imap.ok('LIST "" "*"');
  const itens = r.linhas.map((l) => lerLinhaList(l, r.literais)).filter(Boolean) as { nome: string; delim: string; flags: string[] }[];
  // Gmail e outros também respondem ao "special-use"; o LIST normal do Gmail já traz \Sent etc.
  const pastas = organizarPastas(itens) as { id: string; rotulo: string; tipo: string | null; delim: string; total?: number; naoLidas?: number }[];
  if (comContagem) {
    for (const p of pastas) {
      if (p.tipo === "todos") continue; // contar "Todos os e-mails" do Gmail é lento e não ajuda
      const s = await imap.cmd("STATUS ", ...nomeCmd(p.id), " (MESSAGES UNSEEN)");
      const st = s.ok ? s.linhas.map((l) => lerLinhaStatus(l, s.literais)).find(Boolean) : null;
      if (st) { p.total = st.total; p.naoLidas = st.naoLidas; }
    }
  }
  return pastas;
}

// ---------------------------------------------------------------- gerenciar pastas
class ErroPasta extends Error {}
export { ErroPasta };
export async function criarPasta(imap: Imap, paiId: string | null, nome: string) {
  const pastas = await listarPastas(imap, false);
  const r = nomeDaNovaPasta(pastas, paiId, nome);
  if (r.erro) throw new ErroPasta(r.erro);
  const c = await imap.cmd("CREATE ", ...nomeCmd(r.id));
  if (!c.ok) throw new ErroPasta(`O servidor não criou a pasta: ${c.status.replace(/^(NO|BAD)\s*/i, "") || "recusado"}.`);
  await imap.cmd("SUBSCRIBE ", ...nomeCmd(r.id)); // para aparecer também no webmail
  return { id: r.id };
}
export async function renomearPasta(imap: Imap, id: string, nome: string) {
  const pastas = await listarPastas(imap, false);
  const r = nomeRenomeado(pastas, id, nome);
  if (r.erro) throw new ErroPasta(r.erro);
  if (r.id === id) return { id };
  const c = await imap.cmd("RENAME ", ...nomeCmd(id), " ", ...nomeCmd(r.id));
  if (!c.ok) throw new ErroPasta(`O servidor não renomeou a pasta: ${c.status.replace(/^(NO|BAD)\s*/i, "") || "recusado"}.`);
  await imap.cmd("UNSUBSCRIBE ", ...nomeCmd(id));
  await imap.cmd("SUBSCRIBE ", ...nomeCmd(r.id));
  return { id: r.id };
}
// Só apaga pasta vazia e sem subpastas: nunca some e-mail junto.
export async function apagarPasta(imap: Imap, id: string) {
  const pastas = await listarPastas(imap, false);
  const p = pastas.find((x) => x.id === id);
  if (!p) throw new ErroPasta("A pasta não existe mais. Atualize a lista.");
  if (p.tipo || /^inbox$/i.test(id)) throw new ErroPasta("Pastas do sistema não podem ser excluídas.");
  if (p.delim && pastas.some((x) => x.id.toLowerCase().startsWith(`${id}${p.delim}`.toLowerCase()))) throw new ErroPasta("Essa pasta tem subpastas. Exclua ou mova as subpastas antes.");
  const s = await imap.cmd("STATUS ", ...nomeCmd(id), " (MESSAGES)");
  const st = s.ok ? s.linhas.map((l) => lerLinhaStatus(l, s.literais)).find(Boolean) : null;
  if (!st) throw new ErroPasta("Não consegui conferir se a pasta está vazia.");
  if (st.total > 0) throw new ErroPasta(`A pasta ainda tem ${st.total} ${st.total === 1 ? "e-mail" : "e-mails"}. Mova ou exclua os e-mails antes de excluir a pasta.`);
  const c = await imap.cmd("DELETE ", ...nomeCmd(id));
  if (!c.ok) throw new ErroPasta(`O servidor não excluiu a pasta: ${c.status.replace(/^(NO|BAD)\s*/i, "") || "recusado"}.`);
  await imap.cmd("UNSUBSCRIBE ", ...nomeCmd(id));
  return { ok: true };
}

// Só o número de não lidas da Caixa de entrada (para a bolinha do menu).
export async function naoLidasEntrada(imap: Imap) {
  const s = await imap.cmd('STATUS "INBOX" (UNSEEN)');
  const st = s.ok ? s.linhas.map((l) => lerLinhaStatus(l, s.literais)).find(Boolean) : null;
  return st ? st.naoLidas : 0;
}

async function pastaDoTipo(imap: Imap, tipo: string) {
  const pastas = await listarPastas(imap, false);
  return pastas.find((p) => p.tipo === tipo)?.id || null;
}

export async function selecionar(imap: Imap, pasta: string, soLeitura = false) {
  const r = await imap.cmd(soLeitura ? "EXAMINE " : "SELECT ", ...nomeCmd(pasta));
  if (!r.ok) throw new ErroEmail(`Não encontrei a pasta "${pastaDecodificar(pasta)}".`, "pasta");
  return r;
}

type Filtro = { busca?: string; naoLidas?: boolean; comAnexo?: boolean; estrela?: boolean; noTexto?: boolean };
async function buscarUids(imap: Imap, provedor: string, f: Filtro) {
  const partes: (string | Uint8Array)[] = ["UID SEARCH"];
  const busca = String(f.busca || "").trim().slice(0, 200);
  const utf8 = busca && !/^[\x20-\x7e]*$/.test(busca);
  if (utf8) partes.push(" CHARSET UTF-8");
  if (f.naoLidas) partes.push(" UNSEEN");
  if (f.estrela) partes.push(" FLAGGED");
  if (f.comAnexo) {
    if (provedor === "gmail") partes.push(' X-GM-RAW "has:attachment"');
    else partes.push(' HEADER Content-Type "multipart/mixed"');
  }
  // Por padrão procura em quem enviou/recebeu (nome ou e-mail) e no assunto. O texto do e-mail
  // só com "no texto também": o IMAP procura pedaço de palavra, e "APR" no corpo casa com
  // "aprovação", "apresentação"… e traz quase tudo.
  if (busca) {
    if (provedor === "gmail") {
      const q = busca.replace(/["{}()]/g, " ").trim();
      const raw = f.noTexto ? q : `{from:"${q}" to:"${q}" cc:"${q}" subject:"${q}"}`;
      partes.push(" X-GM-RAW ", ...(utf8 ? ["", enc.encode(raw)] : [aspas(raw)]));
    } else {
      const v = () => (utf8 ? ["", enc.encode(busca)] as (string | Uint8Array)[] : [aspas(busca)]);
      const campos = ["FROM", "TO", "CC", "SUBJECT", ...(f.noTexto ? ["BODY"] : [])];
      partes.push(" " + "OR ".repeat(campos.length - 1).trim());
      for (const c of campos) partes.push(` ${c} `, ...v());
    }
  }
  if (partes.length === 1 || (partes.length === 2 && utf8)) partes.push(" ALL");
  const r = await imap.ok(...partes);
  return lerSearch(r.linhas);
}

export async function listarMensagens(imap: Imap, provedor: string, pasta: string, pagina = 1, filtro: Filtro = {}, porPagina = 50) {
  await selecionar(imap, pasta, true);
  const uids = await buscarUids(imap, provedor, filtro);
  const p = Math.max(1, Math.floor(pagina));
  const fatia = uids.slice((p - 1) * porPagina, p * porPagina);
  if (!fatia.length) return { total: uids.length, pagina: p, porPagina, mensagens: [] };
  const r = await imap.ok(`UID FETCH ${conjuntoUids(fatia)} (UID FLAGS INTERNALDATE RFC822.SIZE BODY.PEEK[HEADER.FIELDS (FROM TO CC SUBJECT DATE CONTENT-TYPE)])`);
  const porUid = new Map<number, ReturnType<typeof resumoDaMensagem>>();
  for (const l of r.linhas) {
    const f = lerLinhaFetch(l, r.literais);
    if (f?.uid) porUid.set(f.uid, resumoDaMensagem(f));
  }
  const mensagens = fatia.map((u) => porUid.get(u)).filter(Boolean);
  return { total: uids.length, pagina: p, porPagina, mensagens };
}

const LIMITE_LEITURA = 30 * 1024 * 1024;
async function baixarBruto(imap: Imap, uid: number) {
  const r = await imap.ok(`UID FETCH ${uid} (UID FLAGS RFC822.SIZE)`);
  const f = r.linhas.map((l) => lerLinhaFetch(l, r.literais)).find((x) => x?.uid === uid);
  if (!f) throw new ErroEmail("Esta mensagem não está mais na pasta (foi movida ou excluída).", "sumiu");
  if (f.tamanho > LIMITE_LEITURA) throw new ErroEmail("Mensagem grande demais para abrir no painel (mais de 30 MB). Abra pelo webmail.", "grande");
  const c = await imap.ok(`UID FETCH ${uid} (UID BODY.PEEK[])`);
  const g = c.linhas.map((l) => lerLinhaFetch(l, c.literais)).find((x) => x?.uid === uid);
  const bruto = g?.corpos.find((x: { secao: string }) => x.secao === "")?.bytes;
  if (!bruto) throw new ErroEmail("Não consegui ler esta mensagem.");
  return { bruto, flags: f.flags as string[] };
}

type Anexo = { filename?: string | null; mimeType: string; content: ArrayBuffer | Uint8Array | string; contentId?: string; disposition?: string | null; related?: boolean };
const tamanhoDe = (c: Anexo["content"]) => (typeof c === "string" ? c.length : (c as ArrayBuffer).byteLength);
const bytesDe = (c: Anexo["content"]) => (typeof c === "string" ? enc.encode(c) : c instanceof Uint8Array ? c : new Uint8Array(c));
const ehInline = (a: Anexo) => !!a.contentId && (a.disposition === "inline" || a.related === true || !a.filename);

export async function lerMensagem(imap: Imap, pasta: string, uid: number, marcarLida = true) {
  await selecionar(imap, pasta, false);
  const { bruto, flags } = await baixarBruto(imap, uid);
  if (marcarLida && !flags.includes("\\seen")) await imap.cmd(`UID STORE ${uid} +FLAGS.SILENT (\\Seen)`);
  const m = await new PostalMime().parse(bruto);
  const anexos = (m.attachments || []) as Anexo[];
  let html = m.html ? limparHtml(m.html) : htmlDeTexto(m.text || "");
  // Imagens coladas no corpo (cid:) viram data: — até 4 MB no total, o resto fica sem imagem.
  let orcamento = 4 * 1024 * 1024;
  const embutidos = new Set<Anexo>();
  for (const a of anexos) {
    if (!a.contentId) continue;
    const cid = a.contentId.replace(/^<|>$/g, "");
    if (!html.includes(`cid:${cid}`)) continue;
    const t = tamanhoDe(a.content);
    if (t > orcamento) continue;
    orcamento -= t;
    html = html.split(`cid:${cid}`).join(`data:${a.mimeType};base64,${paraBase64(bytesDe(a.content))}`);
    embutidos.add(a);
  }
  const listaEnd = (v: unknown) => (Array.isArray(v) ? v : v ? [v] : []).flatMap((x: any) => x?.group ? x.group : [x]).filter((x: any) => x?.address).map((x: any) => ({ nome: x.name || "", email: String(x.address).toLowerCase() }));
  return {
    uid,
    lida: true,
    estrela: flags.includes("\\flagged"),
    assunto: m.subject || "",
    de: listaEnd(m.from)[0] || { nome: "", email: "" },
    para: listaEnd(m.to),
    cc: listaEnd(m.cc),
    cco: listaEnd(m.bcc), // só aparece em cópia enviada que guardou o Bcc
    responderPara: listaEnd(m.replyTo),
    data: m.date ? dataIso(m.date) : null,
    messageId: m.messageId || null,
    referencias: String(m.references || "").split(/\s+/).filter((x) => /^<.+>$/.test(x)),
    inReplyTo: String(m.inReplyTo || "").trim() || null,
    rascunho: flags.includes("\\draft") || (m.headers || []).some((h: any) => h.key === "x-ml-rascunho")
      ? (lerCabecalhoRascunho((m.headers || []).find((h: any) => h.key === "x-ml-rascunho")?.value) || {})
      : null,
    html,
    texto: m.text || "",
    anexos: anexos.map((a, i) => ({ indice: i, nome: a.filename || `anexo-${i + 1}`, tipo: a.mimeType, tamanho: tamanhoDe(a.content), oculto: embutidos.has(a) }))
      .filter((a) => !a.oculto).map(({ oculto: _o, ...a }) => a),
  };
}

// Conversa: as mensagens com o mesmo assunto (sem Re:/Enc:) na pasta aberta, na Caixa de
// entrada e em Enviados — como o webmail mostra "3 mensagens" ao abrir um e-mail.
// Volta só o resumo de cada uma (quem, quando, prévia); o corpo é aberto ao clicar.
const MAX_CONVERSA = 30;
export async function lerConversa(imap: Imap, pastaAtual: string, assunto: string, uidAberto = 0) {
  const base = assuntoBase(assunto);
  if (!base) return [];
  const todas = await listarPastas(imap, false);
  const ids = [pastaAtual, ...todas.filter((p) => p.tipo === "entrada" || p.tipo === "enviados").map((p) => p.id)];
  const termo = base.slice(0, 120);
  const utf8 = !/^[\x20-\x7e]*$/.test(termo);
  const achadas: Record<string, unknown>[] = [];
  const vistos = new Set<string>();
  for (const pasta of [...new Set(ids)]) {
    const sel = await imap.cmd("EXAMINE ", ...nomeCmd(pasta));
    if (!sel.ok) continue;
    const s = await imap.cmd("UID SEARCH", ...(utf8 ? [" CHARSET UTF-8 SUBJECT ", "", enc.encode(termo)] : [" SUBJECT ", aspas(termo)]));
    if (!s.ok) continue;
    const uids = lerSearch(s.linhas).slice(0, MAX_CONVERSA);
    if (!uids.length) continue;
    const r = await imap.ok(`UID FETCH ${conjuntoUids(uids)} (UID FLAGS INTERNALDATE RFC822.SIZE BODY.PEEK[HEADER.FIELDS (FROM TO CC SUBJECT DATE CONTENT-TYPE MESSAGE-ID IN-REPLY-TO REFERENCES)] BODY.PEEK[]<0.32768>)`);
    for (const l of r.linhas) {
      const f = lerLinhaFetch(l, r.literais);
      if (!f?.uid) continue;
      const cabBytes = f.corpos.find((c: { secao: string }) => c.secao.startsWith("HEADER"))?.bytes || new Uint8Array();
      const resumo = resumoDaMensagem({ ...f, corpos: [{ secao: "HEADER", bytes: cabBytes }] });
      if (!mesmaConversa(resumo.assunto, assunto)) continue;
      const cab = lerCabecalhos(cabBytes);
      const mid = idsDeCabecalho(cab["message-id"])[0] || "";
      const refs = [...idsDeCabecalho(cab["in-reply-to"]), ...idsDeCabecalho(cab["references"])];
      const chave = mid || `${pasta}|${f.uid}`;
      const daqui = pasta === pastaAtual;
      if (vistos.has(chave)) { if (!daqui) continue; } // mesma mensagem em duas pastas: fica a da pasta aberta
      vistos.add(chave);
      let previa = "";
      try {
        const parcial = f.corpos.find((c: { secao: string }) => c.secao === "")?.bytes;
        if (parcial) { const m = await new PostalMime().parse(parcial); previa = (m.text || textoDeHtml(m.html || "")).replace(/\s+/g, " ").trim().slice(0, 220); }
      } catch { /* sem prévia */ }
      const i = achadas.findIndex((x) => x.chave === chave);
      const item = { ...resumo, pasta, chave, mid, refs, aberta: pasta === pastaAtual && f.uid === uidAberto, previa };
      if (i >= 0) achadas[i] = item; else achadas.push(item);
    }
  }
  // Só fica o que se liga à mensagem aberta pela cadeia de respostas.
  const alvo = achadas.find((x) => x.aberta);
  if (!alvo) return [];
  const ligadas = ligadasPorResposta(achadas as { chave: string; mid: string; refs: string[] }[], alvo.chave as string);
  return achadas
    .filter((x) => ligadas.has(x.chave as string))
    .sort((a, b) => String(a.data || "").localeCompare(String(b.data || "")))
    .slice(-MAX_CONVERSA)
    .map(({ chave: _c, mid: _m, refs: _r, aberta: _a, ...x }) => x);
}

export async function baixarAnexo(imap: Imap, pasta: string, uid: number, indice: number) {
  await selecionar(imap, pasta, true);
  const { bruto } = await baixarBruto(imap, uid);
  const m = await new PostalMime().parse(bruto);
  const a = (m.attachments || [])[indice] as Anexo | undefined;
  if (!a) throw new ErroEmail("Anexo não encontrado.");
  return { nome: a.filename || `anexo-${indice + 1}`, tipo: a.mimeType, base64: paraBase64(bytesDe(a.content)) };
}

// Anexos do original para "Encaminhar" (sem as imagens do corpo).
export async function anexosDoOriginal(imap: Imap, pasta: string, uid: number) {
  await selecionar(imap, pasta, true);
  const { bruto } = await baixarBruto(imap, uid);
  const m = await new PostalMime().parse(bruto);
  return ((m.attachments || []) as Anexo[]).filter((a) => !ehInline(a)).map((a, i) => ({ nome: a.filename || `anexo-${i + 1}`, tipo: a.mimeType, bytes: bytesDe(a.content) }));
}

export type AcaoMensagem = "lido" | "naoLido" | "estrela" | "semEstrela" | "mover" | "excluir" | "arquivar" | "spam";
// "Selecionar todas da pasta" (como no Gmail): marca como lida/não lida TODAS as mensagens da
// pasta que passam no filtro da tela, não só as da página. Só essas duas ações, que não apagam nada.
export async function marcarPastaInteira(imap: Imap, provedor: string, pasta: string, filtro: Filtro, lida: boolean) {
  await selecionar(imap, pasta, false);
  // Só mexe no que precisa: para "lida" busca as não lidas; para "não lida", as lidas.
  const uids = await buscarUids(imap, provedor, lida ? { ...filtro, naoLidas: true } : filtro);
  for (let i = 0; i < uids.length; i += 2000) {
    const conj = conjuntoUids(uids.slice(i, i + 2000));
    if (conj) await imap.ok(`UID STORE ${conj} ${lida ? "+" : "-"}FLAGS.SILENT (\\Seen)`);
  }
  return uids.length;
}

export async function agir(imap: Imap, pasta: string, uids: number[], acao: AcaoMensagem, destino?: string) {
  const conj = conjuntoUids(uids);
  if (!conj) throw new ErroEmail("Nenhuma mensagem escolhida.");
  await selecionar(imap, pasta, false);
  const store = (op: string, flag: string) => imap.ok(`UID STORE ${conj} ${op}FLAGS.SILENT (${flag})`);
  if (acao === "lido") return void await store("+", "\\Seen");
  if (acao === "naoLido") return void await store("-", "\\Seen");
  if (acao === "estrela") return void await store("+", "\\Flagged");
  if (acao === "semEstrela") return void await store("-", "\\Flagged");

  const apagarDaqui = async () => {
    await store("+", "\\Deleted");
    if (imap.tem("UIDPLUS")) await imap.ok(`UID EXPUNGE ${conj}`); else await imap.ok("EXPUNGE");
  };
  const moverPara = async (alvo: string) => {
    if (alvo === pasta) return;
    if (imap.tem("MOVE")) { await imap.ok(`UID MOVE ${conj} `, ...nomeCmd(alvo)); return; }
    await imap.ok(`UID COPY ${conj} `, ...nomeCmd(alvo));
    await apagarDaqui();
  };
  if (acao === "mover") {
    if (!destino) throw new ErroEmail("Escolha a pasta de destino.");
    return void await moverPara(destino);
  }
  if (acao === "arquivar" || acao === "spam") {
    const alvo = await pastaDoTipo(imap, acao === "spam" ? "spam" : "arquivo");
    if (!alvo) throw new ErroEmail(acao === "spam" ? "Esta caixa não tem pasta de Spam." : "Esta caixa não tem pasta de Arquivo. Use \"Mover para…\".");
    return void await moverPara(alvo);
  }
  if (acao === "excluir") {
    const lixeira = await pastaDoTipo(imap, "lixeira");
    // Já na Lixeira (ou caixa sem Lixeira): exclui de vez. A tela pede confirmação antes.
    if (!lixeira || lixeira === pasta) return void await apagarDaqui();
    return void await moverPara(lixeira);
  }
  throw new ErroEmail("Ação desconhecida.");
}

export async function guardarEnviado(imap: Imap, mensagem: Uint8Array) {
  const enviados = await pastaDoTipo(imap, "enviados");
  if (!enviados) return false;
  await imap.ok("APPEND ", ...nomeCmd(enviados), " (\\Seen) ", mensagem);
  return true;
}

// ---------------------------------------------------------------- rascunhos
// Guarda na pasta Rascunhos da própria caixa (aparece também no webmail/Gmail). Devolve o UID
// novo; se veio `substituir`, apaga a versão anterior (cada salvamento troca o rascunho).
export async function salvarRascunho(imap: Imap, mensagem: Uint8Array, messageId: string, substituir?: number) {
  const pasta = await pastaDoTipo(imap, "rascunhos");
  if (!pasta) throw new ErroEmail("Esta caixa não tem pasta de Rascunhos.");
  const r = await imap.ok("APPEND ", ...nomeCmd(pasta), " (\\Seen \\Draft) ", mensagem);
  let uid = Number((String(r.status || "").match(/APPENDUID\s+\d+\s+(\d+)/i) || [])[1]) || 0;
  await selecionar(imap, pasta, false);
  if (!uid) { // servidor sem UIDPLUS: acha pelo Message-ID
    const s = await imap.cmd("UID SEARCH HEADER Message-ID ", aspas(messageId));
    uid = s.ok ? Math.max(0, ...lerSearch(s.linhas)) : 0;
  }
  if (substituir && substituir !== uid) await apagarUid(imap, substituir);
  return { pasta, uid };
}
export async function apagarRascunho(imap: Imap, uid: number) {
  const pasta = await pastaDoTipo(imap, "rascunhos");
  if (!pasta || !uid) return;
  await selecionar(imap, pasta, false);
  await apagarUid(imap, uid);
}
async function apagarUid(imap: Imap, uid: number) {
  await imap.cmd(`UID STORE ${uid} +FLAGS.SILENT (\\Deleted)`);
  const x = await imap.cmd(`UID EXPUNGE ${uid}`);
  if (!x.ok) await imap.cmd("EXPUNGE");
}

export async function marcarRespondida(imap: Imap, pasta: string, uid: number) {
  await selecionar(imap, pasta, false);
  await imap.cmd(`UID STORE ${uid} +FLAGS.SILENT (\\Answered)`);
}

// ---------------------------------------------------------------- SMTP (TLS direto, AUTH LOGIN/PLAIN)
export async function smtp(cred: Credencial, envio?: { de: string; destinos: string[]; mensagem: Uint8Array }) {
  const s = cred.servidor;
  let c: Deno.TlsConn;
  try {
    c = await comPrazo(Deno.connectTls({ hostname: s.smtpHost, port: s.smtpPorta, ...(s.caCerts ? { caCerts: s.caCerts } : {}) }), "O servidor de envio não respondeu.");
  } catch (e) {
    if (e instanceof ErroEmail) throw e;
    throw new ErroEmail("Não consegui conectar ao servidor de envio.", "rede");
  }
  let buf = "";
  const ler = async (): Promise<string> => {
    for (;;) {
      const linhas = buf.split("\r\n");
      for (let i = 0; i < linhas.length - 1; i++) if (/^\d{3} /.test(linhas[i])) { const r = linhas.slice(0, i + 1).join("\n"); buf = linhas.slice(i + 1).join("\r\n"); return r; }
      const p = new Uint8Array(8192);
      const n = await comPrazo(c.read(p), "O servidor de envio parou de responder.");
      if (n === null) throw new ErroEmail("O servidor de envio fechou a conexão.", "rede");
      buf += dec.decode(p.subarray(0, n));
    }
  };
  const passo = async (linha: string | null, esperado: string, erro?: ErroEmail) => {
    if (linha !== null) await gravarTudo(c, enc.encode(linha + "\r\n"));
    const r = await ler();
    const ultima = r.split("\n").pop()!;
    if (!ultima.startsWith(esperado)) throw erro || new ErroEmail(`O servidor de envio recusou: ${ultima.slice(0, 200)}`);
    return r;
  };
  const erroLogin = new ErroEmail(cred.provedor === "gmail"
    ? "O Gmail recusou o envio. Confira a \"senha de app\" da Conta Google."
    : "Usuário ou senha do e-mail incorretos (envio).", "login");
  try {
    await passo(null, "220");
    const ehlo = await passo("EHLO painel.minaslab", "250");
    if (/AUTH[ =][^\n]*PLAIN/i.test(ehlo)) {
      await passo(`AUTH PLAIN ${paraBase64(enc.encode(`\u0000${cred.email}\u0000${cred.senha}`))}`, "235", erroLogin);
    } else {
      await passo("AUTH LOGIN", "334", erroLogin);
      await passo(paraBase64(enc.encode(cred.email)), "334", erroLogin);
      await passo(paraBase64(enc.encode(cred.senha)), "235", erroLogin);
    }
    if (envio) {
      await passo(`MAIL FROM:<${envio.de}>`, "250");
      for (const d of envio.destinos) await passo(`RCPT TO:<${d}>`, "25", new ErroEmail(`O endereço ${d} foi recusado pelo servidor.`));
      await passo("DATA", "354");
      // Linhas que começam com "." ganham outro "." (RFC 5321 §4.5.2).
      const texto = dec.decode(envio.mensagem).replace(/\r\n\./g, "\r\n..");
      await gravarTudo(c, enc.encode(texto.endsWith("\r\n") ? texto : texto + "\r\n"));
      await passo(".", "250");
    }
    try { await gravarTudo(c, enc.encode("QUIT\r\n")); } catch { /* ok */ }
  } catch (e) { erroDeRede(e, true); } finally { try { c.close(); } catch { /* ok */ } }
}

export { lerEnderecos, deBase64 };
