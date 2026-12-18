import test from "node:test";
import assert from "node:assert/strict";
import { podeVerPatrimonio, podeCadastrarBens, podeExecutar } from "../../supabase/functions/_shared/patrimonio-acesso.mjs";

const direcao = { papel: "direcao", paginas_consulta: [] };
const equipePagina = { papel: "equipe", paginas_consulta: ["__matriz_v1", "patrimonio"] };
const equipeInventario = { papel: "equipe", paginas_consulta: ["__matriz_v1", "patrimonio/inventario"] };
const equipeSoSetores = { papel: "equipe", paginas_consulta: ["__matriz_v1", "patrimonio/setores", "patrimonio/pendencias"] };
const leitura = { papel: "leitura", paginas_consulta: ["__matriz_v1", "patrimonio"] };
const semPatrimonio = { papel: "equipe", paginas_consulta: ["__matriz_v1", "compras"] };
const legado = { papel: "equipe", paginas_consulta: ["patrimonio"] };

test("direção faz tudo", () => {
  for (const [a, t] of [["salvar", "bem"], ["salvar", "setor"], ["remover", "bem"], ["remover", "setor"], ["setoresIniciais", ""], ["foto:adicionar", ""], ["foto:remover", ""]]) {
    assert.equal(podeExecutar(direcao, a, t), true, `${a} ${t}`);
  }
});

test("equipe com Patrimônio ou Inventário cadastra e edita bens e fotos", () => {
  for (const conta of [equipePagina, equipeInventario]) {
    assert.equal(podeCadastrarBens(conta), true);
    assert.equal(podeExecutar(conta, "salvar", "bem"), true);
    assert.equal(podeExecutar(conta, "foto:adicionar", ""), true);
    assert.equal(podeExecutar(conta, "foto:remover", ""), true);
    assert.equal(podeExecutar(conta, "listar", "bem"), true);
  }
});

test("equipe não mexe em setores nem exclui bem", () => {
  for (const conta of [equipePagina, equipeInventario]) {
    assert.equal(podeExecutar(conta, "salvar", "setor"), false);
    assert.equal(podeExecutar(conta, "remover", "setor"), false);
    assert.equal(podeExecutar(conta, "remover", "bem"), false);
    assert.equal(podeExecutar(conta, "setoresIniciais", ""), false);
    assert.equal(podeExecutar(conta, "acaoInventada", "bem"), false);
  }
});

test("só consulta: leitura, equipe sem a aba Inventário", () => {
  for (const conta of [leitura, equipeSoSetores]) {
    assert.equal(podeVerPatrimonio(conta), true);
    assert.equal(podeCadastrarBens(conta), false);
    assert.equal(podeExecutar(conta, "listar", "bem"), true);
    assert.equal(podeExecutar(conta, "foto:listar", ""), true);
    assert.equal(podeExecutar(conta, "salvar", "bem"), false);
    assert.equal(podeExecutar(conta, "foto:adicionar", ""), false);
  }
});

test("sem Patrimônio liberado (ou conta antiga sem matriz) não vê nada", () => {
  for (const conta of [semPatrimonio, legado, null, {}]) {
    assert.equal(podeVerPatrimonio(conta), false);
    assert.equal(podeExecutar(conta, "listar", "bem"), false);
    assert.equal(podeExecutar(conta, "salvar", "bem"), false);
  }
});
