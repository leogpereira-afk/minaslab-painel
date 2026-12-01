import test from "node:test";
import assert from "node:assert/strict";
import { linhasHorasExtras, totaisHorasExtras } from "./horasExtrasPagar.js";
import { linhaDaFolha } from "./folhaPagamento.js";

// Dados FICTÍCIOS — este repositório é público.
const maria = { id: "p1", nome: "MARIA TESTE", tipoContrato: "CLT", salario: "2200" };
const joao = { id: "p2", nome: "JOAO TESTE", vinculo: "PJ", salario: 3300 };
const semSal = { id: "p3", nome: "ANA SEM SALARIO", vinculo: "CLT" };
const saiu = { id: "p4", nome: "ZE DESLIGADO", salario: 2000, ativo: false };

// Segunda 03/11/2026: 08:00–19:00 com 1h de almoço = 10h, previsto 9h → +1h.
const dia = (pessoaId, data, entrada, saida) => ({ id: `${pessoaId}_${data}`, pessoaId, data, entrada, saida, pausaMin: 60, origem: "jibble" });
const pontoDia = [
  dia("p1", "2026-11-03", "08:00", "19:00"), // +1h
  dia("p1", "2026-11-04", "08:00", "19:00"), // +1h
  dia("p2", "2026-11-03", "08:00", "17:00"), // −1h
];
const movimentos = [
  { pessoa_id: "p2", origem: "MANUAL", data_movimento: "2026-11-10", credito_minutos: 180, debito_minutos: 0 }, // +3h
  { pessoa_id: "p1", origem: "MANUAL", data_movimento: "2026-12-05", credito_minutos: 600, debito_minutos: 0 }, // fora do mês
];

test("valor = saldo do banco no fim do mês × salário/220 × 1,5", () => {
  const ls = linhasHorasExtras({ pessoas: [maria, joao, semSal, saiu], competencia: "2026-11", pontoDia, movimentos });
  assert.deepEqual(ls.map((l) => l.nome), ["ANA SEM SALARIO", "JOAO TESTE", "MARIA TESTE"], "só ativos, por nome");
  const m = ls.find((l) => l.pessoaId === "p1");
  assert.equal(m.saldoMin, 120);
  assert.equal(m.valorHora, 10);
  assert.equal(m.valorHoraExtra, 15);
  assert.equal(m.valor, 30); // 2h × 10 × 1,5
  const j = ls.find((l) => l.pessoaId === "p2");
  assert.equal(j.vinculo, "Contrato");
  assert.equal(j.saldoMin, 120); // −1h + 3h
  assert.equal(j.valor, 45); // 2h × 15 × 1,5
});

test("sem salário é pendência (null), saldo negativo é zero", () => {
  const ls = linhasHorasExtras({ pessoas: [semSal, { ...maria, id: "p9" }], competencia: "2026-11", pontoDia: [dia("p9", "2026-11-03", "08:00", "16:00")], movimentos: [] });
  const a = ls.find((l) => l.pessoaId === "p3");
  assert.equal(a.semSalario, true);
  assert.equal(a.valor, null);
  const n = ls.find((l) => l.pessoaId === "p9");
  assert.equal(n.saldoMin, -120);
  assert.equal(n.minutosAPagar, 0);
  assert.equal(n.valor, 0);
});

test("o mesmo número da Folha de pagamento quando a HE é liberada", () => {
  const [m] = linhasHorasExtras({ pessoas: [maria], competencia: "2026-11", pontoDia, movimentos });
  const folha = linhaDaFolha({ ficha: maria, competencia: "2026-11", registro: { heLiberada: true }, pontoDia, movimentos });
  assert.equal(m.valor, folha.he);
  assert.equal(m.saldoMin, folha.bancoMin);
});

test("totais", () => {
  const ls = linhasHorasExtras({ pessoas: [maria, joao, semSal], competencia: "2026-11", pontoDia, movimentos });
  assert.deepEqual(totaisHorasExtras(ls), { pessoas: 3, aPagar: 2, semSalario: 1, minutos: 240, valor: 75 });
});
