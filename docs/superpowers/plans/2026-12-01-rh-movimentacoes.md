# RH › Movimentações Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Aba "Movimentações" no RH que registra cada solicitação à contabilidade (férias, rescisão, troca de função/setor, salário, afastamento, outro) com etapas, PDFs, e aplica a mudança na ficha na data em que vale, com um clique.

**Architecture:** Regras puras em `src/lib/rh/movimentacoes.js` (etapas, validação, "o que aplicar", cartões), testadas com `node --test`. A casca `src/pages/RH.jsx` carrega `rh_movimentacoes` e faz as gravações reaproveitando `gravarFichaComHistorico`, `desligarPessoa`, `gravarRegistro` e `marcosDaFicha`. A tela fica em `src/components/rh/AbaMovimentacoes.jsx`. Servidor só ganha a permissão da coleção.

**Tech Stack:** React + Vite + Tailwind (componentes de `src/components/ui.jsx`), Supabase edge function `ml-sync`, `node --test` (`npm test`).

**Spec:** `docs/superpowers/specs/2026-12-01-rh-movimentacoes-design.md`

## Global Constraints
- Coleção: `rh_movimentacoes`; etapas exatas: `"solicitada" | "para_assinar" | "assinada" | "concluida" | "cancelada"`; rótulos "Solicitada", "Para assinar", "Assinada", "Concluída", "Cancelada".
- Tipos exatos: `ferias`, `rescisao`, `funcao`, `setor`, `salario`, `afastamento`, `outro` (rótulos: Férias, Rescisão, Troca de função, Troca de setor, Alteração de salário, Afastamento, Outro).
- Ficha só muda no clique de aplicar e só quando `vale <= hoje`; nada automático.
- Datas sempre "AAAA-MM-DD" puras (`ymdLocal`), nunca `new Date("AAAA-MM-DD")`.
- Histórico de cargo/setor/salário só via `marcosDaFicha(antes, depois, vale)`; desligamento só via `desligarPessoa`.
- Tipo de documento novo: `"Movimentação"`.
- Textos de tela em português, no tom das outras abas.

## Review Focus
1. Movimentação de tipo de ficha concluída quando a ficha já tem o valor novo → conclui sem gravar ficha, sem histórico repetido (teste em Task 1: `planoAplicacao` devolve `acao:"nada"`).
2. Ficha mudou entre o pedido e a aplicação (valorDe ≠ atual) → `divergente: true` e a tela pede confirmação mostrando os três valores (Task 1 teste; Task 4 usa).
3. Rescisão de pessoa já desligada → `acao:"nada"`, motivo "já estava desligada" (Task 1).
4. Férias sobrepostas com outra movimentação de férias em andamento da mesma pessoa → erro ao criar (Task 1 `feriasComoRegistros` + Task 4 usa `conferirAgendamento`).
5. Duplo clique em Aplicar → segunda chamada não aplica (Task 3: guarda `salvando` e confere `aplicadaEm` no registro recarregado antes de gravar).

---

### Task 1: Regras puras das movimentações

**Files:**
- Create: `src/lib/rh/movimentacoes.js`
- Test: `src/lib/rh/movimentacoes.test.mjs`

**Interfaces:**
- Produces:
  - `TIPOS_MOV: Record<tipo, {rotulo, campoFicha?: "cargo"|"setor"|"salario"}>`, `ETAPAS_MOV: Record<etapa, {rotulo, final: boolean}>`
  - `acoesDaEtapa(mov, hojeISO) -> Array<"para_assinar"|"assinada"|"aplicar"|"cancelar"|"editar">`
  - `prontaParaAplicar(mov, hojeISO) -> boolean` (etapa "assinada" e `vale <= hojeISO` e sem `aplicadaEm`)
  - `planoAplicacao(mov, pessoa, { ferias, historico }) -> { acao: "ficha"|"desligar"|"ferias"|"ligarFerias"|"historico"|"nada", campo?, de, atual, para, divergente, motivo?, feriasId? }`
  - `validarMovimentacao(mov) -> Array<{nivel:"erro"|"aviso", texto}>` (campos obrigatórios por tipo; vale obrigatório; anoRuim)
  - `feriasComoRegistros(movs, pessoaId, ignorarId) -> Array<{id, inicio, retorno, status:"marcada"}>` (movs de férias não finais)
  - `contagensMov(movs, hojeISO) -> { paraAplicar, emAndamento, paraAssinar, concluidasNoMes }`
  - `textoDePara(mov) -> string` (ex. "Auxiliar → Analista", "05/01/2027 a 24/01/2027")

- [ ] **Step 1: Write the failing tests** in `movimentacoes.test.mjs`:
  - `acoesDaEtapa`: solicitada → inclui "para_assinar","cancelar","editar"; para_assinar → "assinada","cancelar","editar"; assinada com vale futuro → ["cancelar"]; assinada com vale ≤ hoje → inclui "aplicar"; concluida/cancelada → [].
  - `prontaParaAplicar({etapa:"assinada",vale:"2026-12-01"},"2026-12-01") === true`; com `vale:"2026-12-02"` false; com `aplicadaEm` false.
  - `planoAplicacao` funcao: pessoa `{cargo:"Auxiliar"}`, mov `{tipo:"funcao",valorDe:"Auxiliar",dados:{cargo:"Analista"}}` → `{acao:"ficha",campo:"cargo",para:"Analista",divergente:false}`; pessoa já "Analista" → `acao:"nada"`; pessoa "Técnico" → `divergente:true`.
  - salario compara número (`"2.500,00"` vs `2500`) como igual → `acao:"nada"`.
  - rescisao: pessoa `ativo:false` → `acao:"nada"`; ativa → `acao:"desligar"`.
  - ferias: existe em `ferias` registro da pessoa com mesmo inicio/retorno não cancelado → `acao:"ligarFerias", feriasId`; senão `acao:"ferias"`.
  - afastamento/outro → `acao:"historico"`.
  - `validarMovimentacao`: sem vale → erro; funcao sem `dados.cargo` → erro; ferias sem inicio/retorno → erro.
  - `contagensMov`: conta cada cartão com fixture de 5 movs (incluir uma concluída mês passado que não conta).
- [ ] **Step 2:** `npm test` → FAIL (módulo inexistente).
- [ ] **Step 3:** Implementar as funções acima. Salário compara com `paraNumero` (de `src/lib/format.js` ou o mesmo usado em `uteis.js`).
- [ ] **Step 4:** `npm test` → PASS (todos, incluindo os antigos).
- [ ] **Step 5:** Commit `RH movimentações: regras puras e testes`.

### Task 2: Permissão no servidor e tipo de documento

**Files:**
- Modify: `supabase/functions/ml-sync/index.ts` (mapa `COLECOES_RH_PAGINAS`, ~linha 460)
- Modify: `src/components/rh/DocumentosFuncionario.jsx` (`TIPOS`, linha 12)

- [ ] **Step 1:** Adicionar `rh_movimentacoes: ["rh"]` ao lado de `rh_historico`.
- [ ] **Step 2:** Adicionar `"Movimentação"` em `TIPOS` antes de `"Outros"`.
- [ ] **Step 3:** `npx eslint src/components/rh/DocumentosFuncionario.jsx` → sem erros; procurar testes do ml-sync (`ls supabase/functions/**/*.test.*`) e rodar se existirem.
- [ ] **Step 4:** Commit `RH movimentações: permissão da coleção e tipo de documento`.
- Nota de entrega: a edge function precisa ser publicada (`deploy_edge_function` do Supabase ou o workflow `deploy` do repo — conferir qual o repo usa em `.github/workflows`).

### Task 3: Casca do RH (carga, gravação, aplicação)

**Files:**
- Modify: `src/pages/RH.jsx`
- Modify: `src/components/rh/AbaFerias.jsx` (exportar `conferirAgendamento`)

**Interfaces:**
- Consumes: Task 1 inteira.
- Produces (props para Task 4/5): `movimentacoes: Object[]`, `gravarMovimentacao(mov, {pdfSolicitacao?: File}) -> Promise<boolean>`, `mudarEtapa(mov, etapa, {pdf?: File, motivo?: string}) -> Promise<boolean>`, `aplicarMovimentacao(mov) -> Promise<boolean>`, `abrirPdfMov(documentoId)`.

- [ ] **Step 1:** Carregar `"rh_movimentacoes"` em `carregarColecoes` e expor `dados.movimentacoes` (passar por `escopoEquipe` igual a `historico`); incluir `"movimentacoes"` na lista de abas válidas (linha ~153) e o item `{ valor: "movimentacoes", rotulo: "Movimentações" }` depois de "Férias".
- [ ] **Step 2:** `gravarMovimentacao`: `validarMovimentacao` (erro trava), carimba `pessoaNome`, `valorDe` (valor atual da ficha para tipos com `campoFicha`), `historico` `[{em, por, etapa:"solicitada"}]`; grava em `rh_movimentacoes`; se veio PDF, `rhDocumentoUpload({pessoaId, empresa, tipo:"Movimentação", nomeOriginal, mimeType, arquivoBase64})` e grava `docSolicitacaoId`. Falha no upload avisa mas não desfaz a movimentação.
- [ ] **Step 3:** `mudarEtapa`: acrescenta ao `historico`; `cancelada` exige motivo (`motivoCancelamento`); PDF em `para_assinar`/`assinada` vira `docAssinadoId` (substitui o id; o documento anterior permanece em Documentos). Ao ir para `assinada` com `prontaParaAplicar` verdadeiro, encadeia `aplicarMovimentacao`.
- [ ] **Step 4:** `aplicarMovimentacao(mov)`: relê `mov` de `dados.movimentacoes` e sai se `aplicadaEm`; `plano = planoAplicacao(...)`; se `divergente`, `window.confirm` com "pedido: X · ficha hoje: Y · novo: Z"; por `acao`:
  - `ficha` → `gravarFichaComHistorico({...pessoa, [campo]: para}, g => marcosDaFicha(pessoa, g, mov.vale).map(m => ({...m, movimentacaoId: mov.id})), ...)`
  - `desligar` → `desligarPessoa(mov.dados.motivo, mov.dados.data || mov.vale, pessoa)` (o marco recebe `movimentacaoId`: estender `desligarPessoa` com 4º parâmetro opcional `extra` mesclado no marco)
  - `ferias` → grava `rh_ferias` `{pessoaId, pessoaNome, inicio, retorno, abonoDias, status:"marcada", obs, movimentacaoId}`
  - `ligarFerias` → grava `rh_ferias` existente com `movimentacaoId`
  - `historico` → grava `rh_historico` `{tipo, data: vale, titulo, detalhe, movimentacaoId, ...}`
  - `nada` → só avisa `plano.motivo`
  Depois grava a movimentação com `etapa:"concluida"`, `aplicadaEm`, histórico. Se a aplicação falhar, a movimentação fica "assinada".
- [ ] **Step 5:** Exportar `conferirAgendamento` de `AbaFerias.jsx` (sem mudar comportamento).
- [ ] **Step 6:** `npx eslint src/pages/RH.jsx src/components/rh/AbaFerias.jsx` e `npm test` → ok.
- [ ] **Step 7:** Commit `RH movimentações: carga e gravações na casca`.

### Task 4: Aba Movimentações (tela)

**Files:**
- Create: `src/components/rh/AbaMovimentacoes.jsx`
- Modify: `src/pages/RH.jsx` (render da aba)

**Interfaces:**
- Consumes: props da Task 3; `TIPOS_MOV`, `ETAPAS_MOV`, `acoesDaEtapa`, `contagensMov`, `textoDePara`, `feriasComoRegistros` (Task 1); `conferirAgendamento` (Task 3); lista de cargos igual à ficha (`TRILHAS_CARREIRA`/`FORA_DO_PLANO` como em `AbaPessoas.jsx`) e `SETORES` (exportar de `AbaPessoas.jsx` se não for exportado).

- [ ] **Step 1:** Cartões (`StatCard`): Para aplicar hoje · Em andamento · Para assinar · Concluídas no mês; clicar filtra.
- [ ] **Step 2:** Filtros: etapa (padrão "Em andamento" = solicitada+para_assinar+assinada), tipo, pessoa, período (vale); "Baixar planilha" com o mesmo helper de exportação de `AbaPessoas.jsx`.
- [ ] **Step 3:** Lista: etapa (chip), tipo, pessoa, `textoDePara`, "vale DD/MM/AAAA", ícones dos PDFs (abrir via `abrirPdfMov`), botão da próxima ação conforme `acoesDaEtapa`; "Assinada" com vale futuro mostra "aplica em DD/MM".
- [ ] **Step 4:** Modal "Nova movimentação"/editar: pessoa (só ativos; desligados só para "outro"), tipo, campos por tipo (tabela do spec), vale, obs, PDF da solicitação (`accept="application/pdf"`); para férias, mostrar achados de `conferirAgendamento(form, pessoa, [...feriasDaPessoa, ...feriasComoRegistros(movs, pessoaId, form.id)], hoje)` e travar em erro; para funcao/setor/salario mostrar "atual na ficha".
- [ ] **Step 5:** Modais de etapa: "Para assinar →" (PDF opcional), "Assinada…" (PDF assinado opcional, aviso se faltar; se vai aplicar agora, mostra de → para), "Cancelar…" (motivo obrigatório), detalhe da movimentação com linha do tempo.
- [ ] **Step 6:** `npx eslint` no arquivo, `npx vite build` → ok. Rodar `npx vite` e conferir no navegador com dados de teste locais se houver modo dev; senão conferir o build.
- [ ] **Step 7:** Commit `RH movimentações: aba`.

### Task 5: Atalhos (ficha e Visão geral)

**Files:**
- Modify: `src/components/rh/FichaPessoa.jsx`, `src/components/rh/AbaGestao.jsx` (ou o local dos avisos da Visão geral), `src/pages/RH.jsx`

- [ ] **Step 1:** Na ficha, contagem "Movimentações" (abre a aba filtrada pela pessoa, via `?aba=movimentacoes&pessoa=<id>`) e botão "Nova movimentação" com a pessoa preenchida.
- [ ] **Step 2:** Na Visão geral, aviso "N movimentações para aplicar hoje" que leva à aba com o cartão ativo (só aparece se N > 0).
- [ ] **Step 3:** eslint + build + `npm test` → ok. Commit `RH movimentações: atalhos na ficha e na visão geral`.

### Task 6: Verificação e entrega
- [ ] `npm test`, `npx eslint src`, `npx vite build` → ok.
- [ ] Revisão do branch inteiro contra o spec (Review Focus 1–5).
- [ ] PR para `main`, merge, conferir checks (`build`, `validar`, `confere`, `deploy`) e publicar o ml-sync.
- [ ] Carga inicial (spec, seção "Carga inicial"): só depois de no ar e quando a Ana mandar os PDFs — tabela para conferência antes de gravar.
- [ ] Atualizar `claude/` no projeto (doc de decisões) com o que entrou.
