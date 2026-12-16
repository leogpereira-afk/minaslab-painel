// PONTO → HORAS EXTRAS A PAGAR. Quanto vale, em dinheiro, o saldo do banco de
// horas de cada colaborador no fim do mês, pelo salário da ficha.
// As contas moram em lib/rh/horasExtrasPagar.js (com teste) e são as MESMAS da
// Folha de pagamento: saldo do banco × (salário ÷ divisor do mês) × 1,5.
// Esta tela só mostra — não dá baixa no banco de horas.

import { useEffect, useMemo, useState } from "react";
import { Printer } from "lucide-react";
import { rhBancoListar } from "../../services/dados.js";
import { linhasHorasExtras, totaisHorasExtras, divisorHE } from "../../lib/rh/horasExtrasPagar.js";
import { moedaCheia, MESES_LONGOS } from "../../lib/format.js";
import { imprimirHorasExtras } from "../../lib/impressao/horasExtras.js";
import { Card, Empty } from "../ui.jsx";

const rotuloMes = (c) => {
  const [a, m] = String(c || "").split("-");
  const nome = MESES_LONGOS[Number(m) - 1];
  return nome ? `${nome} de ${a}` : String(c || "");
};
const hhmm = (min) => {
  const n = Math.round(Number(min) || 0);
  const s = n < 0 ? "−" : "";
  const a = Math.abs(n);
  return `${s}${Math.floor(a / 60)}h${String(a % 60).padStart(2, "0")}`;
};

export default function HorasExtrasPagar({ pessoas = [], pontoDia = [], competencia, aoMudarCompetencia }) {
  const [movimentos, setMovimentos] = useState(null);
  const [erro, setErro] = useState("");

  useEffect(() => {
    let vivo = true;
    rhBancoListar({})
      .then((r) => { if (vivo) setMovimentos(r.movimentos || []); })
      .catch((e) => { if (vivo) { setErro(e.message || "Não foi possível ler o banco de horas."); setMovimentos([]); } });
    return () => { vivo = false; };
  }, []);

  const linhas = useMemo(
    () => (movimentos === null ? [] : linhasHorasExtras({ pessoas, competencia, pontoDia, movimentos })),
    [pessoas, competencia, pontoDia, movimentos]
  );
  const t = useMemo(() => totaisHorasExtras(linhas), [linhas]);

  // Folha própria em A4 horizontal, com a logo (lib/impressao/horasExtras.js).
  const imprimir = () => {
    try { imprimirHorasExtras({ linhas, totais: t, mes: rotuloMes(competencia), divisor: divisorHE(competencia) }); }
    catch (e) { setErro(e.message); }
  };

  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900">Horas extras a pagar</h2>
          <p className="text-xs text-slate-500">Saldo do banco de horas no fim de {rotuloMes(competencia)}, em dinheiro, pelo salário de cada colaborador</p>
        </div>
        <div className="sem-impressao flex flex-wrap items-end gap-2">
          {aoMudarCompetencia && (
            <label className="text-xs text-slate-600">
              Mês
              <input type="month" className="input mt-1 block" value={competencia} onChange={(e) => e.target.value && aoMudarCompetencia(e.target.value)} />
            </label>
          )}
          <button type="button" className="btn-outline" onClick={imprimir} disabled={!linhas.length}>
            <Printer size={15} /> Imprimir / PDF
          </button>
        </div>
      </div>

      {erro && <p className="mb-3 rounded-lg bg-red-50 p-2 text-xs text-red-700">{erro}</p>}

      {movimentos === null ? (
        <Empty>Lendo o banco de horas…</Empty>
      ) : !linhas.length ? (
        <Empty>Nenhum colaborador ativo.</Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide text-slate-500" style={{ borderColor: "var(--hairline)" }}>
                <th className="px-2 py-2">Colaborador</th>
                <th className="px-2 py-2">Vínculo</th>
                <th className="px-2 py-2 text-right">Salário</th>
                <th className="px-2 py-2 text-right">Valor-hora</th>
                <th className="px-2 py-2 text-right">Hora extra (+50%)</th>
                <th className="px-2 py-2 text-right">Saldo do banco</th>
                <th className="px-2 py-2 text-right">Valor a pagar</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={l.pessoaId} className="border-b" style={{ borderColor: "var(--hairline)" }}>
                  <td className="px-2 py-2 font-medium text-slate-900">{l.nome}</td>
                  <td className="px-2 py-2 text-slate-600">{l.vinculo}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{l.semSalario ? <span className="text-amber-700">sem salário na ficha</span> : moedaCheia(l.salario)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{l.valorHora === null ? "—" : moedaCheia(l.valorHora)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{l.valorHoraExtra === null ? "—" : moedaCheia(l.valorHoraExtra)}</td>
                  <td className={`px-2 py-2 text-right tabular-nums font-semibold ${l.saldoMin > 0 ? "text-teal-700" : l.saldoMin < 0 ? "text-red-700" : "text-slate-500"}`}>
                    {hhmm(l.saldoMin)}
                    {l.saldoMin < 0 && <span className="block text-[11px] font-normal">deve horas</span>}
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums font-semibold">{l.valor === null ? "—" : moedaCheia(l.valor)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-bold">
                <td className="px-2 py-2.5" colSpan={5}>Total ({t.aPagar} {t.aPagar === 1 ? "pessoa" : "pessoas"} com saldo positivo)</td>
                <td className="px-2 py-2.5 text-right tabular-nums">{hhmm(t.minutos)}</td>
                <td className="px-2 py-2.5 text-right tabular-nums">{moedaCheia(t.valor)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      <p className="mt-3 text-xs text-slate-500">
        Conta: saldo do banco × (salário ÷ {divisorHE(competencia)}) × 1,5 — a mesma da Folha de pagamento. Saldo negativo não gera valor.
        {t.semSalario > 0 && ` ${t.semSalario} ${t.semSalario === 1 ? "colaborador está" : "colaboradores estão"} sem salário na ficha e fica${t.semSalario === 1 ? "" : "m"} fora do total.`}
        {" "}Esta tela não dá baixa no banco: depois de pagar, lance o débito das horas pagas no banco de horas do colaborador.
      </p>
    </Card>
  );
}
