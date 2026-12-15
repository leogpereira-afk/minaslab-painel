# Microbiologia: fórmulas de cálculo iguais às dos cadernos, trocáveis pela Qualidade

Data: 15/12/2026 · Decidido com: Ana Claudia (direção)

## Intenção

Hoje o sistema calcula os resultados pela ISO 7218 (média ponderada). Os cadernos
de análise em Excel calculam diferente em vários pontos. Isso gerou 279 divergências
na importação de 2026 e, pior, faria o sistema emitir resultados diferentes dos que
o laboratório emite hoje pelo método validado.

A decisão é: **o sistema passa a calcular exatamente como os cadernos calculam**, e a
fórmula de cada parâmetro vira um item cadastrado na aba Parâmetros, que a Qualidade
pode trocar depois sem mexer no código.

### Por que

1. Coerência com o método validado e acreditado. Mudar a conta sem revalidar é não
   conformidade na 17025.
2. Rastreabilidade: hoje a fórmula está só no código, e ninguém da Qualidade consegue
   ver, conferir contra o POP ou aprovar.
3. As divergências da importação somem, porque sistema e caderno passam a concordar.

## Objetivos

- Cada parâmetro tem uma **variante de cálculo** cadastrada, escolhida de uma lista
  fechada de variantes já programadas e testadas.
- A variante padrão de todo parâmetro é a da planilha de 2026.
- A fórmula aparece escrita por extenso na tela, com o significado de cada variável
  e um exemplo numérico resolvido.
- Trocar a variante passa pelo fluxo que já existe: rascunho → aprovação por outro
  membro da Qualidade → registro em `mb_auditoria` com quem, quando e por quê.
- No lançamento e no PDF do caderno aparece qual variante foi usada e a conta feita
  com os números daquele lançamento.

## Não-objetivos

- **Editor de fórmula livre.** Expressão digitada à mão é método sem validação: um
  parêntese errado vira resultado de cliente. As variantes são código com teste.
- Recalcular os 5.406 lançamentos de 2026 já importados. Eles guardam o resultado da
  planilha e continuam como estão.
- Mudar o que já foi emitido para cliente.

## Anti-objetivos

Seria fracasso, mesmo funcionando, se:

- um analista conseguisse trocar a fórmula sem a Qualidade aprovar;
- a troca de fórmula alterasse resultado de lançamento já aprovado;
- o sistema calculasse certo mas não mostrasse a conta, obrigando a conferir no Excel.

## Restrições

- Sem tabela nova no banco: tudo em `ml_registros`, coleção `mb_config`, como as
  versões de parâmetro já funcionam hoje.
- As variantes rodam tanto no navegador quanto na Edge Function, então ficam em
  `supabase/functions/_shared/mb-regras.mjs`, sem dependência nova.
- Lançamento já aprovado guarda a variante usada; mudar o cadastro não mexe nele.

## Abordagens consideradas

| | Como | Troca pela Qualidade | Risco de erro de cálculo | Esforço |
|---|---|---|---|---|
| A. Trocar o código para a conta da planilha | reescrever `calcular()` | nenhuma: volta a ser código | baixo | pequeno |
| B. **Variantes cadastradas** (escolhida) | lista fechada de variantes, escolhida por parâmetro na versão aprovada | sim, com aprovação e auditoria | baixo: cada variante tem teste | médio |
| C. Editor de fórmula livre | Qualidade digita a expressão | total | alto: expressão sem validação | grande |

**Escolhida: B.** A A resolve hoje e não resolve a próxima revisão de POP — daqui a
seis meses é outro chamado e outro deploy. A C dá liberdade demais para um dado que
sai em laudo acreditado. A B atende o pedido ("seguir a planilha sem erro" e "poder
alterar no futuro") sem abrir mão da validação.

## O desenho

### Variantes, por família

Nomes como aparecem na tela, com a fórmula e a origem.

**Contagem total de bactérias (CTB)**
- `planilha2026` — `(((DT1+DT2)/2) + (((DL1+DL2)/2)×10)) / 2`, trava `DT1 ≥ 6500 → ">6500"`,
  resultado 0 → `<LQ`. Origem: CDA-MB-003 rev.01.
- `iso7218` — média ponderada `ΣC ÷ (V × (n₁ + 0,1·n₂) × d)`. Origem: ISO 7218 / POP-LAB-056.

**UFC por membrana filtrante**
- `planilha2026` — `(colônias ÷ volume filtrado) × 100`, sem teto de colônias,
  `-` = não realizado, 0 → `<LQ`.
- `pop056` — igual, com teto em `maxColonias` cadastrado (hoje 200), acima do teto
  reporta `> valor` como estimado.

**Esporos**
- `planilha2026` — `(colônias ÷ volume filtrado) × 1`, abaixo de 1 → `<1`.

**Staphylococcus coagulase +**
- `planilha2026` — confirmadas = `((típ. pos ÷ típ. testadas) × típ. placa) + ((atíp. pos ÷ atíp. testadas) × atíp. placa)`;
  resultado = `soma ÷ (volume × nº placas × diluição)` ou a ponderada
  `soma ÷ (volume × (n₁ + 0,1·n₂) × 1ª diluição)`, conforme a coluna preenchida.
  Origem: CDA-MBA-007 rev.00.

**Contagem em placas (bolores e leveduras, acidófilas, E. coli alimentos)**
- `planilha2026` — `soma ÷ ((n₁ + 0,1·n₂) × diluição)`; nas acidófilas, soma das duas
  contagens (mesófilas + termófilas).
- `iso7218` — a ponderada com faixa de contagem e resultado estimado.

**NMP**
- `tabelaCadastrada` — tabela do POP cadastrada no parâmetro, com a combinação de
  tubos conferida (é o que já existe hoje; a planilha não tem fórmula nenhuma aqui,
  o número é digitado à mão).

**P/A, meio de cultura, endotoxina** — sem variante: não há conta, ou a sequência é
a do POP-LAB-062.

### Onde isso aparece

**Aba Parâmetros → bloco "Cálculo"** (dentro da versão, junto de LQ, unidade e faixa):

```
Cálculo
┌────────────────────────────────────────────────────────────┐
│ Variante   [ Planilha 2026 (CDA-MB-003 rev.01)        ▾ ]  │
│                                                            │
│ Fórmula                                                    │
│   ((DT1 + DT2) ÷ 2 + ((DL1 + DL2) ÷ 2) × 10) ÷ 2          │
│   DT1, DT2 = duplicata da diluição direta                  │
│   DL1, DL2 = duplicata da diluição seguinte                │
│   Trava: DT1 ≥ 6500 → ">6500"   ·   zero → "<LQ"          │
│                                                            │
│ Exemplo  DT1 2450 · DT2 2453 · DL1 249 · DL2 242          │
│          → (2451,5 + 2455) ÷ 2 = 2453,25 UFC/mL           │
│                                                            │
│ Justificativa da escolha                                   │
│   [ Conta do caderno validado CDA-MB-003 rev.01.        ]  │
└────────────────────────────────────────────────────────────┘
```

**No lançamento e no PDF**, uma linha com a variante e a conta resolvida:

```
Resultado  2.453,25 UFC/mL
Cálculo    Planilha 2026 (CDA-MB-003 rev.01)   [ver a conta]
           ((2450 + 2453) ÷ 2 + ((249 + 242) ÷ 2) × 10) ÷ 2 = 2453,25
```

### Como fica por dentro

- `VARIANTES` em `mb-regras.mjs`: por família, cada variante com `id`, `nome`,
  `formula` (texto), `variaveis`, `origem`, `calc(cfg, l)` e `memoria(cfg, l)`
  (a conta com os números substituídos).
- `calcular()` passa a despachar pela variante cadastrada; sem cadastro, usa a
  variante padrão da família, que é a da planilha.
- `camposDaVersao()` ganha `varianteCalculo` + `justificativaCalculo`;
  `conferirVersao()` recusa variante que não existe para aquela família.
- Lançamento novo grava `varianteUsada` junto do resultado.
- Teste por variante, com os números reais tirados das planilhas de 2026 como caso
  de verdade (inclusive a linha 2450/2453/249/242 → 2453,25).

## O que fica para quem implementa

- Nome exato de cada variante na tela.
- Onde cabe o "ver a conta" no PDF sem quebrar o formulário.
- Se a memória de cálculo entra também na exportação em planilha do caderno.

## Pendências da Qualidade (não bloqueiam)

1. **Limite do RLog.** As planilhas de 2026 usam 0,35 na maioria das linhas de UFC,
   com 0,15, 0,017 e 0,015 em algumas; NMP tem 0,0647 e 0,0798 na mesma aba;
   endotoxina 0,065. O sistema está com 0,1553 (FM-LAB-028 rev.00 2026). Precisa de
   um limite por parâmetro, decidido pela Qualidade.
2. **Os 220 resultados de CTB** já emitidos em que a segunda diluição deu zero e a
   fórmula dividiu por 2.
3. **Aceite no limite exato:** a planilha escreve `≤ limite` e `≥ limite` na mesma
   célula; o sistema vai usar `≤` só, que é o que a planilha entrega na prática.
