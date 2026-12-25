// ============================================================================
// ml-sync — a porta de dados do Painel MinasLab.
//
// UMA function para o sistema inteiro: login, contas e dados. O painel manda
// POST { action, ... } com o crachá (Bearer <jwt>) e recebe JSON.
//
// PROJETO COMPARTILHADO ("Projetos Léo", ref reoghclxripktzpdwhiy): este
// projeto hospeda bsq_, domo_, dmd_ e pdb_. Todo objeto daqui leva o prefixo
// ml_ — publicar sem prefixo pisaria em produção alheia sem avisar.
//
// verify_jwt = false DE PROPÓSITO: o preflight CORS chega sem token e o
// gateway barraria antes de a função rodar. A autorização é feita AQUI DENTRO.
// Deploy sempre com --no-verify-jwt.
//
// AS QUATRO CONFERÊNCIAS (Dre/PADRAO-DOS-SISTEMAS.md):
//   1) assinatura (HS256 com ML_JWT_SECRET)   2) validade (12h)
//   3) p.sis === "minaslab"                   4) o PAPEL, em cada ação
//
// Papéis (decididos com o Léo em 27/08/2026):
//   direcao — tudo, inclusive coleções rh_* e fin_*, config e contas
//   equipe  — lê e edita o operacional; NÃO lê rh_* nem fin_* (a régua vale na
//             porta de dados, não só na tela — folha de pagamento já vazou na
//             Impresilk por porta larga com tela estreita)
//   leitura — só lê (e também não lê rh_* nem fin_*)
//
// Regras herdadas (cada uma custou horas na Impresilk):
//  - lápide (apagado=true), nunca DELETE
//  - rev bump em ml_meta a cada escrita
//  - list pagina NO BANCO (keyset), nunca "carrega tudo e fatia"
//  - upsert devolve o registro COMO FICOU: "não deu erro" não é "gravou"
//  - freio de login ATÔMICO no banco (ml_freio): consumir a ficha na operação
//    que confere, senão 16 senhas no mesmo segundo passam
// ============================================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import {
  normalizarItens, normalizarUrgencia, normalizarSetor, textoQuantidade, gerePedidos,
  destinatariosSolicitacao, avisoMudanca, rotuloUrgencia, SITUACOES_LOTE, ROTULO_SITUACAO,
  normalizarAprovacao, aplicarAprovacao, PODE_APROVAR, categoriaDoProdutoEstoque,
  PRAZO_COLECAO, PRAZO_ID, normalizarPrazo, situacaoPrazo, textoPrazo, trataCompras, dataBR,
} from "../_shared/compras-solicitacao.mjs";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
// Token de MÁQUINA (backup, servidor a servidor). Nunca vai a navegador.
const TOKEN = Deno.env.get("ML_TOKEN") ?? "";
// O segredo que assina os crachás. Próprio da MinasLab — não é o da Impresilk.
const JWT_SECRET = Deno.env.get("ML_JWT_SECRET") ?? "";
// Senha-mestra INICIAL da direção: vale só enquanto a conta "leo" não existir
// em ml_contas (mesmo desenho do Painel da Impresilk). Criada a conta, ela cala.
const SENHA_MESTRA = Deno.env.get("ML_SENHA_MESTRA") ?? "";

const T_REG = "ml_registros";
const T_CFG = "ml_config_global";
const T_META = "ml_meta";
const T_CONTAS = "ml_contas";
const SIS = "minaslab";
const VALIDADE_SEG = 12 * 60 * 60;

const sb = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const resp = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// ---------------------------------------------------------------- criptografia
// Portado de painel/supabase/functions/_shared/cripto.ts SEM mudar o mecanismo:
// reescrever mecanismo de senha é a forma mais fácil de enfraquecer um.
const enc = new TextEncoder();
const dec = new TextDecoder();

function b64urlFromBytes(bytes: Uint8Array) {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function bytesFromB64url(s: string) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const b64urlFromString = (s: string) => b64urlFromBytes(enc.encode(s));
const stringFromB64url = (s: string) => dec.decode(bytesFromB64url(s));

const hexFromBytes = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
function bytesFromHex(h: string) {
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
}

async function chaveHmac(secret: string) {
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

async function assinarJwt(payload: Record<string, unknown>, secret: string, expSeg = VALIDADE_SEG) {
  const agora = Math.floor(Date.now() / 1000);
  const corpo = { ...payload, iat: agora, exp: agora + expSeg };
  const cabecalho = b64urlFromString(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const dados = `${cabecalho}.${b64urlFromString(JSON.stringify(corpo))}`;
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await chaveHmac(secret), enc.encode(dados)));
  return `${dados}.${b64urlFromBytes(sig)}`;
}

async function verificarJwt(token: string, secret: string): Promise<Record<string, unknown> | null> {
  const partes = String(token || "").split(".");
  if (partes.length !== 3) return null;
  const dados = `${partes[0]}.${partes[1]}`;
  let ok = false;
  try {
    ok = await crypto.subtle.verify("HMAC", await chaveHmac(secret), bytesFromB64url(partes[2]), enc.encode(dados));
  } catch {
    return null;
  }
  if (!ok) return null;
  let payload;
  try {
    payload = JSON.parse(stringFromB64url(partes[1]));
  } catch {
    return null;
  }
  if (typeof payload.exp === "number" && payload.exp < Math.floor(Date.now() / 1000)) return null;
  return payload;
}

async function hashSenha(senha: string, saltHex?: string, iter = 120000) {
  const salt = saltHex ? bytesFromHex(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const km = await crypto.subtle.importKey("raw", enc.encode(senha), { name: "PBKDF2" }, false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: iter, hash: "SHA-256" }, km, 256);
  return { hash: hexFromBytes(new Uint8Array(bits)), salt: hexFromBytes(salt), iter };
}

async function conferirSenha(senha: string, reg: { hash?: string; salt?: string; iter?: number }) {
  if (!reg?.hash || !reg?.salt) return false;
  const { hash } = await hashSenha(senha, reg.salt, reg.iter || 120000);
  // Tempo constante: comparar com === vazaria, pelo tempo, quantos caracteres bateram.
  if (hash.length !== reg.hash.length) return false;
  let dif = 0;
  for (let i = 0; i < hash.length; i++) dif |= hash.charCodeAt(i) ^ reg.hash.charCodeAt(i);
  return dif === 0;
}

// "José  Silva" e "jose silva" viram a mesma chave, senão a pessoa não entra.
const normalizarUsuario = (s: unknown): string =>
  String(s || "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

// ---------------------------------------------------------------- infra
// Rev bump: um número por coleção + um global; o cliente compara e só baixa o
// que mudou.
async function bump(colecao: string) {
  const agora = Date.now();
  const { data } = await sb.from(T_META).select("valor").eq("chave", "rev").maybeSingle();
  const atual = (data?.valor as { rev?: number; porColecao?: Record<string, number> }) ?? {};
  await sb.from(T_META).upsert({
    chave: "rev",
    valor: { rev: agora, porColecao: { ...(atual.porColecao ?? {}), [colecao]: agora } },
    atualizado_em: new Date().toISOString(),
  });
}

// Sino do painel (ml_notificacoes) para Compras › Pedidos. Aviso é conforto:
// se falhar, a gravação do pedido já aconteceu e não pode ser desfeita por isso.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function avisarCompras(para: string[], titulo: string, corpo: string, refId = "", link = "/compras?aba=pedidos") {
  const rows = [...new Set(para.filter(Boolean))].map((u) => ({
    usuario: u, tipo: "compras", titulo, corpo, link,
    ref_tipo: "compra", ref_id: UUID_RE.test(refId) ? refId : null,
  }));
  if (!rows.length) return;
  const { error } = await sb.from("ml_notificacoes").insert(rows);
  if (error) console.error("avisarCompras", error);
}

/* Desativar tem de fechar a porta ANTES de o crachá vencer: a cada chamada
   conferimos se a conta segue ativa, com cache de 60s. Banco fora do ar
   ACEITA e não guarda no cache — trancar a casa por uma consulta que falhou é
   pior que um crachá durar mais um pouco. */
const CACHE_ATIVA = new Map<string, { ate: number; ativa: boolean }>();
async function contaSegueAtiva(usuario: string): Promise<boolean> {
  const agora = Date.now();
  const emCache = CACHE_ATIVA.get(usuario);
  if (emCache && emCache.ate > agora) return emCache.ativa;
  try {
    const { data, error } = await sb.from(T_CONTAS).select("ativo").eq("usuario", usuario).maybeSingle();
    if (error) throw new Error(error.message);
    // Conta que não existe no banco: só a mestra (bootstrap) — segue valendo.
    const ativa = data ? data.ativo === true : true;
    CACHE_ATIVA.set(usuario, { ate: agora + 60_000, ativa });
    return ativa;
  } catch {
    return true;
  }
}

/* Coleções da DIREÇÃO: a régua vale AQUI, na porta — não só no menu da tela.
   RH (folha, ficha, ponto) e FINANCEIRO (vendas, títulos, impostos) têm a
   mesma natureza: tela estreita com porta larga já vazou folha de pagamento
   na Impresilk. Quem esconde de verdade é o servidor. */
const ehColecaoRH = (c: string) => c.startsWith("rh_") || c.startsWith("fin_");

// O freio ATÔMICO do login (função SQL ml_freio): consome a ficha na mesma
// operação que confere a janela. >8 tentativas em 15 min = espera.
async function freioEstourado(usuario: string): Promise<boolean> {
  try {
    const { data, error } = await sb.rpc("ml_freio", { p_chave: `freio:${usuario}` });
    if (error) throw new Error(error.message);
    return Number(data) > 8;
  } catch {
    // Freio indisponível não tranca o login: a senha continua sendo conferida.
    return false;
  }
}
async function soltarFreio(usuario: string) {
  try {
    await sb.from(T_META).delete().eq("chave", `freio:${usuario}`);
  } catch { /* melhor esforço */ }
}

// A conta como vai para a tela: NUNCA com hash/salt. A porta larga que devolve
// o registro cru é exatamente o vazamento que a Impresilk já pagou.
const contaLimpa = (c: Record<string, unknown>) => ({
  usuario: c.usuario,
  nome: c.nome,
  papel: c.papel,
  ativo: c.ativo,
  criado_em: c.criado_em,
  paginas_consulta: c.paginas_consulta ?? [],
});

const PAPEIS = ["direcao", "equipe", "leitura"];
const PAGINAS_VALIDAS = new Set(["__matriz_v1", "senhas", "inicio", "calendario", "compromissos", "licitacoes", "marketing", "google-drive", "crm", "gestao-estoque", "gestao-estoque/dashboard", "gestao-estoque/cadastro-insumo", "gestao-estoque/entrada-lote", "gestao-estoque/retirada-baixa", "gestao-estoque/fornecedores", "gestao-estoque/etiquetas", "gestao-estoque/relatorios", "gestao-estoque/configuracoes", "gestao-estoque/pedido-compra", "compras", "compras/estoque", "compras/pedidos", "compras/ordens", "compras/retiradas", "patrimonio", "patrimonio/inventario", "patrimonio/setores", "patrimonio/pendencias", "curva-abc", "curva-abc/clientes", "curva-abc/produtos", "curva-abc/vendedores", "manutencoes", "laboratorio", "financas/servicos-gerados", "financas/visao-geral", "financas/receber", "financas/pagar", "financas/bancos", "financas/conciliacao", "financas/notas", "financas/notas/emitir", "financas/notas/cancelar", "financas/notas/importar-historico", "financas/recibos", "financas/aplicacoes", "financas/socios", "financas/conferencia", "financas/fluxo-caixa", "financas/relatorios", "financas/clientes", "financas/configuracoes", "financas/configuracoes/categorias", "financas/configuracoes/contas", "financas/configuracoes/centros", "financas/configuracoes/formas", "financas/configuracoes/plano-contas", "financas/configuracoes/omie", "lims", "rh", "ponto", "folha-pagamento"]);
// Só valem com a matriz (__matriz_v1): contas antigas nunca herdam estes módulos.
// Finanças por página (Ana, 06/11/2026): todas menos Serviços Gerados, que já era liberável antes.
const PAGINAS_SO_COM_MATRIZ = new Set(["lims", "rh", "ponto", "folha-pagamento", "financas/visao-geral", "financas/receber", "financas/pagar", "financas/bancos", "financas/conciliacao", "financas/notas", "financas/notas/emitir", "financas/notas/cancelar", "financas/notas/importar-historico", "financas/recibos", "financas/aplicacoes", "financas/socios", "financas/conferencia", "financas/fluxo-caixa", "financas/relatorios", "financas/clientes", "financas/configuracoes", "financas/configuracoes/categorias", "financas/configuracoes/contas", "financas/configuracoes/centros", "financas/configuracoes/formas", "financas/configuracoes/plano-contas", "financas/configuracoes/omie"]);
const COLECOES_ESTOQUE: Record<string, string[]> = {
  estoque_produtos_base: ["dashboard", "cadastro-insumo", "entrada-lote", "retirada-baixa", "pedido-compra"],
  estoque_lotes: ["dashboard", "entrada-lote", "retirada-baixa", "etiquetas", "relatorios"],
  estoque_movimentos: ["entrada-lote", "retirada-baixa", "relatorios"],
  estoque_fornecedores: ["dashboard", "entrada-lote", "fornecedores", "pedido-compra"],
  estoque_pedidos: ["dashboard", "pedido-compra"],
  estoque_inspecoes: ["pedido-compra", "relatorios"],
  estoque_avaliacoes_fornecedor: ["fornecedores"],
  estoque_fapes: ["fornecedores"],
  estoque_tipos_documentos_fornecedor: ["fornecedores", "configuracoes"],
  estoque_regras_documentos_fornecedor: ["fornecedores", "configuracoes"],
  estoque_documentos_fornecedor: ["fornecedores"],
  estoque_logs_compras: ["pedido-compra"],
  estoque_devolucoes: ["pedido-compra", "relatorios"],
  estoque_historico_produto_base: ["cadastro-insumo"],
  estoque_config: ["configuracoes"],
};
const COLECOES_COMPRA: Record<string, string[]> = {
  compras: ["pedidos", "ordens"],
  produtos: ["estoque", "pedidos", "ordens", "retiradas"],
  estoque_mov: ["estoque", "pedidos", "retiradas"],
  ordens: ["pedidos", "ordens"],
};
const COLECAO_PAGINA: Record<string, string> = {
  compromissos: "compromissos", licitacoes: "licitacoes",
  manutencoes: "manutencoes", equipamentos: "manutencoes", carros: "manutencoes",
  compras: "compras", produtos: "compras", estoque_mov: "compras", ordens: "compras",
  estoque_produtos_base: "gestao-estoque", estoque_lotes: "gestao-estoque", estoque_movimentos: "gestao-estoque", estoque_fornecedores: "gestao-estoque", estoque_pedidos: "gestao-estoque", estoque_inspecoes: "gestao-estoque", estoque_avaliacoes_fornecedor: "gestao-estoque", estoque_fapes: "gestao-estoque", estoque_tipos_documentos_fornecedor: "gestao-estoque", estoque_regras_documentos_fornecedor: "gestao-estoque", estoque_documentos_fornecedor: "gestao-estoque", estoque_logs_compras: "gestao-estoque", estoque_devolucoes: "gestao-estoque", estoque_historico_produto_base: "gestao-estoque", estoque_config: "gestao-estoque",
  mkt: "marketing", drive_atalhos: "google-drive",
};



/* RH + PONTO — extensões aditivas. As coleções ml_registros/rh_* e a
   autenticação desta função continuam sendo a fonte existente. Dados
   documentais, banco de horas e snapshots ficam em tabelas próprias para
   preservar auditoria e impedir que o JSON genérico vire uma segunda verdade. */
const RH_DOC_BUCKET = "ml-arquivos";
// Links de arquivo da Gestão de Estoque: só do bucket da casa e da pasta estoque/.
const arquivoEstoqueOk = (bucket: unknown, caminho: unknown) =>
  String(bucket ?? "") === RH_DOC_BUCKET && String(caminho ?? "").startsWith("estoque/") && !String(caminho ?? "").includes("..");
const RH_DOC_MAX_BYTES = 25 * 1024 * 1024;

// Hoje no fuso do Brasil (o servidor roda em UTC: depois das 21h "hoje" já seria amanhã).
const hojeBR = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
// Mesmos textos do legado (coluna "Status validade" da planilha).
function statusValidadeBR(validade: unknown): string {
  const v = String(validade ?? "").trim();
  if (!v) return "";
  if (!/^\d{4}-\d{2}-\d{2}/.test(v)) return "Erro verificar";
  const dias = Math.round((Date.parse(v.slice(0, 10) + "T00:00:00Z") - Date.parse(hojeBR() + "T00:00:00Z")) / 86400000);
  return dias < 0 ? "Vencido" : dias < 30 ? "Vencimento em 30 dias" : "Dentro do prazo";
}
// Prazo dos pedidos de material (Compras): um registro só, { ate, definidoPor, ... }.
async function lerPrazoPedidos() {
  const { data, error } = await sb.from(T_REG).select("registro, apagado").eq("colecao", PRAZO_COLECAO).eq("id", PRAZO_ID).maybeSingle();
  if (error) throw error;
  const r = data && !data.apagado ? data.registro as Record<string, unknown> : {};
  return { ate: normalizarPrazo(r.ate) || "", definidoPorNome: String(r.definidoPorNome ?? ""), definidoEm: String(r.definidoEm ?? "") };
}
const ehColecaoEstoque = (c: string) => Object.prototype.hasOwnProperty.call(COLECOES_ESTOQUE, c);

function nomeStorageSeguro(nome: string) {
  return String(nome || "documento").normalize("NFKD").replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 160);
}
function bytesDoBase64(valor: string) {
  let texto = String(valor || "").trim();
  const virgula = texto.indexOf(",");
  if (/^data:/i.test(texto) && virgula >= 0) texto = texto.slice(virgula + 1);
  texto = texto.replace(/\s/g, "").replace(/-/g, "+").replace(/_/g, "/");
  const resto = texto.length % 4;
  if (resto) texto += "=".repeat(4 - resto);
  try {
    const bin = atob(texto);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  } catch {
    throw new Error("Arquivo em base64 inválido.");
  }
}
async function saldoBancoPessoa(pessoaId: string) {
  const { data, error } = await sb.from("rh_banco_horas_movimentos")
    .select("credito_minutos, debito_minutos")
    .eq("pessoa_id", pessoaId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []).reduce((n, m) => n + Number(m.credito_minutos || 0) - Number(m.debito_minutos || 0), 0);
}
async function gravarPontoAuditoria(evento: string, dados: Record<string, unknown>, usuario: string) {
  const { error } = await sb.from("rh_ponto_auditoria").insert({
    pessoa_id: dados.pessoa_id ?? null,
    empresa: dados.empresa ?? null,
    folha_id: dados.folha_id ?? null,
    movimento_id: dados.movimento_id ?? null,
    documento_id: dados.documento_id ?? null,
    evento,
    dados,
    usuario,
  });
  if (error) throw error;
}


const RH_CAMPOS_CONFIRMAVEIS = new Set([
  "nome","cpf","rg","uf","dataNascimento","estadoCivil","sexo","nacionalidade","naturalidade",
  "telefone","email","endereco","numero","complemento","bairro","cidade","cep",
  "nomeMae","nomePai","pis","ctps","serieCtps","admissao","numeroFicha","matriculaEsocial",
  "cargo","cbo","salario","tipoSalario","tipoContrato","jornada","escala","horasSemanais",
  "empresa","setor","centroCusto","vinculo","escolaridade","formacao","registroConselho",
  "contatoEmergencia"
]);
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return resp({ erro: "Use POST." }, 405);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return resp({ erro: "JSON inválido." }, 400);
  }
  const action = String(body.action ?? "");

  try {
    // ---------------- ping: aberto (é o "está no ar?") ----------------
    if (action === "ping") return resp({ ok: true, agora: new Date().toISOString() });

    // ---------------- entrar: a única outra ação sem crachá ----------------
    if (action === "entrar") {
      if (!JWT_SECRET) return resp({ erro: "O sistema ainda não foi ligado (falta o segredo do crachá)." }, 503);
      const usuario = normalizarUsuario(body.usuario);
      const senha = String(body.senha ?? "");
      if (!usuario || !senha) return resp({ erro: "Informe usuário e senha." }, 400);
      if (await freioEstourado(usuario)) {
        return resp({ erro: "Muitas tentativas seguidas. Espere 15 minutos e tente de novo." }, 429);
      }

      // Banco fora do ar NÃO é "senha errada": engolir o erro aqui mandava a
      // pessoa pedir redefinição por uma falha que era do servidor — e ainda
      // ressuscitava a senha-mestra com a conta já criada.
      const { data: conta, error: erroConta } = await sb.from(T_CONTAS).select("*").eq("usuario", usuario).maybeSingle();
      if (erroConta) return resp({ erro: "O servidor falhou agora. Tente de novo em instantes." }, 503);

      if (conta) {
        if (conta.ativo !== true) return resp({ erro: "Esta conta está desativada. Fale com a direção." }, 403);
        const ok = await conferirSenha(senha, conta.senha ?? {});
        if (!ok) return resp({ erro: "Usuário ou senha errados." }, 401);
        await soltarFreio(usuario);
        const paginas_consulta = Array.isArray(conta.paginas_consulta) ? conta.paginas_consulta : [];
        const token = await assinarJwt({ sub: usuario, nome: conta.nome, papel: conta.papel, sis: SIS }, JWT_SECRET);
        return resp({ token, usuario, nome: conta.nome, papel: conta.papel, paginas_consulta });
      }

      /* BOOTSTRAP: a senha-mestra vale SÓ para "leo" e SÓ enquanto a conta
         dele não existir no banco (mesmo desenho do Painel da Impresilk:
         MASTER_SENHA é a inicial; depois, vale a conta gravada). */
      if (usuario === "leo" && SENHA_MESTRA && senha === SENHA_MESTRA) {
        await soltarFreio(usuario);
        const token = await assinarJwt({ sub: "leo", nome: "Léo", papel: "direcao", sis: SIS }, JWT_SECRET);
        return resp({ token, usuario: "leo", nome: "Léo", papel: "direcao", mestra: true });
      }

      return resp({ erro: "Usuário ou senha errados." }, 401);
    }

    // ---------------- estoqueScanEnviar: o escaneador do PC (NAPS2) manda o PDF ----------------
    // Não leva crachá de login: leva um ticket curto (15 min) emitido por estoqueScanToken. O ticket não serve de
    // crachá (não tem sis) e só grava UM arquivo PDF/imagem numa área temporária, que a tela do usuário busca e apaga.
    if (action === "estoqueScanEnviar") {
      const t = JWT_SECRET ? await verificarJwt(String(body.token ?? ""), JWT_SECRET) : null;
      const sid = String(t?.sid ?? "");
      if (!t || t.tipo !== "scan-pc" || t.sis || !/^[0-9a-f-]{36}$/.test(sid)) return resp({ erro: "Ticket de escaneamento inválido ou vencido. Clique em Escanear de novo no sistema." }, 401);
      const quem = String(t.sub ?? ""); if (!quem || !(await contaSegueAtiva(quem))) return resp({ erro: "Conta desativada ou ticket inválido." }, 401);
      const nomeOriginal = String(body.nomeOriginal ?? "").trim(), ext = (nomeOriginal.split(".").pop() || "").toLowerCase();
      if (!["pdf", "jpg", "jpeg", "png"].includes(ext)) return resp({ erro: "Formato não permitido. Envie PDF ou imagem." }, 415);
      const bytes = bytesDoBase64(String(body.arquivoBase64 ?? "")); if (!bytes.byteLength) return resp({ erro: "Arquivo vazio." }, 400);
      if (bytes.byteLength > 20 * 1024 * 1024) return resp({ erro: "O arquivo passa de 20 MB. Diminua a resolução do escaneamento." }, 413);
      const mime = ext === "pdf" ? "application/pdf" : ext === "png" ? "image/png" : "image/jpeg";
      const up = await sb.storage.from(RH_DOC_BUCKET).upload(`estoque/scan-temp/${sid}.${ext}`, bytes, { contentType: mime, upsert: true }); if (up.error) throw up.error;
      await sb.storage.from(RH_DOC_BUCKET).upload(`estoque/scan-temp/${sid}.nome`, new TextEncoder().encode(nomeOriginal.replace(/[\\/\p{Cc}]/gu, "_").slice(0, 200)), { contentType: "text/plain", upsert: true });
      return resp({ ok: true });
    }

    // ---------------- daqui para baixo: crachá ou token de máquina ----------------
    const m = String(req.headers.get("authorization") ?? "").match(/^Bearer\s+(.+)$/i);
    const cracha = m && JWT_SECRET ? await verificarJwt(m[1], JWT_SECRET) : null;
    const crachaValido = cracha && cracha.sis === SIS ? cracha : null;
    const ehMaquina = !!TOKEN && req.headers.get("x-token") === TOKEN;
    if (!crachaValido && !ehMaquina) return resp({ erro: "Entre no sistema.", semSessao: true }, 401);

    const usuario = String(crachaValido?.sub ?? "");
    const papel = ehMaquina ? "maquina" : String(crachaValido?.papel ?? "");
    if (crachaValido && !(await contaSegueAtiva(usuario))) {
      return resp({ erro: "Esta conta foi desativada.", semSessao: true }, 401);
    }

    const ehDirecao = papel === "direcao" || ehMaquina;
    // Permissões retiradas passam a valer imediatamente, inclusive com token antigo.
    let permissoes: string[] = [];
    // Papel lido agora na conta: gravar no financeiro (fin_*) exige "equipe" na conta, não só no crachá.
    let papelConta = "";
    if (!ehDirecao) {
      const { data: contaPermissoes, error: erroPermissoes } = await sb.from(T_CONTAS)
        .select("paginas_consulta,papel").eq("usuario", usuario).maybeSingle();
      if (erroPermissoes || !contaPermissoes) return resp({ erro: "Não foi possível confirmar suas permissões.", semPermissao: true }, 403);
      permissoes = Array.isArray(contaPermissoes.paginas_consulta) ? contaPermissoes.paginas_consulta : [];
      papelConta = String(contaPermissoes.papel ?? "");
    }
    const matrizAtiva = permissoes.includes("__matriz_v1");
    // RH e Ponto liberáveis por pessoa na tela Acessos (Ana, 05/11/2026). Sem a
    // liberação, rh_* continua só da direção. "folha-pagamento" = a aba Folha de
    // Pagamento do RH (salário líquido, comissões, extras).
    const COLECOES_RH_PAGINAS: Record<string, string[]> = {
      rh_pessoas: ["rh", "ponto", "folha-pagamento", "financas/recibos"],
      rh_historico: ["rh"], rh_movimentacoes: ["rh"], rh_ferias: ["rh"], rh_feedbacks: ["rh"], rh_exames: ["rh"], rh_vencimentos: ["rh"],
      rh_comercial_feedbacks: ["rh"], rh_comercial_equipe: ["rh"], rh_lab_feedbacks: ["rh"], rh_lab_equipe: ["rh"],
      rh_ponto: ["rh", "ponto"], rh_ponto_dia: ["rh", "ponto", "folha-pagamento"],
      rh_folha_pagamento: ["folha-pagamento"], rh_comercial_comissoes: ["folha-pagamento", "financas/recibos"],
      // Finanças liberáveis por pessoa (Ana, 06/11/2026). A tela Recibos de comissão
      // lista comissões e pessoas: "financas/recibos" só LÊ essas duas (ver ESCRITA abaixo).
      fin_recibos: ["financas/recibos"], fin_aplicacao_saldos: ["financas/aplicacoes"],
      // Grupos de clientes da Curva ABC (18/12/2026): quem tem Curva ABC (ou a aba
      // Clientes) lê; com papel "equipe", também cria e edita (ver podeGravarColecaoRH).
      fin_grupos: ["curva-abc", "curva-abc/clientes"],
    };
    // A Folha de Pagamento é aba do RH: sem "rh" ela não vale (a tela marca as duas juntas).
    const temPagina = (p: string) => permissoes.includes(p) && (p !== "folha-pagamento" || permissoes.includes("rh"));
    // Gravar a ficha (rh_pessoas) é do RH e da Folha; o Ponto só LÊ a ficha (usa o salário no desconto de faltas).
    // Recibos de comissão não grava comissões nem fichas: só a Folha/RH.
    const ESCRITA_RH_PAGINAS: Record<string, string[]> = { ...COLECOES_RH_PAGINAS, rh_pessoas: ["rh", "folha-pagamento"], rh_comercial_comissoes: ["folha-pagamento"] };
    const liberadoEm = (...paginas: string[]) => ehDirecao || (matrizAtiva && paginas.some(temPagina));
    const podeRH = (colecao: string) => matrizAtiva && (COLECOES_RH_PAGINAS[colecao] || []).some(temPagina);
    const podeGravarColecaoRH = (colecao: string) => matrizAtiva && (ESCRITA_RH_PAGINAS[colecao] || []).some(temPagina) &&
      (!colecao.startsWith("fin_") || papelConta === "equipe");
    // Ações próprias do RH/Ponto: ler com a liberação; gravar só "equipe" com a liberação.
    const podeLerRH = (...paginas: string[]) => liberadoEm(...paginas);
    const podeGravarRH = (...paginas: string[]) => ehDirecao || (papel === "equipe" && liberadoEm(...paginas));
    const podeConsultarColecao = (colecao: string) => {
      if (ehDirecao) return true;
      if (podeRH(colecao)) return true;
      if (ehColecaoRH(colecao)) return matrizAtiva &&
        ["fin_receber", "fin_clientes", "fin_categorias"].includes(colecao) &&
        permissoes.some(p => p === "curva-abc" || p.startsWith("curva-abc/"));
      if (!matrizAtiva) return true;
      // Estoque de Compras: TODOS veem o saldo (Léo, 19/11/2026). Escrever segue
      // podeEscreverColecao (Acessos).
      if (colecao === "produtos" || colecao === "estoque_mov") return true;
      const pagina = COLECAO_PAGINA[colecao];
      return !!pagina && (
        permissoes.includes(pagina) ||
        (pagina === "compras" && (COLECOES_COMPRA[colecao] || []).some(tab => permissoes.includes("compras/" + tab))) ||
        (pagina === "gestao-estoque" && (COLECOES_ESTOQUE[colecao] || []).some(tab => permissoes.includes("gestao-estoque/" + tab))) ||
        (permissoes.includes("calendario") && ["compromissos", "licitacoes", "manutencoes", "equipamentos", "carros"].includes(colecao)) ||
        (permissoes.includes("inicio") && ["compromissos", "licitacoes", "manutencoes", "compras"].includes(colecao))
      );
    };
    // Escrita: direção sempre; equipe sem matriz como antes; equipe COM matriz
    // edita só as coleções das páginas marcadas para ela em Acessos (a página
    // em si — "calendario"/"inicio" dão só leitura). Leitura nunca escreve.
    const podeEscreverColecao = (colecao: string) => {
      if (ehDirecao) return true;
      if (papel !== "equipe") return false;
      if (!matrizAtiva) return true;
      if (ehColecaoRH(colecao)) return podeGravarColecaoRH(colecao);
      const pagina = COLECAO_PAGINA[colecao];
      return !!pagina && (
        permissoes.includes(pagina) ||
        (pagina === "compras" && (COLECOES_COMPRA[colecao] || []).some(tab => permissoes.includes("compras/" + tab)))
      );
    };
    const podeEditarEstoque = (secao: string) => ehDirecao || (papel === "equipe" && (
      !matrizAtiva || permissoes.includes("gestao-estoque") || permissoes.includes("gestao-estoque/" + secao)
    ));

    // Compras › Pedidos: quem GERE (vê a lista da equipe e muda a situação) e
    // quem só PEDE e acompanha o que pediu (todo o resto do painel).
    const gereCompras = gerePedidos({ papel: ehMaquina ? "maquina" : papel, permissoes }) && podeEscreverColecao("compras");

    switch (action) {
      case "rev": {
        const { data } = await sb.from(T_META).select("valor").eq("chave", "rev").maybeSingle();
        return resp({ rev: data?.valor ?? { rev: 0, porColecao: {} } });
      }

      case "list": {
        const colecao = String(body.colecao ?? "");
        if (!colecao) return resp({ erro: "Informe a coleção." }, 400);
        if (!podeConsultarColecao(colecao)) {
          return resp({ erro: "Estas informações são só da direção.", semPermissao: true }, 403);
        }
        const desde = String(body.desde ?? "") || "1970-01-01";
        // Cursor COMPOSTO (atualizado_em, id): só o timestamp deixava sumir,
        // em silêncio, o registro que dividia o mesmo instante com a fronteira
        // da página (gravação em lote, restauração de backup).
        const desdeId = String(body.desdeId ?? "");
        const limite = Math.min(Number(body.limite ?? 200), 500);
        let q = sb
          .from(T_REG)
          .select("id, registro, apagado, atualizado_em")
          .eq("colecao", colecao);
        q = desdeId
          ? q.or(`atualizado_em.gt."${desde}",and(atualizado_em.eq."${desde}",id.gt."${desdeId}")`)
          : q.gt("atualizado_em", desde);
        const { data, error } = await q
          .order("atualizado_em", { ascending: true })
          .order("id", { ascending: true })
          .limit(limite);
        if (error) throw error;
        const ultimo = data.length === limite ? data[data.length - 1] : null;
        return resp({ itens: data, proximo: ultimo?.atualizado_em ?? null, proximoId: ultimo?.id ?? null });
      }

      /* VÁRIAS COLEÇÕES NUMA CHAMADA — o conserto da lentidão, medido antes
         de escrito: cada ida e volta ao servidor custa ~0,2s daqui do Brasil, e
         rh_ponto_dia sozinha eram 3 páginas SEQUENCIAIS (~2,1s). Abrir o Ponto
         somava 6+ chamadas. Aqui o banco é vizinho da função: varrer tudo do
         lado de cá custa milissegundos, e a tela paga UMA viagem.
         O que a porta recusa, ela DEVOLVE em `recusadas` — filtro silencioso é
         concessão que nunca aconteceu, e a tela precisa saber o que não veio. */
      case "listarVarias": {
        const pedidas = Array.isArray(body.colecoes) ? body.colecoes.map(String) : [];
        if (!pedidas.length || pedidas.length > 20) {
          return resp({ erro: "Informe de 1 a 20 coleções." }, 400);
        }
        const colecoes: Record<string, unknown[]> = {};
        const recusadas: string[] = [];
        for (const nome of pedidas) {
          if (!podeConsultarColecao(nome)) { recusadas.push(nome); continue; }
          const itens: unknown[] = [];
          let desde = "1970-01-01";
          let desdeId = "";
          for (;;) {
            let q = sb.from(T_REG)
              .select("id, registro, apagado, atualizado_em")
              .eq("colecao", nome)
              .order("atualizado_em", { ascending: true })
              .order("id", { ascending: true })
              .limit(1000);
            // Mesmo cursor composto do list: registro que divide o instante
            // com a fronteira da página não pode sumir calado.
            q = desdeId
              ? q.or(`atualizado_em.gt.${desde},and(atualizado_em.eq.${desde},id.gt.${desdeId})`)
              : q.gt("atualizado_em", desde);
            const { data, error } = await q;
            if (error) throw error;
            for (const l of data ?? []) {
              if (!l.apagado) itens.push(l.registro);
            }
            if (!data || data.length < 1000) break;
            desde = String(data[data.length - 1].atualizado_em);
            desdeId = String(data[data.length - 1].id);
          }
          colecoes[nome] = itens;
        }
        const { data: revLinha } = await sb.from(T_META).select("valor").eq("chave", "rev").maybeSingle();
        return resp({ colecoes, recusadas, rev: revLinha?.valor ?? { rev: 0, porColecao: {} } });
      }

      case "get": {
        const colecao = String(body.colecao ?? "");
        if (!podeConsultarColecao(colecao)) {
          return resp({ erro: "Estas informações são só da direção.", semPermissao: true }, 403);
        }
        const { data } = await sb
          .from(T_REG)
          .select("registro, apagado")
          .eq("colecao", colecao)
          .eq("id", String(body.id))
          .maybeSingle();
        return resp({ registro: data && !data.apagado ? data.registro : null });
      }

      case "estoqueFornecedorDriveVincular":
      case "estoqueFornecedorDriveCriar": {
        if (!podeEditarEstoque("fornecedores")) return resp({erro:"Seu acesso lê, mas não edita fornecedores.",semPermissao:true},403);
        const acao=action==="estoqueFornecedorDriveCriar"?"criar":"vincular";
        const r=await fetch(SUPABASE_URL+"/functions/v1/ml-google-drive-fornecedor",{method:"POST",headers:{"content-type":"application/json","x-token":TOKEN},body:JSON.stringify({action:acao,fornecedorId:body.fornecedorId,pastaId:body.pastaId})});
        const j=await r.json();if(!r.ok)return resp(j,r.status);await bump("estoque_fornecedores");return resp(j);
      }
      case "estoqueDocumentoDriveUpload": {
        if (!podeEditarEstoque("fornecedores")) return resp({erro:"Seu acesso lê, mas não edita fornecedores.",semPermissao:true},403);
        const r=await fetch(SUPABASE_URL+"/functions/v1/ml-google-drive-documento",{method:"POST",headers:{"content-type":"application/json","x-token":TOKEN},body:JSON.stringify(body)});
        const j=await r.json();if(!r.ok)return resp(j,r.status);await bump("estoque_documentos_fornecedor");return resp(j);
      }

      case "estoqueFornecedorExcluir": {
        if (!podeEditarEstoque("fornecedores")) return resp({erro:"Seu acesso lê, mas não exclui fornecedores.",semPermissao:true},403);
        const id=String(body.id??"").trim();if(!id)return resp({erro:"Fornecedor obrigatório."},400);
        const colecoesVinculo=["estoque_avaliacoes_fornecedor","estoque_documentos_fornecedor","estoque_fapes","estoque_pedidos","estoque_inspecoes"];
        for(const col of colecoesVinculo){const {data,error}=await sb.from(T_REG).select("id,registro").eq("colecao",col).eq("apagado",false);if(error)throw error;const vinc=(data??[]).some(x=>{const r=x.registro as Record<string,unknown>;return String(r.fornecedorId??r.fornecedor_id??r.idFornecedor??"")===id});if(vinc)return resp({erro:"Fornecedor possui histórico ou vínculos e não pode ser excluído. Altere o status para INATIVO para preservar a rastreabilidade."},409)}
        const {data:fr,error:fe}=await sb.from(T_REG).select("registro,apagado").eq("colecao","estoque_fornecedores").eq("id",id).maybeSingle();if(fe)throw fe;if(!fr||fr.apagado)return resp({erro:"Fornecedor não localizado."},404);
        {
          // Como no legado: bloqueia por vínculo em estoque (lotes), produtos base, pedidos e inspeções, casando por CNPJ ou nome.
          const alvo=fr.registro as Record<string,unknown>,nomeAlvo=String(alvo.nome??"").trim().toUpperCase(),cnpjAlvo=String(alvo.cnpj??"").replace(/\D/g,"");
          const porNomeOuCnpj=(r:Record<string,unknown>)=>{const rn=String(r.fornecedor??r.fornecedorAtual??r.nome??"").trim().toUpperCase(),rc=String(r.cnpj??"").replace(/\D/g,"");return (!!nomeAlvo&&rn===nomeAlvo)||(!!cnpjAlvo&&rc===cnpjAlvo)};
          for(const [col,rotulo] of [["estoque_lotes","lotes em estoque"],["estoque_produtos_base","produtos base"],["estoque_pedidos","pedidos de compra"],["estoque_inspecoes","inspeções de recebimento"]] as const){
            const {data:rs,error:re}=await sb.from(T_REG).select("registro").eq("colecao",col).eq("apagado",false);if(re)throw re;
            if((rs??[]).some(x=>porNomeOuCnpj(x.registro as Record<string,unknown>)))return resp({erro:`Fornecedor vinculado a ${rotulo} e não pode ser excluído. Altere o status para INATIVO para preservar a rastreabilidade.`},409);
          }
        }
        const agora=new Date().toISOString();const {error:ue}=await sb.from(T_REG).update({apagado:true,atualizado_em:agora}).eq("colecao","estoque_fornecedores").eq("id",id).eq("apagado",false);if(ue)throw ue;
        await sb.from(T_REG).insert({colecao:"estoque_auditoria",id:"AUD-FORN-"+crypto.randomUUID(),registro:{evento:"EXCLUSAO_FORNECEDOR",fornecedorId:id,snapshot:fr.registro,usuario,data:agora},apagado:false,atualizado_em:agora});await bump("estoque_fornecedores");return resp({ok:true});
      }

      case "estoqueFornecedorAvaliar": {
        if (!podeEditarEstoque("fornecedores")) return resp({erro:"Seu acesso lê, mas não qualifica fornecedores.",semPermissao:true},403);
        const fornecedorId=String(body.fornecedorId??"").trim();
        const avaliacao=(body.avaliacao??{}) as Record<string,unknown>;
        if(!fornecedorId) return resp({erro:"Fornecedor obrigatório."},400);
        // FAPE: cada critério é SIM (2 pts) / NÃO (0) / NÃO SE APLICA (fora da conta). A nota é calculada aqui, não na tela.
        const semAcento=(v:unknown)=>String(v??"").normalize("NFD").replace(/\p{M}/gu,"").trim().toUpperCase().replace(/\s+/g," ");
        // De 1 a 12 critérios (a quantidade vem de Configurações e é gravada na avaliação); sem qtdCriterios valem 4, como antes.
        const qtdBruta=Number(avaliacao.qtdCriterios), qtdCrit=Number.isInteger(qtdBruta)&&qtdBruta>=1&&qtdBruta<=12?qtdBruta:4;
        const respostas=Array.from({length:qtdCrit},(_,k)=>k+1).map(i=>{const k=semAcento(avaliacao[`criterio${i}Resposta`]);return k==="SIM"?"SIM":k==="NAO"?"NÃO":(k==="NAO SE APLICA"||k==="N/A")?"NÃO SE APLICA":"";});
        // Faixas do modelo antigo (0–2 de 8 RUIM, 3–5 BOM, 6–8 ÓTIMO) em percentual, com contas inteiras: ≤25% RUIM, ≤62,5% BOM, acima ÓTIMO.
        const classificar=(nota:number,maximo:number)=>nota*4<=maximo?"RUIM":nota*8<=maximo*5?"BOM":"ÓTIMO";
        if(respostas.some(r=>r)){
          if(respostas.some(r=>!r)) return resp({erro:"Responda todos os critérios com Sim, Não ou Não se aplica."},400);
          const aplicaveis=respostas.filter(r=>r!=="NÃO SE APLICA").length;
          if(!aplicaveis) return resp({erro:"Pelo menos um critério precisa se aplicar ao fornecedor."},400);
          const nota=respostas.filter(r=>r==="SIM").length*2, maximo=aplicaveis*2;
          respostas.forEach((r,i)=>{avaliacao[`criterio${i+1}Resposta`]=r; avaliacao[`criterio${i+1}Nota`]=r==="SIM"?2:r==="NÃO"?0:null;});
          avaliacao.qtdCriterios=qtdCrit; avaliacao.notaFinal=nota; avaliacao.notaMaxima=maximo; avaliacao.percentual=Math.round(nota/maximo*1000)/10; avaliacao.classificacaoNota=classificar(nota,maximo);
        } else {
          // Formato antigo (notas 0 a 2 por critério), mantido por compatibilidade.
          const notas=[1,2,3,4].map(i=>Number(avaliacao[`c${i}`]??avaliacao[`criterio${i}Nota`]??avaliacao[`criterio_${i}_nota`]??0));
          if(notas.some(x=>!Number.isInteger(x)||x<0||x>2)) return resp({erro:"As quatro notas devem ser inteiros entre 0 e 2."},400);
          const total=notas.reduce((a,b)=>a+b,0);
          avaliacao.notaFinal=total; avaliacao.classificacaoNota=total<=2?"RUIM":total<=5?"BOM":"ÓTIMO";
        }
        const {data,error}=await sb.rpc("ml_estoque_avaliar_fornecedor",{p_avaliacao:avaliacao,p_fornecedor_id:fornecedorId,p_usuario:usuario||"maquina"});
        if(error) throw error;
        await bump("estoque_avaliacoes_fornecedor"); await bump("estoque_fornecedores");
        return resp(data??{ok:true});
      }

      case "estoqueFapeUpload": {
        if (!podeEditarEstoque("fornecedores")) return resp({erro:"Seu acesso lê, mas não edita fornecedores.",semPermissao:true},403);
        const fornecedorId=String(body.fornecedorId??""),base64=String(body.arquivoBase64??"");if(!fornecedorId||!base64)return resp({erro:"Fornecedor e PDF são obrigatórios."},400);
        const {data:fr,error:fe}=await sb.from(T_REG).select("registro,apagado").eq("colecao","estoque_fornecedores").eq("id",fornecedorId).maybeSingle();if(fe)throw fe;if(!fr||fr.apagado)return resp({erro:"Fornecedor não localizado."},404);
        const {data:avs,error:ae}=await sb.from(T_REG).select("registro").eq("colecao","estoque_avaliacoes_fornecedor").eq("apagado",false);if(ae)throw ae;
        const lista=(avs??[]).map(x=>x.registro as Record<string,unknown>).filter(a=>String(a.fornecedorId??"")===fornecedorId),inicial=lista.find(a=>String(a.tipoAvaliacao??"").toUpperCase()==="INICIAL");
        if(!inicial)return resp({erro:"A FAPE exige uma avaliação inicial do fornecedor."},409);
        const reavs=lista.filter(a=>String(a.tipoAvaliacao??"").toUpperCase()==="REAVALIACAO_SEMESTRAL"),bytes=bytesDoBase64(base64);if(bytes.byteLength>RH_DOC_MAX_BYTES)return resp({erro:"O PDF excede 25 MB."},413);
        const agora=new Date().toISOString(),id="FAPE-"+agora.replace(/\D/g,"").slice(0,14)+"-"+crypto.randomUUID().slice(0,6).toUpperCase(),nome=nomeStorageSeguro(`FAPE_${fornecedorId}_${agora.slice(0,10)}.pdf`),storagePath=`estoque/fornecedores/${fornecedorId}/fapes/${id}-${nome}`;
        const dr=await fetch(SUPABASE_URL+"/functions/v1/ml-google-drive-documento",{method:"POST",headers:{"content-type":"application/json","x-token":TOKEN},body:JSON.stringify({action:"fape",fornecedorId,arquivoBase64:base64,nomeOriginal:nome})});const dj=await dr.json();if(!dr.ok)return resp(dj,dr.status);
        if(!dj?.arquivo?.id||!dj?.arquivo?.url)return resp({erro:"O Google Drive não confirmou o arquivamento da FAPE."},502);const fornecedor=fr.registro as Record<string,unknown>,registro:Record<string,unknown>={id,fornecedorId,cnpj:String(fornecedor.cnpj??""),nomeArquivo:String(dj.arquivo.name||nome),driveFileId:String(dj.arquivo.id),driveUrl:String(dj.arquivo.url),dataGeracao:agora,usuario,avaliacaoInicialId:String(inicial.id??""),qtdReavaliacoes:reavs.length,createdAt:agora};
        const {error:ie}=await sb.from(T_REG).insert({colecao:"estoque_fapes",id,registro,apagado:false,atualizado_em:agora});if(ie)throw ie;await bump("estoque_fapes");return resp({ok:true,fape:registro});
      }

      case "estoqueFapeUrl": {
        if (!podeConsultarColecao("estoque_fapes")) return resp({erro:"Sem acesso às FAPEs.",semPermissao:true},403);
        const id=String(body.id??"");if(!id)return resp({erro:"FAPE obrigatória."},400);
        const {data,error}=await sb.from(T_REG).select("registro,apagado").eq("colecao","estoque_fapes").eq("id",id).maybeSingle();if(error)throw error;if(!data||data.apagado)return resp({erro:"FAPE não encontrada."},404);
        const f=data.registro as Record<string,unknown>;if((!f.storageBucket||!f.storagePath)&&f.driveUrl)return resp({url:String(f.driveUrl),legado:true});if(!f.storageBucket||!f.storagePath)return resp({erro:"FAPE sem PDF arquivado."},404);if(!arquivoEstoqueOk(f.storageBucket,f.storagePath))return resp({erro:"Arquivo fora da área da Gestão de Estoque."},403);
        const {data:u,error:ue}=await sb.storage.from(String(f.storageBucket)).createSignedUrl(String(f.storagePath),3600);if(ue)throw ue;return resp({url:u?.signedUrl??null,expiraEmSegundos:3600});
      }

      case "estoqueDocumentoUpload": {
        if (!podeEditarEstoque("fornecedores")) return resp({ erro:"Seu acesso lê, mas não edita fornecedores.", semPermissao:true },403);
        const fornecedorId=String(body.fornecedorId??""), tipoDocumentoId=String(body.tipoDocumentoId??""), nomeOriginal=String(body.nomeOriginal??"").trim(), base64=String(body.arquivoBase64??"");
        if(!fornecedorId||!tipoDocumentoId||!nomeOriginal||!base64) return resp({erro:"Fornecedor, tipo documental e arquivo são obrigatórios."},400);
        const lerReg=async(colecao:string,id:string)=>{const {data,error}=await sb.from(T_REG).select("registro,apagado").eq("colecao",colecao).eq("id",id).maybeSingle();if(error)throw error;return data&&!data.apagado?data.registro as Record<string,unknown>:null};
        const fornecedor=await lerReg("estoque_fornecedores",fornecedorId); if(!fornecedor)return resp({erro:"Fornecedor não localizado."},404);
        const tipo=await lerReg("estoque_tipos_documentos_fornecedor",tipoDocumentoId); if(!tipo)return resp({erro:"Tipo documental não localizado."},404);
        const {data:rr,error:re}=await sb.from(T_REG).select("registro").eq("colecao","estoque_regras_documentos_fornecedor").eq("apagado",false);if(re)throw re;
        const regra=(rr??[]).map(x=>x.registro as Record<string,unknown>).find(r=>String(r.tipoFornecedor??"").toUpperCase()===String(fornecedor.tipoFornecedor??"").toUpperCase()&&String(r.tipoDocumentoId??"")===tipoDocumentoId&&String(r.ativo??"SIM").toUpperCase()!=="NÃO");
        if(!regra||String(regra.regra??"").toUpperCase()==="NÃO SE APLICA")return resp({erro:"Documento não aplicável ou sem regra para este tipo de fornecedor."},409);
        if(String(tipo.possuiValidade??"NÃO").toUpperCase()==="SIM"&&!body.dataValidade)return resp({erro:"Data de validade é obrigatória para este tipo documental."},400);
        const extOriginal=(nomeOriginal.split(".").pop()||"").toLowerCase(),mime=String(body.mimeType||"").toLowerCase();const extPermitida=["pdf","jpg","jpeg","png"].includes(extOriginal),mimePermitido=["application/pdf","image/jpeg","image/png"].includes(mime);if(!extPermitida||!mimePermitido)return resp({erro:"Formato não permitido. Envie PDF, JPG, JPEG ou PNG."},415);const bytes=bytesDoBase64(base64);if(bytes.byteLength>RH_DOC_MAX_BYTES)return resp({erro:"O documento excede o limite de 25 MB."},413);
        const {data:docs,error:de}=await sb.from(T_REG).select("registro").eq("colecao","estoque_documentos_fornecedor").eq("apagado",false);if(de)throw de;
        const versoes=(docs??[]).map(x=>x.registro as Record<string,unknown>).filter(d=>String(d.fornecedorId??"")===fornecedorId&&String(d.tipoDocumentoId??"")===tipoDocumentoId).map(d=>Number(d.versao)||0);
        const versao=(versoes.length?Math.max(...versoes):0)+1,id="DOC-"+crypto.randomUUID().slice(0,10).toUpperCase(),agora=new Date().toISOString();
        const ext=nomeOriginal.includes(".")?"."+nomeOriginal.split(".").pop():"", nomeNovo=nomeStorageSeguro(`${fornecedorId}_${String(tipo.nomeDocumento??tipo.nome??"DOCUMENTO")}_V${versao}_${agora.slice(0,10).replaceAll("-","")}${ext}`);
        const storagePath=`estoque/fornecedores/${fornecedorId}/${id}-${nomeNovo}`;
        const up=await sb.storage.from(RH_DOC_BUCKET).upload(storagePath,bytes,{contentType:mime,upsert:false});if(up.error)throw up.error;
        const registro:Record<string,unknown>={id,fornecedorId,cnpj:String(body.cnpj??fornecedor.cnpj??""),tipoDocumentoId,tipoDocumento:String(tipo.nomeDocumento??tipo.nome??""),dataEmissao:body.dataEmissao||"",dataValidade:body.dataValidade||"",possuiValidade:String(tipo.possuiValidade??"NÃO"),versao,observacao:String(body.observacao??""),ativo:"SIM",usuarioRegistro:usuario,dataRegistro:agora,createdAt:agora,referencia:String(body.referencia??""),storageBucket:RH_DOC_BUCKET,storagePath,nomeArquivo:nomeNovo,tipoMime:mime,tamanhoArquivo:bytes.byteLength,dataUpload:agora,atualizadoPor:usuario,atualizadoEm:agora};
        const {error:ie}=await sb.from(T_REG).insert({colecao:"estoque_documentos_fornecedor",id,registro,apagado:false,atualizado_em:agora});if(ie){await sb.storage.from(RH_DOC_BUCKET).remove([storagePath]);throw ie}
        await bump("estoque_documentos_fornecedor");return resp({ok:true,documento:registro});
      }

      case "estoqueDocumentoUrl": {
        if (!podeConsultarColecao("estoque_documentos_fornecedor")) return resp({erro:"Sem acesso aos documentos.",semPermissao:true},403);
        const id=String(body.id??"");const {data,error}=await sb.from(T_REG).select("registro,apagado").eq("colecao","estoque_documentos_fornecedor").eq("id",id).maybeSingle();if(error)throw error;if(!data||data.apagado)return resp({erro:"Documento não encontrado."},404);
        const d=data.registro as Record<string,unknown>;if(d.storageBucket&&d.storagePath){if(!arquivoEstoqueOk(d.storageBucket,d.storagePath))return resp({erro:"Arquivo fora da área da Gestão de Estoque."},403);const {data:u,error:ue}=await sb.storage.from(String(d.storageBucket)).createSignedUrl(String(d.storagePath),3600);if(ue)throw ue;return resp({url:u?.signedUrl??null,expiraEmSegundos:3600})}
        if(d.driveUrl)return resp({url:String(d.driveUrl),legado:true});return resp({erro:"Documento sem arquivo vinculado."},404);
      }

      case "estoqueConfigDocumentoSalvar": {
        if (!podeEditarEstoque("configuracoes")) return resp({erro:"Seu acesso lê, mas não edita configurações.",semPermissao:true},403);
        const tipo=String(body.tipo??"").toUpperCase(), registro={...((body.registro||{}) as Record<string,unknown>)}, agora=new Date().toISOString();
        if(tipo==="DOCUMENTO"){
          const id=String(registro.id??registro.idTipoDocumento??crypto.randomUUID()),nome=String(registro.nomeDocumento??"").trim().toUpperCase(),validade=String(registro.possuiValidade??"NÃO").toUpperCase();
          if(!nome)return resp({erro:"Nome do documento é obrigatório."},400);if(!["SIM","NÃO"].includes(validade))return resp({erro:"Possui validade deve ser SIM ou NÃO."},400);
          const alerta=registro.prazoAlertaDias;if(validade==="SIM"&&alerta!==""&&alerta!=null&&(!Number.isInteger(Number(alerta))||Number(alerta)<0))return resp({erro:"Prazo de alerta deve ser inteiro maior ou igual a zero."},400);
          const {data:rows,error:e}=await sb.from(T_REG).select("id,registro").eq("colecao","estoque_tipos_documentos_fornecedor").eq("apagado",false);if(e)throw e;
          if((rows??[]).some(x=>x.id!==id&&String((x.registro as Record<string,unknown>).nomeDocumento??(x.registro as Record<string,unknown>).nome??"").trim().toUpperCase()===nome))return resp({erro:"Já existe um tipo documental com este nome."},409);
          Object.assign(registro,{id,nomeDocumento:nome,nome,possuiValidade:validade,prazoAlertaDias:validade==="SIM"?(alerta===""||alerta==null?"":Number(alerta)):"",atualizadoPor:usuario||"maquina",atualizadoEm:agora});
          const {data,error}=await sb.from(T_REG).upsert({colecao:"estoque_tipos_documentos_fornecedor",id,registro,apagado:false,atualizado_em:agora}).select("registro").single();if(error)throw error;await bump("estoque_tipos_documentos_fornecedor");return resp({ok:true,registro:data.registro});
        }
        if(tipo==="REGRA"){
          const id=String(registro.id??registro.idRegra??crypto.randomUUID()),tipoFornecedor=String(registro.tipoFornecedor??"").trim().toUpperCase(),tipoDocumentoId=String(registro.tipoDocumentoId??"").trim(),regra=String(registro.regra??"").trim().toUpperCase();
          if(!tipoFornecedor||!tipoDocumentoId)return resp({erro:"Tipo de fornecedor e documento são obrigatórios."},400);if(!["OBRIGATÓRIO","OPCIONAL","NÃO SE APLICA"].includes(regra))return resp({erro:"Regra documental inválida."},400);
          const {data:tip}=await sb.from(T_REG).select("registro,apagado").eq("colecao","estoque_tipos_documentos_fornecedor").eq("id",tipoDocumentoId).maybeSingle();if(!tip||tip.apagado)return resp({erro:"Tipo documental não localizado."},404);
          const tr=tip.registro as Record<string,unknown>;if(String(tr.ativo??"SIM").toUpperCase()==="NÃO")return resp({erro:"Não é possível vincular regra a documento inativo."},409);
          const {data:rows,error:e}=await sb.from(T_REG).select("id,registro").eq("colecao","estoque_regras_documentos_fornecedor").eq("apagado",false);if(e)throw e;
          if((rows??[]).some(x=>x.id!==id&&String((x.registro as Record<string,unknown>).tipoFornecedor??"").toUpperCase()===tipoFornecedor&&String((x.registro as Record<string,unknown>).tipoDocumentoId??"")===tipoDocumentoId&&String((x.registro as Record<string,unknown>).ativo??"SIM").toUpperCase()!=="NÃO"))return resp({erro:"Já existe regra ativa para este tipo de fornecedor e documento."},409);
          Object.assign(registro,{id,tipoFornecedor,tipoDocumentoId,tipoDocumento:String(tr.nomeDocumento??tr.nome??""),regra,atualizadoPor:usuario||"maquina",atualizadoEm:agora});
          const {data,error}=await sb.from(T_REG).upsert({colecao:"estoque_regras_documentos_fornecedor",id,registro,apagado:false,atualizado_em:agora}).select("registro").single();if(error)throw error;await bump("estoque_regras_documentos_fornecedor");return resp({ok:true,registro:data.registro});
        }
        return resp({erro:"Tipo de configuração documental inválido."},400);
      }

      case "estoqueConfigDocumentoExcluir": {
        if (!podeEditarEstoque("configuracoes")) return resp({erro:"Seu acesso lê, mas não edita configurações.",semPermissao:true},403);
        const tipo=String(body.tipo??"").toUpperCase(),id=String(body.id??"");if(!id)return resp({erro:"Identificador obrigatório."},400);
        if(tipo==="DOCUMENTO"){
          const {data:docs}=await sb.from(T_REG).select("id").eq("colecao","estoque_documentos_fornecedor").eq("apagado",false).filter("registro->>tipoDocumentoId","eq",id).limit(1);
          const {data:regs}=await sb.from(T_REG).select("id").eq("colecao","estoque_regras_documentos_fornecedor").eq("apagado",false).filter("registro->>tipoDocumentoId","eq",id).limit(1);
          if((docs?.length||0)||(regs?.length||0))return resp({erro:"Este tipo documental possui documentos ou regras vinculadas. Inative-o em vez de excluir."},409);
          const {error}=await sb.from(T_REG).update({apagado:true,atualizado_em:new Date().toISOString()}).eq("colecao","estoque_tipos_documentos_fornecedor").eq("id",id).eq("apagado",false);if(error)throw error;await bump("estoque_tipos_documentos_fornecedor");return resp({ok:true});
        }
        if(tipo==="REGRA"){
          const {data:docs}=await sb.from(T_REG).select("id").eq("colecao","estoque_documentos_fornecedor").eq("apagado",false).filter("registro->>tipoDocumentoId","eq",String(body.tipoDocumentoId??"")).limit(1);
          if(docs?.length)return resp({erro:"Há histórico documental vinculado a esta regra. Inative-a em vez de excluir."},409);
          const {error}=await sb.from(T_REG).update({apagado:true,atualizado_em:new Date().toISOString()}).eq("colecao","estoque_regras_documentos_fornecedor").eq("id",id).eq("apagado",false);if(error)throw error;await bump("estoque_regras_documentos_fornecedor");return resp({ok:true});
        }
        return resp({erro:"Tipo inválido."},400);
      }

      case "estoqueSalvar": {
        const colecao = String(body.colecao ?? "");
        const registro = body.registro as Record<string, unknown>;
        const mapa: Record<string,string> = {
          estoque_produtos_base:"cadastro-insumo", estoque_fornecedores:"fornecedores",
          // Avaliações, FAPEs e documentos NÃO entram aqui: gravam só pelas ações
          // próprias, que validam o arquivo e o caminho no Storage.
          estoque_tipos_documentos_fornecedor:"configuracoes", estoque_regras_documentos_fornecedor:"configuracoes",
          estoque_config:"configuracoes",
          estoque_historico_produto_base:"cadastro-insumo"
        };
        const secao = mapa[colecao];
        if (!secao || !podeEditarEstoque(secao) || !podeConsultarColecao(colecao)) return resp({ erro:"Seu acesso lê, mas não edita esta parte da Gestão de Estoque.", semPermissao:true },403);
        if (colecao === "estoque_produtos_base" || colecao === "estoque_fornecedores") {
          // ID sequencial (ML-nn / F-nn) gerado no banco, sob trava: nunca repete, nem reaproveita código excluído.
          const { data: salvo, error: er } = await sb.rpc(colecao === "estoque_produtos_base" ? "ml_estoque_produto_base_salvar" : "ml_estoque_fornecedor_salvar", { p_registro: registro, p_usuario: usuario || "maquina" });
          if (er) throw er;
          await bump(colecao); return resp({ ok: true, registro: salvo });
        }
        if (colecao === "estoque_config" && !ehDirecao) {
          // A lista de quem pode corrigir saídas é decidida só pela direção.
          const { data: atual } = await sb.from(T_REG).select("registro").eq("colecao", "estoque_config").eq("id", String(registro?.id ?? "config-principal")).maybeSingle();
          if (String((atual?.registro as Record<string, unknown> | undefined)?.quemCorrigeSaidas ?? "") !== String(registro?.quemCorrigeSaidas ?? "")) {
            return resp({ erro: "Só a direção define quem pode corrigir saídas.", semPermissao: true }, 403);
          }
        }
        if (!registro?.id) registro.id = crypto.randomUUID();
        registro.atualizadoPor = usuario || "maquina"; registro.atualizadoEm = new Date().toISOString();
        const { data,error } = await sb.from(T_REG).upsert({colecao,id:String(registro.id),registro,apagado:false,atualizado_em:new Date().toISOString()}).select("registro").maybeSingle();
        if(error) throw error; await bump(colecao); return resp({ok:true,registro:data?.registro??registro});
      }

      case "estoquePedidoSalvar": {
        if (!podeEditarEstoque("pedido-compra")) return resp({ erro:"Seu acesso lê, mas não edita pedidos.", semPermissao:true },403);
        if (!podeConsultarColecao("estoque_pedidos")) return resp({ erro:"Você não tem acesso aos pedidos de compra.", semPermissao:true },403);
        const codigo=String(body.pedidoCodigo??"").trim();
        const itens=Array.isArray(body.itens)?body.itens:[];
        if(!itens.length) return resp({erro:"Pedido deve possuir ao menos um item."},400);
        const {data,error}=await sb.rpc("ml_estoque_pedido_salvar",{p_codigo:codigo||null,p_itens:itens,p_usuario:usuario||"maquina"});
        if(error) throw error;
        await bump("estoque_pedidos"); await bump("estoque_logs_compras");
        return resp(data??{ok:true});
      }

      case "estoquePedidoAnexoUpload": {
        if (!podeEditarEstoque("pedido-compra")) return resp({ erro:"Seu acesso lê, mas não edita pedidos.", semPermissao:true },403);
        const pedidoCodigo=String(body.pedidoCodigo??"").trim(), nomeOriginal=String(body.nomeOriginal??"").trim(), mime=String(body.mimeType??"").toLowerCase(), base64=String(body.arquivoBase64??"");
        if(!pedidoCodigo||!nomeOriginal||!base64) return resp({erro:"Pedido e arquivo são obrigatórios."},400);
        const ext=(nomeOriginal.split(".").pop()||"").toLowerCase();
        if(!["pdf","jpg","jpeg","png"].includes(ext)||!["application/pdf","image/jpeg","image/png"].includes(mime)) return resp({erro:"Formato não permitido. Envie PDF, JPG, JPEG ou PNG."},415);
        const bytes=bytesDoBase64(base64); if(bytes.byteLength>RH_DOC_MAX_BYTES) return resp({erro:"O anexo excede o limite de 25 MB."},413);
        const {data:linhas,error:be}=await sb.from(T_REG).select("id,registro").eq("colecao","estoque_pedidos").eq("apagado",false); if(be)throw be;
        const itens=(linhas??[]).filter(x=>{const r=x.registro as Record<string,unknown>;return String(r.pedidoCodigo??r.idPedido??r.codigoPedido??"")===pedidoCodigo});
        if(!itens.length)return resp({erro:"Pedido não localizado para anexar o arquivo."},404);
        const agora=new Date().toISOString(),nome=nomeStorageSeguro(nomeOriginal),storagePath=`estoque/pedidos/${pedidoCodigo}/${agora.replace(/\D/g,"").slice(0,14)}-${crypto.randomUUID().slice(0,6)}-${nome}`;
        const up=await sb.storage.from(RH_DOC_BUCKET).upload(storagePath,bytes,{contentType:mime,upsert:false}); if(up.error)throw up.error;
        const anexo={nomeArquivo:nomeOriginal,storageBucket:RH_DOC_BUCKET,storagePath,mimeType:mime,tamanhoArquivo:bytes.byteLength,dataUpload:agora,usuario:usuario||"maquina"};
        for(const x of itens){const registro={...(x.registro as Record<string,unknown>),anexo,nomeAnexo:nomeOriginal,atualizadoPor:usuario||"maquina",atualizadoEm:agora};const {error}=await sb.from(T_REG).update({registro,atualizado_em:agora}).eq("colecao","estoque_pedidos").eq("id",x.id).eq("apagado",false);if(error)throw error}
        const logId="LOG-"+crypto.randomUUID(); await sb.from(T_REG).insert({colecao:"estoque_logs_compras",id:logId,registro:{id:logId,pedidoCodigo,data:agora,login:usuario||"maquina",logs:`ANEXO DO PEDIDO: ${nomeOriginal}`,status:"ANEXO",origem:"GESTAO_ESTOQUE"},apagado:false,atualizado_em:agora});
        await bump("estoque_pedidos");await bump("estoque_logs_compras");return resp({ok:true,anexo});
      }

      case "estoquePedidoPastaCriar": {
        // Igual ao legado: pasta "PC-XX" no Drive (pasta-mãe dos pedidos) com o link em todos os itens do PC.
        if (!podeEditarEstoque("pedido-compra")) return resp({ erro:"Seu acesso lê, mas não edita pedidos.", semPermissao:true },403);
        if (!podeConsultarColecao("estoque_pedidos")) return resp({ erro:"Você não tem acesso aos pedidos de compra.", semPermissao:true },403);
        const pedidoCodigo=String(body.pedidoCodigo??"").trim(); if(!pedidoCodigo) return resp({erro:"Pedido obrigatório."},400);
        const r=await fetch(SUPABASE_URL+"/functions/v1/ml-google-drive-pedido",{method:"POST",headers:{"content-type":"application/json","x-token":TOKEN},body:JSON.stringify({pedidoCodigo,nomeOriginal:body.nomeOriginal,mimeType:body.mimeType,arquivoBase64:body.arquivoBase64,usuario:usuario||"maquina"})});
        const j=await r.json().catch(()=>({erro:"Resposta inválida do Drive."})); if(!r.ok) return resp(j,r.status);
        if(j.criada){const agora=new Date().toISOString(),logId="LOG-"+crypto.randomUUID();await sb.from(T_REG).insert({colecao:"estoque_logs_compras",id:logId,registro:{id:logId,pedidoCodigo,data:agora,login:usuario||"maquina",logs:"PASTA DO DRIVE CRIADA: "+j.pastaUrl,status:"PASTA",origem:"GESTAO_ESTOQUE"},apagado:false,atualizado_em:agora});await bump("estoque_logs_compras");}
        await bump("estoque_pedidos"); return resp(j);
      }

      case "estoqueScanToken": {
        // Ticket de 15 min para o escaneador do PC enviar um PDF (ver estoqueScanEnviar). Quem escaneia precisa poder editar pedidos.
        if (!podeEditarEstoque("pedido-compra")) return resp({ erro:"Seu acesso lê, mas não edita pedidos.", semPermissao:true },403);
        if (!usuario || !JWT_SECRET) return resp({ erro:"Entre no sistema com seu usuário para escanear." },403);
        const sid = crypto.randomUUID();
        return resp({ ok:true, sid, token: await assinarJwt({ tipo:"scan-pc", sub:usuario, sid }, JWT_SECRET, 900), validadeMin:15 });
      }

      case "estoqueScanBuscar": {
        // A tela busca o PDF escaneado (e a área temporária é limpa). O sid é um UUID secreto emitido para esta sessão.
        if (!podeEditarEstoque("pedido-compra")) return resp({ erro:"Seu acesso lê, mas não edita pedidos.", semPermissao:true },403);
        const sid=String(body.sid??""); if(!/^[0-9a-f-]{36}$/.test(sid)) return resp({erro:"Código de escaneamento inválido."},400);
        for (const ext of ["pdf","jpg","jpeg","png"]) {
          const caminho=`estoque/scan-temp/${sid}.${ext}`;
          const dl=await sb.storage.from(RH_DOC_BUCKET).download(caminho); if(dl.error||!dl.data) continue;
          const buf=new Uint8Array(await dl.data.arrayBuffer()); let bin=""; for(let i=0;i<buf.length;i+=0x8000) bin+=String.fromCharCode(...buf.subarray(i,i+0x8000));
          const nm=await sb.storage.from(RH_DOC_BUCKET).download(`estoque/scan-temp/${sid}.nome`); const nome=nm.data?(await nm.data.text()).trim():"";
          await sb.storage.from(RH_DOC_BUCKET).remove([caminho,`estoque/scan-temp/${sid}.nome`]);
          return resp({ ok:true, pronto:true, arquivoBase64:btoa(bin), nomeArquivo:nome||`ESCANEADO.${ext}`, mimeType: ext==="pdf"?"application/pdf":ext==="png"?"image/png":"image/jpeg" });
        }
        return resp({ ok:true, pronto:false });
      }

      case "estoquePedidoAnexoUrl": {
        if (!podeConsultarColecao("estoque_pedidos")) return resp({erro:"Você não tem acesso aos pedidos de compra.",semPermissao:true},403);
        const pedidoCodigo=String(body.pedidoCodigo??"").trim(); if(!pedidoCodigo)return resp({erro:"Pedido obrigatório."},400);
        const {data:linhas,error}=await sb.from(T_REG).select("registro").eq("colecao","estoque_pedidos").eq("apagado",false);if(error)throw error;
        const reg=(linhas??[]).map(x=>x.registro as Record<string,unknown>).find(r=>String(r.pedidoCodigo??r.idPedido??r.codigoPedido??"")===pedidoCodigo&&r.anexo);
        const anexo=reg?.anexo as Record<string,unknown>|undefined;if(!anexo?.storagePath)return resp({erro:"Este pedido não possui anexo armazenado."},404);
        const bucket=String(anexo.storageBucket??RH_DOC_BUCKET),path=String(anexo.storagePath);if(!arquivoEstoqueOk(bucket,path))return resp({erro:"Arquivo fora da área da Gestão de Estoque."},403);const {data:signed,error:se}=await sb.storage.from(bucket).createSignedUrl(path,600);if(se)throw se;return resp({ok:true,url:signed?.signedUrl||null});
      }

      case "estoqueLoteAnexo": {
        // Anexo (NF/certificado) da entrada de lote: vai para a pasta-mãe no Drive e o link fica no lote (como no legado).
        if (!podeEditarEstoque("entrada-lote")) return resp({ erro:"Seu acesso lê, mas não edita entradas de estoque.", semPermissao:true },403);
        if (!podeConsultarColecao("estoque_lotes")) return resp({ erro:"Você não tem acesso às entradas de estoque.", semPermissao:true },403);
        const loteId=String(body.loteId??"").trim(); if(!loteId) return resp({erro:"Lote obrigatório."},400);
        const {data:lr,error:le}=await sb.from(T_REG).select("registro,apagado").eq("colecao","estoque_lotes").eq("id",loteId).maybeSingle(); if(le) throw le;
        if(!lr||lr.apagado) return resp({erro:"Lote não encontrado."},404);
        const r=await fetch(SUPABASE_URL+"/functions/v1/ml-google-drive-pedido",{method:"POST",headers:{"content-type":"application/json","x-token":TOKEN},body:JSON.stringify({action:"lote",loteId,nomeOriginal:body.nomeOriginal,mimeType:body.mimeType,arquivoBase64:body.arquivoBase64})});
        const j=await r.json().catch(()=>({erro:"Resposta inválida do Drive."})); if(!r.ok) return resp(j,r.status);
        const agora=new Date().toISOString();
        const {error:ue}=await sb.from(T_REG).update({registro:{...(lr.registro as Record<string,unknown>),anexo:j.arquivoUrl,nomeAnexo:j.nomeArquivo,atualizadoPor:usuario||"maquina",atualizadoEm:agora},atualizado_em:agora}).eq("colecao","estoque_lotes").eq("id",loteId).eq("apagado",false); if(ue) throw ue;
        await bump("estoque_lotes"); return resp({ok:true,url:j.arquivoUrl,nomeArquivo:j.nomeArquivo});
      }

      case "estoqueInspecaoPdf": {
        // Guarda o link do PDF do laudo (já salvo na pasta do PC) na inspeção. Só o campo urlPdf muda.
        if (!podeEditarEstoque("pedido-compra")) return resp({ erro:"Seu acesso lê, mas não edita pedidos.", semPermissao:true },403);
        const inspecaoId=String(body.inspecaoId??"").trim(), urlPdf=String(body.urlPdf??"").trim();
        if(!inspecaoId||!/^https:\/\/(drive|docs)\.google\.com\//.test(urlPdf)) return resp({erro:"Inspeção e link do Drive são obrigatórios."},400);
        const {data:ir,error:ie}=await sb.from(T_REG).select("registro,apagado").eq("colecao","estoque_inspecoes").eq("id",inspecaoId).maybeSingle(); if(ie) throw ie;
        if(!ir||ir.apagado) return resp({erro:"Inspeção não encontrada."},404);
        const agora=new Date().toISOString();
        const {error:ue}=await sb.from(T_REG).update({registro:{...(ir.registro as Record<string,unknown>),urlPdf,atualizadoPor:usuario||"maquina",atualizadoEm:agora},atualizado_em:agora}).eq("colecao","estoque_inspecoes").eq("id",inspecaoId).eq("apagado",false); if(ue) throw ue;
        await bump("estoque_inspecoes"); return resp({ok:true});
      }

      case "estoqueInspecaoRegistrar": {
        // Laudo de recebimento: IRnn sequencial, nota/parecer recalculados e item CONCLUÍDO na mesma transação.
        if (!podeEditarEstoque("pedido-compra")) return resp({ erro:"Seu acesso lê, mas não edita pedidos.", semPermissao:true },403);
        if (!podeConsultarColecao("estoque_pedidos") || !podeConsultarColecao("estoque_inspecoes")) return resp({ erro:"Você não tem acesso às inspeções de recebimento.", semPermissao:true },403);
        const itemId=String(body.itemId??"").trim(); if(!itemId) return resp({erro:"Item do pedido obrigatório."},400);
        const {data,error}=await sb.rpc("ml_estoque_inspecao_registrar",{p_ir:(body.inspecao??{}),p_item_id:itemId,p_data_chegada:body.dataChegada?String(body.dataChegada):null,p_usuario:usuario||"maquina"});
        if(error) throw error;
        await bump("estoque_inspecoes"); await bump("estoque_pedidos"); await bump("estoque_logs_compras");
        return resp(data??{ok:true});
      }

      case "estoqueInspecaoEditar": {
        // Correção de uma inspeção já emitida: mantém IR/pedido/operador, recalcula nota e parecer, registra quem editou.
        if (!podeEditarEstoque("pedido-compra")) return resp({ erro:"Seu acesso lê, mas não edita pedidos.", semPermissao:true },403);
        if (!podeConsultarColecao("estoque_inspecoes")) return resp({ erro:"Você não tem acesso às inspeções de recebimento.", semPermissao:true },403);
        const inspecaoId=String(body.inspecaoId??"").trim(); if(!inspecaoId) return resp({erro:"Inspeção obrigatória."},400);
        const {data,error}=await sb.rpc("ml_estoque_inspecao_editar",{p_id:inspecaoId,p_ir:(body.inspecao??{}),p_usuario:usuario||"maquina"});
        if(error) throw error;
        await bump("estoque_inspecoes"); await bump("estoque_logs_compras");
        return resp(data??{ok:true});
      }

      case "estoquePedidoIntegrarPatrimonio": {
        // Item inspecionado que é máquina/equipamento: a tela cadastra o(s) bem(ns) no
        // Patrimônio (um por unidade) e aqui o item fica INTEGRADO apontando para eles.
        if (!podeEditarEstoque("pedido-compra")) return resp({ erro:"Seu acesso lê, mas não edita pedidos.", semPermissao:true },403);
        if (!podeConsultarColecao("estoque_pedidos")) return resp({ erro:"Você não tem acesso aos pedidos de compra.", semPermissao:true },403);
        const itemId=String(body.itemId??"").trim(); if(!itemId) return resp({erro:"Item do pedido obrigatório."},400);
        const bens=Array.isArray(body.bens)?body.bens.map((x)=>String(x??"").trim()).filter(Boolean).slice(0,200):[];
        if(!bens.length) return resp({erro:"Nenhum bem informado."},400);
        const {data,error}=await sb.rpc("ml_estoque_pedido_integrar_patrimonio",{p_item_id:itemId,p_bens:bens,p_usuario:usuario||"maquina"});
        if(error) throw error;
        await bump("estoque_pedidos"); await bump("estoque_logs_compras");
        return resp(data??{ok:true});
      }

      case "estoquePedidoStatus": {
        if (!podeEditarEstoque("pedido-compra")) return resp({ erro:"Seu acesso lê, mas não edita pedidos.", semPermissao:true },403);
        const id=String(body.id??"").trim(), status=String(body.status??"").trim();
        if(!id||!status) return resp({erro:"Item e status são obrigatórios."},400);
        const {data,error}=await sb.rpc("ml_estoque_pedido_status",{p_id:id,p_status:status,p_data_chegada:body.dataChegada?String(body.dataChegada):null,p_usuario:usuario||"maquina"});
        if(error) throw error;
        await bump("estoque_pedidos"); await bump("estoque_logs_compras");
        return resp(data??{ok:true});
      }

      case "estoquePedidoCancelar": {
        // Cancelar item PENDENTE com motivo (e observação opcional); devolve os itens do pedido para o PDF de controle.
        if (!podeEditarEstoque("pedido-compra")) return resp({ erro:"Seu acesso lê, mas não edita pedidos.", semPermissao:true },403);
        if (!podeConsultarColecao("estoque_pedidos")) return resp({ erro:"Você não tem acesso aos pedidos de compra.", semPermissao:true },403);
        const id=String(body.id??"").trim(); if(!id) return resp({erro:"Item do pedido obrigatório."},400);
        const {data,error}=await sb.rpc("ml_estoque_pedido_cancelar",{p_id:id,p_motivo:String(body.motivo??""),p_observacao:String(body.observacao??""),p_usuario:usuario||"maquina"});
        if(error) throw error;
        await bump("estoque_pedidos"); await bump("estoque_logs_compras");
        return resp(data??{ok:true});
      }

      // Cancelar PARTE da quantidade de um item (ex.: pediu 4, cancela 2 e segue
      // com 2). Desfazer o último parcial e reativar item cancelado: o
      // engano se conserta pela tela, com motivo, e tudo fica no log do pedido.
      // Devolução / troca ao fornecedor (DEV NNN/AAAA, formulário FM-LAB-119): produto que já
      // entrou no estoque e deu defeito. O lote sai do estoque; a troca vira item novo do
      // pedido (inspeção e entrada de sempre). Opcional: NC de origem Fornecedor na Qualidade.
      case "estoqueDevolucaoRegistrar":
      case "estoqueDevolucaoReceberTroca":
      case "estoqueDevolucaoEncerrar":
      case "estoqueDevolucaoDesfazer": {
        if (!podeEditarEstoque("pedido-compra")) return resp({ erro:"Seu acesso lê, mas não edita pedidos.", semPermissao:true },403);
        if (!podeConsultarColecao("estoque_pedidos")) return resp({ erro:"Você não tem acesso aos pedidos de compra.", semPermissao:true },403);
        const quem=usuario||"maquina";
        let r;
        if (action==="estoqueDevolucaoRegistrar") {
          const qtd=Number(String(body.quantidade??"").replace(",","."));
          if(!Number.isFinite(qtd)||qtd<=0) return resp({erro:"Informe a quantidade devolvida."},400);
          const d=(body.dados&&typeof body.dados==="object"?body.dados:{}) as Record<string,unknown>;
          const ev=Array.isArray(d.evidencias)?d.evidencias.slice(0,20).map((e)=>{const o=(e||{}) as Record<string,unknown>;return {nome:String(o.nome??"").slice(0,200),url:String(o.url??"").slice(0,500)}}).filter((e)=>/^https:\/\/(drive|docs)\.google\.com\//.test(e.url)):[];
          const limpo:Record<string,unknown>={evidencias:ev};
          for(const k of ["tipoProblema","descricao","constatadoEm","constatadoPor","osAfetada","pedido","contatoFornecedor","protocolo","nfDevolucao"]) limpo[k]=String(d[k]??"").slice(0,k==="descricao"?3000:200);
          r=await sb.rpc("ml_estoque_devolucao_registrar",{p_item_id:String(body.itemId??""),p_lote_id:String(body.loteId??""),p_quantidade:qtd,p_dados:limpo,p_usuario:quem});
          if(!r.error&&body.abrirNc===true){
            const dev=(r.data as Record<string,unknown>)?.devolucao as Record<string,unknown>;
            try{
              const ano=new Date().getFullYear();
              const {data:cods}=await sb.from("qualidade_nc").select("codigo").like("codigo",`NC ${ano}-%`);
              const max=Math.max(0,...((cods??[]) as {codigo:string}[]).map((x)=>Number(x.codigo.split("-")[1])||0));
              const codigo=`NC ${ano}-${String(max+1).padStart(2,"0")}`;
              const hoje=hojeBR(); const prazo=new Date(`${hoje}T12:00:00Z`); prazo.setUTCMonth(prazo.getUTCMonth()+1);
              const descricao=[`Devolução ${dev.codigo} ao fornecedor ${dev.fornecedor} — pedido ${dev.pedidoCodigo}, item ${dev.itemId}.`,`Produto: ${dev.produto}${dev.especificacao?` (${dev.especificacao})`:""}, lote ${dev.lote||"—"}, entrada ${dev.loteId}; devolvido ${dev.quantidade} ${dev.unidade||""}.`,`Problema: ${dev.tipoProblema}. ${dev.descricao}`,dev.osAfetada?`Análise/O.S. afetada: ${dev.osAfetada}.`:""].filter(Boolean).join("\n\n").slice(0,4000);
              const {data:nc,error:ne}=await sb.from("qualidade_nc").insert({codigo,titulo:`Fornecedor ${dev.fornecedor}: ${String(dev.produto)} — ${String(dev.tipoProblema)}`.slice(0,200),origem:"FORNECEDOR",etapa:"ABERTA",descricao,responsavel:quem,prazo:prazo.toISOString().slice(0,10),trabalho_afetado:!!dev.osAfetada,ref_tipo:"fornecedor",ref_id:null,registrada_por:quem,atualizado_por:quem}).select("id,codigo").single();
              if(ne) throw ne;
              await sb.rpc("ml_estoque_devolucao_nc",{p_dev_id:String(dev.id),p_nc_id:String(nc.id),p_nc_codigo:String(nc.codigo),p_usuario:quem});
              (r.data as Record<string,unknown>).nc=nc;
            }catch(e){ (r.data as Record<string,unknown>).erroNc=String((e as Error)?.message||e); }
          }
        } else if (action==="estoqueDevolucaoReceberTroca") {
          const kits=Number(String(body.kits??"").replace(",","."));
          r=await sb.rpc("ml_estoque_devolucao_receber_troca",{p_dev_id:String(body.id??""),p_kits:kits,p_usuario:quem});
        } else if (action==="estoqueDevolucaoEncerrar") {
          r=await sb.rpc("ml_estoque_devolucao_encerrar",{p_dev_id:String(body.id??""),p_resultado:String(body.resultado??""),p_usuario:quem});
        } else {
          r=await sb.rpc("ml_estoque_devolucao_desfazer",{p_dev_id:String(body.id??""),p_motivo:String(body.motivo??""),p_usuario:quem});
        }
        if(r.error) return resp({erro:String(r.error.message||"Não foi possível concluir.")},409);
        for (const c of ["estoque_devolucoes","estoque_pedidos","estoque_lotes","estoque_movimentos","estoque_logs_compras"]) await bump(c);
        return resp(r.data??{ok:true});
      }

      case "estoquePedidoCancelarParcial":
      case "estoquePedidoDesfazerParcial":
      case "estoquePedidoReativar": {
        if (!podeEditarEstoque("pedido-compra")) return resp({ erro:"Seu acesso lê, mas não edita pedidos.", semPermissao:true },403);
        if (!podeConsultarColecao("estoque_pedidos")) return resp({ erro:"Você não tem acesso aos pedidos de compra.", semPermissao:true },403);
        const id=String(body.id??"").trim(); if(!id) return resp({erro:"Item do pedido obrigatório."},400);
        const quem=usuario||"maquina";
        let r;
        if (action==="estoquePedidoCancelarParcial") {
          const qtd=Number(String(body.quantidade??"").replace(",","."));
          if(!Number.isFinite(qtd)||qtd<=0) return resp({erro:"Informe quantos quer cancelar."},400);
          // Valor novo: o digitado (fornecedor cobra diferente) ou, em branco, o proporcional calculado no banco.
          const vTxt=String(body.valorNovo??"").trim(), vNum=vTxt===""?null:Number(vTxt.replace(",","."));
          if(vNum!==null&&(!Number.isFinite(vNum)||vNum<0)) return resp({erro:"Novo valor inválido."},400);
          r=await sb.rpc("ml_estoque_pedido_cancelar_parcial",{p_id:id,p_quantidade:qtd,p_motivo:String(body.motivo??""),p_observacao:String(body.observacao??""),p_usuario:quem,p_valor_novo:vNum});
        } else if (action==="estoquePedidoDesfazerParcial") {
          r=await sb.rpc("ml_estoque_pedido_desfazer_parcial",{p_id:id,p_motivo:String(body.motivo??""),p_usuario:quem});
        } else {
          r=await sb.rpc("ml_estoque_pedido_reativar",{p_id:id,p_motivo:String(body.motivo??""),p_usuario:quem});
        }
        // Erro de regra (motivo curto, quantidade, situação do item) volta como frase para a tela.
        if(r.error) return resp({erro:String(r.error.message||"Não foi possível concluir.")},409);
        await bump("estoque_pedidos"); await bump("estoque_logs_compras");
        return resp(r.data??{ok:true});
      }

      case "estoquePedidoExcluir": {
        if (!podeEditarEstoque("pedido-compra")) return resp({ erro: "Seu acesso lê, mas não edita.", semPermissao: true }, 403);
        if (!podeConsultarColecao("estoque_pedidos")) return resp({ erro: "Você não tem acesso aos pedidos de compra.", semPermissao: true }, 403);
        const ids = Array.isArray(body.ids) ? [...new Set(body.ids.map(String).filter(Boolean))] : [];
        if (!ids.length || ids.length > 100) return resp({ erro: "Informe de 1 a 100 itens do pedido." }, 400);
        const { data: linhas, error: buscaErro } = await sb.from(T_REG).select("id,registro,apagado").eq("colecao","estoque_pedidos").in("id",ids);
        if (buscaErro) throw buscaErro;
        const ativas = (linhas ?? []).filter(x => !x.apagado);
        if (ativas.length !== ids.length) return resp({ erro: "O pedido mudou ou possui item não encontrado. Atualize a tela e tente novamente." }, 409);
        if (ativas.some(x => String((x.registro as Record<string,unknown>)?.status ?? "PENDENTE").toUpperCase() !== "PENDENTE")) {
          return resp({ erro: "Somente pedidos PENDENTES podem ser excluídos." }, 409);
        }
        const agora = new Date().toISOString();
        for (const x of ativas) {
          const registro = { ...(x.registro as Record<string,unknown>), atualizadoPor: usuario || "maquina", atualizadoEm: agora };
          const { error } = await sb.from(T_REG).update({ registro, apagado:true, atualizado_em:agora }).eq("colecao","estoque_pedidos").eq("id",x.id).eq("apagado",false);
          if (error) throw error;
        }
        for (const x of ativas) {
          const r = x.registro as Record<string,unknown>;
          await sb.rpc("ml_estoque_log_compra", { p_codigo: String(r.pedidoCodigo ?? r.idPedido ?? x.id), p_item: x.id, p_usuario: usuario || "maquina", p_texto: `Item ${x.id} (${String(r.produto ?? "")}) excluído do pedido`, p_status: "EXCLUÍDO" });
        }
        await bump("estoque_pedidos"); await bump("estoque_logs_compras");
        return resp({ ok:true, excluidos:ativas.length });
      }

      case "estoqueLoteExcluir": {
        if (!podeEditarEstoque("entrada-lote")) return resp({ erro: "Seu acesso lê, mas não edita.", semPermissao: true }, 403);
        if (!podeConsultarColecao("estoque_lotes") || !podeConsultarColecao("estoque_movimentos")) {
          return resp({ erro: "Você não tem acesso à exclusão de entradas de estoque.", semPermissao: true }, 403);
        }
        const loteId = String(body.loteId ?? "").trim();
        if (!loteId) return resp({ erro: "Identificador do lote é obrigatório." }, 400);
        const { data, error } = await sb.rpc("ml_estoque_lote_excluir_seguro", {
          p_id: loteId,
          p_usuario: usuario || "maquina",
        });
        if (error) {
          const msg = String(error.message || "Não foi possível excluir a entrada.");
          const conflito = msg.includes("Exclusão bloqueada") || msg.includes("não encontrado");
          return resp({ erro: msg }, conflito ? 409 : 400);
        }
        await bump("estoque_lotes"); await bump("estoque_movimentos");
        return resp(data ?? { ok: true, id: loteId });
      }

      case "estoqueEntrada": {
        if (!podeEditarEstoque("entrada-lote")) return resp({ erro: "Seu acesso lê, mas não edita.", semPermissao: true }, 403);
        if (!podeConsultarColecao("estoque_lotes") || !podeConsultarColecao("estoque_movimentos")) {
          return resp({ erro: "Você não tem acesso à entrada de estoque.", semPermissao: true }, 403);
        }
        const lote = body.lote as Record<string, unknown>;
        if (!lote?.produto || !lote?.lote) return resp({ erro: "Produto e lote são obrigatórios." }, 400);
        const total = Number(lote.totalRecebido ?? lote.totalAtual ?? 0);
        if (!Number.isFinite(total) || total <= 0) return resp({ erro: "A quantidade recebida deve ser maior que zero." }, 400);
        const agora = new Date().toISOString();
        lote.totalRecebido = total; lote.qtdRetirada = 0; lote.totalAtual = total;
        lote.atualizadoPor = usuario; lote.atualizadoEm = agora;
        const movimento = {
          ...(body.movimento as Record<string, unknown> || {}),
          id: String((body.movimento as Record<string, unknown>)?.id || crypto.randomUUID()),
          loteId: String(lote.id), produto: lote.produto, lote: lote.lote,
          tipo: "ENTRADA", acao: "CADASTRO NOVO", quantidade: total,
          criadoEm: agora, atualizadoPor: usuario, atualizadoEm: agora,
        };
        const { data: gravado, error } = await sb.rpc("ml_estoque_lote_novo", { p_lote: lote, p_movimento: movimento });
        if (error) throw error;
        await bump("estoque_lotes"); await bump("estoque_movimentos");
        if ((gravado as Record<string, unknown> | null)?.itemIntegrado) { await bump("estoque_pedidos"); await bump("estoque_logs_compras"); }
        return resp(gravado ?? { ok: true, lote, movimento });
      }

      case "estoqueLoteEditar": {
        if (!podeEditarEstoque("entrada-lote")) return resp({ erro: "Seu acesso lê, mas não edita.", semPermissao: true }, 403);
        if (!podeConsultarColecao("estoque_lotes") || !podeConsultarColecao("estoque_movimentos")) {
          return resp({ erro: "Você não tem acesso à edição de lotes.", semPermissao: true }, 403);
        }
        const recebido = body.lote as Record<string, unknown>;
        const loteId = String(recebido?.id ?? "");
        if (!loteId) return resp({ erro: "Identificador do lote é obrigatório." }, 400);
        const { data: linha, error: buscaErro } = await sb.from(T_REG).select("registro, apagado").eq("colecao","estoque_lotes").eq("id",loteId).maybeSingle();
        if (buscaErro) throw buscaErro;
        if (!linha || linha.apagado) return resp({ erro: "Lote não encontrado." }, 404);
        const anterior = { ...(linha.registro as Record<string, unknown>) };
        const retirado = Number(anterior.qtdRetirada ?? 0);
        const totalAnterior = Number(anterior.totalRecebido ?? anterior.qtdTotal ?? 0);
        // A tela antiga mandava o total velho em totalRecebido e o novo em qtdTotal:
        // vale o que MUDOU, senão a edição some calada.
        const tr = recebido.totalRecebido != null && recebido.totalRecebido !== "" ? Number(recebido.totalRecebido) : null;
        const qt = recebido.qtdTotal != null && recebido.qtdTotal !== "" ? Number(recebido.qtdTotal) : null;
        const totalNovo = tr !== null && tr !== totalAnterior ? tr : qt !== null ? qt : (tr ?? totalAnterior);
        if (!Number.isFinite(totalNovo) || totalNovo < retirado) return resp({ erro: "Quantidade total não pode ser menor que a quantidade já retirada." }, 409);
        const agora = new Date().toISOString();
        const lote = { ...anterior, ...recebido, id:loteId, qtdRetirada:retirado, totalRecebido:totalNovo, qtdTotal:totalNovo, totalAtual:totalNovo-retirado, qtdAtual:totalNovo-retirado, statusValidade:statusValidadeBR((recebido.validade ?? anterior.validade)), atualizadoPor:usuario, atualizadoEm:agora };
        const { error } = await sb.from(T_REG).update({ registro:lote, atualizado_em:agora }).eq("colecao","estoque_lotes").eq("id",loteId).eq("apagado",false);
        if (error) throw error;
        const movimento = { id:crypto.randomUUID(), loteId, codigoID:lote.codigoID ?? lote.codigoAuto, produto:lote.produto, lote:lote.lote, unidade:lote.unidade, tipo:"AJUSTE", acao:"EDIÇÃO DE LOTE", quantidade:totalNovo-totalAnterior, saldoAnterior:Number(anterior.totalAtual ?? anterior.qtdAtual ?? 0), saldoAtual:totalNovo-retirado, criadoEm:agora, atualizadoPor:usuario, atualizadoEm:agora };
        const { error: movErro } = await sb.from(T_REG).upsert({ colecao:"estoque_movimentos", id:String(movimento.id), registro:movimento, apagado:false, atualizado_em:agora });
        if (movErro) throw movErro;
        await bump("estoque_lotes"); await bump("estoque_movimentos");
        return resp({ ok:true, lote, movimento });
      }

      case "estoqueRetirada": {
        if (!podeEditarEstoque("retirada-baixa")) return resp({ erro: "Seu acesso lê, mas não edita.", semPermissao: true }, 403);
        if (!podeConsultarColecao("estoque_lotes") || !podeConsultarColecao("estoque_movimentos")) {
          return resp({ erro: "Você não tem acesso à saída de estoque.", semPermissao: true }, 403);
        }
        const loteId = String(body.loteId ?? "");
        const quantidade = Number(body.quantidade ?? 0);
        if (!loteId || !Number.isFinite(quantidade) || quantidade <= 0) return resp({ erro: "Lote e quantidade válida são obrigatórios." }, 400);
        const { data: linha, error: buscaErro } = await sb.from(T_REG).select("registro, apagado").eq("colecao","estoque_lotes").eq("id",loteId).maybeSingle();
        if (buscaErro) throw buscaErro;
        if (!linha || linha.apagado) return resp({ erro: "Lote não encontrado." }, 404);
        const lote = { ...(linha.registro as Record<string, unknown>) };
        const saldo = Number(lote.totalAtual ?? lote.qtdAtual ?? 0);
        if (saldo <= 0) return resp({ erro: "Este lote está sem saldo." }, 409);
        if (quantidade > saldo) return resp({ erro: "Quantidade solicitada maior que o saldo disponível." }, 409);
        const hoje = hojeBR();
        if (lote.validade && String(lote.validade).slice(0,10) < hoje) return resp({ erro: "Lote vencido não pode ser utilizado." }, 409);
        const agora = new Date().toISOString();
        lote.qtdRetirada = Number(lote.qtdRetirada ?? 0) + quantidade;
        lote.totalAtual = saldo - quantidade;
        lote.ultimaRetirada = agora;
        if (body.dataAbertura && !lote.dataAbertura) lote.dataAbertura = String(body.dataAbertura);
        lote.atualizadoPor = usuario; lote.atualizadoEm = agora;
        const movimento = {
          id: crypto.randomUUID(), loteId, codigoID: lote.codigoID ?? lote.codigoAuto,
          produto: lote.produto, lote: lote.lote, unidade: lote.unidade,
          tipo: "SAIDA", acao: "RETIRADA (BAIXA)", quantidade,
          observacao: String(body.observacao ?? ""), responsavel: String(body.responsavel ?? ""), dataAbertura: body.dataAbertura || null,
          criadoEm: agora, atualizadoPor: usuario, atualizadoEm: agora,
        };
        const { data: gravado, error } = await sb.rpc("ml_estoque_movimentar", { p_acao: "retirada", p_lote: lote, p_movimento: movimento });
        if (error) {
          if (String(error.message || "").includes("saldo")) return resp({ erro: error.message }, 409);
          throw error;
        }
        await bump("estoque_lotes"); await bump("estoque_movimentos");
        return resp(gravado ?? { ok:true, lote, movimento });
      }

      case "estoqueSaidaCorrigir": {
        // Editar/excluir saída lançada errada = estorno + (opcionalmente) nova saída; o histórico nunca é apagado.
        // Só a direção e as pessoas listadas em Configurações (estoque_config.quemCorrigeSaidas) podem corrigir.
        if (!podeEditarEstoque("retirada-baixa")) return resp({ erro: "Seu acesso lê, mas não edita.", semPermissao: true }, 403);
        if (!podeConsultarColecao("estoque_lotes") || !podeConsultarColecao("estoque_movimentos")) {
          return resp({ erro: "Você não tem acesso à saída de estoque.", semPermissao: true }, 403);
        }
        if (!ehDirecao) {
          const { data: cfg } = await sb.from(T_REG).select("registro").eq("colecao", "estoque_config").eq("id", "config-principal").eq("apagado", false).maybeSingle();
          const autorizados = String((cfg?.registro as Record<string, unknown> | undefined)?.quemCorrigeSaidas ?? "").split(/\r?\n/).map((x) => x.trim().toLowerCase()).filter(Boolean);
          if (!autorizados.includes(usuario.toLowerCase())) return resp({ erro: "Você não tem permissão para corrigir saídas.", semPermissao: true }, 403);
        }
        const acaoCorrecao = String(body.acao ?? "");
        const movimentoId = String(body.movimentoId ?? "");
        if (!movimentoId || !["excluir", "editar"].includes(acaoCorrecao)) return resp({ erro: "Saída e ação de correção são obrigatórias." }, 400);
        const novo = acaoCorrecao === "editar" && body.novo && typeof body.novo === "object" ? body.novo as Record<string, unknown> : null;
        const { data: corrigido, error: corrigirErro } = await sb.rpc("ml_estoque_saida_corrigir", {
          p_movimento_id: movimentoId, p_acao: acaoCorrecao, p_motivo: String(body.motivo ?? ""), p_usuario: usuario || "maquina", p_novo: novo,
        });
        if (corrigirErro) {
          const msg = String(corrigirErro.message || "");
          if (/motivo|saldo|lote|encontrada|corrigida|inválid|saídas/i.test(msg)) return resp({ erro: msg }, 409);
          throw corrigirErro;
        }
        await bump("estoque_lotes"); await bump("estoque_movimentos");
        return resp(corrigido ?? { ok: true });
      }

      case "estoqueTipoFornecedorRenomear": {
        // Renomeia/une um TIPO DE FORNECEDOR em fornecedores, regras documentais e na lista de Configurações, numa transação só.
        if (!podeEditarEstoque("configuracoes") || !podeEditarEstoque("fornecedores")) return resp({ erro: "Seu acesso lê, mas não edita configurações e fornecedores.", semPermissao: true }, 403);
        const antigo = String(body.antigo ?? "").trim(), novo = String(body.novo ?? "").trim();
        if (!antigo || !novo) return resp({ erro: "Informe o tipo atual e o novo nome." }, 400);
        const { data: renomeado, error: renomearErro } = await sb.rpc("ml_estoque_tipo_fornecedor_renomear", { p_antigo: antigo, p_novo: novo, p_usuario: usuario || "maquina" });
        if (renomearErro) throw renomearErro;
        await bump("estoque_fornecedores"); await bump("estoque_regras_documentos_fornecedor"); await bump("estoque_config");
        return resp(renomeado ?? { ok: true });
      }

      case "upsert": {
        const colecao = String(body.colecao ?? "");
        const registro = body.registro as Record<string, unknown>;
        if (!podeEscreverColecao(colecao)) return resp({ erro: "Seu acesso lê, mas não edita.", semPermissao: true }, 403);
        if (!colecao || !registro?.id) return resp({ erro: "colecao e registro.id obrigatórios." }, 400);
        if (ehColecaoEstoque(colecao)) return resp({ erro: "A Gestão de Estoque só grava pelas ações próprias (saldo, status e vínculos são conferidos no servidor).", semPermissao: true }, 403);
        if (ehColecaoRH(colecao) && !ehDirecao && !podeGravarColecaoRH(colecao)) {
          return resp({ erro: "Estas informações são só da direção.", semPermissao: true }, 403);
        }
        // Carimbo no ato: quem gravou e quando ficam NO registro, decididos
        // aqui — dedução depois já produziu 118 falsos positivos na Impresilk.
        registro.atualizadoPor = usuario || "maquina";
        registro.atualizadoEm = new Date().toISOString();
        // Pedido de compra que veio de uma solicitação: mudou a situação, fica no
        // histórico e quem pediu é avisado no sino (seja pela seta, pela edição
        // ou pelo recebimento no estoque).
        let antesCompra: Record<string, unknown> | null = null;
        if (colecao === "compras") {
          const { data: ant } = await sb.from(T_REG).select("registro, apagado").eq("colecao", "compras").eq("id", String(registro.id)).maybeSingle();
          antesCompra = ant && !ant.apagado ? ant.registro as Record<string, unknown> : null;
          if (antesCompra) {
            // Quem pediu não muda por edição: é o carimbo do login.
            for (const k of ["solicitanteUsuario", "solicitacaoId", "origem"]) {
              if (antesCompra[k] !== undefined) registro[k] = antesCompra[k];
            }
            if (antesCompra.status !== registro.status) {
              const hist = Array.isArray(antesCompra.historico) ? antesCompra.historico : [];
              registro.historico = [...hist, { em: registro.atualizadoEm, por: usuario || "maquina", status: registro.status }].slice(-30);
            }
          }
        }
        const { data, error } = await sb
          .from(T_REG)
          .upsert({ colecao, id: String(registro.id), registro, apagado: false, atualizado_em: new Date().toISOString() })
          .select("registro")
          .maybeSingle();
        if (error) throw error;
        await bump(colecao);
        if (antesCompra && antesCompra.status !== registro.status && registro.solicitanteUsuario && registro.solicitanteUsuario !== usuario) {
          const a = avisoMudanca([registro as { item?: string }], String(registro.status ?? ""), String(registro.motivoRecusa ?? ""));
          await avisarCompras([String(registro.solicitanteUsuario)], a.titulo, a.corpo, String(registro.solicitacaoId ?? ""), "/compras?aba=minhas");
        }
        // Devolve o registro COMO FICOU: a tela confere o efeito, não a ausência de erro.
        return resp({ ok: true, registro: data?.registro ?? null });
      }

      case "delete": {
        const colecao = String(body.colecao ?? "");
        if (!podeEscreverColecao(colecao)) return resp({ erro: "Seu acesso lê, mas não edita.", semPermissao: true }, 403);
        const id = String(body.id ?? "");
        if (ehColecaoEstoque(colecao)) return resp({ erro: "A Gestão de Estoque só exclui pelas ações próprias (com conferência e auditoria).", semPermissao: true }, 403);
        if (ehColecaoRH(colecao) && !ehDirecao && !podeGravarColecaoRH(colecao)) {
          return resp({ erro: "Estas informações são só da direção.", semPermissao: true }, 403);
        }
        const agora = new Date().toISOString();
        // Lápide, nunca DELETE: quem estava offline precisa saber que morreu.
        const { error } = await sb
          .from(T_REG)
          .upsert({ colecao, id, registro: { id, _apagado: true, atualizadoPor: usuario, atualizadoEm: agora }, apagado: true, atualizado_em: agora });
        if (error) throw error;
        await bump(colecao);
        return resp({ ok: true });
      }

      
      // ---------------- RH / PONTO — ações aditivas ----------------
      case "rhDocumentoListar": {
        if (!podeLerRH("rh")) return resp({ erro: "Você não tem acesso a esta parte do RH.", semPermissao: true }, 403);
        let q = sb.from("rh_documentos").select("*").neq("status", "SUBSTITUIDO").order("created_at", { ascending: false });
        if (body.pessoaId) q = q.eq("pessoa_id", String(body.pessoaId));
        if (body.tipo) q = q.eq("tipo", String(body.tipo));
        const { data, error } = await q;
        if (error) throw error;
        return resp({ documentos: data ?? [] });
      }

      case "rhDocumentoUpload": {
        if (!podeGravarRH("rh")) return resp({ erro: "Seu acesso não permite gravar nesta parte do RH.", semPermissao: true }, 403);
        const pessoaId = String(body.pessoaId ?? "");
        const tipo = String(body.tipo ?? "").trim();
        const nomeOriginal = String(body.nomeOriginal ?? "").trim();
        const base64 = String(body.arquivoBase64 ?? "");
        if (!pessoaId || !tipo || !nomeOriginal || !base64) return resp({ erro: "pessoaId, tipo, nomeOriginal e arquivo são obrigatórios." }, 400);
        const bytes = bytesDoBase64(base64);
        if (bytes.byteLength > RH_DOC_MAX_BYTES) return resp({ erro: "O documento excede o limite de 25 MB." }, 413);
        const id = crypto.randomUUID();
        const path = `rh/${pessoaId}/${id}-${nomeStorageSeguro(nomeOriginal)}`;
        const upload = await sb.storage.from(RH_DOC_BUCKET).upload(path, bytes, { contentType: String(body.mimeType || "application/octet-stream"), upsert: false });
        if (upload.error) throw upload.error;
        const { data, error } = await sb.from("rh_documentos").insert({
          id, pessoa_id: pessoaId, empresa: body.empresa ? String(body.empresa) : null,
          tipo, nome_original: nomeOriginal, storage_bucket: RH_DOC_BUCKET, storage_path: path,
          mime_type: body.mimeType ? String(body.mimeType) : null, tamanho_bytes: bytes.byteLength,
          data_emissao: body.dataEmissao || null, data_realizacao: body.dataRealizacao || null,
          validade: body.validade || null, status: body.status || "PENDENTE",
          leitura_status: body.leituraStatus || "REQUER_CONFERENCIA",
          dados_extraidos: body.dadosExtraidos && typeof body.dadosExtraidos === "object" ? body.dadosExtraidos : {},
          observacoes: body.observacoes ? String(body.observacoes) : null, criado_por: usuario, atualizado_por: usuario
        }).select("*").single();
        if (error) {
          await sb.storage.from(RH_DOC_BUCKET).remove([path]);
          throw error;
        }
        await sb.from("rh_documento_eventos").insert({ documento_id: id, pessoa_id: pessoaId, evento: "DOCUMENTO_ENVIADO", dados: { nome_original: nomeOriginal, tipo }, usuario });
        await gravarPontoAuditoria("DOCUMENTO_ENVIADO", { documento_id: id, pessoa_id: pessoaId }, usuario);
        return resp({ ok: true, documento: data });
      }


      case "rhDocumentoExcluir": {
        if (!podeGravarRH("rh")) return resp({ erro: "Seu acesso não permite gravar nesta parte do RH.", semPermissao: true }, 403);
        const id = String(body.documentoId ?? "");
        const { data: doc, error: de } = await sb.from("rh_documentos").select("id,pessoa_id,nome_original,tipo,status").eq("id", id).maybeSingle();
        if (de) throw de;
        if (!doc) return resp({ erro: "Documento não encontrado." }, 404);
        const { error } = await sb.from("rh_documentos").update({
          status: "SUBSTITUIDO", atualizado_por: usuario, observacoes: "Retirado pelo usuário; original preservado no Storage."
        }).eq("id", id);
        if (error) throw error;
        await sb.from("rh_documento_eventos").insert({ documento_id: id, pessoa_id: doc.pessoa_id, evento: "DOCUMENTO_RETIRADO", dados: { nome_original: doc.nome_original, tipo: doc.tipo }, usuario });
        await gravarPontoAuditoria("DOCUMENTO_RETIRADO", { documento_id: id, pessoa_id: doc.pessoa_id }, usuario);
        return resp({ ok: true, preservado: true });
      }

      case "rhDocumentoConfirmarPreenchimento": {
        if (!podeGravarRH("rh")) return resp({ erro: "Seu acesso não permite gravar nesta parte do RH.", semPermissao: true }, 403);
        const pessoaId = String(body.pessoaId ?? "");
        const documentoId = String(body.documentoId ?? "");
        const confirmados = body.dadosConfirmados && typeof body.dadosConfirmados === "object" ? body.dadosConfirmados : {};
        if (!pessoaId || !documentoId) return resp({ erro: "Documento e funcionário são obrigatórios." }, 400);
        const { data: atual, error: ae } = await sb.from(T_REG).select("registro,apagado").eq("colecao","rh_pessoas").eq("id",pessoaId).maybeSingle();
        if (ae) throw ae;
        if (!atual || atual.apagado) return resp({ erro: "Funcionário não encontrado." }, 404);
        const registro = { ...(atual.registro as Record<string, unknown>) };
        const alterados: Record<string, unknown> = {};
        for (const [campo, valor] of Object.entries(confirmados)) {
          if (!RH_CAMPOS_CONFIRMAVEIS.has(campo) || valor === null || valor === undefined || String(valor).trim() === "") continue;
          alterados[campo] = valor;
          registro[campo] = valor;
        }
        registro.admissaoConferida = true;
        registro.atualizadoPor = usuario;
        registro.atualizadoEm = new Date().toISOString();
        const { data: pessoa, error: pe } = await sb.from(T_REG).upsert({
          colecao:"rh_pessoas", id:pessoaId, registro, apagado:false, atualizado_em:new Date().toISOString()
        }).select("registro").single();
        if (pe) throw pe;
        const { error: de } = await sb.from("rh_documentos").update({
          status:"CONFIRMADO", leitura_status:"CONCLUIDA", dados_extraidos: alterados, atualizado_por: usuario
        }).eq("id", documentoId).eq("pessoa_id", pessoaId);
        if (de) throw de;
        await bump("rh_pessoas");
        await sb.from("rh_documento_eventos").insert({ documento_id:documentoId, pessoa_id:pessoaId, evento:"DADOS_CONFIRMADOS", dados:{alterados}, usuario });
        await gravarPontoAuditoria("DADOS_DOCUMENTAIS_CONFIRMADOS", { documento_id:documentoId, pessoa_id:pessoaId, campos:Object.keys(alterados) }, usuario);
        return resp({ ok:true, pessoa:pessoa?.registro ?? registro, camposAlterados:Object.keys(alterados) });
      }

      case "rhDocumentoUrl": {
        if (!podeLerRH("rh")) return resp({ erro: "Você não tem acesso a esta parte do RH.", semPermissao: true }, 403);
        const id = String(body.documentoId ?? "");
        const { data: doc, error: de } = await sb.from("rh_documentos").select("storage_bucket,storage_path").eq("id", id).maybeSingle();
        if (de) throw de;
        if (!doc) return resp({ erro: "Documento não encontrado." }, 404);
        const { data, error } = await sb.storage.from(doc.storage_bucket).createSignedUrl(doc.storage_path, 3600);
        if (error) throw error;
        return resp({ url: data?.signedUrl ?? null, expiraEmSegundos: 3600 });
      }

      case "rhDocumentoAtualizar": {
        if (!podeGravarRH("rh")) return resp({ erro: "Seu acesso não permite gravar nesta parte do RH.", semPermissao: true }, 403);
        const id = String(body.documentoId ?? "");
        const campos: Record<string, unknown> = {};
        for (const k of ["tipo","empresa","data_emissao","data_realizacao","validade","status","leitura_status","observacoes","dados_extraidos","atualizado_por"]) {
          if (body[k] !== undefined) campos[k] = k === "atualizado_por" ? usuario : body[k];
        }
        const { data, error } = await sb.from("rh_documentos").update(campos).eq("id", id).select("*").maybeSingle();
        if (error) throw error;
        if (!data) return resp({ erro: "Documento não encontrado." }, 404);
        await sb.from("rh_documento_eventos").insert({ documento_id: id, pessoa_id: data.pessoa_id, evento: "DADOS_ATUALIZADOS", dados: campos, usuario });
        await gravarPontoAuditoria("DOCUMENTO_ATUALIZADO", { documento_id: id, pessoa_id: data.pessoa_id, campos }, usuario);
        return resp({ ok: true, documento: data });
      }

      case "rhBancoListar": {
        if (!podeLerRH("rh", "ponto", "folha-pagamento")) return resp({ erro: "Você não tem acesso a esta parte do RH.", semPermissao: true }, 403);
        let q = sb.from("rh_banco_horas_movimentos").select("*").order("data_movimento", { ascending: true }).order("created_at", { ascending: true });
        if (body.pessoaId) q = q.eq("pessoa_id", String(body.pessoaId));
        if (body.competencia) q = q.eq("competencia", String(body.competencia));
        const { data, error } = await q;
        if (error) throw error;
        const pessoaId = String(body.pessoaId || "");
        return resp({ movimentos: data ?? [], saldoMinutos: pessoaId ? await saldoBancoPessoa(pessoaId) : null });
      }

      case "rhBancoRegistrar": {
        if (!podeGravarRH("rh", "ponto")) return resp({ erro: "Seu acesso não permite gravar nesta parte do RH.", semPermissao: true }, 403);
        const pessoaId = String(body.pessoaId ?? "");
        const competencia = String(body.competencia ?? "");
        const dataMovimento = String(body.dataMovimento ?? "");
        const tipo = String(body.tipo ?? "").trim();
        const motivo = String(body.motivo ?? "").trim();
        const credito = Math.max(0, Number(body.creditoMinutos || 0));
        const debito = Math.max(0, Number(body.debitoMinutos || 0));
        if (!pessoaId || !competencia || !dataMovimento || !tipo || !motivo || (credito <= 0 && debito <= 0) || (credito > 0 && debito > 0)) return resp({ erro: "Informe funcionário, competência, data, tipo, motivo e uma única quantidade de crédito ou débito." }, 400);
        const { data, error } = await sb.from("rh_banco_horas_movimentos").insert({
          pessoa_id: pessoaId, empresa: body.empresa ? String(body.empresa) : null, competencia, data_movimento: dataMovimento,
          tipo, credito_minutos: credito, debito_minutos: debito, motivo, observacao: body.observacao ? String(body.observacao) : null,
          origem: body.origem || "MANUAL", estorna_id: body.estornaId || null, criado_por: usuario
        }).select("*").single();
        if (error) throw error;
        const saldoMinutos = await saldoBancoPessoa(pessoaId);
        await gravarPontoAuditoria("BANCO_HORAS_MOVIMENTADO", { movimento_id: data.id, pessoa_id: pessoaId, credito, debito, tipo, motivo }, usuario);
        return resp({ ok: true, movimento: data, saldoMinutos });
      }

      case "rhFolhaBuscar": {
        if (!podeLerRH("rh", "ponto")) return resp({ erro: "Você não tem acesso a esta parte do RH.", semPermissao: true }, 403);
        const { data, error } = await sb.from("rh_folhas_ponto").select("*").eq("pessoa_id", String(body.pessoaId ?? "")).eq("competencia", String(body.competencia ?? "")).maybeSingle();
        if (error) throw error;
        return resp({ folha: data ?? null });
      }

      case "rhFolhaSalvar": {
        if (!podeGravarRH("rh", "ponto")) return resp({ erro: "Seu acesso não permite gravar nesta parte do RH.", semPermissao: true }, 403);
        const pessoaId = String(body.pessoaId ?? "");
        const competencia = String(body.competencia ?? "");
        const snapshot = body.dadosSnapshot && typeof body.dadosSnapshot === "object" ? body.dadosSnapshot : {};
        if (!pessoaId || !competencia) return resp({ erro: "pessoaId e competência são obrigatórios." }, 400);
        const status = body.status === "FECHADA" ? "FECHADA" : "ABERTA";
        const payload: Record<string, unknown> = {
          pessoa_id: pessoaId, empresa: body.empresa ? String(body.empresa) : null, competencia, status, dados_snapshot: snapshot,
          gerada_em: new Date().toISOString(), gerada_por: usuario
        };
        if (status === "FECHADA") { payload.fechada_em = new Date().toISOString(); payload.fechada_por = usuario; }
        const { data, error } = await sb.from("rh_folhas_ponto").upsert(payload, { onConflict: "pessoa_id,empresa,competencia" }).select("*").single();
        if (error) throw error;
        await gravarPontoAuditoria(status === "FECHADA" ? "FOLHA_FECHADA" : "FOLHA_GERADA", { folha_id: data.id, pessoa_id: pessoaId, competencia }, usuario);
        return resp({ ok: true, folha: data });
      }

      // ================================================================
      // FINANCEIRO — RECEBIMENTOS COMPLETO
      // MinasLab + M Lab.
      // Somente a direção acessa.
      // Registros OMIE não podem ser alterados/excluídos manualmente.
      // Exclusão sempre lógica.
      // ================================================================

      case "finRecebimentosOpcoes": {
        if (!ehDirecao) {
          return resp({ erro: "As informações financeiras são somente da direção.", semPermissao: true }, 403);
        }

        const [re, rc, rb] = await Promise.all([
          sb.from("empresas").select("*").order("nome"),
          sb.from("categorias_financeiras").select("*").order("nome"),
          sb.from("contas_bancarias").select("*").order("nome"),
        ]);

        if (re.error) throw re.error;
        if (rc.error) throw rc.error;
        if (rb.error) throw rb.error;

        return resp({
          empresas: re.data ?? [],
          categorias: rc.data ?? [],
          contas: rb.data ?? [],
        });
      }

      case "finRecebimentosListar": {
        if (!ehDirecao) {
          return resp({ erro: "As informações financeiras são somente da direção.", semPermissao: true }, 403);
        }

        const empresaId = String(body.empresaId ?? "").trim();
        const limite = Math.min(Math.max(Number(body.limite ?? 500), 1), 1000);

        let q = sb
          .from("recebimentos")
          .select(`
            *,
            empresa:empresas(id, nome),
            categoria:categorias_financeiras(id, nome),
            conta_bancaria:contas_bancarias(id, nome)
          `)
          .eq("apagado", false)
          .order("data_vencimento", { ascending: false, nullsFirst: false })
          .order("created_at", { ascending: false })
          .limit(limite);

        if (empresaId) q = q.eq("empresa_id", empresaId);

        const { data, error } = await q;
        if (error) throw error;
        return resp({ recebimentos: data ?? [] });
      }

      case "finRecebimentoSalvar": {
        if (!ehDirecao) {
          return resp({ erro: "Somente a direção pode alterar recebimentos.", semPermissao: true }, 403);
        }

        const registro = (body.registro ?? {}) as Record<string, unknown>;
        const id = String(registro.id ?? "").trim();
        const empresaId = String(registro.empresa_id ?? "").trim();
        const cliente = String(registro.cliente ?? "").trim();

        if (!empresaId) return resp({ erro: "Informe a empresa." }, 400);
        if (!cliente) return resp({ erro: "Informe o cliente." }, 400);

        const valorPrevisto = Number(registro.valor_previsto ?? 0);
        let valorRecebido = Number(registro.valor_recebido ?? 0);
        if (!Number.isFinite(valorPrevisto) || !Number.isFinite(valorRecebido)) {
          return resp({ erro: "Valor financeiro inválido." }, 400);
        }
        if (valorPrevisto < 0 || valorRecebido < 0) {
          return resp({ erro: "Os valores não podem ser negativos." }, 400);
        }

        let status = String(registro.status ?? "A RECEBER").trim().toUpperCase();
        if (["RECEBIDO", "LIQUIDADO"].includes(status)) status = "PAGO";
        if (["A_RECEBER", "ARECEBER", "EM ABERTO", "EMABERTO", "A VENCER", "AVENCER"].includes(status)) status = "A RECEBER";
        if (["CANCELADA"].includes(status)) status = "CANCELADO";
        if (!["A RECEBER", "PAGO", "PARCIAL", "VENCIDO", "CANCELADO"].includes(status)) status = "A RECEBER";

        let valorPendente = Math.max(valorPrevisto - valorRecebido, 0);
        let dataPagamento = registro.data_pagamento || null;

        if (status === "PAGO") {
          valorRecebido = valorPrevisto;
          valorPendente = 0;
        } else if (status === "CANCELADO") {
          valorRecebido = 0;
          valorPendente = 0;
          dataPagamento = null;
        } else if (status === "A RECEBER" || status === "VENCIDO") {
          valorRecebido = 0;
          valorPendente = valorPrevisto;
          dataPagamento = null;
        } else if (status === "PARCIAL") {
          if (valorRecebido <= 0 || valorRecebido >= valorPrevisto) {
            return resp({ erro: "Para status PARCIAL, informe um valor recebido maior que zero e menor que o valor previsto." }, 400);
          }
          valorPendente = valorPrevisto - valorRecebido;
        }

        const agora = new Date().toISOString();
        const base: Record<string, unknown> = {
          empresa_id: empresaId,
          cliente,
          cnpj_cpf: registro.cnpj_cpf || null,
          descricao: registro.descricao || null,
          valor_previsto: valorPrevisto,
          valor_recebido: valorRecebido,
          valor_pendente: valorPendente,
          data_vencimento: registro.data_vencimento || null,
          data_pagamento: dataPagamento,
          status,
          categoria_id: registro.categoria_id || null,
          conta_bancaria_id: registro.conta_bancaria_id || null,
          categoria_texto: registro.categoria_texto || null,
          conta_bancaria_texto: registro.conta_bancaria_texto || null,
          forma_pagamento: registro.forma_pagamento || null,
          numero_nf: registro.numero_nf || null,
          observacao: registro.observacao || null,
          updated_by: usuario || "maquina",
          updated_at: agora,
        };

        if (id) {
          const { data: atual, error: erroAtual } = await sb
            .from("recebimentos")
            .select("id, origem, apagado")
            .eq("id", id)
            .maybeSingle();

          if (erroAtual) throw erroAtual;
          if (!atual || atual.apagado) return resp({ erro: "Recebimento não encontrado." }, 404);
          if (String(atual.origem ?? "").toUpperCase() === "OMIE") {
            return resp({ erro: "Este recebimento é controlado pela Omie e não pode ser alterado manualmente." }, 409);
          }

          const { data, error } = await sb
            .from("recebimentos")
            .update(base)
            .eq("id", id)
            .eq("apagado", false)
            .select(`*, empresa:empresas(id,nome), categoria:categorias_financeiras(id,nome), conta_bancaria:contas_bancarias(id,nome)`)
            .maybeSingle();

          if (error) throw error;
          if (!data) return resp({ erro: "O servidor não confirmou a alteração." }, 500);
          return resp({ ok: true, recebimento: data });
        }

        const { data, error } = await sb
          .from("recebimentos")
          .insert({
            ...base,
            origem: "MANUAL",
            apagado: false,
            created_by: usuario || "maquina",
            created_at: agora,
          })
          .select(`*, empresa:empresas(id,nome), categoria:categorias_financeiras(id,nome), conta_bancaria:contas_bancarias(id,nome)`)
          .maybeSingle();

        if (error) throw error;
        if (!data) return resp({ erro: "O servidor não confirmou a gravação." }, 500);
        return resp({ ok: true, recebimento: data });
      }

      case "finRecebimentoLiquidar": {
        if (!ehDirecao) {
          return resp({ erro: "Somente a direção pode dar baixa em recebimentos.", semPermissao: true }, 403);
        }

        const id = String(body.id ?? "").trim();
        const dataPagamento = String(body.dataPagamento ?? "").trim();
        if (!id) return resp({ erro: "Informe o recebimento." }, 400);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dataPagamento)) return resp({ erro: "Informe uma data de recebimento válida." }, 400);

        const { data: atual, error: erroAtual } = await sb
          .from("recebimentos")
          .select("id, origem, apagado, valor_previsto, status")
          .eq("id", id)
          .maybeSingle();

        if (erroAtual) throw erroAtual;
        if (!atual || atual.apagado) return resp({ erro: "Recebimento não encontrado." }, 404);
        if (String(atual.origem ?? "").toUpperCase() === "OMIE") {
          return resp({ erro: "Este recebimento é controlado pela Omie e deve ser atualizado pela integração." }, 409);
        }
        if (String(atual.status ?? "").toUpperCase() === "CANCELADO") {
          return resp({ erro: "Um recebimento cancelado não pode ser liquidado." }, 409);
        }

        const agora = new Date().toISOString();
        const { data, error } = await sb
          .from("recebimentos")
          .update({
            valor_recebido: Number(atual.valor_previsto || 0),
            valor_pendente: 0,
            data_pagamento: dataPagamento,
            status: "PAGO",
            updated_by: usuario || "maquina",
            updated_at: agora,
          })
          .eq("id", id)
          .eq("apagado", false)
          .select(`*, empresa:empresas(id,nome), categoria:categorias_financeiras(id,nome), conta_bancaria:contas_bancarias(id,nome)`)
          .maybeSingle();

        if (error) throw error;
        if (!data) return resp({ erro: "O servidor não confirmou a baixa." }, 500);
        return resp({ ok: true, recebimento: data });
      }

      case "finRecebimentoExcluir": {
        if (!ehDirecao) {
          return resp({ erro: "Somente a direção pode excluir recebimentos.", semPermissao: true }, 403);
        }

        const id = String(body.id ?? "").trim();
        if (!id) return resp({ erro: "Informe o recebimento." }, 400);

        const { data: atual, error: erroAtual } = await sb
          .from("recebimentos")
          .select("id, origem, apagado")
          .eq("id", id)
          .maybeSingle();

        if (erroAtual) throw erroAtual;
        if (!atual || atual.apagado) return resp({ erro: "Recebimento não encontrado." }, 404);
        if (String(atual.origem ?? "").toUpperCase() === "OMIE") {
          return resp({ erro: "Este recebimento é controlado pela Omie e não pode ser excluído manualmente." }, 409);
        }

        const agora = new Date().toISOString();
        const { data, error } = await sb
          .from("recebimentos")
          .update({
            apagado: true,
            apagado_em: agora,
            apagado_por: usuario || "maquina",
            updated_by: usuario || "maquina",
            updated_at: agora,
          })
          .eq("id", id)
          .eq("apagado", false)
          .select("id")
          .maybeSingle();

        if (error) throw error;
        if (!data) return resp({ erro: "O servidor não confirmou a exclusão." }, 500);
        return resp({ ok: true, id: data.id });
      }

      case "finRecebimentosImportar": {
        if (!ehDirecao) {
          return resp({ erro: "Somente a direção pode importar recebimentos.", semPermissao: true }, 403);
        }

        const empresaId = String(body.empresaId ?? "").trim();
        const origemArquivo = String(body.origemArquivo ?? "ARQUIVO").trim().toUpperCase().slice(0, 30);
        const itens = Array.isArray(body.itens) ? body.itens as Record<string, unknown>[] : [];

        if (!empresaId) return resp({ erro: "Selecione a empresa da importação." }, 400);
        if (!itens.length) return resp({ erro: "O arquivo não possui registros para importar." }, 400);
        if (itens.length > 1000) return resp({ erro: "Importe no máximo 1000 recebimentos por arquivo." }, 400);

        const agora = new Date().toISOString();
        const linhas: Record<string, unknown>[] = [];

        for (let i = 0; i < itens.length; i++) {
          const item = itens[i] || {};
          const cliente = String(item.cliente ?? "").trim();
          const valorPrevisto = Number(item.valor_previsto ?? 0);
          if (!cliente) return resp({ erro: `Linha ${i + 2}: cliente não informado.` }, 400);
          if (!Number.isFinite(valorPrevisto) || valorPrevisto < 0) return resp({ erro: `Linha ${i + 2}: valor inválido.` }, 400);

          let status = String(item.status ?? "A RECEBER").trim().toUpperCase();
          if (["RECEBIDO", "LIQUIDADO"].includes(status)) status = "PAGO";
          if (["A_RECEBER", "ARECEBER", "EM ABERTO", "EMABERTO", "A VENCER", "AVENCER"].includes(status)) status = "A RECEBER";
          if (status === "CANCELADA") status = "CANCELADO";
          if (!["A RECEBER", "PAGO", "PARCIAL", "VENCIDO", "CANCELADO"].includes(status)) status = "A RECEBER";

          let valorRecebido = Number(item.valor_recebido ?? 0);
          if (!Number.isFinite(valorRecebido) || valorRecebido < 0) valorRecebido = 0;
          let valorPendente = valorPrevisto;
          let dataPagamento = item.data_pagamento || null;

          if (status === "PAGO") {
            valorRecebido = valorPrevisto;
            valorPendente = 0;
            if (!dataPagamento) dataPagamento = item.data_vencimento || null;
          } else if (status === "CANCELADO") {
            valorRecebido = 0;
            valorPendente = 0;
            dataPagamento = null;
          } else if (status === "PARCIAL") {
            valorRecebido = Math.min(Math.max(valorRecebido, 0), valorPrevisto);
            if (valorRecebido <= 0 || valorRecebido >= valorPrevisto) {
              status = "A RECEBER";
              valorRecebido = 0;
              valorPendente = valorPrevisto;
              dataPagamento = null;
            } else {
              valorPendente = valorPrevisto - valorRecebido;
            }
          } else {
            valorRecebido = 0;
            valorPendente = valorPrevisto;
            dataPagamento = null;
          }

          linhas.push({
            empresa_id: empresaId,
            cliente,
            cnpj_cpf: item.cnpj_cpf || null,
            descricao: item.descricao || "Importação de recebimentos",
            valor_previsto: valorPrevisto,
            valor_recebido: valorRecebido,
            valor_pendente: valorPendente,
            data_vencimento: item.data_vencimento || null,
            data_pagamento: dataPagamento,
            status,
            categoria_id: item.categoria_id || null,
            conta_bancaria_id: item.conta_bancaria_id || null,
            categoria_texto: item.categoria_texto || null,
            conta_bancaria_texto: item.conta_bancaria_texto || null,
            forma_pagamento: item.forma_pagamento || null,
            numero_nf: item.numero_nf || null,
            observacao: item.observacao || null,
            origem: "MANUAL",
            importacao_origem: origemArquivo,
            apagado: false,
            created_by: usuario || "maquina",
            updated_by: usuario || "maquina",
            created_at: agora,
            updated_at: agora,
          });
        }

        const { data, error } = await sb
          .from("recebimentos")
          .insert(linhas)
          .select("id");

        if (error) throw error;
        return resp({ ok: true, inseridos: data?.length ?? linhas.length });
      }


      case "getCfg": {
        const { data } = await sb
          .from(T_CFG)
          .select("config")
          .eq("id", true)
          .maybeSingle();

        return resp({ config: data?.config ?? null });
      }

      case "setCfg": {
        if (!ehDirecao) {
          return resp(
            {
              erro: "Só a direção mexe na configuração.",
              semPermissao: true,
            },
            403,
          );
        }

        const { error } = await sb
          .from(T_CFG)
          .upsert({
            id: true,
            config: body.config ?? {},
            atualizado_em: new Date().toISOString(),
          });

        if (error) throw error;

        await bump("cfg");
        return resp({ ok: true });
      }

      // ---------------- Compras › Solicitação de materiais ----------------
      // Qualquer pessoa do painel pede material. Solicitante, usuário e data
      // são carimbados AQUI, do crachá — a tela não escolhe quem pediu.
      case "comprasSolicitar": {
        if (papel !== "equipe" && papel !== "direcao") return resp({ erro: "Seu acesso só consulta; peça a quem compra.", semPermissao: true }, 403);
        // Prazo do ciclo: passado o dia, o envio bloqueia aqui também (não só na tela).
        const prazoAtual = situacaoPrazo((await lerPrazoPedidos()).ate, hojeBR());
        if (!prazoAtual.aberto) return resp({ erro: textoPrazo(prazoAtual), prazoFechado: true }, 409);
        const { itens, erros } = normalizarItens(body.itens);
        if (erros.length) return resp({ erro: erros.join(" · ") }, 400);
        if (!itens.length) return resp({ erro: "Escreva pelo menos um produto." }, 400);
        // Produto escolhido da lista do Estoque: nome, unidade e categoria vêm do CADASTRO.
        const idsProduto = [...new Set(itens.map((i) => i.produtoId).filter(Boolean))];
        if (idsProduto.length) {
          const { data: prods, error: eP } = await sb.from(T_REG).select("id, registro, apagado").eq("colecao", "produtos").in("id", idsProduto);
          if (eP) throw eP;
          const porId = new Map((prods ?? []).filter((p) => !p.apagado).map((p) => [String(p.id), p.registro as Record<string, unknown>]));
          for (const it of itens) {
            if (!it.produtoId) continue;
            const p = porId.get(it.produtoId);
            if (!p || p.ativo === false) return resp({ erro: `"${it.produto}" não está mais cadastrado no Estoque. Escolha de novo na lista.` }, 400);
            it.produto = String(p.nome ?? it.produto).trim().toLocaleUpperCase("pt-BR").slice(0, 120);
            it.unidade = String(p.unidade ?? it.unidade).slice(0, 20);
            it.categoria = categoriaDoProdutoEstoque(String(p.categoria ?? ""));
          }
        }
        const { data: eu, error: eEu } = await sb.from(T_CONTAS).select("nome").eq("usuario", usuario).maybeSingle();
        if (eEu) throw eEu;
        const nome = String(eu?.nome ?? usuario);
        const urgencia = normalizarUrgencia(String(body.urgencia ?? ""));
        const setor = normalizarSetor(String(body.setor ?? ""));
        const obs = String(body.obs ?? "").replace(/\s+/g, " ").trim().slice(0, 500);
        const solicitacaoId = crypto.randomUUID();
        const agora = new Date().toISOString();
        const data = hojeBR();
        const linhas = itens.map((it) => {
          const id = `com-${crypto.randomUUID()}`;
          return {
            colecao: "compras", id, apagado: false, atualizado_em: agora,
            registro: {
              id, item: it.produto, qtde: textoQuantidade(it.quantidade, it.unidade), quantidade: it.quantidade, unidade: it.unidade,
              detalhes: it.detalhes, categoria: it.categoria, urgencia, setor,
              status: "solicitada", solicitante: nome, solicitanteUsuario: usuario, data, dataRecebida: "",
              fornecedor: "", valor: "", os: "", obs, produtoId: it.produtoId || "", ordemId: "", qtdeRecebida: "",
              origem: "solicitacao", solicitacaoId, historico: [{ em: agora, por: usuario, status: "solicitada" }],
              criadoEm: agora, atualizadoPor: usuario, atualizadoEm: agora,
            },
          };
        });
        const { data: gravados, error } = await sb.from(T_REG).insert(linhas).select("registro");
        if (error) throw error;
        await bump("compras");
        const { data: contas } = await sb.from(T_CONTAS).select("usuario,papel,ativo,paginas_consulta");
        const nomes = itens.map((i) => i.produto);
        await avisarCompras(
          destinatariosSolicitacao(contas ?? [], usuario),
          `Solicitação de material: ${nome.split(" ")[0]} pediu ${itens.length === 1 ? nomes[0] : `${itens.length} itens`}`,
          [`Urgência ${rotuloUrgencia(urgencia).toLowerCase()}`, setor, itens.length > 1 ? nomes.slice(0, 5).join(", ") + (nomes.length > 5 ? "…" : "") : "", obs].filter(Boolean).join(" · "),
          solicitacaoId,
        );
        return resp({ ok: true, itens: (gravados ?? []).map((g) => g.registro) });
      }

      // O que EU pedi (qualquer pessoa) + os nomes já pedidos, para o campo
      // Produto sugerir. Só nomes de produto: quem pediu o quê é da lista de quem compra.
      case "comprasMinhas": {
        const { data, error } = await sb.from(T_REG).select("registro, apagado")
          .eq("colecao", "compras").eq("registro->>solicitanteUsuario", usuario);
        if (error) throw error;
        const { data: nomes, error: eNomes } = await sb.from(T_REG).select("registro->>item")
          .eq("colecao", "compras").eq("apagado", false).order("atualizado_em", { ascending: false }).limit(2000);
        if (eNomes) throw eNomes;
        const sugestoes = [...new Set((nomes ?? []).map((n) => String((n as Record<string, unknown>).item ?? "").trim().toLocaleUpperCase("pt-BR")).filter(Boolean))]
          .sort((a, b) => a.localeCompare(b, "pt-BR")).slice(0, 500);
        const itens = (data ?? []).filter((r) => !r.apagado).map((r) => {
          const c = r.registro as Record<string, unknown>;
          // A pessoa acompanha o item, não o preço nem o fornecedor.
          return { id: c.id, item: c.item, detalhes: c.detalhes, qtde: c.qtde, categoria: c.categoria, urgencia: c.urgencia, setor: c.setor,
            status: c.status, data: c.data, dataRecebida: c.dataRecebida, motivoRecusa: c.motivoRecusa ?? "", criadoEm: c.criadoEm,
            qtdeSolicitada: c.qtdeSolicitada ?? "", quantidadeSolicitada: c.quantidadeSolicitada ?? null, quantidade: c.quantidade ?? null };
        });
        return resp({ itens, sugestoes, prazo: await lerPrazoPedidos() });
      }

      // Quem trata compras define ATÉ QUE DIA o ciclo aceita pedido. Trocar a data
      // é prorrogar/antecipar; data vazia tira o prazo. Fica o histórico de quem mudou.
      case "comprasDefinirPrazo": {
        if (!trataCompras({ papel: ehMaquina ? "maquina" : papel, permissoes })) return resp({ erro: "Só quem cuida de compras define o prazo dos pedidos.", semPermissao: true }, 403);
        const ate = normalizarPrazo(body.ate);
        if (ate === null) return resp({ erro: "Data inválida." }, 400);
        const { data: atual, error: eAt } = await sb.from(T_REG).select("registro").eq("colecao", PRAZO_COLECAO).eq("id", PRAZO_ID).maybeSingle();
        if (eAt) throw eAt;
        const antes = (atual?.registro ?? {}) as Record<string, unknown>;
        const { data: eu } = await sb.from(T_CONTAS).select("nome").eq("usuario", usuario).maybeSingle();
        const agora = new Date().toISOString();
        const hist = Array.isArray(antes.historico) ? antes.historico : [];
        const registro = {
          id: PRAZO_ID, ate, definidoPor: usuario || "maquina", definidoPorNome: String(eu?.nome ?? usuario ?? "maquina"), definidoEm: agora,
          historico: [...hist, { em: agora, por: usuario || "maquina", de: String(antes.ate ?? ""), para: ate }].slice(-50),
        };
        const { error } = await sb.from(T_REG).upsert({ colecao: PRAZO_COLECAO, id: PRAZO_ID, registro, apagado: false, atualizado_em: agora });
        if (error) throw error;
        await bump(PRAZO_COLECAO);
        return resp({ ok: true, prazo: { ate, definidoPorNome: registro.definidoPorNome, definidoEm: agora }, texto: ate ? `Pedidos aceitos até ${dataBR(ate)}.` : "Prazo retirado: pedidos liberados." });
      }

      // Quem compra muda a situação de VÁRIOS de uma vez. Um aviso por pessoa
      // que pediu, não um por item. "Recebida" não passa por aqui: chegar é
      // conferido item a item (e pode dar entrada no estoque).
      case "comprasSituacao": {
        if (!gereCompras) return resp({ erro: "Só quem compra muda a situação dos pedidos.", semPermissao: true }, 403);
        const status = String(body.status ?? "");
        if (!SITUACOES_LOTE.includes(status)) return resp({ erro: "Situação inválida." }, 400);
        const motivo = String(body.motivo ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
        if (status === "cancelada" && !motivo) return resp({ erro: "Diga o motivo da recusa: quem pediu vai ler." }, 400);
        const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).map(String))].slice(0, 200);
        if (!ids.length) return resp({ erro: "Marque os itens primeiro." }, 400);
        const { data: atuais, error: eAt } = await sb.from(T_REG).select("id, registro, apagado").eq("colecao", "compras").in("id", ids);
        if (eAt) throw eAt;
        const agora = new Date().toISOString();
        const mudados: Record<string, unknown>[] = [];
        let ignorados = 0;
        for (const r of atuais ?? []) {
          const c = r.registro as Record<string, unknown>;
          if (r.apagado || c.status === "recebida" || c.status === "cancelada" || c.status === status) { ignorados += 1; continue; }
          const hist = Array.isArray(c.historico) ? c.historico : [];
          const novo = { ...c, status, ...(status === "cancelada" ? { motivoRecusa: motivo } : {}),
            historico: [...hist, { em: agora, por: usuario || "maquina", status, ...(motivo && status === "cancelada" ? { motivo } : {}) }].slice(-30),
            atualizadoPor: usuario || "maquina", atualizadoEm: agora };
          const { error } = await sb.from(T_REG).update({ registro: novo, atualizado_em: agora }).eq("colecao", "compras").eq("id", r.id);
          if (error) throw error;
          mudados.push(novo);
        }
        ignorados += ids.length - (atuais ?? []).length;
        if (mudados.length) await bump("compras");
        const porPessoa = new Map<string, Record<string, unknown>[]>();
        for (const c of mudados) {
          const u = String(c.solicitanteUsuario ?? "");
          if (!u || u === usuario) continue;
          porPessoa.set(u, [...(porPessoa.get(u) ?? []), c]);
        }
        for (const [u, lista] of porPessoa) {
          const a = avisoMudanca(lista as { item?: string }[], status, motivo);
          await avisarCompras([u], a.titulo, a.corpo, String(lista[0].solicitacaoId ?? ""), "/compras?aba=minhas");
        }
        return resp({ ok: true, alterados: mudados.length, ignorados, rotulo: ROTULO_SITUACAO[status] });
      }

      // Excluir ENTRADA do estoque de Compras lançada errado (Léo, 19/11/2026). Não apaga:
      // marca excluida + quem/quando/motivo, o saldo deixa de contar e o extrato mostra riscado.
      // SÓ A DIREÇÃO (Léo, 19/11/2026).
      case "comprasExcluirEntrada": {
        if (!ehDirecao) return resp({ erro: "Só a direção exclui entrada do estoque.", semPermissao: true }, 403);
        const id = String(body.id ?? "");
        const motivo = String(body.motivo ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
        if (!id) return resp({ erro: "Entrada não informada." }, 400);
        if (!motivo) return resp({ erro: "Diga o motivo da exclusão (fica no extrato)." }, 400);
        const { data: atual, error: eAt } = await sb.from(T_REG).select("registro, apagado").eq("colecao", "estoque_mov").eq("id", id).maybeSingle();
        if (eAt) throw eAt;
        const mv = atual && !atual.apagado ? atual.registro as Record<string, unknown> : null;
        if (!mv) return resp({ erro: "Esta entrada não está mais no estoque. Recarregue a tela." }, 404);
        if (mv.tipo !== "entrada") return resp({ erro: "Só entrada pode ser excluída. Saída e ajuste se corrigem com um ajuste novo." }, 400);
        if (mv.excluida === true) return resp({ erro: "Esta entrada já foi excluída." }, 400);
        const { data: eu } = await sb.from(T_CONTAS).select("nome").eq("usuario", usuario).maybeSingle();
        const agora = new Date().toISOString();
        const novo = { ...mv, excluida: true, excluidaEm: agora, excluidaPor: usuario, excluidaPorNome: String(eu?.nome ?? usuario), motivoExclusao: motivo, atualizadoPor: usuario, atualizadoEm: agora };
        const { error } = await sb.from(T_REG).update({ registro: novo, atualizado_em: agora }).eq("colecao", "estoque_mov").eq("id", id);
        if (error) throw error;
        await bump("estoque_mov");
        return resp({ ok: true, registro: novo });
      }

      // Quem trata compras APROVA itens com a quantidade aprovada (pode ser menor
      // que a pedida). Reaprovar um item já aprovado ajusta a quantidade. Um aviso
      // por pessoa que pediu, dizendo quanto foi aprovado.
      case "comprasAprovar": {
        if (!gereCompras) return resp({ erro: "Só quem trata compras aprova pedidos.", semPermissao: true }, 403);
        const { itens, erros } = normalizarAprovacao(body.itens);
        if (erros.length) return resp({ erro: erros[0] }, 400);
        if (!itens.length) return resp({ erro: "Marque os itens primeiro." }, 400);
        const qtdPorId = new Map(itens.map((i) => [i.id, i.quantidade]));
        const { data: atuais, error: eAt } = await sb.from(T_REG).select("id, registro, apagado").eq("colecao", "compras").in("id", [...qtdPorId.keys()]);
        if (eAt) throw eAt;
        const agora = new Date().toISOString();
        const mudados: Record<string, unknown>[] = [];
        let ignorados = 0;
        for (const r of atuais ?? []) {
          const c = r.registro as Record<string, unknown>;
          if (r.apagado || !PODE_APROVAR.has(String(c.status))) { ignorados += 1; continue; }
          const q = qtdPorId.get(String(r.id))!;
          if (c.status === "aprovada" && Number(c.quantidade) === q) { ignorados += 1; continue; }
          const hist = Array.isArray(c.historico) ? c.historico : [];
          const aprovado = aplicarAprovacao(c, q, usuario || "maquina", agora) as Record<string, unknown>;
          const novo = { ...aprovado, historico: [...hist, { em: agora, por: usuario || "maquina", status: "aprovada", quantidade: aprovado.qtde }].slice(-30), atualizadoPor: usuario || "maquina", atualizadoEm: agora };
          const { error } = await sb.from(T_REG).update({ registro: novo, atualizado_em: agora }).eq("colecao", "compras").eq("id", r.id);
          if (error) throw error;
          mudados.push(novo);
        }
        ignorados += qtdPorId.size - (atuais ?? []).length;
        if (mudados.length) await bump("compras");
        const porPessoa = new Map<string, Record<string, unknown>[]>();
        for (const c of mudados) {
          const u = String(c.solicitanteUsuario ?? "");
          if (!u || u === usuario) continue;
          porPessoa.set(u, [...(porPessoa.get(u) ?? []), c]);
        }
        for (const [u, lista] of porPessoa) {
          const a = avisoMudanca(lista as { item?: string }[], "aprovada");
          await avisarCompras([u], a.titulo, a.corpo, String(lista[0].solicitacaoId ?? ""), "/compras?aba=minhas");
        }
        return resp({ ok: true, alterados: mudados.length, ignorados });
      }

      /* elenco: porta ESTREITA de propósito. As coleções rh_* são da direção,
         mas a equipe precisa escolher QUEM vai na coleta — então esta ação
         devolve só id, nome e apelido dos ativos. Nome não é folha de
         pagamento; ficha completa continua trancada. */
      case "elenco": {
        const { data, error } = await sb
          .from(T_REG)
          .select("registro, apagado")
          .eq("colecao", "rh_pessoas");
        if (error) throw error;
        const pessoas = (data ?? [])
          .filter((r) => !r.apagado)
          .map((r) => r.registro as Record<string, unknown>)
          .filter((p) => p.ativo !== false)
          .map((p) => ({ id: p.id, nome: p.nome ?? "", apelido: p.apelido ?? "" }))
          .sort((a, b) => String(a.nome).localeCompare(String(b.nome), "pt-BR"));
        return resp({ pessoas });
      }

      // Lista mínima de usuários ativos para campos de rastreabilidade operacional.
      // Não expõe senha, papel nem permissões.
      case "usuariosAtivos": {
        const { data, error } = await sb.from(T_CONTAS).select("usuario,nome").eq("ativo", true).order("nome");
        if (error) throw error;
        return resp({ usuarios: (data ?? []).map((x) => ({ usuario: x.usuario, nome: x.nome })) });
      }

      // ---------------- contas (só direção) ----------------
      case "contasListar": {
        if (!ehDirecao) return resp({ erro: "Só a direção administra contas.", semPermissao: true }, 403);
        const { data, error } = await sb.from(T_CONTAS).select("*").order("usuario");
        if (error) throw error;
        return resp({ contas: (data ?? []).map(contaLimpa) });
      }

      case "contaCriar": {
        if (!ehDirecao) return resp({ erro: "Só a direção administra contas.", semPermissao: true }, 403);
        const u = normalizarUsuario(body.usuario);
        const nome = String(body.nome ?? "").trim();
        const papelNovo = String(body.papel ?? "");
        const senha = String(body.senha ?? "");
        const paginas = Array.isArray(body.paginas_consulta) ? body.paginas_consulta : [];
        if (paginas.some((p: unknown) => !PAGINAS_VALIDAS.has(String(p)))) return resp({ erro: "Página não reconhecida." }, 400);
        if (paginas.some((x: unknown) => PAGINAS_SO_COM_MATRIZ.has(String(x))) && !paginas.includes("__matriz_v1")) return resp({ erro: "LIMS, RH, Folha, Ponto e Finanças só se liberam pela matriz de páginas." }, 400);
        if (!u || !nome) return resp({ erro: "Informe usuário e nome." }, 400);
        if (!PAPEIS.includes(papelNovo)) return resp({ erro: `Papel desconhecido: ${papelNovo}` }, 400);
        if (senha.length < 6) return resp({ erro: "A senha precisa de ao menos 6 caracteres." }, 400);
        const { data: jaTem } = await sb.from(T_CONTAS).select("usuario").eq("usuario", u).maybeSingle();
        if (jaTem) return resp({ erro: `Já existe a conta "${u}".` }, 409);
        const { data, error } = await sb
          .from(T_CONTAS)
          .insert({ usuario: u, nome, papel: papelNovo, senha: await hashSenha(senha), ativo: true, paginas_consulta: paginas })
          .select("*")
          .maybeSingle();
        if (error) throw error;
        CACHE_ATIVA.delete(u);
        return resp({ ok: true, conta: data ? contaLimpa(data) : null });
      }

      case "contaPaginas": {
        if (!ehDirecao) return resp({ erro: "Só a direção administra acessos.", semPermissao: true }, 403);
        const u = normalizarUsuario(body.usuario);
        const paginas = body.paginas_consulta;
        if (!Array.isArray(paginas) || paginas.some((p: unknown) => !PAGINAS_VALIDAS.has(String(p)))) return resp({ erro: "Selecione páginas válidas." }, 400);
        if (paginas.some((x: unknown) => PAGINAS_SO_COM_MATRIZ.has(String(x))) && !paginas.includes("__matriz_v1")) return resp({ erro: "LIMS, RH, Folha, Ponto e Finanças só se liberam pela matriz de páginas." }, 400);
        const { data, error } = await sb.from(T_CONTAS).update({ paginas_consulta: [...new Set(paginas)] }).eq("usuario", u).select("*").maybeSingle();
        if (error) throw error;
        if (!data) return resp({ erro: "Conta não encontrada." }, 404);
        return resp({ ok: true, conta: contaLimpa(data) });
      }

      case "contaSenha": {
        if (!ehDirecao) return resp({ erro: "Só a direção administra contas.", semPermissao: true }, 403);
        const u = normalizarUsuario(body.usuario);
        const senha = String(body.senha ?? "");
        if (senha.length < 6) return resp({ erro: "A senha precisa de ao menos 6 caracteres." }, 400);
        const { data, error } = await sb
          .from(T_CONTAS)
          .update({ senha: await hashSenha(senha) })
          .eq("usuario", u)
          .select("usuario")
          .maybeSingle();
        if (error) throw error;
        if (!data) return resp({ erro: `Não achei a conta "${u}".` }, 404);
        return resp({ ok: true });
      }

      case "contaAtiva": {
        if (!ehDirecao) return resp({ erro: "Só a direção administra contas.", semPermissao: true }, 403);
        const u = normalizarUsuario(body.usuario);
        const ativo = body.ativo === true;
        // A direção não desativa a si mesma: seria trancar a única chave por dentro.
        if (!ativo && u === usuario) return resp({ erro: "Você não pode desativar a própria conta." }, 400);
        const { data, error } = await sb
          .from(T_CONTAS)
          .update({ ativo })
          .eq("usuario", u)
          .select("usuario")
          .maybeSingle();
        if (error) throw error;
        if (!data) return resp({ erro: `Não achei a conta "${u}".` }, 404);
        CACHE_ATIVA.delete(u);
        return resp({ ok: true });
      }

      case "trocarSenha": {
        // A própria pessoa, qualquer papel. Confere a senha atual antes — e
        // com o MESMO freio do login: sem ele, um computador esquecido logado
        // virava oráculo ilimitado da senha vigente (o crachá vale 12h).
        if (ehMaquina) return resp({ erro: "Ação de pessoa, não de máquina." }, 400);
        const senhaAtual = String(body.senhaAtual ?? "");
        const senhaNova = String(body.senhaNova ?? "");
        if (senhaNova.length < 6) return resp({ erro: "A senha nova precisa de ao menos 6 caracteres." }, 400);
        if (await freioEstourado(usuario)) {
          return resp({ erro: "Muitas tentativas seguidas. Espere 15 minutos e tente de novo." }, 429);
        }
        const { data: conta, error: erroConta } = await sb.from(T_CONTAS).select("*").eq("usuario", usuario).maybeSingle();
        if (erroConta) return resp({ erro: "O servidor falhou agora. Tente de novo em instantes." }, 503);
        if (!conta) return resp({ erro: "Sua conta ainda não foi criada na tela de Acessos." }, 404);
        if (!(await conferirSenha(senhaAtual, conta.senha ?? {}))) {
          return resp({ erro: "A senha atual não confere." }, 401);
        }
        await soltarFreio(usuario);
        const { error } = await sb.from(T_CONTAS).update({ senha: await hashSenha(senhaNova) }).eq("usuario", usuario);
        if (error) throw error;
        return resp({ ok: true });
      }

      case "saude": {
        const { count } = await sb.from(T_REG).select("id", { count: "exact", head: true });
        return resp({ ok: true, registros: count ?? 0 });
      }

      default:
        return resp({ erro: `Ação desconhecida: ${action}` }, 400);
    }
  } catch (e) {
    // supabase-js: o query builder NÃO tem .catch (é thenable) — sempre try/await.
    const obj = (e && typeof e === "object") ? e as { message?: unknown; code?: unknown } : null;
    const msg = e instanceof Error ? e.message : (obj && typeof obj.message === "string" && obj.message ? obj.message : "Falha interna.");
    return resp({ erro: msg }, obj?.code === "P0001" ? 409 : 500);
  }
});
