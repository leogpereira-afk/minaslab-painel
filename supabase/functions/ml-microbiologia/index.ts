// ml-microbiologia — porta de dados de Laboratório › Microbiologia (Cadernos / carta controle).
// Substitui as planilhas CA-MB (Água, Alimentos, Ar ambiente, Meios). Mesma régua do ml-laboratorio:
// crachá do painel, conta ativa e permissão ("laboratorio" ou "laboratorio/microbiologia") lidos ao vivo.
//
// Dados em ml_registros (só esta função lê e grava):
//   mb_config      "papeis": quem é analista, aprovador e qualidade (a direção é tudo)
//   mb_versoes     versões de cada parâmetro (campos, fórmula, limites); sem versão gravada vale a v1 do catálogo
//   mb_cadernos    parâmetro + ano (abertos na virada de ano)
//   mb_lancamentos uma linha do caderno — o RESULTADO É RECALCULADO AQUI, a tela só pré-visualiza
//   mb_auditoria   trilha: só inserção, nunca alterada nem apagada
//   cqa_registros  CQA (CQA-LAB-001/005/006/007/008/009/040/068): lotes preparados, cepas, materiais
//   cqa_lote       reserva do nº do lote interno (chave = lote), para dois preparos não pegarem o mesmo
//   cqa_uso        amostras que usaram cada lote, importadas das planilhas de 2026 (id = id do registro);
//                  daqui em diante o vínculo sai ao vivo dos lançamentos dos cadernos
//
// Ações: painel · caderno · verificacoes · lancar · corrigir · aprovar · rastreabilidade · papeis / papeisSalvar
//        · versaoSalvar · versaoAprovar · abrirAno · cqaListar · cqaSalvar · cqaConferir · cqaUso · cqaBuscarAmostra · cqaImportar · mbImportar (direção) · parametros
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import {
  CATALOGO, parametroPorId, versaoInicial, calcularTudo, memoriaCalculoTudo, igualOpcional, varianteDe, conferir, limparLancamentoImportado, limparVerificacaoImportada, conferirVersao, podeLancar, duplicataDoLancamento,
  filaAmostras, resumoCadernos, titulo, MIN_JUSTIFICATIVA, linhaVerificacao, indiceAmostras, vinculoDoLancamento,
} from "../_shared/mb-regras.mjs";
import { amostrasDaEntrada } from "../_shared/amostras.mjs";
import { tipoPorId, limparCqa, conferirCqa, prefixoDo, proximoLote, normLote, resumoCqa, GRUPOS_ESTOQUE, chaveAmostra, lancamentoUsa, limparImportado, limparUso, numerarFaltantes, anoDoCqa } from "../_shared/cqa-regras.mjs";

const U = Deno.env.get("SUPABASE_URL")!;
const K = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SB_SECRET_KEY")!;
const J = Deno.env.get("ML_JWT_SECRET") ?? "";
const sb = createClient(U, K, { auth: { persistSession: false, autoRefreshToken: false } });
const enc = new TextEncoder(), dec = new TextDecoder();
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const txt = (v: unknown) => String(v ?? "").trim();
type R = Record<string, unknown>;

function b64u(s: string) { s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; const b = atob(s), o = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o; }
async function crachaDoPainel(req: Request) {
  const t = txt(req.headers.get("authorization")).replace(/^Bearer\s+/i, "");
  if (!t || !J) return null;
  const p = t.split(".");
  if (p.length !== 3) return null;
  try {
    const k = await crypto.subtle.importKey("raw", enc.encode(J), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    if (!await crypto.subtle.verify("HMAC", k, b64u(p[2]), enc.encode(`${p[0]}.${p[1]}`))) return null;
    const x = JSON.parse(dec.decode(b64u(p[1])));
    if (x.sis !== "minaslab" || (typeof x.exp === "number" && x.exp < Math.floor(Date.now() / 1000))) return null;
    return x;
  } catch { return null; }
}

// Ano e data de hoje em Brasília (o caderno do ano anterior fica só leitura a partir de 01/01).
const hojeBr = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const anoAtual = () => Number(hojeBr().slice(0, 4));
const rnd = () => Math.random().toString(36).slice(2, 8);

async function lerColecao(colecao: string, filtro?: (q: ReturnType<typeof sb.from>) => unknown): Promise<R[]> {
  const out: R[] = [];
  for (let de = 0; ; de += 1000) {
    // deno-lint-ignore no-explicit-any
    let q: any = sb.from("ml_registros").select("registro").eq("colecao", colecao).eq("apagado", false);
    if (filtro) q = filtro(q);
    const { data, error } = await q.order("id").range(de, de + 999);
    if (error) throw error;
    for (const l of data ?? []) out.push(l.registro as R);
    if (!data || data.length < 1000) break;
  }
  return out;
}
async function lerUm(colecao: string, id: string): Promise<R | null> {
  const { data } = await sb.from("ml_registros").select("registro,apagado").eq("colecao", colecao).eq("id", id).maybeSingle();
  return data && !data.apagado ? data.registro as R : null;
}
async function gravar(colecao: string, reg: R) {
  const { error } = await sb.from("ml_registros").upsert({ colecao, id: txt(reg.id), registro: reg, apagado: false, atualizado_em: new Date().toISOString() });
  if (error) throw error;
}
// ID da linha no caderno: 1, 2, 3… por parâmetro e ano. Cada número é reservado com um
// insert em mb_seq (chave colecao+id), então dois lançamentos ao mesmo tempo nunca pegam
// o mesmo número: quem perde a corrida tenta o seguinte.
async function proximoNumero(parametro: string, ano: number, lancs: R[]) {
  let n = Math.max(0, ...lancs.map((l) => Number(l.numero) || 0)) + 1;
  for (let tentativa = 0; tentativa < 20; tentativa++, n++) {
    const id = `${parametro}-${ano}-${n}`;
    const { error } = await sb.from("ml_registros").insert({ colecao: "mb_seq", id, registro: { id, parametro, ano, numero: n, em: new Date().toISOString() }, apagado: false, atualizado_em: new Date().toISOString() });
    if (!error) return n;
    if ((error as R).code !== "23505") throw error;
  }
  throw new Error("Não foi possível reservar o ID do lançamento. Tente de novo.");
}
async function auditar(por: string, acao: string, alvo: string, extra: R = {}) {
  const em = new Date().toISOString();
  const id = `mba-${Date.now().toString(36)}-${rnd()}`;
  const { error } = await sb.from("ml_registros").insert({ colecao: "mb_auditoria", id, registro: { id, em, por, acao, alvo, ...extra }, apagado: false, atualizado_em: em });
  if (error) throw error;
}

// Lotes do CQA que os cadernos conferem (lote interno, condição, conferência, validade).
async function lotesDoCqa(): Promise<R[]> {
  const regs = await lerColecao("cqa_registros");
  return regs.filter((r) => txt(r.loteInterno)).map((r) => ({ id: r.id, tipo: r.tipo, loteInterno: r.loteInterno, condicao: r.condicao, situacao: r.situacao, validade: r.validade, resumo: resumoCqa(r) }));
}
// Lotes do estoque (Compras › Estoque) dos grupos que o CQA usa.
async function lotesDoEstoque(): Promise<R[]> {
  const grupos = new Set(Object.values(GRUPOS_ESTOQUE).flat());
  const todos = await lerColecao("estoque_lotes");
  return todos.filter((l) => grupos.has(txt(l.grupo).toUpperCase()) && l.statusGeral !== "Excluído")
    .map((l) => ({ id: l.id, produto: l.produto, lote: l.lote, fornecedor: l.fornecedor, validade: txt(l.validade).slice(0, 10), codigoID: l.codigoID, grupo: txt(l.grupo).toUpperCase(), unidade: l.unidade }));
}

// ID do registro do CQA (1, 2, 3… por formulário e ano). Cada número é reservado em mb_seq
// (chave colecao+id): dois registros ao mesmo tempo nunca pegam o mesmo.
async function reservarNumerosCqa(pedidos: { id: string; tipo: string; ano: number | null; numero: number }[]) {
  if (!pedidos.length) return new Set<string>();
  const agoraIso = new Date().toISOString();
  const linhas = pedidos.map((p) => ({ colecao: "mb_seq", id: `cqa-${p.tipo}-${p.ano}-${p.numero}`, registro: { cqa: p.id, tipo: p.tipo, ano: p.ano, numero: p.numero, em: agoraIso }, apagado: false, atualizado_em: agoraIso }));
  const { data, error } = await sb.from("ml_registros").upsert(linhas, { onConflict: "colecao,id", ignoreDuplicates: true }).select("id");
  if (error) throw error;
  return new Set((data || []).map((x: R) => txt(x.id)));
}
async function numerarCqa(todos: R[]) {
  const faltam = numerarFaltantes(todos) as { id: string; numero: number; ano: number | null }[];
  if (!faltam.length) return;
  const porId = new Map(todos.map((r) => [txt(r.id), r]));
  const ok = await reservarNumerosCqa(faltam.map((f) => ({ ...f, tipo: txt(porId.get(f.id)?.tipo) })));
  const novos: R[] = [];
  for (const f of faltam) {
    const r = porId.get(f.id);
    if (!r || !ok.has(`cqa-${r.tipo}-${f.ano}-${f.numero}`)) continue; // outro acesso numerou antes: fica para a próxima leitura
    r.numero = f.numero;
    novos.push({ colecao: "cqa_registros", id: txt(r.id), registro: r, apagado: false, atualizado_em: new Date().toISOString() });
  }
  if (novos.length) { const { error } = await sb.from("ml_registros").upsert(novos, { onConflict: "colecao,id" }); if (error) throw error; }
}

async function lerPapeis() {
  const r = await lerUm("mb_config", "papeis") ?? {};
  const l = (k: string) => Array.isArray(r[k]) ? (r[k] as string[]) : [];
  return { analistas: l("analistas"), aprovadores: l("aprovadores"), qualidade: l("qualidade") };
}

// Versões gravadas de um parâmetro + a v1 do catálogo quando não há nenhuma.
async function versoesDe(parametro: string): Promise<R[]> {
  const p = parametroPorId(parametro)!;
  const gravadas = await lerColecao("mb_versoes", (q) => (q as ReturnType<typeof sb.from>).eq("registro->>parametro", parametro));
  const v1 = { id: `${parametro}-v1`, parametro, ...versaoInicial(p) };
  const lista = gravadas.some((v) => v.numero === 1) ? gravadas : [v1, ...gravadas];
  return lista.sort((a, b) => Number(a.numero) - Number(b.numero));
}
// Versão vigente numa data: a aprovada mais recente com vigência até essa data.
function vigente(versoes: R[], data: string) {
  const ok = versoes.filter((v) => v.status !== "RASCUNHO" && txt(v.vigenciaDesde) <= data);
  return ok[ok.length - 1] ?? versoes.find((v) => v.status !== "RASCUNHO") ?? versoes[0];
}

// Campos que a tela manda num lançamento — o resto (resultado, status, analista…) é do servidor.
const DATA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const curto = (v: unknown, n = 300) => txt(v).slice(0, n);
function limparLeituras(v: unknown): R {
  if (!v || typeof v !== "object") return {};
  const s = JSON.stringify(v);
  return s.length > 5000 ? {} : JSON.parse(s);
}
function entradaDoLancamento(b: R): R {
  return {
    entradaId: curto(b.entradaId, 80), os: curto(b.os, 40), amostra: curto(b.amostra, 20), codigoAmostra: curto(b.codigoAmostra, 20),
    parametroFicha: curto(b.parametroFicha, 200),
    incubadoEm: DATA.test(txt(b.incubadoEm)) ? txt(b.incubadoEm) : "", lidoEm: DATA.test(txt(b.lidoEm)) ? txt(b.lidoEm) : "",
    leituras: limparLeituras(b.leituras), duplicata: b.duplicata === true, leiturasDuplicata: b.duplicata === true ? limparLeituras(b.leiturasDuplicata) : null,
    // segundo resultado (Termotolerantes e E. coli; S. e L. das acidófilas) e provas de confirmação
    leiturasExtras: limparLeituras(b.leiturasExtras),
    provas: Object.fromEntries(Object.entries((b.provas && typeof b.provas === "object" ? b.provas : {}) as R).slice(0, 30).map(([k, v]) => [curto(k, 40), curto(v, 40)]).filter(([k, v]) => k && v)),
    vidrarias: curto(b.vidrarias),
    branco: ["A", "P"].includes(txt(b.branco)) ? txt(b.branco) : "",
    controlePositivo: ["POSITIVO", "NEGATIVO"].includes(txt(b.controlePositivo)) ? txt(b.controlePositivo) : "",
    controleNegativo: ["POSITIVO", "NEGATIVO"].includes(txt(b.controleNegativo)) ? txt(b.controleNegativo) : "",
    cepas: curto(b.cepas), lotes: curto(b.lotes), equipamentos: Array.isArray(b.equipamentos) ? (b.equipamentos as unknown[]).map((x) => curto(x, 30)).filter(Boolean).slice(0, 30) : [],
    observacao: curto(b.observacao, 1000), justificativa: curto(b.justificativa, 1000),
  };
}
const CAMPOS_REVISAO = ["os", "amostra", "incubadoEm", "lidoEm", "leituras", "leiturasExtras", "provas", "duplicata", "leiturasDuplicata", "vidrarias", "branco", "controlePositivo", "controleNegativo", "cepas", "lotes", "equipamentos", "observacao", "justificativa", "resultado", "memoria", "varianteUsada"];
const igual = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ erro: "Use POST." }, 405);
  const cracha = await crachaDoPainel(req);
  if (!cracha) return json({ erro: "Sua sessão expirou. Entre de novo.", semSessao: true }, 401);
  try {
    const usuario = txt(cracha.sub);
    const direcao = txt(cracha.papel) === "direcao";
    const { data: conta, error: erroConta } = await sb.from("ml_contas").select("ativo,paginas_consulta,nome").eq("usuario", usuario).maybeSingle();
    if (erroConta) throw erroConta;
    if (conta && conta.ativo !== true) return json({ erro: "Esta conta foi desativada.", semSessao: true }, 401);
    const perms: string[] = Array.isArray(conta?.paginas_consulta) ? conta!.paginas_consulta : [];
    const matriz = perms.includes("__matriz_v1");
    const podeLer = direcao || !matriz || perms.includes("laboratorio") || perms.includes("laboratorio/microbiologia");
    if (!podeLer) return json({ erro: "Seu acesso não inclui a Microbiologia.", semPermissao: true }, 403);

    const papeis = await lerPapeis();
    const sou = {
      analista: direcao || papeis.analistas.includes(usuario),
      aprovador: direcao || papeis.aprovadores.includes(usuario),
      qualidade: direcao || papeis.qualidade.includes(usuario),
      direcao,
    };
    const body = await req.json().catch(() => ({}));
    const acao = txt(body.acao);
    const agora = new Date().toISOString();

    if (acao === "painel") {
      const ano = Number(body.ano) || anoAtual();
      const [lancs, entradas, cadernos] = await Promise.all([
        lerColecao("mb_lancamentos", (q) => (q as ReturnType<typeof sb.from>).eq("registro->>ano", String(ano))),
        lerColecao("lab_entradas"),
        lerColecao("mb_cadernos", (q) => (q as ReturnType<typeof sb.from>).eq("registro->>ano", String(ano))),
      ]);
      const resumo = resumoCadernos(CATALOGO, lancs);
      const verificacoes = lancs.filter((l) => l.verificacao).map((l) => ({ parametro: l.parametro, parecer: (l.verificacao as R).parecer, alerta: (l.verificacao as R).alerta }));
      const mostrarLancadas = body.mostrarLancadas === true;
      const fila = ano === anoAtual()
        ? filaAmostras(entradas, lancs.map((l) => ({ amostra: l.amostra, parametroFicha: l.parametroFicha, parametro: l.parametro })), { amostrasDe: amostrasDaEntrada, mostrarLancadas })
        : [];
      return json({ ok: true, ano, anoAtual: anoAtual(), sou, catalogo: CATALOGO, resumo, verificacoes, fila, cadernos, mostrarLancadas, somenteLeitura: ano < anoAtual() });
    }

    if (acao === "caderno") {
      const p = parametroPorId(txt(body.parametro));
      if (!p) return json({ erro: "Parâmetro desconhecido." }, 400);
      const ano = Number(body.ano) || anoAtual();
      const [versoes, lancs, caderno] = await Promise.all([
        versoesDe(p.id),
        lerColecao("mb_lancamentos", (q) => (q as ReturnType<typeof sb.from>).eq("registro->>parametro", p.id).eq("registro->>ano", String(ano))),
        lerUm("mb_cadernos", `${p.id}-${ano}`),
      ]);
      const versao = caderno?.versao ? versoes.find((v) => v.numero === caderno.versao) ?? vigente(versoes, `${ano}-01-01`) : vigente(versoes, ano === anoAtual() ? hojeBr() : `${ano}-12-31`);
      // Sugestões do formulário: o que este caderno já usou (lotes, cepas, equipamentos).
      const ultimos = [...lancs].sort((a, b) => txt(b.lancadoEm).localeCompare(txt(a.lancadoEm))).slice(0, 40);
      const uniq = (k: string) => [...new Set(ultimos.map((l) => txt(l[k])).filter(Boolean))].slice(0, 8);
      const { data: equips } = await sb.from("qualidade_equipamentos").select("codigo,nome,situacao,bloqueado").order("codigo");
      return json({
        ok: true, ano, sou, parametro: p, titulo: titulo(p, ano), versao, versoes, caderno,
        somenteLeitura: ano < anoAtual() || caderno?.status === "ENCERRADO",
        // Mais recente em cima (pelo ID da linha do caderno).
        lancamentos: lancs.sort((a, b) => (Number(b.numero) || 0) - (Number(a.numero) || 0) || txt(b.lidoEm).localeCompare(txt(a.lidoEm))),
        sugestoes: { lotes: uniq("lotes"), cepas: uniq("cepas") },
        lotesCqa: await lotesDoCqa(),
        equipamentos: (equips ?? []).filter((e: R) => e.bloqueado !== true).map((e: R) => ({ codigo: txt(e.codigo).toUpperCase(), nome: e.nome })),
      });
    }

    // Cadernos de verificação (precisão da duplicata, FM-LAB-029 / 030): uma linha por
    // lançamento com duplicata no ano, como as abas VERIFICAÇÃO das planilhas.
    if (acao === "verificacoes") {
      const ano = Number(body.ano) || anoAtual();
      const lancs = await lerColecao("mb_lancamentos", (q) => (q as ReturnType<typeof sb.from>).eq("registro->>ano", String(ano)));
      const doSistema = lancs.filter((l) => l.verificacao).map((l) => linhaVerificacao(l, parametroPorId(txt(l.parametro)))).filter((r) => r.tipo);
      // 2026 veio das abas VERIFICAÇÃO das planilhas (importadas uma vez, já com RLog e parecer da planilha)
      const importadas = ano === 2026 ? await lerColecao("mb_verificacoes_2026") : [];
      const linhas = [...doSistema, ...importadas].sort((a, b) => txt(b.data).localeCompare(txt(a.data)));
      return json({ ok: true, ano, linhas });
    }

    if (acao === "lancar" || acao === "corrigir") {
      const p = parametroPorId(txt(body.parametro));
      if (!p) return json({ erro: "Parâmetro desconhecido." }, 400);
      const ano = Number(body.ano);
      if (!ano) return json({ erro: "Informe o ano do caderno." }, 400);
      const caderno = await lerUm("mb_cadernos", `${p.id}-${ano}`);
      if (ano < anoAtual() || caderno?.status === "ENCERRADO") return json({ erro: `O caderno ${ano} está encerrado (somente leitura).` }, 409);
      if (ano > anoAtual()) return json({ erro: `O caderno ${ano} ainda não começou.` }, 409);
      const l = entradaDoLancamento((body.lancamento ?? {}) as R);
      let antes: R | null = null;
      if (acao === "corrigir") {
        antes = await lerUm("mb_lancamentos", txt(body.id));
        if (!antes || antes.parametro !== p.id || Number(antes.ano) !== ano) return json({ erro: "Lançamento não encontrado." }, 404);
        const motivo = txt(body.motivo);
        if (motivo.length < MIN_JUSTIFICATIVA) return json({ erro: "Escreva o motivo da correção (pelo menos 10 letras)." }, 400);
        const dono = antes.analista === usuario;
        if (!(sou.aprovador || (dono && antes.status !== "APROVADO"))) return json({ erro: "Só o aprovador corrige lançamento aprovado ou de outra pessoa.", semPermissao: true }, 403);
      } else if (!sou.analista && !sou.aprovador) {
        return json({ erro: "Seu usuário não está como analista da Microbiologia. Peça à direção (Cadernos › Papéis).", semPermissao: true }, 403);
      }

      // A amostra precisa existir nas Entradas de amostras, na OS informada.
      const entrada = l.entradaId ? await lerUm("lab_entradas", txt(l.entradaId)) : null;
      const daEntrada = entrada && txt(entrada.os).toUpperCase() === txt(l.os).toUpperCase() ? amostrasDaEntrada(entrada).find((a: R) => a.numero === l.amostra) : null;
      if (!daEntrada) return json({ erro: `A amostra ${l.amostra || "?"} não foi encontrada na OS ${l.os || "?"} das Entradas de amostras.` }, 400);
      if (entrada!.cancelada) return json({ erro: `A OS ${l.os} está cancelada nas Entradas de amostras.` }, 400);
      l.codigoAmostra = txt((daEntrada as R).codigo);

      let doCaderno: R[] = [];
      if (acao === "lancar") {
        doCaderno = await lerColecao("mb_lancamentos", (q) => (q as ReturnType<typeof sb.from>).eq("registro->>parametro", p.id).eq("registro->>ano", String(ano)));
        const repetido = doCaderno.filter((x) => txt(x.amostra) === txt(l.amostra));
        if (repetido.length) return json({ erro: `A amostra ${l.amostra} já foi lançada neste caderno. Para mudar, use "Corrigir" no lançamento existente.` }, 409);
      }

      // Versão do parâmetro: a do lançamento original (correção) ou a vigente na data da incubação.
      const versoes = await versoesDe(p.id);
      const versao = antes ? versoes.find((v) => v.numero === antes!.versao) ?? vigente(versoes, txt(l.incubadoEm).slice(0, 10)) : (caderno?.versao ? versoes.find((v) => v.numero === caderno.versao) : null) ?? vigente(versoes, txt(l.incubadoEm).slice(0, 10) || hojeBr());
      const cfg = (versao as R).config as R;
      const itens = conferir(p, cfg, l, ano, { lotesCqa: await lotesDoCqa() });
      if (!podeLancar(itens, txt(l.justificativa))) {
        const erros = itens.filter((i: R) => i.nivel === "erro").map((i: R) => i.texto);
        return json({ erro: erros.length ? erros.join(" ") : "Há alerta na conferência: escreva a justificativa.", conferencia: itens }, 400);
      }
      const resultado = calcularTudo(p, cfg, l);
      const memoria = memoriaCalculoTudo(p, cfg, l as R);
      const varianteUsada = varianteDe(p, cfg)?.nome ?? "";
      const verificacao = duplicataDoLancamento(p, cfg, l);
      const temAlerta = itens.some((i: R) => i.nivel === "alerta");
      if (acao === "lancar") {
        const id = `mbl-${Date.now().toString(36)}${rnd()}`;
        const numero = await proximoNumero(p.id, ano, doCaderno);
        const reg: R = {
          id, numero, parametro: p.id, matriz: p.matriz, ano, versao: (versao as R).numero, ...l, resultado, memoria, varianteUsada, verificacao, conferencia: itens, temAlerta,
          status: "AGUARDANDO_APROVACAO", analista: usuario, analistaNome: conta?.nome ?? usuario, lancadoEm: agora, revisao: 0, revisoes: [],
        };
        await gravar("mb_lancamentos", reg);
        await auditar(usuario, "LANCOU", id, { parametro: p.id, numero, amostra: l.amostra, resultado: (resultado as R).texto, versao: reg.versao });
        return json({ ok: true, lancamento: reg });
      }
      // correção: guarda o valor anterior de cada campo que mudou, volta para aprovação
      // memoria e varianteUsada são recalculados aqui: comparados como texto opcional, para
      // correção de lançamento antigo (sem esses campos) não contar como mudança.
      const novos: R = { resultado, memoria, varianteUsada };
      const TEXTO_OPCIONAL = ["memoria", "varianteUsada"];
      const mudou = CAMPOS_REVISAO.filter((c) => (TEXTO_OPCIONAL.includes(c)
        ? !igualOpcional(antes![c] as string, novos[c] as string)
        : !igual(antes![c], c in novos ? novos[c] : (l as R)[c])));
      if (!mudou.length) return json({ erro: "Nada mudou neste lançamento." }, 400);
      const snapshot = Object.fromEntries(mudou.map((c) => [c, antes![c] ?? null]));
      const reg: R = {
        ...antes!, ...l, resultado, memoria, varianteUsada, verificacao, conferencia: itens, temAlerta, status: "AGUARDANDO_APROVACAO",
        aprovadoPor: null, aprovadoEm: null, parecerAprovacao: null,
        revisao: Number(antes!.revisao || 0) + 1,
        revisoes: [...((antes!.revisoes as unknown[]) || []), { em: agora, por: usuario, motivo: txt(body.motivo), antes: snapshot }],
        corrigidoPor: usuario, corrigidoEm: agora,
      };
      await gravar("mb_lancamentos", reg);
      for (const c of mudou) await auditar(usuario, "CORRIGIU", reg.id as string, { campo: c, antes: antes![c] ?? null, depois: c === "resultado" ? resultado : (l as R)[c], motivo: txt(body.motivo) });
      return json({ ok: true, lancamento: reg });
    }

    if (acao === "aprovar") {
      if (!sou.aprovador) return json({ erro: "Só quem é aprovador da Microbiologia aprova.", semPermissao: true }, 403);
      const reg = await lerUm("mb_lancamentos", txt(body.id));
      if (!reg) return json({ erro: "Lançamento não encontrado." }, 404);
      if (reg.status === "APROVADO") return json({ erro: "Este lançamento já está aprovado." }, 409);
      if (reg.analista === usuario && !direcao) return json({ erro: "Quem lançou não aprova o próprio resultado." }, 403);
      if (reg.corrigidoPor === usuario && !direcao) return json({ erro: "Quem corrigiu não aprova a própria correção: outro aprovador confere." }, 403);
      const parecer = txt(body.parecer);
      if (reg.temAlerta && parecer.length < MIN_JUSTIFICATIVA) return json({ erro: "Este lançamento tem alerta (branco, controle, duplicata ou resultado a conferir): escreva o parecer da aprovação." }, 400);
      const novo: R = { ...reg, status: "APROVADO", aprovadoPor: usuario, aprovadoPorNome: conta?.nome ?? usuario, aprovadoEm: agora, parecerAprovacao: parecer || null };
      // Duplicata inaceitável abre não conformidade na Qualidade (uma vez por lançamento).
      const v = reg.verificacao as R | null;
      if (v?.parecer === "INACEITÁVEL" && !reg.ncCodigo) {
        const p = parametroPorId(txt(reg.parametro))!;
        const { data: ult } = await sb.from("qualidade_nc").select("codigo").like("codigo", `NC ${anoAtual()}-%`);
        const max = Math.max(0, ...((ult ?? []) as { codigo: string }[]).map((x) => Number(x.codigo.split("-")[1]) || 0));
        const codigo = `NC ${anoAtual()}-${String(max + 1).padStart(2, "0")}`;
        const { error } = await sb.from("qualidade_nc").insert({
          codigo, titulo: `Duplicata inaceitável · ${titulo(p, Number(reg.ano))} · amostra ${reg.amostra}`,
          descricao: `Verificação de precisão da duplicata (FM-LAB-029/030): D1 ${v.d1}, D2 ${v.d2}${v.rlog !== undefined ? `, RLog ${v.rlog} (limite ${v.limite})` : ""}. Lançamento ${reg.id}.`,
          origem: "ROTINA", etapa: "ABERTA", trabalho_afetado: true, registrada_por: usuario, atualizado_por: usuario,
        });
        if (error) throw error;
        novo.ncCodigo = codigo;
      }
      await gravar("mb_lancamentos", novo);
      await auditar(usuario, "APROVOU", txt(reg.id), { parecer: parecer || null, nc: novo.ncCodigo ?? null });
      return json({ ok: true, lancamento: novo });
    }

    // Rastreabilidade (tela própria, fora do lançamento): tudo que foi lançado, corrigido,
    // aprovado e configurado num período. Só aprovador, Qualidade e direção.
    if (acao === "rastreabilidade") {
      if (!sou.aprovador && !sou.qualidade) return json({ erro: "A rastreabilidade é para aprovadores, Qualidade e direção.", semPermissao: true }, 403);
      const de = /^\d{4}-\d{2}-\d{2}$/.test(txt(body.de)) ? txt(body.de) : `${hojeBr().slice(0, 7)}-01`;
      const ate = /^\d{4}-\d{2}-\d{2}$/.test(txt(body.ate)) ? txt(body.ate) : hojeBr();
      // "em" é ISO em UTC; o dia de Brasília vai até 03:00 UTC do dia seguinte.
      const ini = new Date(`${de}T03:00:00Z`).toISOString();
      const fim = new Date(Date.parse(`${ate}T03:00:00Z`) + 864e5).toISOString();
      const eventos = await lerColecao("mb_auditoria", (q) => (q as ReturnType<typeof sb.from>).gte("registro->>em", ini).lt("registro->>em", fim));
      if (eventos.length > 5000) return json({ erro: "Período com eventos demais: escolha um intervalo menor." }, 400);
      const ids = [...new Set(eventos.map((e) => txt(e.alvo)).filter((x) => x.startsWith("mbl-")))];
      const lancs: Record<string, R> = {};
      for (let i = 0; i < ids.length; i += 200) {
        const { data, error } = await sb.from("ml_registros").select("id,registro").eq("colecao", "mb_lancamentos").in("id", ids.slice(i, i + 200));
        if (error) throw error;
        for (const l of data ?? []) lancs[l.id] = l.registro as R;
      }
      const { data: contas } = await sb.from("ml_contas").select("usuario,nome");
      const nome = Object.fromEntries((contas ?? []).map((c: R) => [c.usuario, c.nome]));
      const itens = eventos.map((e) => {
        const l = lancs[txt(e.alvo)];
        const p = parametroPorId(txt(l?.parametro ?? e.parametro));
        return {
          id: e.id, em: e.em, por: e.por, porNome: nome[txt(e.por)] ?? e.por, acao: e.acao, alvo: e.alvo,
          caderno: p ? titulo(p, Number(l?.ano ?? anoAtual())) : null, parametro: p?.id ?? null, matriz: p?.matriz ?? null,
          os: l?.os ?? null, amostra: l?.amostra ?? e.amostra ?? null,
          campo: e.campo ?? null, antes: e.antes ?? null, depois: e.depois ?? null, motivo: e.motivo ?? e.parecer ?? null,
          resultado: e.resultado ?? null, nc: e.nc ?? null, mudanca: e.mudanca ?? null,
        };
      }).sort((a, b) => txt(b.em).localeCompare(txt(a.em)));
      return json({ ok: true, de, ate, itens });
    }

    if (acao === "papeis" || acao === "papeisSalvar") {
      if (!direcao) return json({ erro: "Só a direção define os papéis da Microbiologia.", semPermissao: true }, 403);
      if (acao === "papeisSalvar") {
        const limpa = (v: unknown) => Array.isArray(v) ? [...new Set(v.map(txt).filter(Boolean))].slice(0, 100) : [];
        const reg = { id: "papeis", analistas: limpa(body.analistas), aprovadores: limpa(body.aprovadores), qualidade: limpa(body.qualidade), atualizadoPor: usuario, atualizadoEm: agora };
        await gravar("mb_config", reg);
        await auditar(usuario, "PAPEIS", "papeis", { depois: reg });
        return json({ ok: true, ...reg });
      }
      const { data: contas, error } = await sb.from("ml_contas").select("usuario,nome,papel,ativo").order("nome");
      if (error) throw error;
      return json({ ok: true, ...papeis, contas: (contas ?? []).filter((c: R) => c.ativo) });
    }

    // Cadastro dos parâmetros: catálogo + versão vigente e rascunho de cada um, com o que falta definir.
    if (acao === "parametros") {
      const [versoes, lancs] = await Promise.all([lerColecao("mb_versoes"), lerColecao("mb_lancamentos")]);
      const porParam = new Map<string, R[]>();
      for (const v of versoes) {
        const k = txt(v.parametro);
        porParam.set(k, [...(porParam.get(k) || []), v]);
      }
      const usados = new Map<string, number>();
      for (const l of lancs) usados.set(txt(l.parametro), (usados.get(txt(l.parametro)) || 0) + 1);
      const hoje = hojeBr();
      const itens = CATALOGO.map((p) => {
        const lista = [{ id: `${p.id}-v1`, parametro: p.id, ...versaoInicial(p) }, ...(porParam.get(p.id) || []).filter((v) => Number(v.numero) !== 1)]
          .sort((a, b) => Number(a.numero) - Number(b.numero));
        const gravadaV1 = (porParam.get(p.id) || []).find((v) => Number(v.numero) === 1);
        if (gravadaV1) lista[0] = gravadaV1;
        return {
          parametro: p, versoes: lista, vigente: vigente(lista, hoje), rascunho: lista.find((v) => v.status === "RASCUNHO") ?? null,
          lancamentos: usados.get(p.id) || 0,
        };
      });
      return json({ ok: true, sou, usuario, hoje, itens });
    }

    if (acao === "versaoSalvar" || acao === "versaoAprovar") {
      if (!sou.qualidade) return json({ erro: "Só a Qualidade (ou a direção) mexe nas versões dos parâmetros.", semPermissao: true }, 403);
      const p = parametroPorId(txt(body.parametro));
      if (!p) return json({ erro: "Parâmetro desconhecido." }, 400);
      const versoes = await versoesDe(p.id);
      if (acao === "versaoSalvar") {
        if (versoes.some((v) => v.status === "RASCUNHO")) return json({ erro: "Já existe uma versão em rascunho deste parâmetro: aprove ou ajuste aquela." }, 409);
        const vig = txt(body.vigenciaDesde);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(vig)) return json({ erro: "Informe a data de vigência." }, 400);
        const base = vigente(versoes, vig);
        // a Qualidade manda a configuração inteira da tela; o que vier fora do formato é recusado
        const bruta = { ...(base.config as R), ...((body.config ?? {}) as R) };
        const doc = curto(body.documento ?? base.documento, 80);
        const conf = conferirVersao(p, bruta, doc);
        if (conf.erros.length) return json({ erro: conf.erros.join(" "), erros: conf.erros }, 400);
        const config = conf.config;
        if (JSON.stringify(config).length > 200000) return json({ erro: "Configuração grande demais." }, 400);
        const numero = Math.max(...versoes.map((v) => Number(v.numero))) + 1;
        const reg = {
          id: `${p.id}-v${numero}`, parametro: p.id, numero, vigenciaDesde: vig, status: "RASCUNHO",
          documento: doc, config, aDefinir: conf.aDefinir,
          mudanca: curto(body.mudanca, 500), autor: usuario, criadoEm: agora,
        };
        // a v1 do catálogo passa a existir no banco para o histórico ficar completo
        if (!versoes.some((v) => v.criadoEm || v.numero !== 1)) await gravar("mb_versoes", { ...versoes[0], gravadaEm: agora });
        await gravar("mb_versoes", reg);
        await auditar(usuario, "VERSAO_CRIADA", reg.id, { parametro: p.id, mudanca: reg.mudanca });
        return json({ ok: true, versao: reg });
      }
      const v = versoes.find((x) => x.id === txt(body.id));
      if (!v || v.status !== "RASCUNHO") return json({ erro: "Versão em rascunho não encontrada." }, 404);
      if (v.autor === usuario && !direcao) return json({ erro: "Quem criou a versão não aprova a própria versão." }, 403);
      const reg = { ...v, status: "VIGENTE", aprovadoPor: usuario, aprovadoEm: agora };
      await gravar("mb_versoes", reg);
      await auditar(usuario, "VERSAO_APROVADA", txt(v.id), { parametro: p.id });
      return json({ ok: true, versao: reg });
    }

    /* ---------------- CQA ---------------- */
    if (acao === "cqaListar") {
      const [registros, estoque] = await Promise.all([lerColecao("cqa_registros"), lotesDoEstoque()]);
      await numerarCqa(registros); // registros antigos/importados ganham ID na primeira leitura
      registros.sort((a, b) => txt(b.criadoEm).localeCompare(txt(a.criadoEm)));
      // Formulários do CQA cadastrados na Lista Mestra (código, título, revisão vigente): prevalecem no cabeçalho.
      const { data: documentos } = await sb.from("qualidade_documentos").select("codigo,titulo,revisao,vigencia_inicio").ilike("codigo", "CQA%");
      return json({ ok: true, sou, usuario, hoje: hojeBr(), registros, estoque, documentos: documentos || [] });
    }

    if (acao === "cqaSalvar") {
      if (!(sou.analista || sou.aprovador || sou.qualidade)) return json({ erro: "Para registrar no CQA, a direção precisa marcar você como analista (Microbiologia › Papéis).", semPermissao: true }, 403);
      const tipo = txt(body.registro?.tipo);
      if (!tipoPorId(tipo)) return json({ erro: "Tipo de CQA desconhecido." }, 400);
      const dados = limparCqa(tipo, body.registro ?? {}) as R;
      const id = txt(body.id);
      const antes = id ? await lerUm("cqa_registros", id) : null;
      if (id && !antes) return json({ erro: "Registro do CQA não encontrado." }, 404);
      if (antes && antes.tipo !== tipo) return json({ erro: "Não dá para trocar o tipo de um registro do CQA." }, 400);
      const todos = await lerColecao("cqa_registros");
      // Lote interno: o que a pessoa escreveu, ou o próximo número do prefixo no ano.
      const prefixo = prefixoDo(dados);
      const ano = Number(txt(dados.preparadoEm || hojeBr()).slice(0, 4)) || anoAtual();
      if (!txt(dados.loteInterno) && prefixo) dados.loteInterno = antes?.loteInterno && prefixoDo(antes as R) === prefixo ? antes.loteInterno : proximoLote(todos, prefixo, ano);
      const erros = conferirCqa(dados);
      if (erros.length) return json({ erro: erros.join(" "), erros }, 400);
      const lote = normLote(dados.loteInterno);
      if (lote && todos.some((r) => r.id !== id && normLote(r.loteInterno) === lote)) return json({ erro: `Já existe um registro com o lote ${dados.loteInterno}.` }, 409);
      if (!antes) {
        if (lote) {
          const { error } = await sb.from("ml_registros").insert({ colecao: "cqa_lote", id: lote, registro: { id: lote, em: agora, por: usuario }, apagado: false, atualizado_em: agora });
          if (error) return json({ erro: `O lote ${dados.loteInterno} acabou de ser usado por outra pessoa. Abra de novo para pegar o próximo número.` }, 409);
        }
        const novoId = `cqa-${Date.now().toString(36)}${rnd()}`;
        const anoReg = anoDoCqa(dados) ?? anoAtual();
        let numero = Math.max(0, ...todos.filter((r) => r.tipo === tipo && anoDoCqa(r) === anoReg).map((r) => Number(r.numero) || 0)) + 1;
        for (let t = 0; t < 20; t++, numero++) if ((await reservarNumerosCqa([{ id: novoId, tipo, ano: anoReg, numero }])).size) break;
        const reg: R = { ...dados, id: novoId, numero, situacao: "AGUARDANDO", preparadoPor: usuario, preparadoPorNome: conta?.nome ?? usuario, criadoEm: agora, revisao: 0, revisoes: [] };
        await gravar("cqa_registros", reg);
        await auditar(usuario, "CQA_CRIOU", txt(reg.id), { tipo, numero, lote: reg.loteInterno ?? null, resumo: resumoCqa(reg), duplicadoDe: txt(body.duplicadoDe) || null });
        return json({ ok: true, registro: reg });
      }
      const conferido = antes.situacao === "CONFERIDO";
      const autor = antes.preparadoPor === usuario;
      if (conferido && !(sou.aprovador || sou.qualidade)) return json({ erro: "Registro já conferido: só quem confere (aprovador ou Qualidade) pode alterar.", semPermissao: true }, 403);
      if (!conferido && !autor && !(sou.aprovador || sou.qualidade)) return json({ erro: "Só quem registrou (ou quem confere) altera este registro.", semPermissao: true }, 403);
      const motivo = txt(body.motivo);
      if (conferido && motivo.length < 10) return json({ erro: "Explique o motivo da alteração (mínimo 10 letras): fica na trilha de auditoria." }, 400);
      if (lote && lote !== normLote(antes.loteInterno)) {
        const { error } = await sb.from("ml_registros").insert({ colecao: "cqa_lote", id: lote, registro: { id: lote, em: agora, por: usuario }, apagado: false, atualizado_em: agora });
        if (error) return json({ erro: `O lote ${dados.loteInterno} já está reservado.` }, 409);
      }
      const mudou = Object.keys(dados).filter((k) => JSON.stringify(antes[k] ?? "") !== JSON.stringify(dados[k] ?? ""));
      if (!mudou.length) return json({ erro: "Nada mudou neste registro." }, 400);
      const reg: R = {
        ...antes, ...dados,
        ...(conferido ? { situacao: "AGUARDANDO", conferidoPor: null, conferidoPorNome: null, conferidoEm: null } : {}),
        revisao: Number(antes.revisao || 0) + 1,
        revisoes: [...((antes.revisoes as unknown[]) || []), { em: agora, por: usuario, motivo: motivo || null, antes: Object.fromEntries(mudou.map((k) => [k, antes[k] ?? null])) }].slice(-50),
        alteradoPor: usuario, alteradoEm: agora,
      };
      await gravar("cqa_registros", reg);
      for (const k of mudou) await auditar(usuario, "CQA_ALTEROU", txt(reg.id), { tipo, lote: reg.loteInterno ?? null, campo: k, antes: antes[k] ?? null, depois: dados[k] ?? null, motivo: motivo || null });
      return json({ ok: true, registro: reg });
    }

    // Amostras analisadas com um lote do CQA: as da importação (planilhas 2026) + os lançamentos do sistema.
    if (acao === "cqaUso") {
      const reg = await lerUm("cqa_registros", txt(body.id));
      if (!reg) return json({ erro: "Registro do CQA não encontrado." }, 404);
      const [importado, lancs] = await Promise.all([lerUm("cqa_uso", txt(reg.id)), lerColecao("mb_lancamentos")]);
      const itens: R[] = ((importado?.amostras as R[]) || []).map((u) => ({ ...u, origem: "planilha" }));
      for (const l of lancs) {
        if (!lancamentoUsa(l, reg)) continue;
        const p = parametroPorId(txt(l.parametro));
        itens.push({ amostra: l.amostra, os: l.os, caderno: p ? titulo(p, Number(l.ano)) : l.parametro, data: txt(l.incubadoEm || l.lidoEm).slice(0, 10), origem: "sistema", numero: l.numero ?? null, resultado: (l.resultado as R)?.texto ?? null });
      }
      itens.sort((a, b) => txt(b.data).localeCompare(txt(a.data)));
      return json({ ok: true, id: reg.id, itens });
    }

    // Lotes do CQA usados numa amostra (busca pelo número da amostra).
    if (acao === "cqaBuscarAmostra") {
      const chave = chaveAmostra(body.amostra);
      if (!/\d/.test(chave)) return json({ erro: "Informe o número da amostra (ex.: 4426/2026)." }, 400);
      const [usos, regs, lancs] = await Promise.all([lerColecao("cqa_uso"), lerColecao("cqa_registros"), lerColecao("mb_lancamentos")]);
      const ids = new Set<string>();
      for (const u of usos) if (((u.amostras as R[]) || []).some((a) => chaveAmostra(a.amostra) === chave)) ids.add(txt(u.id));
      const daAmostra = lancs.filter((l) => chaveAmostra(l.amostra) === chave);
      for (const r of regs) if (daAmostra.some((l) => lancamentoUsa(l, r))) ids.add(txt(r.id));
      return json({ ok: true, amostra: chave, ids: [...ids] });
    }

    // Importação das planilhas do CQA de 2026 (arquivo gerado na migração). Só a direção.
    // Em partes; registro que já existe não é sobrescrito (insert que ignora repetidos).
    // Importação dos cadernos de 2026 (planilhas CA-MB). Só a direção.
    // O resultado gravado é o da planilha; a diferença com o cálculo do sistema vem em pendencias.
    // A OS sai das Entradas de amostras pelo número da amostra.
    // Vincula os lançamentos importados de 2026 às amostras das Entradas. Idempotente:
    // só toca lançamento sem entradaId e só preenche campo vazio.
    if (acao === "vincularImportados") {
      if (!direcao) return json({ erro: "Só a direção vincula os lançamentos importados.", semPermissao: true }, 403);
      const simular = body.simular === true;
      const [entradas, lancs, cadernos] = await Promise.all([
        lerColecao("lab_entradas"), lerColecao("mb_lancamentos"), lerColecao("mb_cadernos"),
      ]);
      // Caderno encerrado é somente leitura em todo o resto do módulo; aqui também.
      const encerrados = new Set(cadernos.filter((c) => txt(c.status) === "ENCERRADO").map((c) => `${txt(c.parametro)}-${txt(c.ano)}`));
      const indice = indiceAmostras(entradas, { amostrasDe: amostrasDaEntrada });
      const relatorio: R = { total: lancs.length, vinculados: 0, jaVinculados: 0, ambiguos: 0, semEntrada: 0, encerrados: 0,
        amostrasAmbiguas: [] as string[], amostrasSemEntrada: [] as string[] };
      const aGravar: R[] = [];
      const guarde = (lista: string[], v: string) => { if (v && lista.length < 100 && !lista.includes(v)) lista.push(v); };
      for (const l of lancs) {
        if (encerrados.has(`${txt(l.parametro)}-${txt(l.ano)}`)) { relatorio.encerrados = (relatorio.encerrados as number) + 1; continue; }
        const v = vinculoDoLancamento(l, indice) as R;
        if (v.acao === "vincular") { relatorio.vinculados = (relatorio.vinculados as number) + 1; aGravar.push({ id: txt(l.id), campos: v.campos as R }); }
        else if (v.acao === "jaVinculado") relatorio.jaVinculados = (relatorio.jaVinculados as number) + 1;
        else if (v.acao === "ambiguo") { relatorio.ambiguos = (relatorio.ambiguos as number) + 1; guarde(relatorio.amostrasAmbiguas as string[], txt(l.amostra)); }
        else { relatorio.semEntrada = (relatorio.semEntrada as number) + 1; guarde(relatorio.amostrasSemEntrada as string[], txt(l.amostra)); }
      }
      if (simular) return json({ ok: true, simulado: true, relatorio });
      // Grava em lotes, relendo cada lote imediatamente antes de escrever: outro analista
      // pode ter aprovado ou corrigido um lançamento depois da leitura lá de cima.
      let gravados = 0;
      try {
        for (let i = 0; i < aGravar.length; i += 200) {
          const lote = aGravar.slice(i, i + 200);
          const { data, error: erroLeitura } = await sb.from("ml_registros").select("id,registro")
            .eq("colecao", "mb_lancamentos").eq("apagado", false).in("id", lote.map((x) => txt(x.id)));
          if (erroLeitura) throw erroLeitura;
          const agora2 = new Date().toISOString();
          const linhas = (data ?? []).map((row: R) => {
            const atual = row.registro as R;
            const campos = lote.find((x) => txt(x.id) === txt(row.id))?.campos as R;
            // Confere de novo no registro fresco: se outro já vinculou, não mexe.
            if (!campos || atual.entradaId) return null;
            return { colecao: "mb_lancamentos", id: txt(row.id), registro: { ...atual, ...campos, vinculadoEm: agora2, vinculadoPor: usuario }, apagado: false, atualizado_em: agora2 };
          }).filter(Boolean);
          if (!linhas.length) continue;
          const { error } = await sb.from("ml_registros").upsert(linhas, { onConflict: "colecao,id" });
          if (error) throw error;
          gravados += linhas.length;
        }
      } catch (e) {
        relatorio.vinculados = gravados;
        relatorio.interrompido = true;
        await auditar(usuario, "VINCULOU_IMPORTADOS", "mb-vinculo-2026", relatorio);
        throw e;
      }
      relatorio.vinculados = gravados;
      await auditar(usuario, "VINCULOU_IMPORTADOS", "mb-vinculo-2026", relatorio);
      return json({ ok: true, relatorio });
    }

    if (acao === "mbImportar") {
      if (!direcao) return json({ erro: "Só a direção importa os cadernos de 2026.", semPermissao: true }, 403);
      const lancs = (Array.isArray(body.lancamentos) ? body.lancamentos : []).slice(0, 300).map((r: R) => limparLancamentoImportado(r)).filter(Boolean) as R[];
      const verifs = (Array.isArray(body.verificacoes) ? body.verificacoes : []).slice(0, 300).map((r: R) => limparVerificacaoImportada(r)).filter(Boolean) as R[];
      if (!lancs.length && !verifs.length) return json({ erro: "Nada válido para importar nesta parte do arquivo." }, 400);
      if (lancs.length) {
        // Mesmo índice da ação vincularImportados: número em duas entradas não é vinculado.
        const entradas = await lerColecao("lab_entradas");
        const indice = indiceAmostras(entradas, { amostrasDe: amostrasDaEntrada });
        for (const l of lancs) {
          const v = vinculoDoLancamento(l, indice) as R;
          if (v.acao === "vincular") Object.assign(l, v.campos as R);
        }
      }
      const linhas = [
        ...lancs.map((r) => ({ colecao: "mb_lancamentos", id: txt(r.id), registro: { ...r, lancadoEm: `${txt(r.lidoEm) || "2026-01-01T12:00"}:00.000Z`, importadoEm: agora, importadoPor: usuario }, apagado: false, atualizado_em: agora })),
        ...verifs.map((r) => ({ colecao: "mb_verificacoes_2026", id: txt(r.id), registro: { ...r, importadoEm: agora, importadoPor: usuario }, apagado: false, atualizado_em: agora })),
      ];
      const { error } = await sb.from("ml_registros").upsert(linhas, { onConflict: "colecao,id", ignoreDuplicates: true });
      if (error) throw error;
      await auditar(usuario, "MB_IMPORTOU", "mb-importacao-2026", { lancamentos: lancs.length, verificacoes: verifs.length });
      return json({ ok: true, lancamentos: lancs.length, verificacoes: verifs.length, comOs: lancs.filter((l) => l.os).length });
    }

    if (acao === "cqaImportar") {
      if (!direcao) return json({ erro: "Só a direção importa as planilhas do CQA.", semPermissao: true }, 403);
      const regs = (Array.isArray(body.registros) ? body.registros : []).slice(0, 200).map((r: R) => limparImportado(r)).filter(Boolean) as R[];
      const usos = (Array.isArray(body.usos) ? body.usos : []).slice(0, 200).map((u: R) => limparUso(u)).filter(Boolean) as R[];
      const linhas = [
        ...regs.map((r) => ({ colecao: "cqa_registros", id: txt(r.id), registro: { ...r, importadoEm: agora, importadoPor: usuario }, apagado: false, atualizado_em: agora })),
        ...usos.map((u) => ({ colecao: "cqa_uso", id: txt(u.id), registro: u, apagado: false, atualizado_em: agora })),
        ...regs.filter((r) => txt(r.loteInterno)).map((r) => ({ colecao: "cqa_lote", id: normLote(r.loteInterno), registro: { id: normLote(r.loteInterno), em: agora, por: "importacao" }, apagado: false, atualizado_em: agora })),
      ];
      if (!linhas.length) return json({ erro: "Nada válido para importar nesta parte do arquivo." }, 400);
      const { error } = await sb.from("ml_registros").upsert(linhas, { onConflict: "colecao,id", ignoreDuplicates: true });
      if (error) throw error;
      if (regs.length) await auditar(usuario, "CQA_IMPORTOU", "cqa-importacao", { registros: regs.length, usos: usos.length });
      return json({ ok: true, registros: regs.length, usos: usos.length });
    }

    if (acao === "cqaConferir") {
      if (!(sou.aprovador || sou.qualidade)) return json({ erro: "Só o aprovador ou a Qualidade confere o CQA.", semPermissao: true }, 403);
      const reg = await lerUm("cqa_registros", txt(body.id));
      if (!reg) return json({ erro: "Registro do CQA não encontrado." }, 404);
      if (reg.situacao === "CONFERIDO") return json({ erro: "Este registro já foi conferido." }, 409);
      if (!direcao && (reg.preparadoPor === usuario || reg.alteradoPor === usuario)) return json({ erro: "Quem preparou ou alterou o registro não confere o próprio registro." }, 403);
      const erros = conferirCqa(reg);
      if (erros.length) return json({ erro: erros.join(" "), erros }, 400);
      const novo = { ...reg, situacao: "CONFERIDO", conferidoPor: usuario, conferidoPorNome: conta?.nome ?? usuario, conferidoEm: agora };
      await gravar("cqa_registros", novo);
      await auditar(usuario, "CQA_CONFERIU", txt(reg.id), { tipo: reg.tipo, lote: reg.loteInterno ?? null, resumo: resumoCqa(reg) });
      return json({ ok: true, registro: novo });
    }

    if (acao === "abrirAno") {
      if (!sou.qualidade) return json({ erro: "Só a Qualidade (ou a direção) abre os cadernos do ano.", semPermissao: true }, 403);
      const ano = Number(body.ano);
      if (!ano || ano < anoAtual() || ano > anoAtual() + 1) return json({ erro: "Só dá para abrir os cadernos do ano atual ou do próximo." }, 400);
      const existentes = await lerColecao("mb_cadernos", (q) => (q as ReturnType<typeof sb.from>).eq("registro->>ano", String(ano)));
      const ja = new Set(existentes.map((c) => c.parametro));
      const criados: R[] = [], pendentes: string[] = [];
      for (const p of CATALOGO) {
        if (ja.has(p.id)) continue;
        const versoes = await versoesDe(p.id);
        const v = vigente(versoes, `${ano}-01-01`);
        if (versoes.some((x) => x.status === "RASCUNHO")) pendentes.push(p.id);
        const reg = { id: `${p.id}-${ano}`, parametro: p.id, matriz: p.matriz, ano, status: "ABERTO", versao: v.numero, abertoPor: usuario, abertoEm: agora };
        await gravar("mb_cadernos", reg);
        criados.push(reg);
      }
      await auditar(usuario, "ABRIU_ANO", String(ano), { criados: criados.length });
      return json({ ok: true, ano, criados: criados.length, jaExistiam: ja.size, comVersaoPendente: pendentes });
    }

    return json({ erro: "Ação desconhecida." }, 400);
  } catch (e) {
    console.error("ml-microbiologia", e);
    return json({ erro: e instanceof Error ? e.message : "Falha interna." }, 500);
  }
});
