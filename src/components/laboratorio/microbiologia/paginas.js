// Paginação das listas longas da Microbiologia (25 por página, o mesmo controle da Qualidade).
// Volta para a 1ª página quando a lista muda de tamanho (filtro, busca, aba).
import { useEffect, useState } from "react";

export const POR_PAGINA = 25;

export function usePagina(lista, porPagina = POR_PAGINA) {
  const [pagina, setPagina] = useState(1);
  const total = lista?.length || 0;
  useEffect(() => { setPagina(1); }, [total]);
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  const atual = Math.min(pagina, paginas);
  return { pagina: atual, setPagina, total, porPagina, itens: (lista || []).slice((atual - 1) * porPagina, atual * porPagina) };
}
