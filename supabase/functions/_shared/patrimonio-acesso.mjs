// Quem pode o quê no Patrimônio. Mesma regra na tela (Patrimonio.jsx) e no
// servidor (ml-patrimonio): mudar aqui muda os dois.
//
// - Direção: tudo (bens, fotos, setores, excluir).
// - Equipe com Patrimônio (a página inteira ou a aba Inventário) liberado em
//   Acessos: cadastra e edita bens e fotos. Setores e excluir bem ficam com a
//   direção (decisão de 18/12/2026).
// - Leitura, ou Equipe só com Por setor / Pendências: só consulta.

export const ACOES_CONSULTA = ["listar", "foto:resumo", "foto:listar"];

export function ehDirecaoPatrimonio(conta) {
  return conta?.papel === "direcao";
}

export function podeVerPatrimonio(conta) {
  if (ehDirecaoPatrimonio(conta)) return true;
  const paginas = Array.isArray(conta?.paginas_consulta) ? conta.paginas_consulta : [];
  return paginas.includes("__matriz_v1") && paginas.some((k) => k === "patrimonio" || k.startsWith("patrimonio/"));
}

export function podeCadastrarBens(conta) {
  if (ehDirecaoPatrimonio(conta)) return true;
  if (conta?.papel !== "equipe" || !podeVerPatrimonio(conta)) return false;
  const paginas = conta.paginas_consulta;
  return paginas.includes("patrimonio") || paginas.includes("patrimonio/inventario");
}

// action e tipo como chegam no ml-patrimonio.
export function podeExecutar(conta, action, tipo) {
  if (!podeVerPatrimonio(conta)) return false;
  if (ACOES_CONSULTA.includes(action)) return true;
  if (ehDirecaoPatrimonio(conta)) return true;
  if (!podeCadastrarBens(conta)) return false;
  if (action === "salvar") return tipo === "bem";
  return action === "foto:adicionar" || action === "foto:remover";
}
