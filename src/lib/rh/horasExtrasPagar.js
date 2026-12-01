// PONTO → HORAS EXTRAS A PAGAR. O valor das horas extras de cada colaborador,
// pelo salário da ficha.
//
// Pedido de 01/12/2026, com as escolhas feitas na hora:
//   · as horas são o SALDO ACUMULADO DO BANCO no fim do mês escolhido — a mesma
//     conta da Folha de Ponto Mensal e da Folha de pagamento (saldoBancoAte);
//   · entram TODOS os ativos com salário na ficha, com o vínculo ao lado;
//   · a tela só MOSTRA: não dá baixa no banco. Depois de pagar, o débito é
//     lançado no banco de horas, como já diz a Folha de pagamento.
//
// A conta é a da Folha de pagamento (regra da Ana, 05/11/2026):
//   valor = horas do banco × (salário ÷ 220) × 1,5
// Usar a mesma função (valorHoraExtra) é o que garante que as duas telas digam
// o mesmo número para a mesma pessoa no mesmo mês.

import { saldoBancoAte, valorHoraExtra, vinculoDe } from "./folhaPagamento.js";

export const DIVISOR_HE = 220;
export const FATOR_HE = 1.5;

const num = (v) => {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v).trim();
  const n = Number(/,\d{1,2}$/.test(s) ? s.replace(/\./g, "").replace(",", ".") : s);
  return Number.isFinite(n) ? n : null;
};
const arred = (v) => Math.round((Number(v) || 0) * 100) / 100;

/** Ficha ativa: o mesmo critério do resto do Ponto (ativo !== false). */
const ativa = (p) => p && p.ativo !== false;

/**
 * Uma linha por colaborador ativo, em ordem de nome.
 *  - semSalario: ficha sem salário → valor null (pendência, não R$ 0,00).
 *  - saldoMin pode ser negativo (deve horas): valor 0, e a tela diz por quê.
 */
export function linhasHorasExtras({ pessoas = [], competencia, pontoDia = [], movimentos = [] }) {
  return pessoas
    .filter(ativa)
    .map((p) => {
      const salario = num(p.salario);
      const semSalario = !(salario > 0);
      const saldoMin = saldoBancoAte(p.id, competencia, pontoDia, movimentos);
      const valorHora = semSalario ? null : arred(salario / DIVISOR_HE);
      const horaExtra = semSalario ? null : arred((salario / DIVISOR_HE) * FATOR_HE);
      const valor = semSalario ? null : valorHoraExtra(saldoMin, salario, true);
      return {
        pessoaId: p.id,
        nome: p.nome || "",
        vinculo: vinculoDe(p),
        salario: semSalario ? null : arred(salario),
        semSalario,
        saldoMin,
        minutosAPagar: saldoMin > 0 ? saldoMin : 0,
        valorHora,
        valorHoraExtra: horaExtra,
        valor,
      };
    })
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

/** Total do mês: só quem tem valor; conta à parte quem ficou sem salário. */
export function totaisHorasExtras(linhas = []) {
  const comValor = linhas.filter((l) => l.valor !== null);
  return {
    pessoas: linhas.length,
    aPagar: comValor.filter((l) => l.valor > 0).length,
    semSalario: linhas.filter((l) => l.semSalario).length,
    minutos: comValor.reduce((n, l) => n + l.minutosAPagar, 0),
    valor: arred(comValor.reduce((n, l) => n + l.valor, 0)),
  };
}
