// Conversa de e-mail para imprimir ou salvar em PDF ("Salvar como PDF" na impressão do
// navegador), como no webmail: assunto, e cada mensagem com De, Para, Cc, data, texto e
// a lista de anexos. Rodapé com caixa, quem imprimiu e quando, e número da página.
import logo from "../../assets/logo-minaslab.webp";
import { esc } from "./formularioQualidade.js";

const dataHora = (v) => (v ? new Date(v).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "full", timeStyle: "short" }) : "");
const endereco = (e) => (e?.nome && e.nome !== e.email ? `${esc(e.nome)} &lt;${esc(e.email)}&gt;` : esc(e?.email || ""));
const lista = (l) => (l || []).map(endereco).join(", ");
const tamanho = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round((b || 0) / 1024))} KB`);

// O corpo vem do e-mail (de fora): na folha entra limpo — sem script, estilo global,
// formulário, quadro ou evento — e a página ainda tem CSP que não deixa rodar script.
export function corpoSeguro(html) {
  const doc = new DOMParser().parseFromString(`<body>${html || ""}</body>`, "text/html");
  doc.querySelectorAll("script,style,link,meta,base,iframe,frame,frameset,object,embed,form,input,button,select,textarea,svg,math,template").forEach((n) => n.remove());
  doc.querySelectorAll("*").forEach((el) => {
    for (const a of [...el.attributes]) {
      const nome = a.name.toLowerCase();
      if (nome.startsWith("on") || nome === "srcset" || nome === "formaction") el.removeAttribute(a.name);
      else if (["href", "src", "action", "xlink:href", "background"].includes(nome) && /^\s*(javascript|vbscript|data:text)/i.test(a.value)) el.removeAttribute(a.name);
    }
    if (el.style?.position === "fixed" || el.style?.position === "absolute") el.style.position = "static";
  });
  return doc.body.innerHTML;
}

export function htmlConversaEmail({ assunto, mensagens, caixa, impressoPor }) {
  const agora = new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
  const logoUrl = new URL(logo, window.location.href).href;
  const rodape = `MinasLab · E-mail${caixa ? ` ${caixa}` : ""} · impresso em ${agora}${impressoPor ? ` por ${impressoPor}` : ""}`.replace(/["\\]/g, "'");
  const blocos = mensagens.map((m, i) => `
  <section class="msg${i ? " sep" : ""}">
    <table class="cab">
      <tr><th>De:</th><td><b>${endereco(m.de)}</b></td><td class="dt">${esc(dataHora(m.data))}</td></tr>
      <tr><th>Para:</th><td colspan="2">${lista(m.para) || "—"}</td></tr>
      ${m.cc?.length ? `<tr><th>Cc:</th><td colspan="2">${lista(m.cc)}</td></tr>` : ""}
      ${m.cco?.length ? `<tr><th>Cco:</th><td colspan="2">${lista(m.cco)}</td></tr>` : ""}
      ${mensagens.length > 1 && m.assunto ? `<tr><th>Assunto:</th><td colspan="2">${esc(m.assunto)}</td></tr>` : ""}
    </table>
    <div class="corpo">${corpoSeguro(m.html)}</div>
    ${m.anexos?.length ? `<p class="anexos"><b>Anexos (${m.anexos.length}):</b> ${m.anexos.map((a) => `${esc(a.nome)} (${tamanho(a.tamanho)})`).join(" · ")}</p>` : ""}
  </section>`).join("");
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob: https: http:; style-src 'unsafe-inline'; font-src data: https:">
<title>${esc(assunto || "E-mail")}</title>
<style>
@page { size: A4 portrait; margin: 14mm 14mm 16mm;
  @bottom-left { content: "${rodape}"; font: 8pt Arial, sans-serif; color: #444; }
  @bottom-right { content: "Página " counter(page) " de " counter(pages); font: 8pt Arial, sans-serif; color: #444; } }
* { box-sizing: border-box; }
body { margin: 0; font: 10pt/1.45 Arial, Helvetica, sans-serif; color: #000; }
.topo { display: flex; align-items: center; gap: 12px; border-bottom: 2px solid #000; padding-bottom: 8px; margin-bottom: 10px; }
.topo img { height: 34px; }
.topo h1 { font-size: 14pt; margin: 0; }
.topo p { margin: 2px 0 0; font-size: 8.5pt; color: #333; }
.msg.sep { border-top: 1px solid #999; margin-top: 14px; padding-top: 12px; }
.cab { border-collapse: collapse; width: 100%; margin-bottom: 8px; font-size: 9pt; }
.cab th { text-align: left; vertical-align: top; width: 62px; color: #333; font-weight: bold; padding: 1px 6px 1px 0; }
.cab td { vertical-align: top; padding: 1px 0; overflow-wrap: anywhere; }
.cab td.dt { text-align: right; white-space: nowrap; color: #333; padding-left: 10px; }
.corpo { overflow-wrap: anywhere; }
.corpo img { max-width: 100% !important; height: auto !important; }
.corpo table { max-width: 100% !important; }
.corpo blockquote { margin: 6px 0 0 4px; padding-left: 10px; border-left: 2px solid #999; color: #333; }
.corpo a { color: #000; }
.anexos { margin: 10px 0 0; padding: 6px 8px; border: 1px solid #999; font-size: 9pt; }
.dica { font: 10pt Arial, sans-serif; background: #fff8db; border: 1px solid #e0c96b; padding: 8px 12px; margin-bottom: 12px; }
@media print { .dica { display: none; } }
</style></head><body>
<p class="dica">Para salvar em PDF: na janela de impressão, escolha o destino <b>Salvar como PDF</b>.</p>
<header class="topo"><img src="${logoUrl}" alt="MinasLab">
  <div><h1>${esc(assunto || "(sem assunto)")}</h1><p>${mensagens.length} ${mensagens.length === 1 ? "mensagem" : "mensagens"}${caixa ? ` · caixa ${esc(caixa)}` : ""}</p></div></header>
${blocos}
</body></html>`;
}

/** Abre a janela já no clique (para o navegador não bloquear) e escreve a folha quando tiver os dados. */
export function abrirJanelaImpressao() {
  const w = window.open("", "_blank");
  if (!w) throw new Error("O navegador bloqueou a janela de impressão. Libere pop-ups para o painel.");
  w.document.write('<p style="font:14px Arial,sans-serif;padding:24px">Preparando a conversa para imprimir…</p>');
  return w;
}
export function imprimirConversaEmail(w, args) {
  w.document.open(); w.document.write(htmlConversaEmail(args)); w.document.close();
  // Espera as imagens do e-mail carregarem (até 4 s) antes de abrir a impressão.
  const imprimir = () => { try { w.focus(); w.print(); } catch { /* a pessoa pode usar Ctrl+P na janela */ } };
  const imgs = [...w.document.images].filter((i) => !i.complete);
  if (!imgs.length) { setTimeout(imprimir, 150); return; }
  let falta = imgs.length, feito = false;
  const fim = () => { if (!feito) { feito = true; imprimir(); } };
  imgs.forEach((i) => { const um = () => { if (--falta <= 0) fim(); }; i.addEventListener("load", um); i.addEventListener("error", um); });
  setTimeout(fim, 4000);
}
