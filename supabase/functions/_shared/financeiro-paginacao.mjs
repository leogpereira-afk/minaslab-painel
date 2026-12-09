// A página fica abaixo do teto padrão do PostgREST. Nunca devolve totais parciais.
// 09/12/2026: lê 4 páginas por vez (antes, uma depois da outra: 8 mil movimentos = 17 idas ao banco em fila).
export async function lerTodasPaginas(consultar, tamanho = 500, simultaneas = 4) {
  const itens = [];
  for (let pagina = 0; pagina < 400; pagina += simultaneas) {
    const lote = Array.from({ length: Math.min(simultaneas, 400 - pagina) }, (_, k) => {
      const inicio = (pagina + k) * tamanho;
      // O construtor do supabase-js é reaproveitado entre páginas (q.order().range()) e só dispara
      // a consulta no .then(): chamar .then aqui, na hora, fixa o intervalo de cada página.
      const consulta = consultar(inicio, inicio + tamanho - 1);
      return typeof consulta?.then === 'function' ? consulta.then((r) => r) : consulta;
    });
    const respostas = await Promise.all(lote);
    for (const { data, error } of respostas) {
      if (error) throw new Error(error.message || 'Falha ao consultar os registros.');
      if (!Array.isArray(data)) throw new Error('Resposta incompleta da consulta financeira.');
      itens.push(...data);
      if (data.length < tamanho) return itens;
    }
  }
  throw new Error('Consulta muito extensa. Nenhum total parcial foi apresentado.');
}
