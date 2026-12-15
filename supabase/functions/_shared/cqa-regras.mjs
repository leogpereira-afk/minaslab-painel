// CQA da Microbiologia — Controle de Qualidade Analítica (pasta CQA - MICROBIOLOGIA).
// Regras puras, usadas pela tela e pela função ml-microbiologia (Deno).
//
// Cada tipo é um formulário do laboratório (CQA-LAB-001, 005, 006, 007, 008, 009, 040, 068).
// O formulário é descrito aqui uma vez (FORMULARIOS) e a tela o desenha; o servidor valida
// com as mesmas funções. A validade dos lotes substitui a FM-LAB-077.

// titulo, revisao e dataRevisao: como no cabeçalho das planilhas da pasta CQA (Lista Mestra prevalece quando cadastrada).
export const TIPOS = [
  { id: "MEIO", nome: "Preparo de meios e soluções", formulario: "CQA-LAB-008", curto: "Meios e soluções", titulo: "Controle de qualidade de preparo de meios de cultura para análise", revisao: "01", dataRevisao: "2024-12-29" },
  { id: "AGUA", nome: "Água purificada", formulario: "CQA-LAB-001", curto: "Água purificada", titulo: "Controle de água purificada e água de diluição", revisao: "01", dataRevisao: "2026-01-02" },
  { id: "CEPA", nome: "Cepas e padrões", formulario: "CQA-LAB-005", curto: "Cepas", titulo: "Controle de qualidade do preparo de material de referência - cepa", revisao: "00", dataRevisao: "2023-11-01" },
  { id: "CULTURA", nome: "Culturas de estoque e trabalho", formulario: "CQA-LAB-006", curto: "Culturas", titulo: "Controle de qualidade do preparo da cultura, estoque e trabalho", revisao: "00", dataRevisao: "2023-11-01" },
  { id: "MATERIAL", nome: "Liberação de materiais estéreis", formulario: "CQA-LAB-007", curto: "Materiais estéreis", titulo: "Controle de qualidade de liberação de lotes de meio de cultura/material", revisao: "00", dataRevisao: "2023-11-01" },
  { id: "ESTERILIZACAO", nome: "Esterilização de materiais", formulario: "CQA-LAB-009", curto: "Esterilização", titulo: "Esterilização de materiais", revisao: "00", dataRevisao: "2023-11-01" },
  { id: "DESPIRO", nome: "Despirogenização de vidrarias", formulario: "CQA-LAB-040", curto: "Despirogenização", titulo: "Controle e liberação de lote - despirogenização de vidraria", revisao: "00", dataRevisao: "2023-11-01" },
  { id: "KIT_LAL", nome: "Sensibilidade do kit de endotoxina", formulario: "CQA-LAB-068", curto: "Kit endotoxina", titulo: "Teste de sensibilidade do kit de endotoxina", revisao: "01", dataRevisao: "2024-12-29" },
];
// Cabeçalho do formulário impresso (padrão para dadosDoFormulario da Lista Mestra).
export const padraoFormulario = (tipo) => {
  const t = tipoPorId(tipo);
  return t ? { codigo: t.formulario, titulo: t.titulo.toUpperCase(), revisao: t.revisao, emissao: t.dataRevisao, extra: "Controle de Qualidade Analítica – CQA" } : null;
};
export const tipoPorId = (id) => TIPOS.find((t) => t.id === id) || null;

// Meios e soluções preparados (pastas do CQA-LAB-008, Lauryl em dupla e simples, água de diluição
// do CQA-LAB-001). prefixo = como o lote interno aparece no frasco ("MEI PCA 022/2026");
// estoque = palavras para achar o pó no estoque; dias = validade usual depois do preparo.
const M = (id, nome, prefixo, estoque, extra = {}) => ({ id, nome, prefixo, estoque, dias: 30, esterilizado: true, ...extra });
export const MEIOS = [
  M("pca", "Ágar PCA (Plate Count)", "MEI PCA", ["pca", "metodo padrao"]),
  M("vrbg", "Ágar VRBG", "MEI VRBG", ["vrbg", "violet red"]),
  M("xld", "Ágar XLD", "MEI XLD", ["xld"]),
  M("mfc", "Ágar M-FC", "MEI MFC", ["m-fc", "mfc", "fecal coliforms"]),
  M("endoles", "Ágar M-Endo LES", "MEI ENDOLES", ["endo"], { esterilizado: false }),
  M("enterococcus", "Ágar M-Enterococcus", "MEI ENTERO", ["enterococ"], { esterilizado: false }),
  M("ogye", "Ágar OGYE", "MEI OGYE", ["ogye"]),
  M("batata", "Ágar Batata", "MEI BATATA", ["batata"]),
  M("trypan", "Ágar Trypan Blue", "MEI TRYBLUE", ["trypan"], { dias: 14 }),
  M("nutriente", "Ágar Nutriente", "MEI NUTRI", ["nutrient"]),
  M("pseudomonas", "Ágar Pseudomonas", "MEI PSEUDO", ["pseudomonas"]),
  M("clostridium", "Ágar Clostridium (TSC)", "MEI CLOST", ["t.s.c", "tsc", "clostrid"]),
  M("bhi-agar", "Ágar BHI", "MEI BHIA", ["infuso cerebro", "bhi"]),
  M("tsa", "Ágar TSA", "MEI TSA", ["tsa", "triptona de soja", "tryptic soy"]),
  M("bhi-caldo", "Caldo BHI", "MEI BHIC", ["infuso cerebro", "bhi"]),
  M("ec", "Caldo EC", "MEI EC", ["caldo ec", " ec "]),
  M("rvs", "Caldo RVS", "MEI RVS", ["rvs", "rappaport"]),
  M("triptona", "Caldo Triptona", "MEI TRY", ["triptona"]),
  M("verde", "Caldo Verde Brilhante", "MEI CV", ["verde", "brilhant"]),
  M("lauryl-c", "Caldo Lauryl concentração dupla", "MEI LAU", ["lauryl", "lauril"]),
  M("lauryl-s", "Caldo Lauryl concentração simples", "MEILAUS", ["lauryl", "lauril"]),
  M("peptona", "Água peptonada 1% e 10%", "MEI PEPTONA", ["peptona"]),
  M("diluicao", "Água de diluição", "AD", ["fosfato", "magnesio", "magnésio"]),
];
export const meioPorId = (id) => MEIOS.find((m) => m.id === id) || null;

export const MATERIAIS = ["Placa estéril", "Frasco estéril", "Frasco estéril Falcon", "Saco estéril", "Hemocultura", "Alça calibrada estéril"];

// Grupos do estoque que cada campo procura.
export const GRUPOS_ESTOQUE = {
  reagente: ["MEIO DE CULTURA", "REAGENTE", "REAGENTES"],
  cepa: ["MRC", "MR"],
  kit: ["KIT"],
  material: ["MATERIAL"],
};

const C_NC = [["C", "Conforme"], ["NC", "Não conforme"]];
const NEG = [["NEGATIVO", "Negativo"], ["POSITIVO", "Positivo"]];
const POS = [["POSITIVO", "Positivo"], ["NEGATIVO", "Negativo"]];
const APROV = [["APROVADO", "Aprovado"], ["REPROVADO", "Reprovado"]];
const LIB = [["LIBERADO", "Liberado"], ["NAO_LIBERADO", "Não liberado"]];
const SIMNAO = [["SIM", "Sim"], ["NAO", "Não"]];

// t: texto | numero | data | datahora | hora | opcao | area | reagentes | itens | estoque | cqa | grade | meio | material | cepaCqa
// req: obrigatório para gravar. auto: preenchido pelo sistema (não editável).
export const FORMULARIOS = {
  MEIO: [
    { titulo: "Preparo", campos: [
      { k: "meio", r: "Meio / solução", t: "meio", req: true },
      { k: "loteInterno", r: "Lote interno", t: "lote" },
      { k: "preparadoEm", r: "Data do preparo", t: "data", req: true },
      { k: "volume", r: "Volume preparado", t: "texto", req: true, ph: "Ex.: 1000 mL" },
      { k: "reagentes", r: "Reagentes (puxados do estoque)", t: "reagentes", req: true, col: 2 },
      { k: "esterilizado", r: "Esterilizado", t: "opcao", op: SIMNAO, req: true },
      { k: "ph", r: "pH após autoclavação", t: "numero" },
      { k: "equipamento", r: "Equipamento (pHmetro)", t: "texto", def: "LAB042" },
      { k: "integridade", r: "Integridade física (aparência, pH, cor, consistência)", t: "opcao", op: C_NC, req: true },
      { k: "validade", r: "Validade do lote", t: "data", req: true },
    ] },
    { titulo: "Liberação do lote para uso", campos: [
      { k: "cepas", r: "Cepas padrão usadas", t: "texto", ph: "Ex.: E.coli MRCEL2-11 (+) / S.aureus MRCSA3-03 (−)", col: 2 },
      { k: "cultivoEm", r: "Data do cultivo", t: "data" },
      { k: "leituraEm", r: "Data da leitura", t: "data" },
      { k: "controleNegativo", r: "Controle negativo", t: "opcao", op: NEG },
      { k: "controlePositivo", r: "Controle positivo", t: "opcao", op: POS },
      { k: "condicao", r: "Condição do lote", t: "opcao", op: APROV, req: true },
      { k: "obs", r: "Observação", t: "texto", col: 2 },
    ] },
  ],
  AGUA: [
    { titulo: "Lote da água", campos: [
      { k: "loteInterno", r: "Lote da água", t: "lote" },
      { k: "preparadoEm", r: "Data", t: "data", req: true },
      { k: "validade", r: "Validade da água", t: "data", req: true },
    ] },
    { titulo: "Teste de esterilidade", campos: [
      { k: "lotePca", r: "Lote do ágar PCA", t: "cqa", tipoCqa: "MEIO", meio: "pca" },
      { k: "incubacaoEm", r: "Data da incubação", t: "data" },
      { k: "leituraEm", r: "Data da leitura", t: "data" },
      { k: "contagem", r: "Contagem total de bactérias (UFC/mL)", t: "numero", req: true },
    ] },
    { titulo: "Teste de pH e volume", campos: [
      { k: "loteFenolftaleina", r: "Lote da fenolftaleína", t: "texto" },
      { k: "ph", r: "Resultado do pH", t: "opcao", op: [["INCOLOR", "Incolor (conforme)"], ["AVERMELHADA", "Avermelhada"]], req: true },
      { k: "volumeFrasco", r: "Volume do frasco (mL)", t: "numero" },
      { k: "vidraria", r: "Vidraria de referência", t: "texto", ph: "PR003" },
      { k: "volumeMedido", r: "Volume medido (mL)", t: "numero" },
      { k: "condicao", r: "Água reagente", t: "opcao", op: APROV, req: true },
    ] },
  ],
  CEPA: [
    { titulo: "Cepa / material de referência", campos: [
      { k: "estoque", r: "Lote da cepa (do estoque)", t: "estoque", grupo: "cepa", col: 2 },
      { k: "especie", r: "Cepa", t: "texto", req: true, ph: "E. coli" },
      { k: "atcc", r: "ATCC / NCTC", t: "texto", ph: "25922/12241" },
      { k: "loteCepa", r: "Lote", t: "texto", req: true, ph: "MRCEL2-11" },
      { k: "fabricante", r: "Fabricante", t: "texto" },
      { k: "concentracao", r: "Concentração / passagem", t: "texto", ph: "2ª passagem" },
      { k: "validade", r: "Validade", t: "data", req: true },
    ] },
    { titulo: "Recebimento, conferência e armazenamento", campos: [
      { k: "embalagemOk", r: "ATCC correto e embalagem sem violação?", t: "opcao", op: SIMNAO, req: true },
      { k: "certificadoOk", r: "Possui certificado e está conforme?", t: "opcao", op: SIMNAO, req: true },
      { k: "geladeira", r: "Geladeira de armazenamento", t: "texto", ph: "LAB051" },
    ] },
    { titulo: "Isolamento e estoque em glicerol", campos: [
      { k: "meioIsolamento", r: "Meio não seletivo (lote)", t: "cqa", tipoCqa: "MEIO" },
      { k: "inoculacaoEm", r: "Inoculação", t: "datahora" },
      { k: "leituraEm", r: "Leitura", t: "datahora" },
      { k: "provas", r: "Provas bioquímicas", t: "opcao", op: C_NC, req: true },
      { k: "diluente", r: "Diluente (lote)", t: "cqa", tipoCqa: "MEIO", meio: "peptona" },
      { k: "loteGlicerol", r: "Lote do glicerol", t: "texto" },
      { k: "distribuicaoEm", r: "Distribuição em eppendorf", t: "datahora" },
      { k: "condicao", r: "Situação", t: "opcao", op: [["APROVADO", "Em uso"], ["REPROVADO", "Reprovada"], ["FORA_DE_USO", "Fora de uso"]], req: true },
      { k: "obs", r: "Observação", t: "texto", col: 2 },
    ] },
  ],
  CULTURA: [
    { titulo: "Reconstituição em meio sólido", campos: [
      { k: "cepa", r: "Cepa", t: "cepaCqa", req: true, col: 2 },
      { k: "meio", r: "Meio de cultura (lote)", t: "cqa", tipoCqa: "MEIO", req: true, col: 2 },
      { k: "loteInterno", r: "Lote do preparo", t: "lote" },
    ] },
    { titulo: "Cultura de estoque", campos: [
      { k: "estoqueInoculacao", r: "Inoculação", t: "datahora", req: true },
      { k: "estoqueLeitura", r: "Leitura", t: "datahora", req: true },
    ] },
    { titulo: "Cultura de trabalho", campos: [
      { k: "trabalhoInoculacao", r: "Inoculação", t: "datahora", req: true },
      { k: "trabalhoLeitura", r: "Leitura", t: "datahora", req: true },
      { k: "morfologia", r: "Cultura e morfologia", t: "opcao", op: C_NC, req: true },
      { k: "condicao", r: "Liberação da cepa", t: "opcao", op: LIB, req: true },
      { k: "validade", r: "Validade (mensal)", t: "data", req: true },
      { k: "obs", r: "Observação", t: "texto", col: 2 },
    ] },
  ],
  MATERIAL: [
    { titulo: "Material", campos: [
      { k: "material", r: "Material", t: "material", req: true },
      { k: "estoque", r: "Lote (do estoque)", t: "estoque", grupo: "material", col: 2 },
      { k: "loteFornecedor", r: "Lote do fornecedor", t: "texto", req: true },
      { k: "quantidade", r: "Nº de placas, tubos ou frascos testados", t: "numero", def: 1 },
      { k: "validade", r: "Validade", t: "data", req: true },
    ] },
    { titulo: "Avaliação da esterilidade", campos: [
      { k: "meioInoculacao", r: "Meio de inoculação (lote PCA)", t: "cqa", tipoCqa: "MEIO", meio: "pca" },
      { k: "incubacaoEm", r: "Incubação", t: "datahora", req: true },
      { k: "leituraEm", r: "Leitura", t: "datahora", req: true },
      { k: "temperatura", r: "Temperatura (°C)", t: "numero", def: 35 },
      { k: "tempo", r: "Tempo (h)", t: "numero", def: 48 },
      { k: "resultado", r: "Resultado", t: "opcao", op: [["SEM", "Sem crescimento"], ["COM", "Com crescimento"]], req: true },
      { k: "condicao", r: "Liberação", t: "opcao", op: LIB, req: true },
      { k: "obs", r: "Observação", t: "texto", col: 2 },
    ] },
  ],
  ESTERILIZACAO: [
    { titulo: "Esterilização", campos: [
      { k: "itens", r: "Materiais submetidos à esterilização", t: "itens", req: true, col: 2 },
      { k: "loteInterno", r: "Lote interno", t: "lote" },
      { k: "preparadoEm", r: "Data da esterilização", t: "data", req: true },
      { k: "validade", r: "Validade", t: "data", req: true },
      { k: "horaInicio", r: "Hora inicial", t: "hora" },
      { k: "horaFim", r: "Hora final", t: "hora" },
      { k: "temperatura", r: "Temperatura (°C)", t: "numero", def: 121 },
      { k: "pressao", r: "Pressão (kgf/cm²)", t: "texto", def: "1,03" },
    ] },
    { titulo: "Liberação do lote esterilizado", campos: [
      { k: "cultivoEm", r: "Data do cultivo", t: "data" },
      { k: "leituraEm", r: "Data da leitura", t: "data" },
      { k: "controleNegativo", r: "Controle negativo", t: "opcao", op: NEG, req: true },
      { k: "condicao", r: "Condição do lote", t: "opcao", op: APROV, req: true },
      { k: "obs", r: "Observação", t: "texto", col: 2 },
    ] },
  ],
  DESPIRO: [
    { titulo: "Despirogenização", campos: [
      { k: "quantidade", r: "Quantidade de vidrarias", t: "numero", req: true },
      { k: "loteInterno", r: "Lote interno", t: "lote" },
      { k: "preparadoEm", r: "Data", t: "data", req: true },
      { k: "validade", r: "Validade", t: "data", req: true },
      { k: "horaInicio", r: "Hora inicial", t: "hora" },
      { k: "horaFim", r: "Hora final", t: "hora" },
      { k: "temperatura", r: "Temperatura (°C)", t: "numero", def: 250 },
    ] },
    { titulo: "Controles (TT e TDL)", campos: [
      { k: "tt1", r: "TT1 (controle negativo)", t: "opcao", op: NEG, req: true },
      { k: "tdl1", r: "TDL1 (controle negativo)", t: "opcao", op: NEG, req: true },
      { k: "tt2", r: "TT2 (controle positivo)", t: "opcao", op: POS, req: true },
      { k: "tdl2", r: "TDL2 (controle positivo)", t: "opcao", op: POS, req: true },
      { k: "condicao", r: "Condição do lote", t: "opcao", op: APROV, req: true },
    ] },
  ],
  KIT_LAL: [
    { titulo: "Kit LAL", campos: [
      { k: "estoque", r: "Lote do kit (do estoque)", t: "estoque", grupo: "kit", col: 2 },
      { k: "loteKit", r: "Nº do lote do LAL", t: "texto", req: true },
      { k: "validade", r: "Validade do kit", t: "data", req: true },
      { k: "sensibilidade", r: "Sensibilidade rotulada λ (EU/mL)", t: "numero", def: 0.125 },
      { k: "preparadoEm", r: "Data do teste", t: "data", req: true },
      { k: "horaInicio", r: "Hora inicial", t: "hora" },
      { k: "horaFim", r: "Hora final", t: "hora" },
    ] },
    { titulo: "Diluições do padrão (4 ensaios)", campos: [{ k: "grade", r: "Resultado por diluição", t: "grade", req: true, col: 2 }] },
    { titulo: "Controles e liberação", campos: [
      { k: "controleNegativo", r: "Controle negativo (água ultrapura)", t: "opcao", op: NEG, req: true },
      { k: "controlePositivo", r: "Controle positivo (E. coli ATCC 25922)", t: "opcao", op: POS, req: true },
      { k: "condicao", r: "Condição do lote", t: "opcao", op: APROV, req: true },
      { k: "obs", r: "Observação", t: "texto", col: 2 },
    ] },
  ],
};
export const camposDo = (tipo) => (FORMULARIOS[tipo] || []).flatMap((s) => s.campos);

// Diluições do teste de sensibilidade (CQA-LAB-068): 2λ, λ, λ/2, λ/4.
export const GRADE_LAL = [["1/1", 1], ["1/2", 0.5], ["1/4", 0.25], ["1/8", 0.125]];

/* ---------------- lote interno ---------------- */
// Prefixo do lote interno: meio → o do meio; demais tipos têm o seu.
export function prefixoDo(reg) {
  if (reg.tipo === "MEIO") return meioPorId(reg.meio)?.prefixo || "MEI";
  // Culturas: cada cepa tem a sua sequência (CQ CET ECOLI 010/2026, CQ CET SAUREUS 010/2026).
  if (reg.tipo === "CULTURA") return reg.cepaNome ? `CQ CET ${siglaCepa(reg.cepaNome)}` : "CQ CET";
  return { AGUA: "AP", ESTERILIZACAO: "EST MA", DESPIRO: "DESP" }[reg.tipo] || null;
}
// "E.coli MRCEL2-11" → "ECOLI"; "B. subtillis MRCBS1-02" → "BSUBTILL".
export function siglaCepa(nome) {
  const palavras = String(nome || "").split(/\s+/).filter((w) => w && !/^MRC|\d/i.test(w));
  return palavras.join("").normalize("NFD").replace(/[^A-Za-z]/g, "").toUpperCase().slice(0, 8) || "CEPA";
}
export const formatarLote = (prefixo, n, ano) => `${prefixo} ${String(n).padStart(3, "0")}/${ano}`;
// Número de um lote já escrito ("MEI PCA 022/2026" → { prefixo, n: 22, ano: 2026 }).
export function lerLote(texto) {
  const m = /^(.*?)\s*(\d{1,4})\s*\/\s*(\d{4})\s*$/.exec(String(texto || "").trim());
  return m ? { prefixo: m[1].trim().toUpperCase(), n: Number(m[2]), ano: Number(m[3]) } : null;
}
// Próximo número do prefixo no ano, depois de tudo o que já existe.
export function proximoLote(registros, prefixo, ano) {
  let max = 0;
  for (const r of registros || []) {
    const l = lerLote(r.loteInterno);
    if (l && l.ano === Number(ano) && l.prefixo === String(prefixo).toUpperCase()) max = Math.max(max, l.n);
  }
  return formatarLote(prefixo, max + 1, ano);
}
export const normLote = (s) => String(s || "").toUpperCase().replace(/\s+/g, " ").trim();

/* ---------------- validade (FM-LAB-077) ---------------- */
// Mesma régua da planilha: 10 dias ou mais = apto ao uso; 1 a 9 = para vencer; 0 ou menos = vencido.
export function situacaoValidade(validade, hoje) {
  if (!/^\d{4}-\d{2}-\d{2}/.test(String(validade || ""))) return { chave: "sem", rotulo: "Sem validade", dias: null };
  const dias = Math.round((Date.parse(String(validade).slice(0, 10)) - Date.parse(String(hoje).slice(0, 10))) / 864e5);
  if (dias <= 0) return { chave: "vencido", rotulo: dias === 0 ? "Vence hoje" : "Vencido", dias };
  if (dias < 10) return { chave: "vencer", rotulo: "Para vencer", dias };
  return { chave: "apto", rotulo: "Apto ao uso", dias };
}
export const somarDias = (data, dias) => {
  const t = Date.parse(String(data || "").slice(0, 10));
  return Number.isFinite(t) ? new Date(t + dias * 864e5).toISOString().slice(0, 10) : "";
};

/* ---------------- conferência do formulário ---------------- */
const vazio = (v) => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
const APROVA = ["APROVADO", "LIBERADO"];

// Coerência entre o que foi visto e a aprovação. Devolve frases; qualquer uma impede aprovar.
export function incoerencias(reg) {
  const e = [];
  const aprova = APROVA.includes(reg.condicao);
  if (!aprova) return e;
  const negOk = (k) => !reg[k] || reg[k] === "NEGATIVO";
  const posOk = (k) => !reg[k] || reg[k] === "POSITIVO";
  if (!negOk("controleNegativo")) e.push("Controle negativo deu positivo.");
  if (!posOk("controlePositivo")) e.push("Controle positivo deu negativo.");
  if (reg.integridade === "NC") e.push("Integridade física não conforme.");
  if (reg.tipo === "AGUA") {
    if (Number(reg.contagem) > 0) e.push("A água teve crescimento no teste de esterilidade.");
    if (reg.ph === "AVERMELHADA") e.push("O pH da água ficou avermelhado.");
    if (perdaVolume(reg)) e.push("Perda de volume acima de 4%.");
  }
  if (reg.tipo === "CEPA" && (reg.embalagemOk === "NAO" || reg.certificadoOk === "NAO" || reg.provas === "NC")) e.push("Recebimento, certificado ou provas bioquímicas não conformes.");
  if (reg.tipo === "CULTURA" && reg.morfologia === "NC") e.push("Cultura e morfologia não conformes.");
  if (reg.tipo === "MATERIAL" && reg.resultado === "COM") e.push("O material teve crescimento no teste de esterilidade.");
  if (reg.tipo === "DESPIRO") {
    if (!negOk("tt1") || !negOk("tdl1")) e.push("Controle negativo (TT1/TDL1) deu positivo.");
    if (!posOk("tt2") || !posOk("tdl2")) e.push("Controle positivo (TT2/TDL2) deu negativo.");
  }
  if (reg.tipo === "KIT_LAL" && !sensibilidadeConfirmada(reg.grade)) e.push("A sensibilidade do kit não foi confirmada (λ precisa dar positivo nos 4 ensaios).");
  return e;
}
// Perda de volume > 4% (CQA-LAB-001).
export function perdaVolume(reg) {
  const a = Number(reg.volumeFrasco), b = Number(reg.volumeMedido);
  return a > 0 && Number.isFinite(b) && b > 0 && (a - b) / a > 0.04;
}
// Kit LAL: a diluição de λ (1/8 da tabela, 0,125 EU/mL) positiva nos 4 ensaios confirma a sensibilidade.
export function sensibilidadeConfirmada(grade) {
  const g = grade || {};
  return [0, 1, 2, 3].every((i) => g["1/8"]?.[i] === "P");
}

// Erros que impedem gravar: obrigatórios em branco, datas fora de ordem, aprovação incoerente.
export function conferirCqa(reg) {
  const erros = [];
  if (!tipoPorId(reg.tipo)) return ["Tipo de CQA desconhecido."];
  for (const c of camposDo(reg.tipo)) {
    if (!c.req) continue;
    const v = reg[c.k];
    if (c.t === "reagentes" ? !(v || []).some((x) => String(x?.produto || "").trim()) : c.t === "itens" ? !(v || []).some((x) => String(x?.material || "").trim()) : c.t === "grade" ? !v || !Object.keys(v).length : vazio(v)) erros.push(`Preencha: ${c.r}.`);
  }
  const ordem = [["cultivoEm", "leituraEm"], ["incubacaoEm", "leituraEm"], ["inoculacaoEm", "leituraEm"], ["estoqueInoculacao", "estoqueLeitura"], ["trabalhoInoculacao", "trabalhoLeitura"], ["preparadoEm", "validade"]];
  for (const [a, b] of ordem) if (reg[a] && reg[b] && String(reg[b]) < String(reg[a])) erros.push(`${rotulo(reg.tipo, b)} não pode ser antes de ${rotulo(reg.tipo, a).toLowerCase()}.`);
  if (reg.tipo === "MEIO" && !meioPorId(reg.meio)) erros.push("Escolha o meio ou a solução.");
  for (const r of reg.reagentes || []) if (r?.produto && r.validade && reg.preparadoEm && String(r.validade) < String(reg.preparadoEm)) erros.push(`O reagente ${r.produto} (lote ${r.lote || "?"}) estava vencido no dia do preparo.`);
  for (const f of incoerencias(reg)) erros.push(`${f} Marque o lote como reprovado / não liberado.`);
  return erros;
}
const rotulo = (tipo, k) => camposDo(tipo).find((c) => c.k === k)?.r || k;

export const SITUACAO = {
  AGUARDANDO: { rotulo: "Aguardando conferência", classe: "bg-amber-100 text-amber-900" },
  CONFERIDO: { rotulo: "Conferido", classe: "bg-emerald-100 text-emerald-900" },
};
export const aprovado = (reg) => APROVA.includes(reg?.condicao);

/* ---------------- lote do meio nos cadernos ---------------- */
// O campo "Lote do meio" do caderno pode trazer mais de um lote ("MEI PCA 022/2026 / MEI EC 018/2026").
export function lotesDoTexto(texto) {
  return String(texto || "").split(/\s*(?:[;,]|\s\/\s|\s\+\s)\s*/).map(normLote).filter(Boolean);
}
// Situação de cada lote citado no lançamento, na data da incubação.
// erro: reprovado ou vencido · alerta: ainda sem conferência · pendente: não está no CQA.
export function conferirLotesCqa(texto, lotesCqa, dataUso) {
  const mapa = new Map((lotesCqa || []).map((l) => [normLote(l.loteInterno), l]));
  return lotesDoTexto(texto).map((codigo) => {
    const l = mapa.get(codigo);
    if (!l) return { codigo, nivel: "pendente", texto: `Lote ${codigo} não está cadastrado no CQA.` };
    if (!aprovado(l)) return { codigo, nivel: "erro", texto: `Lote ${codigo} foi reprovado no CQA.` };
    if (l.validade && dataUso && String(l.validade) < String(dataUso).slice(0, 10)) return { codigo, nivel: "erro", texto: `Lote ${codigo} venceu em ${String(l.validade).split("-").reverse().join("/")}, antes do uso.` };
    if (l.situacao !== "CONFERIDO") return { codigo, nivel: "alerta", texto: `Lote ${codigo} ainda não foi conferido no CQA.` };
    return { codigo, nivel: "ok", texto: `Lote ${codigo} liberado no CQA` };
  });
}

/* ---------------- estoque ---------------- */
const sem = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
// Lotes do estoque para um campo: do grupo certo, mais perto de vencer primeiro (o que vence antes, sai antes).
// Com "termos" (palavras do meio), os que batem vêm primeiro.
export function lotesEstoque(lotes, grupo, { termos = [], hoje = "", busca = "" } = {}) {
  const grupos = GRUPOS_ESTOQUE[grupo] || [];
  const b = sem(busca);
  return (lotes || [])
    .filter((l) => grupos.includes(String(l.grupo || "").toUpperCase()))
    .filter((l) => !b || sem(`${l.produto} ${l.lote} ${l.codigoID} ${l.fornecedor}`).includes(b))
    .map((l) => ({ ...l, combina: termos.some((t) => sem(` ${l.produto} `).includes(sem(t))), vencido: !!(l.validade && hoje && String(l.validade) < String(hoje)) }))
    .sort((a, b2) => Number(b2.combina) - Number(a.combina) || Number(a.vencido) - Number(b2.vencido) || String(a.validade || "9999").localeCompare(String(b2.validade || "9999")));
}
// Linha de reagente a partir de um lote do estoque (como a planilha: reagente, validade, provedor, lote).
export const reagenteDoEstoque = (l) => ({ produto: l.produto || "", fornecedor: l.fornecedor || "", lote: l.lote || "", codigo: l.codigoID || "", validade: String(l.validade || "").slice(0, 10), estoqueId: l.id || "", quantidade: "" });

// Texto curto do registro para listas e seletores.
export function resumoCqa(reg) {
  const m = reg.tipo === "MEIO" ? meioPorId(reg.meio)?.nome : reg.tipo === "CEPA" ? reg.especie : reg.tipo === "MATERIAL" ? reg.material : reg.tipo === "CULTURA" ? reg.cepaNome : reg.tipo === "KIT_LAL" ? "Kit LAL" : tipoPorId(reg.tipo)?.curto;
  return [reg.loteInterno || reg.loteCepa || reg.loteFornecedor || reg.loteKit, m].filter(Boolean).join(" · ");
}

/* ---------------- limpeza do que chega do navegador ---------------- */
const corta = (v, n = 300) => String(v ?? "").trim().slice(0, n);
const soData = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? "").slice(0, 10)) ? String(v).slice(0, 10) : "");
const soDataHora = (v) => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(String(v ?? "")) ? String(v).slice(0, 16) : "");
const soHora = (v) => (/^\d{2}:\d{2}/.test(String(v ?? "")) ? String(v).slice(0, 5) : "");
const soNumero = (v) => {
  const s = String(v ?? "").trim().replace(",", ".");
  return s !== "" && Number.isFinite(Number(s)) ? Number(s) : "";
};
// Só os campos do formulário do tipo, cada um no formato certo. O resto é descartado.
export function limparCqa(tipo, b = {}) {
  const out = { tipo };
  for (const c of camposDo(tipo)) {
    const v = b[c.k];
    switch (c.t) {
      case "numero": out[c.k] = soNumero(v); break;
      case "data": out[c.k] = soData(v); break;
      case "datahora": out[c.k] = soDataHora(v); break;
      case "hora": out[c.k] = soHora(v); break;
      case "opcao": out[c.k] = (c.op || []).some(([x]) => x === v) ? v : ""; break;
      case "meio": out[c.k] = meioPorId(v) ? v : ""; break;
      case "material": out[c.k] = MATERIAIS.includes(v) ? v : ""; break;
      case "reagentes":
        out[c.k] = (Array.isArray(v) ? v : []).slice(0, 20).map((r) => ({
          produto: corta(r?.produto, 160), fornecedor: corta(r?.fornecedor, 120), lote: corta(r?.lote, 60), codigo: corta(r?.codigo, 30),
          validade: soData(r?.validade), estoqueId: corta(r?.estoqueId, 80), quantidade: corta(r?.quantidade, 40), origem: r?.origem === "CQA" ? "CQA" : "ESTOQUE",
        })).filter((r) => r.produto);
        break;
      case "itens":
        out[c.k] = (Array.isArray(v) ? v : []).slice(0, 30).map((r) => ({ quantidade: soNumero(r?.quantidade), material: corta(r?.material, 120) })).filter((r) => r.material);
        break;
      case "grade": {
        const g = {};
        for (const [k] of GRADE_LAL) g[k] = [0, 1, 2, 3].map((i) => (["P", "N"].includes(v?.[k]?.[i]) ? v[k][i] : ""));
        out[c.k] = g;
        break;
      }
      case "estoque": out[c.k] = corta(v, 80); break; // id do lote do estoque escolhido (rastreio)
      case "cepaCqa": out[c.k] = corta(v, 80); out.cepaNome = corta(b.cepaNome, 160); break;
      default: out[c.k] = corta(v, c.t === "lote" || c.t === "cqa" ? 60 : 300);
    }
  }
  return out;
}

/* ---------------- vínculo lote × amostras ---------------- */
// "00000019/2026", "19/2026" e "OS 19 / 2026" são a mesma amostra.
export function chaveAmostra(s) {
  const m = /(\d+)\s*\/\s*(\d{4})/.exec(String(s || ""));
  return m ? `${Number(m[1])}/${m[2]}` : String(s || "").trim().toUpperCase();
}
// O lançamento do caderno usou este registro do CQA? (lote do meio ou lote da cepa)
export function lancamentoUsa(lanc, reg) {
  const alvo = normLote(reg.loteInterno);
  if (alvo && lotesDoTexto(lanc?.lotes).includes(alvo)) return true;
  const cepa = String(reg.loteCepa || "").replace(/\s/g, "").toUpperCase();
  return !!cepa && String(lanc?.cepas || "").replace(/\s/g, "").toUpperCase().includes(cepa);
}

/* ---------------- importação das planilhas (2026) ---------------- */
// Registro vindo do arquivo de importação: só o formulário (limparCqa) + o que a importação
// precisa guardar para rastrear (arquivo, aba, lote como estava, pendências, quem assinou no papel).
export function limparImportado(r = {}) {
  if (!tipoPorId(r.tipo) || !/^cqa-imp-[0-9a-f]{12}$/.test(String(r.id || ""))) return null;
  const base = limparCqa(r.tipo, r);
  const lista = (v, n) => (Array.isArray(v) ? v.slice(0, n).map((x) => corta(x, 300)).filter(Boolean) : []);
  return {
    ...base, id: r.id, loteInterno: corta(r.loteInterno, 60), cepaNome: corta(r.cepaNome, 160) || undefined,
    situacao: r.situacao === "CONFERIDO" ? "CONFERIDO" : "AGUARDANDO",
    preparadoPor: "importacao", preparadoPorNome: corta(r.preparadoPorNome, 80) || "Planilha",
    conferidoPor: r.situacao === "CONFERIDO" ? "planilha" : null, conferidoPorNome: corta(r.conferidoPorNome, 80) || null,
    conferidoEm: /^\d{4}-\d{2}-\d{2}T/.test(String(r.conferidoEm || "")) ? String(r.conferidoEm).slice(0, 24) : null,
    criadoEm: /^\d{4}-\d{2}-\d{2}T/.test(String(r.criadoEm || "")) ? String(r.criadoEm).slice(0, 24) : null,
    origem: "IMPORTADO_PLANILHA", arquivo: corta(r.arquivo, 200), aba: corta(r.aba, 60), loteOriginal: corta(r.loteOriginal, 80) || null,
    obs: corta(r.obs, 600), pendencias: lista(r.pendencias, 20), revisao: 0, revisoes: [],
  };
}
export function limparUso(u = {}) {
  if (!/^cqa-imp-[0-9a-f]{12}$/.test(String(u.id || ""))) return null;
  const amostras = (Array.isArray(u.amostras) ? u.amostras : []).slice(0, 5000)
    .map((a) => ({ amostra: corta(a?.amostra, 40), caderno: corta(a?.caderno, 80), data: soData(a?.data) }))
    .filter((a) => a.amostra);
  return { id: u.id, amostras };
}

/* ---------------- ID do registro (1, 2, 3… por formulário e ano) ---------------- */
export const anoDoCqa = (r) => Number(String(r?.preparadoEm || r?.trabalhoLeitura || r?.leituraEm || r?.incubacaoEm || r?.criadoEm || "").slice(0, 4)) || null;
// Números para os registros que ainda não têm: em ordem de data e lote, depois do maior já usado
// no mesmo formulário e ano. Mesmo resultado sempre, para a mesma lista.
export function numerarFaltantes(registros) {
  const maior = new Map();
  for (const r of registros || []) {
    if (r.numero == null) continue;
    const k = `${r.tipo}|${anoDoCqa(r)}`;
    maior.set(k, Math.max(maior.get(k) || 0, Number(r.numero) || 0));
  }
  const faltam = (registros || []).filter((r) => r.numero == null)
    .sort((a, b) => String(a.preparadoEm || a.criadoEm || "").localeCompare(String(b.preparadoEm || b.criadoEm || "")) || String(a.loteInterno || "").localeCompare(String(b.loteInterno || ""), "pt-BR", { numeric: true }) || String(a.id).localeCompare(String(b.id)));
  return faltam.map((r) => {
    const k = `${r.tipo}|${anoDoCqa(r)}`;
    const n = (maior.get(k) || 0) + 1;
    maior.set(k, n);
    return { id: r.id, numero: n, ano: anoDoCqa(r) };
  });
}

/* ---------------- duplicar um registro ---------------- */
// O que o duplicado leva: a "receita" (meio, volume, reagentes, equipamento, cepas, materiais…).
// O que fica em branco: tudo o que é resultado ou data daquele lote, e o próprio lote.
const NAO_COPIA = new Set([
  "loteInterno", "validade", "preparadoEm", "cultivoEm", "leituraEm", "incubacaoEm", "inoculacaoEm", "distribuicaoEm",
  "estoqueInoculacao", "estoqueLeitura", "trabalhoInoculacao", "trabalhoLeitura", "horaInicio", "horaFim",
  "controleNegativo", "controlePositivo", "condicao", "integridade", "ph", "contagem", "resultado", "morfologia", "provas",
  "tt1", "tdl1", "tt2", "tdl2", "grade", "volumeMedido", "obs", "loteFornecedor", "loteKit", "loteCepa", "estoque",
]);
export function duplicarCqa(reg, hoje) {
  const novo = { tipo: reg.tipo };
  for (const c of camposDo(reg.tipo)) if (!NAO_COPIA.has(c.k) && reg[c.k] !== undefined) novo[c.k] = structuredClone(reg[c.k]);
  if (reg.cepaNome && novo.cepa) novo.cepaNome = reg.cepaNome;
  if (camposDo(reg.tipo).some((c) => c.k === "preparadoEm")) novo.preparadoEm = hoje;
  return novo;
}
