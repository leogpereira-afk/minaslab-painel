// A cópia do Omie (dados_omie) é ~3/4 do tamanho dos títulos, notas e movimentos, e as telas usam
// poucos campos dela. As listas mandam só estes (09/12/2026). O banco continua com a cópia inteira.
export const CAMPOS_OMIE_TELA = [
  'cOrigem', 'cDesCategoria', 'cCodCategoria', 'cObservacoes',
  'cRazCliente', 'cDesCliente', 'cNomeCliente', 'cRazaoSocial', 'cFavorecido', 'nCodCliente', 'cCPFCNPJCliente',
  'data_emissao',
];
export function omieLeve(d) {
  if (!d || typeof d !== 'object') return d ?? null;
  const out = {};
  for (const k of CAMPOS_OMIE_TELA) if (d[k] !== undefined && d[k] !== null && d[k] !== '') out[k] = d[k];
  return out;
}
export const listaLeve = (itens) => itens.map((x) => (x && 'dados_omie' in x ? { ...x, dados_omie: omieLeve(x.dados_omie) } : x));
