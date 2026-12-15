// Textos de gente para os dados da Microbiologia: leituras, campos e ações da
// rastreabilidade. Usado no detalhe do lançamento e na tela de Rastreabilidade.

export const ROTULO_CAMPO = {
  os: "OS", amostra: "Amostra", incubadoEm: "Incubação", lidoEm: "Leitura", leituras: "Leituras", duplicata: "Duplicata", leiturasDuplicata: "Leituras da duplicata",
  branco: "Branco", controlePositivo: "Controle positivo", controleNegativo: "Controle negativo", cepas: "Cepas", lotes: "Lote do meio",
  equipamentos: "Equipamentos", observacao: "Observação", justificativa: "Justificativa", resultado: "Resultado",
  leiturasExtras: "Leituras do 2º resultado", provas: "Confirmação", vidrarias: "Vidrarias",
};
export const ACOES = {
  LANCOU: "Lançou", CORRIGIU: "Alterou", APROVOU: "Aprovou", PAPEIS: "Mudou os papéis",
  CQA_CRIOU: "Registrou no CQA", CQA_ALTEROU: "Alterou registro do CQA", CQA_CONFERIU: "Conferiu registro do CQA", CQA_IMPORTOU: "Importou as planilhas do CQA",
  VERSAO_CRIADA: "Criou versão do parâmetro", VERSAO_APROVADA: "Aprovou versão do parâmetro", ABRIU_ANO: "Abriu os cadernos do ano",
};

const POT = { 1: "10⁰", 0.1: "10⁻¹", 0.01: "10⁻²", 0.001: "10⁻³" };
// "Ausência (A)", "12 col. / 100 mL", "10⁰: 5 e 3 · 10⁻¹: 0 e 0", "tubos 5-5-2"…
export function textoLeituras(l) {
  if (!l || typeof l !== "object") return "—";
  if (l.resultado) return l.resultado === "P" ? "Presença (P)" : "Ausência (A)";
  if (Array.isArray(l.diluicoes) && l.diluicoes[0]?.placas) return l.diluicoes.map((d) => `${POT[d.fator] || `× ${d.fator}`}: ${(d.placas || []).join(" e ")}`).join(" · ") + (l.volume ? ` · ${l.volume} mL` : "");
  if (Array.isArray(l.diluicoes)) return l.diluicoes.map((d) => `${d.nome}: ${d.d1}/${d.d2}`).join(" · ");
  if (Array.isArray(l.series)) return `tubos ${l.series.join("-")}${l.diluicao && Number(l.diluicao) !== 10 ? ` · diluição inicial ${l.diluicao} mL` : ""}`;
  if ("tipicasPlaca" in l || "atipicasPlaca" in l) return `típicas ${l.tipicasPlaca ?? 0} (${l.tipicasPositivas ?? 0}/${l.tipicasTestadas ?? 0} coag.+) · atípicas ${l.atipicasPlaca ?? 0} (${l.atipicasPositivas ?? 0}/${l.atipicasTestadas ?? 0} coag.+)`;
  if ("colonias" in l) return `${l.colonias} col.${l.volume ? ` / ${l.volume} mL` : ""}${l.diluicao && Number(l.diluicao) !== 1 ? ` · diluição ${String(l.diluicao).replace(".", ",")}` : ""}${l.atipicasPresuntivas ? ` · atípicas ${l.atipicasConfirmadas}/${l.atipicasAConfirmar} de ${l.atipicasPresuntivas}` : ""}`;
  const meio = ["produtividade", "seletividade", "especificidade", "esterilidade"].filter((k) => k in l);
  if (meio.length) return meio.map((k) => `${k}: ${l[k]}`).join(" · ");
  return "—";
}
// "TSI: Positivo · Ureia: Negativo" a partir das provas gravadas.
export function textoProvas(provas, p) {
  const e = Object.entries(provas || {}).filter(([, v]) => v !== "" && v != null);
  if (!e.length) return "—";
  const def = Object.fromEntries((p?.provas || []).map((x) => [x.id, x]));
  return e.map(([k, v]) => {
    const d = def[k]; const op = d?.opcoes?.find(([c]) => c === v);
    return `${d?.rotulo || k}: ${op ? op[1] : v}`;
  }).join(" · ");
}
export const valorTexto = (v, campo) => (v === null || v === undefined || v === "" ? "—"
  : ["leituras", "leiturasDuplicata"].includes(campo) ? textoLeituras(v)
  : campo === "leiturasExtras" ? Object.entries(v).map(([k, x]) => `${k}: ${textoLeituras(x)}`).join(" · ") || "—"
  : campo === "provas" ? textoProvas(v)
    : Array.isArray(v) ? v.join(", ") || "—"
      : typeof v === "object" ? (v.texto ?? "—") : v === true ? "sim" : v === false ? "não" : String(v));
