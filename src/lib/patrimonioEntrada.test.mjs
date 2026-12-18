import test from "node:test";
import assert from "node:assert/strict";
import { bemDoPedido, valorUnitarioBem, unidadesDoItem, destinoSugerido, dadosBem } from "./patrimonioEntrada.js";

const item = { id: "PC-41-item-02", pedidoCodigo: "PC-41", itemNumero: 2, produto: "Banho-maria digital", especificacao: "22 L, 220 V", fornecedor: "SOLAB", valor: 5000, valorFrete: 120, quantidadeKits: 2, dataPedido: "2026-12-10", produtoId: "ML-500" };
const ir = { idIr: "IR230", tipoItem: "EQUIPAMENTO", fabricante: "SOLAB", modelo: "SL-150", numeroSerie: "SL150-22871", lote: "SL150-22871", notaFiscal: "000123", dataRecebimento: "2026-12-18T00:00:00", parecer: "ÓTIMO" };

test("valor do bem é o valor do item dividido pelas unidades, sem frete", () => {
  assert.equal(unidadesDoItem(item), 2);
  assert.equal(valorUnitarioBem(item), 2500);
  assert.equal(valorUnitarioBem({ valor: 100, quantidadeKits: 3 }), 33.33);
  assert.equal(valorUnitarioBem({ valor: 0 }), 0);
  assert.equal(unidadesDoItem({ quantidadeKits: "0" }), 1);
});

test("ficha do bem vem preenchida pelo pedido e pela inspeção", () => {
  const f = bemDoPedido({ codigo: "PC-41", item, ir });
  assert.equal(f.nomeGenerico, "BANHO-MARIA DIGITAL");
  assert.match(f.descricaoTecnica, /22 L, 220 V · Fabricante: SOLAB · Modelo: SL-150 · Série: SL150-22871/);
  assert.equal(f.nf, "000123");
  assert.equal(f.valor, "2500,00");
  assert.equal(f.dataAquisicao, "2026-12-10");
  assert.equal(f.dataRecebimento, "2026-12-18");
  assert.equal(f.statusAprovacao, "aprovado");
  assert.equal(f.condicaoRecebimento, "conforme");
  assert.equal(f.setorSigla, "");
  assert.match(f.observacao, /Origem: PC-41 item 02 · IR230 · SOLAB/);
  assert.deepEqual(f.origemPedido, { pedido: "PC-41", itemId: "PC-41-item-02", ir: "IR230", produtoBaseId: "ML-500" });
  const r = bemDoPedido({ codigo: "PC-41", item, ir: { ...ir, parecer: "RUIM" } });
  assert.equal(r.statusAprovacao, "reprovado");
  assert.equal(r.condicaoRecebimento, "nao_conforme");
});

test("destino lembrado no produto base vale mais que o tipo da inspeção", () => {
  assert.equal(destinoSugerido({ base: { destinoEntrada: "ESTOQUE" }, ir }), "ESTOQUE");
  assert.equal(destinoSugerido({ base: {}, ir }), "PATRIMONIO");
  assert.equal(destinoSugerido({ base: null, ir: { tipoItem: "INSUMO" } }), "ESTOQUE");
  assert.equal(destinoSugerido({ base: { destinoEntrada: "PATRIMONIO" }, ir: {} }), "PATRIMONIO");
});

test("dadosBem limpa textos e converte o valor", () => {
  const d = dadosBem({ ...bemDoPedido({ codigo: "PC-41", item, ir }), setorSigla: "MIC", nomeGenerico: "  Banho  " });
  assert.equal(d.nomeGenerico, "Banho");
  assert.equal(d.valor, 2500);
  assert.equal(d.setorSigla, "MIC");
  assert.equal(d.origemPedido.pedido, "PC-41");
  assert.equal("codigo" in d, false);
});
