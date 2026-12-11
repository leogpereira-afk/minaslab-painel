// LABORATÓRIO · FICHA DE COLETA (PDF do GerenciaLab) — regras puras, sem tela e sem rede.
//
// A recepção anexa a Ficha de Coleta da OS e a Nova entrada se preenche sozinha:
// OS, amostras (código AM inteiro), tipo de análise, recebimento e os PARÂMETROS
// de cada amostra — é deles que sai a fila "Amostras a analisar" da Microbiologia.
//
// O leitor é o mesmo do CRM (crm/src/lib/osPdfParse.ts), trazido para cá em JS:
// o pdf.js devolve cada texto com posição (página, x, y, largura, altura) e as
// linhas e colunas da ficha são remontadas pela posição. O número pequeno logo
// depois do nome do parâmetro (texto com altura < 6) é o índice do laboratório:
// 1, 2 e 3 = análise interna (MinasLab); 4, 5, 6 e 7 = externa (provedor).
//
// Datas saem como "AAAA-MM-DDTHH:MM" no horário de Brasília, o mesmo formato das
// Entradas de amostras (valor do <input type="datetime-local">).

const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const vazio = (s) => { const v = clean(s); return v === "-" ? "" : v; };
const SUP_H = 6; // texto menor que isso é o índice sobrescrito

export const INDICES_INTERNOS = [1, 2, 3];
export const INDICES_EXTERNOS = [4, 5, 6, 7];
export function analiseInterna(indice) {
  if (INDICES_INTERNOS.includes(indice)) return true;
  if (INDICES_EXTERNOS.includes(indice)) return false;
  return null;
}

// "10/12/2026 15:34" → "2026-12-10T15:34"; "10/12/2026" → "2026-12-10T00:00".
export function dataHoraBR(s) {
  const m = String(s ?? "").match(/(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
  return m ? `${m[3]}-${m[2]}-${m[1]}T${m[4] ?? "00"}:${m[5] ?? "00"}` : null;
}
const ehData = (s) => /^\d{2}\/\d{2}\/\d{4}(\s+\d{2}:\d{2})?$/.test(clean(s));

function linhas(itens) {
  const its = itens.filter((i) => String(i.str).trim()).map((i) => ({ ...i, str: String(i.str).replace(/[\uFB00-\uFB06]/g, (c) => c.normalize("NFKC")) }))
    .sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x);
  const out = [];
  for (const it of its) {
    if (it.h < SUP_H) continue; // índices sobrescritos são ligados depois, pela posição
    const l = out.find((o) => o.page === it.page && Math.abs(o.y - it.y) <= 2);
    if (l) l.items.push(it); else out.push({ page: it.page, y: it.y, items: [it], text: "" });
  }
  for (const l of out) { l.items.sort((a, b) => a.x - b.x); l.text = clean(l.items.map((i) => i.str).join(" ")); }
  return out;
}
function depoisDe(l, rotulo) {
  const i = l.items.findIndex((x) => clean(x.str).startsWith(rotulo));
  if (i < 0) return "";
  const proprio = clean(l.items[i].str).slice(rotulo.length).trim();
  if (proprio) return proprio;
  const prox = l.items[i + 1];
  return prox && !/:\s*$/.test(prox.str) ? clean(prox.str) : "";
}
// valores logo abaixo de uma linha de títulos, cada um no título mais próximo
function porColuna(titulos, valores) {
  const r = {};
  if (!valores) return r;
  for (const v of valores.items) {
    const t = titulos.items.reduce((a, b) => (Math.abs(b.x + b.w / 2 - (v.x + v.w / 2)) < Math.abs(a.x + a.w / 2 - (v.x + v.w / 2)) ? b : a));
    const k = clean(t.str).replace(/:$/, "");
    r[k] = clean(`${r[k] ?? ""} ${v.str}`);
  }
  return r;
}

const ehReferencia = (s) => /^AM\d+\/\d{4}$/.test(clean(s));

export function parseFichaColeta(itens) {
  const avisos = [];
  const todas = linhas(itens);
  const todo = todas.map((l) => l.text).join("\n");
  // cabeçalho (título, OS, contrato, página) e rodapé se repetem em toda página
  const filtradas = todas.filter((l) => l.y < 540 && l.y > 30 && !/^(Página|Pagina):?\s*\d/.test(l.text) && !/^OS rev\./.test(l.text) && !/minaslab\.net|Imperatriz Leopoldina/i.test(l.text));
  // linha da amostra: células com texto em duas linhas (ex.: "Areia de" / "quadra") ficam em linhas vizinhas
  const ehLinhaAmostra = (l) => !!l.items[0] && ehReferencia(l.items[0].str);
  const absorvidas = new Set();
  for (const l of filtradas) {
    if (!ehLinhaAmostra(l)) continue;
    for (const v of filtradas) {
      if (v === l || absorvidas.has(v) || ehLinhaAmostra(v) || v.page !== l.page || Math.abs(v.y - l.y) > 7) continue;
      if (/^(Endereço|Parâmetros|Grupo|Responsável)/.test(v.text)) continue;
      l.items.push(...v.items); absorvidas.add(v);
    }
    // mesma coluna (x igual) em linhas diferentes vira uma célula só, de cima para baixo
    const cel = [];
    for (const it of [...l.items].sort((a, b) => a.x - b.x || b.y - a.y)) {
      const c = cel.find((c) => Math.abs(c.x - it.x) <= 2);
      if (c) c.str = `${c.str} ${it.str}`; else cel.push({ ...it });
    }
    l.items = cel;
    l.text = clean(cel.map((i) => i.str).join(" "));
  }
  const ls = filtradas.filter((l) => !absorvidas.has(l));
  const sup = itens.filter((i) => String(i.str).trim() && i.h < SUP_H);

  const os = {
    numeroOs: todo.match(/Ordem de servi[çc]o:\s*(OS\s?\d+\/\d{4})/i)?.[1]?.replace(/\s/g, "") ?? "",
    contrato: vazio(todo.match(/^Contrato:\s*(\S*)/m)?.[1]),
    coletor: "", coletaInicio: null, coletaFim: null,
    cliente: { razaoSocial: "", documento: "" },
    amostras: [], avisos,
  };

  const iCab = ls.findIndex((l) => l.text.includes("Responsável pela Coleta"));
  if (iCab >= 0) {
    const v = porColuna(ls[iCab], ls[iCab + 1]);
    os.coletor = vazio(v["Responsável pela Coleta"]);
    os.coletaInicio = dataHoraBR(v["Data da Coleta inicial"]);
    os.coletaFim = dataHoraBR(v["Data da Coleta final"]);
    if (!os.contrato) os.contrato = vazio(v["Contrato"]);
    if (!os.numeroOs) os.numeroOs = vazio(v["Ordem de serviço"]);
  }
  const iAm = ls.findIndex((l) => l.text === "Amostras");
  for (const l of iAm >= 0 ? ls.slice(0, iAm) : ls) {
    if (l.text.startsWith("Razão Social:") || l.text.startsWith("Nome:")) {
      os.cliente.razaoSocial = depoisDe(l, "Razão Social:") || depoisDe(l, "Nome:");
      os.cliente.documento = depoisDe(l, "CNPJ:") || depoisDe(l, "CPF:");
    }
  }

  // Amostras: "Grupo: X", títulos da tabela (às vezes em várias linhas; as colunas variam
  // por grupo), linha começando com AM..., depois Endereço / Parâmetros / Recebimento.
  let grupo = "";
  let colunas = [];
  let cabec = [];
  let atual = null;
  let fechada = true; // o bloco da amostra atual terminou (o que vier é título da próxima tabela)
  let emParametros = false;
  const linhasParam = [];
  const montaColunas = () => {
    if (!cabec.length) return;
    const ord = [...cabec].sort((a, b) => a.x - b.x);
    const grupos = [];
    for (const it of ord) {
      const g = grupos[grupos.length - 1];
      if (g && it.x - g[g.length - 1].x <= 18) g.push(it); else grupos.push([it]);
    }
    colunas = grupos.map((g) => ({ x: Math.min(...g.map((i) => i.x)), rotulo: clean([...g].sort((a, b) => b.y - a.y || a.x - b.x).map((i) => i.str).join(" ")) }));
    cabec = [];
  };
  const fechaParametros = () => {
    if (!atual || !linhasParam.length) { linhasParam.length = 0; return; }
    // junta o texto e marca o índice sobrescrito logo depois do parâmetro
    const partes = [];
    for (const l of linhasParam) for (const it of l.items) partes.push({ x: it.x, y: l.y, page: l.page, s: it.str });
    for (const s of sup) {
      const l = linhasParam.filter((l) => l.page === s.page && s.y >= l.y - 2 && s.y <= l.y + 8).sort((a, b) => a.y - b.y)[0];
      if (l) partes.push({ x: s.x, y: l.y, page: s.page, s: `⁽${String(s.str).trim()}⁾` });
    }
    partes.sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x);
    const txt = clean(partes.map((p) => p.s).join(" ").replace(/^Parâmetros:\s*/, "")).replace(/\s*⁽/g, "⁽");
    // vírgula decimal (7,00 · 25,0 ºC) não separa parâmetros
    atual.parametros = txt.replace(/(\d),(\d)/g, "$1§$2").split(/\s*[,;]\s*(?![^()]*\))/).map((p) => p.replace(/§/g, ",").trim()).filter(Boolean).map((p) => {
      const m = p.match(/^(.*?)⁽(\d+)⁾\s*$/);
      const nome = clean((m ? m[1] : p).replace(/⁽\d+⁾/g, ""));
      const indice = m ? Number(m[2]) : null;
      return { nome, indice, interno: analiseInterna(indice) };
    });
    linhasParam.length = 0;
  };
  const xDescricao = () => colunas.find((c) => /^Descri/.test(c.rotulo))?.x ?? null;
  const temMatriz = () => colunas.some((c) => /^Matriz/.test(c.rotulo));
  const preDescricao = (it) => {
    if (!atual) return;
    const xd = xDescricao();
    if (temMatriz() && xd != null && it.x < xd - 25) atual.matriz = clean(`${atual.matriz} ${it.str}`);
    else atual.descricao = clean(`${atual.descricao} ${it.str}`);
  };

  for (const l of ls.slice(iAm >= 0 ? iAm + 1 : ls.length)) {
    const g = l.text.match(/^Grupo:\s*(.+)$/);
    if (g) { fechaParametros(); emParametros = false; fechada = true; cabec = []; grupo = clean(g[1]); continue; }
    if (/^Assinaturas/.test(l.text)) { fechaParametros(); emParametros = false; fechada = true; continue; }
    const ref = l.items[0] && ehReferencia(l.items[0].str) ? clean(l.items[0].str) : null;
    if (ref) {
      fechaParametros(); emParametros = false; montaColunas(); fechada = false;
      atual = { referencia: ref, grupo, matriz: "", descricao: "", dataColeta: null, endereco: "", parametros: [], recebidoPor: "", recebidoEm: null, temperatura: "" };
      os.amostras.push(atual);
      const resto = l.items.slice(1);
      const iData = resto.findIndex((i) => ehData(i.str));
      for (const it of iData >= 0 ? resto.slice(0, iData) : resto) preDescricao(it);
      if (iData >= 0) atual.dataColeta = dataHoraBR(resto[iData].str);
      continue;
    }
    if (l.text.startsWith("Endereço:") && atual && !fechada) { fechaParametros(); emParametros = false; atual.endereco = depoisDe(l, "Endereço:"); continue; }
    if (l.text.startsWith("Parâmetros:") && atual && !fechada) { emParametros = true; linhasParam.push(l); continue; }
    if (l.text.startsWith("Responsável pelo Recebimento") && atual) {
      fechaParametros(); emParametros = false; fechada = true;
      atual.recebidoPor = vazio(depoisDe(l, "Responsável pelo Recebimento:"));
      atual.recebidoEm = dataHoraBR(depoisDe(l, "Data de Recebimento:"));
      atual.temperatura = vazio(depoisDe(l, "Temperatura do Recebimento:"));
      continue;
    }
    if (emParametros) { linhasParam.push(l); continue; }
    if (fechada || !atual) { cabec.push(...l.items); continue; } // títulos da próxima tabela
    // continuação de matriz/descrição quebrada em duas linhas
    if (!atual.endereco) { const lim = colunas.find((c) => /^Data Coleta/.test(c.rotulo))?.x ?? 330; for (const it of l.items) if (it.x < lim - 5) preDescricao(it); }
  }
  fechaParametros();

  if (!os.numeroOs) avisos.push("Não achei o número da OS no PDF.");
  if (!os.amostras.length) avisos.push("Não achei amostras na ficha.");
  for (const a of os.amostras) if (a.parametros.some((p) => p.interno === null)) { avisos.push(`Amostra ${a.referencia}: há parâmetro sem índice de laboratório (interno/externo).`); break; }
  return os;
}

/* ------------------------------------------------------------ amostras
   Cada amostra é um item: número curto "4426/2026" (o que a equipe fala e
   digita) e o código inteiro do GerenciaLab "AM00004426/2026". */

const AMOSTRA = /^(?:AM)?0*(\d{1,8})(?:[/-](\d{4}))?$/i;
export function normalizarAmostra(texto, anoPadrao) {
  const m = clean(texto).toUpperCase().replace(/\s+/g, "").match(AMOSTRA);
  if (!m) return null;
  const ano = m[2] ? Number(m[2]) : anoPadrao ? Number(anoPadrao) : null;
  if (!ano || ano < 2000 || ano > 2100) return null;
  const n = String(Number(m[1]));
  return { numero: `${n}/${ano}`, codigo: `AM${n.padStart(8, "0")}/${ano}` };
}

// Campo antigo em texto livre ("5098/5099/5100-2026", "4426/2026", "5218/5219")
// → lista de números. O ano é o último bloco de 4 dígitos começando com 20; sem
// ele, vale o ano do recebimento (anoPadrao).
export function amostrasDoTexto(texto, anoPadrao) {
  const avisos = [];
  const s = clean(texto);
  if (!s) return { numeros: [], avisos };
  // "574/2026, 575/2026" ou "10/2025 · 4426/2026": cada amostra já traz o ano.
  const pares = [...s.matchAll(/(\d{1,8})\s*\/\s*(20\d\d)(?!\d)/g)];
  if (pares.length > 1 && s.replace(/(\d{1,8})\s*\/\s*(20\d\d)(?!\d)/g, "").replace(/[\s,;·.\-]+/g, "") === "") {
    const numeros = [];
    for (const m of pares) {
      const a = normalizarAmostra(`${m[1]}/${m[2]}`);
      if (!a) { avisos.push(`"${m[0]}" não parece número de amostra.`); continue; }
      if (numeros.includes(a.numero)) { avisos.push(`Amostra ${a.numero} repetida no texto.`); continue; }
      numeros.push(a.numero);
    }
    return { numeros, avisos };
  }
  const nums = s.match(/\d+/g) || [];
  let ano = null;
  if (nums.length > 1 && /^20\d\d$/.test(nums[nums.length - 1])) ano = Number(nums.pop());
  else if (anoPadrao) ano = Number(anoPadrao);
  if (!ano) { avisos.push(`Sem ano em "${s}".`); return { numeros: [], avisos }; }
  const numeros = [];
  for (const n of nums) {
    const a = normalizarAmostra(n, ano);
    if (!a) { avisos.push(`"${n}" não parece número de amostra.`); continue; }
    if (numeros.includes(a.numero)) { avisos.push(`Amostra ${a.numero} repetida no texto.`); continue; }
    numeros.push(a.numero);
  }
  return { numeros, avisos };
}

// Lista → texto do campo "Nº amostra(s)" (tabela, busca, planilha exportada):
// mesmo jeito que a equipe já escrevia, "5098/5099-2026".
export function textoDasAmostras(lista) {
  const ns = (lista || []).map((a) => a.numero).filter(Boolean);
  if (!ns.length) return "";
  if (ns.length === 1) return ns[0];
  const anos = [...new Set(ns.map((n) => n.split("/")[1]))];
  if (anos.length === 1) return `${ns.map((n) => n.split("/")[0]).join("/")}-${anos[0]}`;
  return ns.join(" · ");
}

// Junta amostras novas na lista sem duplicar. Quem já tinha parâmetros (veio
// da ficha) não perde nada se a mesma amostra for digitada de novo.
export function mesclarAmostras(lista, novas) {
  const r = (lista || []).map((a) => ({ ...a }));
  for (const n of novas || []) {
    const i = r.findIndex((a) => a.numero === n.numero);
    if (i < 0) { r.push({ parametros: [], ...n }); continue; }
    const a = r[i];
    r[i] = { ...n, ...a, parametros: a.parametros?.length ? a.parametros : n.parametros || [] };
  }
  return r;
}

/* ------------------------------------------------------------ ficha → entrada */

const semAcento = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
export function tipoDaMatriz(matriz) {
  const m = semAcento(matriz);
  if (/^AGUA/.test(m)) return "ÁGUA";
  if (/^ALIMENT/.test(m)) return "ALIMENTO";
  if (/^EFLUENTE/.test(m)) return "EFLUENTE";
  if (/^SOLO/.test(m)) return "SOLO";
  if (/^AR( |$)/.test(m)) return "AR";
  return null;
}

// "OS01926/2026" (GerenciaLab) → "OS001926/2026" (padrão do painel).
const osDoPainel = (os) => {
  const m = clean(os).toUpperCase().match(/^OS\s?0*(\d{1,6})\/(\d{4})$/);
  return m ? `OS${m[1].padStart(6, "0")}/${m[2]}` : clean(os);
};

// O que a ficha preenche na Nova entrada. Campos que a ficha não traz ficam de fora
// (quem chama mistura com o que já está no formulário).
export function paraEntrada(ficha, { arquivo = "" } = {}) {
  const amostrasLista = ficha.amostras.map((a) => {
    const n = normalizarAmostra(a.referencia);
    return {
      numero: n?.numero || a.referencia, codigo: n?.codigo || a.referencia,
      matriz: a.matriz || a.grupo, descricao: a.descricao, dataColeta: a.dataColeta,
      parametros: a.parametros,
    };
  });
  const recebidos = ficha.amostras.map((a) => a.recebidoEm).filter(Boolean).sort();
  const pessoas = [...new Set(ficha.amostras.map((a) => clean(a.recebidoPor).split(" ")[0].toUpperCase()).filter(Boolean))];
  const tipos = [...new Set(ficha.amostras.map((a) => tipoDaMatriz(a.matriz) || tipoDaMatriz(a.grupo)).filter(Boolean))];
  const temperaturas = [...new Set(ficha.amostras.map((a) => a.temperatura).filter(Boolean))];
  const r = {
    os: osDoPainel(ficha.numeroOs),
    amostrasLista,
    amostras: textoDasAmostras(amostrasLista),
    fichaColeta: {
      arquivo, contrato: ficha.contrato, coletor: ficha.coletor, coletaInicio: ficha.coletaInicio,
      cliente: ficha.cliente.razaoSocial, temperatura: temperaturas.join(" · "),
    },
  };
  if (recebidos[0]) r.recebidoEm = recebidos[0];
  if (pessoas.length) r.recebidoPor = pessoas;
  if (tipos.length) r.tipos = tipos;
  return r;
}
