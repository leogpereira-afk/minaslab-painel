import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TIPOS, FORMULARIOS, MEIOS, meioPorId, prefixoDo, proximoLote, lerLote, situacaoValidade, somarDias, conferirCqa,
  incoerencias, perdaVolume, sensibilidadeConfirmada, lotesDoTexto, conferirLotesCqa, lotesEstoque, reagenteDoEstoque,
} from "../../supabase/functions/_shared/cqa-regras.mjs";

test("oito formulários do CQA, cada um com o código da pasta", () => {
  assert.equal(TIPOS.length, 8);
  assert.deepEqual(TIPOS.map((t) => t.formulario), ["CQA-LAB-008", "CQA-LAB-001", "CQA-LAB-005", "CQA-LAB-006", "CQA-LAB-007", "CQA-LAB-009", "CQA-LAB-040", "CQA-LAB-068"]);
  for (const t of TIPOS) assert.ok(FORMULARIOS[t.id]?.length, t.id);
  assert.equal(new Set(MEIOS.map((m) => m.id)).size, MEIOS.length);
});

test("lote interno: continua a numeração do prefixo no ano (MEI PCA 022/2026 → 023)", () => {
  assert.deepEqual(lerLote("MEI PCA 022/2026"), { prefixo: "MEI PCA", n: 22, ano: 2026 });
  const regs = [{ loteInterno: "MEI PCA 022/2026" }, { loteInterno: "MEI PCA 3/2026" }, { loteInterno: "MEI EC 018/2026" }, { loteInterno: "MEI PCA 040/2025" }];
  assert.equal(proximoLote(regs, "MEI PCA", 2026), "MEI PCA 023/2026");
  assert.equal(proximoLote(regs, "MEI PCA", 2027), "MEI PCA 001/2027");
  assert.equal(prefixoDo({ tipo: "MEIO", meio: "pca" }), "MEI PCA");
  assert.equal(prefixoDo({ tipo: "AGUA" }), "AP");
  assert.equal(prefixoDo({ tipo: "ESTERILIZACAO" }), "EST MA");
});

test("validade como na FM-LAB-077: ≥ 10 dias apto, 1 a 9 para vencer, 0 ou menos vencido", () => {
  assert.equal(situacaoValidade("2026-12-30", "2026-12-14").chave, "apto");
  assert.equal(situacaoValidade("2026-12-20", "2026-12-14").chave, "vencer");
  assert.equal(situacaoValidade("2026-12-20", "2026-12-14").dias, 6);
  assert.equal(situacaoValidade("2026-12-14", "2026-12-14").rotulo, "Vence hoje");
  assert.equal(situacaoValidade("2026-12-01", "2026-12-14").chave, "vencido");
  assert.equal(somarDias("2026-12-01", 30), "2026-12-31");
  assert.equal(meioPorId("trypan").dias, 14);
});

const meioOk = {
  tipo: "MEIO", meio: "pca", preparadoEm: "2026-12-01", volume: "1000 mL", esterilizado: "SIM", integridade: "C", validade: "2026-12-30",
  reagentes: [{ produto: "AGAR METODO PADRAO (PCA)", lote: "606263", validade: "2029-06-26" }], condicao: "APROVADO", controleNegativo: "NEGATIVO", controlePositivo: "POSITIVO",
};

test("preparo de meio completo grava; obrigatórios em branco não", () => {
  assert.deepEqual(conferirCqa(meioOk), []);
  const e = conferirCqa({ ...meioOk, volume: "", reagentes: [], condicao: "" });
  assert.ok(e.some((x) => /Volume preparado/.test(x)));
  assert.ok(e.some((x) => /Reagentes/.test(x)));
  assert.ok(e.some((x) => /Condição do lote/.test(x)));
});

test("reagente vencido no dia do preparo e validade antes do preparo bloqueiam", () => {
  const e = conferirCqa({ ...meioOk, reagentes: [{ produto: "CALDO TRIPTONA", lote: "267078", validade: "2026-11-30" }] });
  assert.ok(e.some((x) => /vencido no dia do preparo/.test(x)));
  assert.ok(conferirCqa({ ...meioOk, validade: "2026-11-01" }).some((x) => /Validade do lote não pode ser antes/.test(x)));
});

test("não aprova lote com controle trocado, água com crescimento ou perda de volume", () => {
  assert.ok(incoerencias({ ...meioOk, controleNegativo: "POSITIVO" }).length);
  assert.deepEqual(incoerencias({ ...meioOk, controleNegativo: "POSITIVO", condicao: "REPROVADO" }), []);
  assert.ok(perdaVolume({ volumeFrasco: 100, volumeMedido: 95 }));
  assert.equal(perdaVolume({ volumeFrasco: 100, volumeMedido: 97 }), false);
  const agua = { tipo: "AGUA", condicao: "APROVADO", contagem: 2, ph: "INCOLOR" };
  assert.ok(incoerencias(agua).some((x) => /crescimento/.test(x)));
});

test("kit LAL: λ positivo nos 4 ensaios confirma a sensibilidade", () => {
  const ok = { "1/1": ["P", "P", "P", "P"], "1/2": ["P", "P", "P", "P"], "1/4": ["P", "P", "P", "P"], "1/8": ["P", "P", "P", "P"] };
  assert.equal(sensibilidadeConfirmada(ok), true);
  assert.equal(sensibilidadeConfirmada({ ...ok, "1/8": ["P", "N", "P", "P"] }), false);
});

test("caderno: lote do meio é conferido no CQA (reprovado e vencido bloqueiam; fora do CQA só avisa)", () => {
  assert.deepEqual(lotesDoTexto("MEI PCA 022/2026 / MEI EC 018/2026"), ["MEI PCA 022/2026", "MEI EC 018/2026"]);
  const cqa = [
    { loteInterno: "MEI PCA 022/2026", condicao: "APROVADO", situacao: "CONFERIDO", validade: "2026-12-30" },
    { loteInterno: "MEI EC 018/2026", condicao: "REPROVADO", situacao: "CONFERIDO", validade: "2027-01-06" },
    { loteInterno: "MEI CV 016/2026", condicao: "APROVADO", situacao: "CONFERIDO", validade: "2026-12-24" },
    { loteInterno: "MEI VRBG 019/2026", condicao: "APROVADO", situacao: "AGUARDANDO", validade: "2027-01-02" },
  ];
  const r = conferirLotesCqa("mei pca 022/2026, MEI EC 018/2026; MEI CV 016/2026 / MEI VRBG 019/2026 / LAURYL-X", cqa, "2026-12-27T10:00");
  assert.deepEqual(r.map((x) => x.nivel), ["ok", "erro", "erro", "alerta", "pendente"]);
});

test("estoque: só o grupo do campo, o meio certo primeiro e o que vence antes na frente", () => {
  const lotes = [
    { id: "1", grupo: "MEIO DE CULTURA", produto: "AGAR METODO PADRAO (PCA)", lote: "612101", validade: "2029-12-10", codigoID: "ML-419", fornecedor: "NETLAB" },
    { id: "2", grupo: "MEIO DE CULTURA", produto: "AGAR METODO PADRAO (PCA)", lote: "606263", validade: "2029-06-26", codigoID: "ML-199", fornecedor: "KASVI" },
    { id: "3", grupo: "MEIO DE CULTURA", produto: "AGAR XLD", lote: "510312", validade: "2028-10-31" },
    { id: "4", grupo: "MRC", produto: "E. coli", lote: "MRCEL2-11", validade: "2027-04-09" },
  ];
  const r = lotesEstoque(lotes, "reagente", { termos: meioPorId("pca").estoque, hoje: "2026-12-14" });
  assert.deepEqual(r.map((l) => l.id), ["2", "1", "3"]);
  assert.deepEqual(lotesEstoque(lotes, "cepa").map((l) => l.id), ["4"]);
  assert.deepEqual(reagenteDoEstoque(lotes[1]), { produto: "AGAR METODO PADRAO (PCA)", fornecedor: "KASVI", lote: "606263", codigo: "ML-199", validade: "2029-06-26", estoqueId: "2", quantidade: "" });
});

import { limparCqa } from "../../supabase/functions/_shared/cqa-regras.mjs";
test("o servidor guarda só os campos do formulário, no formato certo", () => {
  const r = limparCqa("MEIO", { meio: "pca", hack: "x", ph: "7,02", preparadoEm: "2026-12-01T10:00", condicao: "TALVEZ", reagentes: [{ produto: "PCA", lote: "1", validade: "2029-06-26", extra: 1 }, { produto: "" }] });
  assert.equal(r.hack, undefined);
  assert.equal(r.ph, 7.02);
  assert.equal(r.preparadoEm, "2026-12-01");
  assert.equal(r.condicao, "");
  assert.equal(r.reagentes.length, 1);
  assert.equal(r.reagentes[0].extra, undefined);
  const k = limparCqa("KIT_LAL", { grade: { "1/8": ["P", "X", "N", "P"] } });
  assert.deepEqual(k.grade["1/8"], ["P", "", "N", "P"]);
});

import { siglaCepa } from "../../supabase/functions/_shared/cqa-regras.mjs";
test("cultura: cada cepa tem a sua sequência de lote", () => {
  assert.equal(siglaCepa("E.coli MRCEL2-11"), "ECOLI");
  assert.equal(siglaCepa("B. subtillis MRCBS1-02"), "BSUBTILL");
  assert.equal(prefixoDo({ tipo: "CULTURA", cepaNome: "S.aureus MRCSA3-04" }), "CQ CET SAUREUS");
});

import { chaveAmostra, lancamentoUsa } from "../../supabase/functions/_shared/cqa-regras.mjs";
test("vínculo com as amostras: mesmo número em formatos diferentes; lote do meio ou da cepa", () => {
  assert.equal(chaveAmostra("00000019/2026"), "19/2026");
  assert.equal(chaveAmostra("19 / 2026"), "19/2026");
  const pca = { loteInterno: "MEI PCA 022/2026" }, cepa = { loteCepa: "MRCEL2-11" };
  assert.equal(lancamentoUsa({ lotes: "MEI PCA 022/2026 / MEI EC 018/2026" }, pca), true);
  assert.equal(lancamentoUsa({ lotes: "MEI PCA 023/2026" }, pca), false);
  assert.equal(lancamentoUsa({ cepas: "P: E. coli MRCEL2-11 · N: S. aureus MRCSA3-03" }, cepa), true);
});

import { limparImportado, limparUso } from "../../supabase/functions/_shared/cqa-regras.mjs";
test("importação: só aceita registros com id da importação, e guarda o rastro da planilha", () => {
  assert.equal(limparImportado({ tipo: "MEIO", id: "qualquer" }), null);
  const r = limparImportado({ tipo: "MEIO", id: "cqa-imp-0123456789ab", meio: "pca", loteInterno: "MEI PCA 022/2026", situacao: "CONFERIDO", conferidoPorNome: "Lidyane", arquivo: "x.xlsx", aba: "022-2026", pendencias: ["a"], hack: 1, preparadoPor: "alguem" });
  assert.equal(r.preparadoPor, "importacao");
  assert.equal(r.conferidoPor, "planilha");
  assert.equal(r.hack, undefined);
  assert.deepEqual(r.pendencias, ["a"]);
  assert.deepEqual(limparUso({ id: "cqa-imp-0123456789ab", amostras: [{ amostra: "19/2026", caderno: "AGUA · X", data: "2026-01-07", z: 1 }, { amostra: "" }] }).amostras, [{ amostra: "19/2026", caderno: "AGUA · X", data: "2026-01-07" }]);
});

import { numerarFaltantes, duplicarCqa } from "../../supabase/functions/_shared/cqa-regras.mjs";
test("ID do CQA: 1, 2, 3… por formulário e ano, na ordem do preparo, continuando do maior", () => {
  const regs = [
    { id: "a", tipo: "MEIO", preparadoEm: "2026-03-01", loteInterno: "MEI PCA 003/2026" },
    { id: "b", tipo: "MEIO", preparadoEm: "2026-01-10", loteInterno: "MEI PCA 001/2026" },
    { id: "c", tipo: "AGUA", preparadoEm: "2026-02-01" },
    { id: "d", tipo: "MEIO", preparadoEm: "2027-01-05" },
    { id: "e", tipo: "MEIO", preparadoEm: "2026-02-01", numero: 7 },
  ];
  assert.deepEqual(numerarFaltantes(regs).map((x) => [x.id, x.numero]), [["b", 8], ["c", 1], ["a", 9], ["d", 1]]);
  assert.deepEqual(numerarFaltantes(regs.filter((r) => r.numero == null).map((r, i) => ({ ...r, numero: i + 1 }))), []);
});

test("duplicar: leva meio, volume e reagentes; deixa em branco lote, datas e resultados", () => {
  const r = { tipo: "MEIO", meio: "pca", volume: "1000 mL", esterilizado: "SIM", equipamento: "LAB042", loteInterno: "MEI PCA 022/2026", preparadoEm: "2026-12-01", validade: "2026-12-30",
    reagentes: [{ produto: "PCA", lote: "606263", validade: "2029-06-26" }], condicao: "APROVADO", controleNegativo: "NEGATIVO", integridade: "C", ph: 7.0, cepas: "E.coli MRCEL2-11", numero: 22, id: "x", situacao: "CONFERIDO" };
  const d = duplicarCqa(r, "2026-12-15");
  assert.equal(d.meio, "pca");
  assert.equal(d.volume, "1000 mL");
  assert.deepEqual(d.reagentes, r.reagentes);
  assert.notEqual(d.reagentes, r.reagentes);
  assert.equal(d.preparadoEm, "2026-12-15");
  for (const k of ["loteInterno", "validade", "condicao", "controleNegativo", "integridade", "ph", "numero", "id", "situacao"]) assert.equal(d[k], undefined, k);
  const c = duplicarCqa({ tipo: "CULTURA", cepa: "cqa-1", cepaNome: "E.coli MRCEL2-11", meio: "MEI BHIA 003/2026", morfologia: "C" }, "2026-12-15");
  assert.equal(c.cepaNome, "E.coli MRCEL2-11");
  assert.equal(c.morfologia, undefined);
});

import { padraoFormulario } from "../../supabase/functions/_shared/cqa-regras.mjs";
test("cada formulário do CQA tem código, título e revisão da planilha", () => {
  assert.deepEqual(padraoFormulario("MEIO"), { codigo: "CQA-LAB-008", titulo: "CONTROLE DE QUALIDADE DE PREPARO DE MEIOS DE CULTURA PARA ANÁLISE", revisao: "01", emissao: "2024-12-29", extra: "Controle de Qualidade Analítica – CQA" });
  assert.equal(padraoFormulario("AGUA").revisao, "01");
  assert.equal(padraoFormulario("DESPIRO").revisao, "00");
  for (const t of TIPOS) assert.ok(t.titulo && t.revisao && t.dataRevisao, t.id);
});
