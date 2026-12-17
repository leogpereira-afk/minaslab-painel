// 13º salário (Relação de Eventos "Tipo: 13° Salário Integral"): fica SEPARADO do
// holerite do mês, numa coluna própria, fora do Total (Ana, 17/12/2026).
// Dados FICTÍCIOS — este repositório é público.
import test from "node:test";
import assert from "node:assert/strict";
import { lerRelatorioFolha } from "./folhaContabil.js";
import { linhaDaFolha, totaisDaFolha } from "./folhaPagamento.js";

const linhas = [
  "0423 - M Lab Servicos Ltda | Pág.: | 1",
  "Relação de Eventos",
  "Período: | 12/2026 a 12/2026 | Tipo: 13° Salário Integral",
  "Evento | Colaborador | SIT | Competência | Pagamento | Referência | Valor",
  "0212 - 13o Salário Integral",
  "7 | Maria Teste | 001 | 12/2026 | 18/12/2026 | 8,00 | 2.000,00",
  "Total de Colaboradores: | 01 | 8,00 | 2.000,00",
  "0252 - Desc.13o Salário Adto",
  "7 | Maria Teste | 001 | 12/2026 | 18/12/2026 | 0,00 | 1.000,00",
  "0303 - INSS 13o Salário",
  "7 | Maria Teste | 001 | 12/2026 | 18/12/2026 | 9,00 | 155,68",
  "0393 - FGTS 13o Salário",
  "7 | Maria Teste | 001 | 12/2026 | 18/12/2026 | 8,00 | 80,00",
  "1005 - Líquido 13º Salário",
  "7 | Maria Teste | 001 | 12/2026 | 18/12/2026 | 0,00 | 844,32",
];

test("o relatório do 13º é reconhecido e fecha", () => {
  const r = lerRelatorioFolha(linhas);
  assert.equal(r.tipo, "eventos");
  assert.equal(r.decimoTerceiro, true);
  assert.equal(r.competencia, "2026-12");
  const [p] = r.pessoas;
  assert.equal(p.liquido, 844.32);
  assert.equal(p.confere, true);
});

test("folha mensal não é 13º", () => {
  assert.equal(lerRelatorioFolha(["0423 - M Lab", "Relação de Eventos", "Período: | 11/2026 a 11/2026 | Tipo: Cálculo Mensal"]).decimoTerceiro, false);
});

test("13º na linha: coluna própria, fora do Total e do Pagar M Lab", () => {
  const ficha = { id: "p1", nome: "MARIA TESTE", tipoContrato: "CLT", salario: 3000, empresaPagadora: "M Lab" };
  const registro = {
    holerites: { "0423": { liquido: 2751, confere: true } },
    decimoTerceiro: { "0423": { liquido: 844.32, confere: true } },
  };
  const l = linhaDaFolha({ ficha, competencia: "2026-12", registro });
  assert.equal(l.decimoTerceiro, 844.32);
  assert.equal(l.pagarMLab, 2751);
  assert.equal(l.total, 2751);
  const sem = linhaDaFolha({ ficha, competencia: "2026-12", registro: { holerites: registro.holerites } });
  assert.equal(sem.decimoTerceiro, null);
  assert.equal(totaisDaFolha([l, { ...sem, pessoaId: "p2" }]).decimoTerceiro, 844.32);
});
