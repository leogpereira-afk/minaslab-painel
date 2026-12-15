# Microbiologia: vincular os lançamentos importados às amostras das Entradas

Data: 15/12/2026 · Decidido com: Ana Claudia (direção) · Tamanho: mudança pequena

## Intenção

A fila "Amostras" cobra hoje 889 amostras em 298 entradas ativas. **507 delas já têm
lançamento no caderno** — é trabalho feito que a tela pede de novo.

Duas causas somadas:

1. Os 5.406 lançamentos importados de 2026 não têm vínculo com a entrada: zero têm
   `entradaId`, zero têm `codigoAmostra`, só 1.128 têm OS. Têm apenas o número da amostra.
2. `filaAmostras` só risca um ensaio quando o lançamento traz `parametroFicha`, e os
   importados não trazem. Além disso, só 30 das 1.738 entradas têm ficha com parâmetros;
   as demais caem no cartão "Sem ficha: escolher o caderno", que não tem ensaio a riscar.

Os números casam por normalização: `00005372/2026` (caderno) = `5372/2026` (entrada),
tirando os zeros à esquerda.

## Objetivos

- Uma ação de manutenção, só para a direção, que grava `entradaId`, `codigoAmostra` e a
  `os` que falta em cada lançamento importado, casando pelo número da amostra.
- Amostra **sem ficha** que já tem lançamento **sai da fila** (decisão da Ana: "como são
  antigas quero que suma").
- Um botão "ver as já lançadas" no topo da fila, para elas não ficarem invisíveis de vez.
  Calla minha, não pedida: nada deve sumir sem um caminho de volta.

## Não-objetivos

- Adivinhar `parametroFicha` dos importados. A ficha da entrada é que diz quais ensaios
  foram pedidos; o caderno não sabe disso.
- Mexer em amostra **com** ficha: ali a regra atual já funciona, ensaio a ensaio.
- Alterar resultado, status ou aprovação de qualquer lançamento.

## Anti-objetivos

Seria fracasso, mesmo funcionando, se:

- um lançamento fosse vinculado à entrada errada por causa de número repetido;
- uma amostra que ainda tem ensaio por fazer sumisse sem deixar rastro;
- a ação pudesse rodar duas vezes e duplicar ou sobrescrever vínculo já correto.

## Restrições

- Sem tabela nova: a gravação é no próprio registro de `mb_lancamentos`.
- A ação é idempotente: só toca lançamento com `entradaId` vazio, e só grava campo vazio.
- Casamento só por número + ano exatos depois de tirar zeros à esquerda. Número que
  aparece em duas entradas ativas **não** é vinculado; entra no relatório como ambíguo.
- O parser de `amostras` é o `amostrasDaEntrada`/`amostrasDoTexto` que já existe, não um
  novo.

## Abordagens consideradas

| | Como | Risco | Esforço |
|---|---|---|---|
| A. SQL direto no banco | um UPDATE casando por número | sem trilha, sem parser real, sem reversão | pequeno |
| B. **Ação na Edge Function** (escolhida) | `vincularImportados`, com relatório e auditoria | baixo | médio |
| C. Vincular na hora de ler a fila | casar em memória a cada abertura da tela | o vínculo nunca fica gravado; custo a cada leitura | médio |

**Escolhida: B.** A A não usa o parser de verdade e não deixa trilha, o que num sistema
17025 é o bastante para descartar. A C resolve a tela e não resolve a rastreabilidade do
lançamento, que é o que a auditoria pede.

## O desenho

**Ação `vincularImportados`** (direção), em `ml-microbiologia`:

1. Lê as entradas não canceladas e monta o índice `número normalizado → entrada`.
   Número em mais de uma entrada vira ambíguo e é pulado.
2. Para cada lançamento com `entradaId` vazio, acha a entrada pelo número e grava
   `entradaId`, `codigoAmostra` e `os` (só quando o campo está vazio).
3. Devolve o relatório: vinculados, já vinculados antes, sem entrada correspondente,
   ambíguos. Uma linha em `mb_auditoria`.

**Na fila** (`filaAmostras`): a amostra sem ficha deixa de entrar quando existe lançamento
para o seu número. Com `{ mostrarLancadas: true }` ela volta a aparecer, marcada com os
cadernos que já tem.

**Na tela**: botão "ver as já lançadas" ao lado do contador, e o cartão dessas amostras
mostra "já lançado: Contagem Total · Coliformes Totais UFC".

## O que fica para quem implementa

- Onde encaixar o botão da ação de manutenção (junto do "Importar cadernos 2026").
- Texto exato do relatório.
