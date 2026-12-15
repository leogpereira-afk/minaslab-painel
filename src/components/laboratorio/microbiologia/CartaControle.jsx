// Carta controle de precisão da duplicata (FM-LAB-028), desenhada em SVG:
// cada ponto é o RLog de uma duplicata, em ordem de data; as linhas horizontais são a média
// e o limite do ano (3,27 × média dos 15 primeiros pares). Acima do limite, vermelho;
// a partir de 80% do limite, âmbar. Para P/A, barras de concordância por mês (FM-LAB-030).

import { useMemo, useState } from "react";
import { criterioPrecisao, cartaPrecisao, concordanciaPorMes, PARES_CRITERIO, FATOR_CRITERIO } from "../../../../supabase/functions/_shared/mb-regras.mjs";

const n3 = (v) => (v == null ? "—" : Number(v).toFixed(3).replace(".", ","));
const n4 = (v) => (v == null ? "—" : Number(v).toFixed(4).replace(".", ","));
const dataBr = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "—");
const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const rotuloMes = (m) => `${MES[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}`;

// Carta de pontos (RLog × ordem). Só SVG: sem biblioteca de gráfico.
function Pontos({ carta, criterio, limiteVigente }) {
  const [sobre, setSobre] = useState(null);
  const L = 56, R = 16, T = 14, B = 34, W = 860, H = 280;
  const { pontos } = carta;
  const topo = Math.max(carta.limite ?? 0, ...pontos.map((p) => p.rlog), 0.01) * 1.15;
  const x = (i) => L + (pontos.length > 1 ? ((i - 1) / (pontos.length - 1)) * (W - L - R) : (W - L - R) / 2);
  const y = (v) => T + (1 - Math.min(v, topo) / topo) * (H - T - B);
  const marcas = [0, topo / 4, topo / 2, (3 * topo) / 4, topo];
  const linha = (valor, cor, trac, rot) => valor == null ? null : (
    <g key={rot}>
      <line x1={L} x2={W - R} y1={y(valor)} y2={y(valor)} stroke={cor} strokeWidth="1.5" strokeDasharray={trac} />
      <text x={W - R} y={y(valor) - 4} textAnchor="end" fontSize="11" fill={cor}>{rot} {n4(valor)}</text>
    </g>
  );
  return (
    <div className="space-y-2">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img"
        aria-label={`Carta controle de precisão: ${pontos.length} duplicatas, ${carta.fora} acima do limite, ${carta.emAlerta} em alerta.`}>
        <rect x={L} y={T} width={W - L - R} height={H - T - B} fill="#fff" stroke="#e2e8f0" />
        {marcas.map((m) => (
          <g key={m}>
            <line x1={L} x2={W - R} y1={y(m)} y2={y(m)} stroke="#f1f5f9" />
            <text x={L - 6} y={y(m) + 4} textAnchor="end" fontSize="10" fill="#64748b">{n3(m)}</text>
          </g>
        ))}
        {linha(carta.limite, "#b91c1c", "", "limite")}
        {linha(carta.alerta, "#b45309", "4 3", "alerta 80%")}
        {linha(carta.media, "#0f766e", "6 4", "média")}
        <polyline points={pontos.map((p) => `${x(p.i)},${y(p.rlog)}`).join(" ")} fill="none" stroke="#94a3b8" strokeWidth="1" />
        {pontos.map((p) => (
          <circle key={p.id || p.i} cx={x(p.i)} cy={y(p.rlog)} r={sobre?.i === p.i ? 5 : 3.2}
            fill={p.fora ? "#dc2626" : p.alerta ? "#d97706" : "#0f766e"}
            onMouseEnter={() => setSobre(p)} onMouseLeave={() => setSobre(null)}>
            <title>{`${dataBr(p.data)} · amostra ${p.amostra} · ${p.metodo || ""} · RLog ${n4(p.rlog)}`}</title>
          </circle>
        ))}
        <text x={L} y={H - 10} fontSize="10" fill="#64748b">{dataBr(pontos[0]?.data)}</text>
        <text x={W - R} y={H - 10} fontSize="10" fill="#64748b" textAnchor="end">{dataBr(pontos.at(-1)?.data)}</text>
        <text x={(W + L) / 2} y={H - 10} fontSize="10" fill="#94a3b8" textAnchor="middle">duplicatas em ordem de data</text>
      </svg>
      <p className="text-xs text-slate-600">
        {sobre ? <>Duplicata {sobre.i}: {dataBr(sobre.data)} · amostra {sobre.amostra} · RLog <b>{n4(sobre.rlog)}</b>{sobre.metodo ? ` · ${sobre.metodo}` : ""}</>
          : <>{carta.pontos.length} duplicata(s) · média do RLog <b>{n4(carta.media)}</b> · <span className="text-red-700">{carta.fora} acima do limite</span> · <span className="text-amber-700">{carta.emAlerta} em alerta</span></>}
      </p>
      <p className="text-xs text-slate-500">
        Limite usado no gráfico: <b>{n4(limiteVigente)}</b>{criterio.completo
          ? <> · o cálculo da FM-LAB-028 com os {PARES_CRITERIO} primeiros pares ({dataBr(criterio.de)} a {dataBr(criterio.ate)}) dá média {n4(criterio.media)} × {String(FATOR_CRITERIO).replace(".", ",")} = <b>{n4(criterio.limite)}</b>{limiteVigente != null && Math.abs(criterio.limite - limiteVigente) > 1e-4 ? " — diferente do limite em uso; a Qualidade decide qual vale." : ""}</>
          : <> · faltam {criterio.faltam} duplicata(s) para o sistema calcular o critério do ano pela FM-LAB-028.</>}
      </p>
    </div>
  );
}

// Concordância das duplicatas P/A por mês (FM-LAB-030).
function Barras({ meses }) {
  const max = Math.max(1, ...meses.map((m) => m.total));
  return (
    <div className="space-y-2">
      <div className="flex items-end gap-2 overflow-x-auto pb-1" style={{ minHeight: 140 }}>
        {meses.map((m) => (
          <div key={m.mes} className="flex w-12 shrink-0 flex-col items-center gap-1">
            <span className="text-[10px] text-slate-500">{m.total}</span>
            <div className="flex w-8 flex-col justify-end" style={{ height: 100 }}>
              {!!m.diferentes && <div className="w-full rounded-t bg-red-500" style={{ height: `${(m.diferentes / max) * 100}%` }} title={`${m.diferentes} diferente(s)`} />}
              {!!m.iguais && <div className={`w-full bg-emerald-600 ${m.diferentes ? "" : "rounded-t"}`} style={{ height: `${(m.iguais / max) * 100}%` }} title={`${m.iguais} igual(is)`} />}
            </div>
            <span className="text-[10px] text-slate-500">{rotuloMes(m.mes)}</span>
          </div>
        ))}
      </div>
      <p className="text-xs text-slate-600"><span className="inline-block h-2 w-2 rounded-sm bg-emerald-600" /> iguais · <span className="inline-block h-2 w-2 rounded-sm bg-red-500" /> diferentes</p>
    </div>
  );
}

export default function CartaControle({ linhas, quantitativa, limiteVigente, titulo }) {
  const criterio = useMemo(() => criterioPrecisao(linhas), [linhas]);
  const carta = useMemo(() => cartaPrecisao(linhas, limiteVigente ?? criterio.limite), [linhas, limiteVigente, criterio.limite]);
  const meses = useMemo(() => concordanciaPorMes(linhas), [linhas]);
  const vazio = quantitativa ? !carta.pontos.length : !meses.length;
  return (
    <section className="space-y-2 rounded-xl border bg-white p-3">
      <h3 className="text-sm font-semibold text-slate-800">{titulo}</h3>
      {vazio ? <p className="text-xs text-slate-500">Sem duplicata suficiente para desenhar a carta controle.</p>
        : quantitativa ? <Pontos carta={carta} criterio={criterio} limiteVigente={limiteVigente ?? criterio.limite} /> : <Barras meses={meses} />}
    </section>
  );
}
