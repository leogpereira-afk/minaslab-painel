import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parseFichaColeta, paraEntrada, normalizarAmostra, amostrasDoTexto, textoDasAmostras, tipoDaMatriz, analiseInterna, mesclarAmostras,
} from "./fichaColeta.js";

// Fixtures: texto com posição tirado de uma Ficha de Coleta real do GerenciaLab,
// com cliente, endereço e pessoas trocados por dados fictícios (repositório público).
const ler = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8"));

test("lê a ficha de coleta de uma amostra (Solo)", () => {
  const f = parseFichaColeta(ler("ficha-solo.json"));
  assert.equal(f.numeroOs, "OS01926/2026");
  assert.equal(f.contrato, "00000999/2026");
  assert.equal(f.amostras.length, 1);
  const a = f.amostras[0];
  assert.equal(a.referencia, "AM00005346/2026");
  assert.equal(a.grupo, "Solo");
  assert.equal(a.matriz, "Solo");
  assert.equal(a.descricao, "Areia de quadra");
  assert.equal(a.dataColeta, "2026-12-10T10:00");
  assert.deepEqual(a.parametros, [{ nome: "Larva Migrans Cutânea", indice: 2, interno: true }]);
  assert.equal(a.recebidoPor, "Vanessa Exemplo da Silva");
  assert.equal(a.recebidoEm, "2026-12-11T13:50");
  assert.equal(a.temperatura, "26 ºC");
  assert.deepEqual(f.avisos, []);
});

test("lê várias amostras e separa parâmetros internos e externos pelo índice", () => {
  const f = parseFichaColeta(ler("ficha-agua-2.json"));
  assert.deepEqual(f.amostras.map((a) => a.referencia), ["AM00005346/2026", "AM00005347/2026"]);
  assert.equal(f.amostras[1].descricao, "Água de torneira");
  assert.deepEqual(f.amostras[0].parametros, [
    { nome: "Coliformes totais", indice: 1, interno: true },
    { nome: "Escherichia coli", indice: 1, interno: true },
    { nome: "pH (a 25,0 ºC)", indice: 2, interno: true },
    { nome: "Chumbo total", indice: 4, interno: false },
  ]);
});

test("índice do laboratório: 1 a 3 interno, 4 a 7 externo", () => {
  assert.equal(analiseInterna(1), true);
  assert.equal(analiseInterna(3), true);
  assert.equal(analiseInterna(4), false);
  assert.equal(analiseInterna(7), false);
  assert.equal(analiseInterna(null), null);
  assert.equal(analiseInterna(9), null);
});

test("vira entrada de amostra: OS no padrão do painel, amostras em lista, recebimento e tipo", () => {
  const e = paraEntrada(parseFichaColeta(ler("ficha-agua-2.json")), { arquivo: "ficha_coleta-1949.pdf" });
  assert.equal(e.os, "OS001926/2026");
  assert.deepEqual(e.amostrasLista.map((a) => a.numero), ["5346/2026", "5347/2026"]);
  assert.equal(e.amostrasLista[0].codigo, "AM00005346/2026");
  assert.equal(e.amostrasLista[0].parametros.length, 4);
  assert.equal(e.amostras, "5346/5347-2026");
  assert.equal(e.recebidoEm, "2026-12-11T13:50");
  assert.deepEqual(e.recebidoPor, ["VANESSA"]);
  assert.deepEqual(e.tipos, ["ÁGUA"]);
  assert.equal(e.fichaColeta.contrato, "00000999/2026");
  assert.equal(e.fichaColeta.temperatura, "26 ºC");
  assert.equal(e.fichaColeta.arquivo, "ficha_coleta-1949.pdf");
});

test("tipo de análise pela matriz da ficha", () => {
  assert.equal(tipoDaMatriz("Solo"), "SOLO");
  assert.equal(tipoDaMatriz("Água para consumo humano"), "ÁGUA");
  assert.equal(tipoDaMatriz("Agua bruta"), "ÁGUA");
  assert.equal(tipoDaMatriz("Alimentos"), "ALIMENTO");
  assert.equal(tipoDaMatriz("Efluente"), "EFLUENTE");
  assert.equal(tipoDaMatriz("Ar ambiente"), "AR");
  assert.equal(tipoDaMatriz("Superfície"), null);
});

test("número da amostra digitado: só o número, com ano ou o código inteiro", () => {
  const esperado = { numero: "4426/2026", codigo: "AM00004426/2026" };
  assert.deepEqual(normalizarAmostra("4426/2026"), esperado);
  assert.deepEqual(normalizarAmostra("4426", 2026), esperado);
  assert.deepEqual(normalizarAmostra(" am00004426/2026 "), esperado);
  assert.deepEqual(normalizarAmostra("0004426/2026"), esperado);
  assert.deepEqual(normalizarAmostra("4426-2026"), esperado);
  assert.equal(normalizarAmostra("4426"), null); // sem ano não dá para completar
  assert.equal(normalizarAmostra("abc"), null);
  assert.equal(normalizarAmostra("123456789/2026"), null);
});

test("texto antigo do campo vira lista (sem repetir) e a lista vira texto", () => {
  assert.deepEqual(amostrasDoTexto("5098/5099/5100/5101/5102-2026").numeros, ["5098/2026", "5099/2026", "5100/2026", "5101/2026", "5102/2026"]);
  assert.deepEqual(amostrasDoTexto("4426/2026").numeros, ["4426/2026"]);
  assert.deepEqual(amostrasDoTexto("5279/5280/5281/2026").numeros, ["5279/2026", "5280/2026", "5281/2026"]);
  const dup = amostrasDoTexto("1861/1862/1864/1864-2026");
  assert.deepEqual(dup.numeros, ["1861/2026", "1862/2026", "1864/2026"]);
  assert.match(dup.avisos.join(" "), /1864\/2026.*repetid/);
  // sem ano no texto: usa o ano do recebimento
  assert.deepEqual(amostrasDoTexto("5218/5219", 2026).numeros, ["5218/2026", "5219/2026"]);
  assert.equal(amostrasDoTexto("5218/5219").numeros.length, 0);
  assert.deepEqual(amostrasDoTexto("").numeros, []);
  // cada amostra com o seu ano
  assert.deepEqual(amostrasDoTexto("574/2026,575/2026, 576/2026").numeros, ["574/2026", "575/2026", "576/2026"]);
  assert.deepEqual(amostrasDoTexto("10/2025 · 4426/2026").numeros, ["10/2025", "4426/2026"]);
  assert.deepEqual(amostrasDoTexto("5256/5257//2026").numeros, ["5256/2026", "5257/2026"]);
  assert.deepEqual(amostrasDoTexto("4996/4997/4998/2026.").numeros, ["4996/2026", "4997/2026", "4998/2026"]);

  assert.equal(textoDasAmostras([{ numero: "5098/2026" }, { numero: "5099/2026" }]), "5098/5099-2026");
  assert.equal(textoDasAmostras([{ numero: "4426/2026" }]), "4426/2026");
  assert.equal(textoDasAmostras([{ numero: "10/2025" }, { numero: "4426/2026" }]), "10/2025 · 4426/2026");
  assert.equal(textoDasAmostras([]), "");
});

test("adicionar amostra: não duplica e guarda o que a ficha trouxe", () => {
  const lista = [{ numero: "4426/2026", codigo: "AM00004426/2026", parametros: [{ nome: "Coliformes totais", indice: 1, interno: true }] }];
  const r = mesclarAmostras(lista, [{ numero: "4426/2026", codigo: "AM00004426/2026", parametros: [] }, { numero: "4427/2026", codigo: "AM00004427/2026" }]);
  assert.deepEqual(r.map((a) => a.numero), ["4426/2026", "4427/2026"]);
  assert.equal(r[0].parametros.length, 1); // o que já tinha parâmetros não é apagado por uma digitação
});
