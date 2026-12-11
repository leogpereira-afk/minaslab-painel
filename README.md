# MinasLab · Painel de Gestão

O painel da MinasLab (laboratório de controle de qualidade / análises
ambientais): **um sistema só**, tudo dentro de um site — agenda, compromissos,
coletas de campo, licitações, marketing, compras, manutenções, RH e acessos.
Ele complementa o que o ERP (Omie) não faz.

## Como funciona

- **Front**: React + Vite + Tailwind, publicado no GitHub Pages.
- **Dados**: Supabase (projeto "Projetos Léo"), tabelas com prefixo `ml_`.
  O navegador **nunca** fala com o banco: tudo passa pela Edge Function
  `ml-sync`, que confere o crachá (JWT de 12h) e o papel em cada chamada.
- **Papéis**: `direcao` (tudo), `equipe` (operacional, sem RH), `leitura`.
- **Login**: usuário + senha (PBKDF2, 120 mil iterações), com freio atômico de
  tentativas no banco (`ml_freio`).

## Laboratório

Seções por botão no topo da tela (`src/pages/Laboratorio.jsx`). A primeira é
**Entradas de amostras**, que substitui a planilha *Protocolo de entradas de
amostras*: coleção `lab_entradas` em `ml_registros`, sempre pela Edge Function
`ml-laboratorio` (crachá, permissão `laboratorio` e histórico de quem alterou
cada entrada). Regras em `src/lib/laboratorioEntradas.js`; leitura da planilha
antiga em `src/lib/laboratorioImportacao.js` (botão "Importar planilha", só
direção, só insere o que ainda não existe).

**Ficha de Coleta (PDF)** — na Nova entrada, o Administrativo anexa a Ficha de
Coleta da OS (GerenciaLab) e o formulário se preenche: OS, amostras (código
`AM00004426/2026`), recebimento, tipo e os **parâmetros de cada amostra**, com o
índice do laboratório (1–3 interno, 4–7 externo). Leitor em
`src/lib/fichaColeta.js` (o mesmo do CRM, `crm/src/lib/osPdfParse.ts`), testado
com uma ficha real de dados trocados (`src/lib/fixtures/`). O campo "Nº da(s)
amostra(s)" virou lista (`amostrasLista`): digita `4426/2026`, `4426` ou o código
inteiro e clica em Adicionar. Entradas antigas continuam com o texto e só ganham
a lista quando alguém mexe no campo. É a base da fila "Amostras a analisar" da
Microbiologia.

**Microbiologia · Cadernos (carta controle)** — substitui as planilhas CA-MB de
Água, Alimentos, Ar ambiente e Meios (`src/components/laboratorio/microbiologia/`,
Edge Function `ml-microbiologia`, dados em `ml_registros`: `mb_lancamentos`,
`mb_versoes`, `mb_cadernos`, `mb_config` e a trilha `mb_auditoria`, só inserção).
"Amostras a analisar" lista as amostras das Entradas com ensaio interno de micro
(da Ficha de Coleta) e leva ao caderno certo. O resultado é recalculado no
servidor (`supabase/functions/_shared/mb-regras.mjs`: ISO 7218 para placas, tabela
NMP cadastrada, RLog da duplicata com limite por versão); antes de gravar, a tela
pergunta "Tem certeza que deseja lançar o resultado de …?". Lançamento vai para
aprovação (quem lança não aprova); depois de aprovado, só se corrige com motivo, e
o valor anterior fica na trilha. Duplicata inaceitável abre NC na Qualidade. A aba Verificações mostra os cadernos de precisão da duplicata (UFC, NMP, P/A, Endotoxina; FM-LAB-029/030) como as abas VERIFICAÇÃO das planilhas. Papéis
(analista, aprovador, Qualidade) definidos pela direção. Valores que a Qualidade
ainda vai confirmar aparecem como "a definir" no caderno.

## Rodar local

```
npm install
npm run dev
```

## Publicar

Push na `main` publica sozinho (`.github/workflows/deploy.yml`).

## CRM MinasLab (`crm/`)

O CRM é um app à parte (React 19 + TypeScript + supabase-js), com
`package.json` próprio, publicado **junto** com o painel em
`/minaslab-painel/crm/`. O item "CRM" do menu aponta para lá.

- **Dados**: mesmo projeto Supabase ("Projetos Léo"), mas o CRM fala com o
  banco pelo supabase-js (Auth + RLS) e usa as Edge Functions `admin-users` e
  `chatpro-webhook`. URL do projeto e *publishable key* vão no workflow — são
  públicas por design.
- **Build**: o `deploy.yml` roda `npm ci` + `typecheck` + `build` em `crm/`
  com `CRM_BASE_PATH=/minaslab-painel/crm/` e copia `crm/dist` para
  `dist/crm`. O `build-check.yml` faz o mesmo em todo PR.
- **Refresh em subpágina do CRM**: o Pages só tem um `404.html`, na raiz.
  `scripts/crm-404.mjs` gera esse arquivo a partir do index do painel, com um
  desvio: caminho `/crm/...` vai para `/crm/?__rota=...`, e o `index.html` do
  CRM restaura a rota antes do React Router montar.
- **Rodar local**: `cd crm && npm install && npm run dev` (precisa de
  `crm/.env.local` com `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`).
- **Auth**: em Supabase → Authentication → URL Configuration, a URL
  `https://leogpereira-afk.github.io/minaslab-painel/crm/reset-password`
  precisa estar nas Redirect URLs para a redefinição de senha funcionar.

## Gestão MinasLab (`gestao/`)

A Gestão (Comercial e Laboratório: pessoas, avaliação, destaque do mês,
reuniões e atas, treinamentos, agenda) é um app à parte (React 19 + Vite),
com `package.json` próprio, publicado **junto** com o painel em
`/minaslab-painel/gestao/`. O item "Gestão" do menu aponta para lá e só
aparece para quem tem acesso liberado na tela Acessos da própria Gestão.

- **Dados**: mesmo projeto Supabase, coleções `rh_comercial_*` e `rh_lab_*`
  em `ml_registros`, sempre pela Edge Function `ml-comercial` (código em
  `gestao/supabase/functions/ml-comercial`), que confere o crachá do painel.
- **Login único**: a Gestão aproveita a sessão do painel (mesmo crachá).
- **Build**: o `deploy.yml` roda `npm install` + `npm test` + `build` em
  `gestao/` com `BASE_PATH=/minaslab-painel/gestao/` e copia `gestao/dist`
  para `dist/gestao`. Rotas por `#`, sem 404 especial.
- **Rodar local**: `cd gestao && npm install && npm run dev`.

## MinasLab LIMS (`lims/`)

O LIMS (propostas, amostras, análises, laudos — no layout do GerenciaLab) é um
app à parte (React 19 + Vite), com `package.json` próprio, publicado **junto**
com o painel em `/minaslab-painel/lims/`. O item "MinasLab LIMS" do menu aponta
para lá. Piloto: só a direção vê o item e abre o app.

- **Login único**: aproveita o crachá do painel, como a Gestão.
- **Dados**: tabelas próprias `ml_lims_registros`, `ml_lims_auditoria` (só
  inserção) e `ml_lims_contadores`, sempre pela Edge Function `ml-lims`
  (crachá do painel). Fora de `ml_registros` de propósito — ver `lims/README.md`.
- **Build**: o `deploy.yml` roda `npm install` + `npm test` + `build` em
  `lims/` com `BASE_PATH=/minaslab-painel/lims/` e copia `lims/dist` para
  `dist/lims`. Rotas por `#`, sem 404 especial.
- **Rodar local**: `cd lims && npm install && npm run dev`. Detalhes em `lims/README.md`.

## Segredos (Supabase → Edge Functions → Secrets)

- `ML_JWT_SECRET` — assina os crachás.
- `ML_SENHA_MESTRA` — senha inicial da direção; deixa de valer quando a conta
  `leo` é criada na tela de Acessos.
- `ML_TOKEN` — token de máquina (backup). Nunca vai ao navegador.

Nenhum segredo vive neste repositório — ele é público de propósito.
