// Lê o PDF no navegador (pdf.js) e devolve os textos com posição para o leitor da proposta.
import type { PdfItem } from './propostaPdfParse'

export async function lerItensPdf(arquivo: File): Promise<PdfItem[]> {
  // carregado só quando alguém importa um PDF (a biblioteca é grande)
  const pdfjs = await import('pdfjs-dist')
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await arquivo.arrayBuffer()) }).promise
  const itens: PdfItem[] = []
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p)
    const tc = await page.getTextContent()
    for (const it of tc.items) {
      if (!('str' in it)) continue
      itens.push({ page: p, x: it.transform[4], y: it.transform[5], w: it.width, h: it.height, str: it.str })
    }
  }
  await doc.destroy()
  return itens
}
