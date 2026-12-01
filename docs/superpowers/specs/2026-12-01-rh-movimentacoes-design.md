# RH › Movimentações — desenho

Pedido da Ana (01/12/2026). Status: rascunho para aprovação (revisado após leitura de um construtor).

## Por quê
Hoje a Ana pede as movimentações de pessoal (férias, rescisão, troca de função…) à
contabilidade, que devolve o documento para assinar. Esse caminho não aparece em
lugar nenhum do painel: só o resultado final, espalhado (aba Férias, histórico da
ficha, botão Desligar). Ela quer **um lugar só** para lançar cada solicitação no ato
e acompanhar até virar fato, com o documento junto.

Sucesso: toda movimentação pedida à contabilidade está na aba, com a etapa certa e
o PDF; ao concluir, a ficha/férias/histórico ficam iguais ao que foi assinado, sem
ninguém digitar de novo.

## Objetivos
- Aba **Movimentações** no RH (`?aba=movimentacoes`), lista única, mais recente primeiro.
- Etapas: **Solicitada** (pedida à contabilidade) → **Para assinar** (contabilidade devolveu)
  → **Assinada** → **Concluída** (mudança aplicada). **Cancelada** a partir de qualquer etapa
  antes de Concluída.
- **Quando a ficha muda (decisão da Ana, 01/12/2026): na data em que vale.** Ao marcar
  "Assinada", se a data em que vale já chegou (≤ hoje), o painel mostra o "de → para" e aplica
  na hora → Concluída. Se a data é futura, fica **"Assinada — vale em DD/MM"** e nada muda na
  ficha; a partir do dia, a movimentação entra no cartão **"Para aplicar hoje"** (topo da aba e
  aviso na Visão geral do RH) com o botão **Aplicar**. Nada é aplicado sem clique.
- A aplicação usa o caminho que já existe (ver tabela de tipos).
- Até dois PDFs por movimentação: **Solicitação** e **Documento assinado**.
- Filtros: etapa (padrão "Em andamento" = Solicitada + Para assinar), tipo, pessoa, período;
  "Baixar planilha" no mesmo padrão das outras abas (`exportar`).
- Cartões no topo: Em andamento · Para assinar · Concluídas no mês.
- Atalho na ficha da pessoa: seção/contagem "Movimentações" e botão "Nova movimentação"
  já com a pessoa escolhida.
- Lançar em lote as movimentações antigas que a Ana mandar em PDF (feito por Claude,
  depois de ela conferir uma tabela; ver "Carga inicial").

## Não-objetivos
- Não substitui o botão Desligar, a edição da ficha nem a aba Férias: eles continuam
  funcionando (correção rápida, cadastro). A aba nova é o caminho da solicitação.
- Não calcula rescisão, não gera documento para a contabilidade, não envia e-mail.
- Não muda regras de férias: usa `feriasAgenda.js`/`clt.js` como a aba Férias.
- Admissão fica fora (continua no cadastro da ficha / Kit Admissional).

## Anti-objetivos (seria falha mesmo funcionando)
- **Segunda verdade:** movimentação dizendo um cargo e a ficha outro. A ficha só muda no
  Concluir, e o histórico é carimbado pela mesma rotina da ficha (`marcosDaFicha` /
  `gravarFichaComHistorico`), nunca à mão.
- Aplicar na ficha em silêncio: o Concluir mostra "o que vai mudar" (de → para) e pede confirmação.
- Concluir duas vezes aplica duas vezes: Concluída é final; a aplicação grava `aplicadaEm`.

## Na hora de aplicar (decisões de quem desenha)
- **Ficha já mostra o valor novo** (alguém editou a ficha antes): conclui **sem aplicar**, avisa
  "a ficha já estava assim", e liga ao registro de histórico existente se houver um do mesmo tipo
  e valor; não cria histórico repetido.
- **Ficha mudou para outro valor** desde a criação (o "de" não bate): mostra os três valores
  (de quando pediu, atual, novo) e pede confirmação antes de gravar.
- **Pessoa já desligada** numa rescisão: conclui sem desligar de novo, avisa.
- **Férias:** ao criar e ao aplicar, a validação considera as férias já lançadas **e** as
  movimentações de férias em andamento da mesma pessoa (sobreposição = ERRO, como na aba Férias).
  Ao aplicar, se já existe em `rh_ferias` um registro com o mesmo início e retorno, liga em vez de criar.
  Movimentações de férias em andamento não aparecem na aba Férias (ela continua mostrando só o marcado).

## Tipos e o que cada um pede

| Tipo | Campos (além de pessoa, data em que vale, obs., PDFs) | Ao concluir |
|---|---|---|
| Férias | início, retorno, abono (dias) — validados por `validarPeriodo`/`validarAgendamento` (ERRO trava, AVISO deixa passar) | cria registro em `rh_ferias` (status "marcada") com `movimentacaoId` |
| Rescisão | data do desligamento, motivo (texto) | `desligarPessoa(motivo, data, pessoa)` — o mesmo do botão Desligar |
| Troca de função | novo cargo (lista do plano de carreira, como na ficha) | grava ficha com `cargo` novo via `gravarFichaComHistorico` + `marcosDaFicha` |
| Troca de setor | novo setor (lista `SETORES`) | idem, campo `setor` |
| Alteração de salário | novo salário | idem, campo `salario` |
| Afastamento | início, previsão de volta, motivo | registro em `rh_historico` tipo `afastamento` (como "Registrar acontecimento") |
| Outro | descrição | registro em `rh_historico` tipo `outro` |

"Data em que vale" = data efetiva; nos tipos de ficha, o carimbo do histórico usa essa
data (não o dia do clique). Troca de função/setor/salário mostram o valor atual da ficha
ao lado ("de") quando a movimentação é criada, e de novo no Concluir (a ficha pode ter
mudado no meio).

## Dados
- Coleção nova **`rh_movimentacoes`** em `ml_registros`: `{ id, pessoaId, pessoaNome (carimbo),
  tipo, etapa: "solicitada"|"para_assinar"|"concluida"|"cancelada", vale (AAAA-MM-DD),
  dados: {campos do tipo}, valorDe, valorPara, obs, motivoCancelamento,
  docSolicitacaoId, docAssinadoId, aplicadaEm, historico: [{em, por, etapa, obs}] }`.
- Permissão no ml-sync: incluir `rh_movimentacoes: ["rh"]` em `COLECOES_RH_PAGINAS`
  (leitura e escrita iguais a `rh_historico`).
- PDFs: `rhDocumentoUpload` (bucket do RH, já com limite de 25 MB), tipo novo
  **"Movimentação"** na lista `TIPOS` de `DocumentosFuncionario.jsx` — o PDF aparece também
  em Documentos da pessoa. A movimentação guarda o id do documento e abre por `rhDocumentoUrl`.
- `rh_historico` e `rh_ferias` ganham `movimentacaoId` opcional (só para ligar; telas antigas ignoram).

## Telas
```
RH › Movimentações                                    [+ Nova movimentação]
[Para aplicar hoje 1] [Em andamento 3] [Para assinar 1] [Concluídas no mês 5]
Etapa [Em andamento ▾] Tipo [Todos ▾] Pessoa [Todas ▾] Período [..] [Baixar planilha]

● Solicitada    Rescisão         Fulana Silva    vale 15/12   📎Solic.        [Para assinar →]
● Para assinar  Troca de função  Ciclano Souza   Auxiliar → Analista  📎📎   [Assinada…]
◐ Assinada      Alt. de salário  Fulano Reis     vale 01/01   📎📎             (aplica em 01/01)
✓ Concluída     Férias           Beltrana Lima   05/01–24/01  📎📎
```
- Linha abre o detalhe (dados, PDFs, linha do tempo das etapas, quem e quando).
- PDFs (decisão de quem desenha): dois espaços. **Solicitação** = o que a Ana mandou à
  contabilidade. **Documento da contabilidade** = o que voltou: anexado em "Para assinar →"
  (opcional) e **substituído** pela versão assinada em "Assinada…" (o anterior fica em
  Documentos da pessoa, não some). Faltando o assinado, "Assinada…" avisa mas deixa passar.
- "Assinada…" mostra o "de → para" quando for aplicar na hora.
- Editar dados só antes de Assinada. Cancelar pede motivo (Assinada ainda cancela: nada foi aplicado).
- Concluída e Cancelada não voltam etapa (correção = nova movimentação ou a ficha).

## Acesso
Quem vê e edita o RH (direção, ou `rh` liberado em Acessos), igual às outras abas. Salário
segue a ficha (que já é visível a quem tem RH) — sem restrição extra.

## Carga inicial (PDFs que a Ana mandar)
Claude lê os PDFs, monta uma tabela (pessoa, tipo, data, de → para, etapa) para a Ana
conferir, e só então lança. Regras (decisão de quem desenha):
- Movimentação antiga entra **Concluída** e **nunca sobrescreve a ficha com valor mais velho**:
  cargo/setor/salário antigos viram só registro de histórico na data em que valeram (ligado à
  movimentação), sem gravar a ficha. Se já existe histórico igual (mesmo tipo e valor, mesmo
  quando carimbado em outra data), liga em vez de duplicar.
- Rescisão: se a ficha ainda está ativa, entra na tabela como divergência para a Ana decidir
  (desligar ou não); se já está desligada, só liga.
- Férias: liga ao registro de `rh_ferias` com as mesmas datas; se não existe, cria.
- Movimentação com data futura ou ainda não assinada entra na etapa em que está, e segue o fluxo normal.
Nada é gravado antes de a Ana aprovar a tabela.

## Abordagens consideradas
- **A — controle da solicitação com etapas e aplicação no Concluir (escolhida pela Ana).**
  Mostra o que está pendente e encaixa com "lanço lá toda vez que solicito".
- B — só listar o que já acontece (histórico + férias + desligamentos), sem etapas:
  simples e sem risco de divergência, mas não mostra o que está em andamento.
- C — só relatório: não resolve o lançamento.

## Fica para quem constrói
- Incluir `"movimentacoes"` na lista fixa de abas de `RH.jsx` (e `rh_movimentacoes` no `carregarColecoes`).
Ícones/cores, textos exatos, onde exatamente o atalho entra na ficha, tamanho da página da
lista, testes (regras de etapa e de "o que aplicar" em `src/lib/rh/movimentacoes.js` com
testes no padrão `*.test.mjs`).
