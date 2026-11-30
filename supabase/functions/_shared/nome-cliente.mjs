// Nome do cliente nos Serviços gerados (30/11/2026). A planilha do GerenciaLab passou a trazer
// "Empresa - Contato (Empresa)"; o nome da empresa repetido entre parênteses sai. Parênteses com outra
// informação ficam. Comparação sem acento, caixa e pontuação. Usado em ml-financeiro-servicos-import.
const chave = (v) => String(v || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function limparNomeCliente(nome) {
  const s = String(nome ?? "").replace(/\s+/g, " ").trim();
  const m = s.match(/^(.*?)\s*\(([^()]*)\)$/);
  if (!m) return s;
  const antes = m[1].trim(), dentro = m[2];
  const empresa = antes.split(/\s+-\s+/)[0];
  return chave(dentro) && chave(dentro) === chave(empresa) ? antes : s;
}
