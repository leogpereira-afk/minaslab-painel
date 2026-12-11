// Amostras do laboratório: número curto "4426/2026" (o que a equipe fala e digita)
// e o código inteiro do GerenciaLab "AM00004426/2026". Usado pela tela (Entradas,
// Microbiologia) e pelas Edge Functions — por isso mora em _shared, sem dependências.

const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();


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


// Amostras de uma entrada como lista. Entradas antigas (só texto) são lidas do
// texto, com o ano do recebimento quando o texto não traz o ano.
export function amostrasDaEntrada(e) {
  if (e?.amostrasLista?.length) return e.amostrasLista;
  const ano = /^\d{4}/.test(String(e?.recebidoEm || "")) ? Number(String(e.recebidoEm).slice(0, 4)) : undefined;
  return amostrasDoTexto(e?.amostras, ano).numeros.map((n) => ({ ...normalizarAmostra(n), parametros: [] }));
}
