// Casar boleto do relatório C6 com o recebimento que já existe (09/12/2026).
// Antes: só código de barras ou NF + CPF/CNPJ exatos. Os títulos da planilha histórica têm o
// CNPJ sem o zero da frente (3032238000197) e o C6 manda com (03032238000197): não casava e a
// importação CRIAVA um recebimento novo, VENCIDO, ao lado do que já estava PAGO e conciliado.
// Agora: documento normalizado; depois documento + valor + vencimento; e, se a NF já existe na
// empresa para outro cliente, o boleto vai para revisão em vez de virar título novo.

const dig = (v) => String(v ?? '').replace(/\D/g, '');
export function docNormal(v) {
  const d = dig(v);
  if (!d) return '';
  if (d.length <= 11) return d.padStart(11, '0');
  return d.padStart(14, '0');
}
const centavos = (v) => Math.round(Number(v || 0) * 100);

export function indices(existentes) {
  const porBarra = new Map(), porNfDoc = new Map(), porNf = new Map(), porDocValorVenc = new Map();
  const add = (m, k, x) => m.set(k, [...(m.get(k) || []), x]);
  for (const x of existentes) {
    const b = dig(x.c6_codigo_barras); if (b) porBarra.set(b, x);
    const nf = String(x.numero_nf ?? '').trim(), d = docNormal(x.cnpj_cpf);
    if (nf) add(porNf, nf, x);
    if (nf && d) add(porNfDoc, `${nf}|${d}`, x);
    if (d && x.data_vencimento) add(porDocValorVenc, `${d}|${centavos(x.valor_previsto)}|${String(x.data_vencimento).slice(0, 10)}`, x);
  }
  return { porBarra, porNfDoc, porNf, porDocValorVenc };
}

export function localizar(item, idx) {
  if (item.codigo_barras && idx.porBarra.has(item.codigo_barras)) return { item: idx.porBarra.get(item.codigo_barras), tipo: 'CODIGO_BARRAS' };
  const d = docNormal(item.cnpj_cpf), nf = String(item.numero_nf ?? '').trim();
  if (nf && d) {
    const arr = idx.porNfDoc.get(`${nf}|${d}`) || [];
    if (arr.length === 1) return { item: arr[0], tipo: 'NF_CNPJ' };
    if (arr.length > 1) return { conflito: true, motivo: 'Mais de um recebimento encontrado para a mesma NF + CPF/CNPJ.' };
  }
  if (d && item.data_vencimento) {
    const arr = idx.porDocValorVenc.get(`${d}|${centavos(item.valor_emissao)}|${item.data_vencimento}`) || [];
    if (arr.length === 1) return { item: arr[0], tipo: 'CNPJ_VALOR_VENCIMENTO' };
    if (arr.length > 1) return { conflito: true, motivo: 'Mais de um recebimento do mesmo cliente com esse valor e vencimento.' };
  }
  if (nf && (idx.porNf.get(nf) || []).length) {
    return { conflito: true, motivo: `A NF ${nf} já existe nesta empresa para outro cliente/CNPJ. Confira o "Número do documento" do boleto antes de criar um título.` };
  }
  return { item: null, tipo: 'NOVO' };
}
