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

import { amostrasDaEntrada, normalizarAmostra } from "./amostras.mjs";

import { conferirLotesCqa } from "./cqa-regras.mjs";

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
  UFC_DIRETA: "Contagem UFC direta × diluição",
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
// Por padrão o lançamento tem incubação, branco e controles (positivo e negativo);
// os cadernos que não têm essas colunas na planilha desligam aqui.
const P = (matriz, id, nome, familia, extra = {}) => ({
  id, matriz, nome, familia, chaves: [], documento: "", controles: true, incubacao: true, branco: true, provas: [], resultados: null, soma: false, confirmacao: null, ...extra,
});

// Provas e registros de confirmação que as planilhas têm em colunas próprias.
const PN = [["P", "Positivo"], ["N", "Negativo"]];
export const PROVAS_PADRAO = {
  suspeitas: { id: "suspeitas", rotulo: "Colônias suspeitas", opcoes: [["P", "Presença"], ["A", "Ausência"]] },
  tsi: { id: "tsi", rotulo: "TSI", opcoes: PN }, ureia: { id: "ureia", rotulo: "Ureia", opcoes: PN }, lisina: { id: "lisina", rotulo: "L-Lisina", opcoes: PN },
  galactosidase: { id: "galactosidase", rotulo: "β-Galactosidase", opcoes: PN }, indol: { id: "indol", rotulo: "Indol", opcoes: PN },
  aglutinacao: { id: "aglutinacao", rotulo: "Soro aglutinação H-O", opcoes: PN },
  hemolise: { id: "hemolise", rotulo: "Hemólise", opcoes: PN }, ramnose: { id: "ramnose", rotulo: "Ácido de ramnose", opcoes: PN }, xilose: { id: "xilose", rotulo: "Ácido de xilose", opcoes: PN },
  campSaureus: { id: "campSaureus", rotulo: "CAMP · S. aureus", opcoes: PN }, campRequi: { id: "campRequi", rotulo: "CAMP · R. equi", opcoes: PN },
  oxidase: { id: "oxidase", rotulo: "Oxidase", opcoes: PN }, fermentacao: { id: "fermentacao", rotulo: "Fermentação", opcoes: PN },
  catalase: { id: "catalase", rotulo: "Catalase", opcoes: PN }, gram: { id: "gram", rotulo: "Coloração de Gram", opcoes: PN },
  preAquecimento: { id: "preAquecimento", rotulo: "Temperatura de pré-aquecimento (°C)", numero: true },
  deteccao: { id: "deteccao", rotulo: "Detecção (P/A)", opcoes: [["P", "Presença"], ["A", "Ausência"]] },
};
const pv = (...ids) => ids.map((i) => PROVAS_PADRAO[i]);
const SALMONELLA = pv("suspeitas", "tsi", "ureia", "lisina", "galactosidase", "indol", "aglutinacao");
const SEM_CTL = { controles: false };

export const CATALOGO = [
  P("AGUA", "agua-colif-totais-pa", "Coliformes Totais P/A", "PA", { chaves: CT }),
  P("AGUA", "agua-colif-termo-pa", "Coliformes Termotolerantes P/A", "PA", { chaves: TT }),
  P("AGUA", "agua-ecoli-pa", "E. coli P/A", "PA", { chaves: EC }),
  P("AGUA", "agua-ctb", "Contagem Total de Bactérias", "UFC_PLACAS", { chaves: ["contagem total de bacterias", "bacterias heterotroficas", "contagem de heterotroficas", "contagem padrao em placas"], documento: "CDA-MB" }),
  P("AGUA", "agua-colif-totais-ufc", "Coliformes Totais UFC", "UFC_FILTRACAO", { chaves: CT, confirmacao: "atipicas" }),
  P("AGUA", "agua-colif-termo-ufc", "Coliformes Termotolerantes UFC", "UFC_FILTRACAO", { chaves: TT, confirmacao: "atipicas" }),
  P("AGUA", "agua-ecoli-ufc", "E. coli UFC", "UFC_FILTRACAO", { chaves: EC }),
  P("AGUA", "agua-pseudomonas-ufc", "Pseudomonas UFC", "UFC_FILTRACAO", { chaves: ["pseudomonas"], provas: pv("oxidase") }),
  P("AGUA", "agua-pseudomonas-pa", "Pseudomonas P/A", "PA", { chaves: ["pseudomonas"] }),
  P("AGUA", "agua-estreptococos", "Estreptococos fecais", "UFC_FILTRACAO", { chaves: ["estreptococos", "enterococos"], provas: pv("catalase", "gram") }),
  P("AGUA", "agua-esporos", "Esporos de bactérias aeróbias", "UFC_FILTRACAO", { chaves: ["esporos"], unidade: "UFC/mL", fator: 1 }),
  P("AGUA", "agua-clostridium", "Clostridium", "UFC_FILTRACAO", { chaves: ["clostridium", "clostridios"] }),
  P("AGUA", "agua-staphylococcus", "Staphylococcus", "UFC_PLACAS", { chaves: ["staphylococcus", "estafilococos"], confirmacao: "coagulase", ...SEM_CTL }),
  P("AGUA", "agua-salmonella", "Salmonella", "PA", { chaves: ["salmonella"], provas: SALMONELLA }),
  P("AGUA", "agua-colif-totais-nmp", "Coliformes Totais NMP", "NMP", { chaves: CT }),
  P("AGUA", "agua-colif-termo-nmp", "Coliformes Termotolerantes NMP", "NMP", { chaves: TT }),
  P("AGUA", "agua-ecoli-nmp", "E. coli NMP", "NMP", { chaves: EC }),
  P("AGUA", "agua-endotoxina", "Endotoxina bacteriana", "ENDOTOXINA", { chaves: ["endotoxina"] }),

  P("ALIMENTOS", "alim-colif-totais-pa", "Coliformes Totais P/A", "PA", { chaves: CT }),
  P("ALIMENTOS", "alim-colif-termo-pa", "Coliformes Termotolerantes P/A", "PA", { chaves: TT }),
  P("ALIMENTOS", "alim-colif-totais-ufc", "Coliformes Totais UFC", "UFC_DIRETA", { chaves: CT, ...SEM_CTL }),
  P("ALIMENTOS", "alim-termo-ecoli-ufc", "Termotolerantes e E. coli UFC", "UFC_DIRETA", { chaves: [...TT, ...EC], ...SEM_CTL,
    resultados: [{ id: "termo", rotulo: "Termotolerantes" }, { id: "ecoli", rotulo: "E. coli" }] }),
  P("ALIMENTOS", "alim-bacillus", "Bacillus cereus", "UFC_DIRETA", { chaves: ["bacillus"], provas: pv("hemolise"), ...SEM_CTL }),
  P("ALIMENTOS", "alim-mesofilos", "Mesófilos", "UFC_DIRETA", { chaves: ["mesofilos", "aerobios mesofilos"], ...SEM_CTL }),
  P("ALIMENTOS", "alim-staphylococcus", "Staphylococcus coagulase positiva", "UFC_PLACAS", { chaves: ["staphylococcus", "estafilococos"], confirmacao: "coagulase", ...SEM_CTL }),
  P("ALIMENTOS", "alim-bolores", "Bolores e leveduras", "UFC_PLACAS", { chaves: ["bolores", "leveduras"], ...SEM_CTL }),
  P("ALIMENTOS", "alim-salmonella", "Salmonella", "PA", { chaves: ["salmonella"], provas: SALMONELLA, ...SEM_CTL }),
  P("ALIMENTOS", "alim-listeria", "Listeria monocytogenes", "PA", { chaves: ["listeria"], provas: pv("suspeitas", "hemolise", "ramnose", "xilose", "campSaureus", "campRequi"), ...SEM_CTL }),
  P("ALIMENTOS", "alim-enterobacterias", "Enterobactérias", "UFC_DIRETA", { chaves: ["enterobacter"], provas: pv("oxidase", "fermentacao"), ...SEM_CTL }),
  P("ALIMENTOS", "alim-ecoli-ufc", "E. coli UFC", "UFC_PLACAS", { chaves: EC, ...SEM_CTL }),
  P("ALIMENTOS", "alim-ecoli-pa", "E. coli P/A", "PA", { chaves: EC, provas: pv("preAquecimento"), ...SEM_CTL }),
  P("ALIMENTOS", "alim-sujidades", "Sujidades", "PA", { chaves: ["sujidades", "materias estranhas"], ...SEM_CTL, incubacao: false, branco: false }),
  P("ALIMENTOS", "alim-acidofilas", "Bactérias acidófilas", "UFC_PLACAS", { chaves: ["acidofilas", "acidofilicas"], ...SEM_CTL, soma: true,
    resultados: [{ id: "s", rotulo: "S. thermophilus" }, { id: "l", rotulo: "Lactobacillus" }] }),
  P("ALIMENTOS", "alim-pseudomonas-ufc", "Pseudomonas UFC", "UFC_FILTRACAO", { chaves: ["pseudomonas"] }),
  P("ALIMENTOS", "alim-estreptococos", "Estreptococos fecais", "UFC_FILTRACAO", { chaves: ["estreptococos", "enterococos"], provas: pv("catalase", "gram"), ...SEM_CTL }),
  P("ALIMENTOS", "alim-clostridium", "Clostridium", "UFC_FILTRACAO", { chaves: ["clostridium", "clostridios"] }),
  P("ALIMENTOS", "alim-colif-totais-nmp", "Coliformes Totais NMP", "NMP", { chaves: CT, provas: pv("deteccao"), ...SEM_CTL }),
  P("ALIMENTOS", "alim-termo-ecoli-nmp", "Termotolerantes e E. coli NMP", "NMP", { chaves: [...TT, ...EC], ...SEM_CTL,
    resultados: [{ id: "termo", rotulo: "Termotolerantes" }, { id: "ecoli", rotulo: "E. coli" }] }),

  P("AR", "ar-ctb", "Contagem Total de Bactérias", "UFC_PLACAS", { chaves: ["contagem total de bacterias", "bacterias heterotroficas", "contagem de bacterias"], documento: "CDA-MB-003 Rev. 01" }),
  P("AR", "ar-bolores", "Bolores e leveduras", "UFC_FILTRACAO", { chaves: ["bolores", "leveduras", "fungos"], documento: "CDA-MBMA-001 Rev. 00", unidade: "UFC/placa", fator: 1, volumeFixo: 1, ...SEM_CTL }),
  P("AR", "ar-colif-totais", "Coliformes Totais", "UFC_FILTRACAO", { chaves: CT, documento: "CDA-MBMA-002 Rev. 00", unidade: "UFC/placa", fator: 1, volumeFixo: 1, ...SEM_CTL }),

  ...["TSA", "Ágar Sabouraud", "Ágar AMS", "Ágar CET", "Ágar MacConkey", "m-PAC Ágar", "Plate Count Ágar", "Ágar XLD", "Ágar VRBG"].map((nome) =>
    P("MEIOS", `meios-${nome.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`, nome, "MEIO", { documento: "FM-LAB-029", ...SEM_CTL, branco: false })),
];
export const parametroPorId = (id) => CATALOGO.find((p) => p.id === id) || null;

// Limites de RLog que as planilhas de 2026 usavam (a confirmar pela Qualidade).
// Critério de precisão da duplicata do ano, calculado na FM-LAB-028 rev.00 2026 (02/01/2026):
// 3,27 × média do RLog de 15 pares. Um critério por método, para todas as matrizes.
// (As planilhas de Alimentos e Ar ainda usavam 0,35 e 0,0647, de anos anteriores.)
export const CRITERIO_PRECISAO_2026 = { UFC: 0.1553, NMP: 0.0798, ENDOTOXINA: 0.0656 };

// POP-LAB-061 e POP-LAB-053 rev.02 (SMWW 9221): 5 tubos por série, 10 · 1,0 · 0,1 mL, NMP/100 mL.
export const TABELA_NMP_5_TUBOS = Object.freeze({ "0-0-0": "< 1,8", "0-0-1": "1,8", "0-1-0": "1,8", "0-1-1": "3,6", "0-2-0": "3,7", "0-2-1": "5,5", "0-3-0": "5,6", "1-0-0": "2,0", "1-0-1": "4,0", "1-0-2": "6,0", "1-1-0": "4,0", "1-1-1": "6,1", "1-1-2": "8,1", "1-2-0": "6,1", "1-2-1": "8,2", "1-3-0": "8,3", "1-3-1": "10", "1-4-0": "11", "2-0-0": "4,5", "2-0-1": "6,8", "2-0-2": "9,1", "2-1-0": "6,8", "2-1-1": "9,2", "2-1-2": "12", "2-2-0": "9,3", "2-2-1": "12", "2-2-2": "14", "2-3-0": "12", "2-3-1": "14", "2-4-0": "15", "3-0-0": "7,8", "3-0-1": "11", "3-0-2": "13", "3-1-0": "11", "3-1-1": "14", "3-1-2": "17", "3-2-0": "14", "3-2-1": "17", "3-2-2": "20", "3-3-0": "17", "3-3-1": "21", "3-3-2": "24", "3-4-0": "21", "3-4-1": "24", "3-5-0": "25", "4-0-0": "13", "4-0-1": "17", "4-0-2": "21", "4-0-3": "25", "4-1-0": "17", "4-1-1": "21", "4-1-2": "26", "4-1-3": "31", "4-2-0": "22", "4-2-1": "26", "4-2-2": "32", "4-2-3": "38", "4-3-0": "27", "4-3-1": "33", "4-3-2": "39", "4-4-0": "34", "4-4-1": "40", "4-4-2": "47", "4-5-0": "41", "4-5-1": "48", "5-0-0": "23", "5-0-1": "31", "5-0-2": "43", "5-0-3": "58", "5-1-0": "33", "5-1-1": "46", "5-1-2": "63", "5-1-3": "84", "5-2-0": "49", "5-2-1": "70", "5-2-2": "94", "5-2-3": "120", "5-2-4": "150", "5-3-0": "79", "5-3-1": "110", "5-3-2": "140", "5-3-3": "170", "5-3-4": "210", "5-4-0": "130", "5-4-1": "170", "5-4-2": "220", "5-4-3": "280", "5-4-4": "350", "5-4-5": "430", "5-5-0": "240", "5-5-1": "350", "5-5-2": "540", "5-5-3": "920", "5-5-4": "1600", "5-5-5": "> 1600" });

// Tempo mínimo entre incubação e leitura (nominal − tolerância do POP). Ausente = a definir.
const TEMPO_POP = {
  "agua-colif-totais-ufc": 22, "agua-colif-termo-ufc": 22, "agua-ecoli-ufc": 22, // POP-056, 052, 055: 24 ± 2 h
  "agua-esporos": 22, "agua-estreptococos": 22,                                  // POP-059, 060: 24 ± 2 h
  "agua-ctb": 48,                                                                // POP-058: 48 h
  "agua-colif-totais-pa": 45, "agua-colif-termo-pa": 45,                         // POP-057, 054: 48 ± 3 h
  "agua-endotoxina": 1,                                                          // POP-062: 1 h a 37 °C
  "alim-colif-totais-ufc": 22, "alim-termo-ecoli-ufc": 22,                       // POP-064: 24 ± 2 h
  "alim-mesofilos": 69,                                                          // POP-065: 72 ± 3 h
};
const unidadePadrao = (p) => p.unidade || (
  p.familia === "NMP" ? (p.matriz === "ALIMENTOS" ? "NMP/g" : "NMP/100 mL")
    : p.familia === "ENDOTOXINA" ? "EU/mL"
      : p.familia === "UFC_FILTRACAO" ? (p.matriz === "ALIMENTOS" ? "UFC/g" : "UFC/100 mL")
        : p.familia === "UFC_DIRETA" ? "UFC/g"
        : p.familia === "UFC_PLACAS" ? (p.matriz === "ALIMENTOS" ? "UFC/g" : p.matriz === "AR" ? "UFC" : "UFC/mL") : "");

// Versão 1 de cada parâmetro: o que a planilha de 2026 fazia (corrigido) + o que falta definir.
export function versaoInicial(p) {
  const aDefinir = [];
  const config = { unidade: unidadePadrao(p), lq: 1, tempoMinHoras: TEMPO_POP[p.id] ?? null, limiteRlog: null };
  if (config.tempoMinHoras === null) aDefinir.push("tempoMinHoras");
  if (!p.documento) aDefinir.push("documento");
  if (p.matriz === "AR") aDefinir.push("unidade");
  // Membrana filtrante na Água: até 200 colônias por placa (POP-052/055/056/059/060).
  if (p.familia === "UFC_FILTRACAO") { config.fator = p.fator ?? 100; if (p.volumeFixo) config.volumeFixo = p.volumeFixo; if (p.matriz === "AGUA") config.maxColonias = 200; }
  if (p.familia === "UFC_PLACAS") {
    config.volume = 1; config.diluicoes = [1, 0.1];
    if (p.id === "agua-ctb") { config.faixaMin = 30; config.faixaMax = 300; } // POP-058
    else { config.faixaMin = 10; config.faixaMax = 300; aDefinir.push("faixaMin", "faixaMax"); } // POP-LAB-004 não está na pasta
  }
  if (p.familia === "NMP") {
    if (p.matriz === "AGUA") { config.tabelaNmp = { ...TABELA_NMP_5_TUBOS }; config.nmpTubos = 5; config.nmpVolumeBase = 10; }
    else { config.tabelaNmp = null; config.nmpTubos = 3; config.nmpVolumeBase = 1; aDefinir.push("tabelaNmp"); } // POP-063 (ISO 4831): 3 tubos, 1 · 0,1 · 0,01 mL
  }
  if (p.familia === "ENDOTOXINA") { config.sensibilidade = 0.125; config.diluicoesLal = ["Direta", "1/2", "1/3"]; }
  // Fórmula do cálculo: a do caderno de análise validado (decisão da direção, 15/12/2026).
  if (variantesDa(p).length) {
    config.varianteCalculo = variantePadrao(p).id;
    config.justificativaCalculo = "Conta do caderno de análise validado (planilhas de 2026).";
  }
  const tipoLimite = p.familia === "NMP" ? "NMP" : p.familia === "ENDOTOXINA" ? "ENDOTOXINA" : p.familia.startsWith("UFC") ? "UFC" : null;
  if (tipoLimite) config.limiteRlog = CRITERIO_PRECISAO_2026[tipoLimite];
  return { numero: 1, vigenciaDesde: "2026-01-01", status: "VIGENTE", documento: p.documento, config, aDefinir, origem: "POPs rev.02 (09/01/2026) e FM-LAB-028 2026" };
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

/* ------------------------------------------------------------ variantes de cálculo
   Cada família tem as contas que o laboratório pode usar. A padrão é a do caderno de
   análise de 2026 (decisão da direção em 15/12/2026): o sistema calcula igual ao caderno
   validado, e a Qualidade troca pela aba Parâmetros, com aprovação e auditoria.
   NUNCA cadastrar fórmula em texto livre: cada variante é código com teste. */

// Trava da contagem total no CDA-MB-003: a partir daqui a planilha reporta "> 6500".
const TRAVA_CONTAGEM = 6500;

const med = (xs) => xs.reduce((s, c) => s + c, 0) / xs.length;
// Diluições do lançamento, da mais concentrada para a mais diluída.
const lerDiluicoes = (l) => (Array.isArray(l.diluicoes) ? l.diluicoes : [])
  .map((d) => ({ fator: num(d.fator), placas: (d.placas || []).map(num) }))
  .filter((d) => d.fator && d.placas.length)
  .sort((a, b) => b.fator - a.fator);
const arred = (v) => Math.round(v * 1e6) / 1e6;

// CDA-MB-003 Rev. 01: (((DT1+DT2)/2) + (((DL1+DL2)/2)*10)) / 2.
function contagemPlanilha(cfg, l) {
  const ds = lerDiluicoes(l);
  if (!ds.length || ds.some((d) => d.placas.some((c) => c === null || c < 0))) return erro("Informe as colônias de todas as placas.");
  const [d1, d2] = ds;
  const trava = cfg.travaContagem ?? TRAVA_CONTAGEM;
  if (d1.placas[0] >= trava) return { texto: `> ${formatar(trava)}`, maiorQue: true };
  const valor = arred((med(d1.placas) + (d2 ? med(d2.placas) * (d1.fator / d2.fator) : 0)) / 2);
  if (valor === 0) return { texto: lqTexto(cfg), menorQueLq: true };
  return { valor, texto: formatar(valor) };
}

// Bolores, acidófilas, E. coli em alimentos: soma ÷ ((n1 + 0,1·n2) × diluição), sem volume.
function placasPonderadaPlanilha(cfg, l) {
  const ds = lerDiluicoes(l);
  if (!ds.length || ds.some((d) => d.placas.some((c) => c === null || c < 0))) return erro("Informe as colônias de todas as placas.");
  const [d1, d2] = ds;
  const soma = ds.flatMap((d) => d.placas).reduce((s, c) => s + c, 0);
  if (soma === 0) return { texto: lqTexto(cfg), menorQueLq: true };
  const divisor = (d1.placas.length + 0.1 * (d2 ? d2.placas.length : 0)) * d1.fator;
  if (!divisor) return erro("Informe a diluição.");
  const valor = arred(soma / divisor);
  return { valor, texto: formatar(valor) };
}

// Membrana filtrante: (colônias + atípicas confirmadas) ÷ volume × fator.
// `teto` liga o máximo de colônias do POP-LAB-056; a planilha de 2026 não tem teto.
function membrana(cfg, l, { teto, p }) {
  const c = num(l.colonias), v = cfg.volumeFixo ?? num(l.volume);
  if (c === null || c < 0) return erro("Informe o nº de colônias.");
  if (!v || v <= 0) return erro("Informe o volume (mL).");
  let atip = 0;
  if (p?.confirmacao === "atipicas" && num(l.atipicasPresuntivas)) {
    const conf = num(l.atipicasConfirmadas), aConf = num(l.atipicasAConfirmar), pres = num(l.atipicasPresuntivas);
    if (conf === null || !aConf || aConf <= 0 || conf > aConf) return erro("Atípicas: informe confirmadas e a confirmar (confirmadas ≤ a confirmar).");
    atip = (conf / aConf) * pres;
  }
  if (c + atip === 0) return { texto: lqTexto(cfg), menorQueLq: true };
  if (teto && cfg.maxColonias && c > cfg.maxColonias) {
    const est = arred((cfg.maxColonias / v) * (cfg.fator ?? 100));
    return { valor: est, texto: `> ${formatar(est)}`, maiorQue: true, estimado: true };
  }
  const valor = arred(((c + atip) / v) * (cfg.fator ?? 100));
  return { valor, texto: formatar(valor) };
}

function diretaPlanilha(cfg, l) {
  const c = num(l.colonias), d = num(l.diluicao) ?? 1;
  if (c === null || c < 0) return erro("Informe a contagem.");
  if (!d || d <= 0) return erro("Informe a diluição.");
  if (c === 0) return { texto: lqTexto(cfg), menorQueLq: true };
  const valor = arred(c / d);
  return { valor, texto: formatar(valor) };
}

function nmpTabela(cfg, l) {
  const s = Array.isArray(l.series) ? l.series.map(num) : [];
  if (s.length !== 3 || s.some((x) => x === null || x < 0)) return erro("Informe os tubos positivos das 3 séries.");
  const tubos = cfg.nmpTubos ?? 5;
  if (s.some((x) => x > tubos)) return erro(`Cada série tem ${tubos} tubos: o nº de positivos vai de 0 a ${tubos}.`);
  if (!cfg.tabelaNmp || !Object.keys(cfg.tabelaNmp).length) return erro("Tabela NMP ainda não cadastrada neste parâmetro (Cadastro › tabela NMP).");
  const chave = s.join("-");
  const t = cfg.tabelaNmp[chave];
  if (t === undefined || t === null || t === "") return erro(`A combinação ${chave} não existe na tabela NMP cadastrada.`);
  const dil = num(l.diluicao) ?? cfg.nmpVolumeBase ?? 10;
  if (dil <= 0) return erro("Informe a diluição inicial.");
  const fator = (cfg.nmpVolumeBase ?? 10) / dil;
  const bruto = String(t).trim();
  const texto = fator === 1 ? bruto : bruto.replace(/\d+(?:[.,]\d+)?/, (m) => formatar(num(m) * fator));
  const valor = num(texto.replace(/^[<>]\s*/, ""));
  return { valor: /^[<>]/.test(texto) ? undefined : valor ?? undefined, texto, menorQueLq: texto.startsWith("<"), maiorQue: texto.startsWith(">"), combinacao: chave };
}

/* Memória de cálculo: a mesma conta com os números do lançamento, para o analista e o
   auditor verem de onde veio o resultado. Vazia quando não há conta a mostrar
   (erro, < LQ, acima da trava) — nunca mostra Infinity nem NaN. */
const f = (v) => formatar(v);
const somaDe = (xs) => xs.join(" + ");
const memContagem = (cfg, l) => {
  const r = contagemPlanilha(cfg, l);
  if (!r.valor) return "";
  const [d1, d2] = lerDiluicoes(l);
  const parte1 = `(${somaDe(d1.placas)}) ÷ ${d1.placas.length}`;
  const parte2 = d2 ? ` + ((${somaDe(d2.placas)}) ÷ ${d2.placas.length}) × ${f(d1.fator / d2.fator)}` : "";
  return `(${parte1}${parte2}) ÷ 2 = ${r.texto}`;
};
const memPonderada = (cfg, l) => {
  const r = placasPonderadaPlanilha(cfg, l);
  if (!r.valor) return "";
  const [d1, d2] = lerDiluicoes(l);
  const n2 = d2 ? d2.placas.length : 0;
  return `(${somaDe(ds2(l))}) ÷ ((${d1.placas.length} + 0,1 × ${n2}) × ${f(d1.fator)}) = ${r.texto}`;
};
const ds2 = (l) => lerDiluicoes(l).flatMap((d) => d.placas);
const memMembrana = (teto) => (cfg, l, p) => {
  const r = membrana(cfg, l, { teto, p });
  if (!r.valor || r.maiorQue) return "";
  const v = cfg.volumeFixo ?? num(l.volume);
  const atip = p?.confirmacao === "atipicas" && num(l.atipicasPresuntivas) ? ` + (${num(l.atipicasConfirmadas)} ÷ ${num(l.atipicasAConfirmar)}) × ${num(l.atipicasPresuntivas)}` : "";
  return `(${num(l.colonias)}${atip} ÷ ${f(v)}) × ${f(cfg.fator ?? 100)} = ${r.texto}`;
};
const memDireta = (cfg, l) => {
  const r = diretaPlanilha(cfg, l);
  return r.valor ? `${num(l.colonias)} ÷ ${f(num(l.diluicao) ?? 1)} = ${r.texto}` : "";
};
const memIso = (cfg, l) => {
  const r = placas(cfg, l);
  if (!r.conta) return "";
  const { soma, v, n1, n2, d } = r.conta;
  return `${soma} ÷ (${f(v)} × (${n1} + 0,1 × ${n2}) × ${f(d)}) = ${r.texto}`;
};
const memCoagulase = (cfg, l) => {
  const r = coagulase(cfg, l);
  if (!r.conta) return "";
  const { conf, v, d } = r.conta;
  return `${f(conf)} ÷ (${f(v)} × ${f(d)}) = ${r.texto}`;
};
const memNmp = (cfg, l) => {
  const r = nmpTabela(cfg, l);
  return r.combinacao ? `combinação ${r.combinacao} na tabela NMP → ${r.texto}` : "";
};

// A conta do lançamento, pela variante que o parâmetro usa. "" quando não há o que mostrar.
export function memoriaCalculo(p, cfg = {}, l = {}) {
  const v = varianteDe(p, cfg);
  if (!v || (cfg.varianteCalculo && !variantesDa(p).some((x) => x.id === cfg.varianteCalculo))) return "";
  try { return v.memoria(cfg, l, p) || ""; } catch { return ""; }
}

// A conta do lançamento inteiro. Em caderno com dois resultados (termotolerantes e E. coli,
// acidófilas), mostra uma conta por resultado — nunca só a primeira ao lado de um total.
export function memoriaCalculoTudo(p, cfg = {}, l = {}) {
  if (!p?.resultados) return memoriaCalculo(p, cfg, l.leituras);
  const partes = p.resultados.map((x, i) => {
    const m = memoriaCalculo(p, cfg, i === 0 ? l.leituras : l.leiturasExtras?.[x.id]);
    return m ? `${x.rotulo}: ${m}` : "";
  }).filter(Boolean);
  if (!partes.length) return "";
  const tudo = calcularTudo(p, cfg, l);
  return p.soma && !tudo.erro ? `${partes.join(" · ")} · ${tudo.texto}` : partes.join(" · ");
}

// Campo de texto opcional: ausente, nulo e em branco são a mesma coisa.
export const igualOpcional = (a, b) => (a ?? "") === (b ?? "");

const DIL2 = [{ fator: 1, placas: [2450, 2453] }, { fator: 0.1, placas: [249, 242] }];
export const VARIANTES = {
  UFC_PLACAS: [
    { id: "planilha2026", nome: "Planilha 2026 · contagem total", padrao: true, origem: "CDA-MB-003 Rev. 01",
      formula: "((DT1 + DT2) ÷ 2 + ((DL1 + DL2) ÷ 2) × 10) ÷ 2",
      variaveis: ["DT1, DT2 = duplicata da diluição direta", "DL1, DL2 = duplicata da diluição seguinte", `Trava: DT1 ≥ ${TRAVA_CONTAGEM} → "> ${TRAVA_CONTAGEM}"`, "Resultado zero → < LQ"],
      exemplo: { volume: 1, diluicoes: DIL2 }, calc: contagemPlanilha, memoria: memContagem },
    { id: "placasPonderada", nome: "Planilha 2026 · placas ponderadas", origem: "CDA-MBA-004 / CDA-MBA-011",
      formula: "soma das placas ÷ ((n₁ + 0,1 × n₂) × diluição)",
      variaveis: ["soma = todas as colônias contadas nas duas diluições", "n₁, n₂ = nº de placas de cada diluição", "diluição = fator da 1ª diluição"],
      exemplo: { diluicoes: [{ fator: 0.1, placas: [194, 194] }, { fator: 0.01, placas: [0, 0] }] }, calc: placasPonderadaPlanilha, memoria: memPonderada },
    { id: "iso7218", nome: "ISO 7218 · média ponderada com faixa contável", origem: "ISO 7218 / POP-LAB-056",
      formula: "ΣC ÷ (V × (n₁ + 0,1 × n₂) × d)",
      variaveis: ["ΣC = colônias das placas dentro da faixa contável", "V = volume inoculado (mL)", "d = fator da 1ª diluição contável", "Nenhuma placa na faixa mínima → resultado estimado"],
      exemplo: { volume: 1, diluicoes: [{ fator: 1, placas: [150, 160] }, { fator: 0.1, placas: [16, 14] }] }, calc: (cfg, l) => placas(cfg, l), memoria: memIso },
    { id: "coagulase", nome: "Planilha 2026 · Staphylococcus coagulase +", origem: "CDA-MBA-007 Rev. 00",
      formula: "confirmadas ÷ (volume × diluição), confirmadas = (típ. pos ÷ típ. testadas) × típ. placa + (atíp. pos ÷ atíp. testadas) × atíp. placa",
      variaveis: ["típ./atíp. placa = colônias contadas na placa", "típ./atíp. testadas = colônias levadas à coagulase", "típ./atíp. pos = colônias com coagulase positiva"],
      exemplo: { tipicasPlaca: 20, tipicasTestadas: 5, tipicasPositivas: 4, volume: 1, diluicao: 1 }, calc: (cfg, l) => coagulase(cfg, l), memoria: memCoagulase },
  ],
  UFC_FILTRACAO: [
    { id: "planilha2026", nome: "Planilha 2026 · membrana filtrante", padrao: true, origem: "CDA-MB-007 / CDA-MB-015",
      formula: "(colônias ÷ volume filtrado) × fator",
      variaveis: ["colônias = contagem na membrana, mais as atípicas confirmadas", "volume filtrado em mL", "fator = 100 para UFC/100 mL; 1 quando o resultado é por mL ou por placa", "Sem teto de colônias: a planilha de 2026 não trava a contagem"],
      exemplo: { colonias: 12, volume: 100 }, calc: (cfg, l, p) => membrana(cfg, l, { teto: false, p }), memoria: memMembrana(false) },
    { id: "pop056", nome: "POP-LAB-056 · membrana com máximo de colônias", origem: "POP-LAB-052/055/056/059/060",
      formula: "(colônias ÷ volume filtrado) × fator, limitado ao máximo de colônias",
      variaveis: ["Acima do máximo cadastrado o resultado sai como \"> valor\" e estimado"],
      exemplo: { colonias: 250, volume: 100 }, calc: (cfg, l, p) => membrana(cfg, l, { teto: true, p }), memoria: memMembrana(true) },
  ],
  UFC_DIRETA: [
    { id: "planilha2026", nome: "Planilha 2026 · contagem direta", padrao: true, origem: "CDA-MBA-001 / CDA-MBA-002",
      formula: "colônias ÷ diluição",
      variaveis: ["colônias = contagem da placa", "diluição = fator da diluição semeada"],
      exemplo: { colonias: 48, diluicao: 0.1 }, calc: diretaPlanilha, memoria: memDireta },
  ],
  NMP: [
    { id: "tabelaCadastrada", nome: "Tabela NMP do POP cadastrada", padrao: true, origem: "POP-LAB-061 / POP-LAB-053 Rev. 02",
      formula: "valor da tabela para a combinação de tubos positivos, escalado pela diluição inicial",
      variaveis: ["3 séries de tubos positivos", "A planilha de 2026 não calcula: o valor era digitado à mão, e a mesma combinação aparece com valores diferentes"],
      exemplo: { series: [5, 5, 2], diluicao: 10 }, calc: nmpTabela, memoria: memNmp },
  ],
};

// Variante padrão de cada parâmetro: a conta que o caderno dele usava em 2026.
const PADRAO_DO_PARAMETRO = {
  "alim-bolores": "placasPonderada", "alim-acidofilas": "placasPonderada", "alim-ecoli-ufc": "placasPonderada",
};
export const variantesDa = (p) => VARIANTES[p?.familia] || [];
export function variantePadrao(p) {
  const lista = variantesDa(p);
  const id = p?.confirmacao === "coagulase" ? "coagulase" : PADRAO_DO_PARAMETRO[p?.id];
  return lista.find((v) => v.id === id) || lista.find((v) => v.padrao) || lista[0] || null;
}
export function varianteDe(p, cfg = {}) {
  const lista = variantesDa(p);
  return lista.find((v) => v.id === cfg?.varianteCalculo) || variantePadrao(p);
}

export function calcular(p, cfg, l = {}) {
  const variantes = variantesDa(p);
  if (variantes.length) {
    const escolhida = cfg?.varianteCalculo;
    if (escolhida && !variantes.some((v) => v.id === escolhida)) {
      return erro(`A fórmula do cálculo "${escolhida}" não existe neste parâmetro. A Qualidade precisa cadastrar de novo.`);
    }
    const v = varianteDe(p, cfg);
    return v ? v.calc(cfg, l, p) : erro("Nenhuma fórmula de cálculo cadastrada neste parâmetro.");
  }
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
    case "ENDOTOXINA": {
      const ds = Array.isArray(l.diluicoes) ? l.diluicoes : [];
      if (!ds.length || ds.some((d) => !["N", "P"].includes(d.d1) || !["N", "P"].includes(d.d2))) return erro("Marque N ou P em todas as diluições (amostra e duplicata).");
      return resultadoEndotoxina(ds.map((d) => d.d1), cfg.sensibilidade ?? 0.125);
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
  return { valor, texto: formatar(valor), estimado: false, conta: { soma, v, n1, n2, d: p1.fator } };
}

// Staphylococcus: colônias confirmadas = (típicas positivas ÷ típicas testadas) × típicas na placa
// + (atípicas positivas ÷ atípicas testadas) × atípicas na placa; resultado = confirmadas ÷ (volume × diluição).
function coagulase(cfg, l) {
  const tp = num(l.tipicasPlaca) ?? 0, ap = num(l.atipicasPlaca) ?? 0;
  const tt = num(l.tipicasTestadas), tpos = num(l.tipicasPositivas), at = num(l.atipicasTestadas), apos = num(l.atipicasPositivas);
  const v = num(l.volume) ?? cfg.volume ?? 1, d = num(l.diluicao) ?? 1;
  if ((num(l.tipicasPlaca) === null && num(l.atipicasPlaca) === null) || tp < 0 || ap < 0) return erro("Informe as colônias típicas e atípicas na placa.");
  if (tp > 0 && (!tt || tpos === null || tpos > tt)) return erro("Típicas: informe testadas e positivas na coagulase (positivas ≤ testadas).");
  if (ap > 0 && (!at || apos === null || apos > at)) return erro("Atípicas: informe testadas e positivas na coagulase (positivas ≤ testadas).");
  if (!v || v <= 0 || !d || d <= 0) return erro("Informe volume e diluição.");
  const conf = (tp ? (tpos / tt) * tp : 0) + (ap ? (apos / at) * ap : 0);
  if (conf === 0) return { texto: lqTexto(cfg), menorQueLq: true };
  const valor = Math.round((conf / (v * d)) * 1e6) / 1e6;
  return { valor, texto: formatar(valor), conta: { conf, v, d } };
}

// Resultado do lançamento inteiro: um resultado, dois (Termotolerantes e E. coli) ou a soma (acidófilas).
export function calcularTudo(p, cfg, l = {}) {
  const principal = calcular(p, cfg, l.leituras);
  if (!p.resultados) return principal;
  const partes = p.resultados.map((x, i) => ({ id: x.id, rotulo: x.rotulo, ...(i === 0 ? principal : calcular(p, cfg, l.leiturasExtras?.[x.id])) }));
  const falha = partes.find((x) => x.erro);
  if (falha) return { erro: `${falha.rotulo}: ${falha.erro}`, partes };
  if (p.soma) {
    const total = partes.reduce((sm, x) => sm + (x.valor || 0), 0);
    const texto = total === 0 ? lqTexto(cfg) : formatar(total);
    return { valor: total || undefined, texto: `Total: ${texto}`, menorQueLq: total === 0, partes: partes.map(({ id, rotulo, texto: t, valor }) => ({ id, rotulo, texto: t, valor })) };
  }
  return { ...principal, texto: partes.map((x) => `${x.rotulo}: ${x.texto}`).join(" · "), partes: partes.map(({ id, rotulo, texto: t, valor }) => ({ id, rotulo, texto: t, valor })) };
}

// POP-LAB-062 rev.03, 8.10: lê Direta (λ), depois 1/2 (2λ), depois 1/3 (3λ).
// Direta N → < λ · 1/2 N → < 2λ · 1/3 N → > 2λ · 1/3 P → > 3λ. "valor" é o número usado no RLog
// da duplicata (como a FM-LAB-028 faz: 0,125; 0,25…).
export function resultadoEndotoxina(gel, lambda = 0.125) {
  const [a, b, c] = gel;
  const f = (v) => v.toLocaleString("pt-BR", { maximumFractionDigits: 3, useGrouping: false });
  const r = (op, mult, extra = {}) => ({ texto: `${op} ${f(lambda * mult)}`, valorRlog: lambda * mult, ...extra });
  if (a !== "P") return r("<", 1, { menorQueLq: true });
  if (b !== "P") return r("<", 2);
  if (c !== "P") return r(">", 2, { maiorQue: true });
  return r(">", 3, { maiorQue: true });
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
    const lam = cfg?.sensibilidade ?? 0.125;
    return avaliarDuplicata({ d1: resultadoEndotoxina(ds.map((d) => d.d1), lam).valorRlog, d2: resultadoEndotoxina(ds.map((d) => d.d2), lam).valorRlog, limite: cfg?.limiteRlog });
  }
  if (!lanc?.duplicata) return null;
  if (p.familia === "UFC_PLACAS" && p.confirmacao !== "coagulase") {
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
// ctx.lotesCqa: lotes do CQA (preparo de meios); quando vem, cada lote citado é conferido lá.
export function conferir(p, cfg, l, ano, ctx = {}) {
  const it = [];
  const add = (id, nivel, texto) => it.push({ id, nivel, texto });
  add("os", l.os ? "ok" : "erro", l.os ? `OS ${l.os}` : "Escolha a OS.");
  add("amostra", l.amostra ? "ok" : "erro", l.amostra ? `Amostra ${l.amostra}` : "Escolha a amostra.");
  if (p.incubacao === false) {
    // Sem incubação (ex.: Sujidades): só a leitura, dentro do ano do caderno.
    const ok = DATA.test(l.lidoEm || "");
    const fora = ok && Number(l.lidoEm.slice(0, 4)) !== Number(ano);
    add("datas", !ok || fora ? "erro" : "ok", !ok ? "Informe data e hora da leitura." : fora ? `A leitura precisa estar dentro do caderno ${ano}.` : `Leitura dentro do caderno ${ano}`);
  }
  const datasOk = DATA.test(l.incubadoEm || "") && DATA.test(l.lidoEm || "");
  if (p.incubacao === false) { /* já conferido acima */ } else if (!datasOk) add("datas", "erro", "Informe data e hora da incubação e da leitura.");
  else {
    const fora = [l.incubadoEm, l.lidoEm].some((d) => Number(d.slice(0, 4)) !== Number(ano));
    add("datas", fora ? "erro" : "ok", fora ? `As datas precisam estar dentro do caderno ${ano}.` : `Datas dentro do caderno ${ano}`);
    const h = horas(l.incubadoEm, l.lidoEm);
    add("leitura", h > 0 ? "ok" : "erro", h > 0 ? "Leitura depois da incubação" : "A leitura está antes (ou na mesma hora) da incubação.");
    if (cfg.tempoMinHoras === null || cfg.tempoMinHoras === undefined) add("tempo", "pendente", "Tempo mínimo de incubação ainda a definir no cadastro.");
    else add("tempo", h >= cfg.tempoMinHoras ? "ok" : "erro", h >= cfg.tempoMinHoras ? `Incubação de ${formatar(h)} h (mínimo ${cfg.tempoMinHoras} h)` : `Incubação de ${formatar(h)} h, abaixo do mínimo de ${cfg.tempoMinHoras} h.`);
  }
  if (p.branco !== false && p.familia !== "MEIO") {
    if (!["A", "P"].includes(l.branco)) add("branco", "erro", "Informe o resultado do branco.");
    else add("branco", l.branco === "A" ? "ok" : "alerta", l.branco === "A" ? "Branco sem crescimento" : "Branco com crescimento: justifique.");
  }
  if (p.controles !== false && p.familia !== "MEIO") {
    const cp = l.controlePositivo, cn = l.controleNegativo;
    if (!["POSITIVO", "NEGATIVO"].includes(cp) || !["POSITIVO", "NEGATIVO"].includes(cn)) add("controles", "erro", "Informe os controles positivo e negativo.");
    else {
      const ok = cp === "POSITIVO" && cn === "NEGATIVO";
      add("controles", ok ? "ok" : "alerta", ok ? "Controles positivo e negativo conformes" : "Controle fora do esperado: justifique.");
    }
  }
  if (p.id !== "alim-sujidades") add("lotes", String(l.lotes || "").trim() ? "ok" : "erro", String(l.lotes || "").trim() ? "Lote do meio informado" : "Informe o lote do meio.");
  if (Array.isArray(ctx.lotesCqa) && String(l.lotes || "").trim()) {
    for (const x of conferirLotesCqa(l.lotes, ctx.lotesCqa, l.incubadoEm || l.lidoEm)) add(`lote:${x.codigo}`, x.nivel, x.texto);
  }
  const r = calcularTudo(p, cfg, l);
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
/* ---- vínculo dos lançamentos importados com as amostras das Entradas ----
   Os lançamentos vindos das planilhas de 2026 têm só o número da amostra. Aqui o número
   é casado com as Entradas pelo `numero` que normalizarAmostra devolve ("00005372/2026"
   → "5372/2026"). Número que aparece em duas entradas ativas NÃO é vinculado: vincular
   à entrada errada é pior do que não vincular. */
const chaveAmostraNum = (v) => normalizarAmostra(v)?.numero ?? null;

// número da amostra → entrada; null marca número ambíguo (em duas ou mais entradas).
export function indiceAmostras(entradas, { amostrasDe = amostrasDaEntrada } = {}) {
  const i = new Map();
  for (const e of entradas || []) {
    if (e.cancelada || e.descartado || !e.id) continue;  // sem id não há vínculo a gravar
    for (const a of amostrasDe(e)) {
      const chave = chaveAmostraNum(a.numero);
      if (!chave) continue;
      if (i.get(chave)?.entradaId === e.id) continue;     // repetido na mesma entrada: não é ambiguidade
      if (i.has(chave)) { i.set(chave, null); continue; }  // ambíguo, e continua ambíguo
      i.set(chave, { entradaId: e.id, os: e.os || "", codigo: a.codigo || normalizarAmostra(a.numero)?.codigo || "" });
    }
  }
  return i;
}

// O que gravar num lançamento. Só preenche campo vazio; nunca sobrescreve.
export function vinculoDoLancamento(l, indice) {
  if (l?.entradaId) return { acao: "jaVinculado" };
  const chave = chaveAmostraNum(l?.amostra);
  if (!chave || !indice.has(chave)) return { acao: "semEntrada" };
  const e = indice.get(chave);
  if (!e) return { acao: "ambiguo" };
  const campos = { entradaId: e.entradaId };
  if (!l.os && e.os) campos.os = e.os;
  if (!l.codigoAmostra && e.codigo) campos.codigoAmostra = e.codigo;
  return { acao: "vincular", campos };
}

export function filaAmostras(entradas, lancados, { amostrasDe = amostrasDaEntrada, catalogo = CATALOGO, mostrarLancadas = false } = {}) {
  const feito = new Set((lancados || []).filter((l) => l.parametroFicha).map((l) => `${l.amostra}|${norm(l.parametroFicha)}`));
  // Amostra SEM ficha: o sistema não sabe quantos ensaios foram pedidos, então ela sai da
  // fila assim que tem qualquer lançamento (decisão da direção, 15/12/2026). O botão
  // "ver as já lançadas" traz de volta, com os cadernos que ela já tem.
  const porAmostra = new Map();
  for (const l of lancados || []) {
    const chave = chaveAmostraNum(l.amostra);
    if (!chave || !l.parametro) continue;
    if (!porAmostra.has(chave)) porAmostra.set(chave, new Set());
    porAmostra.get(chave).add(l.parametro);
  }
  const out = [];
  for (const e of entradas || []) {
    if (e.cancelada || e.descartado || ["SIM", "NA"].includes(e.finalizadoMb)) continue;
    const matriz = (e.tipos || []).map(matrizDoTipo).find(Boolean);
    if (!matriz) continue;
    for (const a of amostrasDe(e)) {
      const params = (a.parametros || []).filter((x) => x.interno !== false);
      if (!(a.parametros || []).length) {
        const lancadas = porAmostra.get(chaveAmostraNum(a.numero));
        if (lancadas?.size && !mostrarLancadas) continue;
        out.push({ entradaId: e.id, os: e.os, recebidoEm: e.recebidoEm, matriz, amostra: a, pendentes: [], semParametros: true,
          cadernosLancados: [...(lancadas || [])].sort() });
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
  ENDOTOXINA: { id: "ENDOTOXINA", nome: "Verificação Endotoxina", formulario: "FM-LAB-029", quantitativa: true },
};
export function tipoVerificacao(p) {
  if (!p) return null;
  if (p.familia === "UFC_FILTRACAO" || p.familia === "UFC_PLACAS" || p.familia === "UFC_DIRETA") return "UFC";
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
    observacao: l.observacao || null, analista: l.analistaNome || l.analista, aprovacao: l.status === "APROVADO" ? (l.aprovadoPorNome || l.aprovadoPor) : null,
    status: l.status, nc: l.ncCodigo || null,
  };
}

/* ------------------------------------------------------------ importação das planilhas 2026
   Os cadernos de 2026 foram escritos em planilha. O resultado importado é SEMPRE o que a
   planilha calculou; o cálculo do sistema entra só como conferência, e a diferença fica
   registrada em `pendencias` para a Qualidade revisar. Nada é recalculado por cima. */
const cortaMb = (v, n = 300) => String(v ?? "").trim().slice(0, n);
const dataHoraMb = (v) => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(String(v ?? "")) ? String(v).slice(0, 16) : "");
const listaMb = (v, n, max = 300) => (Array.isArray(v) ? v.slice(0, n).map((x) => cortaMb(x, max)).filter(Boolean) : []);

export function limparLancamentoImportado(r = {}) {
  const p = parametroPorId(r.parametro);
  if (!p || !/^mbl-imp-[0-9a-f]{12}$/.test(String(r.id || ""))) return null;
  const res = r.resultado && typeof r.resultado === "object" ? r.resultado : {};
  return {
    id: r.id, parametro: p.id, matriz: p.matriz, ano: 2026, numero: Number(r.numero) || null,
    amostra: cortaMb(r.amostra, 40), os: cortaMb(r.os, 40), entradaId: cortaMb(r.entradaId, 80),
    incubadoEm: dataHoraMb(r.incubadoEm), lidoEm: dataHoraMb(r.lidoEm),
    leituras: r.leituras && typeof r.leituras === "object" ? r.leituras : {},
    leiturasPlanilha: r.leiturasPlanilha && typeof r.leiturasPlanilha === "object" ? r.leiturasPlanilha : {},
    provas: Object.fromEntries(Object.entries(r.provas || {}).slice(0, 30).map(([k, v]) => [cortaMb(k, 40), cortaMb(v, 40)])),
    resultado: { texto: cortaMb(res.texto, 120), valor: Number.isFinite(res.valor) ? res.valor : undefined, menorQueLq: !!res.menorQueLq, origem: "planilha" },
    resultadoSistema: res.texto !== undefined && r.resultadoSistema ? cortaMb(r.resultadoSistema, 120) : null,
    branco: ["A", "P"].includes(r.branco) ? r.branco : "",
    controlePositivo: ["POSITIVO", "NEGATIVO"].includes(r.controlePositivo) ? r.controlePositivo : "",
    controleNegativo: ["POSITIVO", "NEGATIVO"].includes(r.controleNegativo) ? r.controleNegativo : "",
    cepas: cortaMb(r.cepas), lotes: cortaMb(r.lotes), equipamentos: listaMb(r.equipamentos, 20, 40),
    vidrarias: cortaMb(r.vidrarias, 120), observacao: cortaMb(r.observacao, 600),
    analistaNome: cortaMb(r.analistaNome, 80), aprovadoPorNome: cortaMb(r.aprovadoPorNome, 80),
    status: r.aprovadoPorNome ? "APROVADO" : "AGUARDANDO_APROVACAO",
    pendencias: listaMb(r.pendencias, 20), temAlerta: (r.pendencias || []).length > 0,
    origem: "IMPORTADO_PLANILHA", arquivo: cortaMb(r.arquivo, 120), aba: cortaMb(r.aba, 60), linha: Number(r.linha) || null,
    analista: "importacao", aprovadoPor: r.aprovadoPorNome ? "planilha" : null, conferencia: [], revisao: 0, revisoes: [],
  };
}

// Linha de uma aba VERIFICAÇÃO (FM-LAB-029/030) como veio da planilha: D1, D2, RLog e parecer
// são os da planilha. Não tem lançamento no sistema por trás, então fica como registro próprio.
export function limparVerificacaoImportada(r = {}) {
  if (!/^mbv-imp-[0-9a-f]{12}$/.test(String(r.id || "")) || !VERIFICACOES[r.tipo] || !MATRIZES.some((m) => m.id === r.matriz)) return null;
  const n = (v) => (Number.isFinite(Number(v)) && String(v).trim() !== "" ? Number(v) : null);
  return {
    id: r.id, ano: 2026, tipo: r.tipo, matriz: r.matriz, parametro: null, metodo: cortaMb(r.metodo, 120),
    data: /^\d{4}-\d{2}-\d{2}/.test(String(r.data || "")) ? String(r.data).slice(0, 10) : "",
    os: "", amostra: cortaMb(r.amostra, 60),
    d1: typeof r.d1 === "number" ? r.d1 : cortaMb(r.d1, 40), d2: typeof r.d2 === "number" ? r.d2 : cortaMb(r.d2, 40),
    l1: n(r.l1), l2: n(r.l2), rlog: n(r.rlog), limite: n(r.limite),
    parecer: cortaMb(r.parecer, 30) || "—", alerta: false, motivo: null,
    observacao: cortaMb(r.observacao, 300) || null, analista: cortaMb(r.analista, 80), aprovacao: cortaMb(r.aprovacao, 80) || null,
    status: r.aprovacao ? "APROVADO" : "AGUARDANDO_APROVACAO", nc: null,
    origem: "IMPORTADO_PLANILHA", arquivo: cortaMb(r.arquivo, 120), aba: cortaMb(r.aba, 60), linha: Number(r.linha) || null,
  };
}

/* ------------------------------------------------------------ carta controle de precisão
   FM-LAB-028: o critério do ano é 3,27 × média do RLog dos primeiros N pares (N = 15 na planilha).
   O sistema calcula sozinho a partir das duplicatas do caderno; a Qualidade aprova o valor. */
export const PARES_CRITERIO = 15;
export const FATOR_CRITERIO = 3.27;

// Só entram pares com contagem nos dois lados: duplicata com os dois resultados abaixo do LQ
// não mede precisão (a planilha também escolhia pares com contagem).
const parValido = (l) => Number.isFinite(l.rlog) && l.parecer !== "NÃO APLICÁVEL" && /^\d{4}-\d{2}-\d{2}/.test(String(l.data || ""))
  && !(Number(l.d1) === 0 && Number(l.d2) === 0);

export function criterioPrecisao(linhas, { pares = PARES_CRITERIO, fator = FATOR_CRITERIO } = {}) {
  const usadas = (linhas || [])
    .filter(parValido)
    .sort((a, b) => String(a.data).localeCompare(String(b.data)))
    .slice(0, pares);
  if (usadas.length < pares) return { pares: usadas.length, faltam: pares - usadas.length, media: null, limite: null, completo: false };
  const media = usadas.reduce((s, l) => s + l.rlog, 0) / usadas.length;
  return { pares: usadas.length, faltam: 0, media: Math.round(media * 1e6) / 1e6, limite: Math.round(media * fator * 1e4) / 1e4, completo: true, de: usadas[0].data, ate: usadas.at(-1).data };
}

// Pontos da carta: cada duplicata em ordem de data, com a linha da média e a do limite.
export function cartaPrecisao(linhas, limite) {
  const pontos = (linhas || [])
    .filter((l) => Number.isFinite(l.rlog) && /^\d{4}-\d{2}-\d{2}/.test(String(l.data || "")))
    .sort((a, b) => String(a.data).localeCompare(String(b.data)))
    .map((l, i) => ({ i: i + 1, data: String(l.data || "").slice(0, 10), rlog: l.rlog, amostra: l.amostra, metodo: l.metodo, id: l.id,
      fora: limite != null && l.rlog > limite, alerta: limite != null && l.rlog <= limite && l.rlog >= 0.8 * limite }));
  const media = pontos.length ? Math.round((pontos.reduce((s, p) => s + p.rlog, 0) / pontos.length) * 1e6) / 1e6 : null;
  return { pontos, media, limite: limite ?? null, alerta: limite == null ? null : Math.round(0.8 * limite * 1e4) / 1e4,
    fora: pontos.filter((p) => p.fora).length, emAlerta: pontos.filter((p) => p.alerta).length };
}

// Duplicatas P/A por mês: quantas concordaram e quantas não (FM-LAB-030).
export function concordanciaPorMes(linhas) {
  const m = new Map();
  for (const l of linhas || []) {
    const mes = String(l.data || "").slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(mes)) continue;
    const x = m.get(mes) || { mes, iguais: 0, diferentes: 0 };
    if (l.parecer === "ACEITO") x.iguais += 1; else if (l.parecer === "INACEITÁVEL") x.diferentes += 1; else continue;
    m.set(mes, x);
  }
  return [...m.values()].sort((a, b) => a.mes.localeCompare(b.mes)).map((x) => ({ ...x, total: x.iguais + x.diferentes }));
}

/* ------------------------------------------------------------ cadastro dos parâmetros
   O que a Qualidade pode ajustar em cada parâmetro, por família. A tela desenha a partir
   daqui e o servidor valida com as mesmas regras. Campo `a definir` sai da lista assim
   que recebe valor. */
const CAMPO_COMUM = [
  { k: "unidade", r: "Unidade do resultado", t: "texto", dica: "UFC/100 mL, NMP/100 mL, UFC/g…" },
  { k: "lq", r: "Limite de quantificação (LQ)", t: "numero", dica: "Abaixo disso o resultado sai como < LQ." },
  { k: "tempoMinHoras", r: "Tempo mínimo de incubação (h)", t: "numero", dica: "Nominal do POP menos a tolerância. Ex.: 24 ± 2 h → 22." },
  { k: "limiteRlog", r: "Limite do RLog da duplicata", t: "numero", dica: "FM-LAB-028: 3,27 × média dos 15 primeiros pares do ano." },
];
export const CAMPOS_VERSAO = {
  UFC_FILTRACAO: [{ k: "fator", r: "Fator do volume", t: "numero", dica: "100 para UFC/100 mL; 1 quando o resultado é por placa." },
    { k: "volumeFixo", r: "Volume fixo (mL)", t: "numero", dica: "Só quando a contagem é direta na placa (ar)." },
    { k: "maxColonias", r: "Máximo de colônias por membrana", t: "numero", dica: "POP-LAB-056: acima disso o resultado sai estimado." }],
  UFC_PLACAS: [{ k: "volume", r: "Volume inoculado (mL)", t: "numero" },
    { k: "faixaMin", r: "Faixa contável — mínimo", t: "numero" }, { k: "faixaMax", r: "Faixa contável — máximo", t: "numero" }],
  UFC_DIRETA: [],
  NMP: [{ k: "nmpTubos", r: "Tubos por série", t: "numero", dica: "5 na Água (SMWW 9221); 3 em Alimentos (ISO 4831)." },
    { k: "nmpVolumeBase", r: "Diluição inicial da tabela (mL)", t: "numero", dica: "Volume da 1ª série a que a tabela se refere." },
    { k: "tabelaNmp", r: "Tabela NMP", t: "tabelaNmp", dica: "Uma linha por combinação de tubos positivos, ex.: 5-5-2 → 540." }],
  ENDOTOXINA: [{ k: "sensibilidade", r: "Sensibilidade do kit λ (EU/mL)", t: "numero" }],
  PA: [], MEIO: [],
};
export const camposDaVersao = (p) => [
  ...CAMPO_COMUM, ...(CAMPOS_VERSAO[p.familia] || []),
  ...(variantesDa(p).length ? [
    { k: "varianteCalculo", r: "Fórmula do cálculo", t: "variante", dica: "A conta que o caderno de análise validado usa. Trocar aqui muda o cálculo de todo lançamento novo." },
    { k: "justificativaCalculo", r: "Por que esta fórmula", t: "texto", dica: "Fica no histórico da versão, para a auditoria." },
  ] : []),
  ...(p.confirmacao === "atipicas" ? [{ k: "regraAtipicas", r: "Regra das colônias atípicas", t: "opcao",
    op: [["ISO_9308", "ISO 9308-1: típicas + atípicas confirmadas"], ["SO_TIPICAS", "Só as colônias típicas"]],
    dica: "Confirme como o laboratório conta as atípicas." }] : []),
];

// Combinações válidas de uma tabela NMP com N tubos por série ("0-0-0" … "5-5-5").
export function combinacoesNmp(tubos = 5) {
  const out = [];
  for (let a = 0; a <= tubos; a++) for (let b = 0; b <= tubos; b++) for (let c = 0; c <= tubos; c++) out.push(`${a}-${b}-${c}`);
  return out;
}
// Tabela digitada pela Qualidade: só combinações válidas, valor curto; devolve o que foi recusado.
export function limparTabelaNmp(tabela, tubos = 5) {
  const validas = new Set(combinacoesNmp(tubos));
  const limpa = {}, recusadas = [];
  for (const [k, v] of Object.entries(tabela || {})) {
    const chave = String(k).trim().replace(/\s/g, "");
    const valor = String(v ?? "").trim().slice(0, 20);
    if (!validas.has(chave)) { recusadas.push(chave); continue; }
    if (valor) limpa[chave] = valor;
  }
  return { tabela: limpa, recusadas, faltam: validas.size - Object.keys(limpa).length };
}

const VAZIO = (v) => v === null || v === undefined || v === "" || (typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length);
// Confere a configuração de uma versão nova. Devolve { config, aDefinir, erros }.
/**
 * @param {Record<string, unknown>} p
 * @param {Record<string, unknown>} [config]
 * @param {string | null} [documento] código do documento; em branco entra em `aDefinir`
 */
export function conferirVersao(p, config = {}, documento = null) {
  const erros = [];
  const out = {}, campos = camposDaVersao(p);
  for (const c of campos) {
    const v = config[c.k];
    if (VAZIO(v)) continue;
    if (c.t === "numero") {
      const n = Number(String(v).replace(",", "."));
      if (!Number.isFinite(n) || n < 0) { erros.push(`${c.r}: informe um número.`); continue; }
      out[c.k] = n;
    } else if (c.t === "tabelaNmp") {
      const { tabela, recusadas } = limparTabelaNmp(v, Number(config.nmpTubos ?? p.familia === "NMP" ? config.nmpTubos ?? 5 : 5));
      if (recusadas.length) erros.push(`Tabela NMP: ${recusadas.length} combinação(ões) fora do formato (ex.: ${recusadas[0]}).`);
      if (Object.keys(tabela).length) out[c.k] = tabela;
    } else if (c.t === "variante") {
      if (!variantesDa(p).some((x) => x.id === v)) { erros.push(`${c.r}: escolha uma das fórmulas deste parâmetro.`); continue; }
      out[c.k] = v;
    } else if (c.t === "opcao") {
      if (!(c.op || []).some(([x]) => x === v)) { erros.push(`${c.r}: escolha uma das opções.`); continue; }
      out[c.k] = v;
    } else out[c.k] = String(v).trim().slice(0, 120);
  }
  if (p.familia === "NMP" && out.nmpTubos && ![3, 5].includes(out.nmpTubos)) erros.push("Tubos por série: use 3 ou 5.");
  if (out.faixaMin != null && out.faixaMax != null && out.faixaMin >= out.faixaMax) erros.push("A faixa contável mínima precisa ser menor que a máxima.");
  const aDefinir = campos.filter((c) => VAZIO(out[c.k])).map((c) => c.k);
  if (documento !== null && VAZIO(documento)) aDefinir.push("documento");
  return { config: out, aDefinir, erros };
}
