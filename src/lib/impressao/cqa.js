// Impressão (PDF) dos registros do CQA no layout dos formulários da pasta CQA - MICROBIOLOGIA,
// com o cabeçalho padrão do sistema (logo, título, código, emissão, revisão) e rodapé de cópia controlada.
// Código, título e revisão: Lista Mestra quando o formulário está cadastrado lá; senão, os da planilha.
import { abrirImpressao, cabecalhoFormulario, dadosDoFormulario, dataBr, esc, texto } from "./formularioQualidade.js";
import { FORMULARIOS, GRADE_LAL, meioPorId, padraoFormulario, anoDoCqa } from "../../../supabase/functions/_shared/cqa-regras.mjs";

const dh = (v) => (v ? new Date(v).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "");
const marca = (sim) => (sim ? "( X )" : "(&nbsp;&nbsp;&nbsp;)");

function valor(c, r) {
  const v = r[c.k];
  if (v === undefined || v === null || v === "") return "";
  switch (c.t) {
    case "opcao": return c.op.map(([x, t]) => `${marca(v === x)} ${esc(t)}`).join("&nbsp;&nbsp; ");
    case "meio": return esc(meioPorId(v)?.nome || v);
    case "data": return esc(dataBr(v));
    case "datahora": return esc(dh(v));
    case "cepaCqa": return esc(r.cepaNome || v);
    case "numero": return esc(String(v).replace(".", ","));
    default: return texto(v);
  }
}

function tabelaReagentes(lista) {
  const linhas = (lista || []).map((x) => `<tr><td>${esc(x.produto)}</td><td>${esc(dataBr(x.validade))}</td><td>${esc(x.fornecedor)}</td><td>${esc(x.lote)}${x.codigo && x.codigo !== x.lote ? ` (${esc(x.codigo)})` : ""}</td><td>${esc(x.quantidade)}</td></tr>`);
  while (linhas.length < 5) linhas.push("<tr><td>&nbsp;</td><td></td><td></td><td></td><td></td></tr>");
  return `<table><tr class="sec"><th>Reagente</th><th>Validade</th><th>Provedor</th><th>Lote</th><th>Peso / volume</th></tr>${linhas.join("")}</table>`;
}
const tabelaItens = (lista) => `<table><tr class="sec"><th style="width:18%">Quantidade</th><th>Materiais submetidos à esterilização</th></tr>${(lista || []).map((x) => `<tr><td>${esc(x.quantidade)}</td><td>${esc(x.material)}</td></tr>`).join("") || "<tr><td>&nbsp;</td><td></td></tr>"}</table>`;
function tabelaGrade(g, lam) {
  const L = Number(lam) || 0.125;
  return `<table><tr class="sec"><th>Diluição</th><th>EU/mL</th><th>Ensaio 1</th><th>Ensaio 2</th><th>Ensaio 3</th><th>Ensaio 4</th></tr>${GRADE_LAL.map(([k, m]) => `<tr><td>${k}</td><td>${String(Math.round(L * 8 * m * 1000) / 1000).replace(".", ",")}</td>${[0, 1, 2, 3].map((i) => `<td style="text-align:center">${g?.[k]?.[i] === "P" ? "Positivo" : g?.[k]?.[i] === "N" ? "Negativo" : ""}</td>`).join("")}</tr>`).join("")}</table>`;
}

// Corpo de um registro: uma faixa por seção do formulário, campos em duas colunas (rótulo | valor).
export function corpoRegistroCqa(r) {
  const partes = [];
  partes.push(`<table><colgroup><col style="width:24%"><col style="width:26%"><col style="width:22%"><col style="width:28%"></colgroup><tr><td class="rot">ID</td><td>${esc(r.numero != null ? `${r.numero}/${anoDoCqa(r) ?? ""}` : "")}</td><td class="rot">Lote interno</td><td>${esc(r.loteInterno || r.loteCepa || r.loteFornecedor || r.loteKit || "")}</td></tr></table>`);
  for (const s of FORMULARIOS[r.tipo] || []) {
    const simples = s.campos.filter((c) => !["reagentes", "itens", "grade", "estoque", "lote"].includes(c.t));
    const linhas = [];
    for (let i = 0; i < simples.length; i += 2) {
      const [a, b] = [simples[i], simples[i + 1]];
      const largo = (c) => c.col === 2 || c.t === "opcao" && (c.op || []).length > 2;
      if (largo(a) || !b || largo(b)) {
        linhas.push(`<tr><td class="rot" style="white-space:normal">${esc(a.r)}</td><td colspan="3">${valor(a, r)}</td></tr>`);
        if (b) i -= 1; // o próximo vai na linha seguinte
        continue;
      }
      linhas.push(`<tr><td class="rot" style="white-space:normal">${esc(a.r)}</td><td>${valor(a, r)}</td><td class="rot" style="white-space:normal">${esc(b.r)}</td><td>${valor(b, r)}</td></tr>`);
    }
    partes.push(`<table class="secao"><colgroup><col style="width:24%"><col style="width:26%"><col style="width:22%"><col style="width:28%"></colgroup><tr><td class="sec" colspan="4">${esc(s.titulo.toUpperCase())}</td></tr>${linhas.join("")}</table>`);
    for (const c of s.campos) {
      if (c.t === "reagentes") partes.push(tabelaReagentes(r.reagentes));
      if (c.t === "itens") partes.push(tabelaItens(r.itens));
      if (c.t === "grade") partes.push(tabelaGrade(r.grade, r.sensibilidade));
    }
  }
  const imp = r.origem === "IMPORTADO_PLANILHA";
  partes.push(`<table><colgroup><col style="width:24%"><col style="width:26%"><col style="width:22%"><col style="width:28%"></colgroup><tr><td class="rot">Preparado / registrado por</td><td>${esc(r.preparadoPorNome || r.preparadoPor || "")}</td><td class="rot">Data</td><td>${esc(imp ? dataBr(r.preparadoEm) : dh(r.criadoEm))}</td></tr>
<tr><td class="rot">Conferido por</td><td>${esc(r.conferidoPorNome || "")}</td><td class="rot">Data</td><td>${esc(r.conferidoEm ? (imp ? dataBr(r.conferidoEm) : dh(r.conferidoEm)) : "")}</td></tr>
${r.revisao ? `<tr><td class="rot">Revisão do registro</td><td colspan="3">${esc(r.revisao)}ª alteração${r.revisoes?.at(-1)?.motivo ? ` · motivo: ${esc(r.revisoes.at(-1).motivo)}` : ""}</td></tr>` : ""}
${imp ? `<tr><td class="rot">Origem</td><td colspan="3">Importado da planilha ${esc(r.arquivo || "")} · aba ${esc(r.aba || "")}</td></tr>` : ""}</table>`);
  return partes.join('<div class="sp"></div>');
}

/** Abre o PDF de um ou vários registros do mesmo formulário (cada um em página própria). */
export function imprimirCqa({ registros, documentos, impressoPor }) {
  const lista = (registros || []).filter(Boolean);
  if (!lista.length) throw new Error("Nada para imprimir.");
  const form = dadosDoFormulario(documentos, padraoFormulario(lista[0].tipo));
  const corpo = lista.map((r, i) => `${i ? `<div class="quebra"></div>${cabecalhoFormulario(form)}` : ""}<div class="sp"></div>${corpoRegistroCqa(r)}`).join("");
  abrirImpressao({ form, corpo, impressoPor });
}
