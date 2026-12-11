// MICROBIOLOGIA · CADERNOS (carta controle) — regras puras, sem rede.
// Usadas pela tela (pré-visualização) e pela Edge Function ml-microbiologia, que
// RECALCULA tudo antes de gravar: o resultado nunca é digitado.
//
// Substitui as planilhas CA-MB ÁGUA, CA-MBA ALIMENTOS, CA-MB AR AMBIENTE e CA-MB MEIOS:
// cada aba vira um PARÂMETRO (caderno) com versão; cada linha vira um LANÇAMENTO.
// O que a auditoria das planilhas de 2026 mostrou e virou regra aqui:
//   - CTB: a planilha fazia a média de DT e DL×10 mesmo com DL zerada (resultado pela
//     metade em 67 lançamentos). Aqui: média ponderada ISO 7218 só com placas contáveis.
//   - Clostridium multiplicava colônias × volume. Aqui divide, como os outros.
//   - NMP era digitado olhando a tabela (0-0-0 aparecia como <1,8, <1,9, <1,5 e <0,30).
//     Aqui: valor da tabela cadastrada, sem tabela não lança.
//   - Limite da duplicata escrito dentro da fórmula e diferente do cabeçalho. Aqui:
//     um limite por versão do parâmetro, regra única (≤ limite = aceito).
// Valores que o laboratório ainda vai confirmar ficam em versao.aDefinir (a tela mostra "a definir").

import { amostrasDaEntrada } from "./amostras.mjs";

export const MATRIZES = [
  { id: "AGUA", nome: "Água", tipoEntrada: "ÁGUA" },
  { id: "ALIMENTOS", nome: "Alimentos", tipoEntrada: "ALIMENTO" },
  { id: "AR", nome: "Ar ambiente", tipoEntrada: "AR" },
  { id: "MEIOS", nome: "Meios de cultura", tipoEntrada: "CQ" },
];
export const nomeMatriz = (id) => MATRIZES.find((m) => m.id === id)?.nome ?? id;
export const matrizDoTipo = (tipo) => MATRIZES.find((m) => m.tipoEntrada && m.tipoEntrada === tipo)?.id ?? null;

export const FAMILIAS = {
  UFC_FILTRACAO: "Contagem UFC (colônias / volume)",
  UFC_PLACAS: "Contagem UFC em placas (diluições, ISO 7218)",
  NMP: "NMP (tabela)",
  PA: "Presença / Ausência",
  ENDOTOXINA: "Endotoxina (LAL)",
  MEIO: "Controle de meio de cultura",
};
export const QUALITATIVAS = ["PA", "MEIO"];

/* ------------------------------------------------------------ catálogo
   Os 50 cadernos das planilhas de 2026. "chaves": como o parâmetro aparece na Ficha
   de Coleta do GerenciaLab (sem acento, minúsculas) — editável no cadastro. */
const CT = ["coliformes totais", "coliformes a 35"];
const TT = ["coliformes termotolerantes", "termotolerantes", "coliformes a 45"];
const EC = ["escherichia coli", "e. coli", "e.coli", "ecoli"];
const P = (matriz, id, nome, familia, extra = {}) => ({ id, matriz, nome, familia, chaves: [], documento: "", ...extra });

export const CATALOGO = [
  P("AGUA", "agua-colif-totais-pa", "Coliformes Totais P/A", "PA", { chaves: CT }),
  P("AGUA", "agua-colif-termo-pa", "Coliformes Termotolerantes P/A", "PA", { chaves: TT }),
  P("AGUA", "agua-ecoli-pa", "E. coli P/A", "PA", { chaves: EC }),
  P("AGUA", "agua-ctb", "Contagem Total de Bactérias", "UFC_PLACAS", { chaves: ["contagem total de bacterias", "bacterias heterotroficas", "contagem de heterotroficas", "contagem padrao em placas"], documento: "CDA-MB" }),
  P("AGUA", "agua-colif-totais-ufc", "Coliformes Totais UFC", "UFC_FILTRACAO", { chaves: CT }),
  P("AGUA", "agua-colif-termo-ufc", "Coliformes Termotolerantes UFC", "UFC_FILTRACAO", { chaves: TT }),
  P("AGUA", "agua-ecoli-ufc", "E. coli UFC", "UFC_FILTRACAO", { chaves: EC }),
  P("AGUA", "agua-pseudomonas-ufc", "Pseudomonas UFC", "UFC_FILTRACAO", { chaves: ["pseudomonas"] }),
  P("AGUA", "agua-pseudomonas-pa", "Pseudomonas P/A", "PA", { chaves: ["pseudomonas"] }),
  P("AGUA", "agua-estreptococos", "Estreptococos fecais", "UFC_FILTRACAO", { chaves: ["estreptococos", "enterococos"] }),
  P("AGUA", "agua-esporos", "Esporos de bactérias aeróbias", "UFC_FILTRACAO", { chaves: ["esporos"], unidade: "UFC/mL", fator: 1 }),
  P("AGUA", "agua-clostridium", "Clostridium", "UFC_FILTRACAO", { chaves: ["clostridium", "clostridios"] }),
  P("AGUA", "agua-staphylococcus", "Staphylococcus", "UFC_PLACAS", { chaves: ["staphylococcus", "estafilococos"] }),
  P("AGUA", "agua-salmonella", "Salmonella", "PA", { chaves: ["salmonella"] }),
  P("AGUA", "agua-colif-totais-nmp", "Coliformes Totais NMP", "NMP", { chaves: CT }),
  P("AGUA", "agua-colif-termo-nmp", "Coliformes Termotolerantes NMP", "NMP", { chaves: TT }),
  P("AGUA", "agua-ecoli-nmp", "E. coli NMP", "NMP", { chaves: EC }),
  P("AGUA", "agua-endotoxina", "Endotoxina bacteriana", "ENDOTOXINA", { chaves: ["endotoxina"] }),

  P("ALIMENTOS", "alim-colif-totais-pa", "Coliformes Totais P/A", "PA", { chaves: CT }),
  P("ALIMENTOS", "alim-colif-termo-pa", "Coliformes Termotolerantes P/A", "PA", { chaves: TT }),
  P("ALIMENTOS", "alim-colif-totais-ufc", "Coliformes Totais UFC", "UFC_PLACAS", { chaves: CT }),
  P("ALIMENTOS", "alim-termo-ecoli-ufc", "Termotolerantes e E. coli UFC", "UFC_PLACAS", { chaves: [...TT, ...EC] }),
  P("ALIMENTOS", "alim-bacillus", "Bacillus cereus", "UFC_PLACAS", { chaves: ["bacillus"] }),
  P("ALIMENTOS", "alim-mesofilos", "Mesófilos", "UFC_PLACAS", { chaves: ["mesofilos", "aerobios mesofilos"] }),
  P("ALIMENTOS", "alim-staphylococcus", "Staphylococcus coagulase positiva", "UFC_PLACAS", { chaves: ["staphylococcus", "estafilococos"] }),
  P("ALIMENTOS", "alim-bolores", "Bolores e leveduras", "UFC_PLACAS", { chaves: ["bolores", "leveduras"] }),
  P("ALIMENTOS", "alim-salmonella", "Salmonella", "PA", { chaves: ["salmonella"] }),
  P("ALIMENTOS", "alim-listeria", "Listeria monocytogenes", "PA", { chaves: ["listeria"] }),
  P("ALIMENTOS", "alim-enterobacterias", "Enterobactérias", "UFC_PLACAS", { chaves: ["enterobacter"] }),
  P("ALIMENTOS", "alim-ecoli-ufc", "E. coli UFC", "UFC_PLACAS", { chaves: EC }),
  P("ALIMENTOS", "alim-ecoli-pa", "E. coli P/A", "PA", { chaves: EC }),
  P("ALIMENTOS", "alim-sujidades", "Sujidades", "PA", { chaves: ["sujidades", "materias estranhas"] }),
  P("ALIMENTOS", "alim-acidofilas", "Bactérias acidófilas", "UFC_PLACAS", { chaves: ["acidofilas", "acidofilicas"] }),
  P("ALIMENTOS", "alim-pseudomonas-ufc", "Pseudomonas UFC", "UFC_FILTRACAO", { chaves: ["pseudomonas"] }),
  P("ALIMENTOS", "alim-estreptococos", "Estreptococos fecais", "UFC_FILTRACAO", { chaves: ["estreptococos", "enterococos"] }),
  P("ALIMENTOS", "alim-clostridium", "Clostridium", "UFC_FILTRACAO", { chaves: ["clostridium", "clostridios"] }),
  P("ALIMENTOS", "alim-colif-totais-nmp", "Coliformes Totais NMP", "NMP", { chaves: CT }),
  P("ALIMENTOS", "alim-termo-ecoli-nmp", "Termotolerantes e E. coli NMP", "NMP", { chaves: [...TT, ...EC] }),

  P("AR", "ar-ctb", "Contagem Total de Bactérias", "UFC_PLACAS", { chaves: ["contagem total de bacterias", "bacterias heterotroficas", "contagem de bacterias"], documento: "CDA-MB-003 Rev. 01" }),
  P("AR", "ar-bolores", "Bolores e leveduras", "UFC_FILTRACAO", { chaves: ["bolores", "leveduras", "fungos"], documento: "CDA-MBMA-001 Rev. 00", unidade: "UFC/placa", fator: 1, volumeFixo: 1 }),
  P("AR", "ar-colif-totais", "Coliformes Totais", "UFC_FILTRACAO", { chaves: CT, documento: "CDA-MBMA-002 Rev. 00", unidade: "UFC/placa", fator: 1, volumeFixo: 1 }),

  ...["TSA", "Ágar Sabouraud", "Ágar AMS", "Ágar CET", "Ágar MacConkey", "m-PAC Ágar", "Plate Count Ágar", "Ágar XLD", "Ágar VRBG"].map((nome) =>
    P("MEIOS", `meios-${nome.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`, nome, "MEIO", { documento: "FM-LAB-029" })),
];
export const parametroPorId = (id) => CATALOGO.find((p) => p.id === id) || null;

// Limites de RLog que as planilhas de 2026 usavam (a confirmar pela Qualidade).
const LIMITE_PLANILHA = { AGUA: { UFC: 0.35, NMP: 0.0798, ENDOTOXINA: 0.065 }, ALIMENTOS: { UFC: 0.35, NMP: 0.0647 }, AR: { UFC: 0.35 } };
const unidadePadrao = (p) => p.unidade || (
  p.familia === "NMP" ? (p.matriz === "ALIMENTOS" ? "NMP/g" : "NMP/100 mL")
    : p.familia === "ENDOTOXINA" ? "EU/mL"
      : p.familia === "UFC_FILTRACAO" ? (p.matriz === "ALIMENTOS" ? "UFC/g" : "UFC/100 mL")
        : p.familia === "UFC_PLACAS" ? (p.matriz === "ALIMENTOS" ? "UFC/g" : p.matriz === "AR" ? "UFC" : "UFC/mL") : "");

// Versão 1 de cada parâmetro: o que a planilha de 2026 fazia (corrigido) + o que falta definir.
export function versaoInicial(p) {
  const aDefinir = [];
  const config = { unidade: unidadePadrao(p), lq: 1, tempoMinHoras: null, limiteRlog: null };
  aDefinir.push("tempoMinHoras");
  if (!p.documento) aDefinir.push("documento");
  if (p.matriz === "AR") aDefinir.push("unidade");
  if (p.familia === "UFC_FILTRACAO") { config.fator = p.fator ?? 100; if (p.volumeFixo) config.volumeFixo = p.volumeFixo; }
  if (p.familia === "UFC_PLACAS") { config.faixaMin = 10; config.faixaMax = 300; config.volume = 1; config.diluicoes = [1, 0.1]; aDefinir.push("faixaMin", "faixaMax"); }
  if (p.familia === "NMP") { config.tabelaNmp = null; aDefinir.push("tabelaNmp"); }
  if (p.familia === "ENDOTOXINA") { config.sensibilidade = 0.125; config.diluicoesLal = ["Direta", "1/2", "1/3"]; aDefinir.push("regraEndotoxina"); }
  const tipoLimite = p.familia === "NMP" ? "NMP" : p.familia === "ENDOTOXINA" ? "ENDOTOXINA" : p.familia.startsWith("UFC") ? "UFC" : null;
  if (tipoLimite) { config.limiteRlog = LIMITE_PLANILHA[p.matriz]?.[tipoLimite] ?? null; aDefinir.push("limiteRlog"); }
  return { numero: 1, vigenciaDesde: "2026-01-01", status: "VIGENTE", documento: p.documento, config, aDefinir, origem: "Planilha CA-MB 2026" };
}

/* ------------------------------------------------------------ cálculo */

const num = (v) => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v ?? "").trim().replace(",", ".");
  return s !== "" && /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
};
export const formatar = (v) => (Math.round(v * 100) / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2, useGrouping: false });
const lqTexto = (cfg) => `< ${formatar(cfg.lq ?? 1)}`;
const erro = (texto) => ({ erro: texto });

export function calcular(p, cfg, l = {}) {
  switch (p.familia) {
    case "PA": {
      if (l.resultado !== "P" && l.resultado !== "A") return erro("Marque P ou A.");
      return { texto: l.resultado === "P" ? "Presença" : "Ausência", qualitativo: l.resultado };
    }
    case "MEIO": {
      const k = ["produtividade", "seletividade", "especificidade", "esterilidade"];
      if (k.some((x) => !["C", "NC"].includes(l[x]))) return erro("Marque C ou NC nos quatro ensaios do meio.");
      const ok = k.every((x) => l[x] === "C");
      return { texto: ok ? "Conforme" : "Não conforme", qualitativo: ok ? "C" : "NC" };
    }
    case "UFC_FILTRACAO": {
      const c = num(l.colonias), v = cfg.volumeFixo ?? num(l.volume);
      if (c === null || c < 0) return erro("Informe o nº de colônias.");
      if (!v || v <= 0) return erro("Informe o volume (mL).");
      if (c === 0) return { texto: lqTexto(cfg), menorQueLq: true };
      const valor = (c / v) * (cfg.fator ?? 100);
      return { valor, texto: formatar(valor) };
    }
    case "UFC_PLACAS": return placas(cfg, l);
    case "NMP": {
      const s = Array.isArray(l.series) ? l.series.map(num) : [];
      if (s.length !== 3 || s.some((x) => x === null || x < 0)) return erro("Informe os tubos positivos das 3 séries.");
      if (!cfg.tabelaNmp || !Object.keys(cfg.tabelaNmp).length) return erro("Tabela NMP ainda não cadastrada neste parâmetro (Cadastro › tabela NMP).");
      const chave = s.join("-");
      const t = cfg.tabelaNmp[chave];
      if (t === undefined || t === null || t === "") return erro(`A combinação ${chave} não existe na tabela NMP cadastrada.`);
      const texto = String(t).trim();
      const valor = num(texto);
      return { valor: valor ?? undefined, texto, menorQueLq: texto.startsWith("<"), maiorQue: texto.startsWith(">"), combinacao: chave };
    }
    case "ENDOTOXINA": {
      const ds = Array.isArray(l.diluicoes) ? l.diluicoes : [];
      if (!ds.length || ds.some((d) => !["N", "P"].includes(d.d1) || !["N", "P"].includes(d.d2))) return erro("Marque N ou P em todas as diluições (amostra e duplicata).");
      const lam = formatar(cfg.sensibilidade ?? 0.125);
      const positivo = ds.some((d) => d.d1 === "P" || d.d2 === "P");
      return positivo ? { texto: `≥ ${lam}`, conferir: true } : { texto: `< ${lam}`, menorQueLq: true };
    }
    default: return erro("Família de parâmetro desconhecida.");
  }
}

// ISO 7218: placas com até faixaMax colônias em duas diluições seguidas, a partir da
// primeira diluição em que todas as placas cabem na faixa; N = ΣC / (V × (n1 + 0,1·n2) × d).
// Nenhuma placa com faixaMin ou mais: resultado ESTIMADO (média da 1ª diluição / (V × d)).
function placas(cfg, l) {
  const v = num(l.volume) ?? cfg.volume ?? 1;
  const ds = (Array.isArray(l.diluicoes) ? l.diluicoes : []).map((d) => ({ fator: num(d.fator), placas: (d.placas || []).map(num) }))
    .filter((d) => d.fator && d.placas.length);
  if (!ds.length || ds.some((d) => d.placas.some((c) => c === null || c < 0))) return erro("Informe as colônias de todas as placas.");
  if (!v || v <= 0) return erro("Informe o volume inoculado.");
  ds.sort((a, b) => b.fator - a.fator); // mais concentrada primeiro (1, 0,1, 0,01…)
  const min = cfg.faixaMin ?? 10, max = cfg.faixaMax ?? 300;
  const i = ds.findIndex((d) => d.placas.every((c) => c <= max));
  if (i < 0) {
    const ultima = ds[ds.length - 1];
    return { texto: `> ${formatar(max / (v * ultima.fator))}`, maiorQue: true };
  }
  const p1 = ds[i], p2 = ds[i + 1];
  const todas = [...p1.placas, ...(p2 ? p2.placas.filter((c) => c <= max) : [])];
  if (todas.every((c) => c === 0)) return { texto: lqTexto(cfg), menorQueLq: true };
  if (todas.every((c) => c < min)) {
    const media = p1.placas.reduce((s, c) => s + c, 0) / p1.placas.length;
    const valor = media / (v * p1.fator);
    return { valor, texto: `${formatar(valor)} (estimado)`, estimado: true };
  }
  const n1 = p1.placas.length, n2 = p2 ? p2.placas.filter((c) => c <= max).length : 0;
  const soma = todas.reduce((s, c) => s + c, 0);
  const valor = soma / (v * (n1 + 0.1 * n2) * p1.fator);
  return { valor, texto: formatar(valor), estimado: false };
}

/* ------------------------------------------------------------ duplicata (FM-LAB-029 / 030) */

export function avaliarDuplicata({ d1, d2, limite, qualitativo = false }) {
  if (qualitativo) {
    const iguais = String(d1 ?? "").trim() !== "" && String(d1).trim() === String(d2 ?? "").trim();
    return { d1, d2, parecer: iguais ? "ACEITO" : "INACEITÁVEL", alerta: false };
  }
  const a = num(d1), b = num(d2);
  if (a === null || b === null || a <= 0 || b <= 0) {
    return { d1, d2, limite: limite ?? null, parecer: "NÃO APLICÁVEL", motivo: "Valor abaixo do LQ (ou não numérico) não entra no log.", alerta: false };
  }
  const rlog = Math.round(Math.abs(Math.log10(a) - Math.log10(b)) * 1e6) / 1e6;
  if (limite === null || limite === undefined) return { d1: a, d2: b, rlog, parecer: "LIMITE A DEFINIR", alerta: false };
  const aceito = rlog <= limite;
  return { d1: a, d2: b, rlog, limite, parecer: aceito ? "ACEITO" : "INACEITÁVEL", alerta: aceito && rlog >= 0.8 * limite };
}

// D1 e D2 saem do próprio lançamento — nunca redigitados.
// Contagem em placas: as duas placas da diluição mais concentrada (como a planilha fazia com DT1/DT2).
// Demais: resultado da amostra × resultado da duplicata (leiturasDuplicata).
export function duplicataDoLancamento(p, cfg, lanc) {
  // Endotoxina (LAL): a leitura já é em duplicata em cada diluição — compara amostra × duplicata.
  if (p.familia === "ENDOTOXINA") {
    const ds = Array.isArray(lanc?.leituras?.diluicoes) ? lanc.leituras.diluicoes : [];
    if (!ds.length || ds.some((d) => !["N", "P"].includes(d.d1) || !["N", "P"].includes(d.d2))) return null;
    return avaliarDuplicata({ d1: ds.map((d) => d.d1).join(""), d2: ds.map((d) => d.d2).join(""), qualitativo: true });
  }
  if (!lanc?.duplicata) return null;
  if (p.familia === "UFC_PLACAS") {
    const ds = [...(lanc.leituras?.diluicoes || [])].sort((a, b) => num(b.fator) - num(a.fator));
    const [c1, c2] = (ds[0]?.placas || []).map(num);
    return avaliarDuplicata({ d1: c1, d2: c2, limite: cfg.limiteRlog });
  }
  const r1 = calcular(p, cfg, lanc.leituras), r2 = calcular(p, cfg, lanc.leiturasDuplicata);
  if (QUALITATIVAS.includes(p.familia)) return avaliarDuplicata({ d1: r1.qualitativo, d2: r2.qualitativo, qualitativo: true });
  return avaliarDuplicata({ d1: r1.menorQueLq ? r1.texto : r1.valor, d2: r2.menorQueLq ? r2.texto : r2.valor, limite: cfg.limiteRlog });
}

/* ------------------------------------------------------------ conferência antes de lançar */

const horas = (a, b) => (Date.parse(`${b}:00Z`) - Date.parse(`${a}:00Z`)) / 36e5;
const DATA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

// Itens da "Conferência automática". nivel: ok | erro (bloqueia) | alerta (exige justificativa) | pendente (valor a definir).
export function conferir(p, cfg, l, ano) {
  const it = [];
  const add = (id, nivel, texto) => it.push({ id, nivel, texto });
  add("os", l.os ? "ok" : "erro", l.os ? `OS ${l.os}` : "Escolha a OS.");
  add("amostra", l.amostra ? "ok" : "erro", l.amostra ? `Amostra ${l.amostra}` : "Escolha a amostra.");
  const datasOk = DATA.test(l.incubadoEm || "") && DATA.test(l.lidoEm || "");
  if (!datasOk) add("datas", "erro", "Informe data e hora da incubação e da leitura.");
  else {
    const fora = [l.incubadoEm, l.lidoEm].some((d) => Number(d.slice(0, 4)) !== Number(ano));
    add("datas", fora ? "erro" : "ok", fora ? `As datas precisam estar dentro do caderno ${ano}.` : `Datas dentro do caderno ${ano}`);
    const h = horas(l.incubadoEm, l.lidoEm);
    add("leitura", h > 0 ? "ok" : "erro", h > 0 ? "Leitura depois da incubação" : "A leitura está antes (ou na mesma hora) da incubação.");
    if (cfg.tempoMinHoras === null || cfg.tempoMinHoras === undefined) add("tempo", "pendente", "Tempo mínimo de incubação ainda a definir no cadastro.");
    else add("tempo", h >= cfg.tempoMinHoras ? "ok" : "erro", h >= cfg.tempoMinHoras ? `Incubação de ${formatar(h)} h (mínimo ${cfg.tempoMinHoras} h)` : `Incubação de ${formatar(h)} h, abaixo do mínimo de ${cfg.tempoMinHoras} h.`);
  }
  if (p.familia !== "MEIO") {
    if (!["A", "P"].includes(l.branco)) add("branco", "erro", "Informe o resultado do branco.");
    else add("branco", l.branco === "A" ? "ok" : "alerta", l.branco === "A" ? "Branco sem crescimento" : "Branco com crescimento: justifique.");
    const cp = l.controlePositivo, cn = l.controleNegativo;
    if (!["POSITIVO", "NEGATIVO"].includes(cp) || !["POSITIVO", "NEGATIVO"].includes(cn)) add("controles", "erro", "Informe os controles positivo e negativo.");
    else {
      const ok = cp === "POSITIVO" && cn === "NEGATIVO";
      add("controles", ok ? "ok" : "alerta", ok ? "Controles positivo e negativo conformes" : "Controle fora do esperado: justifique.");
    }
  }
  add("lotes", String(l.lotes || "").trim() ? "ok" : "erro", String(l.lotes || "").trim() ? "Lote do meio informado" : "Informe o lote do meio.");
  const r = calcular(p, cfg, l.leituras);
  add("resultado", r.erro ? "erro" : r.conferir ? "alerta" : "ok", r.erro || (r.conferir ? `Resultado ${r.texto}: confirme e justifique.` : `Resultado: ${r.texto}`));
  if (l.duplicata || p.familia === "ENDOTOXINA") {
    const d = duplicataDoLancamento(p, cfg, l);
    if (d) add("duplicata", d.parecer === "INACEITÁVEL" ? "alerta" : d.parecer === "LIMITE A DEFINIR" ? "pendente" : "ok",
      d.parecer === "INACEITÁVEL" ? `Duplicata inaceitável${d.rlog !== undefined ? ` (RLog ${formatar(d.rlog)})` : ""}: abre não conformidade.`
        : `Duplicata: ${d.parecer.toLowerCase()}${d.rlog !== undefined ? ` (RLog ${d.rlog.toFixed(3).replace(".", ",")})` : ""}`);
  }
  return it;
}
export const MIN_JUSTIFICATIVA = 10;
export function podeLancar(itens, justificativa = "") {
  if (itens.some((i) => i.nivel === "erro")) return false;
  if (itens.some((i) => i.nivel === "alerta")) return String(justificativa).trim().length >= MIN_JUSTIFICATIVA;
  return true;
}

/* ------------------------------------------------------------ fila "Amostras a analisar" */

const norm = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
export function cadernosDoParametroDaFicha(nome, matriz, catalogo = CATALOGO) {
  const n = norm(nome);
  if (!n) return [];
  return catalogo.filter((p) => p.matriz === matriz && (p.chaves || []).some((c) => n.includes(norm(c))));
}

// entradas: registros das Entradas de amostras; lancados: [{ amostra, parametroFicha }].
export function filaAmostras(entradas, lancados, { amostrasDe = amostrasDaEntrada, catalogo = CATALOGO } = {}) {
  const feito = new Set((lancados || []).filter((l) => l.parametroFicha).map((l) => `${l.amostra}|${norm(l.parametroFicha)}`));
  const out = [];
  for (const e of entradas || []) {
    if (e.cancelada || e.descartado || ["SIM", "NA"].includes(e.finalizadoMb)) continue;
    const matriz = (e.tipos || []).map(matrizDoTipo).find(Boolean);
    if (!matriz) continue;
    for (const a of amostrasDe(e)) {
      const params = (a.parametros || []).filter((x) => x.interno !== false);
      if (!(a.parametros || []).length) {
        out.push({ entradaId: e.id, os: e.os, recebidoEm: e.recebidoEm, matriz, amostra: a, pendentes: [], semParametros: true });
        continue;
      }
      const pendentes = params.map((x) => ({ nome: x.nome, cadernos: cadernosDoParametroDaFicha(x.nome, matriz, catalogo) }))
        .filter((x) => x.cadernos.length && !feito.has(`${a.numero}|${norm(x.nome)}`));
      if (pendentes.length) out.push({ entradaId: e.id, os: e.os, recebidoEm: e.recebidoEm, matriz, amostra: a, pendentes, semParametros: false });
    }
  }
  return out.sort((x, y) => String(x.recebidoEm || "").localeCompare(String(y.recebidoEm || "")));
}

/* ------------------------------------------------------------ painel */

export function resumoCadernos(catalogo, lancamentos) {
  const r = Object.fromEntries(catalogo.map((p) => [p.id, { total: 0, pendentes: 0, alertas: 0 }]));
  for (const l of lancamentos || []) {
    const x = r[l.parametro];
    if (!x) continue;
    x.total += 1;
    if (l.status === "AGUARDANDO_APROVACAO") x.pendentes += 1;
    if (l.temAlerta) x.alertas += 1;
  }
  return r;
}
export const titulo = (p, ano) => `${p.nome} · ${nomeMatriz(p.matriz)} · ${ano}`;
export const STATUS = {
  AGUARDANDO_APROVACAO: { rotulo: "Aguardando aprovação", classe: "bg-amber-100 text-amber-800" },
  APROVADO: { rotulo: "Aprovado", classe: "bg-emerald-100 text-emerald-800" },
};

/* ------------------------------------------------------------ cadernos de verificação
   As abas VERIFICAÇÃO das planilhas (precisão da duplicata). Cada lançamento com
   duplicata cai no caderno do seu tipo; nada é redigitado. */
export const VERIFICACOES = {
  UFC: { id: "UFC", nome: "Verificação UFC", formulario: "FM-LAB-029", quantitativa: true },
  NMP: { id: "NMP", nome: "Verificação NMP", formulario: "FM-LAB-029", quantitativa: true },
  PA: { id: "PA", nome: "Verificação P/A", formulario: "FM-LAB-030", quantitativa: false },
  ENDOTOXINA: { id: "ENDOTOXINA", nome: "Verificação Endotoxina", formulario: "FM-LAB-029", quantitativa: false },
};
export function tipoVerificacao(p) {
  if (!p) return null;
  if (p.familia === "UFC_FILTRACAO" || p.familia === "UFC_PLACAS") return "UFC";
  if (p.familia === "NMP") return "NMP";
  if (p.familia === "PA") return "PA";
  if (p.familia === "ENDOTOXINA") return "ENDOTOXINA";
  return null;
}
const log3 = (v) => (typeof v === "number" && v > 0 ? Math.round(Math.log10(v) * 1000) / 1000 : null);
// Uma linha do caderno de verificação: data, método, amostra, D1, D2, L1, L2, RLog, limite, parecer.
export function linhaVerificacao(l, p) {
  const v = l.verificacao || {};
  return {
    id: l.id, tipo: tipoVerificacao(p), matriz: p.matriz, parametro: p.id, metodo: p.nome,
    data: l.lidoEm, os: l.os, amostra: l.amostra,
    d1: v.d1 ?? null, d2: v.d2 ?? null, l1: log3(v.d1), l2: log3(v.d2),
    rlog: v.rlog ?? null, limite: v.limite ?? null, parecer: v.parecer || "—", alerta: !!v.alerta, motivo: v.motivo || null,
    analista: l.analistaNome || l.analista, aprovacao: l.status === "APROVADO" ? (l.aprovadoPorNome || l.aprovadoPor) : null,
    status: l.status, nc: l.ncCodigo || null,
  };
}
