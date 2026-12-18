// Entrada no Patrimônio a partir do Pedido de Compra (Léo, 18/12/2026).
// Máquina/equipamento comprado não vira lote de estoque: depois da inspeção (IR)
// vira bem do Patrimônio, um por unidade, com o valor do item ÷ quantidade (sem frete).
import { paraNumero } from "./format.js";

const txt = (v) => String(v ?? "").trim();

// Ficha do bem como o Patrimônio grava (mesma regra do cadastro manual).
export function dadosBem(f) {
  return {
    ...(f.codigo ? { codigo: f.codigo } : {}),
    setorSigla: f.setorSigla, nomeGenerico: txt(f.nomeGenerico), descricaoTecnica: txt(f.descricaoTecnica), nf: txt(f.nf),
    motivoSemNota: txt(f.motivoSemNota), areaLab: txt(f.areaLab), volume: txt(f.volume), dataFuncionamento: f.dataFuncionamento || "",
    reqCalibracao: f.reqCalibracao || "", reqQualificacao: f.reqQualificacao || "", reqManutencao: f.reqManutencao || "", reqSoftware: f.reqSoftware || "",
    periodicidadeCalibracaoMeses: f.reqCalibracao === "sim" && Number(f.periodicidadeCalibracaoMeses) > 0 ? Math.round(Number(f.periodicidadeCalibracaoMeses)) : "",
    listaOrigem: f.listaOrigem || "", setorOriginal: txt(f.setorOriginal), dataRecebimento: f.dataRecebimento || "",
    condicaoRecebimento: f.condicaoRecebimento || "", statusAprovacao: f.statusAprovacao || "", usoEquipamento: f.usoEquipamento || "",
    responsavel: txt(f.responsavel), dataAquisicao: f.dataAquisicao, valor: paraNumero(f.valor), situacao: f.situacao, observacao: txt(f.observacao),
    ...(f.origemPedido ? { origemPedido: f.origemPedido } : {}),
  };
}

// Quantas unidades (bens) o item representa. Equipamento é comprado por unidade.
export function unidadesDoItem(item) {
  const q = Math.round(Number(String(item?.quantidadeKits ?? 1).replace(",", ".")));
  return Number.isFinite(q) && q > 0 ? q : 1;
}

// Valor de UM bem: valor do item (total, sem frete/imposto) ÷ unidades, em centavos.
export function valorUnitarioBem(item) {
  const total = Number(String(item?.valor ?? 0).replace(",", "."));
  if (!Number.isFinite(total) || total <= 0) return 0;
  return Math.round((total / unidadesDoItem(item)) * 100) / 100;
}

const dia = (v) => (/^\d{4}-\d{2}-\d{2}/.test(String(v || "")) ? String(v).slice(0, 10) : "");

// Ficha já preenchida com o que o pedido e a inspeção sabem. O setor fica para quem dá a entrada.
export function bemDoPedido({ codigo, item = {}, ir = {}, base = {} }) {
  const parecer = String(ir.parecer || ir.statusQualidade || "").toUpperCase();
  const reprovado = parecer === "RUIM";
  const descricao = [item.especificacao, ir.fabricante && `Fabricante: ${ir.fabricante}`, ir.modelo && `Modelo: ${ir.modelo}`, (ir.numeroSerie || (ir.tipoItem === "EQUIPAMENTO" && ir.lote)) && `Série: ${ir.numeroSerie || ir.lote}`]
    .map(txt).filter(Boolean).join(" · ");
  const valor = valorUnitarioBem(item);
  const origem = [`Origem: ${codigo || item.pedidoCodigo || item.idPedido || ""} item ${String(item.itemNumero ?? "").padStart(2, "0")}`, ir.idIr || ir.id, item.fornecedor].map(txt).filter(Boolean).join(" · ");
  return {
    id: "", codigo: "", setorSigla: "", nomeGenerico: txt(item.produto).toUpperCase(), descricaoTecnica: descricao,
    nf: txt(ir.notaFiscal).toUpperCase(), motivoSemNota: "", areaLab: "", volume: "", dataFuncionamento: "",
    reqCalibracao: "", reqQualificacao: "", reqManutencao: "", reqSoftware: "", periodicidadeCalibracaoMeses: "",
    listaOrigem: "", setorOriginal: "", dataRecebimento: dia(ir.dataRecebimento), condicaoRecebimento: reprovado ? "nao_conforme" : "conforme",
    statusAprovacao: reprovado ? "reprovado" : "aprovado", usoEquipamento: "em_uso", responsavel: "",
    dataAquisicao: dia(item.dataPedido), valor: valor ? valor.toFixed(2).replace(".", ",") : "", situacao: "uso",
    observacao: origem, origemPedido: { pedido: txt(codigo || item.pedidoCodigo || item.idPedido), itemId: txt(item.id), ir: txt(ir.idIr || ir.id), produtoBaseId: txt(item.produtoId || base.id) },
  };
}

// Destino sugerido: o que ficou lembrado no produto base; senão, equipamento pela inspeção.
export function destinoSugerido({ base, ir }) {
  const d = String(base?.destinoEntrada || "").toUpperCase();
  if (d === "PATRIMONIO" || d === "ESTOQUE") return d;
  return String(ir?.tipoItem || "").toUpperCase() === "EQUIPAMENTO" ? "PATRIMONIO" : "ESTOQUE";
}
