import test from "node:test";
import assert from "node:assert/strict";
import { enderecoDaFicha, kmDaRota } from "../../../supabase/functions/_shared/km-endereco.mjs";

test("endereço da ficha vira uma linha só, com cidade padrão Montes Claros", () => {
  assert.equal(enderecoDaFicha({ endereco: "Rua A, 10", bairro: "Centro", cep: "39400000" }), "Rua A, 10, Centro, Montes Claros - MG, 39400-000, Brasil");
  assert.equal(enderecoDaFicha({ endereco: "Rua A, 10, Centro", bairro: "centro", cidade: "Bocaiúva", uf: "MG", cep: "39.390-000" }), "Rua A, 10, Centro, Bocaiúva - MG, 39390-000, Brasil");
  assert.equal(enderecoDaFicha({ bairro: "Centro" }), "");
});

test("km da rota: metros → km com 1 casa", () => {
  assert.equal(kmDaRota({ routes: [{ distanceMeters: 7349 }] }), 7.3);
  assert.equal(kmDaRota({ routes: [] }), null);
  assert.equal(kmDaRota(null), null);
});
