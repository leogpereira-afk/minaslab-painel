// Km da casa da pessoa até a MinasLab, pelo Google Maps (Routes API, carro).
// Pedido de 01/12/2026: calcular o km da ajuda de custo pelo endereço da ficha
// e só SUGERIR na Folha (quem confirma é quem fecha a folha).

export const ENDERECO_MINASLAB = "Rua Imperatriz Leopoldina, 200, Montes Claros - MG, 39404-287, Brasil";

const limpo = (v) => String(v ?? "").replace(/\s+/g, " ").trim();

/** Endereço da ficha numa linha que o Google entende; "" se não der para achar a casa. */
export function enderecoDaFicha(ficha = {}) {
  const rua = limpo(ficha.endereco);
  if (!rua) return "";
  const bairro = limpo(ficha.bairro);
  const cidade = limpo(ficha.cidade) || "Montes Claros";
  const uf = limpo(ficha.uf) || "MG";
  const digitos = limpo(ficha.cep).replace(/\D/g, "");
  const cep = digitos.length === 8 ? `${digitos.slice(0, 5)}-${digitos.slice(5)}` : "";
  const temBairro = bairro && !rua.toLowerCase().includes(bairro.toLowerCase());
  return [rua, temBairro ? bairro : "", `${cidade} - ${uf}`, cep, "Brasil"].filter(Boolean).join(", ");
}

/** Metros da resposta do computeRoutes → km com 1 casa; null se não veio rota. */
export function kmDaRota(resposta) {
  const m = Number(resposta?.routes?.[0]?.distanceMeters);
  return Number.isFinite(m) && m > 0 ? Math.round(m / 100) / 10 : null;
}
