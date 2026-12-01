// Movimentações do RH (Ana, 01/12/2026): cada solicitação feita à contabilidade
// (férias, rescisão, troca de função…) vira um registro com etapas, e a mudança
// só chega à ficha na DATA EM QUE VALE, com um clique ("Aplicar").
// Spec: docs/superpowers/specs/2026-12-01-rh-movimentacoes-design.md
// Aqui moram só as regras (sem tela, sem banco): a casca (pages/RH.jsx) grava,
// a aba (components/rh/AbaMovimentacoes.jsx) mostra.
import { paraNumero } from "../format.js";

export const TIPOS_MOV = {
  ferias: { rotulo: "Férias" },
  rescisao: { rotulo: "Rescisão" },
  funcao: { rotulo: "Troca de função", campoFicha: "cargo" },
  setor: { rotulo: "Troca de setor", campoFicha: "setor" },
  salario: { rotulo: "Alteração de salário", campoFicha: "salario" },
  afastamento: { rotulo: "Afastamento" },
  outro: { rotulo: "Outro" },
};

export const ETAPAS_MOV = {
  solicitada: { rotulo: "Solicitada", final: false },
  para_assinar: { rotulo: "Para assinar", final: false },
  assinada: { rotulo: "Assinada", final: false },
  concluida: { rotulo: "Concluída", final: true },
  cancelada: { rotulo: "Cancelada", final: true },
};

const ehData = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
const txt = (v) => String(v ?? "").trim();
const br = (iso) => (ehData(iso) ? iso.split("-").reverse().join("/") : "");

/** Ficha muda só com clique, e só quando a data em que vale chegou. */
export function prontaParaAplicar(mov, hojeISO) {
  return mov?.etapa === "assinada" && !mov.aplicadaEm && ehData(mov.vale) && mov.vale <= hojeISO;
}

export function acoesDaEtapa(mov, hojeISO) {
  switch (mov?.etapa) {
    case "solicitada": return ["para_assinar", "editar", "cancelar"];
    case "para_assinar": return ["assinada", "editar", "cancelar"];
    case "assinada": return prontaParaAplicar(mov, hojeISO) ? ["aplicar", "cancelar"] : ["cancelar"];
    default: return [];
  }
}

const valorFicha = (campo, v) => (campo === "salario" ? (txt(v) === "" ? null : paraNumero(v)) : txt(v));
const novoValor = (mov) => {
  const campo = TIPOS_MOV[mov.tipo]?.campoFicha;
  return campo ? valorFicha(campo, mov.dados?.[campo]) : null;
};

/**
 * O que aplicar na ficha/férias/histórico ao concluir.
 * @returns {{acao:"ficha"|"desligar"|"ferias"|"ligarFerias"|"historico"|"nada"|"bloqueado", campo?:string,
 *   de?:any, atual?:any, para?:any, divergente:boolean, motivo?:string, feriasId?:string}}
 */
export function planoAplicacao(mov, pessoa, { ferias = [] } = {}) {
  const campo = TIPOS_MOV[mov.tipo]?.campoFicha;
  if (campo) {
    const para = novoValor(mov);
    const atual = valorFicha(campo, pessoa?.[campo]);
    const de = valorFicha(campo, mov.valorDe);
    if (atual === para) return { acao: "nada", campo, de, atual, para, divergente: false, motivo: "A ficha já estava com esse valor." };
    return { acao: "ficha", campo, de, atual, para, divergente: atual !== de };
  }
  if (mov.tipo === "rescisao") {
    if (pessoa?.ativo === false) return { acao: "nada", divergente: false, motivo: "A pessoa já estava desligada." };
    return { acao: "desligar", divergente: false };
  }
  if (mov.tipo === "ferias") {
    const { inicio, retorno } = mov.dados || {};
    const daPessoa = ferias.filter((f) => f.pessoaId === pessoa?.id && f.status !== "cancelada");
    const igual = daPessoa.find((f) => f.inicio === inicio && f.retorno === retorno);
    if (igual) return { acao: "ligarFerias", feriasId: igual.id, divergente: false };
    // Spec: a sobreposição é conferida ao criar E ao aplicar (alguém pode ter
    // lançado férias na aba Férias no meio do caminho).
    const choque = daPessoa.find((f) => f.inicio && f.retorno && f.inicio < retorno && inicio < f.retorno);
    if (choque) {
      return { acao: "bloqueado", divergente: false, motivo: `Já existem férias de ${br(choque.inicio)} a ${br(choque.retorno)} que se sobrepõem a este período. Ajuste na aba Férias ou edite a movimentação.` };
    }
    return { acao: "ferias", divergente: false };
  }
  return { acao: "historico", divergente: false };
}

/** Campos obrigatórios por tipo. Erro trava a gravação. */
export function validarMovimentacao(mov) {
  const achados = [];
  const erro = (texto) => achados.push({ nivel: "erro", texto });
  const d = mov?.dados || {};
  if (!txt(mov?.pessoaId)) erro("Escolha a pessoa.");
  if (!TIPOS_MOV[mov?.tipo]) erro("Escolha o tipo da movimentação.");
  if (!txt(mov?.vale)) erro("Informe a data em que a movimentação vale.");
  for (const [rot, data] of [["data em que vale", mov?.vale], ["início", d.inicio], ["retorno", d.retorno], ["data do desligamento", d.data]]) {
    const ano = String(data || "").split("-")[0];
    if (ano && ano.length !== 4) erro(`Confira o ano da ${rot}: ${ano}`);
  }
  switch (mov?.tipo) {
    case "funcao": if (!txt(d.cargo)) erro("Informe o novo cargo."); break;
    case "setor": if (!txt(d.setor)) erro("Informe o novo setor."); break;
    case "salario": if (!(paraNumero(d.salario) > 0)) erro("Informe o novo salário."); break;
    case "ferias":
      if (!txt(d.inicio) || !txt(d.retorno)) erro("Informe o início e o retorno das férias.");
      else if (d.retorno <= d.inicio) erro("O retorno precisa ser depois do início — é o dia em que a pessoa volta.");
      break;
    case "afastamento": if (!txt(d.inicio)) erro("Informe o início do afastamento."); break;
    case "outro": if (!txt(d.descricao)) erro("Descreva a movimentação."); break;
    default: break;
  }
  return achados;
}

/** Férias pedidas e ainda não concluídas, no formato da aba Férias, para conferir sobreposição. */
export function feriasComoRegistros(movs, pessoaId, ignorarId) {
  return (movs || [])
    .filter((m) => m.tipo === "ferias" && m.pessoaId === pessoaId && m.id !== ignorarId && !ETAPAS_MOV[m.etapa]?.final)
    .filter((m) => m.dados?.inicio && m.dados?.retorno)
    .map((m) => ({ id: `mov:${m.id}`, inicio: m.dados.inicio, retorno: m.dados.retorno, status: "marcada" }));
}

export function contagensMov(movs, hojeISO) {
  const mes = hojeISO.slice(0, 7);
  const lista = movs || [];
  return {
    paraAplicar: lista.filter((m) => prontaParaAplicar(m, hojeISO)).length,
    emAndamento: lista.filter((m) => ETAPAS_MOV[m.etapa] && !ETAPAS_MOV[m.etapa].final).length,
    paraAssinar: lista.filter((m) => m.etapa === "para_assinar").length,
    concluidasNoMes: lista.filter((m) => m.etapa === "concluida" && String(m.aplicadaEm || m.vale || "").slice(0, 7) === mes).length,
  };
}

export function textoDePara(mov) {
  const d = mov?.dados || {};
  if (mov?.tipo === "ferias" || mov?.tipo === "afastamento") {
    const ini = br(d.inicio);
    const fim = br(mov.tipo === "ferias" ? d.retorno : d.previsaoVolta);
    return ini && fim ? `${ini} a ${fim}` : ini ? `desde ${ini}` : "";
  }
  const campo = TIPOS_MOV[mov?.tipo]?.campoFicha;
  if (campo) {
    const fmt = (v) => (campo === "salario" && txt(v) ? `R$ ${paraNumero(v).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}` : txt(v));
    return `${fmt(mov.valorDe) ? `${fmt(mov.valorDe)} ` : ""}→ ${fmt(d[campo])}`;
  }
  if (mov?.tipo === "rescisao") return d.data ? `desligamento em ${br(d.data)}` : "";
  return txt(d.descricao);
}

/** Trava por id: o mesmo clique duas vezes (ou dois cliques antes da recarga) não grava duas vezes. */
export function criarTravaIds() {
  const ocupados = new Set();
  return {
    pegar(id) { if (ocupados.has(id)) return false; ocupados.add(id); return true; },
    soltar(id) { ocupados.delete(id); },
  };
}
