import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CATALOGO, versaoInicial, calcular, avaliarDuplicata, duplicataDoLancamento, conferir, podeLancar,
  cadernosDoParametroDaFicha, filaAmostras, resumoCadernos, titulo, MATRIZES, tipoVerificacao, linhaVerificacao, VERIFICACOES,
  variantesDa, variantePadrao, memoriaCalculo, memoriaCalculoTudo, igualOpcional, calcularTudo as calcularTudo2,
  indiceAmostras, vinculoDoLancamento,
} from "../../supabase/functions/_shared/mb-regras.mjs";

const par = (id) => CATALOGO.find((p) => p.id === id);
const cfg = (id, extra = {}) => ({ ...versaoInicial(par(id)).config, ...extra });

test("catálogo: 50 cadernos (Água 18, Alimentos 20, Ar 3, Meios 9), ids únicos", () => {
  const n = (m) => CATALOGO.filter((p) => p.matriz === m).length;
  assert.deepEqual([n("AGUA"), n("ALIMENTOS"), n("AR"), n("MEIOS")], [18, 20, 3, 9]);
  assert.equal(new Set(CATALOGO.map((p) => p.id)).size, 50);
  assert.equal(MATRIZES.length, 4);
});

test("CTB pela ISO 7218 (OS 00000382/2026, Ar): DT 5 e 3, DL 0 e 0 → 4 UFC estimado (a planilha dava 2)", () => {
  const r = calcular(par("ar-ctb"), cfg("ar-ctb", { varianteCalculo: "iso7218" }), { volume: 1, diluicoes: [{ fator: 1, placas: [5, 3] }, { fator: 0.1, placas: [0, 0] }] });
  assert.equal(r.valor, 4);
  assert.equal(r.estimado, true);
  assert.equal(r.texto, "4 (estimado)");
});

test("CTB na faixa contável: média ponderada ISO 7218 com as placas das duas diluições", () => {
  // 1ª diluição acima do máximo (2450, 2453): só as placas de 10⁻¹ (249, 242) entram → 491 / (1 × 2 × 0,1) = 2455
  const r = calcular(par("agua-ctb"), cfg("agua-ctb", { varianteCalculo: "iso7218" }), { volume: 1, diluicoes: [{ fator: 1, placas: [2450, 2453] }, { fator: 0.1, placas: [249, 242] }] });
  assert.equal(r.valor, 2455);
  assert.equal(r.estimado, false);
  // as duas na faixa: ΣC / (V × (n1 + 0,1·n2) × d) = (150+160+16+14) / (1 × 2,2 × 1) ≈ 154,5
  const r2 = calcular(par("agua-ctb"), cfg("agua-ctb", { varianteCalculo: "iso7218" }), { volume: 1, diluicoes: [{ fator: 1, placas: [150, 160] }, { fator: 0.1, placas: [16, 14] }] });
  assert.equal(Math.round(r2.valor * 10) / 10, 154.5);
});

test("CTB pela ISO 7218 acima da última diluição → '> limite'; tudo zero → '< LQ'", () => {
  const r = calcular(par("agua-ctb"), cfg("agua-ctb", { varianteCalculo: "iso7218" }), { volume: 1, diluicoes: [{ fator: 1, placas: [6500, 7000] }, { fator: 0.1, placas: [900, 950] }] });
  assert.equal(r.texto, "> 3000");
  const z = calcular(par("agua-ctb"), cfg("agua-ctb", { varianteCalculo: "iso7218" }), { volume: 1, diluicoes: [{ fator: 1, placas: [0, 0] }, { fator: 0.1, placas: [0, 0] }] });
  assert.equal(z.texto, "< 1");
  assert.equal(z.menorQueLq, true);
});

test("filtração: (colônias / volume) × fator; zero → < LQ", () => {
  const r = calcular(par("agua-ecoli-ufc"), cfg("agua-ecoli-ufc"), { colonias: 100, volume: 100 });
  assert.equal(r.valor, 100);
  assert.equal(calcular(par("agua-ecoli-ufc"), cfg("agua-ecoli-ufc"), { colonias: 0, volume: 100 }).texto, "< 1");
});

test("Clostridium divide (a planilha multiplicava): 0 colônias em 100 mL → < LQ; 4 em 100 mL → 4", () => {
  assert.equal(calcular(par("agua-clostridium"), cfg("agua-clostridium"), { colonias: 0, volume: 100 }).texto, "< 1");
  assert.equal(calcular(par("agua-clostridium"), cfg("agua-clostridium"), { colonias: 4, volume: 100 }).valor, 4);
});

test("Esporos em UFC/mL (fator 1)", () => {
  assert.equal(calcular(par("agua-esporos"), cfg("agua-esporos"), { colonias: 30, volume: 10 }).valor, 3);
});

test("NMP: sempre o valor da tabela cadastrada; sem tabela ou combinação inexistente → erro", () => {
  const tabela = { "0-0-0": "< 1,8", "5-5-2": "540" };
  const p = par("agua-colif-totais-nmp");
  assert.equal(calcular(p, cfg(p.id, { tabelaNmp: tabela }), { series: [0, 0, 0] }).texto, "< 1,8");
  assert.equal(calcular(p, cfg(p.id, { tabelaNmp: tabela }), { series: [0, 0, 0] }).menorQueLq, true);
  assert.equal(calcular(p, cfg(p.id, { tabelaNmp: tabela }), { series: [5, 5, 2] }).valor, 540);
  assert.match(calcular(p, cfg(p.id, { tabelaNmp: tabela }), { series: [5, 5, 1] }).erro, /não existe/);
  assert.match(calcular(p, cfg(p.id, { tabelaNmp: null }), { series: [0, 0, 0] }).erro, /Tabela NMP/);
});

test("P/A e meio de cultura", () => {
  assert.equal(calcular(par("agua-colif-totais-pa"), cfg("agua-colif-totais-pa"), { resultado: "A" }).texto, "Ausência");
  assert.equal(calcular(par("agua-colif-totais-pa"), cfg("agua-colif-totais-pa"), { resultado: "P" }).texto, "Presença");
  assert.match(calcular(par("agua-colif-totais-pa"), cfg("agua-colif-totais-pa"), {}).erro, /P ou A/);
  const meio = par("meios-tsa");
  assert.equal(calcular(meio, cfg(meio.id), { produtividade: "C", seletividade: "C", especificidade: "C", esterilidade: "C" }).texto, "Conforme");
  assert.equal(calcular(meio, cfg(meio.id), { produtividade: "C", seletividade: "NC", especificidade: "C", esterilidade: "C" }).texto, "Não conforme");
});

test("duplicata quantitativa: RLog, aceite com limite e alerta em 80%", () => {
  const a = avaliarDuplicata({ d1: 2, d2: 1, limite: 0.35 });
  assert.equal(Math.round(a.rlog * 1000) / 1000, 0.301);
  assert.equal(a.parecer, "ACEITO");
  assert.equal(a.alerta, true);
  const b = avaliarDuplicata({ d1: 218, d2: 217, limite: 0.35 });
  assert.equal(b.parecer, "ACEITO");
  assert.equal(b.alerta, false);
  assert.equal(avaliarDuplicata({ d1: 100, d2: 10, limite: 0.35 }).parecer, "INACEITÁVEL");
  // no valor exato do limite: aceito (regra única, sem sobreposição)
  assert.equal(avaliarDuplicata({ d1: 10 ** 0.35, d2: 1, limite: 0.35 }).parecer, "ACEITO");
});

test("duplicata com < LQ ou P/A", () => {
  const n = avaliarDuplicata({ d1: "< 0,30", d2: "< 0,30", limite: 0.0798 });
  assert.equal(n.parecer, "NÃO APLICÁVEL");
  assert.match(n.motivo, /LQ/);
  assert.equal(avaliarDuplicata({ d1: "A", d2: "A", qualitativo: true }).parecer, "ACEITO");
  assert.equal(avaliarDuplicata({ d1: "P", d2: "A", qualitativo: true }).parecer, "INACEITÁVEL");
});

test("duplicata da CTB sai das duas placas da 1ª diluição, sem redigitar", () => {
  const p = par("agua-ctb");
  const d = duplicataDoLancamento(p, cfg(p.id), { duplicata: true, leituras: { volume: 1, diluicoes: [{ fator: 1, placas: [20, 19] }, { fator: 0.1, placas: [2, 1] }] } });
  assert.equal(d.d1, 20);
  assert.equal(d.d2, 19);
  assert.equal(d.parecer, "ACEITO");
  assert.equal(duplicataDoLancamento(p, cfg(p.id), { duplicata: false, leituras: {} }), null);
});

const base = {
  os: "OS001810/2026", amostra: "5098/2026", incubadoEm: "2026-12-10T14:10", lidoEm: "2026-12-12T14:12",
  branco: "A", controlePositivo: "POSITIVO", controleNegativo: "NEGATIVO", lotes: "LAURYL-CQA-041/2026", leituras: { resultado: "A" },
};

test("conferência: tudo certo libera o botão", () => {
  const p = par("agua-colif-totais-pa");
  const c = conferir(p, cfg(p.id), base, 2026);
  assert.equal(c.every((i) => i.nivel === "ok" || i.nivel === "pendente"), true);
  assert.equal(podeLancar(c, ""), true);
});

test("conferência: leitura antes da incubação e data fora do ano bloqueiam", () => {
  const p = par("agua-colif-totais-pa");
  const c = conferir(p, cfg(p.id), { ...base, lidoEm: "2026-12-09T10:00" }, 2026);
  assert.equal(podeLancar(c, "qualquer justificativa"), false);
  assert.match(c.find((i) => i.nivel === "erro").texto, /leitura/i);
  const c2 = conferir(p, cfg(p.id), { ...base, incubadoEm: "2025-12-30T10:00" }, 2026);
  assert.equal(podeLancar(c2, ""), false);
});

test("conferência: tempo mínimo de incubação só vale depois de definido", () => {
  const p = par("agua-colif-totais-pa");
  assert.equal(conferir(p, cfg(p.id, { tempoMinHoras: null }), base, 2026).find((i) => i.id === "tempo").nivel, "pendente");
  const c = conferir(p, cfg(p.id, { tempoMinHoras: 72 }), base, 2026);
  assert.equal(c.find((i) => i.id === "tempo").nivel, "erro");
});

test("conferência: branco com presença e controle trocado pedem justificativa", () => {
  const p = par("agua-colif-totais-pa");
  const c = conferir(p, cfg(p.id), { ...base, branco: "P", controlePositivo: "NEGATIVO" }, 2026);
  assert.equal(c.filter((i) => i.nivel === "alerta").length, 2);
  assert.equal(podeLancar(c, ""), false);
  assert.equal(podeLancar(c, "Branco contaminado, análise repetida na OS seguinte."), true);
});

test("conferência: OS, amostra, branco, controles e lotes obrigatórios; resultado precisa calcular", () => {
  const p = par("agua-colif-totais-pa");
  const c = conferir(p, cfg(p.id), { ...base, amostra: "", branco: "", controlePositivo: "", lotes: "", leituras: {} }, 2026);
  const erros = c.filter((i) => i.nivel === "erro").map((i) => i.id);
  for (const id of ["amostra", "branco", "controles", "lotes", "resultado"]) assert.ok(erros.includes(id), id);
});

test("parâmetro da ficha → cadernos da mesma matriz (método ambíguo devolve mais de um)", () => {
  const ct = cadernosDoParametroDaFicha("Coliformes totais", "AGUA").map((p) => p.id).sort();
  assert.deepEqual(ct, ["agua-colif-totais-nmp", "agua-colif-totais-pa", "agua-colif-totais-ufc"]);
  assert.deepEqual(cadernosDoParametroDaFicha("Escherichia coli", "ALIMENTOS").map((p) => p.id).sort(), ["alim-ecoli-pa", "alim-ecoli-ufc", "alim-termo-ecoli-nmp", "alim-termo-ecoli-ufc"].sort());
  assert.deepEqual(cadernosDoParametroDaFicha("pH (a 25,0 ºC)", "AGUA"), []);
  assert.deepEqual(cadernosDoParametroDaFicha("Larva Migrans Cutânea", "AGUA"), []);
});

test("fila: amostras recebidas, ensaios internos de micro, sem os já lançados e sem entradas finalizadas", () => {
  const entradas = [
    { id: "e1", os: "OS001810/2026", tipos: ["ÁGUA"], recebidoEm: "2026-12-10T10:00",
      amostrasLista: [{ numero: "5098/2026", codigo: "AM00005098/2026", parametros: [
        { nome: "Coliformes totais", interno: true }, { nome: "Escherichia coli", interno: true }, { nome: "Chumbo total", interno: false }, { nome: "pH", interno: true }] }] },
    { id: "e2", os: "OS001811/2026", tipos: ["ÁGUA"], recebidoEm: "2026-12-10T10:00", amostras: "5100/2026" },
    { id: "e3", os: "OS001812/2026", tipos: ["SOLO"], recebidoEm: "2026-12-10T10:00", amostras: "5101/2026" },
    { id: "e4", os: "OS001813/2026", tipos: ["ÁGUA"], recebidoEm: "2026-12-10T10:00", amostras: "5102/2026", finalizadoMb: "SIM" },
    { id: "e5", os: "OS001814/2026", tipos: ["ÁGUA"], recebidoEm: "2026-12-10T10:00", amostras: "5103/2026", cancelada: true },
  ];
  const lancados = [{ amostra: "5098/2026", parametroFicha: "Coliformes totais" }];
  const fila = filaAmostras(entradas, lancados);
  assert.deepEqual(fila.map((f) => f.amostra.numero), ["5098/2026", "5100/2026"]);
  const a = fila[0];
  assert.equal(a.matriz, "AGUA");
  assert.deepEqual(a.pendentes.map((x) => x.nome), ["Escherichia coli"]);
  assert.equal(a.pendentes[0].cadernos.length, 3); // E. coli P/A, UFC ou NMP: a analista escolhe o método
  assert.equal(fila[1].semParametros, true); // entrada antiga sem ficha: escolhe o caderno à mão
});

test("resumo do painel e título do caderno", () => {
  const r = resumoCadernos(CATALOGO, [{ parametro: "agua-ctb", status: "AGUARDANDO_APROVACAO" }, { parametro: "agua-ctb", status: "APROVADO" }]);
  assert.equal(r["agua-ctb"].total, 2);
  assert.equal(r["agua-ctb"].pendentes, 1);
  assert.equal(titulo(par("agua-colif-totais-pa"), 2026), "Coliformes Totais P/A · Água · 2026");
});

test("verificação: cada parâmetro cai no caderno de verificação da planilha (UFC, NMP, P/A, Endotoxina)", () => {
  assert.equal(tipoVerificacao(par("agua-ctb")), "UFC");
  assert.equal(tipoVerificacao(par("agua-ecoli-ufc")), "UFC");
  assert.equal(tipoVerificacao(par("agua-colif-totais-nmp")), "NMP");
  assert.equal(tipoVerificacao(par("alim-salmonella")), "PA");
  assert.equal(tipoVerificacao(par("agua-endotoxina")), "ENDOTOXINA");
  assert.equal(tipoVerificacao(par("meios-tsa")), null);
  assert.equal(VERIFICACOES.PA.formulario, "FM-LAB-030");
  assert.equal(VERIFICACOES.UFC.formulario, "FM-LAB-029");
});

test("endotoxina: a duplicata é da própria leitura (amostra × duplicata em cada diluição)", () => {
  const p = par("agua-endotoxina");
  const igual = { diluicoes: [{ nome: "Direta", d1: "N", d2: "N" }, { nome: "1/2", d1: "N", d2: "N" }, { nome: "1/3", d1: "N", d2: "N" }] };
  assert.equal(duplicataDoLancamento(p, cfg(p.id), { leituras: igual }).parecer, "ACEITO");
  const dif = { diluicoes: [{ nome: "Direta", d1: "P", d2: "N" }, { nome: "1/2", d1: "N", d2: "N" }, { nome: "1/3", d1: "N", d2: "N" }] };
  assert.equal(duplicataDoLancamento(p, cfg(p.id), { leituras: dif }).parecer, "INACEITÁVEL");
});

test("linha da verificação como na planilha: D1, D2, L1, L2, RLog e parecer", () => {
  const p = par("agua-ctb");
  const l = { id: "x", parametro: p.id, os: "OS1", amostra: "5/2026", lidoEm: "2026-12-11T10:00", analistaNome: "Victória", status: "APROVADO", aprovadoPorNome: "Lidiany",
    verificacao: avaliarDuplicata({ d1: 2, d2: 1, limite: 0.35 }) };
  const r = linhaVerificacao(l, p);
  assert.equal(r.tipo, "UFC");
  assert.equal(r.metodo, "Contagem Total de Bactérias");
  assert.equal(r.l1, 0.301);
  assert.equal(r.l2, 0);
  assert.equal(r.parecer, "ACEITO");
  assert.equal(r.alerta, true);
  const na = linhaVerificacao({ ...l, verificacao: avaliarDuplicata({ d1: "< 0,30", d2: "< 0,30", limite: 0.0798 }) }, par("agua-colif-totais-nmp"));
  assert.equal(na.l1, null);
  assert.equal(na.parecer, "NÃO APLICÁVEL");
  assert.equal(na.limite, 0.0798); // o limite aparece mesmo quando não se aplica
});

/* ---------------- o que faltava em relação às planilhas ---------------- */
import { calcularTudo, PROVAS_PADRAO } from "../../supabase/functions/_shared/mb-regras.mjs";

const baseSemCtl = { os: "OS1", amostra: "1/2026", incubadoEm: "2026-12-10T10:00", lidoEm: "2026-12-12T10:00", branco: "A", lotes: "L1" };

test("controles só onde a planilha tem: Ar bolores e Alimentos mesófilos lançam sem C+/C−", () => {
  assert.equal(par("ar-bolores").controles, false);
  assert.equal(par("alim-mesofilos").controles, false);
  assert.equal(par("agua-colif-totais-pa").controles, true);
  const p = par("ar-bolores");
  const c = conferir(p, cfg(p.id), { ...baseSemCtl, leituras: { colonias: 3 } }, 2026);
  assert.equal(c.some((i) => i.id === "controles"), false);
  assert.equal(podeLancar(c, ""), true);
});

test("Sujidades: só leitura e resultado, sem incubação nem branco", () => {
  const p = par("alim-sujidades");
  assert.equal(p.incubacao, false);
  assert.equal(p.branco, false);
  const c = conferir(p, cfg(p.id), { os: "OS1", amostra: "1/2026", lidoEm: "2026-03-11T16:03", lotes: "", leituras: { resultado: "A" } }, 2026);
  assert.equal(podeLancar(c, ""), true, JSON.stringify(c.filter((i) => i.nivel === "erro")));
});

test("contagem direta × diluição (Alimentos: Totais UFC, Mesófilos, Enterobactérias…)", () => {
  const p = par("alim-mesofilos");
  assert.equal(p.familia, "UFC_DIRETA");
  assert.equal(calcular(p, cfg(p.id), { colonias: 2, diluicao: 1 }).valor, 2);
  assert.equal(calcular(p, cfg(p.id), { colonias: 2, diluicao: 0.1 }).valor, 20);
  assert.equal(calcular(p, cfg(p.id), { colonias: 0, diluicao: 1 }).texto, "< 1");
});

test("dois resultados no mesmo lançamento: Termotolerantes e E. coli", () => {
  const p = par("alim-termo-ecoli-ufc");
  const r = calcularTudo(p, cfg(p.id), { leituras: { colonias: 2, diluicao: 1 }, leiturasExtras: { ecoli: { colonias: 0, diluicao: 1 } } });
  assert.deepEqual(r.partes.map((x) => [x.rotulo, x.texto]), [["Termotolerantes", "2"], ["E. coli", "< 1"]]);
  assert.equal(r.texto, "Termotolerantes: 2 · E. coli: < 1");
  assert.match(calcularTudo(p, cfg(p.id), { leituras: { colonias: 2, diluicao: 1 }, leiturasExtras: {} }).erro, /E\. coli/);
});

test("Acidófilas: S. + L. = total de viáveis", () => {
  const p = par("alim-acidofilas");
  const pl = (a, b) => ({ volume: 1, diluicoes: [{ fator: 1, placas: [a, b] }, { fator: 0.1, placas: [0, 0] }] });
  const r = calcularTudo(p, cfg(p.id), { leituras: pl(100, 120), leiturasExtras: { l: pl(50, 70) } });
  assert.equal(Math.round(r.valor), Math.round(220 / 2.2 + 120 / 2.2));
  assert.match(r.texto, /^Total: /);
});

test("NMP com diluição inicial: tabela de 10 mL; outra diluição escala o valor", () => {
  const p = par("agua-colif-totais-nmp");
  const t = { tabelaNmp: { "5-5-2": "540", "0-0-0": "< 1,8" } };
  assert.equal(calcular(p, cfg(p.id, t), { series: [5, 5, 2], diluicao: 10 }).valor, 540);
  assert.equal(calcular(p, cfg(p.id, t), { series: [5, 5, 2], diluicao: 1 }).valor, 5400);
  assert.equal(calcular(p, cfg(p.id, t), { series: [0, 0, 0], diluicao: 1 }).texto, "< 18");
});

test("Totais NMP (Alimentos) também registra a detecção P/A", () => {
  assert.ok(par("alim-colif-totais-nmp").provas.some((x) => x.id === "deteccao"));
});

test("Staphylococcus: confirmação por coagulase entra no resultado", () => {
  const p = par("agua-staphylococcus");
  const r = calcular(p, cfg(p.id), { tipicasPlaca: 20, tipicasTestadas: 5, tipicasPositivas: 5, atipicasPlaca: 10, atipicasTestadas: 5, atipicasPositivas: 1, volume: 1, diluicao: 1 });
  assert.equal(r.valor, 22);
  assert.match(calcular(p, cfg(p.id), { tipicasPlaca: 20, tipicasTestadas: 0, tipicasPositivas: 0, volume: 1, diluicao: 1 }).erro, /testadas/);
});

test("Coliformes UFC (Água): típicas + atípicas confirmadas", () => {
  const p = par("agua-colif-totais-ufc");
  const r = calcular(p, cfg(p.id), { colonias: 10, volume: 100, atipicasConfirmadas: 2, atipicasAConfirmar: 5, atipicasPresuntivas: 10 });
  assert.equal(r.valor, 14);
  assert.equal(calcular(p, cfg(p.id), { colonias: 10, volume: 100 }).valor, 10); // sem atípicas
});

test("provas das planilhas: Salmonella, Listeria, Estreptococos, Pseudomonas, E. coli P/A", () => {
  const ids = (id) => par(id).provas.map((x) => x.id);
  for (const k of ["suspeitas", "tsi", "ureia", "lisina", "galactosidase", "indol", "aglutinacao"]) assert.ok(ids("agua-salmonella").includes(k), k);
  for (const k of ["hemolise", "ramnose", "xilose", "campSaureus", "campRequi"]) assert.ok(ids("alim-listeria").includes(k), k);
  assert.deepEqual(ids("agua-estreptococos"), ["catalase", "gram"]);
  assert.deepEqual(ids("agua-pseudomonas-ufc"), ["oxidase"]);
  assert.deepEqual(ids("alim-ecoli-pa"), ["preAquecimento"]);
  assert.ok(PROVAS_PADRAO.hemolise);
});

test("verificação mostra a observação do lançamento", () => {
  const p = par("agua-ctb");
  const r = linhaVerificacao({ id: "x", parametro: p.id, observacao: "Placa 2 com espalhamento", verificacao: avaliarDuplicata({ d1: 2, d2: 1, limite: 0.35 }) }, p);
  assert.equal(r.observacao, "Placa 2 com espalhamento");
});

/* ---------- regras tiradas dos POPs e da FM-LAB-028 de 2026 ---------- */
import { versaoInicial as vi2, TABELA_NMP_5_TUBOS, CRITERIO_PRECISAO_2026, resultadoEndotoxina } from "../../supabase/functions/_shared/mb-regras.mjs";

test("FM-LAB-028 2026: limite do RLog vale para todas as matrizes (UFC 0,1553 · NMP 0,0798 · Endotoxina 0,0656)", () => {
  assert.equal(CRITERIO_PRECISAO_2026.UFC, 0.1553);
  assert.equal(vi2(par("agua-ctb")).config.limiteRlog, 0.1553);
  assert.equal(vi2(par("alim-mesofilos")).config.limiteRlog, 0.1553);
  assert.equal(vi2(par("ar-ctb")).config.limiteRlog, 0.1553);
  assert.equal(vi2(par("alim-colif-totais-nmp")).config.limiteRlog, 0.0798);
  assert.equal(vi2(par("agua-endotoxina")).config.limiteRlog, 0.0656);
  assert.ok(!vi2(par("agua-ctb")).aDefinir.includes("limiteRlog"));
});

test("POP-LAB-061/053: tabela NMP de 5 tubos (10 · 1 · 0,1 mL) já vem cadastrada na Água", () => {
  assert.equal(TABELA_NMP_5_TUBOS["0-0-0"], "< 1,8");
  assert.equal(TABELA_NMP_5_TUBOS["5-5-0"], "240");
  assert.equal(TABELA_NMP_5_TUBOS["5-5-5"], "> 1600");
  assert.equal(Object.keys(TABELA_NMP_5_TUBOS).length, 95);
  const p = par("agua-colif-totais-nmp"), v = vi2(p);
  assert.ok(!v.aDefinir.includes("tabelaNmp"));
  assert.equal(calcular(p, v.config, { series: [5, 5, 2] }).valor, 540);
  assert.equal(calcular(p, v.config, { series: [4, 2, 1] }).texto, "26");
  const a = vi2(par("alim-colif-totais-nmp"));
  assert.ok(a.aDefinir.includes("tabelaNmp")); // ISO 4831, 3 tubos: tabela não está no POP-063
  assert.equal(a.config.nmpTubos, 3);
  assert.match(calcular(par("alim-colif-totais-nmp"), { ...a.config, tabelaNmp: { "3-3-3": "> 1100" } }, { series: [4, 0, 0] }).erro, /3 tubos/);
});

test("POPs: tempo mínimo de incubação (nominal − tolerância)", () => {
  assert.equal(vi2(par("agua-colif-totais-ufc")).config.tempoMinHoras, 22); // POP-056 24 ± 2 h
  assert.equal(vi2(par("agua-ctb")).config.tempoMinHoras, 48);              // POP-058 48 h
  assert.equal(vi2(par("alim-mesofilos")).config.tempoMinHoras, 69);        // POP-065 72 ± 3 h
  assert.equal(vi2(par("agua-colif-totais-pa")).config.tempoMinHoras, 45);  // POP-057 48 ± 3 h
  assert.equal(vi2(par("agua-endotoxina")).config.tempoMinHoras, 1);        // POP-062 1 h a 37 °C
  assert.equal(vi2(par("alim-salmonella")).config.tempoMinHoras, null);      // sem POP na pasta
  assert.ok(vi2(par("alim-salmonella")).aDefinir.includes("tempoMinHoras"));
});

test("POP-058: Contagem Total de Bactérias conta entre 30 e 300 colônias", () => {
  const c = vi2(par("agua-ctb")).config;
  assert.equal(c.faixaMin, 30);
  assert.equal(c.faixaMax, 300);
});

test("POP-056/052: membrana filtrante conta até 200; acima disso é estimado com 200", () => {
  const p = par("agua-colif-totais-ufc"), c = { ...vi2(p).config, varianteCalculo: "pop056" };
  const r = calcular(p, c, { colonias: 250, volume: 100 });
  assert.equal(r.texto, "> 200");
  assert.equal(r.estimado, true);
  assert.ok(!vi2(p).aDefinir.includes("regraAtipicas")); // POP-056 8.3
});

test("POP-062 rev.03: resultado da endotoxina pela sequência Direta → 1/2 → 1/3", () => {
  assert.equal(resultadoEndotoxina(["N", "N", "N"]).texto, "< 0,125");
  assert.equal(resultadoEndotoxina(["P", "N", "N"]).texto, "< 0,25");
  assert.equal(resultadoEndotoxina(["P", "P", "N"]).texto, "> 0,25");
  assert.equal(resultadoEndotoxina(["P", "P", "P"]).texto, "> 0,375");
  const p = par("agua-endotoxina"), c = vi2(p).config;
  const l = { diluicoes: [{ nome: "Direta", d1: "P", d2: "P" }, { nome: "1/2", d1: "N", d2: "N" }, { nome: "1/3", d1: "N", d2: "N" }] };
  assert.equal(calcular(p, c, l).texto, "< 0,25");
  const v = duplicataDoLancamento(p, c, { leituras: l });
  assert.equal(v.rlog, 0);
  assert.equal(v.parecer, "ACEITO");
  const dif = { diluicoes: [{ nome: "Direta", d1: "P", d2: "N" }, { nome: "1/2", d1: "N", d2: "N" }, { nome: "1/3", d1: "N", d2: "N" }] };
  assert.equal(duplicataDoLancamento(p, c, { leituras: dif }).parecer, "INACEITÁVEL"); // 0,25 × 0,125 → RLog 0,301
  assert.equal(VERIFICACOES.ENDOTOXINA.quantitativa, true);
  assert.ok(!vi2(p).aDefinir.includes("regraEndotoxina"));
});

test("conferência do caderno: lote do meio reprovado no CQA bloqueia; fora do CQA só avisa", () => {
  const p = par("agua-colif-totais-pa");
  const lotesCqa = [{ loteInterno: "MEI LAU 045/2026", condicao: "REPROVADO", situacao: "CONFERIDO", validade: "2027-01-01" }];
  const c = conferir(p, cfg(p.id), { ...base, lotes: "MEI LAU 045/2026" }, 2026, { lotesCqa });
  assert.equal(podeLancar(c, "justificativa qualquer"), false);
  const c2 = conferir(p, cfg(p.id), base, 2026, { lotesCqa });
  assert.equal(c2.find((i) => i.id.startsWith("lote:")).nivel, "pendente");
  assert.equal(podeLancar(c2, ""), true);
});

import { limparLancamentoImportado, limparVerificacaoImportada } from "../../supabase/functions/_shared/mb-regras.mjs";

test("importação 2026: guarda o resultado da planilha e a diferença como pendência", () => {
  const bruto = {
    id: "mbl-imp-0123456789ab", parametro: "agua-ctb", numero: 3, amostra: "00000049/2026", incubadoEm: "2026-01-07T14:10", lidoEm: "2026-01-10T14:12",
    leituras: { diluicoes: [{ fator: 1, placas: [101, 91] }, { fator: 0.1, placas: [10, 8] }], volume: 1 },
    resultado: { texto: "93", valor: 93, menorQueLq: false }, resultadoSistema: "95,45",
    pendencias: ["O cálculo do sistema dá 95,45; a planilha registrou 93."], analistaNome: "Victória", aprovadoPorNome: "Lidyane",
    branco: "A", controlePositivo: "POSITIVO", equipamentos: ["LAB013", "LAB020"], hack: 1, analista: "alguem", status: "APROVADO",
  };
  const r = limparLancamentoImportado(bruto);
  assert.equal(r.resultado.texto, "93");          // o valor da planilha é o que vale
  assert.equal(r.resultado.origem, "planilha");
  assert.equal(r.resultadoSistema, "95,45");
  assert.equal(r.temAlerta, true);
  assert.equal(r.status, "APROVADO");
  assert.equal(r.analista, "importacao");
  assert.equal(r.aprovadoPor, "planilha");
  assert.equal(r.hack, undefined);
  assert.equal(limparLancamentoImportado({ ...bruto, id: "mbl-outro" }), null);
  assert.equal(limparLancamentoImportado({ ...bruto, parametro: "xxx" }), null);
});

test("importação 2026: linha da aba VERIFICAÇÃO entra com o RLog e o parecer da planilha", () => {
  const v = limparVerificacaoImportada({ id: "mbv-imp-0123456789ab", tipo: "UFC", matriz: "AGUA", data: "2026-01-07", metodo: "CTB", amostra: "19/2026", d1: 3, d2: 2, l1: 0.477, l2: 0.301, rlog: 0.176, limite: 0.1553, parecer: "INACEITÁVEL", analista: "Victória", aprovacao: "Lidyane" });
  assert.equal(v.rlog, 0.176);
  assert.equal(v.parecer, "INACEITÁVEL");
  assert.equal(v.status, "APROVADO");
  assert.equal(limparVerificacaoImportada({ id: "mbv-imp-0123456789ab", tipo: "XX", matriz: "AGUA" }), null);
});

import { criterioPrecisao, cartaPrecisao, concordanciaPorMes, PARES_CRITERIO } from "../../supabase/functions/_shared/mb-regras.mjs";

const pares = (rlogs) => rlogs.map((r, i) => ({ rlog: r, d1: 10, d2: 12, data: `2026-0${1 + Math.floor(i / 9)}-${String((i % 9) + 1).padStart(2, "0")}`, parecer: "ACEITO", amostra: `${i}/2026` }));

test("critério: par com as duas contagens zeradas não mede precisão e fica de fora", () => {
  const zeros = Array.from({ length: 10 }, (_, i) => ({ rlog: 0, d1: 0, d2: 0, data: `2026-01-0${(i % 9) + 1}`, parecer: "ACEITO" }));
  const c = criterioPrecisao([...zeros, ...pares(Array(15).fill(0.05))]);
  assert.equal(c.media, 0.05);
  assert.equal(cartaPrecisao([{ rlog: 0.1, data: "", parecer: "ACEITO" }], 0.15).pontos.length, 0);
});

test("FM-LAB-028: critério = 3,27 × média dos 15 primeiros pares; antes disso fica a definir", () => {
  assert.equal(criterioPrecisao(pares([0.1, 0.2])).completo, false);
  assert.equal(criterioPrecisao(pares([0.1, 0.2])).faltam, PARES_CRITERIO - 2);
  const c = criterioPrecisao(pares(Array(20).fill(0.05)));
  assert.equal(c.pares, 15);
  assert.equal(c.media, 0.05);
  assert.equal(c.limite, 0.1635);
  assert.equal(criterioPrecisao([...pares(Array(15).fill(0.05)), { rlog: null, parecer: "NÃO APLICÁVEL", data: "2026-01-01" }]).limite, 0.1635);
});

test("carta controle: pontos em ordem, fora do limite e em alerta (80%)", () => {
  const c = cartaPrecisao(pares([0.05, 0.14, 0.20]), 0.1553);
  assert.deepEqual(c.pontos.map((p) => p.i), [1, 2, 3]);
  assert.equal(c.fora, 1);
  assert.equal(c.emAlerta, 1);
  assert.equal(c.alerta, 0.1242);
  assert.equal(cartaPrecisao(pares([0.05]), null).fora, 0);
});

test("duplicatas P/A por mês", () => {
  const r = concordanciaPorMes([
    { data: "2026-01-05", parecer: "ACEITO" }, { data: "2026-01-20", parecer: "INACEITÁVEL" },
    { data: "2026-02-02", parecer: "ACEITO" }, { data: "sem data", parecer: "ACEITO" },
  ]);
  assert.deepEqual(r, [{ mes: "2026-01", iguais: 1, diferentes: 1, total: 2 }, { mes: "2026-02", iguais: 1, diferentes: 0, total: 1 }]);
});

import { camposDaVersao, combinacoesNmp, limparTabelaNmp, conferirVersao } from "../../supabase/functions/_shared/mb-regras.mjs";

test("cadastro: cada família mostra os seus campos", () => {
  const nmp = camposDaVersao(par("alim-colif-totais-nmp")).map((c) => c.k);
  assert.ok(nmp.includes("tabelaNmp") && nmp.includes("nmpTubos") && nmp.includes("tempoMinHoras"));
  assert.ok(camposDaVersao(par("agua-ctb")).map((c) => c.k).includes("faixaMin"));
  assert.ok(camposDaVersao(par("agua-endotoxina")).map((c) => c.k).includes("sensibilidade"));
  assert.ok(!camposDaVersao(par("agua-colif-totais-pa")).map((c) => c.k).includes("faixaMin"));
});

test("tabela NMP: 3 tubos tem 64 combinações; valor fora do formato é recusado", () => {
  assert.equal(combinacoesNmp(3).length, 64);
  assert.equal(combinacoesNmp(5).length, 216);
  const r = limparTabelaNmp({ "0-0-0": "< 3", "3-3-3": "> 1100", "9-9-9": "x", "1-1-0": "" }, 3);
  assert.deepEqual(r.tabela, { "0-0-0": "< 3", "3-3-3": "> 1100" });
  assert.deepEqual(r.recusadas, ["9-9-9"]);
  assert.equal(r.faltam, 62);
});

test("cadastro: confere os números e tira da lista o que foi definido", () => {
  const p = par("alim-colif-totais-nmp");
  const r = conferirVersao(p, { tempoMinHoras: "24", limiteRlog: "0,0798", nmpTubos: 3, nmpVolumeBase: 1, tabelaNmp: { "0-0-0": "< 3" }, unidade: "NMP/g", lq: 1, varianteCalculo: "tabelaCadastrada", justificativaCalculo: "Tabela da ISO 4831." });
  assert.equal(r.config.tempoMinHoras, 24);
  assert.equal(r.config.limiteRlog, 0.0798);
  assert.deepEqual(r.aDefinir, []);
  assert.deepEqual(r.erros, []);
  assert.match(conferirVersao(p, { tempoMinHoras: "abc" }).erros[0], /número/);
  assert.match(conferirVersao(p, { nmpTubos: 4 }).erros[0], /3 ou 5/);
  assert.match(conferirVersao(par("agua-ctb"), { faixaMin: 300, faixaMax: 30 }).erros[0], /menor que a máxima/);
  assert.ok(conferirVersao(p, { unidade: "NMP/g" }).aDefinir.includes("tabelaNmp"));
});

test("cadastro: documento em branco e regra das atípicas entram em 'a definir'", () => {
  const p = par("agua-colif-totais-ufc");
  assert.ok(camposDaVersao(p).map((c) => c.k).includes("regraAtipicas"));
  const sem = conferirVersao(p, { unidade: "UFC/100 mL" }, "");
  assert.ok(sem.aDefinir.includes("documento") && sem.aDefinir.includes("regraAtipicas"));
  const com = conferirVersao(p, { unidade: "UFC/100 mL", regraAtipicas: "ISO_9308" }, "CDA-MB-007 Rev. 00");
  assert.ok(!com.aDefinir.includes("documento") && !com.aDefinir.includes("regraAtipicas"));
  assert.match(conferirVersao(p, { regraAtipicas: "OUTRA" }).erros[0], /opções/);
  assert.ok(!camposDaVersao(par("agua-ctb")).map((c) => c.k).includes("regraAtipicas"));
});

/* ---------------- variantes de cálculo (fórmulas dos cadernos de 2026) ---------------- */

test("CTB planilha 2026: média da direta + média da diluída ×10, dividido por 2", () => {
  // linha real do CA-MB ÁGUA 2026, OS 00000190/2026: DT 2450/2453, DL 249/242 → 2453,25
  const r = calcular(par("agua-ctb"), cfg("agua-ctb", { varianteCalculo: "planilha2026" }),
    { volume: 1, diluicoes: [{ fator: 1, placas: [2450, 2453] }, { fator: 0.1, placas: [249, 242] }] });
  assert.equal(r.valor, 2453.25);
});

test("CTB planilha 2026: segunda diluição zerada divide o resultado por dois", () => {
  const r = calcular(par("agua-ctb"), cfg("agua-ctb", { varianteCalculo: "planilha2026" }),
    { volume: 1, diluicoes: [{ fator: 1, placas: [100, 100] }, { fator: 0.1, placas: [0, 0] }] });
  assert.equal(r.valor, 50);
});

test("CTB planilha 2026: DT1 a partir de 6500 sai como > 6500", () => {
  const r = calcular(par("agua-ctb"), cfg("agua-ctb", { varianteCalculo: "planilha2026" }),
    { volume: 1, diluicoes: [{ fator: 1, placas: [6500, 6400] }, { fator: 0.1, placas: [600, 610] }] });
  assert.equal(r.texto, "> 6500");
  assert.equal(r.maiorQue, true);
});

test("CTB planilha 2026: tudo zero sai como < LQ", () => {
  const r = calcular(par("agua-ctb"), cfg("agua-ctb", { varianteCalculo: "planilha2026" }),
    { volume: 1, diluicoes: [{ fator: 1, placas: [0, 0] }, { fator: 0.1, placas: [0, 0] }] });
  assert.equal(r.menorQueLq, true);
});

test("membrana planilha 2026: colônias ÷ volume × 100, sem teto de colônias", () => {
  const r = calcular(par("agua-ecoli-ufc"), cfg("agua-ecoli-ufc", { varianteCalculo: "planilha2026" }), { colonias: 250, volume: 100 });
  assert.equal(r.valor, 250);
  assert.ok(!r.estimado);
});

test("membrana pop056: acima do máximo sai estimado", () => {
  const r = calcular(par("agua-ecoli-ufc"), cfg("agua-ecoli-ufc", { varianteCalculo: "pop056", maxColonias: 200 }), { colonias: 250, volume: 100 });
  assert.equal(r.estimado, true);
  assert.equal(r.maiorQue, true);
});

test("esporos planilha 2026: fator 1, abaixo de 1 sai como < LQ", () => {
  const p = par("agua-esporos");
  // linha real: 62 colônias em 0,1 mL → 620 UFC/mL
  assert.equal(calcular(p, cfg(p.id, { varianteCalculo: "planilha2026" }), { colonias: 62, volume: 0.1 }).valor, 620);
  assert.equal(calcular(p, cfg(p.id, { varianteCalculo: "planilha2026" }), { colonias: 0, volume: 1 }).menorQueLq, true);
});

test("volume em formato brasileiro dá o mesmo resultado que em ponto", () => {
  const p = par("agua-esporos"), c = cfg(p.id, { varianteCalculo: "planilha2026" });
  assert.equal(calcular(p, c, { colonias: 62, volume: "0,1" }).valor, calcular(p, c, { colonias: 62, volume: 0.1 }).valor);
});

test("bolores placasPonderada: soma ÷ ((n1 + 0,1·n2) × diluição), sem volume", () => {
  const r = calcular(par("alim-bolores"), cfg("alim-bolores", { varianteCalculo: "placasPonderada" }),
    { diluicoes: [{ fator: 0.1, placas: [194, 194] }, { fator: 0.01, placas: [0, 0] }] });
  assert.equal(Math.round(r.valor), 1764);
});

test("variante gravada que não existe recusa o lançamento", () => {
  const r = calcular(par("agua-ctb"), cfg("agua-ctb", { varianteCalculo: "inventada" }),
    { volume: 1, diluicoes: [{ fator: 1, placas: [10, 10] }, { fator: 0.1, placas: [0, 0] }] });
  assert.match(r.erro, /fórmula/i);
});

test("sem variante gravada usa a padrão da família, que é a da planilha", () => {
  const p = par("agua-ctb");
  assert.equal(variantePadrao(p).id, "planilha2026");
  const r = calcular(p, { ...cfg(p.id), varianteCalculo: undefined },
    { volume: 1, diluicoes: [{ fator: 1, placas: [100, 100] }, { fator: 0.1, placas: [0, 0] }] });
  assert.equal(r.valor, 50);
});

test("variantesDa: famílias sem conta não têm variante", () => {
  assert.deepEqual(variantesDa(par("agua-colif-totais-pa")), []);
  assert.deepEqual(variantesDa(par("meios-tsa")), []);
  assert.ok(variantesDa(par("agua-ctb")).some((v) => v.id === "iso7218"));
});

test("memória do CTB mostra a conta com os números do lançamento", () => {
  assert.equal(memoriaCalculo(par("agua-ctb"), cfg("agua-ctb", { varianteCalculo: "planilha2026" }),
    { volume: 1, diluicoes: [{ fator: 1, placas: [2450, 2453] }, { fator: 0.1, placas: [249, 242] }] }),
  "((2450 + 2453) ÷ 2 + ((249 + 242) ÷ 2) × 10) ÷ 2 = 2453,25");
});

test("memória da membrana mostra colônias, volume e fator", () => {
  assert.equal(memoriaCalculo(par("agua-ecoli-ufc"), cfg("agua-ecoli-ufc", { varianteCalculo: "planilha2026" }), { colonias: 12, volume: 100 }),
    "(12 ÷ 100) × 100 = 12");
});

test("memória com divisor zero não devolve Infinity nem NaN", () => {
  const m = memoriaCalculo(par("agua-ecoli-ufc"), cfg("agua-ecoli-ufc", { varianteCalculo: "planilha2026" }), { colonias: 12, volume: 0 });
  assert.ok(!/Infinity|NaN/.test(m), m);
});

test("memória vazia quando a família não tem variante", () => {
  assert.equal(memoriaCalculo(par("agua-colif-totais-pa"), {}, { resultado: "A" }), "");
});

test("memória do NMP mostra a combinação e o valor da tabela", () => {
  const m = memoriaCalculo(par("agua-colif-totais-nmp"), cfg("agua-colif-totais-nmp"), { series: [5, 5, 2], diluicao: 10 });
  assert.match(m, /5-5-2/);
  assert.match(m, /540/);
});

test("versão inicial já vem com a variante da planilha e não fica a definir", () => {
  const v = vi2(par("agua-ctb"));
  assert.equal(v.config.varianteCalculo, "planilha2026");
  assert.ok(!v.aDefinir.includes("varianteCalculo"));
  assert.equal(vi2(par("agua-staphylococcus")).config.varianteCalculo, "coagulase");
  assert.equal(vi2(par("alim-bolores")).config.varianteCalculo, "placasPonderada");
});

test("cadastro recusa variante de outra família", () => {
  const { erros } = conferirVersao(par("agua-colif-totais-nmp"), { varianteCalculo: "pop056" }, "POP-LAB-061");
  assert.ok(erros.some((e) => /fórmula/i.test(e)), erros.join(" "));
});

test("cadastro aceita variante da própria família", () => {
  const { config, erros } = conferirVersao(par("agua-ctb"), { varianteCalculo: "iso7218" }, "CDA-MB-003");
  assert.deepEqual(erros, []);
  assert.equal(config.varianteCalculo, "iso7218");
});

test("parâmetro sem variante não ganha o campo de fórmula", () => {
  assert.ok(!camposDaVersao(par("agua-colif-totais-pa")).some((c) => c.k === "varianteCalculo"));
  assert.ok(camposDaVersao(par("agua-ctb")).some((c) => c.k === "varianteCalculo"));
});

test("lançamento antigo sem variante usada não quebra a leitura", () => {
  const antigo = { id: "mbl-imp-000000000001", resultado: { texto: "120" } };
  assert.equal(antigo.varianteUsada ?? "", "");
  assert.equal(antigo.memoria ?? "", "");
  const p = par("agua-ctb");
  const l = { lidoEm: "2026-03-01T10:00", resultado: { valor: 120 }, verificacao: { d1: 120, d2: 118, rlog: 0.007, parecer: "ACEITO" } };
  assert.ok(linhaVerificacao(l, p));
});

/* As 279 divergências da importação de 2026, por grupo. Um caso real de cada. */

test("divergência de CTB some com a variante da planilha", () => {
  // da planilha: DT 112/108, DL zerada → a planilha emitiu 55
  const r = calcular(par("agua-ctb"), cfg("agua-ctb", { varianteCalculo: "planilha2026" }),
    { volume: 1, diluicoes: [{ fator: 1, placas: [112, 108] }, { fator: 0.1, placas: [0, 0] }] });
  assert.equal(r.valor, 55);
});

test("divergência de membrana acima de 200 some sem o teto", () => {
  const r = calcular(par("agua-colif-totais-ufc"), cfg("agua-colif-totais-ufc", { varianteCalculo: "planilha2026" }), { colonias: 240, volume: 100 });
  assert.equal(r.valor, 240);
  assert.ok(!r.estimado);
});

test("divergência de esporos some com o fator 1", () => {
  // linha real: 22 colônias em 0,001 mL → 22000 UFC/mL
  const r = calcular(par("agua-esporos"), cfg("agua-esporos", { varianteCalculo: "planilha2026" }), { colonias: 22, volume: 0.001 });
  assert.equal(r.valor, 22000);
});

test("NMP continua pela tabela cadastrada, não pelo texto digitado na planilha", () => {
  // A planilha de 2026 digitava 0-0-0 como <1,8, <1,9, <1,5 e <0,30 em linhas diferentes.
  // Decisão da spec: aqui vale a tabela do POP-LAB-061, sempre o mesmo valor.
  const r = calcular(par("agua-colif-totais-nmp"), cfg("agua-colif-totais-nmp"), { series: [0, 0, 0], diluicao: 10 });
  assert.equal(r.texto, "< 1,8");
});

/* ---------------- achados da revisão do branch ---------------- */

test("atípicas só entram na conta nos parâmetros que confirmam atípicas", () => {
  // agua-ecoli-ufc tem confirmacao null: as colunas de atípicas não podem dobrar o resultado
  const l = { colonias: 10, volume: 100, atipicasPresuntivas: 20, atipicasConfirmadas: 5, atipicasAConfirmar: 10 };
  assert.equal(calcular(par("agua-ecoli-ufc"), cfg("agua-ecoli-ufc"), l).valor, 10);
  // agua-colif-totais-ufc confirma atípicas: 10 + (5 ÷ 10) × 20 = 20
  assert.equal(calcular(par("agua-colif-totais-ufc"), cfg("agua-colif-totais-ufc"), l).valor, 20);
});

test("memória de caderno com dois resultados mostra as duas contas, não só a primeira", () => {
  const p = par("alim-acidofilas");
  const pl = (a, b) => ({ diluicoes: [{ fator: 0.1, placas: [a, b] }, { fator: 0.01, placas: [0, 0] }] });
  const l = { leituras: pl(194, 194), leiturasExtras: { l: pl(100, 100) } };
  const m = memoriaCalculoTudo(p, cfg(p.id), l);
  assert.match(m, /S\. thermophilus/);
  assert.match(m, /Lactobacillus/);
  const total = calcularTudo2(p, cfg(p.id), l);
  assert.ok(m.includes(total.texto.replace("Total: ", "")), `${m} não termina no total ${total.texto}`);
});

test("memória de caderno com um resultado só não muda", () => {
  const p = par("agua-ctb");
  const l = { leituras: { volume: 1, diluicoes: [{ fator: 1, placas: [2450, 2453] }, { fator: 0.1, placas: [249, 242] }] } };
  assert.equal(memoriaCalculoTudo(p, cfg(p.id), l), memoriaCalculo(p, cfg(p.id), l.leituras));
});

test("campo de texto ausente e em branco contam como iguais", () => {
  assert.equal(igualOpcional(undefined, ""), true);
  assert.equal(igualOpcional(null, ""), true);
  assert.equal(igualOpcional("", ""), true);
  assert.equal(igualOpcional("Planilha 2026", ""), false);
});

test("quem confirma por coagulase usa a coagulase, mesmo sem estar na lista de ids", () => {
  const novo = { id: "leite-staphylococcus", matriz: "ALIMENTOS", familia: "UFC_PLACAS", confirmacao: "coagulase" };
  assert.equal(variantePadrao(novo).id, "coagulase");
  assert.equal(variantePadrao(par("agua-staphylococcus")).id, "coagulase");
});

/* ---------------- vínculo dos lançamentos importados com as Entradas ---------------- */

const ent = (id, os, amostras, extra = {}) => ({ id, os, amostras, recebidoEm: "2026-03-01T10:00", tipos: ["ÁGUA"], ...extra });

test("índice casa o número com zeros à esquerda do caderno", () => {
  const i = indiceAmostras([ent("e1", "OS001/2026", "5372/2026")]);
  assert.equal(i.get("5372/2026").entradaId, "e1");
  assert.equal(i.get("5372/2026").codigo, "AM00005372/2026");
});

test("índice ignora entrada cancelada ou descartada", () => {
  const i = indiceAmostras([ent("e1", "OS001/2026", "5372/2026", { cancelada: true }), ent("e2", "OS002/2026", "5373/2026", { descartado: true })]);
  assert.equal(i.size, 0);
});

test("número em duas entradas ativas fica ambíguo e não vincula", () => {
  const i = indiceAmostras([ent("e1", "OS001/2026", "5372/2026"), ent("e2", "OS002/2026", "5372/2026")]);
  assert.equal(i.get("5372/2026"), null);
  assert.equal(vinculoDoLancamento({ amostra: "00005372/2026" }, i).acao, "ambiguo");
});

test("lançamento importado recebe entradaId, os e codigoAmostra", () => {
  const i = indiceAmostras([ent("e1", "OS001/2026", "5372/2026")]);
  const r = vinculoDoLancamento({ amostra: "00005372/2026", os: "", codigoAmostra: "" }, i);
  assert.equal(r.acao, "vincular");
  assert.deepEqual(r.campos, { entradaId: "e1", os: "OS001/2026", codigoAmostra: "AM00005372/2026" });
});

test("campo já preenchido no lançamento não é sobrescrito", () => {
  const i = indiceAmostras([ent("e1", "OS001/2026", "5372/2026")]);
  const r = vinculoDoLancamento({ amostra: "00005372/2026", os: "OS999/2026", codigoAmostra: "" }, i);
  assert.deepEqual(r.campos, { entradaId: "e1", codigoAmostra: "AM00005372/2026" });
});

test("lançamento que já tem entradaId não é tocado", () => {
  const i = indiceAmostras([ent("e1", "OS001/2026", "5372/2026")]);
  assert.equal(vinculoDoLancamento({ amostra: "00005372/2026", entradaId: "e1" }, i).acao, "jaVinculado");
});

test("número que não existe em entrada nenhuma fica sem entrada", () => {
  const i = indiceAmostras([ent("e1", "OS001/2026", "5372/2026")]);
  assert.equal(vinculoDoLancamento({ amostra: "00009999/2026" }, i).acao, "semEntrada");
  assert.equal(vinculoDoLancamento({ amostra: "" }, i).acao, "semEntrada");
});

test("texto com vários números e o ano no fim é lido inteiro", () => {
  const i = indiceAmostras([ent("e1", "OS001/2026", "5352/5353-2026")]);
  assert.equal(i.get("5352/2026").entradaId, "e1");
  assert.equal(i.get("5353/2026").entradaId, "e1");
});

test("amostra sem ficha que já tem lançamento sai da fila", () => {
  const lan = [{ amostra: "00005372/2026", parametro: "agua-ctb" }];
  assert.equal(filaAmostras([ent("e1", "OS001/2026", "5372/2026")], lan).length, 0);
});

test("com mostrarLancadas ela volta, marcada com os cadernos lançados", () => {
  const lan = [{ amostra: "00005372/2026", parametro: "agua-ctb" }];
  const f = filaAmostras([ent("e1", "OS001/2026", "5372/2026")], lan, { mostrarLancadas: true });
  assert.equal(f.length, 1);
  assert.deepEqual(f[0].cadernosLancados, ["agua-ctb"]);
});

test("amostra sem ficha e sem lançamento continua na fila", () => {
  const f = filaAmostras([ent("e1", "OS001/2026", "5372/2026")], []);
  assert.equal(f.length, 1);
  assert.equal(f[0].semParametros, true);
});

test("amostra COM ficha continua ensaio a ensaio, mesmo tendo lançamento de outro caderno", () => {
  const e = [{ id: "e1", os: "OS001/2026", recebidoEm: "2026-03-01T10:00", tipos: ["ÁGUA"],
    amostrasLista: [{ numero: "5372/2026", codigo: "AM00005372/2026", parametros: [{ nome: "Coliformes Totais" }] }] }];
  const f = filaAmostras(e, [{ amostra: "00005372/2026", parametro: "agua-ctb" }]);
  assert.equal(f.length, 1);
  assert.equal(f[0].semParametros, false);
  assert.equal(f[0].pendentes[0].nome, "Coliformes Totais");
});

test("mesmo número repetido dentro da MESMA entrada não vira ambíguo", () => {
  const e = [{ id: "e1", os: "OS001/2026", recebidoEm: "2026-03-01T10:00", tipos: ["ÁGUA"],
    amostrasLista: [{ numero: "5372/2026", codigo: "AM00005372/2026", parametros: [] }, { numero: "5372/2026", codigo: "AM00005372/2026", parametros: [] }] }];
  assert.equal(indiceAmostras(e).get("5372/2026").entradaId, "e1");
});

test("entrada sem id não entra no índice", () => {
  const i = indiceAmostras([ent("", "OS001/2026", "5372/2026")]);
  assert.equal(i.size, 0);
  assert.equal(vinculoDoLancamento({ amostra: "00005372/2026" }, i).acao, "semEntrada");
});

test("vincular sempre traz entradaId nos campos", () => {
  const i = indiceAmostras([ent("e1", "OS001/2026", "5372/2026")]);
  const r = vinculoDoLancamento({ amostra: "00005372/2026" }, i);
  assert.equal(r.acao, "vincular");
  assert.ok(r.campos.entradaId, "campos sem entradaId gravaria vínculo vazio e repetiria toda vez");
});
