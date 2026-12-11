// Textos de gente para os dados da Microbiologia: leituras, campos e ações da
// rastreabilidade. Usado no detalhe do lançamento e na tela de Rastreabilidade.

export const ROTULO_CAMPO = {
  os: "OS", amostra: "Amostra", incubadoEm: "Incubação", lidoEm: "Leitura", leituras: "Leituras", duplicata: "Duplicata", leiturasDuplicata: "Leituras da duplicata",
  branco: "Branco", controlePositivo: "Controle positivo", controleNegativo: "Controle negativo", cepas: "Cepas", lotes: "Lote do meio",
  equipamentos: "Equipamentos", observacao: "Observação", justificativa: "Justificativa", resultado: "Resultado",
};
export const ACOES = {
  LANCOU: "Lançou", CORRIGIU: "Alterou", APROVOU: "Aprovou", PAPEIS: "Mudou os papéis",
  VERSAO_CRIADA: "Criou versão do parâmetro", VERSAO_APROVADA: "Aprovou versão do parâmetro", ABRIU_ANO: "Abriu os cadernos do ano",
};

const POT = { 1: "10⁰", 0.1: "10⁻¹", 0.01: "10⁻²", 0.001: "10⁻³" };
// "Ausência (A)", "12 col. / 100 mL", "10⁰: 5 e 3 · 10⁻¹: 0 e 0", "tubos 5-5-2"…
export function textoLeituras(l) {
  if (!l || typeof l !== "object") return "—";
  if (l.resultado) return l.resultado === "P" ? "Presença (P)" : "Ausência (A)";
  if (Array.isArray(l.diluicoes) && l.diluicoes[0]?.placas) return l.diluicoes.map((d) => `${POT[d.fator] || `× ${d.fator}`}: ${(d.placas || []).join(" e ")}`).join(" · ") + (l.volume ? ` · ${l.volume} mL` : "");
  if (Array.isArray(l.diluicoes)) return l.diluicoes.map((d) => `${d.nome}: ${d.d1}/${d.d2}`).join(" · ");
  if (Array.isArray(l.series)) return `tubos ${l.series.join("-")}`;
  if ("colonias" in l) return `${l.colonias} col.${l.volume ? ` / ${l.volume} mL` : ""}`;
  const meio = ["produtividade", "seletividade", "especificidade", "esterilidade"].filter((k) => k in l);
  if (meio.length) return meio.map((k) => `${k}: ${l[k]}`).join(" · ");
  return "—";
}
export const valorTexto = (v, campo) => (v === null || v === undefined || v === "" ? "—"
  : ["leituras", "leiturasDuplicata"].includes(campo) ? textoLeituras(v)
    : Array.isArray(v) ? v.join(", ") || "—"
      : typeof v === "object" ? (v.texto ?? "—") : v === true ? "sim" : v === false ? "não" : String(v));
