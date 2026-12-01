// Comissões por PROPOSTA (o extrato que a gestora usa para responder ao
// colaborador). Regra definida pela gestora:
//
// - A comissão de uma proposta é a taxa (1%) sobre cada OS FATURADA dela
//   (nota emitida), com a taxa vigente na data da emissão.
// - Quais propostas são de quem:
//     * as da planilha antiga (jan–set) são de quem aparece nela; se aparece
//       mais de uma pessoa, fica com a linha mais recente;
//     * as novas: aprovadas no CRM, responsável comercial = colaborador, aceite
//       a partir da data de contagem (e só OS geradas a partir dela).
// - Propostas da planilha seguem a regra nova: contam todas as OS faturadas,
//   e o que a planilha já pagou é descontado.
// - Pago é por proposta (planilha + pagamentos registrados aqui, de qualquer
//   pessoa: a mesma proposta nunca é paga duas vezes). A pagar = gerada −
//   paga; se a planilha pagou mais do que a proposta gerou até agora, a
//   diferença fica como "adiantado" e é consumida pelas próximas OS.

import { centavos, taxaEm, faturada, aFaturar } from "./comissoes.js";

// Regra a partir de set/2026 (definida pela gestora em 27/10/2026):
// - entram TODAS as propostas aprovadas no CRM com aceite a partir de
//   DESDE_PADRAO, de cada responsável comercial (sem precisar cadastrar);
// - OS com NF emitida libera a comissão para pagamento; sem NF fica prevista;
// - propostas do histórico de pagas (planilha importada) ficam 100% pagas (quitadas), sem previsão.
export const DESDE_PADRAO = "2026-09-01";

/**
 * Quem recebe: os cadastros gravados + um cadastro automático para cada
 * responsável comercial com proposta aprovada desde DESDE_PADRAO.
 * O id automático é "auto_<id do CRM>" (editar grava com esse mesmo id).
 */
export function colaboradoresComAutomaticos(colabs, pessoas, propostas, desde = DESDE_PADRAO) {
  const out = [...colabs];
  const tem = new Set(colabs.map((c) => c.crmId).filter(Boolean));
  const ids = new Set(colabs.map((c) => c.id));
  for (const p of propostas || []) {
    const id = p.responsavel;
    if (!id || tem.has(id) || String(p.status || "").toUpperCase() !== "APROVADA" || !p.aceite || p.aceite < desde) continue;
    const pessoa = (pessoas || []).find((x) => x.id === id);
    tem.add(id);
    if (ids.has(`auto_${id}`)) continue;
    out.push({ id: `auto_${id}`, tipo: "colaborador", nome: String(pessoa?.nome || "Responsável do CRM").toLocaleUpperCase("pt-BR"), crmId: id, desde, taxas: [{ desde, pct: 1 }], ativo: true, automatico: true });
  }
  return out;
}

const CANCELADA = (o) => ["CANCELADO", "NAO FATURAR"].includes(String(o.fat || "").toUpperCase()) || String(o.pag || "").toUpperCase() === "CANCELADO";
const clientePagou = (o) => String(o.pag || "").toUpperCase() === "PAGO";

/** Linhas da planilha de um colaborador (registro tipo "planilha"). */
export const linhasPlanilha = (registros, colabId) =>
  registros.filter((r) => r.tipo === "planilha" && r.colaboradorId === colabId).flatMap((r) => r.linhas || []);

/**
 * Dono de cada proposta: Map numero → { colabId, origem: "planilha"|"crm" }.
 * colabs: cadastros; registros: tudo da coleção; propostas: do CRM.
 */
export function donosDasPropostas(colabs, registros, propostas) {
  const dono = new Map();
  const quando = new Map();
  for (const c of colabs) {
    for (const l of linhasPlanilha(registros, c.id)) {
      const d = l.data || "";
      if (!dono.has(l.proposta) || d >= quando.get(l.proposta)) { dono.set(l.proposta, { colabId: c.id, origem: "planilha" }); quando.set(l.proposta, d); }
    }
  }
  for (const c of colabs) {
    if (c.ativo === false || !c.crmId || !c.desde) continue;
    for (const p of propostas) {
      if (dono.has(p.numero)) continue;
      if (c.desligadoEm && p.aceite > c.desligadoEm) continue; // aceita depois do desligamento: não é mais dela
      if (p.responsavel === c.crmId && String(p.status || "APROVADA").toUpperCase() === "APROVADA" && p.aceite && p.aceite >= c.desde) dono.set(p.numero, { colabId: c.id, origem: "crm" });
    }
  }
  return dono;
}

/** Pagamentos por proposta (de qualquer pessoa): Map numero → [{ valor, pagoEm, colaboradorId, planilha, pagamentoId }]. */
export function pagosPorProposta(pagamentos) {
  const m = new Map();
  for (const pg of pagamentos || []) {
    for (const it of pg.itens || []) {
      if (!it.proposta) continue;
      if (!m.has(it.proposta)) m.set(it.proposta, []);
      m.get(it.proposta).push({ valor: Number(it.valor) || 0, pagoEm: pg.pagoEm, folha: mesDaFolha(pg), colaboradorId: pg.colaboradorId, planilha: !!(it.planilha || pg.planilha), pagamentoId: pg.id, obs: pg.obs || "" });
    }
  }
  return m;
}

/**
 * Extrato de um colaborador, uma linha por proposta.
 * ctx: { dono, propsPorNumero: Map, osPorProposta: Map, pagos: Map, planilha: linhas do colaborador }
 */
export function extratoColaborador(colab, ctx) {
  const linhasPl = new Map();
  for (const l of ctx.planilha || []) { if (!linhasPl.has(l.proposta)) linhasPl.set(l.proposta, []); linhasPl.get(l.proposta).push(l); }
  const linhas = [];
  for (const [numero, d] of ctx.dono) {
    if (d.colabId !== colab.id) continue;
    const prop = ctx.propsPorNumero.get(numero);
    const pl = linhasPl.get(numero) || [];
    const desdeOS = d.origem === "planilha" ? "" : colab.desde;
    const todas = (ctx.osPorProposta.get(numero) || []).filter((o) => !desdeOS || (o.dataOs && o.dataOs >= desdeOS));
    const valorProposta = prop?.valor != null ? Number(prop.valor) : pl.length ? Math.max(...pl.map((l) => l.base || 0)) : 0;
    const os = limitarAoValorDaProposta(todas.map((o) => {
      const fat = faturada(o);
      const pct = fat ? taxaEm(colab, o.emissao) : aFaturar(o) ? taxaEm(colab, o.dataOs) : 0;
      return { ...o, cancelada: CANCELADA(o), faturada: fat, aFaturar: aFaturar(o), clientePagou: clientePagou(o), pct };
    }), valorProposta).sort((a, b) => String(a.dataOs).localeCompare(String(b.dataOs)));
    const vivas = os.filter((o) => !o.cancelada);
    const geradas = centavos(vivas.reduce((s, o) => s + o.valor, 0));
    const faturado = centavos(vivas.filter((o) => o.faturada).reduce((s, o) => s + o.valor, 0));
    const pagoCliente = centavos(vivas.filter((o) => o.clientePagou).reduce((s, o) => s + o.valor, 0));
    const semNF = centavos(vivas.filter((o) => !o.faturada).reduce((s, o) => s + o.valor, 0));
    const gerada = centavos(os.reduce((s, o) => s + o.comissao, 0));
    const previsao = centavos(os.filter((o) => o.aFaturar).reduce((s, o) => s + o.prevista, 0));
    const excedente = centavos(vivas.reduce((s, o) => s + o.excedente, 0));
    const pagamentos = (ctx.pagos.get(numero) || []).slice().sort((a, b) => String(a.pagoEm).localeCompare(String(b.pagoEm)));
    const quitada = pl.some((x) => x.quitada);
    // Proposta da planilha de pagas: 100% paga (tudo o que gerou e vier a gerar).
    const pago = quitada ? Math.max(gerada, centavos(pagamentos.reduce((s, p) => s + p.valor, 0))) : centavos(pagamentos.reduce((s, p) => s + p.valor, 0));
    const dif = quitada ? 0 : centavos(gerada - pago);
    // Desligado: a comissão encerra. O que não foi pago até aqui não fica pendente nem previsto (só informativo).
    const encerrada = !!colab.desligadoEm && !quitada;
    linhas.push({
      numero, origem: d.origem, cliente: prop?.cliente || pl[0]?.cliente || vivas[0]?.cliente || "", aceite: prop?.aceite || "", status: prop?.status || (pl.length ? "" : "APROVADA"),
      valorProposta: centavos(valorProposta), osGeradas: vivas.length, geradas, faltaGerar: centavos(Math.max(0, valorProposta - geradas)),
      faturado, pagoCliente, semNF: quitada || encerrada ? 0 : semNF, gerada, pago,
      aPagar: dif > 0 && !encerrada ? dif : 0, adiantado: dif < 0 ? -dif : 0, previsao: quitada || encerrada ? 0 : previsao,
      naoPago: encerrada && dif > 0 ? dif : 0, excedente,
      os, pagamentos, planilha: pl, quitada, encerrada,
    });
  }
  linhas.sort((a, b) => b.aPagar - a.aPagar || String(b.numero).localeCompare(String(a.numero)));
  const soma = (k) => centavos(linhas.reduce((s, l) => s + l[k], 0));
  return {
    linhas,
    totais: { propostas: linhas.length, valorProposta: soma("valorProposta"), geradas: soma("geradas"), faltaGerar: soma("faltaGerar"), faturado: soma("faturado"), pagoCliente: soma("pagoCliente"), semNF: soma("semNF"), gerada: soma("gerada"), pago: soma("pago"), aPagar: soma("aPagar"), adiantado: soma("adiantado"), previsao: soma("previsao"), naoPago: soma("naoPago") },
  };
}

/**
 * A comissão é limitada ao valor negociado na proposta (regra da gestora,
 * 01/12/2026): o que as OS passarem do valor da proposta não gera comissão
 * até o valor ser atualizado no CRM (ex.: aditivo). O limite é consumido
 * primeiro pelas OS com nota (pela data de emissão), depois pelas que ainda
 * vão faturar (pela data da OS). Proposta sem valor no CRM não é limitada
 * (a Conferência avisa). Cada OS ganha: baseComissao, excedente, comissao
 * (com nota) e prevista (sem nota).
 */
export const TOLERANCIA = 1;
export function limitarAoValorDaProposta(os, valorProposta) {
  const ordem = (o) => (o.faturada ? `0${o.emissao}${o.dataOs}` : `1${o.dataOs}`);
  const fila = os.filter((o) => !o.cancelada && (o.faturada || o.aFaturar)).sort((a, b) => ordem(a).localeCompare(ordem(b)) || String(a.os).localeCompare(String(b.os)));
  // Tolerância de R$ 1,00 para arredondamento (OS de 272,02 numa proposta de 272,00 não é excedente).
  const total = fila.reduce((s, o) => s + (Number(o.valor) || 0), 0);
  const limite = Number(valorProposta) > 0 && total > Number(valorProposta) + TOLERANCIA ? Number(valorProposta) : Infinity;
  let resta = limite;
  const base = new Map();
  for (const o of fila) {
    const b = centavos(Math.max(0, Math.min(Number(o.valor) || 0, resta)));
    base.set(o, b);
    resta = centavos(resta - b);
  }
  return os.map((o) => {
    const b = base.has(o) ? base.get(o) : 0;
    const conta = base.has(o);
    const c = centavos((b * (o.pct || 0)) / 100);
    return { ...o, baseComissao: b, excedente: conta ? centavos((Number(o.valor) || 0) - b) : 0, comissao: o.faturada ? c : 0, prevista: !o.faturada && o.aFaturar ? c : 0 };
  });
}

/** Comissão gerada num mês (pela emissão da nota). */
export const geradaNoMes = (extrato, mes) => centavos(extrato.linhas.reduce((s, l) => s + l.os.filter((o) => o.faturada && String(o.emissao).startsWith(mes)).reduce((t, o) => t + o.comissao, 0), 0));

/** Itens do pagamento: o que falta de cada proposta escolhida. */
export const itensPagamentoPropostas = (linhas) => linhas.map((l) => ({
  osId: `prop-${l.numero}`, proposta: l.numero, cliente: l.cliente, base: l.faturado, gerada: l.gerada, jaPago: l.pago, valor: l.aPagar,
}));

/** CSV (Excel) do extrato. */
export function csvExtrato(linhas, titulo = "") {
  const n = (v) => Number(v || 0).toFixed(2).replace(".", ",");
  const t = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const out = [];
  if (titulo) out.push(t(titulo));
  out.push(["Proposta", "Cliente", "Valor da proposta", "OS geradas", "Valor das OS", "Falta gerar", "Faturado", "Cliente pagou", "Comissão gerada", "Pago", "A pagar", "Adiantado"].join(";"));
  for (const l of linhas) out.push([t(l.numero), t(l.cliente), n(l.valorProposta), l.osGeradas, n(l.geradas), n(l.faltaGerar), n(l.faturado), n(l.pagoCliente), n(l.gerada), n(l.pago), n(l.aPagar), n(l.adiantado)].join(";"));
  return "﻿" + out.join("\r\n");
}

/** Situação de uma OS em palavras (para a lista de OS). */
export function situacaoOS(o) {
  const fat = String(o.fat || "").toUpperCase();
  const pag = String(o.pag || "").toUpperCase();
  if (o.cancelada || fat === "CANCELADO" || pag === "CANCELADO") return { id: "cancelada", rotulo: "Cancelada", tom: "ruim" };
  if (fat === "NAO FATURAR") return { id: "cancelada", rotulo: "Não faturar", tom: "ruim" };
  if (o.faturada) return { id: "nf", rotulo: "NF emitida", tom: "ok" };
  if (fat === "PRONTO PARA FATURAR") return { id: "faltaNF", rotulo: "Falta emitir NF", tom: "alerta" };
  return { id: "aguardando", rotulo: fat ? fat.charAt(0) + fat.slice(1).toLowerCase() : "Aguardando", tom: "neutro" };
}

/** Todas as OS das propostas de um extrato, com a comissão liberada ou prevista. */
export function osDoExtrato(extrato) {
  return extrato.linhas.flatMap((l) => l.os.map((o) => {
    const s0 = situacaoOS(o);
    // Proposta do histórico de pagas: já quitada, não tem previsão (mesmo OS sem nota).
    const semNota = s0.id === "faltaNF" || s0.id === "aguardando";
    const sit = l.quitada && semNota ? { id: "quitada", rotulo: "Paga (histórico)", tom: "ok" }
      : l.encerrada && semNota ? { id: "encerrada", rotulo: "Encerrada (desligamento)", tom: "neutro" } : s0;
    const prevista = sit.id === "faltaNF" || sit.id === "aguardando" ? (o.aFaturar ? o.prevista : centavos((o.baseComissao ?? o.valor) * (o.pct || 0) / 100)) : 0;
    return { ...o, proposta: l.numero, cliente: o.cliente || l.cliente, sit, prevista };
  })).sort((a, b) => String(b.dataOs).localeCompare(String(a.dataOs)));
}

const mesesEntre = (de, ate) => {
  const out = [];
  let [a, m] = de.split("-").map(Number);
  const [a2, m2] = ate.split("-").map(Number);
  while (a < a2 || (a === a2 && m <= m2)) { out.push(`${a}-${String(m).padStart(2, "0")}`); m += 1; if (m > 12) { m = 1; a += 1; } }
  return out;
};

/**
 * Série mês a mês: comissão GERADA (mês da emissão da NF) e PAGA (mês do
 * pagamento/folha). Pagamentos antigos sem mês da folha ficam de fora da
 * série e voltam em `pagoSemMes`.
 */
export function serieMensal(extratos, pagamentos, { ate }) {
  const gerada = {};
  const paga = {};
  let pagoSemMes = 0;
  for (const ex of extratos) for (const l of ex.linhas) for (const o of l.os) {
    if (!o.faturada) continue;
    const m = String(o.emissao).slice(0, 7);
    if (m) gerada[m] = centavos((gerada[m] || 0) + o.comissao);
  }
  for (const p of pagamentos) {
    if (p.planilha && String(p.obs || "").includes("sem o mês")) { pagoSemMes = centavos(pagoSemMes + Number(p.total || 0)); continue; }
    const m = mesDaFolha(p);
    if (m) paga[m] = centavos((paga[m] || 0) + Number(p.total || 0));
  }
  const todos = [...Object.keys(gerada), ...Object.keys(paga)].filter((m) => m <= ate).sort();
  const meses = todos.length ? mesesEntre(todos[0], ate) : [];
  const serie = meses.map((m) => ({ mes: m, gerada: gerada[m] || 0, paga: paga[m] || 0 }));
  const comPago = serie.filter((x) => x.paga > 0);
  const comGerada = serie.filter((x) => x.gerada > 0);
  const media = (xs, k) => (xs.length ? centavos(xs.reduce((s, x) => s + x[k], 0) / xs.length) : 0);
  return { serie, pagoSemMes, mediaPaga: media(comPago, "paga"), mediaGerada: media(comGerada, "gerada"), mesesPagos: comPago.length };
}

/**
 * Situação da proposta (execução):
 *  - cancelada: cancelada/recusada no CRM ou todas as OS canceladas;
 *  - pendente: ainda não gerou OS;
 *  - finalizada: o valor todo já virou OS e todas têm NF;
 *  - andamento: o resto (tem OS, mas falta OS ou falta NF).
 */
export const STATUS_PROPOSTA = {
  pendente: { rotulo: "Pendente", tom: "neutro" },
  andamento: { rotulo: "Em andamento", tom: "alerta" },
  finalizada: { rotulo: "Finalizada", tom: "ok" },
  cancelada: { rotulo: "Cancelada", tom: "ruim" },
  encerrada: { rotulo: "Encerrada (desligamento)", tom: "neutro" },
};
export function statusProposta(l) {
  const st = String(l.status || "").toUpperCase();
  const temOSValida = l.os.some((o) => !o.cancelada);
  // Cancelada no CRM mas com OS de verdade: vale o que aconteceu (e a conferência avisa).
  if (["CANCELADA", "RECUSADA"].includes(st) && !temOSValida) return "cancelada";
  if (l.os.length && !temOSValida) return "cancelada";
  if (l.encerrada) return "encerrada";
  if (!l.osGeradas) return "pendente";
  if (l.geradas >= l.valorProposta - 0.005 && l.semNF < 0.005) return "finalizada";
  return "andamento";
}

/** Mês do pagamento ("AAAA-MM" ou "sem" para os da planilha sem mês da folha). */
export const mesDoPagamentoItem = (p) => (p.planilha && String(p.obs || "").includes("sem o mês") ? "sem" : mesDaFolha(p));

/** Mês da folha de um pagamento: o escolhido no fechamento ou, nos antigos, o mês da data. */
export function mesDaFolha(p = {}) {
  return /^\d{4}-\d{2}$/.test(String(p.folha || "")) ? p.folha : String(p.pagoEm || "").slice(0, 7);
}

/** Mês da folha sugerido: o fechamento é no último dia do mês; até o dia 5 ainda é a folha do mês anterior. */
export function folhaSugerida(hoje) {
  const [a, m, d] = String(hoje).split("-").map(Number);
  if (d > 5) return `${a}-${String(m).padStart(2, "0")}`;
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, "0")}`;
}

/** Último dia do mês ("2026-10" → "2026-10-31"). */
export function fimDoMes(mes) {
  const [a, m] = String(mes).split("-").map(Number);
  return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
}

/**
 * Fechamento do mês: quem tem comissão liberada e ainda não paga, contando só
 * as notas emitidas ATÉ o último dia do mês da folha (`ate`). Nota emitida
 * depois fica para o fechamento seguinte.
 */
export function fechamentoDoMes(contas, ate = "") {
  return contas
    .map(({ c, ex }) => {
      const linhas = ex.linhas
        .map((l) => {
          if (!ate || l.aPagar <= 0) return l;
          const liberada = centavos(l.os.filter((o) => o.faturada && String(o.emissao) <= ate).reduce((s, o) => s + o.comissao, 0));
          const aPagar = Math.min(l.aPagar, Math.max(0, centavos(liberada - l.pago)));
          return { ...l, aPagar, depois: centavos(l.aPagar - aPagar) };
        })
        .filter((l) => l.aPagar > 0);
      return { c, linhas, total: centavos(linhas.reduce((s, l) => s + l.aPagar, 0)) };
    })
    .filter((x) => x.linhas.length && x.total > 0);
}

const brl = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const diasEntre = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

/**
 * Conferência: o que está errado nos dados (CRM e Serviços gerados) e afeta a
 * comissão, com a forma de corrigir. contas: [{ c, ex }].
 */
export function conferencia(contas, hoje) {
  const out = [];
  for (const { c, ex } of contas) {
    for (const l of ex.linhas) {
      const st = String(l.status || "").toUpperCase();
      const faturadas = l.os.filter((o) => o.faturada);
      if (st && st !== "APROVADA" && faturadas.length) {
        out.push({ tipo: "crmStatus", colab: c, proposta: l.numero, cliente: l.cliente, valor: l.gerada,
          texto: `Está "${st.toLowerCase()}" no CRM, mas tem ${faturadas.length} OS faturada(s).`,
          corrigir: "No CRM, abra a proposta e mude para Aprovada, com a data de aceite." });
      }
      if (!st && l.origem === "planilha") {
        out.push({ tipo: "semCadastro", colab: c, proposta: l.numero, cliente: l.cliente, valor: 0,
          texto: "Está no histórico de pagas, mas não existe no CRM.",
          corrigir: "Confira o número; se a proposta existe, cadastre no CRM com o mesmo número." });
      }
      if (!l.quitada && statusProposta(l) === "pendente" && l.aceite && diasEntre(l.aceite, hoje) > 30) {
        out.push({ tipo: "semOS", colab: c, proposta: l.numero, cliente: l.cliente, valor: l.valorProposta,
          texto: `Aprovada em ${l.aceite.split("-").reverse().join("/")} e nenhuma OS gerada.`,
          corrigir: "Se o serviço foi feito, confira o Contrato (nº da proposta) da OS em Serviços gerados. Se não vai acontecer, cancele a proposta no CRM." });
      }
      if (l.excedente > 0.005 && !l.quitada) {
        out.push({ tipo: "acimaProposta", colab: c, proposta: l.numero, cliente: l.cliente, valor: centavos(l.excedente / 100),
          texto: `As OS somam ${brl(l.geradas)}, acima do valor da proposta (${brl(l.valorProposta)}). ${brl(l.excedente)} em OS estão sem comissão.`,
          corrigir: "Se é contrato mensal/recorrente, aditivo ou serviço extra, atualize no CRM o valor TOTAL negociado da proposta (a comissão libera sozinha). Se a OS é de outro contrato, corrija o nº do contrato em Serviços gerados." });
      }
      if (!l.quitada && l.origem === "crm" && !(l.valorProposta > 0) && l.os.some((o) => !o.cancelada)) {
        out.push({ tipo: "semValor", colab: c, proposta: l.numero, cliente: l.cliente, valor: 0,
          texto: "Proposta sem valor no CRM: a comissão não tem limite.",
          corrigir: "No CRM, informe o valor negociado da proposta." });
      }
      if (l.origem === "crm" && l.aceite) {
        const antes = l.os.filter((o) => !o.cancelada && o.dataOs && diasEntre(o.dataOs, l.aceite) > 30);
        if (antes.length) out.push({ tipo: "aceiteAtrasado", colab: c, proposta: l.numero, cliente: l.cliente, valor: 0,
          texto: `${antes.length} OS geradas mais de 30 dias antes do aceite registrado no CRM.`,
          corrigir: "Corrija a data de aceite da proposta no CRM (deve ser antes da primeira OS)." });
      }
    }
  }
  return out;
}

export const TIPOS_CONFERENCIA = {
  crmStatus: "Proposta não aprovada no CRM, mas com OS faturada",
  semCadastro: "Proposta do histórico que não existe no CRM",
  semOS: "Aprovada há mais de 30 dias sem nenhuma OS",
  aceiteAtrasado: "Data de aceite depois das OS",
  acimaProposta: "OS acima do valor da proposta (excedente sem comissão)",
  semValor: "Proposta sem valor no CRM",
};
