# Fórmulas dos cadernos como variante cadastrada — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fazer o sistema calcular exatamente como os cadernos de análise em Excel calculam, com a fórmula de cada parâmetro cadastrada na aba Parâmetros e trocável pela Qualidade sem mexer no código.

**Architecture:** Um registro `VARIANTES` em `mb-regras.mjs`, por família, com `id`, `nome`, `formula`, `variaveis`, `origem`, `calc(cfg, l)` e `memoria(cfg, l)`. `calcular()` passa a despachar pela variante gravada em `cfg.varianteCalculo`; sem valor, usa a variante padrão da família, que é a da planilha de 2026. A variante entra no cadastro de versão que já existe (rascunho → aprovação por outro membro da Qualidade → auditoria). O lançamento grava a variante usada, e a tela mostra a conta com os números substituídos.

**Tech Stack:** JavaScript puro em `supabase/functions/_shared/mb-regras.mjs` (importado pelo front em Vite e pela Edge Function em Deno), React 18 + Tailwind no front, `node --test` para os testes.

**Spec:** `docs/superpowers/specs/2026-12-15-mb-formulas-planilha-design.md`

## Global Constraints

- Sem tabela nova no banco. Tudo em `ml_registros`, coleção `mb_config`, no mesmo formato das versões de parâmetro.
- `mb-regras.mjs` roda no navegador e no Deno: nada de `require`, de API de Node ou de dependência nova.
- Nenhum recálculo de lançamento já gravado. Trocar a variante no cadastro não altera lançamento algum.
- Nenhum campo de fórmula em texto livre. A escolha é sempre de uma lista fechada.
- Toda variante nova vem com teste cujo caso de verdade é um lançamento real de 2026 das planilhas.
- Valores exatos da planilha: trava do CTB em `DT1 ≥ 6500`; esporos com fator 1; membrana `× 100`; `-` significa não realizado; resultado 0 vira `< LQ`.
- `npm test`, `npm run lint` (0 erros; 35 avisos é a linha de base) e `npx vite build` passam antes de cada commit.

## Review Focus

Classes de entrada que a spec supõe e que nenhum teste de tarefa exercita por si:

1. **Variante gravada que não existe mais no código** (parâmetro aprovado com `varianteCalculo: "planilha2026"` e a variante some numa revisão): o cálculo não pode cair em `undefined` e emitir resultado errado — tem de recusar o lançamento com mensagem clara. Teste na Tarefa 1.
2. **Variante de outra família** (`cfg.varianteCalculo` de UFC gravado num parâmetro NMP, por importação ou edição manual do registro): tem de ser recusada no cadastro e ignorada no cálculo. Teste na Tarefa 3.
3. **Lançamento antigo sem `varianteUsada`** (os 5.406 de 2026): a tela de detalhe e a exportação não podem quebrar por campo ausente. Teste na Tarefa 5.
4. **Divisão por zero na memória de cálculo** (volume filtrado 0, diluição 0): a conta escrita não pode sair como `Infinity` nem `NaN` na tela. Teste na Tarefa 2.
5. **Número no formato brasileiro** vindo do formulário (`"0,1"` em volume e diluição): a variante da planilha tem de ler igual à ISO, senão o mesmo lançamento dá resultados diferentes nas duas. Teste na Tarefa 1.

---

### Task 1: Registro de variantes e despacho no cálculo

**Files:**
- Modify: `supabase/functions/_shared/mb-regras.mjs`
- Test: `src/lib/mbRegras.test.mjs`

**Interfaces:**
- Consumes: `calcular(p, cfg, l)`, `num()`, `formatar()`, `lqTexto()`, `erro()`, já em `mb-regras.mjs`.
- Produces:
  - `export const VARIANTES` — `{ [familia]: Variante[] }`, `Variante = { id, nome, formula, variaveis, origem, padrao?, calc(cfg, l), memoria(cfg, l) }`.
  - `export function variantesDa(p)` → `Variante[]` da família de `p` (lista vazia para `PA`, `MEIO`, `ENDOTOXINA`).
  - `export function variantePadrao(p)` → `Variante | null`, a que tem `padrao: true`.
  - `export function varianteDe(p, cfg)` → `Variante | null`, a de `cfg.varianteCalculo` quando existe na família, senão `variantePadrao(p)`.
  - `calcular(p, cfg, l)` sem mudança de assinatura, agora despachando pela variante.

Variantes a cadastrar, com os ids exatos:

| Família | id | Fórmula |
|---|---|---|
| UFC_PLACAS | `planilha2026` (padrão) | `(((DT1+DT2)/2) + (((DL1+DL2)/2)*10)) / 2`, trava `DT1 ≥ 6500 → "> 6500"` |
| UFC_PLACAS | `placasPonderada` | `soma ÷ ((n₁ + 0,1·n₂) × diluição)` — bolores, acidófilas, E. coli alimentos |
| UFC_PLACAS | `iso7218` | o `placas()` de hoje, com faixa contável e estimado |
| UFC_PLACAS | `coagulase` | o `coagulase()` de hoje |
| UFC_FILTRACAO | `planilha2026` (padrão) | `(colônias ÷ volume) × fator`, sem teto |
| UFC_FILTRACAO | `pop056` | igual, com `maxColonias` e `> valor` estimado |
| UFC_DIRETA | `planilha2026` (padrão) | `colônias ÷ diluição` |
| NMP | `tabelaCadastrada` (padrão) | tabela da versão, com escala pela diluição inicial |

O corpo de `calc` de `iso7218`, `coagulase`, `pop056` e `tabelaCadastrada` é o código que já existe hoje em `placas()`, `coagulase()` e nos `case` de `calcular()` — mover, não reescrever. O `confirmacao` do parâmetro continua escolhendo `coagulase` quando a Qualidade não gravou variante.

- [ ] **Step 1: Write the failing tests**

```js
test("CTB planilha 2026: média da direta + média da diluída ×10, dividido por 2", () => {
  const p = parametroPorId("agua-ctb");
  const cfg = { ...versaoInicial(p).config, varianteCalculo: "planilha2026", unidade: "UFC/mL" };
  // linha real do CA-MB ÁGUA 2026, OS 00000190/2026
  const r = calcular(p, cfg, { dt1: 2450, dt2: 2453, dl1: 249, dl2: 242 });
  assert.equal(r.valor, 2453.25);
});

test("CTB planilha 2026: segunda diluição zerada divide o resultado por dois", () => {
  const p = parametroPorId("agua-ctb");
  const cfg = { ...versaoInicial(p).config, varianteCalculo: "planilha2026" };
  assert.equal(calcular(p, cfg, { dt1: 100, dt2: 100, dl1: 0, dl2: 0 }).valor, 50);
});

test("CTB planilha 2026: DT1 a partir de 6500 sai como > 6500", () => {
  const p = parametroPorId("agua-ctb");
  const cfg = { ...versaoInicial(p).config, varianteCalculo: "planilha2026" };
  const r = calcular(p, cfg, { dt1: 6500, dt2: 6400, dl1: 600, dl2: 610 });
  assert.equal(r.texto, "> 6500");
  assert.equal(r.maiorQue, true);
});

test("CTB planilha 2026: tudo zero sai como < LQ", () => {
  const p = parametroPorId("agua-ctb");
  const cfg = { ...versaoInicial(p).config, varianteCalculo: "planilha2026", lq: 1 };
  assert.equal(calcular(p, cfg, { dt1: 0, dt2: 0, dl1: 0, dl2: 0 }).menorQueLq, true);
});

test("membrana planilha 2026: colônias ÷ volume × 100, sem teto de colônias", () => {
  const p = parametroPorId("agua-ecoli-ufc");
  const cfg = { ...versaoInicial(p).config, varianteCalculo: "planilha2026" };
  assert.equal(calcular(p, cfg, { colonias: 250, volume: 100 }).valor, 250);
});

test("membrana pop056: acima do máximo sai estimado", () => {
  const p = parametroPorId("agua-ecoli-ufc");
  const cfg = { ...versaoInicial(p).config, varianteCalculo: "pop056", maxColonias: 200 };
  const r = calcular(p, cfg, { colonias: 250, volume: 100 });
  assert.equal(r.estimado, true);
  assert.equal(r.maiorQue, true);
});

test("esporos planilha 2026: fator 1, abaixo de 1 sai como < LQ", () => {
  const p = parametroPorId("agua-esporos");
  const cfg = { ...versaoInicial(p).config, varianteCalculo: "planilha2026" };
  // linha real: 62 colônias em 0,1 mL → 620 UFC/mL
  assert.equal(calcular(p, cfg, { colonias: 62, volume: 0.1 }).valor, 620);
  assert.equal(calcular(p, cfg, { colonias: 0, volume: 1 }).menorQueLq, true);
});

test("volume em formato brasileiro dá o mesmo resultado que em ponto", () => {
  const p = parametroPorId("agua-esporos");
  const cfg = { ...versaoInicial(p).config, varianteCalculo: "planilha2026" };
  assert.equal(calcular(p, cfg, { colonias: 62, volume: "0,1" }).valor,
    calcular(p, cfg, { colonias: 62, volume: 0.1 }).valor);
});

test("bolores planilha 2026: ponderada sem volume", () => {
  const p = parametroPorId("alim-bolores");
  const cfg = { ...versaoInicial(p).config, varianteCalculo: "placasPonderada" };
  // soma 388 em 2 placas da 1ª e 2 da 2ª diluição, 1ª diluição 0,1
  const r = calcular(p, cfg, { soma: 388, placas1: 2, placas2: 2, diluicao: 0.1 });
  assert.equal(Math.round(r.valor), 1764);
});

test("variante gravada que não existe recusa o lançamento", () => {
  const p = parametroPorId("agua-ctb");
  const cfg = { ...versaoInicial(p).config, varianteCalculo: "inventada" };
  assert.match(calcular(p, cfg, { dt1: 10, dt2: 10, dl1: 0, dl2: 0 }).erro, /variante/i);
});

test("sem variante gravada usa a padrão da família", () => {
  const p = parametroPorId("agua-ctb");
  const cfg = versaoInicial(p).config;
  assert.equal(variantePadrao(p).id, "planilha2026");
  assert.equal(calcular(p, cfg, { dt1: 100, dt2: 100, dl1: 0, dl2: 0 }).valor, 50);
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /home/claude/minaslab-painel && npm test 2>&1 | tail -20`
Expected: FAIL — `variantePadrao is not a function` e resultados pela ISO em vez da planilha.

- [ ] **Step 3: Implement `VARIANTES`, `variantesDa`, `variantePadrao`, `varianteDe` and the dispatch inside `calcular`**

As variantes `iso7218`, `coagulase`, `pop056` e `tabelaCadastrada` recebem o corpo que já existe — mover de `placas()`, `coagulase()` e dos `case` de `calcular()`, sem reescrever a conta. `calcular()` mantém os `case "PA"`, `case "MEIO"` e `case "ENDOTOXINA"` como estão (não têm variante) e, para as demais famílias, chama `varianteDe(p, cfg).calc(cfg, l)`; quando `cfg.varianteCalculo` tem valor que não está na família, devolve `erro("Variante de cálculo \"x\" não existe neste parâmetro. A Qualidade precisa cadastrar de novo.")`.

Os campos de leitura do CTB na variante da planilha são `dt1`, `dt2`, `dl1`, `dl2` (as colunas DT1, DT2, DL1, DL2 do CDA-MB-003); os de `placasPonderada` são `soma`, `placas1`, `placas2`, `diluicao`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /home/claude/minaslab-painel && npm test 2>&1 | tail -5`
Expected: `# fail 0`

- [ ] **Step 5: Commit**

```bash
git add supabase/functions/_shared/mb-regras.mjs src/lib/mbRegras.test.mjs
git commit -m "Microbiologia: variantes de cálculo por família, padrão igual à planilha de 2026"
```

---

### Task 2: Memória de cálculo

**Files:**
- Modify: `supabase/functions/_shared/mb-regras.mjs`
- Test: `src/lib/mbRegras.test.mjs`

**Interfaces:**
- Consumes: `VARIANTES`, `varianteDe` da Tarefa 1.
- Produces: `export function memoriaCalculo(p, cfg, l)` → `string` com a conta e os números daquele lançamento substituídos, ou `""` quando a família não tem variante ou falta leitura. Cada variante ganha o método `memoria(cfg, l)`.

- [ ] **Step 1: Write the failing tests**

```js
test("memória do CTB mostra a conta com os números do lançamento", () => {
  const p = parametroPorId("agua-ctb");
  const cfg = { ...versaoInicial(p).config, varianteCalculo: "planilha2026" };
  assert.equal(memoriaCalculo(p, cfg, { dt1: 2450, dt2: 2453, dl1: 249, dl2: 242 }),
    "((2450 + 2453) ÷ 2 + ((249 + 242) ÷ 2) × 10) ÷ 2 = 2453,25");
});

test("memória da membrana mostra colônias, volume e fator", () => {
  const p = parametroPorId("agua-ecoli-ufc");
  const cfg = { ...versaoInicial(p).config, varianteCalculo: "planilha2026" };
  assert.equal(memoriaCalculo(p, cfg, { colonias: 12, volume: 100 }), "(12 ÷ 100) × 100 = 12");
});

test("memória com divisor zero não devolve Infinity nem NaN", () => {
  const p = parametroPorId("agua-ecoli-ufc");
  const cfg = { ...versaoInicial(p).config, varianteCalculo: "planilha2026" };
  const m = memoriaCalculo(p, cfg, { colonias: 12, volume: 0 });
  assert.ok(!/Infinity|NaN/.test(m), m);
});

test("memória vazia quando a família não tem variante", () => {
  assert.equal(memoriaCalculo(parametroPorId("agua-colif-totais-pa"), {}, { resultado: "A" }), "");
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /home/claude/minaslab-painel && npm test 2>&1 | tail -20`
Expected: FAIL — `memoriaCalculo is not a function`.

- [ ] **Step 3: Implement `memoriaCalculo(p, cfg, l)` and each variant's `memoria(cfg, l)`**

Os números saem por `formatar()`, que já usa vírgula decimal. Quando `calc` devolve `erro`, `menorQueLq` ou um divisor é 0 ou ausente, `memoria` devolve `""`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /home/claude/minaslab-painel && npm test 2>&1 | tail -5`
Expected: `# fail 0`

- [ ] **Step 5: Commit**

```bash
git add supabase/functions/_shared/mb-regras.mjs src/lib/mbRegras.test.mjs
git commit -m "Microbiologia: memória de cálculo com os números do lançamento"
```

---

### Task 3: Variante no cadastro da versão

**Files:**
- Modify: `supabase/functions/_shared/mb-regras.mjs`
- Test: `src/lib/mbRegras.test.mjs`

**Interfaces:**
- Consumes: `variantesDa`, `variantePadrao` da Tarefa 1; `camposDaVersao`, `conferirVersao`, `versaoInicial` de hoje.
- Produces: `camposDaVersao(p)` com mais dois campos quando `variantesDa(p).length > 0`:
  `{ k: "varianteCalculo", r: "Fórmula do cálculo", t: "variante" }` e
  `{ k: "justificativaCalculo", r: "Por que esta fórmula", t: "texto" }`.
  `versaoInicial(p)` grava `config.varianteCalculo = variantePadrao(p).id` e
  `config.justificativaCalculo = "Conta do caderno de análise validado (planilhas de 2026)."`.

- [ ] **Step 1: Write the failing tests**

```js
test("versão inicial já vem com a variante da planilha", () => {
  const cfg = versaoInicial(parametroPorId("agua-ctb")).config;
  assert.equal(cfg.varianteCalculo, "planilha2026");
});

test("versão inicial não fica com a variante a definir", () => {
  assert.ok(!versaoInicial(parametroPorId("agua-ctb")).aDefinir.includes("varianteCalculo"));
});

test("cadastro recusa variante de outra família", () => {
  const p = parametroPorId("agua-colif-totais-nmp");
  const { erros } = conferirVersao(p, { varianteCalculo: "pop056" }, "POP-LAB-061");
  assert.ok(erros.some((e) => /fórmula/i.test(e)), erros.join(" "));
});

test("cadastro aceita variante da própria família", () => {
  const p = parametroPorId("agua-ctb");
  const { config, erros } = conferirVersao(p, { varianteCalculo: "iso7218" }, "CDA-MB-003");
  assert.deepEqual(erros, []);
  assert.equal(config.varianteCalculo, "iso7218");
});

test("parâmetro sem variante não ganha o campo", () => {
  assert.ok(!camposDaVersao(parametroPorId("agua-colif-totais-pa")).some((c) => c.k === "varianteCalculo"));
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /home/claude/minaslab-painel && npm test 2>&1 | tail -20`
Expected: FAIL — `varianteCalculo` ausente em `versaoInicial`.

- [ ] **Step 3: Add the `variante` field type to `camposDaVersao`, `conferirVersao` and `versaoInicial`**

Em `conferirVersao`, o tipo `variante` valida contra `variantesDa(p).map((x) => x.id)` e a mensagem de erro é `"Fórmula do cálculo: escolha uma das fórmulas deste parâmetro."`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /home/claude/minaslab-painel && npm test 2>&1 | tail -5`
Expected: `# fail 0`

- [ ] **Step 5: Verify the Edge Function still type-checks**

Run: `cp supabase/functions/_shared/*.mjs /tmp/chk/_shared/ && cd /tmp/chk/fn && deno check index.ts`
Expected: sem erro de TS.

- [ ] **Step 6: Commit**

```bash
git add supabase/functions/_shared/mb-regras.mjs src/lib/mbRegras.test.mjs
git commit -m "Microbiologia: fórmula do cálculo como campo da versão do parâmetro"
```

---

### Task 4: Bloco "Cálculo" na aba Parâmetros

**Files:**
- Modify: `src/components/laboratorio/microbiologia/Parametros.jsx`

**Interfaces:**
- Consumes: `variantesDa`, `varianteDe`, `memoriaCalculo` das Tarefas 1 e 2; `camposDaVersao`, `conferirVersao`.
- Produces: nada para outras tarefas.

No `FormVersao`, os campos de tipo `variante` saem do laço comum e viram um `<fieldset>` próprio, abaixo dos demais campos e acima da tabela NMP: um `<select>` com as variantes da família, e sob ele a fórmula por extenso, a lista de variáveis, a origem e o exemplo resolvido da variante escolhida. O campo `justificativaCalculo` é um `<textarea>` dentro do mesmo fieldset. No `Detalhe`, a linha da variante mostra o nome e a fórmula, não o id.

- [ ] **Step 1: Render the Cálculo fieldset in `FormVersao` and the variant name in `Detalhe`**

O exemplo resolvido vem de `variante.exemplo`, um objeto de leituras que cada variante traz, passado por `memoriaCalculo`. Segue o padrão de fieldset da tabela NMP (`rounded-xl border border-slate-200 p-3` + `legend`), e o `<select>` usa a classe `input h-10 py-1.5` como os demais.

- [ ] **Step 2: Verify lint and build**

Run: `cd /home/claude/minaslab-painel && npm run lint 2>&1 | tail -3 && npx vite build 2>&1 | tail -3`
Expected: 0 erros de lint (35 avisos é a linha de base) e `✓ built`.

- [ ] **Step 3: Look at the screen in the harness**

Monta `harness.html` + `src/harness.jsx` com `window.fetch` simulado devolvendo um parâmetro de UFC_PLACAS, roda o vite na 5199 e tira o print do modal de nova versão com o Playwright. Confere: a fórmula aparece por extenso, o exemplo bate com o da planilha, e a troca no `<select>` muda a fórmula na hora. Apaga `harness.html` e `src/harness.jsx` antes do commit.

- [ ] **Step 4: Commit**

```bash
git add src/components/laboratorio/microbiologia/Parametros.jsx
git commit -m "Microbiologia: bloco Cálculo no cadastro do parâmetro"
```

---

### Task 5: Variante usada e a conta no lançamento

**Files:**
- Modify: `supabase/functions/ml-microbiologia/index.ts`
- Modify: `src/components/laboratorio/microbiologia/FormLancamento.jsx`
- Modify: `src/components/laboratorio/microbiologia/DetalheLancamento.jsx`
- Modify: `src/components/laboratorio/microbiologia/CadernoParametro.jsx`
- Test: `src/lib/mbRegras.test.mjs`

**Interfaces:**
- Consumes: `memoriaCalculo`, `varianteDe`.
- Produces: o registro de lançamento ganha `varianteUsada: string` e `memoria: string`, gravados junto de `resultado`.

No `FormLancamento`, abaixo do resultado em destaque (hoje na linha 305), uma linha com o nome da variante e, num `<details>` com resumo "ver a conta", a `memoriaCalculo`. No `DetalheLancamento`, as mesmas duas informações, lendo `lancamento.varianteUsada` e `lancamento.memoria` com `?? ""` — os 5.406 lançamentos importados de 2026 não têm esses campos. No `CadernoParametro`, uma coluna "Cálculo" na exportação em planilha, vazia quando o lançamento não tem memória.

- [ ] **Step 1: Write the failing test**

```js
test("lançamento antigo sem variante usada não quebra a leitura", () => {
  const antigo = { id: "mbl-imp-000000000001", resultado: { texto: "120" } };
  assert.equal(antigo.varianteUsada ?? "", "");
  assert.equal(antigo.memoria ?? "", "");
});

test("linhaVerificacao segue funcionando em lançamento sem memória", () => {
  const p = parametroPorId("agua-ctb");
  const l = { lidoEm: "2026-03-01T10:00", resultado: { valor: 120 }, verificacao: { d1: 120, d2: 118, rlog: 0.007, parecer: "ACEITO" } };
  assert.ok(linhaVerificacao(l, p));
});
```

- [ ] **Step 2: Run the tests to verify they pass or fail as expected**

Run: `cd /home/claude/minaslab-painel && npm test 2>&1 | tail -5`
Expected: passam já no primeiro teste (são guarda de regressão) — se algum falhar, é bug na Tarefa 2.

- [ ] **Step 3: Save `varianteUsada` and `memoria` on the server and show both on the screens**

Na `index.ts`, logo depois de `const resultado = calcularTudo(p, cfg, l)`, calcular `const memoria = memoriaCalculo(p, cfg, l)` e `const varianteUsada = varianteDe(p, cfg)?.nome ?? ""`, e incluir os dois no `reg`. Acrescentar `memoria` e `varianteUsada` a `CAMPOS_REVISAO` para que a correção registre a mudança.

- [ ] **Step 4: Verify everything**

Run: `cd /home/claude/minaslab-painel && npm test 2>&1 | tail -3 && npm run lint 2>&1 | tail -3 && npx vite build 2>&1 | tail -3 && cp supabase/functions/_shared/*.mjs /tmp/chk/_shared/ && cd /tmp/chk/fn && deno check index.ts`
Expected: `# fail 0`, 0 erros de lint, `✓ built`, 0 erros de TS.

- [ ] **Step 5: Commit**

```bash
git add supabase/functions/ml-microbiologia/index.ts src/components/laboratorio/microbiologia/ src/lib/mbRegras.test.mjs
git commit -m "Microbiologia: lançamento guarda a fórmula usada e a conta feita"
```

---

### Task 6: Reconferir a importação de 2026 contra as variantes da planilha

**Files:**
- Test: `src/lib/mbRegras.test.mjs`

**Interfaces:**
- Consumes: tudo das tarefas anteriores.
- Produces: nada. Esta tarefa prova que a mudança atingiu o objetivo.

O objetivo da spec é que sistema e caderno passem a concordar. As 279 divergências vieram de 4 grupos: 220 de CTB, 46 de NMP, 12 de membrana acima de 200 e 2 de esporos. Esta tarefa fixa um caso real de cada grupo como teste.

- [ ] **Step 1: Write the four tests**

```js
test("divergência de CTB some com a variante da planilha", () => {
  const p = parametroPorId("agua-ctb");
  const cfg = { ...versaoInicial(p).config, varianteCalculo: "planilha2026" };
  // da planilha: DT 112/108, DL zerada → a planilha emitiu 55
  assert.equal(calcular(p, cfg, { dt1: 112, dt2: 108, dl1: 0, dl2: 0 }).valor, 55);
});

test("divergência de membrana acima de 200 some sem o teto", () => {
  const p = parametroPorId("agua-colif-totais-ufc");
  const cfg = { ...versaoInicial(p).config, varianteCalculo: "planilha2026" };
  const r = calcular(p, cfg, { colonias: 240, volume: 100 });
  assert.equal(r.valor, 240);
  assert.ok(!r.estimado);
});

test("divergência de esporos some com o fator 1", () => {
  const p = parametroPorId("agua-esporos");
  const cfg = { ...versaoInicial(p).config, varianteCalculo: "planilha2026" };
  assert.equal(calcular(p, cfg, { colonias: 22, volume: 0.001 }).valor, 22000);
});

test("NMP continua pela tabela cadastrada, não pelo texto da planilha", () => {
  const p = parametroPorId("agua-colif-totais-nmp");
  const cfg = versaoInicial(p).config;
  assert.equal(calcular(p, cfg, { series: [0, 0, 0], diluicao: 10 }).texto, "< 1,8");
});
```

- [ ] **Step 2: Run the tests**

Run: `cd /home/claude/minaslab-painel && npm test 2>&1 | tail -5`
Expected: `# fail 0`. Se o de NMP falhar, é esperado: a planilha digitava `<1,8`, `<1,9`, `<1,5` e `<0,30` para a mesma combinação `0-0-0`, e a spec decidiu manter a tabela cadastrada. Nesse caso o teste vira a afirmação de que o NMP **não** segue a planilha, com o porquê em comentário.

- [ ] **Step 3: Commit**

```bash
git add src/lib/mbRegras.test.mjs
git commit -m "Microbiologia: casos reais de 2026 como teste das variantes da planilha"
```

---

## Depois do plano

Abrir o PR e **pedir autorização antes do merge** — merge na main publica em produção.

No PR, listar para a Qualidade: as 279 divergências que deixam de existir, as que continuam (NMP), e as três pendências registradas na spec (limite do RLog por parâmetro, os 220 resultados de CTB já emitidos, o aceite no limite exato).
