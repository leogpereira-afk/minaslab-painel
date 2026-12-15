// Porta de dados de Laboratório › Microbiologia (Cadernos): Edge Function ml-microbiologia.
// O servidor confere crachá, papel (analista, aprovador, qualidade) e RECALCULA o resultado.
import { API } from "../lib/api.js";
import { comCracha, mensagemDoStatus } from "../lib/sessao.js";
import { mensagemAmigavel } from "../lib/errosAmigaveis.js";

async function chamar(acao, corpo = {}) {
  const resp = await comCracha(`${API}/ml-microbiologia`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ acao, ...corpo }),
  });
  const body = await resp.json().catch(() => null);
  if (!resp.ok) throw new Error(body?.erro ? mensagemAmigavel(body.erro) : mensagemDoStatus(resp.status));
  return body;
}

export const lerPainel = (ano, mostrarLancadas = false) => chamar("painel", { ano, mostrarLancadas });
// Vincula os lançamentos importados de 2026 às amostras das Entradas (só direção).
export const vincularImportados = (simular = false) => chamar("vincularImportados", { simular });
export const lerCaderno = (parametro, ano) => chamar("caderno", { parametro, ano });
// Cadernos de verificação da duplicata (UFC, NMP, P/A, Endotoxina) do ano.
export const lerVerificacoes = (ano) => chamar("verificacoes", { ano }).then((r) => r.linhas || []);
export async function lancarResultado(parametro, ano, lancamento) {
  const r = await chamar("lancar", { parametro, ano, lancamento });
  if (!r?.lancamento?.id) throw new Error("O servidor não confirmou o lançamento. Recarregue e confira.");
  return r.lancamento;
}
export async function corrigirResultado(parametro, ano, id, lancamento, motivo) {
  const r = await chamar("corrigir", { parametro, ano, id, lancamento, motivo });
  if (!r?.lancamento?.id) throw new Error("O servidor não confirmou a correção. Recarregue e confira.");
  return r.lancamento;
}
export const aprovarLancamento = (id, parecer) => chamar("aprovar", { id, parecer }).then((r) => r.lancamento);
// Rastreabilidade: tudo que foi lançado, alterado e aprovado no período (de/ate "AAAA-MM-DD").
export const lerRastreabilidade = (de, ate) => chamar("rastreabilidade", { de, ate });
export const lerPapeis = () => chamar("papeis");
export const salvarPapeis = (analistas, aprovadores, qualidade) => chamar("papeisSalvar", { analistas, aprovadores, qualidade });
export const abrirAno = (ano) => chamar("abrirAno", { ano });

// CQA (Controle de Qualidade Analítica): registros e os lotes do estoque que eles usam.
export const lerCqa = () => chamar("cqaListar");
export async function salvarCqa(registro, id = "", motivo = "", duplicadoDe = "") {
  const r = await chamar("cqaSalvar", { registro, id, motivo, duplicadoDe });
  if (!r?.registro?.id) throw new Error("O servidor não confirmou o registro do CQA. Recarregue e confira.");
  return r.registro;
}
export async function conferirRegistroCqa(id) {
  const r = await chamar("cqaConferir", { id });
  if (!r?.registro?.id) throw new Error("O servidor não confirmou a conferência. Recarregue e confira.");
  return r.registro;
}
// Amostras analisadas com um lote do CQA, e os lotes usados numa amostra.
export const lerUsoCqa = (id) => chamar("cqaUso", { id }).then((r) => r.itens || []);
export const buscarAmostraCqa = (amostra) => chamar("cqaBuscarAmostra", { amostra });
// Importação das planilhas do CQA de 2026 (só a direção). Manda em partes pequenas.
export async function importarCqa(arquivo, aoProgresso = () => {}) {
  const { finais = [], usos = [] } = arquivo || {};
  if (!finais.length) throw new Error("Este arquivo não tem registros do CQA para importar.");
  const partes = [];
  for (let i = 0; i < finais.length; i += 100) partes.push({ registros: finais.slice(i, i + 100) });
  let atual = [], tamanho = 0;
  for (const u of usos) {
    const t = JSON.stringify(u).length;
    if (atual.length && (tamanho + t > 400000 || atual.length >= 150)) { partes.push({ usos: atual }); atual = []; tamanho = 0; }
    atual.push(u); tamanho += t;
  }
  if (atual.length) partes.push({ usos: atual });
  let feitos = 0;
  for (const p of partes) {
    await chamar("cqaImportar", p);
    feitos += 1;
    aoProgresso(feitos, partes.length);
  }
  return { registros: finais.length, usos: usos.length };
}

// Importação dos cadernos de 2026 (só a direção). Manda em partes; nada é sobrescrito.
export async function importarCadernos(arquivo, aoProgresso = () => {}) {
  const { lancamentos = [], verificacoes = [] } = arquivo || {};
  if (!lancamentos.length && !verificacoes.length) throw new Error("Este arquivo não tem lançamentos de caderno para importar.");
  const partes = [];
  for (let i = 0; i < lancamentos.length; i += 150) partes.push({ lancamentos: lancamentos.slice(i, i + 150) });
  for (let i = 0; i < verificacoes.length; i += 200) partes.push({ verificacoes: verificacoes.slice(i, i + 200) });
  let feitos = 0, comOs = 0;
  for (const p of partes) {
    const r = await chamar("mbImportar", p);
    comOs += r?.comOs || 0;
    aoProgresso(++feitos, partes.length);
  }
  return { lancamentos: lancamentos.length, verificacoes: verificacoes.length, comOs };
}

// Cadastro dos parâmetros: catálogo com a versão vigente, o rascunho e o que falta definir.
export const lerParametros = () => chamar("parametros");
// Versões dos parâmetros (Qualidade): rascunho e aprovação.
export async function salvarVersao(dados) {
  const r = await chamar("versaoSalvar", dados);
  if (!r?.versao?.id) throw new Error("O servidor não confirmou a versão. Recarregue e confira.");
  return r.versao;
}
export async function aprovarVersao(parametro, id) {
  const r = await chamar("versaoAprovar", { parametro, id });
  if (!r?.versao?.id) throw new Error("O servidor não confirmou a aprovação. Recarregue e confira.");
  return r.versao;
}
