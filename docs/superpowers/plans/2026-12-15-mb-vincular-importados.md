# Vincular os lançamentos importados às amostras — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Gravar o vínculo entre os 5.406 lançamentos importados de 2026 e as amostras das Entradas, e tirar da fila "Amostras" as amostras sem ficha que já têm lançamento.

**Architecture:** Dois helpers puros em `mb-regras.mjs` — um monta o índice `número → entrada` a partir das entradas, outro diz o que gravar num lançamento. Uma ação `vincularImportados` na Edge Function percorre os lançamentos sem `entradaId` e grava. `filaAmostras` ganha a regra de esconder a amostra sem ficha que já tem lançamento, com opção de mostrar.

**Tech Stack:** JavaScript puro em `supabase/functions/_shared/` (roda no navegador e no Deno), React 18 + Tailwind, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-15-mb-vincular-importados-design.md`

## Global Constraints

- Sem tabela nova: a gravação é no próprio registro de `mb_lancamentos`.
- Idempotente: só toca lançamento com `entradaId` vazio, e só grava campo que está vazio.
- Casamento só pelo `numero` que `normalizarAmostra` devolve (`"00005372/2026"` → `"5372/2026"`). Número em duas entradas ativas **não** é vinculado: entra no relatório como ambíguo.
- O parser é o `amostrasDaEntrada`/`amostrasDoTexto` que já existe, não um novo.
- Nada de resultado, status ou aprovação é alterado.
- Entrada cancelada ou descartada não entra no índice.
- `npm test`, `npm run lint` (0 erros; 35 avisos é a linha de base) e `npx vite build` passam antes de cada commit; `deno check` no arnês `/tmp/chk`.

## Review Focus

1. **Número de amostra em duas entradas ativas** — não pode vincular a nenhuma das duas, e tem de aparecer no relatório. Teste na Tarefa 1.
2. **Rodar a ação duas vezes** — a segunda não altera registro nenhum e reporta tudo como já vinculado. Teste na Tarefa 1.
3. **Lançamento feito no sistema (já com `entradaId`)** — não pode ser tocado nem recontado. Teste na Tarefa 1.
4. **Amostra COM ficha preenchida** — continua com a regra atual, ensaio a ensaio; não some só por ter um lançamento de outro caderno. Teste na Tarefa 2.
5. **Lançamento cujo número não existe em entrada nenhuma** — fica como está, sem `entradaId`, e é contado como sem correspondência. Teste na Tarefa 1.

---

### Task 1: Índice das entradas e o que gravar em cada lançamento

**Files:**
- Modify: `supabase/functions/_shared/mb-regras.mjs`
- Test: `src/lib/mbRegras.test.mjs`

**Interfaces:**
- Consumes: `amostrasDaEntrada`, `normalizarAmostra` de `./amostras.mjs`.
- Produces:
  - `export function indiceAmostras(entradas, { amostrasDe = amostrasDaEntrada } = {})` → `Map<string, { entradaId, os, codigo } | null>`; o valor `null` marca número ambíguo (em duas ou mais entradas não canceladas). A chave é o `numero` de `normalizarAmostra`.
  - `export function vinculoDoLancamento(l, indice)` → `{ acao: "vincular", campos: { entradaId, os?, codigoAmostra? } } | { acao: "jaVinculado" } | { acao: "ambiguo" } | { acao: "semEntrada" }`. `campos` traz só os que estão vazios no lançamento.

- [ ] **Step 1: Write the failing tests**

```js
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
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /home/claude/minaslab-painel && TZ=UTC node --test src/lib/mbRegras.test.mjs 2>&1 | grep -E "SyntaxError|^# (pass|fail)"`
Expected: FAIL — `does not provide an export named 'indiceAmostras'`.

- [ ] **Step 3: Implement `indiceAmostras` and `vinculoDoLancamento` in `mb-regras.mjs`**

Importar `normalizarAmostra` junto de `amostrasDaEntrada`. No índice, a segunda ocorrência de uma chave grava `null` e a chave fica ambígua para sempre, mesmo que apareça uma terceira vez.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /home/claude/minaslab-painel && TZ=UTC node --test src/lib/mbRegras.test.mjs 2>&1 | grep -E "^not ok|^# (pass|fail)"`
Expected: `# fail 0`

- [ ] **Step 5: Commit**

```bash
git add supabase/functions/_shared/mb-regras.mjs src/lib/mbRegras.test.mjs
git commit -m "Microbiologia: índice de amostras das entradas e vínculo do lançamento importado"
```

---

### Task 2: A fila esconde amostra sem ficha que já tem lançamento

**Files:**
- Modify: `supabase/functions/_shared/mb-regras.mjs`
- Test: `src/lib/mbRegras.test.mjs`

**Interfaces:**
- Consumes: `normalizarAmostra`, `filaAmostras` de hoje.
- Produces: `filaAmostras(entradas, lancados, opts)` aceita `opts.mostrarLancadas` (padrão `false`). Cada item de `lancados` pode trazer `parametro` além de `amostra` e `parametroFicha`. O item devolvido para amostra sem ficha ganha `cadernosLancados: string[]` (ids dos parâmetros já lançados para aquele número).

- [ ] **Step 1: Write the failing tests**

```js
test("amostra sem ficha que já tem lançamento sai da fila", () => {
  const e = [{ id: "e1", os: "OS001/2026", amostras: "5372/2026", recebidoEm: "2026-03-01T10:00", tipos: ["ÁGUA"] }];
  const lan = [{ amostra: "00005372/2026", parametro: "agua-ctb" }];
  assert.equal(filaAmostras(e, lan).length, 0);
});

test("com mostrarLancadas ela volta, marcada com os cadernos lançados", () => {
  const e = [{ id: "e1", os: "OS001/2026", amostras: "5372/2026", recebidoEm: "2026-03-01T10:00", tipos: ["ÁGUA"] }];
  const lan = [{ amostra: "00005372/2026", parametro: "agua-ctb" }];
  const f = filaAmostras(e, lan, { mostrarLancadas: true });
  assert.equal(f.length, 1);
  assert.deepEqual(f[0].cadernosLancados, ["agua-ctb"]);
});

test("amostra sem ficha e sem lançamento continua na fila", () => {
  const e = [{ id: "e1", os: "OS001/2026", amostras: "5372/2026", recebidoEm: "2026-03-01T10:00", tipos: ["ÁGUA"] }];
  assert.equal(filaAmostras(e, []).length, 1);
  assert.equal(filaAmostras(e, [])[0].semParametros, true);
});

test("amostra COM ficha continua ensaio a ensaio, mesmo tendo lançamento de outro caderno", () => {
  const e = [{ id: "e1", os: "OS001/2026", recebidoEm: "2026-03-01T10:00", tipos: ["ÁGUA"],
    amostrasLista: [{ numero: "5372/2026", codigo: "AM00005372/2026", parametros: [{ nome: "Coliformes Totais" }] }] }];
  const lan = [{ amostra: "00005372/2026", parametro: "agua-ctb" }];
  const f = filaAmostras(e, lan);
  assert.equal(f.length, 1);
  assert.equal(f[0].semParametros, false);
  assert.equal(f[0].pendentes[0].nome, "Coliformes Totais");
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /home/claude/minaslab-painel && TZ=UTC node --test src/lib/mbRegras.test.mjs 2>&1 | grep -E "^not ok|^# (pass|fail)"`
Expected: FAIL nos dois primeiros — a amostra sem ficha hoje entra na fila sempre.

- [ ] **Step 3: Add the rule to `filaAmostras`**

Montar, antes do laço, `Map<numero normalizado, Set<parametro>>` a partir de `lancados`. No ramo `semParametros`, pular quando o conjunto não está vazio e `mostrarLancadas` é falso; quando mostra, pôr `cadernosLancados` ordenado.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /home/claude/minaslab-painel && npm test 2>&1 | grep -E "^# (tests|pass|fail)"`
Expected: `# fail 0`

- [ ] **Step 5: Commit**

```bash
git add supabase/functions/_shared/mb-regras.mjs src/lib/mbRegras.test.mjs
git commit -m "Microbiologia: fila esconde amostra sem ficha que já tem lançamento"
```

---

### Task 3: Ação de manutenção e os dois botões na tela

**Files:**
- Modify: `supabase/functions/ml-microbiologia/index.ts`
- Modify: `src/services/microbiologia.js`
- Modify: `src/components/laboratorio/microbiologia/Microbiologia.jsx`

**Interfaces:**
- Consumes: `indiceAmostras`, `vinculoDoLancamento` da Tarefa 1; `filaAmostras(…, { mostrarLancadas })` da Tarefa 2.
- Produces:
  - Ação `vincularImportados` (só direção) → `{ ok: true, relatorio: { vinculados, jaVinculados, ambiguos, semEntrada, total } }`.
  - `export const vincularImportados = () => chamar("vincularImportados")` em `src/services/microbiologia.js`.

A ação lê todas as entradas não apagadas e todos os `mb_lancamentos` não apagados, monta o índice uma vez, e grava só os lançamentos cujo `vinculoDoLancamento` devolve `acao: "vincular"`, mesclando `campos` no registro. Uma linha em `mb_auditoria` com a ação `VINCULOU_IMPORTADOS` e o relatório. Em `painel`, passar `parametro` junto de `amostra` e `parametroFicha` para `filaAmostras` (hoje, linha 220) e repassar `mostrarLancadas` vindo do corpo.

Na tela, ao lado do contador da fila: um botão "ver as já lançadas" que recarrega o painel com `mostrarLancadas`, e o cartão dessas amostras mostra "já lançado: " com os nomes dos cadernos de `cadernosLancados`. O botão "Vincular importados" fica junto do "Importar cadernos 2026", visível só para a direção, e mostra o relatório num `Aviso` ao terminar.

- [ ] **Step 1: Implement the action, the service call and the screen**

- [ ] **Step 2: Verify the Edge Function type-checks**

Run: `cd /home/claude/minaslab-painel && python3 - <<'PY'
s=open("supabase/functions/ml-microbiologia/index.ts",encoding="utf-8").read()
s=s.replace('import "jsr:@supabase/functions-js/edge-runtime.d.ts";\nimport { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";','// deno-lint-ignore no-explicit-any\nconst createClient = (..._a: any[]): any => null;')
open("/tmp/chk/fn/index.ts","w",encoding="utf-8").write(s)
PY
cp supabase/functions/_shared/*.mjs /tmp/chk/_shared/ && (cd /tmp/chk/fn && deno check index.ts)`
Expected: sem erro de TS.

- [ ] **Step 3: Verify tests, lint and build**

Run: `cd /home/claude/minaslab-painel && npm test 2>&1 | grep -E "^# (tests|pass|fail)" && npm run lint 2>&1 | grep problems && npx vite build 2>&1 | tail -1`
Expected: `# fail 0`, `0 errors`, `✓ built`.

- [ ] **Step 4: Look at the fila in the harness**

Monta `harness.html` + `src/harness.jsx` com `window.fetch` simulado devolvendo uma fila com uma amostra sem ficha e `cadernosLancados`, roda o vite na 5199 e tira o print com o Playwright. Confere que o botão "ver as já lançadas" aparece e que o cartão mostra os cadernos. Apaga `harness.html` e `src/harness.jsx` antes do commit.

- [ ] **Step 5: Commit**

```bash
git add supabase/functions/ml-microbiologia/index.ts src/services/microbiologia.js src/components/laboratorio/microbiologia/Microbiologia.jsx
git commit -m "Microbiologia: ação de vincular os lançamentos importados às entradas"
```

---

## Depois do plano

Abrir o PR e **pedir autorização antes do merge** — merge na main publica em produção.

Depois do merge e da publicação, rodar a ação uma vez com o login da direção e relatar os números: pela conta de 15/12/2026, a fila deve cair de 889 para cerca de 382 amostras.
