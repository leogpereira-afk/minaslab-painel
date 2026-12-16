// Mudança da jornada em 16/12/2026 (Ana): até 15/12 vale a escala de 44h
// (seg–qui 08:00–18:00, sex 08:00–17:00); a partir de 16/12, 42h (seg–qui
// 08:00–17:30, sex 08:00–17:00), sempre com almoço 12:00–13:00. Divisor 210.
import test from "node:test";
import assert from "node:assert/strict";
import {
  minutosPrevistosDoDia, fimPrevistoDoDia, minutosPrevistosDoMes, divisorDaCompetencia,
  MUDANCAS_DA_JORNADA, normalizarJornada,
} from "./ponto.js";
import { previstoCheio, saldoDoDia } from "./folhaMensal.js";
import { valorHoraExtra, linhaDaFolha } from "./folhaPagamento.js";
import { linhasHorasExtras } from "./horasExtrasPagar.js";

test("até 15/12 o previsto é o de antes; a partir de 16/12, o novo", () => {
  assert.equal(minutosPrevistosDoDia("2026-12-15"), 540, "terça 15/12: 9h");
  assert.equal(fimPrevistoDoDia("2026-12-15"), "18:00");
  assert.equal(minutosPrevistosDoDia("2026-12-16"), 510, "quarta 16/12: 8h30");
  assert.equal(fimPrevistoDoDia("2026-12-16"), "17:30");
  assert.equal(minutosPrevistosDoDia("2026-12-18"), 480, "sexta continua 8h");
  assert.equal(fimPrevistoDoDia("2026-12-18"), "17:00");
  assert.equal(minutosPrevistosDoDia("2026-12-19"), 0, "sábado");
  assert.equal(minutosPrevistosDoDia("2027-01-04"), 510);
});

test("a escala nova soma 42h por semana", () => {
  assert.equal(normalizarJornada(MUDANCAS_DA_JORNADA[0].jornada).semanaMin, 42 * 60);
});

test("o previsto de dezembro mistura as duas escalas", () => {
  // 01–15/12: 11 dias úteis (9 de seg–qui × 9h + 2 sextas × 8h) = 81h + 16h = 97h.
  // 16–31/12: 10 dias de seg–qui × 8h30 + 1 sexta (18/12) × 8h; 25/12 (sexta) é feriado.
  const esperado = (9 * 540 + 2 * 480) + (10 * 510 + 1 * 480);
  assert.equal(minutosPrevistosDoMes("2026-12"), esperado);
});

test("divisor: 220 até novembro, 210 a partir de dezembro/2026", () => {
  assert.equal(divisorDaCompetencia("2026-11"), 220);
  assert.equal(divisorDaCompetencia("2026-11", 200), 200, "o configurado vale antes da mudança");
  assert.equal(divisorDaCompetencia("2026-12"), 210);
  assert.equal(divisorDaCompetencia("2027-01", 220), 210);
});

test("Folha mensal: o dia cheio segue a data", () => {
  assert.equal(previstoCheio({ data: "2026-12-15" }), 540);
  assert.equal(previstoCheio({ data: "2026-12-16" }), 510);
  assert.equal(previstoCheio({ data: "2026-12-18" }), 480);
  assert.equal(previstoCheio({ data: "2026-12-25" }), 0, "Natal");
  // 08:00–17:30 com 1h de almoço = 8h30 → saldo zero no dia novo.
  const dia = { pessoaId: "p", data: "2026-12-16", origem: "jibble", entrada: "08:00", saida: "17:30", pausaMin: 60, trackedMin: 570 };
  assert.equal(saldoDoDia(dia), 0);
  assert.equal(saldoDoDia({ ...dia, data: "2026-12-15" }), -30, "no dia antigo, sair 17:30 é meia hora a menos");
});

test("hora extra: salário ÷ 210 a partir de dezembro", () => {
  assert.equal(valorHoraExtra(60, 2100, true, "2026-12"), 15, "1h × 2100/210 × 1,5");
  assert.equal(valorHoraExtra(60, 2200, true, "2026-11"), 15, "1h × 2200/220 × 1,5");
  assert.equal(valorHoraExtra(60, 2200, true), 15, "sem competência: o divisor de antes");
  const [l] = linhasHorasExtras({ pessoas: [{ id: "p", nome: "X", salario: 2100 }], competencia: "2026-12", pontoDia: [], movimentos: [{ pessoa_id: "p", origem: "MANUAL", data_movimento: "2026-12-10", credito_minutos: 120, debito_minutos: 0 }] });
  assert.equal(l.valorHora, 10);
  assert.equal(l.valor, 30);
  const f = linhaDaFolha({ ficha: { id: "p", nome: "X", tipoContrato: "CLT", salario: 2100 }, competencia: "2026-12", registro: { heLiberada: true }, movimentos: [{ pessoa_id: "p", origem: "MANUAL", data_movimento: "2026-12-10", credito_minutos: 120, debito_minutos: 0 }] });
  assert.equal(f.he, l.valor);
});
