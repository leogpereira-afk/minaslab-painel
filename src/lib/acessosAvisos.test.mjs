import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AVISOS_PAGINAS, PERMISSOES_DISPONIVEIS, GRUPOS_PERMISSOES } from "./catalogoPermissoes.js";

test("todo aviso de Acessos é de uma página que se marca", () => {
  const noMenu = new Set(GRUPOS_PERMISSOES.flatMap((g) => g.paginas.map(([id]) => id)));
  for (const id of Object.keys(AVISOS_PAGINAS)) {
    assert.ok(PERMISSOES_DISPONIVEIS.has(id), `${id} não se libera em Acessos`);
    assert.ok(noMenu.has(id), `${id} não aparece na matriz`);
  }
});

test("grupos da Curva ABC: o servidor libera para quem tem Curva ABC ou a aba Clientes", () => {
  const sync = readFileSync(new URL("../../supabase/functions/ml-sync/index.ts", import.meta.url), "utf8");
  assert.match(sync, /fin_grupos: \["curva-abc", "curva-abc\/clientes"\]/);
});
