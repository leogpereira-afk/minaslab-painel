// Textos de um PDF com posição (página, x, y, largura, altura), no navegador.
// É o que o leitor da Ficha de Coleta (lib/fichaColeta.js) precisa: a ficha é uma
// tabela, e as linhas e colunas são remontadas pela posição de cada texto.
export async function lerItensPdf(arquivo) {
  // carregado só quando alguém lê um PDF (a biblioteca é grande)
  const [pdfjs, worker] = await Promise.all([
    import("pdfjs-dist/legacy/build/pdf.mjs"),
    import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
  ]);
  if (!pdfjs.GlobalWorkerOptions.workerSrc) pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await arquivo.arrayBuffer()), useWorkerFetch: false, isEvalSupported: false }).promise;
  const itens = [];
  try {
    for (let p = 1; p <= doc.numPages; p++) {
      const pagina = await doc.getPage(p);
      const conteudo = await pagina.getTextContent();
      for (const it of conteudo.items || []) {
        if (!("str" in it)) continue;
        itens.push({ page: p, x: it.transform[4], y: it.transform[5], w: it.width, h: it.height, str: it.str });
      }
    }
  } finally {
    await doc.destroy();
  }
  return itens;
}
